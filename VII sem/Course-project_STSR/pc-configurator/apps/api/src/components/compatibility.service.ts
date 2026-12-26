import { parseSpecificationValue } from './specification-values';
import { liquidCooling, pcieGeneration } from './required-specifications';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Component } from './entities/component.entity';
import { QuantityLimitsService } from './quantity-limits.service';

type Level = 'error' | 'warning' | 'info';
type Finding = { level: Level; rule: string; message: string };
type SpecMap = Record<string, string>;

@Injectable()
export class CompatibilityService {
  constructor(@InjectRepository(Component) private readonly components: Repository<Component>, private readonly quantities: QuantityLimitsService) {}

  async check(componentIds: string[]) {
    const uniqueIds = [...new Set(componentIds)];
    const selected = await this.components.find({ where: { id: In(uniqueIds) }, relations: { categoryEntity: true, specificationEntries: true } });
    const missing = uniqueIds.length - selected.length;
    const result = this.checkLoaded(componentIds, selected, missing);
    if (result.status !== 'incompatible') {
      const message = await this.quantities.excess(componentIds, selected);
      if (message) {
        result.status = 'incompatible';
        result.findings = result.findings.filter(f => f.rule !== 'summary');
        result.findings.push({ level: 'error', rule: 'quantity-limit', message });
      }
    }
    // Keep individual findings in checkLoaded for replacement simulations.
    // Identical messages can refer to several model-specific rules.
    const groups = new Map<string, Finding & { count: number; rules: string[] }>();
    for (const finding of result.findings) {
      const key = `${finding.level}:${finding.message}`;
      const group = groups.get(key);
      if (!group) {
        groups.set(key, { ...finding, count: 1, rules: [finding.rule] });
      } else {
        group.count++;
        if (!group.rules.includes(finding.rule)) group.rules.push(finding.rule);
      }
    }
    return { ...result, findings: [...groups.values()] };
  }

