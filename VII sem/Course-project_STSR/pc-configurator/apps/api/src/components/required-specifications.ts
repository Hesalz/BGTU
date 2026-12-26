import type { CategoryRequirement } from './entities/category-requirement.entity';

type Field = Pick<CategoryRequirement, 'key' | 'label' | 'kind' | 'condition'>;
const field = (key: string, label: string, kind = 'text', condition: string | null = null): Field => ({ key, label, kind, condition });
const socket = field('socket', 'Сокет');
const power = field('tdp', 'Тепловыделение (TDP), Вт', 'positive');
const memory = field('memory_type', 'Тип памяти', 'ddr');
const form = field('form_factor', 'Форм-фактор');

const categories: Record<string, Field[]> = {
  cpu: [socket, power],
  motherboard: [socket, memory, form, field('memory_slots', 'Слоты оперативной памяти', 'positiveCount'),
    field('max_memory', 'Максимальный объём памяти, ГБ', 'positive'), field('m_2_slots', 'Разъёмы M.2', 'count'),
    field('sata_ports', 'Порты SATA', 'count'), field('pcie_x16_slots', 'Слоты PCIe x16', 'count'),
    field('pcie_version', 'Версия PCI Express', 'generation'),
    field('m_2_interface', 'Интерфейс M.2 (SATA или поколение PCIe)', 'm2interface', 'hasM2')],
  ram: [memory, field('form_factor', 'Форм-фактор модуля', 'dimm'), field('capacity', 'Общий объём комплекта, ГБ', 'positive'),
    field('module_count', 'Количество модулей', 'positiveCount')],
  gpu: [field('interface', 'Интерфейс и поколение PCIe', 'generation'), field('length', 'Длина видеокарты, мм', 'positive'),
    power, field('power_connectors', 'Разъёмы питания (например, 2x8 pin или «нет»)', 'connectors')],
  storage: [field('interface', 'Интерфейс накопителя', 'driveInterface'), field('form_factor', 'Форм-фактор накопителя')],
  cooling: [field('cooling_method', 'Метод охлаждения', 'cooling'), field('supported_sockets', 'Поддерживаемые сокеты'),
    field('cooling_capacity', 'Рассеиваемая мощность, Вт', 'positive'),
    field('height', 'Высота кулера, мм', 'positive', 'air'), field('aio_radiator_size', 'Размер радиатора СЖО, мм', 'positive', 'liquid')],
  psu: [field('wattage', 'Мощность блока питания, Вт', 'positive'), form, field('length', 'Длина блока питания, мм', 'positive'),
    field('pcie_6_pin', 'Разъёмы PCIe 6 pin', 'count'), field('pcie_8_pin', 'Разъёмы PCIe 8 pin', 'count'),
    field('pcie_6+2_pin', 'Разъёмы PCIe 6+2 pin', 'count'), field('pcie_gen5', 'Разъёмы PCIe Gen5 (16 pin)', 'count')],
  case: [field('supported_motherboard_form_factors', 'Поддерживаемые форм-факторы плат'),
    field('supported_power_supply_form_factors', 'Поддерживаемые форм-факторы БП'),
    field('max_video_card_length', 'Максимальная длина видеокарты, мм', 'positive'),
    field('max_cpu_cooler_height', 'Максимальная высота кулера, мм', 'positive'), field('max_psu_length', 'Максимальная длина БП, мм', 'positive'),
    field('internal_2_5_bays', 'Отсеки 2,5″', 'count'), field('internal_3_5_bays', 'Отсеки 3,5″', 'count'),
    field('combined_2_5_3_5_bays', 'Комбинированные отсеки 2,5/3,5″', 'count'),
    field('supported_aio_radiator_sizes', 'Размеры радиаторов СЖО, мм (или «нет»)', 'radiators')],
};

export const fieldsForCategory = (slug: string) => Object.hasOwn(categories, slug) ? categories[slug] : [field('type', 'Тип компонента')];
const aliases: Record<string, string[]> = {
  socket: ['Сокет', 'Сокет процессора', 'cpu_socket'], tdp: ['power', 'теплопакет','энергопотребление','Базовая расчетная тепловая мощность (TDP)','Потребляемая мощность','Тепловыделение (TDP)','thermal_design_power'],
  memory_type: ['ram_type','Тип памяти','Тип'], form_factor: ['Форм-фактор','memory_form_factor','drive_form_factor','power_supply_form_factor','Тип'],
  memory_slots: ['ram_slots','dimm_slots','Количество слотов памяти'], max_memory: ['maximum_memory','Максимальный объём памяти'],
  m_2_slots: ['m2_slots','nvme_slots','M.2','Слоты M.2'], sata_ports: ['sata_slots','SATA 3.0','Разъёмы SATA'],
  pcie_version: ['Версия PCI Express','pcie_slots'], pcie_x16_slots: ['pci_express_x16_slots','Всего PCI Express x16'],
  m_2_interface: ['m2_interface','m_2_pcie','m2_pcie','storage_specifications','Спецификации накопителей'],
  length: ['gpu_length','psu_length','Длина','Длина видеокарты'], height: ['cooler_height','Высота кулера','Высота (толщина)'],
  interface: ['Интерфейс','pcie_interface','storage_interface','connection_interface'],
  capacity: ['memory_capacity','size','Общий объем','Общий объём'], module_count: ['memory_module_count','набор','Количество модулей'],
  cooling_method: ['Метод охлаждения','type','Тип'], supported_sockets: ['socket','Сокет','Совместимые сокеты','Поддерживаемые сокеты'],
  cooling_capacity: ['max_tdp','tdp','Рассеиваемая мощность (TDP)'], aio_radiator_size: ['radiator_size','Типоразмер СЖО'],
  wattage: ['Мощность'], power_connectors: ['gpu_power_connectors','Разъёмы питания'],
  supported_motherboard_form_factors: ['motherboard_form_factors','Совместимые материнские платы','Поддерживаемые платы'],
  supported_power_supply_form_factors: ['power_supply_form_factor','Форм-фактор блока питания'],
  max_video_card_length: ['Макс. длина видеокарты','Максимальная длина видеокарты'], max_cpu_cooler_height: ['Макс. высота процессорного кулера','Максимальная высота кулера'],
  max_psu_length: ['maximum_psu_length','Макс. длина блока питания'],
  internal_2_5_bays: ['bays_2_5','Отсеки 2.5 дюймов'], internal_3_5_bays: ['bays_3_5','Отсеки 3.5 дюймов (внутренние)'],
  combined_2_5_3_5_bays: ['combined_bays','Комбинированные отсеки 2.5/3.5"'],
  supported_aio_radiator_sizes: ['aio_radiator_sizes','aio_support','Поддерживаемые размеры СЖО','Поддержка жидкостного охлаждения'],
};

