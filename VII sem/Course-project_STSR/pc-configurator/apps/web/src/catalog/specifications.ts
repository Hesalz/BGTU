import type { ComponentItem, RequiredField } from "./types";

type SpecEntry = { key: string; label: string; value: string };

export const specificationLabels: Record<string, string> = {
  socket: "Сокет",
  supported_sockets: "Поддерживаемые сокеты",
  cores: "Ядра",
  total: "Количество ядер",
  threads: "Потоки",
  chipset: "Чипсет",
  chipset_manufacturer: "Производитель чипсета",
  form_factor: "Форм-фактор",
  case_type: "Тип корпуса",
  supported_motherboard_form_factors: "Поддерживаемые форм-факторы плат",
  memory_type: "Тип памяти",
  memory: "Объём памяти",
  capacity: "Ёмкость",
  speed: "Скорость памяти",
  memory_speed: "Скорость памяти",
  memory_slots: "Слоты памяти",
  max_memory: "Максимальный объём памяти",
  tdp: "Тепловыделение (TDP)",
  wattage: "Мощность",
  efficiency: "Сертификат эффективности",
  modular: "Модульные кабели",
  storage_type: "Тип накопителя",
  interface: "Интерфейс",
  sequential_read: "Последовательное чтение",
  sequential_write: "Последовательная запись",
  max_video_card_length: "Максимальная длина видеокарты",
  max_cpu_cooler_height: "Максимальная высота кулера",
  internal_3_5_bays: "Отсеки 3,5 дюйма",
  internal_2_5_bays: "Отсеки 2,5 дюйма",
  expansion_slots: "Слоты расширения",
  side_panel: "Боковая панель",
  has_transparent_side_panel: "Прозрачная боковая панель",
  front_panel_usb: "Разъёмы на передней панели",
  dimensions: "Размеры",
  volume: "Объём корпуса",
  color: "Цвет",
  lighting: "Подсветка",
  backlight: "Подсветка",
  fan_size: "Размер вентилятора",
  included_fans: "Вентиляторы в комплекте",
  dust_filters: "Пылевые фильтры",
  noise_level: "Уровень шума",
  length: "Длина",
  height: "Высота",
  width: "Ширина",
  base_clock: "Базовая частота",
  boost_clock: "Максимальная частота",
  frequency: "Частота",
  cache: "Кэш",
  lithography: "Техпроцесс",
  codename: "Кодовое имя",
  microarchitecture: "Микроархитектура",
  package_contents: "Комплектация",
  gpu_base_clock: "Базовая частота GPU",
  gpu_boost_clock: "Максимальная частота GPU",
  gpu_clock: "Частота GPU",
  shader_cores: "Потоковые процессоры",
  ray_tracing_cores: "Ядра трассировки лучей",
  ray_tracing: "Трассировка лучей",
  memory_bus_width: "Разрядность шины памяти",
  occupies_slots: "Занимает слотов",
  power_connectors: "Разъёмы питания",
  display_outputs: "Видеовыходы",
  module_count: "Количество модулей",
  module_capacity: "Объём одного модуля",
  pcie_slots: "Слоты PCIe",
  m_2_slots: "Слоты M.2",
  wifi: "Wi‑Fi",
  bluetooth: "Bluetooth",
  power_phases: "Фазы питания",
  voltage: "Напряжение",
  controller: "Контроллер",
  flash_memory: "Тип флеш-памяти",
  random_read_iops: "Случайное чтение (IOPS)",
  random_write_iops: "Случайная запись (IOPS)",
  ps5_compatible: "Совместимость с PS5",
  fan_count: "Количество вентиляторов",
  series: "Серия",
  variant: "Вариант",
  releaseyear: "Год выпуска",
  release_year: "Год выпуска",
  part_numbers: "Артикулы",
  cas_latency: "CAS Latency",
  timings: "Тайминги",
  ecc: "Поддержка ECC",
  registered: "Тип модулей",
  heat_spreader: "Радиатор охлаждения",
  rgb: "RGB-подсветка",
  profile_support: "Поддерживаемые профили разгона",
  ram_type: "Тип памяти",
  supported_power_supply_form_factors:
    "Поддерживаемые форм-факторы блока питания",
  power_supply: "Блок питания",
};
const hiddenSpecificationKeys = new Set([
  "opendb_id",
  "identifiers",
  "general_product_information",
  "retailer_listings",
  "version",
  "region",
  "pricing_enabled",
  "verified",
  "source_product_id",
  "channel",
  "source",
  "type",
  "value",
  "manufacturer_url",
  "url",
  "website",
  "product_url",
]);
const hiddenValuePattern = /https?:\/\//i;
const structuredOnlinerFactPattern =
  /^(?:20\d{2}\s*г(?:\.|од)?[,;]|сокет\s+|\d+\s+яд(?:ер|ра)[,.].*\d+\s+поток|частота\s+\d|кэш\s+\d|техпроцесс\s+\d|поддержка\s+(?:ddr|lpddr)|(?:tdp|тепловыделение)\s*\d|matx\b|mini[- ]?itx\b|чипсет(?:\s|$)|память\s+\d+xddr|слоты\s*:|\d+xm\.2\b|802\.11|\d+(?:\s*\+\s*\d+)*\s*фаз\s*питания|\d+\s*(?:гб|gb|тб|tb)(?:\s*$|\s*g?ddr)|\d+\s*модул|cl\s*\d+|тайминги(?:\s|$)|напряжение(?:\s|$)|pci(?:e|\s+express)\s*[\d.]|контроллер(?:\s|$)|микросхемы(?:\s|$)|последовательный\s+доступ|случайный\s+доступ|совместимост[ьи]\s+с\s+ps5|2[.,]5\"|3[.,]5\"|\d+\s*мгц(?:\s*\/\s*\d+\s*мгц)?|\d+\s*(?:sp|rt[ -]?ядер)|трассировк[аи]\s+луч|\d+\s*бит(?:\s|$)|\d+(?:[.,]5)?\s*слот(?:а|ов)?(?:\s|$)|питани[ея]\s+(?:\d+\s*pin|нет)(?:\s|$)|(?:hdmi|displayport|vga|dvi)(?:\s*[,/]\s*(?:hdmi|displayport|vga|dvi))+)/i;

function normalizeSpecKey(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .replace(/[\s-]+/g, "_")
    .toLowerCase();
}

/** Converts known compact facts from older Onliner imports for display and comparison. */
function normalizeLegacyOnlinerFacts(source: unknown, category: string): unknown {
  if (!source || typeof source !== "object" || Array.isArray(source)) return source;
  const specifications = { ...(source as Record<string, unknown>) };
  const facts = Object.entries(specifications)
    .filter(([key, value]) => /^onliner_fact_\d+$/i.test(key) && typeof value === "string")
    .map(([, value]) => String(value));
  const text = facts.join(", ");
  const setIfMissing = (key: string, value: string | number | boolean | undefined) => {
    if (value !== undefined && value !== "" && specifications[key] == null) specifications[key] = value;
  };
  const videoMemory = text.match(/(\d+(?:[.,]\d+)?)\s*ГБ\s*(G?DDR\d(?:X)?)/i);
  if (videoMemory) {
    setIfMissing("memory", Number(videoMemory[1].replace(",", ".")));
    setIfMissing("memory_type", videoMemory[2].toUpperCase());
  }
  setIfMissing("socket", text.match(/сокет\s+([^,;]+)/i)?.[1]?.trim());
  if (typeof specifications.socket === "string")
    specifications.socket = specifications.socket.replace(/^(?:AMD|Intel)\s+/i, "");
  const cpuCores = text.match(/(\d+)\s*яд(?:ер|ра)(?:[^\d]{0,24}(\d+)\s*поток)?/i);
  if (cpuCores) {
    setIfMissing("cores", cpuCores[1]);
    setIfMissing("threads", cpuCores[2]);
  }
  setIfMissing("cache", text.match(/кэш\s+([^,;]+)/i)?.[1]?.trim());
  setIfMissing("lithography", text.match(/техпроцесс\s+([^,;]+)/i)?.[1]?.trim());
  setIfMissing("tdp", text.match(/(?:tdp|теплопакет|энергопотребление)\s*(\d+(?:[.,]\d+)?)\s*(?:w|вт)/i)?.[1]);
  const cpuClocks = text.match(/частота\s*(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)\s*ГГц/i);
  if (cpuClocks) {
    setIfMissing("boost_clock", cpuClocks[1]);
    setIfMissing("base_clock", cpuClocks[2]);
  }
  setIfMissing("memory_type", text.match(/(?:поддержка|тип памяти)\s*(DDR\d(?:L|X)?)/i)?.[1]?.toUpperCase());
  setIfMissing("memory_slots", text.match(/(\d+)\s*слот(?:а|ов)?\s*(?:оперативной\s*)?памяти/i)?.[1]);
  const boardMemory = text.match(/память\s+(\d+)x(DDR[3-5](?:\s+\w+)?)/i);
  if (boardMemory) {
    setIfMissing("memory_slots", boardMemory[1]);
    setIfMissing("memory_type", boardMemory[2].match(/DDR[3-5]/i)?.[0]?.toUpperCase());
  }
  const boardForm = text.match(/\b(mATX|Micro-ATX|Mini[- ]?ITX|E-ATX|ATX)\b/i)?.[1];
  if (boardForm) setIfMissing("form_factor", /^mATX$/i.test(boardForm) ? "Micro-ATX" : /^mini[- ]?itx$/i.test(boardForm) ? "Mini-ITX" : boardForm);
  setIfMissing("chipset", text.match(/чипсет\s+([^,;]+)/i)?.[1]?.trim());
  setIfMissing("pcie_slots", text.match(/слоты\s*:\s*([^,;]+)/i)?.[1]?.trim());
  setIfMissing("m_2_slots", text.match(/(\d+)xM\.2\b/i)?.[1]);
  setIfMissing("wifi", text.match(/(802\.11\w+(?:\s*\(Wi-Fi\s*[^)]*\))?)/i)?.[1]);
  setIfMissing("bluetooth", text.match(/(Bluetooth\s*[\d.]+)/i)?.[1]);
  setIfMissing("power_phases", text.match(/(\d+(?:\s*\+\s*\d+)*)\s*фаз\s*питания/i)?.[1]);
  setIfMissing("max_memory", text.match(/(?:до|максимум)\s*(\d+)\s*ГБ\s*(?:оперативной\s*)?памяти/i)?.[1]);
  if (["ram", "storage"].includes(category)) {
    const capacity = text.match(/(\d+(?:[.,]\d+)?)\s*(ТБ|TB|ГБ|GB)/i);
    if (capacity) {
      const amount = Number(capacity[1].replace(",", "."));
      setIfMissing("capacity", /тб|tb/i.test(capacity[2]) ? amount * 1024 : amount);
    }
  }
  setIfMissing("module_count", text.match(/(\d+)\s*модул(?:я|ей)(?:\s|$)/i)?.[1]);
  setIfMissing("module_capacity", text.match(/по\s*(\d+(?:[.,]\d+)?)\s*(?:ГБ|GB)/i)?.[1]);
  setIfMissing("cas_latency", text.match(/\bCL\s*(\d+)\b/i)?.[1]);
  setIfMissing("timings", text.match(/тайминги\s+([\d-]+)/i)?.[1]);
  setIfMissing("voltage", text.match(/напряжение\s*([\d.,]+\s*В)/i)?.[1]);
  setIfMissing("sequential_read", text.match(/(?:чтени[ея]|read)\s*(?:до)?\s*(\d+(?:[.,]\d+)?)\s*(?:МБ\/с|MB\/s)/i)?.[1]);
  setIfMissing("sequential_write", text.match(/(?:запис[ьи]|write)\s*(?:до)?\s*(\d+(?:[.,]\d+)?)\s*(?:МБ\/с|MB\/s)/i)?.[1]);
  const sequential = text.match(/последовательный\s+доступ\s*:\s*(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)\s*(?:МБайт|МБ|MB)\/с/i);
  if (sequential) {
    setIfMissing("sequential_read", sequential[1]);
    setIfMissing("sequential_write", sequential[2]);
  }
  const random = text.match(/случайный\s+доступ\s*:\s*(\d+)\s*\/\s*(\d+)\s*IOps/i);
  if (random) {
    setIfMissing("random_read_iops", random[1]);
    setIfMissing("random_write_iops", random[2]);
  }
  setIfMissing("controller", text.match(/контроллер\s+([^,;]+)/i)?.[1]?.trim());
  setIfMissing("flash_memory", text.match(/микросхемы\s+([^,;]+)/i)?.[1]?.trim());
  setIfMissing("interface", text.match(/\b(PCI(?:e|\s+Express)\s*[\d.]+\s*x\d+|SATA\s*[\d.]*)\b/i)?.[1]);
  setIfMissing("form_factor", text.match(/(M\.2\s*\d{4}|2[.,]5\"|3[.,]5\")/i)?.[1]);
  if (/совместимост[ьи]\s+с\s+PS5/i.test(text)) setIfMissing("ps5_compatible", true);
  setIfMissing("supported_sockets", text.match(/(?:сокет(?:ы|а)?|совместим(?:ость|ые сокеты))\s*[:—-]?\s*([^,;]+)/i)?.[1]?.trim());
  setIfMissing("height", text.match(/высот[аы]\s*(\d+(?:[.,]\d+)?)\s*мм/i)?.[1]);
  const clocks = text.match(/(\d+(?:[.,]\d+)?)\s*МГц\s*\/\s*(\d+(?:[.,]\d+)?)\s*МГц/i);
  if (clocks) {
    setIfMissing("gpu_base_clock", clocks[1]);
    setIfMissing("gpu_boost_clock", clocks[2]);
  }
  if (!clocks) setIfMissing("gpu_clock", text.match(/(?:^|[,;])\s*(\d+(?:[.,]\d+)?)\s*МГц\b/i)?.[1]);
  setIfMissing("shader_cores", text.match(/(\d+)\s*sp\b/i)?.[1]);
  setIfMissing("ray_tracing_cores", text.match(/(\d+)\s*RT[ -]?ядер/i)?.[1]);
  if (/трассировк[аи]\s+луч/i.test(text)) setIfMissing("ray_tracing", true);
  setIfMissing("memory_bus_width", text.match(/(\d+)\s*бит(?:\s|$)/i)?.[1]);
  setIfMissing("occupies_slots", text.match(/(\d+(?:[.,]5)?)\s*слот(?:а|ов)?(?:\s|$)/i)?.[1]);
  setIfMissing("power_connectors", text.match(/питани[ея]\s*([^,;]+)/i)?.[1]?.trim());
  setIfMissing("display_outputs", text.match(/\b(?:HDMI|DisplayPort|VGA|DVI)(?:\s*[,/]\s*(?:HDMI|DisplayPort|VGA|DVI))+/i)?.[0]);
  return specifications;
}

export function readSpecifications(item: ComponentItem): Record<string, unknown> {
  if (!item.specifications?.trim()) return {};
  let source: unknown;
  try {
    source = JSON.parse(item.specifications);
  } catch {
    source = Object.fromEntries(
      item.specifications.split(/\r?\n/).flatMap((line) => {
        const match = line.match(/^\s*([^:：]+)\s*[:：]\s*(.+)\s*$/);
        return match ? [[match[1].trim(), match[2].trim()]] : [];
      }),
    );
  }
  return source && typeof source === "object" && !Array.isArray(source)
    ? source as Record<string, unknown> : {};
}

export function activeRequirements(fields: RequiredField[], values: Record<string, unknown>) {
  return fields.filter(field => {
    if (field.condition === "air") return values.cooling_method === "воздушное";
    if (field.condition === "liquid") return values.cooling_method === "жидкостное";
    if (field.condition === "hasM2") return Number(values.m_2_slots) > 0;
    return true;
  });
}

const cardSpecLimit = 4;
// Mandatory properties always take precedence over additional details.
const cardPriority = [
  "wattage", "socket", "cooling_method", "interface", "memory_type", "form_factor",
  "capacity", "module_count", "length", "tdp", "memory_slots", "max_memory",
  "supported_motherboard_form_factors", "supported_power_supply_form_factors",
  "max_video_card_length", "max_cpu_cooler_height", "pcie_6+2_pin",
  "m_2_slots", "sata_ports", "pcie_x16_slots", "pcie_version", "m_2_interface",
];
const cardLabels: Record<string, string> = {
  tdp: "TDP", cooling_capacity: "Теплоотвод", supported_sockets: "Сокеты",
  max_memory: "Макс. объём ОЗУ", capacity: "Объём комплекта", module_count: "Модулей в комплекте",
  pcie_version: "Версия PCIe", aio_radiator_size: "Радиатор СЖО",
  power_connectors: "Питание", m_2_interface: "Интерфейс M.2",
  pcie_6_pin: "PCIe 6 pin", pcie_8_pin: "PCIe 8 pin", "pcie_6+2_pin": "PCIe 6+2 pin",
  pcie_gen5: "PCIe Gen5 (16 pin)", supported_motherboard_form_factors: "Платы",
  supported_power_supply_form_factors: "Форм-фактор БП", max_psu_length: "Длина БП до",
  max_cpu_cooler_height: "Высота кулера до", max_video_card_length: "Длина видеокарты до",
  internal_2_5_bays: "Отсеки 2,5″", internal_3_5_bays: "Отсеки 3,5″",
  combined_2_5_3_5_bays: "Общие отсеки 2,5/3,5″", supported_aio_radiator_sizes: "Радиаторы СЖО, мм",
};

// Imports can supply both a canonical key and a localized name for the same property.
const cardExtras: Record<string, { keys: string[]; label: string; unit?: string }[]> = {
  cpu: [
    { keys: ["total", "cores", "количество_ядер", "ядра", "число_ядер"], label: "Ядра" },
    { keys: ["threads", "максимальное_количество_потоков", "количество_потоков", "потоки", "число_потоков"], label: "Потоки" },
    { keys: ["base_clock", "базовая_тактовая_частота", "базовая_частота"], label: "Базовая частота", unit: "ГГц" },
    { keys: ["boost_clock", "максимальная_частота"], label: "Макс. частота", unit: "ГГц" },
  ],
  storage: [
    { keys: ["capacity", "ёмкость", "емкость", "объём", "объем"], label: "Ёмкость", unit: "ГБ" },
    { keys: ["sequential_read", "скорость_последовательного_чтения", "последовательное_чтение"], label: "Чтение", unit: "МБ/с" },
    { keys: ["storage_type", "тип_накопителя"], label: "Тип накопителя" },
    { keys: ["flash_memory", "тип_микросхем_flash"], label: "Тип памяти" },
  ],
};

export function catalogSpecifications(item: ComponentItem, fields: RequiredField[]) {
  const values = readSpecifications(item);
  const priority = (key: string) => {
    const index = cardPriority.indexOf(key);
    return index < 0 ? cardPriority.length : index;
  };
  const specs = activeRequirements(fields, values)
    .sort((a, b) => priority(a.key) - priority(b.key))
    .flatMap(({ key, label }) => {
      const raw = values[key];
      if (raw == null || raw === "") return [];
      const unit = label.match(/, (Вт|ГБ|мм)$/)?.[1];
      const name = cardLabels[key] ?? specificationLabels[key] ?? (unit ? label.slice(0, -unit.length - 2) : label);
      const value = unit && /^\d+(?:[.,]\d+)?$/.test(String(raw)) ? `${raw} ${unit}` : String(raw);
      return [{ key, label: name, value }];
    }).slice(0, cardSpecLimit);
  if (specs.length === cardSpecLimit) return specs;

  const extras = getSpecificationEntries(item, values);
  const excluded = new Set(fields.flatMap(field => [
    field.key, field.label, specificationLabels[field.key] ?? field.label,
  ]).map(normalizeSpecKey));
  for (const { keys, label, unit } of cardExtras[item.category] ?? []) {
    const entry = keys.map(key => extras.find(extra => extra.key === key)).find(Boolean);
    if (!entry || keys.some(key => excluded.has(key))) continue;
    const value = unit && /^\d+(?:[.,]\d+)?$/.test(entry.value) ? `${entry.value} ${unit}` : entry.value;
    specs.push({ key: entry.key, label, value });
    if (specs.length === cardSpecLimit) return specs;
    keys.forEach(key => excluded.add(key));
  }
  for (const entry of extras) {
    const name = normalizeSpecKey(entry.label);
    if (excluded.has(entry.key) || excluded.has(name) || /^(onliner_|icecat_|opendb_)/.test(entry.key)) continue;
    specs.push(entry);
    if (specs.length === cardSpecLimit) break;
    excluded.add(name);
  }
  return specs;
}

export function getSpecificationEntries(item: ComponentItem, values = readSpecifications(item)): SpecEntry[] {
  const source = normalizeLegacyOnlinerFacts(values, item.category);
  const entries: SpecEntry[] = [];
  const add = (key: string, value: unknown) => {
    const normalized = normalizeSpecKey(key);
    if (
      hiddenSpecificationKeys.has(normalized) ||
      value == null ||
      value === ""
    )
      return;
    if (typeof value === "object") {
      if (Array.isArray(value)) {
        const printable = value
          .filter(
            (v) =>
              v != null &&
              typeof v !== "object" &&
              !hiddenValuePattern.test(String(v)),
          )
          .map(String);
        if (printable.length)
          entries.push({
            key: normalized,
            label: keyToLabel(key),
            value: printable.join(", "),
          });
      } else {
        const obj = value as Record<string, unknown>;
        if (normalized === "metadata") {
          for (const metaKey of [
            "series",
            "variant",
            "releaseYear",
            "part_numbers",
          ])
            if (obj[metaKey] != null) add(metaKey, obj[metaKey]);
        } else if (normalized === "cores") {
          if (obj.total != null) add("total", obj.total);
          if (obj.threads != null) add("threads", obj.threads);
          Object.entries(obj)
            .filter(([child]) => !["total", "threads"].includes(child))
            .forEach(([child, childValue]) => add(child, childValue));
        } else {
          Object.entries(obj).forEach(([childKey, childValue]) =>
            add(childKey, childValue),
          );
        }
      }
      return;
    }
    let shown = String(value).trim();
    if (!shown || hiddenValuePattern.test(shown)) return;
    if (typeof value === "boolean") shown = value ? "Да" : "Нет";
    if (
      normalized === "capacity" &&
      ["ram", "storage"].includes(item.category) &&
      !/гб|gb/i.test(shown)
    )
      shown += " ГБ";
    if (
      [
        "max_video_card_length",
        "max_cpu_cooler_height",
        "length",
        "height",
        "width",
      ].includes(normalized) &&
      /^\d+(\.\d+)?$/.test(shown)
    )
      shown += " мм";
    if (["wattage", "tdp"].includes(normalized) && /^\d+(\.\d+)?$/.test(shown))
      shown += " Вт";
    if (normalized === "memory" && typeof value === "number") shown += " ГБ";
    const label =
      normalized === "microarchitecture" && /\b(?:oem|box)\b|без\s+(?:коробки|кулера)/i.test(shown)
        ? "Комплектация"
        : keyToLabel(key);
    entries.push({ key: normalized, label, value: shown });
  };
  if (source && typeof source === "object" && !Array.isArray(source)) {
    Object.entries(source as Record<string, unknown>).forEach(([key, value]) =>
      add(key, value),
    );
  }
  const seen = new Set<string>();
  const primarySocket = entries.find((entry) => entry.label === "Сокет")?.value;
  const sameSocketOnly = (value: string) => {
    if (!primarySocket) return false;
    const listed = value
      .split(/[,;/|]/)
      .map((socket) => socket.trim().toLowerCase())
      .filter(Boolean);
    return listed.length === 1 && listed[0] === primarySocket.trim().toLowerCase();
  };
  return entries.filter((entry) => {
    // Старые импорты сохраняли тот же факт и как onliner_fact_N, и как
    // нормализованное поле. Скрываем только уже распознанные дубли: прочие
    // факты Onliner (например комплектацию) остаются в карточке.
    if (
      /^onliner_fact_\d+$/i.test(normalizeSpecKey(entry.label)) &&
      structuredOnlinerFactPattern.test(entry.value)
    )
      return false;
    if (entry.label === "Поддерживаемые сокеты" && sameSocketOnly(entry.value))
      return false;
    const key = `${entry.label.toLowerCase()}|${entry.value.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function keyToLabel(key: string): string {
  const normalized = normalizeSpecKey(key);
  return (
    specificationLabels[normalized] ??
    normalized
      .split("_")
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ")
  );
}

function specificationGroup(label: string): string {
  const value = label.toLowerCase();
  if (
    /ядра|потоки|частот|тепловыдел|tdp|энергопотреб|мощност|скорость памяти|cas latency|тайминг|чтени|записи|профил/.test(
      value,
    )
  )
    return "Производительность";
  if (
    /сокет|чипсет|тип памяти|слоты памяти|максимальный объём памяти|поддерживаем|интерфейс|ecc|registered/.test(
      value,
    )
  )
    return "Совместимость и подключение";
  if (
    /форм-фактор|длина|высота|ширина|размер|отсек|цвет|подсвет|радиатор|вентилятор|боковая панель|корпус|объём корпуса|rgb/.test(
      value,
    )
  )
    return "Конструкция и внешний вид";
  if (
    /серия|вариант|год выпуска|артикул|производитель|сертификат эффективности|модульные кабели/.test(
      value,
    )
  )
    return "Дополнительные сведения";
  return "Основные характеристики";
}

export function groupSpecifications(
  entries: SpecEntry[],
): { title: string; entries: SpecEntry[] }[] {
  const order = [
    "Основные характеристики",
    "Производительность",
    "Совместимость и подключение",
    "Конструкция и внешний вид",
    "Дополнительные сведения",
  ];
  const groups = new Map<string, SpecEntry[]>();
  entries.forEach((entry) => {
    const group = specificationGroup(entry.label);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(entry);
  });
  return order
    .filter((title) => groups.has(title))
    .map((title) => ({ title, entries: groups.get(title)! }));
}