  /** Uses the same rules as `check`, without querying the database again. */
  checkLoaded(componentIds: string[], selected: Component[], missing = 0) {
    const findings: Finding[] = [];
    if (missing) findings.push({ level: 'error', rule: 'catalog', message: 'Часть комплектующих не найдена в каталоге.' });
    // `componentIds` intentionally keeps duplicates: one catalogue card can
    // represent several RAM modules or storage drives in the current build.
    const selectedById = new Map(selected.map((item) => [item.id, item]));
    const selectedInstances = componentIds.map((id) => selectedById.get(id)).filter((item): item is Component => Boolean(item));
    const byCategory = (name: string) => selectedInstances.filter((item) => item.categoryEntity?.slug === name);
    const one = (name: string) => byCategory(name)[0];
    const specs = new Map(selected.map((item) => [item.id, this.specifications(item)]));
    const value = (item: Component | undefined, ...keys: string[]) => item ? keys.map((key) => specs.get(item.id)?.[key]).find(Boolean) : undefined;
    const compare = (left: Component | undefined, leftKeys: string[], right: Component | undefined, rightKeys: string[], rule: string, label: string) => {
      if (!left || !right) return;
      const a = value(left, ...leftKeys); const b = value(right, ...rightKeys);
      if (!a || !b) { findings.push({ level: 'error', rule, message: `Нельзя проверить ${label}: в характеристиках недостаточно данных.` }); return; }
      if (!this.same(a, b)) findings.push({ level: 'error', rule, message: `${label}: «${a}» и «${b}» не совпадают.` });
    };

    const cpu = one('cpu'); const board = one('motherboard'); const ram = byCategory('ram'); const gpu = one('gpu'); const pcCase = one('case'); const cooler = one('cooling'); const psu = one('psu');
    const singleComponentCategories: Array<[string, string]> = [
      ['cpu', 'процессор'], ['motherboard', 'материнская плата'], ['gpu', 'видеокарта'], ['case', 'корпус'], ['psu', 'блок питания'],
    ];
    singleComponentCategories.forEach(([category, label]) => {
      if (byCategory(category).length > 1) findings.push({ level: 'error', rule: `multiple-${category}`, message: `В сборке выбрано несколько позиций категории «${label}». Оставьте только одну.` });
    });
    compare(cpu, ['socket'], board, ['socket'], 'cpu-motherboard', 'сокет процессора и материнской платы');
    if (!board && ram.length > 1) {
      const types = new Set(ram.map(item => value(item, 'memory_type', 'ram_type')).filter(Boolean));
      const forms = new Set(ram.map(item => this.ramFormFactor(value(item, 'form_factor', 'memory_form_factor') ?? '')).filter(Boolean));
      if (types.size > 1) findings.push({ level: 'error', rule: 'memory', message: `Выбраны разные типы оперативной памяти: ${[...types].join(', ')}. Используйте модули одного типа.` });
      if (forms.size > 1) findings.push({ level: 'error', rule: 'memory', message: 'Выбраны модули DIMM и SO-DIMM. Используйте память одного форм-фактора.' });
    }
    const ramLimits: Record<string, number> = {};
    const ramCapacityLimits: Record<string, number> = {};
    if (board && ram.length) {
      const slots = this.number(value(board, 'memory_slots', 'ram_slots', 'dimm_slots'));
      const maximum = this.number(value(board, 'max_memory', 'maximum_memory'));
      let modules = 0;
      let total = 0;
      const kits = new Map<string, { size: number; capacity: number; count: number }>();
      for (const module of ram) {
        compare(module, ['memory_type', 'ram_type', 'type'], board, ['memory_type', 'ram_type'], 'memory', 'тип оперативной памяти и материнской платы');
        const size = this.moduleCount(value(module, 'module_count', 'memory_module_count'));
        const capacity = this.number(value(module, 'capacity', 'memory_capacity', 'size'));
        modules += size;
        total += capacity;
        kits.set(module.id, { size, capacity, count: (kits.get(module.id)?.count ?? 0) + 1 });
      }
      // Calculate each possible reduction independently, keeping every other model unchanged.
      for (const [id, { size, capacity, count }] of kits) {
        const otherModules = modules - count * size;
        if (slots) ramLimits[id] = Math.max(0, Math.floor((slots - otherModules) / size));
        const otherCapacity = total - count * capacity;
        if (maximum && capacity) ramCapacityLimits[id] = Math.max(0, Math.floor((maximum - otherCapacity) / capacity));
      }
      if (slots && modules > slots) findings.push({ level: 'error', rule: 'memory-slots', message: `Выбрано модулей памяти: ${modules}, а материнская плата поддерживает только ${slots}.` });
      else if (!slots) findings.push({ level: 'error', rule: 'memory-slots', message: 'Нельзя проверить количество модулей памяти: у материнской платы не указано число слотов.' });

      if (maximum && total > maximum) findings.push({ level: 'error', rule: 'memory-capacity', message: `Общий объём памяти ${total} ГБ превышает лимит материнской платы ${maximum} ГБ.` });
      else if (!maximum || !total) findings.push({ level: 'error', rule: 'memory-capacity', message: 'Нельзя проверить максимальный объём памяти: в характеристиках недостаточно данных.' });
    }
    this.ramFormFactorCheck(ram, board, findings, value);
    const driveLimits = board ? this.storageCheck(byCategory('storage'), board, findings, value) : {};
    this.gpuPcieCheck(gpu, board, findings, value);
    this.storageCaseCheck(byCategory('storage'), pcCase, findings, value);
    if (board && pcCase) {
      const boardForm = value(board, 'form_factor'); const supported = value(pcCase, 'supported_motherboard_form_factors', 'motherboard_form_factors');
      if (!boardForm || !supported) findings.push({ level: 'error', rule: 'case-motherboard', message: 'Нельзя проверить форм-фактор корпуса и материнской платы: в характеристиках недостаточно данных.' });
      else if (!this.includes(supported, boardForm)) findings.push({ level: 'error', rule: 'case-motherboard', message: `Корпус не поддерживает форм-фактор материнской платы «${boardForm}».` });
    }
    this.psuFormFactorCheck(psu, pcCase, findings, value);
    this.psuLengthCheck(psu, pcCase, findings, value);
    this.sizeCheck(gpu, ['length', 'gpu_length'], pcCase, ['max_video_card_length'], 'gpu-case', 'Длина видеокарты превышает доступное место в корпусе.', 'длина видеокарты', 'максимальная длина видеокарты у корпуса', findings, value);
    if (!liquidCooling(value(cooler, 'cooling_method') ?? '')) this.sizeCheck(cooler, ['height', 'cooler_height'], pcCase, ['max_cpu_cooler_height'], 'cooler-case', 'Высота кулера превышает допустимую высоту корпуса.', 'высота кулера', 'максимальная высота кулера у корпуса', findings, value);
    if (cpu && cooler) {
      const socket = value(cpu, 'socket'); const supported = value(cooler, 'supported_sockets', 'socket');
      if (!socket || !supported) findings.push({ level: 'error', rule: 'cpu-cooler', message: 'Нельзя проверить совместимость кулера с сокетом процессора: в характеристиках недостаточно данных.' });
      else if (!this.includes(supported, socket)) findings.push({ level: 'error', rule: 'cpu-cooler', message: `Кулер не заявлен для сокета процессора «${socket}».` });
    }
    this.coolerCapacityCheck(cpu, cooler, findings, value);
    this.aioCaseCheck(cooler, pcCase, findings, value);
    if (psu && (cpu || gpu)) {
      const output = this.number(value(psu, 'wattage')); const required = this.number(value(cpu, 'tdp', 'power')) + this.number(value(gpu, 'tdp', 'power'));
      if (!output || !required) findings.push({ level: 'error', rule: 'power', message: !output ? 'Нельзя проверить мощность: у блока питания не заполнено поле мощности.' : 'Нельзя проверить запас мощности: отсутствует TDP процессора или видеокарты.' });
      else if (output < required + 100) findings.push({ level: 'error', rule: 'power', message: `Блок питания ${output} Вт недостаточен: CPU и GPU требуют около ${required} Вт, необходим запас не менее 100 Вт.` });
    }
    this.gpuPowerConnectorCheck(gpu, psu, specs, findings, value);
    this.gpuRecommendedPowerCheck(gpu, psu, findings, value);
    const incompatible = findings.some(finding => finding.level === 'error');
    if (!incompatible && selectedInstances.length) findings.push({ level: 'info', rule: 'summary', message: 'Критических конфликтов совместимости не найдено.' });
    return { status: incompatible ? 'incompatible' : 'compatible', checkedComponentIds: selected.map(item => item.id), findings, driveLimits, ramLimits, ramCapacityLimits };
  }