export const liquidCooling = (value: string) => /сжо|жидкост|водян|liquid|water|aio/i.test(value);
export function pcieGeneration(value: string) {
  const match = value.match(/(?:PCI(?:e|\s*Express)|Gen)\s*(?:x\s*\d+\b\s*)?(?:Gen\s*)?([1-7])(?:\.0)?(?!\d)/i)
    ?? value.match(/^\s*([1-7])(?:\.0)?\s*$/);
  return match ? Number(match[1]) : 0;
}
const absent = /^(?:нет|none|no|не требуется)$/i;
const normalize = (key: string) => key.trim().toLowerCase().replace(/ё/g, 'е').replace(/[\s-]+/g, '_');

function normalizeValue({ kind, key }: Field, raw: unknown): string | number | undefined {
  const value = Array.isArray(raw) && raw.every(v => typeof v === 'string' || typeof v === 'number') ? raw.join(', ') : raw;
  if (typeof value !== 'string' && typeof value !== 'number') return;
  const s = String(value).trim();
  if (!s || /^(?:[-–—?]+|n\/?a|unknown|null|undefined|неизвестно|не указан[оа]?|нет данных)$/i.test(s)) return;
  if (absent.test(s)) return kind === 'count' ? 0 : ['connectors','radiators'].includes(kind) ? 'нет' : undefined;
  switch (kind) {
    case 'count': case 'positiveCount': case 'positive': {
      const match = s.match(/^(\d+(?:[.,]\d+)?)\s*(.*?)$/);
      if (!match) return;
      const units = kind !== 'positive' ? /^(?:шт\.?|модул(?:ь|я|ей))$/i
        : ['tdp', 'wattage', 'cooling_capacity'].includes(key) ? /^(?:Вт|W)$/i
        : ['capacity', 'max_memory'].includes(key) ? /^(?:ГБ|GB)$/i : /^(?:мм|mm)$/i;
      if (match[2] && !units.test(match[2])) return;
      const n = Number(match[1].replace(',', '.'));
      return Number.isFinite(n) && (kind === 'positive' || Number.isSafeInteger(n)) && (kind === 'count' || n > 0) ? n : undefined;
    }
    case 'ddr': return s.match(/\b(?:LP)?DDR[1-6][LX]?\b/i)?.[0].toUpperCase();
    case 'dimm': return /so[-\s]?dimm/i.test(s) ? 'SO-DIMM' : /\bdimm\b/i.test(s) ? 'DIMM' : undefined;
    case 'generation': return pcieGeneration(s) ? s : undefined;
    case 'm2interface': return pcieGeneration(s) ? s : /^SATA\b/i.test(s) ? 'SATA' : undefined;
    case 'driveInterface':
      if (/PCI(?:e|\s*Express)|NVMe/i.test(s)) return pcieGeneration(s) ? s : undefined;
      return /SATA|SAS|IDE|USB/i.test(s) ? s : undefined;
    case 'cooling': return liquidCooling(s) ? 'жидкостное' : /воздуш|air/i.test(s) ? 'воздушное' : undefined;
    case 'radiators': return /\b\d{2,3}\b/.test(s) ? s : undefined;
    case 'connectors': return /(?:6|8|16)\s*[- ]?pin|12v(?:hpwr|-2x6)/i.test(s) ? s : undefined;
    default: return /[a-zа-яё0-9]/i.test(s) ? s : undefined;
  }
}

export function prepareSpecifications(fields: Field[], input: Record<string, unknown>, strict = false) {
  const indexed = new Map(Object.entries(input).map(([key, value]) => [normalize(key), value]));
  const required: Record<string, string | number> = {};
  const missing: string[] = [];
  for (const f of fields) {
    // A generic source "Тип" is a form factor only for RAM, where DIMM is validated.
    const keys = strict && Object.prototype.hasOwnProperty.call(input, f.key) ? [f.key] : [f.key, f.label, ...(aliases[f.key] ?? [])].filter(key => key !== 'Тип' || f.kind !== 'text');
    for (const key of keys) {
      const value = normalizeValue(f, indexed.get(normalize(key)));
      if (value !== undefined) { required[f.key] = value; break; }
    }
  }
  for (const f of fields) {
    const liquid = liquidCooling(String(required.cooling_method ?? ''));
    if ((f.condition === 'air' && liquid) || (f.condition === 'liquid' && !liquid) ||
        (f.condition === 'hasM2' && !Number(required.m_2_slots))) { delete required[f.key]; continue; }
    if (required[f.key] === undefined) missing.push(f.label);
  }
  return { required, missing };
}