  private specifications(item: Component): SpecMap {
    const result: SpecMap = {}; const add = (key: string, raw: unknown) => { if (raw == null || raw === '') return; const normalized = key.toLowerCase().replace(/([a-z])([A-Z])/g, '$1_$2').replace(/[\s-]+/g, '_'); if (typeof raw === 'object') { if (Array.isArray(raw)) result[normalized] = raw.join(', '); else Object.entries(raw as Record<string, unknown>).forEach(([child, value]) => add(child, value)); } else result[normalized] = String(raw).trim(); };
    if (item.specificationEntries?.length) {
      [...item.specificationEntries].sort((a, b) => Number(Boolean(a.requirementId)) - Number(Boolean(b.requirementId))).forEach((entry) => {
        add(entry.key, parseSpecificationValue(entry.valueJson));
      });
    }
    const aliases: Record<string, string> = {
      'сокет': 'socket', 'сокет_процессора': 'socket', 'тип': 'type', 'тип_памяти': 'memory_type', 'форм_фактор': 'form_factor',
      'длина': 'length', 'высота': 'height', 'мощность': 'wattage', 'теплопакет': 'tdp', 'энергопотребление': 'tdp',
      'максимальная_длина_видеокарты': 'max_video_card_length', 'максимальная_высота_кулера': 'max_cpu_cooler_height',
      'поддерживаемые_платы': 'supported_motherboard_form_factors', 'совместимые_сокеты': 'supported_sockets',
      'слоты_памяти': 'memory_slots', 'максимальный_объём_памяти': 'max_memory', 'слоты_m_2': 'm_2_slots',
      'разъёмы_sata': 'sata_ports', 'интерфейс': 'interface', 'разъёмы_питания': 'power_connectors',
      'слоты_pcie': 'pcie_slots', 'версия_pci_express': 'pcie_version', 'всего_pci_express_x16': 'pcie_x16_slots',
      'спецификации_накопителей': 'storage_specifications',
      'форм_фактор_блока_питания': 'supported_power_supply_form_factors',
      'набор': 'module_count', 'рекомендуемый_блок_питания': 'recommended_psu_wattage',
      'рассеиваемая_мощность_(tdp)': 'cooling_capacity', 'типоразмер_сжо': 'aio_radiator_size',
      'поддерживаемые_размеры_сжо': 'supported_aio_radiator_sizes', 'метод_охлаждения': 'cooling_method',
      'макс._длина_блока_питания': 'max_psu_length', 'отсеки_2.5_дюймов': 'internal_2_5_bays',
      'отсеки_3.5_дюймов_(внутренние)': 'internal_3_5_bays',
      'комбинированные_отсеки_2.5/3.5"': 'combined_2_5_3_5_bays',
    };
    Object.entries(aliases).forEach(([from, to]) => { if (result[from] && !result[to]) result[to] = result[from]; });
    // Old Onliner records may contain a compact source fact such as
    // "2 ядра, 4 потока". Interpret it as structured data immediately, so
    // compatibility rules can use it even before the catalogue is refreshed.
    Object.entries(result).forEach(([key, raw]) => {
      if (!/^onliner_fact_\d+$/i.test(key)) return;
      const cores = raw.match(/(\d+)\s*яд(?:ер|ра)(?:[^\d]{0,24}(\d+)\s*поток)?/i);
      if (cores) {
        if (!result.cores) result.cores = cores[1];
        if (cores[2] && !result.threads) result.threads = cores[2];
      }
    });
    return result;
  }
  private same(a: string, b: string) { return this.clean(a) === this.clean(b); }
  private includes(list: string, value: string) { return list.split(/[,;/|]/).some((item) => this.clean(item) === this.clean(value)); }
  private clean(value: string) { return value.toLowerCase().replace(/[^a-zа-я0-9]/gi, ''); }
  private number(value: string | undefined) { const match = value?.replace(',', '.').match(/\d+(?:\.\d+)?/); return match ? Number(match[0]) : 0; }
  private storageCheck(storages: Component[], board: Component, findings: Finding[], value: (item: Component | undefined, ...keys: string[]) => string | undefined) {
    const limits: Record<string, { connector: string; max: number }> = {};
    const m2: Component[] = [], sata: Component[] = [];
    for (const drive of storages) {
      const form = value(drive, 'form_factor', 'drive_form_factor') ?? '';
      const connection = value(drive, 'interface', 'storage_interface', 'connection_interface', 'storage_type') ?? '';
      if (/m\.?2/i.test(form) || (!form && /nvme|pci(?:e|\s*express)/i.test(connection))) {
        m2.push(drive);
      } else if (/sata/i.test(connection) && !/msata/i.test(form + ' ' + connection)) {
        sata.push(drive);
      } else {
        const label = /msata/i.test(form + ' ' + connection) ? 'mSATA' : connection;
        limits[drive.id] = { connector: label, max: 0 };
        findings.push({ level: 'error', rule: `storage-interface-${drive.id}`,
          message: `Для накопителя «${label}» среди разъёмов M.2 и SATA платы нет подходящего подключения.` });
      }
    }
    const check = (items: Component[], keys: string[], label: string, rule: string) => {
      if (!items.length) return;
      const available = this.number(value(board, ...keys));
      if (value(board, ...keys) === undefined) { findings.push({ level: 'error', rule, message: `Нельзя проверить ${label}: у материнской платы не указано число соответствующих разъёмов.` }); return; }
      // The row count includes all copies of this model. Only other models reduce its allowance.
      const counts = new Map<string, number>();
      for (const { id } of items) counts.set(id, (counts.get(id) ?? 0) + 1);
      for (const [id, count] of counts) {
        limits[id] = { connector: label, max: Math.max(0, available - (items.length - count)) };
      }
      if (items.length > available) findings.push({ level: 'error', rule, message: `Выбрано накопителей ${label}: ${items.length}, а материнская плата поддерживает ${available}.` });
    };
    check(m2, ['m_2_slots', 'm2_slots', 'nvme_slots'], 'M.2', 'storage-m2');
    check(sata, ['sata_ports', 'sata_slots'], 'SATA', 'storage-sata');
    if (m2.length && this.number(value(board, 'm_2_slots', 'm2_slots', 'nvme_slots')) > 0) {
      this.storageM2Check(m2, board, findings, value);
    }
    return limits;
  }
  private gpuPcieCheck(gpu: Component | undefined, board: Component | undefined, findings: Finding[], value: (item: Component | undefined, ...keys: string[]) => string | undefined) {
    if (!gpu || !board) return;
    const gpuInterface = value(gpu, 'interface', 'pcie_interface');
    if (!gpuInterface || !pcieGeneration(gpuInterface)) {
      findings.push({ level: 'error', rule: 'gpu-pcie', message: 'Нельзя проверить PCIe видеокарты: у видеокарты не указан интерфейс PCIe.' });
      return;
    }
    const boardSlots = value(board, 'pcie_slots', 'pci_express_slots');
    const x16Count = value(board, 'pcie_x16_slots', 'pci_express_x16_slots');
    const hasX16 = /\bx\s*16\b/i.test(boardSlots ?? '') || this.number(x16Count) > 0;
    if (!boardSlots && !x16Count) {
      findings.push({ level: 'error', rule: 'gpu-pcie', message: 'Нельзя проверить PCIe видеокарты: у материнской платы не указаны слоты PCIe x16.' });
      return;
    }
    if (!hasX16) {
      findings.push({ level: 'error', rule: 'gpu-pcie', message: 'На материнской плате не указан подходящий слот PCIe x16 для видеокарты.' });
      return;
    }
    const gpuGeneration = pcieGeneration(gpuInterface);
    const boardGeneration = pcieGeneration(value(board, 'pcie_version', 'pcie_slots') ?? '');
    if (boardGeneration && gpuGeneration > boardGeneration) findings.push({ level: 'warning', rule: 'gpu-pcie-generation', message: `Видеокарта PCIe ${gpuGeneration.toFixed(1)} будет работать в режиме PCIe ${boardGeneration.toFixed(1)} материнской платы.` });
  }
  private storageM2Check(storages: Component[], board: Component, findings: Finding[], value: (item: Component | undefined, ...keys: string[]) => string | undefined) {
    const boardInterface = value(board, 'm_2_interface', 'm2_interface', 'm_2_pcie', 'm2_pcie', 'storage_specifications', 'pcie_version', 'pcie_slots');
    const boardGeneration = pcieGeneration(boardInterface ?? '');
    const supportsSata = /sata/i.test(boardInterface ?? '');
    for (const storage of storages) {
      const storageInterface = value(storage, 'interface', 'storage_interface', 'connection_interface');
      if (/sata/i.test(storageInterface ?? '')) {
        if (!supportsSata) findings.push({ level: 'error', rule: `storage-interface-${storage.id}`, message: 'Накопителю M.2 нужен SATA, а у платы для M.2 указан только PCIe.' });
        continue;
      }
      const storageGeneration = pcieGeneration(storageInterface ?? '');
      if (!storageGeneration && !/nvme|pci(?:e|\s*express)/i.test(storageInterface ?? '')) {
        findings.push({ level: 'error', rule: `storage-interface-${storage.id}`, message: `Разъём M.2 платы не поддерживает интерфейс «${storageInterface}».` });
      } else if (supportsSata && !boardGeneration) {
        findings.push({ level: 'error', rule: `storage-pcie-${storage.id}`, message: 'Разъём M.2 платы поддерживает только SATA, накопителю нужен PCIe.' });
      } else if (!boardGeneration) {
        findings.push({ level: 'error', rule: `storage-pcie-${storage.id}`, message: 'Нельзя проверить поколение PCIe накопителя: у материнской платы не указана версия PCIe для M.2.' });
      } else if (storageGeneration > boardGeneration) {
        findings.push({ level: 'warning', rule: `storage-pcie-${storage.id}`, message: `Накопитель PCIe ${storageGeneration.toFixed(1)} будет работать в режиме PCIe ${boardGeneration.toFixed(1)} материнской платы.` });
      }
    }
  }
  private ramFormFactorCheck(ram: Component[], board: Component | undefined, findings: Finding[], value: (item: Component | undefined, ...keys: string[]) => string | undefined) {
    if (!board) return;
    for (const module of ram) {
      const form = this.ramFormFactor(value(module, 'form_factor', 'memory_form_factor', 'type', 'memory_type') ?? '');
      if (!form) {
        findings.push({ level: 'error', rule: `ram-form-factor-${module.id}`, message: 'Нельзя проверить форм-фактор оперативной памяти: у модуля не указан DIMM или SO-DIMM.' });
      } else if (form === 'SO-DIMM') {
        findings.push({ level: 'error', rule: `ram-form-factor-${module.id}`, message: 'Память SO-DIMM предназначена для ноутбуков и не подходит к настольной материнской плате с DIMM-слотами.' });
      }
    }
  }
  private storageCaseCheck(storages: Component[], pcCase: Component | undefined, findings: Finding[], value: (item: Component | undefined, ...keys: string[]) => string | undefined) {
    if (!pcCase) return;
    const drives2_5 = storages.filter((item) => /2[.,]5/.test(value(item, 'form_factor', 'drive_form_factor') ?? ''));
    const drives3_5 = storages.filter((item) => /3[.,]5/.test(value(item, 'form_factor', 'drive_form_factor') ?? ''));
    if (!drives2_5.length && !drives3_5.length) return;
    const raw2_5 = value(pcCase, 'internal_2_5_bays', 'bays_2_5');
    const raw3_5 = value(pcCase, 'internal_3_5_bays', 'bays_3_5');
    const rawCombined = value(pcCase, 'combined_2_5_3_5_bays', 'combined_bays');
    if (!raw2_5 && !raw3_5 && !rawCombined) {
      findings.push({ level: 'error', rule: 'storage-case-bays', message: 'Нельзя проверить места для накопителей: у корпуса не указано число отсеков 2,5 и 3,5 дюйма.' });
      return;
    }
    const dedicated2_5 = this.number(raw2_5); const dedicated3_5 = this.number(raw3_5); const combined = this.number(rawCombined);
    const requiredCombined = Math.max(0, drives2_5.length - dedicated2_5) + Math.max(0, drives3_5.length - dedicated3_5);
    if (requiredCombined > combined) findings.push({ level: 'error', rule: 'storage-case-bays', message: `В корпусе недостаточно отсеков для накопителей: выбрано ${drives2_5.length} × 2,5″ и ${drives3_5.length} × 3,5″.` });
  }
  private psuFormFactorCheck(psu: Component | undefined, pcCase: Component | undefined, findings: Finding[], value: (item: Component | undefined, ...keys: string[]) => string | undefined) {
    if (!psu || !pcCase) return;
    const psuForm = value(psu, 'form_factor', 'power_supply_form_factor');
    const supported = value(pcCase, 'supported_power_supply_form_factors', 'power_supply_form_factor', 'power_supply');
    if (!psuForm || !supported) {
      findings.push({ level: 'error', rule: 'psu-case', message: 'Нельзя проверить форм-фактор блока питания и корпуса: в характеристиках недостаточно данных.' });
    } else if (!this.includes(supported, psuForm)) {
      findings.push({ level: 'error', rule: 'psu-case', message: `Корпус не поддерживает форм-фактор блока питания «${psuForm}».` });
    }
  }
  private psuLengthCheck(psu: Component | undefined, pcCase: Component | undefined, findings: Finding[], value: (item: Component | undefined, ...keys: string[]) => string | undefined) {
    if (!psu || !pcCase) return;
    const length = this.number(value(psu, 'length', 'psu_length'));
    const maximum = this.number(value(pcCase, 'max_psu_length', 'maximum_psu_length'));
    if (!length || !maximum) {
      findings.push({ level: 'error', rule: 'psu-case-length', message: 'Нельзя проверить длину блока питания: в характеристиках недостаточно данных.' });
    } else if (length > maximum) {
      findings.push({ level: 'error', rule: 'psu-case-length', message: `Длина блока питания превышает доступное место в корпусе. (${length} мм > ${maximum} мм)` });
    }
  }
  private coolerCapacityCheck(cpu: Component | undefined, cooler: Component | undefined, findings: Finding[], value: (item: Component | undefined, ...keys: string[]) => string | undefined) {
    if (!cpu || !cooler) return;
    const cpuTdp = this.number(value(cpu, 'tdp', 'power'));
    const capacity = this.number(value(cooler, 'cooling_capacity', 'max_tdp', 'tdp'));
    if (!cpuTdp || !capacity) {
      findings.push({ level: 'error', rule: 'cpu-cooler-tdp', message: 'Нельзя проверить мощность охлаждения: не указан TDP процессора или рассеиваемая мощность кулера.' });
    } else if (capacity < cpuTdp) {
      findings.push({ level: 'error', rule: 'cpu-cooler-tdp', message: `Кулер рассчитан на ${capacity} Вт, а TDP процессора составляет ${cpuTdp} Вт.` });
    }
  }
  private aioCaseCheck(cooler: Component | undefined, pcCase: Component | undefined, findings: Finding[], value: (item: Component | undefined, ...keys: string[]) => string | undefined) {
    if (!cooler || !pcCase) return;
    const size = this.number(value(cooler, 'aio_radiator_size', 'radiator_size'));
    const coolingType = value(cooler, 'cooling_method', 'type', 'aio_design') ?? '';
    const isAio = coolingType ? liquidCooling(coolingType) : Boolean(size);
    if (!isAio) return;
    if (!size) {
      findings.push({ level: 'error', rule: 'aio-case', message: 'Нельзя проверить СЖО: у кулера не указан размер радиатора.' });
      return;
    }
    const supported = value(pcCase, 'supported_aio_radiator_sizes', 'aio_radiator_sizes', 'aio_support');
    if (!supported) {
      findings.push({ level: 'error', rule: 'aio-case', message: 'Нельзя проверить СЖО: у корпуса не указаны поддерживаемые размеры радиатора.' });
    } else if (!this.supportsSize(supported, size)) {
      findings.push({ level: 'error', rule: 'aio-case', message: `Корпус не поддерживает радиатор СЖО ${size} мм.` });
    }
  }
  private gpuPowerConnectorCheck(gpu: Component | undefined, psu: Component | undefined, specs: Map<string, SpecMap>, findings: Finding[], value: (item: Component | undefined, ...keys: string[]) => string | undefined) {
    if (!gpu || !psu) return;
    const required = value(gpu, 'power_connectors', 'gpu_power_connectors');
    if (!required) {
      findings.push({ level: 'error', rule: 'gpu-power-connectors', message: 'Нельзя проверить питание видеокарты: у видеокарты не указаны разъёмы питания.' });
      return;
    }
    const requirements = this.powerConnectorRequirements(required);
    if (!requirements.length) return;
    const psuSpecs = specs.get(psu.id) ?? {};
    const connectorKeys = Object.keys(psuSpecs).filter((key) => /^pcie_(?:6|6\+2|8)_pin$|^pcie_gen5$/i.test(key));
    if (!connectorKeys.length) {
      findings.push({ level: 'error', rule: 'gpu-power-connectors', message: 'Нельзя проверить питание видеокарты: у блока питания не указаны разъёмы PCIe.' });
      return;
    }
    let six = this.number(psuSpecs.pcie_6_pin);
    let eight = this.number(psuSpecs.pcie_8_pin);
    let universal = this.number(psuSpecs['pcie_6+2_pin']);
    let gen5 = this.number(psuSpecs.pcie_gen5);
    const consume = (kind: '6' | '8' | '12vhpwr') => {
      if (kind === '12vhpwr') { if (gen5) { gen5--; return true; } return false; }
      if (kind === '8') { if (eight) { eight--; return true; } if (universal) { universal--; return true; } return false; }
      if (six) { six--; return true; } if (universal) { universal--; return true; } return false;
    };
    if (requirements.every(consume)) return;
    findings.push({ level: 'error', rule: 'gpu-power-connectors', message: `Блоку питания не хватает разъёмов PCIe для видеокарты: требуется ${required}.` });
  }
  private gpuRecommendedPowerCheck(gpu: Component | undefined, psu: Component | undefined, findings: Finding[], value: (item: Component | undefined, ...keys: string[]) => string | undefined) {
    if (!gpu || !psu) return;
    const recommended = this.number(value(gpu, 'recommended_psu_wattage', 'recommended_power_supply'));
    const output = this.number(value(psu, 'wattage'));
    if (!recommended) return;
    if (!output) {
      findings.push({ level: 'error', rule: 'gpu-recommended-power', message: 'Нельзя проверить рекомендуемую мощность видеокарты: у блока питания не заполнено поле мощности.' });
    } else if (output < recommended) {
      findings.push({ level: 'error', rule: 'gpu-recommended-power', message: `Видеокарта рекомендует блок питания от ${recommended} Вт, выбранный БП имеет ${output} Вт.` });
    }
  }
  private powerConnectorRequirements(raw: string): Array<'6' | '8' | '12vhpwr'> {
    if (/^(?:нет|no|none|не требуется)$/i.test(raw.trim())) return [];
    const requirements: Array<'6' | '8' | '12vhpwr'> = [];
    const pattern = /(?:(\d+)\s*[x×х]\s*)?(?:(16|6\s*\+\s*2|8|6)\s*[- ]?pin(?:\s*\(12v(?:hpwr|-2x6)\))?|(12v(?:hpwr|-2x6)))/gi;
    for (const match of raw.matchAll(pattern)) {
      const count = Number(match[1] ?? 1);
      const kind = match[3] || match[2] === '16' ? '12vhpwr' : /^6\s*\+/i.test(match[2]) || match[2] === '8' ? '8' : '6';
      for (let index = 0; index < Math.min(count, 100); index++) requirements.push(kind);
    }
    return requirements;
  }
  private moduleCount(value: string | undefined) { return Math.max(1, this.number(value)); }
  private ramFormFactor(value: string) { return /so[-\s]?dimm/i.test(value) ? 'SO-DIMM' : /\bdimm\b/i.test(value) ? 'DIMM' : ''; }
  private supportsSize(list: string, size: number) { return new RegExp(`(?:^|[^0-9])${size}(?:\\s*мм)?(?:$|[^0-9])`, 'i').test(list); }
  private sizeCheck(a: Component | undefined, aKeys: string[], b: Component | undefined, bKeys: string[], rule: string, message: string, actualLabel: string, maximumLabel: string, findings: Finding[], value: (item: Component | undefined, ...keys: string[]) => string | undefined) { if (!a || !b) return; const actual = this.number(value(a, ...aKeys)); const maximum = this.number(value(b, ...bKeys)); if (!actual || !maximum) { const missing = [!actual && actualLabel, !maximum && maximumLabel].filter(Boolean).join(' и '); findings.push({ level: 'error', rule, message: `Нельзя проверить габариты: не указана ${missing}.` }); } else if (actual > maximum) findings.push({ level: 'error', rule, message: `${message} (${actual} мм > ${maximum} мм)` }); }
}
