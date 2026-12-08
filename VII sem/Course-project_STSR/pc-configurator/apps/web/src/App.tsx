import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, MouseEvent } from "react";
import {
  Activity,
  ArrowRight,
  Box,
  CircuitBoard,
  Cpu,
  Fan,
  HardDrive,
  MemoryStick,
  Plus,
  ShieldCheck,
  Search,
  SlidersHorizontal,
  Zap,
  X,
  Pencil,
  Trash2,
  LogIn,
  LogOut,
  Save,
  Bookmark,
  Minus,
  AlertTriangle,
  CheckCircle2,
  Info,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Camera,
  Settings,
} from "lucide-react";

type HealthResponse = { status: string; service: string; timestamp: string };
type Category = {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
  displayOrder?: number;
  componentCount?: number;
};
type ComponentItem = {
  id: string;
  category: string;
  categoryId: string | null;
  categoryEntity?: Category | null;
  manufacturer: string;
  model: string;
  description: string | null;
  price: number | null;
  powerW: number | null;
  specifications: string | null;
  imageUrl: string | null;
  imageUrls?: string | null;
  imagePreviewUrl?: string | null;
  imagePreviewUrls?: string | null;
  priceOffers?: string | null;
  manufacturerPartNumber?: string | null;
  priceSource?: string | null;
  priceUrl?: string | null;
  priceUpdatedAt?: string | null;
  imageSource?: string | null;
};
type AuthUser = {
  id: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: "USER" | "ADMIN";
};

type RealtimeChange = {
  resource: "catalog" | "categories" | "configurations" | "profile" | "administration";
  ownerId?: string;
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
type SavedConfiguration = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt?: string;
  components: ComponentItem[];
  totalPrice: number;
  totalPowerW: number;
  compatibilityStatus?: CompatibilityResult["status"];
  compatibilityErrorCount?: number;
};
type SpecEntry = { label: string; value: string };
type ComponentForm = {
  categoryId: string;
  manufacturer: string;
  model: string;
  description: string;
  price: string;
  powerW: string;
  specifications: string;
  imageUrl: string;
  imageUrls: string;
};
type CompatibilityFinding = {
  level: "error" | "warning" | "info";
  rule: string;
  message: string;
};
type CompatibilityResult = {
  status: "compatible" | "incompatible" | "needs-data";
  findings: CompatibilityFinding[];
};
type ReplacementSuggestion = {
  targetComponentId: string;
  rule: string;
  candidates: Array<{ component: ComponentItem; improvement: "better" | "equal" | "compatible"; priceDifferencePercent: number }>;
  priceMatch?: "within-range" | "nearest";
  message: string | null;
};
type AdminUser = {
  id: string;
  email: string;
  displayName: string | null;
  role: "USER" | "ADMIN";
  createdAt: string;
  configurationCount: number;
};
type AdminConfiguration = {
  id: string;
  name: string;
  ownerId: string;
  ownerEmail: string;
  ownerName: string | null;
  componentCount: number;
  components: ComponentItem[];
  totalPrice: number;
  totalPowerW: number;
  createdAt: string;
  updatedAt: string;
};
type CharacteristicFilter = {
  label: string;
  unit: string;
  labels: RegExp;
  fromPower?: boolean;
};
type SpecificationFilter = { key: string; label: string; placeholder: string };

const enrichmentStageLabels: Record<string, string> = {
  icecat: 'Изображения Icecat / Onliner',
  'onliner-part-numbers': 'Артикулы товаров Onliner',
  opendb: 'Характеристики BuildCores OpenDB',
  'icecat-specifications': 'Характеристики Open Icecat',
};

function formatRemainingTime(seconds: number | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 1) return null;
  const rounded = Math.ceil(seconds);
  if (rounded < 60) return `≈ ${rounded} сек.`;
  const minutes = Math.floor(rounded / 60);
  const restSeconds = rounded % 60;
  if (minutes < 60) return `≈ ${minutes} мин${restSeconds >= 30 ? ' 30 сек.' : ''}`;
  const hours = Math.floor(minutes / 60);
  return `≈ ${hours} ч ${minutes % 60} мин`;
}

const characteristicFilters: Record<string, CharacteristicFilter> = {
  cpu: { label: "Частота от", unit: "ГГц", labels: /базов.*частот/i },
  // OpenDB stores GPU VRAM under `memory`, which is rendered as «Объём памяти».
  gpu: {
    label: "Видеопамять от",
    unit: "ГБ",
    labels: /^(память видеокарты|объём памяти)$/i,
  },
  motherboard: {
    label: "Слотов памяти от",
    unit: "шт.",
    labels: /слот.*памят/i,
  },
  ram: {
    label: "Объём памяти от",
    unit: "ГБ",
    labels: /объём|ёмкост|capacity/i,
  },
  storage: { label: "Ёмкость от", unit: "ГБ", labels: /ёмкост|capacity/i },
  cooling: { label: "Высота до", unit: "мм", labels: /^высота$/i },
  psu: {
    label: "Мощность от",
    unit: "Вт",
    labels: /мощност|wattage/i,
    fromPower: true,
  },
  case: {
    label: "Место для GPU от",
    unit: "мм",
    labels: /максимальн.*длин.*видеокарт/i,
  },
};

const categorySpecificationFilters: Record<string, SpecificationFilter[]> = {
  cpu: [
    { key: "socket", label: "Сокет", placeholder: "AM5, AM4, LGA1700" },
    { key: "memory_type", label: "Тип памяти", placeholder: "DDR5" },
  ],
  motherboard: [
    { key: "socket", label: "Сокет", placeholder: "AM5, LGA1851" },
    { key: "memory_type", label: "Тип памяти", placeholder: "DDR5" },
    { key: "form_factor", label: "Форм-фактор", placeholder: "ATX, Micro-ATX" },
  ],
  gpu: [
    { key: "memory_type", label: "Тип памяти", placeholder: "GDDR6" },
    { key: "interface", label: "Интерфейс", placeholder: "PCI Express 4.0" },
    { key: "power_connectors", label: "Питание", placeholder: "8 pin, 12VHPWR" },
  ],
  ram: [
    { key: "memory_type", label: "Тип памяти", placeholder: "DDR5, DDR4" },
    { key: "form_factor", label: "Форм-фактор", placeholder: "DIMM, SO-DIMM" },
  ],
  storage: [
    { key: "storage_type", label: "Тип накопителя", placeholder: "SSD, HDD" },
    { key: "form_factor", label: "Форм-фактор", placeholder: "M.2, 2.5\"" },
    { key: "interface", label: "Интерфейс", placeholder: "PCI Express, SATA" },
  ],
  cooling: [
    { key: "supported_sockets", label: "Сокет", placeholder: "AM5, LGA1700" },
    { key: "cooling_method", label: "Тип охлаждения", placeholder: "воздушное, жидкостное" },
  ],
  psu: [
    { key: "form_factor", label: "Форм-фактор", placeholder: "ATX, SFX" },
    { key: "modular", label: "Модульный", placeholder: "да" },
  ],
  case: [
    { key: "form_factor", label: "Тип корпуса", placeholder: "Mid Tower" },
    { key: "supported_motherboard_form_factors", label: "Платы", placeholder: "ATX, Micro-ATX" },
    { key: "supported_power_supply_form_factors", label: "БП", placeholder: "ATX, SFX" },
  ],
};

const specificationLabels: Record<string, string> = {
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

function getSpecificationEntries(item: ComponentItem): SpecEntry[] {
  if (!item.specifications?.trim()) return [];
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
  source = normalizeLegacyOnlinerFacts(source, item.category);
  const entries: SpecEntry[] = [];
  const add = (key: string, value: unknown, parent = "") => {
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
            label: specificationLabels[normalized] ?? keyToLabel(key),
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
            .forEach(([child, childValue]) => add(child, childValue, key));
        } else {
          Object.entries(obj).forEach(([childKey, childValue]) =>
            add(childKey, childValue, key),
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
        :
      specificationLabels[normalized] ??
      (parent ? keyToLabel(key) : keyToLabel(key));
    entries.push({ label, value: shown });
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

function descriptionText(value: string | null): string {
  return (value ?? "")
    .replace(/^Импортировано из BuildCores OpenDB\.\s*/i, "")
    .replace(/(?:Страница|Сайт) производителя\s*:\s*https?:\/\/\S+/gi, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s*[·|]\s*[·|]\s*/g, " · ")
    .replace(/^\s*[·|]\s*|\s*[·|]\s*$/g, "")
    .trim();
}

function formatSpecificationsForEdit(item: ComponentItem): string {
  return getSpecificationEntries(item)
    .map((entry) => `${entry.label}: ${entry.value}`)
    .join("\n");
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

function groupSpecifications(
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

const emptyForm: ComponentForm = {
  categoryId: "",
  manufacturer: "",
  model: "",
  description: "",
  price: "",
  powerW: "",
  specifications: "",
  imageUrl: "",
  imageUrls: "",
};
const categoryIcons: Record<string, typeof Cpu> = {
  cpu: Cpu,
  gpu: CircuitBoard,
  motherboard: SlidersHorizontal,
  ram: MemoryStick,
  storage: HardDrive,
  cooling: Fan,
  psu: Zap,
  case: Box,
};
const multiQuantityCategories = new Set(["ram", "cooling", "storage"]);
const catalogPageSize = 24;

function getComponentIcon(item: ComponentItem): typeof Cpu {
  const category = (
    item.categoryEntity?.slug ??
    item.category ??
    ""
  ).toLowerCase();
  const categoryName = (item.categoryEntity?.name ?? "").toLowerCase();
  if (category === "gpu" || /видеокарт|графическ/.test(categoryName))
    return CircuitBoard;
  if (category === "motherboard" || /материнск/.test(categoryName))
    return SlidersHorizontal;
  if (category === "ram" || /оперативн.*памят/.test(categoryName))
    return MemoryStick;
  if (category === "storage" || /накопител|ssd|hdd/.test(categoryName))
    return HardDrive;
  if (category === "cooling" || /охлажден|кулер/.test(categoryName)) return Fan;
  if (category === "psu" || /блок питания/.test(categoryName)) return Zap;
  if (category === "case" || /корпус/.test(categoryName)) return Box;
  return categoryIcons[category] ?? Cpu;
}

function getComponentImages(item: ComponentItem): string[] {
  const values: string[] = [];
  if (item.imageUrls) {
    try {
      const parsed: unknown = JSON.parse(item.imageUrls);
      if (Array.isArray(parsed))
        values.push(
          ...parsed.filter(
            (value): value is string => typeof value === "string",
          ),
        );
    } catch {
      /* Older records may not have a gallery yet. */
    }
  }
  if (item.imageUrl) values.unshift(item.imageUrl);
  return [...new Set(values.filter((url) => /^https?:\/\//i.test(url)))];
}

function getComponentPreviewImages(item: ComponentItem): string[] {
  const values: string[] = [];
  if (item.imagePreviewUrls) {
    try {
      const parsed: unknown = JSON.parse(item.imagePreviewUrls);
      if (Array.isArray(parsed))
        values.push(
          ...parsed.filter(
            (value): value is string => typeof value === "string",
          ),
        );
    } catch {
      /* Older records may not have preview images yet. */
    }
  }
  if (item.imagePreviewUrl) values.unshift(item.imagePreviewUrl);
  if (!values.length) return getComponentImages(item);
  return [...new Set(values.filter((url) => /^https?:\/\//i.test(url)))];
}

function getPriceOffers(
  item: ComponentItem,
): { shop: string; price: number; url: string | null }[] {
  if (!item.priceOffers) return [];
  try {
    const parsed: unknown = JSON.parse(item.priceOffers);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (offer): offer is { shop: string; price: number; url: string | null } =>
        Boolean(offer) &&
        typeof offer.shop === "string" &&
        Number.isFinite(Number(offer.price)),
    );
  } catch {
    return [];
  }
}

function App() {
  const [apiStatus, setApiStatus] = useState<"checking" | "online" | "offline">(
    "checking",
  );
  const [categories, setCategories] = useState<Category[]>([]);
  const [components, setComponents] = useState<ComponentItem[]>([]);
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>(
    {},
  );
  const [detailsItem, setDetailsItem] = useState<ComponentItem | null>(null);
  const [detailsImageIndex, setDetailsImageIndex] = useState(0);
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [characteristicMin, setCharacteristicMin] = useState("");
  const [characteristicMax, setCharacteristicMax] = useState("");
  const [manufacturerFilters, setManufacturerFilters] = useState<string[]>([]);
  const [specificationFilters, setSpecificationFilters] = useState<Record<string, string>>({});
  const [specificationFilterOptions, setSpecificationFilterOptions] = useState<Record<string, string[]>>({});
  const [manufacturerMenuOpen, setManufacturerMenuOpen] = useState(false);
  const [catalogSort, setCatalogSort] = useState<'name' | 'price-asc' | 'price-desc'>('name');
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ComponentItem | null>(null);
  const [form, setForm] = useState<ComponentForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(() => {
    try {
      const raw = localStorage.getItem("pc-configurator-user");
      return raw ? (JSON.parse(raw) as AuthUser) : null;
    } catch {
      return null;
    }
  });
  const [authToken, setAuthToken] = useState<string>(
    () => localStorage.getItem("pc-configurator-token") ?? "",
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileEmail, setProfileEmail] = useState("");
  const [profileDisplayName, setProfileDisplayName] = useState("");
  const [profileCurrentPassword, setProfileCurrentPassword] = useState("");
  const [profileNewPassword, setProfileNewPassword] = useState("");
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(null);
  const [profileError, setProfileError] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [selectedComponents, setSelectedComponents] = useState<ComponentItem[]>(
    [],
  );
  const [compatibility, setCompatibility] =
    useState<CompatibilityResult | null>(null);
  const [compatibilityError, setCompatibilityError] = useState("");
  const [replacementSuggestion, setReplacementSuggestion] = useState<ReplacementSuggestion | null>(null);
  const [replacementLoadingFor, setReplacementLoadingFor] = useState<string | null>(null);
  const catalogSyncRef = useRef<() => void>(() => undefined);
  const selectedComponentsSyncRef = useRef<() => void>(() => undefined);
  const configurationsSyncRef = useRef<() => void>(() => undefined);
  const profileSyncRef = useRef<() => void>(() => undefined);
  const administrationSyncRef = useRef<() => void>(() => undefined);
  const [configurationName, setConfigurationName] = useState("Моя сборка");
  const [savedConfigurations, setSavedConfigurations] = useState<
    SavedConfiguration[]
  >([]);
  const [comparisonIds, setComparisonIds] = useState<string[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [adminConfigurations, setAdminConfigurations] = useState<
    AdminConfiguration[]
  >([]);
  const [adminPageOpen, setAdminPageOpen] = useState(false);
  const [adminConfigurationOwnerId, setAdminConfigurationOwnerId] = useState<string | null>(null);
  const [adminUserSearch, setAdminUserSearch] = useState("");
  const [adminCategories, setAdminCategories] = useState<Category[]>([]);
  const [categoryEditor, setCategoryEditor] = useState<{ category: Category | null; name: string; slug: string; description: string } | null>(null);
  const [adminError, setAdminError] = useState("");
  const [
    pendingConfigurationConfirmation,
    setPendingConfigurationConfirmation,
  ] = useState<{
    action: "delete" | "replace" | "clear";
    configuration?: SavedConfiguration;
  } | null>(null);
  const [configurationMessage, setConfigurationMessage] = useState("");
  const [configurationBusy, setConfigurationBusy] = useState(false);
  const [openDbImportBusy, setOpenDbImportBusy] = useState(false);
  const [catalogImportSource, setCatalogImportSource] = useState<'opendb' | 'onliner' | 'specifications'>('onliner');
  const [catalogEnrichmentBusy, setCatalogEnrichmentBusy] = useState(false);
  const [onlinerProgress, setOnlinerProgress] = useState<{ processed: number; total: number; inserted?: number; updatedPrices: number; skipped: number; failed: number; stage?: string; estimatedRemainingSeconds?: number; addedImages?: number; notFound?: number; accessDenied?: number; noPartNumber?: number; noImages?: number; unchanged?: number; lastMessage?: string } | null>(null);
  const importTimingRef = useRef<{ stage: string; startedAt: number } | null>(null);
  const importObservedRunningRef = useRef(false);
  const catalogRequestRef = useRef(0);
  const [importMessage, setImportMessage] = useState("");
  const [catalogDataImportOpen, setCatalogDataImportOpen] = useState(false);
  const [catalogDataSource, setCatalogDataSource] = useState("");
  const [catalogDataFile, setCatalogDataFile] = useState<File | null>(null);
  const [catalogDataBusy, setCatalogDataBusy] = useState(false);
  const [catalogDataError, setCatalogDataError] = useState("");
  const [catalogImportMenuOpen, setCatalogImportMenuOpen] = useState(false);
  const [activeNav, setActiveNav] = useState<
    "catalog" | "builder" | "saved-configurations"
  >("catalog");
  const navigationLockRef = useRef(false);
  const navigationTimerRef = useRef<number | null>(null);
  const profileControlRef = useRef<HTMLDivElement>(null);
  const manufacturerFilterRef = useRef<HTMLDivElement>(null);
  const catalogImportMenuRef = useRef<HTMLDivElement>(null);
  const isAdmin = authUser?.role === "ADMIN";
  const activeCategory = categories.find(
    (category) => category.id === categoryId,
  );
  const activeCharacteristicFilter = activeCategory
    ? characteristicFilters[activeCategory.slug]
    : undefined;
  const activeSpecificationFilters = activeCategory
    ? categorySpecificationFilters[activeCategory.slug] ?? []
    : [];
  const specificationFiltersToken = JSON.stringify(specificationFilters);
  const categoryComponents = useMemo(() => categoryId
    ? components.filter((item) => item.categoryId === categoryId || item.categoryEntity?.id === categoryId || item.category === activeCategory?.slug)
    : components, [components, categoryId, activeCategory?.slug]);
  const manufacturers = specificationFilterOptions.manufacturer ?? [];
  const characteristicBounds = useMemo(() => {
    const filter = activeCharacteristicFilter;
    if (!filter) return { min: 0, max: 0 };
    const values = categoryComponents.map((item) => {
      const raw = filter.fromPower && item.powerW != null ? String(item.powerW) : getSpecificationEntries(item).find((entry) => filter.labels.test(entry.label))?.value;
      const value = Number(raw?.replace(',', '.').match(/\d+(?:\.\d+)?/)?.[0]);
      return Number.isFinite(value) ? value : null;
    }).filter((value): value is number => value != null);
    return values.length ? { min: Math.min(...values), max: Math.max(...values) } : { min: 0, max: 0 };
  }, [categoryComponents, activeCharacteristicFilter]);
  const filteredComponents = useMemo(() => {
    const filter = activeCharacteristicFilter;
    let result = manufacturerFilters.length ? categoryComponents.filter((item) => manufacturerFilters.includes(item.manufacturer)) : categoryComponents;
    if (filter && (characteristicMin !== "" || characteristicMax !== "")) result = result.filter((item) => {
      const entries = getSpecificationEntries(item);
      const raw =
        filter.fromPower && item.powerW != null
          ? String(item.powerW)
          : entries.find((entry) => filter.labels.test(entry.label))?.value;
      const numeric = Number(
        raw?.replace(",", ".").match(/\d+(?:\.\d+)?/)?.[0],
      );
      return Number.isFinite(numeric) && (characteristicMin === '' || numeric >= Number(characteristicMin)) && (characteristicMax === '' || numeric <= Number(characteristicMax));
    });
    return result;
  }, [
    categoryComponents,
    activeCharacteristicFilter,
    characteristicMin,
    characteristicMax,
    manufacturerFilters,
    catalogSort,
  ]);
  const catalogPageCount = Math.max(
    1,
    Math.ceil(catalogTotal / catalogPageSize),
  );
  const visibleComponents = filteredComponents;

  function goToCatalogPage(page: number, scrollToTop = false) {
    const nextPage = Math.min(Math.max(Math.trunc(page), 1), catalogPageCount);
    if (nextPage === catalogPage) return;
    setCatalogPage(nextPage);
    if (scrollToTop) {
      document.getElementById("catalog-pagination-top")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }

  useEffect(() => {
    const updateActiveSection = () => {
      // While smooth navigation is in progress, keep the clicked item active.
      // Otherwise intermediate section positions can flicker the active class.
      if (navigationLockRef.current) return;
      // Determine the active link from section start positions rather than their
      // heights: the build list is an inner scrollable element inside the builder.
      const marker = window.scrollY + 110;
      const topOf = (id: string) => {
        const element = document.getElementById(id);
        return element
          ? element.getBoundingClientRect().top + window.scrollY
          : Number.POSITIVE_INFINITY;
      };
      const builderTop = topOf("builder");
      const savedConfigurationsTop = topOf("saved-configurations");
      if (marker >= savedConfigurationsTop - 40)
        setActiveNav("saved-configurations");
      else if (marker >= builderTop - 40) setActiveNav("builder");
      else setActiveNav("catalog");
    };
    window.addEventListener("scroll", updateActiveSection, { passive: true });
    window.addEventListener("hashchange", updateActiveSection);
    updateActiveSection();
    return () => {
      window.removeEventListener("scroll", updateActiveSection);
      window.removeEventListener("hashchange", updateActiveSection);
      if (navigationTimerRef.current !== null)
        window.clearTimeout(navigationTimerRef.current);
    };
  }, []);

  function navigateToSection(
    event: MouseEvent<HTMLAnchorElement>,
    sectionId: "catalog" | "builder" | "saved-configurations",
  ) {
    event.preventDefault();
    setActiveNav(sectionId);
    navigationLockRef.current = true;
    if (navigationTimerRef.current !== null)
      window.clearTimeout(navigationTimerRef.current);
    const scrollToTarget = () => {
      const target = document.getElementById(sectionId);
      if (!target) return;
      window.history.replaceState(null, "", `#${sectionId}`);
      window.scrollTo({ top: Math.max(0, target.getBoundingClientRect().top + window.scrollY - 24), behavior: "smooth" });
    };
    // Admin mode hides regular sections. Reveal the requested section before
    // measuring it, otherwise navigation has no visible target.
    if (adminPageOpen) {
      setAdminPageOpen(false);
      window.requestAnimationFrame(() => window.requestAnimationFrame(scrollToTarget));
    } else scrollToTarget();
    // Release the lock after the smooth-scroll animation has settled.
    navigationTimerRef.current = window.setTimeout(() => {
      navigationLockRef.current = false;
      navigationTimerRef.current = null;
    }, 900);
  }

  function authHeaders(json = false): HeadersInit {
    return {
      ...(json ? { "Content-Type": "application/json" } : {}),
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    };
  }

  async function submitAuth(event: FormEvent) {
    event.preventDefault();
    setAuthError("");
    const email = authEmail.trim().toLowerCase();
    if (!email) {
      setAuthError("Введите адрес электронной почты.");
      return;
    }
    if (!emailPattern.test(email) || email.length > 254) {
      setAuthError("Укажите корректный адрес электронной почты, например name@example.com.");
      return;
    }
    if (!authPassword) {
      setAuthError("Введите пароль.");
      return;
    }
    if (authPassword.length > 72) {
      setAuthError("Пароль не может быть длиннее 72 символов.");
      return;
    }
    if (authMode === "register" && authPassword.length < 8) {
      setAuthError("Для регистрации пароль должен содержать не менее 8 символов.");
      return;
    }
    setAuthEmail(email);
    try {
      const response = await fetch(
        `/api/v1/auth/${authMode === "login" ? "login" : "register"}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            authMode === "login"
              ? { email, password: authPassword }
              : {
                  email,
                  password: authPassword,
                },
          ),
        },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message ||
                `Не удалось выполнить ${authMode === "login" ? "вход" : "регистрацию"} (HTTP ${response.status})`,
        );
      if (!body?.accessToken || !body?.user)
        throw new Error(
          "Сервер вернул некорректный ответ. Проверьте журнал API.",
        );
      setAuthToken(body.accessToken);
      setAuthUser(body.user);
      localStorage.setItem("pc-configurator-token", body.accessToken);
      localStorage.setItem("pc-configurator-user", JSON.stringify(body.user));
      setAuthModalOpen(false);
      setAuthPassword("");
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : "Ошибка авторизации");
    }
  }

  function saveSession(token: string, user: AuthUser) {
    setAuthToken(token);
    setAuthUser(user);
    localStorage.setItem("pc-configurator-token", token);
    localStorage.setItem("pc-configurator-user", JSON.stringify(user));
  }

  function openProfile() {
    if (!authUser) return;
    setProfileEmail(authUser.email);
    setProfileDisplayName(authUser.displayName || "");
    setProfileAvatarUrl(authUser.avatarUrl);
    setProfileCurrentPassword("");
    setProfileNewPassword("");
    setProfileError("");
    setProfileMenuOpen(false);
    setProfileModalOpen(true);
  }

  async function selectProfileAvatar(file: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setProfileError("Выберите файл изображения.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setProfileError("Размер изображения не должен превышать 2 МБ.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setProfileAvatarUrl(
        typeof reader.result === "string" ? reader.result : null,
      );
      setProfileError("");
    };
    reader.readAsDataURL(file);
  }

  async function submitProfile(event: FormEvent) {
    event.preventDefault();
    setProfileError("");
    setProfileBusy(true);
    try {
      const response = await fetch("/api/v1/auth/me", {
        method: "PATCH",
        headers: authHeaders(true),
        body: JSON.stringify({
          displayName: profileDisplayName,
          email: profileEmail,
          currentPassword: profileCurrentPassword || undefined,
          newPassword: profileNewPassword || undefined,
          avatarUrl: profileAvatarUrl,
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message || "Не удалось обновить профиль.",
        );
      if (!body?.accessToken || !body?.user)
        throw new Error("Сервер вернул некорректный ответ.");
      saveSession(body.accessToken, body.user as AuthUser);
      setProfileModalOpen(false);
    } catch (e) {
      setProfileError(
        e instanceof Error ? e.message : "Не удалось обновить профиль.",
      );
    } finally {
      setProfileBusy(false);
    }
  }

  function logout() {
    setAuthToken("");
    setAuthUser(null);
    setSavedConfigurations([]);
    localStorage.removeItem("pc-configurator-token");
    localStorage.removeItem("pc-configurator-user");
    setModalOpen(false);
  }

  async function loadSavedConfigurations() {
    if (!authToken) {
      setSavedConfigurations([]);
      return;
    }
    try {
      const response = await fetch("/api/v1/configurations", {
        headers: authHeaders(),
      });
      if (!response.ok)
        throw new Error("Не удалось загрузить сохранённые конфигурации");
      setSavedConfigurations((await response.json()) as SavedConfiguration[]);
    } catch (e) {
      setConfigurationMessage(
        e instanceof Error ? e.message : "Ошибка загрузки конфигураций",
      );
    }
  }

  useEffect(() => {
    void loadSavedConfigurations();
  }, [authToken]);

  const loadAdministration = async () => {
    if (!authToken || !isAdmin) return;
    try {
      setAdminError("");
      const [usersResponse, configurationsResponse, categoriesResponse] =
        await Promise.all([
          fetch("/api/v1/admin/users", { headers: authHeaders() }),
          fetch("/api/v1/admin/configurations", { headers: authHeaders() }),
          fetch("/api/v1/admin/categories", { headers: authHeaders() }),
        ]);
      if (
        !usersResponse.ok ||
        !configurationsResponse.ok ||
        !categoriesResponse.ok
      )
        throw new Error("Не удалось загрузить административные данные");
      setAdminUsers((await usersResponse.json()) as AdminUser[]);
      setAdminConfigurations(
        (await configurationsResponse.json()) as AdminConfiguration[],
      );
      const categories = (await categoriesResponse.json()) as Category[];
      setAdminCategories(categories);
      setCategories(categories);
    } catch (e) {
      setAdminError(
        e instanceof Error
          ? e.message
          : "Не удалось загрузить административные данные",
      );
    }
  };

  useEffect(() => {
    void loadAdministration();
  }, [authToken, isAdmin]);

  async function updateUserRole(id: string, role: "USER" | "ADMIN") {
    try {
      const response = await fetch(`/api/v1/admin/users/${id}/role`, {
        method: "PATCH",
        headers: authHeaders(true),
        body: JSON.stringify({ role }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message || "Не удалось изменить роль");
      }
      await loadAdministration();
    } catch (e) {
      setAdminError(
        e instanceof Error ? e.message : "Не удалось изменить роль",
      );
    }
  }

  async function manageCategory(
    action: "create" | "rename" | "delete",
    category?: Category,
  ) {
    const name =
      action === "create"
        ? window.prompt("Название новой категории:")
        : action === "rename"
          ? window.prompt("Новое название категории:", category?.name)
          : null;
    if ((action === "create" || action === "rename") && !name?.trim()) return;
    try {
      const url =
        action === "create"
          ? "/api/v1/admin/categories"
          : `/api/v1/admin/categories/${category!.id}`;
      const response = await fetch(url, {
        method:
          action === "create"
            ? "POST"
            : action === "rename"
              ? "PATCH"
              : "DELETE",
        headers: authHeaders(action !== "delete"),
        body:
          action === "create"
            ? JSON.stringify({
                name: name!.trim(),
                slug: name!
                  .trim()
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, "-"),
              })
            : action === "rename"
              ? JSON.stringify({ name: name!.trim() })
              : undefined,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message || "Не удалось изменить справочник");
      }
      await loadAdministration();
    } catch (e) {
      setAdminError(
        e instanceof Error ? e.message : "Не удалось изменить справочник",
      );
    }
  }

  async function moveCategory(id: string, direction: -1 | 1) {
    const index = adminCategories.findIndex((category) => category.id === id);
    const next = index + direction;
    if (next < 0 || next >= adminCategories.length) return;
    const ordered = [...adminCategories]; [ordered[index], ordered[next]] = [ordered[next], ordered[index]];
    setAdminCategories(ordered);
    const response = await fetch('/api/v1/admin/categories/order', { method: 'PATCH', headers: authHeaders(true), body: JSON.stringify({ ids: ordered.map((category) => category.id) }) });
    if (!response.ok) { setAdminError('Не удалось изменить порядок категорий'); await loadAdministration(); return; }
    const updated = await response.json() as Category[]; setAdminCategories(updated); setCategories(updated);
  }

  async function saveCategoryEditor(event: FormEvent) {
    event.preventDefault(); if (!categoryEditor) return;
    const { category, name, slug, description } = categoryEditor;
    const response = await fetch(category ? `/api/v1/admin/categories/${category.id}` : '/api/v1/admin/categories', { method: category ? 'PATCH' : 'POST', headers: authHeaders(true), body: JSON.stringify(category ? { name, description } : { name, slug, description }) });
    if (!response.ok) { setAdminError('Не удалось сохранить категорию'); return; }
    setCategoryEditor(null); await loadAdministration();
  }

  useEffect(() => {
    if (!configurationMessage) return;
    const timeoutId = window.setTimeout(
      () => setConfigurationMessage(""),
      4500,
    );
    return () => window.clearTimeout(timeoutId);
  }, [configurationMessage]);

  useEffect(() => {
    if (!importMessage) return;
    const timeoutId = window.setTimeout(() => setImportMessage(""), 6000);
    return () => window.clearTimeout(timeoutId);
  }, [importMessage]);

  useEffect(() => {
    if (!catalogEnrichmentBusy && !openDbImportBusy) return;
    const updateProgress = async () => {
      const headers = authHeaders();
      const url = openDbImportBusy ? (catalogImportSource === 'onliner' ? '/api/v1/components/import/onliner-catalog/status' : catalogImportSource === 'specifications' ? '/api/v1/components/import/specifications-enrichment/status' : '/api/v1/components/import/opendb/status') : '/api/v1/components/import/catalog-enrichment/status';
      const value = await fetch(url, { headers }).then((response) => response.ok ? response.json() : null).catch(() => null);
      if (!value) return;

      if (value.running) importObservedRunningRef.current = true;
      if (!value.running && importObservedRunningRef.current) {
        if (openDbImportBusy) setOpenDbImportBusy(false);
        else setCatalogEnrichmentBusy(false);
      }

      const stage = value.stage ?? (openDbImportBusy ? catalogImportSource : 'onliner');
      const now = Date.now();
      if (!importTimingRef.current || importTimingRef.current.stage !== stage || value.processed === 0) {
        importTimingRef.current = { stage, startedAt: now };
      }
      const elapsedSeconds = (now - importTimingRef.current.startedAt) / 1000;
      const estimatedRemainingSeconds = value.processed > 0 && elapsedSeconds >= 1
        ? Math.max(0, (value.total - value.processed) / (value.processed / elapsedSeconds))
        : undefined;
      setOnlinerProgress({ ...value, processed: value.processed, total: value.total, updatedPrices: value.updatedPrices ?? value.updated ?? 0, skipped: value.skipped, failed: value.failed ?? 0, stage: value.stage, estimatedRemainingSeconds });
    };
    void updateProgress();
    const timer = window.setInterval(() => void updateProgress(), 700);
    return () => window.clearInterval(timer);
  }, [catalogEnrichmentBusy, openDbImportBusy, catalogImportSource, authToken]);

  useEffect(() => {
    if (!authToken || !isAdmin) return;
    let mounted = true;
    void (async () => {
      const headers = authHeaders();
      const readStatus = (url: string) => fetch(url, { headers }).then((response) => response.ok ? response.json() : null).catch(() => null);
      const [onlinerImport, specificationsEnrichment, enrichment] = await Promise.all([
        readStatus('/api/v1/components/import/onliner-catalog/status'),
        readStatus('/api/v1/components/import/specifications-enrichment/status'),
        readStatus('/api/v1/components/import/catalog-enrichment/status'),
      ]);
      if (!mounted) return;
      if (onlinerImport?.running) {
        importObservedRunningRef.current = true;
        setCatalogImportSource('onliner');
        setOnlinerProgress({ processed: onlinerImport.processed, total: onlinerImport.total, inserted: onlinerImport.inserted ?? 0, updatedPrices: onlinerImport.updatedPrices ?? onlinerImport.updated ?? 0, skipped: onlinerImport.skipped, failed: onlinerImport.failed ?? 0, stage: 'onliner-catalog' });
        setOpenDbImportBusy(true);
        return;
      }
      if (specificationsEnrichment?.running) {
        importObservedRunningRef.current = true;
        setCatalogImportSource('specifications');
        setOnlinerProgress({ ...specificationsEnrichment, processed: specificationsEnrichment.processed, total: specificationsEnrichment.total, updatedPrices: specificationsEnrichment.updatedPrices ?? specificationsEnrichment.updated ?? 0, skipped: specificationsEnrichment.skipped, failed: specificationsEnrichment.failed ?? 0, stage: specificationsEnrichment.stage });
        setOpenDbImportBusy(true);
        return;
      }
      if (!enrichment?.running) return;
      importObservedRunningRef.current = true;
      setOnlinerProgress({ ...enrichment, processed: enrichment.processed, total: enrichment.total, updatedPrices: enrichment.updatedPrices ?? enrichment.updated ?? 0, skipped: enrichment.skipped, failed: enrichment.failed ?? 0, stage: enrichment.stage });
      setCatalogEnrichmentBusy(true);
    })();
    return () => { mounted = false; };
  }, [authToken, isAdmin]);

  useEffect(() => {
    setCharacteristicMin("");
    setCharacteristicMax("");
    setManufacturerFilters([]);
    setSpecificationFilters({});
    setManufacturerMenuOpen(false);
  }, [categoryId]);

  useEffect(() => {
    if (!categoryId) {
      setSpecificationFilterOptions({});
      return;
    }
    let active = true;
    void fetch(`/api/v1/components/filter-options?categoryId=${encodeURIComponent(categoryId)}`)
      .then((response) => (response.ok ? response.json() : {}))
      .then((options) => { if (active) setSpecificationFilterOptions(options as Record<string, string[]>); })
      .catch(() => { if (active) setSpecificationFilterOptions({}); });
    return () => { active = false; };
  }, [categoryId]);

  useEffect(() => {
    setCatalogPage(1);
  }, [search, categoryId, characteristicMin, characteristicMax, manufacturerFilters, specificationFiltersToken, catalogSort, minPrice, maxPrice]);

  useEffect(() => {
    if (catalogPage > catalogPageCount) setCatalogPage(catalogPageCount);
  }, [catalogPage, catalogPageCount]);

  useEffect(() => {
    if (!selectedComponents.length) {
      setCompatibility(null);
      setCompatibilityError("");
      return;
    }
    let active = true;
    const check = async () => {
      try {
        setCompatibilityError("");
        const response = await fetch("/api/v1/components/compatibility", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            componentIds: selectedComponents.map((item) => item.id),
          }),
        });
        const body = await response.json().catch(() => null);
        if (!response.ok)
          throw new Error(
            Array.isArray(body?.message)
              ? body.message.join(", ")
              : body?.message || "Не удалось проверить совместимость.",
          );
        if (active) setCompatibility(body as CompatibilityResult);
      } catch (e) {
        if (active) {
          setCompatibility(null);
          setCompatibilityError(
            e instanceof Error
              ? e.message
              : "Не удалось проверить совместимость.",
          );
        }
      }
    };
    void check();
    return () => {
      active = false;
    };
  }, [selectedComponents]);

  function toggleSelectedComponent(item: ComponentItem) {
    setSelectedComponents((current) =>
      current.some((component) => component.id === item.id)
        ? current.filter((component) => component.id !== item.id)
        : [...current, item],
    );
    setConfigurationMessage("");
  }

  async function loadReplacementSuggestions(targetComponentId: string, rule: string) {
    setReplacementLoadingFor(targetComponentId);
    setReplacementSuggestion(null);
    try {
      const response = await fetch('/api/v1/components/compatibility/recommendations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ componentIds: selectedComponents.map((item) => item.id), targetComponentId, rule }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || 'Не удалось подобрать замену.');
      setReplacementSuggestion({ ...(body as Omit<ReplacementSuggestion, 'rule'>), rule });
    } catch (error) {
      setCompatibilityError(error instanceof Error ? error.message : 'Не удалось подобрать замену.');
    } finally {
      setReplacementLoadingFor(null);
    }
  }

  function applyReplacement(targetComponentId: string, replacement: ComponentItem) {
    setSelectedComponents((current) => current.map((item) => item.id === targetComponentId ? replacement : item));
    setReplacementSuggestion(null);
    setConfigurationMessage(`Компонент заменён на «${replacement.manufacturer} ${replacement.model}».`);
  }

  function replacementTargets(rule: string) {
    const categoryByRule: Record<string, string[]> = {
      'cpu-motherboard': ['cpu', 'motherboard'], memory: ['ram', 'motherboard'],
      // Replacing one repeated RAM item does not reduce its count in the build.
      // These conflicts are solved either by changing the motherboard or by the
      // dedicated quantity action displayed below.
      'memory-slots': ['motherboard'], 'memory-capacity': ['motherboard'],
      'storage-m2': ['storage', 'motherboard'], 'storage-sata': ['storage', 'motherboard'],
      'gpu-pcie': ['gpu', 'motherboard'], 'case-motherboard': ['case', 'motherboard'],
      'psu-case': ['psu', 'case'], 'psu-case-length': ['psu', 'case'],
      'gpu-case': ['gpu', 'case'], 'cooler-case': ['cooling', 'case'],
      'cpu-cooler': ['cooling', 'cpu'], 'cpu-cooler-tdp': ['cooling', 'cpu'],
      'aio-case': ['cooling', 'case'], power: ['psu'],
      'gpu-power-connectors': ['psu'], 'gpu-recommended-power': ['psu'],
      'storage-case-bays': ['storage', 'case'],
    };
    const concreteId = rule.startsWith('ram-form-factor-') ? rule.slice('ram-form-factor-'.length) : rule.startsWith('storage-pcie-') ? rule.slice('storage-pcie-'.length) : null;
    const categories = concreteId ? [rule.startsWith('ram-') ? 'ram' : 'storage'] : categoryByRule[rule] ?? [];
    return [...new Map(selectedComponents
      .filter((item) => concreteId ? item.id === concreteId : categories.includes(item.categoryEntity?.slug ?? item.category))
      .map((item) => [item.id, item])).values()];
  }

  function replacementCategoryLabel(item: ComponentItem) {
    const labels: Record<string, string> = { cpu: 'процессор', motherboard: 'материнскую плату', ram: 'оперативную память', gpu: 'видеокарту', case: 'корпус', psu: 'блок питания', cooling: 'охлаждение', storage: 'накопитель' };
    return item.categoryEntity?.name ?? labels[item.categoryEntity?.slug ?? item.category] ?? 'компонент';
  }

  function ramQuantityReduction(finding: CompatibilityFinding) {
    if (!['memory-slots', 'memory-capacity'].includes(finding.rule)) return null;
    const ramItems = [...new Map(selectedComponents
      .filter((item) => (item.categoryEntity?.slug ?? item.category) === 'ram')
      .map((item) => [item.id, item])).values()];
    if (ramItems.length !== 1) return null;
    const item = ramItems[0];
    const currentQuantity = selectedComponents.filter((selected) => selected.id === item.id).length;
    const numbers = finding.rule === 'memory-slots'
      ? finding.message.match(/модулей памяти:\s*(\d+).*?только\s*(\d+)/i)
      : finding.message.match(/Общий объём памяти\s*(\d+)\s*ГБ.*?лимит.*?\s*(\d+)\s*ГБ/i);
    if (!numbers) return null;
    const currentValue = Number(numbers[1]);
    const allowedValue = Number(numbers[2]);
    const nextQuantity = Math.floor(currentQuantity * allowedValue / currentValue);
    return nextQuantity >= 1 && nextQuantity < currentQuantity ? { item, nextQuantity } : null;
  }

  function clearCurrentBuild() {
    if (!selectedComponents.length) return;
    setPendingConfigurationConfirmation({ action: 'clear' });
  }

  function setComponentQuantity(item: ComponentItem, quantity: number) {
    const nextQuantity = Math.max(0, Math.min(10, Math.floor(quantity)));
    setSelectedComponents((current) => {
      const withoutItem = current.filter(
        (component) => component.id !== item.id,
      );
      return nextQuantity
        ? [...withoutItem, ...Array.from({ length: nextQuantity }, () => item)]
        : withoutItem;
    });
    setConfigurationMessage("");
  }

  async function saveConfiguration(existingOverride?: SavedConfiguration) {
    if (!authToken || !authUser) {
      setAuthMode("login");
      setAuthError("Войди или зарегистрируйся, чтобы сохранить сборку.");
      setAuthModalOpen(true);
      return;
    }
    if (!selectedComponents.length) {
      setConfigurationMessage(
        "Сначала добавь в сборку хотя бы одну комплектующую.",
      );
      return;
    }
    if (!configurationName.trim()) {
      setConfigurationMessage("Укажи название конфигурации.");
      return;
    }
    const normalizedName = configurationName.trim().toLocaleLowerCase("ru-RU");
    const existing =
      existingOverride ??
      savedConfigurations.find(
        (item) =>
          item.name.trim().toLocaleLowerCase("ru-RU") === normalizedName,
      );
    if (existing && !existingOverride) {
      setPendingConfigurationConfirmation({
        action: "replace",
        configuration: existing,
      });
      return;
    }
    setConfigurationBusy(true);
    setConfigurationMessage("");
    try {
      const payload = JSON.stringify({
        name: configurationName.trim(),
        componentIds: selectedComponents.map((item) => item.id),
      });
      const response = await fetch(
        existing
          ? `/api/v1/configurations/${existing.id}`
          : "/api/v1/configurations",
        {
          method: existing ? "PATCH" : "POST",
          headers: authHeaders(true),
          body: payload,
        },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message || "Не удалось сохранить конфигурацию",
        );
      setSavedConfigurations((current) =>
        existing
          ? [
              body as SavedConfiguration,
              ...current.filter((item) => item.id !== existing.id),
            ]
          : [body as SavedConfiguration, ...current],
      );
      setConfigurationMessage(
        existing
          ? `Сборка «${existing.name}» обновлена.`
          : "Конфигурация сохранена в аккаунте.",
      );
      // A saved configuration is now persisted independently; clear the
      // builder so the next selection starts a new build.
      setSelectedComponents([]);
      setCompatibility(null);
      setCompatibilityError("");
      setConfigurationName("Моя сборка");
    } catch (e) {
      setConfigurationMessage(
        e instanceof Error ? e.message : "Ошибка сохранения конфигурации",
      );
    } finally {
      setConfigurationBusy(false);
    }
  }

  async function deleteSavedConfiguration(id: string) {
    setConfigurationBusy(true);
    setConfigurationMessage("");
    try {
      const response = await fetch(`/api/v1/configurations/${id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!response.ok) throw new Error("Не удалось удалить конфигурацию");
      const deleted = savedConfigurations.find((item) => item.id === id);
      setSavedConfigurations((current) =>
        current.filter((item) => item.id !== id),
      );
      setPendingConfigurationConfirmation(null);
      setConfigurationMessage(
        deleted ? `Сборка «${deleted.name}» удалена.` : "Сборка удалена.",
      );
    } catch (e) {
      setPendingConfigurationConfirmation(null);
      setConfigurationMessage(
        e instanceof Error ? e.message : "Ошибка удаления конфигурации",
      );
    } finally {
      setConfigurationBusy(false);
    }
  }

  function confirmPendingConfigurationAction() {
    if (!pendingConfigurationConfirmation || configurationBusy) return;
    const pending = pendingConfigurationConfirmation;
    if (pending.action === "delete" && pending.configuration) {
      void deleteSavedConfiguration(pending.configuration.id);
    } else if (pending.action === "clear") {
      setSelectedComponents([]);
      setCompatibility(null);
      setCompatibilityError("");
      setConfigurationMessage("");
      setPendingConfigurationConfirmation(null);
    } else if (pending.configuration) {
      setPendingConfigurationConfirmation(null);
      void saveConfiguration(pending.configuration);
    }
  }

  function loadConfigurationIntoBuilder(configuration: SavedConfiguration) {
    setSelectedComponents(configuration.components);
    setConfigurationName(configuration.name);
    setConfigurationMessage(
      `Загружена сборка «${configuration.name}» в текущий редактор.`,
    );
    window.requestAnimationFrame(() => {
      document
        .getElementById("builder")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  async function enrichSpecifications() {
    if (!authToken || !isAdmin) return;
    if (
      !window.confirm(
        "Дополнить характеристики из BuildCores OpenDB и Open Icecat? Уже сохранённые характеристики, цены и изображения не будут изменены.",
      )
    )
      return;
    setCatalogImportSource('specifications');
    setOnlinerProgress({ processed: 0, total: 0, updatedPrices: 0, skipped: 0, failed: 0, stage: 'opendb' });
    importObservedRunningRef.current = false;
    setOpenDbImportBusy(true);
    setError("");
    setImportMessage("");
    try {
      const response = await fetch("/api/v1/components/import/specifications-enrichment", {
        method: "POST",
        headers: authHeaders(true),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message || `Импорт не выполнен (HTTP ${response.status})`,
        );
      await loadCategories();
      await loadComponents();
      setImportMessage(
        `Найдено артикулов Onliner: ${body.onlinerPartNumbers?.updated ?? 0}; добавлено характеристик OpenDB: ${body.openDb?.updated ?? 0}; Open Icecat: ${body.icecat?.updated ?? 0}. Существующие характеристики, цены и изображения не изменены.`,
      );
      document
        .getElementById("catalog")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Не удалось дополнить характеристики",
      );
    } finally {
      setOpenDbImportBusy(false);
    }
  }

  async function importOnlinerCatalog() {
    if (!authToken || !isAdmin) return;
    if (!window.confirm('Импортировать актуальные товары Onliner с ценами и всеми доступными изображениями?')) return;
    setCatalogImportSource('onliner');
    setOnlinerProgress({ processed: 0, total: 0, updatedPrices: 0, skipped: 0, failed: 0, stage: 'onliner-catalog' });
    setOpenDbImportBusy(true);
    setError('');
    setImportMessage('');
    try {
      const response = await fetch('/api/v1/components/import/onliner-catalog', { method: 'POST', headers: authHeaders(true) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || `Импорт не выполнен (HTTP ${response.status})`);
      await loadCategories();
      await loadComponents();
      setImportMessage(`Onliner: добавлено ${body.inserted ?? 0}, обновлено ${body.updated ?? 0}, пропущено ${body.skipped ?? 0}, ошибок ${body.failed ?? 0}. Галереи загружены одновременно с каталогом.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось импортировать каталог Onliner.');
    } finally {
      setOpenDbImportBusy(false);
    }
  }

  async function enrichCatalog() {
    setOnlinerProgress({ processed: 0, total: 0, updatedPrices: 0, skipped: 0, failed: 0, stage: 'icecat' });
    if (!authToken || !isAdmin) return;
    if (
      !window.confirm(
        "Добавить изображения Open Icecat только товарам без единого фото? Товары с уже сохранёнными изображениями не будут изменены.",
      )
    )
      return;
    importObservedRunningRef.current = false;
    setCatalogEnrichmentBusy(true);
    setError("");
    setImportMessage("");
    try {
      const response = await fetch(
        "/api/v1/components/import/catalog-enrichment",
        { method: "POST", headers: authHeaders(true) },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message || "Не удалось обновить изображения Icecat.",
        );
      await loadComponents();
      const icecat = body.icecat ?? {};
      setImportMessage(body.cancelled ? 'Обновление изображений отменено. Уже сохранённые результаты оставлены.' : `Icecat: добавлены изображения для товаров: ${icecat.updated ?? 0}; найдено фото: ${icecat.imagesFound ?? 0}; не найдены: ${icecat.notFound ?? 0}; ограничены подпиской: ${icecat.accessDenied ?? 0}; без артикула: ${icecat.noPartNumber ?? 0}; без фото: ${icecat.noImages ?? 0}; ошибок: ${icecat.failed ?? 0}.${icecat.error ? ` ${icecat.error}` : ""}`);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Не удалось обновить изображения Icecat.",
      );
    } finally {
      setCatalogEnrichmentBusy(false);
    }
  }

  async function cancelCatalogEnrichment() {
    if (!authToken || !catalogEnrichmentBusy) return;
    try {
      const response = await fetch('/api/v1/components/import/catalog-enrichment/cancel', { method: 'POST', headers: authHeaders(true) });
      if (!response.ok) throw new Error('Не удалось отменить обновление.');
      setImportMessage('Отмена обновления запрошена: завершается текущий запрос.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось отменить обновление.');
    }
  }

  async function cancelActiveCatalogImport() {
    if (catalogEnrichmentBusy) return cancelCatalogEnrichment();
    if (!openDbImportBusy || !authToken) return;
    try {
      const endpoint = catalogImportSource === 'specifications'
        ? '/api/v1/components/import/specifications-enrichment/cancel'
        : catalogImportSource === 'onliner'
          ? '/api/v1/components/import/onliner-catalog/cancel'
          : null;
      if (!endpoint) return;
      const response = await fetch(endpoint, { method: 'POST', headers: authHeaders(true) });
      if (!response.ok) throw new Error('Не удалось отменить импорт.');
      setImportMessage(catalogImportSource === 'specifications' ? 'Отмена дополнения характеристик запрошена: завершается текущий товар.' : 'Отмена импорта запрошена: завершается текущая страница Onliner.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось отменить импорт.');
    }
  }

  async function importCatalogData(event: FormEvent) {
    event.preventDefault();
    if (!catalogDataFile) {
      setCatalogDataError("Выберите CSV- или XLSX-файл.");
      return;
    }
    if (!catalogDataSource.trim()) {
      setCatalogDataError("Укажите источник прайс-листа.");
      return;
    }
    setCatalogDataBusy(true);
    setCatalogDataError("");
    try {
      const formData = new FormData();
      formData.append("file", catalogDataFile);
      formData.append("source", catalogDataSource.trim());
      const response = await fetch("/api/v1/components/import/catalog-file", {
        method: "POST",
        headers: authHeaders(),
        body: formData,
      });
      const body = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message || "Не удалось импортировать прайс-лист.",
        );
      await loadComponents();
      await loadCategories();
      setImportMessage(
        `Прайс-лист обработан: обновлено ${body.updated}, не сопоставлено ${body.unmatched}, некорректных строк ${body.invalid}.`,
      );
      setCatalogDataImportOpen(false);
      setCatalogDataFile(null);
      setCatalogDataSource("");
    } catch (e) {
      setCatalogDataError(
        e instanceof Error
          ? e.message
          : "Не удалось обработать файл прайс-листа.",
      );
    } finally {
      setCatalogDataBusy(false);
    }
  }

  async function loadCategories() {
    const response = await fetch("/api/v1/categories");
    if (!response.ok) throw new Error("Не удалось загрузить категории");
    const data = (await response.json()) as Array<Category & { componentCount?: number }>;
    setCategories(data);
    setCategoryCounts(Object.fromEntries(data.map((category) => [category.id, category.componentCount ?? 0])));
  }

  async function loadComponents() {
    const requestId = ++catalogRequestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (categoryId) params.set("categoryId", categoryId);
      params.set("page", String(catalogPage));
      params.set("pageSize", String(catalogPageSize));
      params.set("includeSpecifications", "true");
      if (minPrice !== "") params.set("minPrice", minPrice);
      if (maxPrice !== "") params.set("maxPrice", maxPrice);
      const nonEmptySpecificationFilters = Object.fromEntries(
        Object.entries(specificationFilters).filter(([, value]) => value.trim()),
      );
      if (Object.keys(nonEmptySpecificationFilters).length)
        params.set("specificationFilters", JSON.stringify(nonEmptySpecificationFilters));
      if (manufacturerFilters.length)
        params.set("manufacturers", manufacturerFilters.join("|"));
      params.set("sort", catalogSort);
      const response = await fetch(`/api/v1/components?${params.toString()}`);
      if (!response.ok) throw new Error("Не удалось загрузить каталог");
      const body = (await response.json()) as ComponentItem[] | { items: ComponentItem[]; total: number };
      if (requestId !== catalogRequestRef.current) return;
      if (Array.isArray(body)) {
        setComponents(body);
        setCatalogTotal(body.length);
      } else {
        setComponents(body.items);
        setCatalogTotal(body.total);
      }
      setError("");
      setApiStatus("online");
    } catch (e) {
      if (requestId !== catalogRequestRef.current) return;
      setError(e instanceof Error ? e.message : "Ошибка подключения к серверу");
      setApiStatus("offline");
    } finally {
      if (requestId === catalogRequestRef.current) setLoading(false);
    }
  }

  // Keep the latest closures here so a long-lived event stream always reloads
  // the currently selected page and filters rather than values from its start.
  catalogSyncRef.current = () => {
    void Promise.all([loadCategories(), loadComponents()]).catch(() => undefined);
  };
  selectedComponentsSyncRef.current = () => {
    const componentIds = [...new Set(selectedComponents.map((item) => item.id))];
    if (!componentIds.length) return;

    void Promise.allSettled(
      componentIds.map(async (id) => {
        const response = await fetch(`/api/v1/components/${id}`);
        if (!response.ok) throw new Error(`Component ${id} is unavailable`);
        return (await response.json()) as ComponentItem;
      }),
    ).then((results) => {
      const currentVersions = new Map(
        results
          .filter(
            (result): result is PromiseFulfilledResult<ComponentItem> =>
              result.status === "fulfilled",
          )
          .map((result) => [result.value.id, result.value]),
      );
      if (!currentVersions.size) return;
      setSelectedComponents((current) =>
        current.map((item) => currentVersions.get(item.id) ?? item),
      );
    });
  };
  configurationsSyncRef.current = () => { void loadSavedConfigurations(); };
  administrationSyncRef.current = () => { void loadAdministration(); };
  profileSyncRef.current = () => {
    if (!authToken) return;
    void fetch("/api/v1/auth/me", { headers: { Authorization: `Bearer ${authToken}` } })
      .then((response) => (response.ok ? response.json() as Promise<AuthUser> : null))
      .then((user) => {
        if (!user) return;
        setAuthUser(user);
        localStorage.setItem("pc-configurator-user", JSON.stringify(user));
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    const stream = new EventSource("/api/v1/events");
    const onChange = (event: MessageEvent<string>) => {
      let change: RealtimeChange;
      try {
        change = JSON.parse(event.data) as RealtimeChange;
      } catch {
        return;
      }
      if (change.resource === "catalog" || change.resource === "categories") {
        catalogSyncRef.current();
        if (change.resource === "catalog") selectedComponentsSyncRef.current();
        if (change.resource === "categories" && isAdmin) administrationSyncRef.current();
        return;
      }
      if (change.resource === "configurations" && change.ownerId === authUser?.id) {
        configurationsSyncRef.current();
        return;
      }
      if (change.resource === "profile" && change.ownerId === authUser?.id) {
        profileSyncRef.current();
        return;
      }
      if (change.resource === "administration" && isAdmin) administrationSyncRef.current();
    };
    stream.addEventListener("change", onChange as EventListener);
    return () => {
      stream.removeEventListener("change", onChange as EventListener);
      stream.close();
    };
  }, [authUser?.id, isAdmin]);

  // SSE covers server data. The browser storage event additionally keeps a
  // login, logout or profile-token refresh in one tab in sync with its peers.
  useEffect(() => {
    const syncSession = (event: StorageEvent) => {
      if (event.key !== "pc-configurator-token" && event.key !== "pc-configurator-user") return;
      const token = localStorage.getItem("pc-configurator-token") ?? "";
      const rawUser = localStorage.getItem("pc-configurator-user");
      let user: AuthUser | null = null;
      try {
        user = rawUser ? (JSON.parse(rawUser) as AuthUser) : null;
      } catch {
        // A malformed value must not leave a stale session visible.
      }
      setAuthToken(token);
      setAuthUser(user);
      if (!token) setSavedConfigurations([]);
    };
    window.addEventListener("storage", syncSession);
    return () => window.removeEventListener("storage", syncSession);
  }, []);

  useEffect(() => {
    if (!authToken) return;
    fetch("/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Сеанс истёк");
        const user = (await response.json()) as AuthUser;
        setAuthUser(user);
        localStorage.setItem("pc-configurator-user", JSON.stringify(user));
      })
      .catch(() => {
        setAuthToken("");
        setAuthUser(null);
        localStorage.removeItem("pc-configurator-token");
        localStorage.removeItem("pc-configurator-user");
      });
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/v1/health").then((r) => {
        if (!r.ok) throw new Error();
        return r.json() as Promise<HealthResponse>;
      }),
      fetch("/api/v1/categories").then((r) => {
        if (!r.ok) throw new Error();
        return r.json() as Promise<Category[]>;
      }),
    ])
      .then(([, cats]) => {
        if (active) {
          setApiStatus("online");
          setCategories(cats);
          setCategoryCounts(Object.fromEntries(cats.map((category) => [category.id, category.componentCount ?? 0])));
        }
      })
      .catch(() => {
        if (active) setApiStatus("offline");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void loadComponents();
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [search, categoryId, minPrice, maxPrice, manufacturerFilters, specificationFiltersToken, catalogSort, catalogPage]);

  useEffect(() => {
    if (!profileMenuOpen) return;

    const closeProfileMenuOnOutsideClick = (event: PointerEvent) => {
      if (!profileControlRef.current?.contains(event.target as Node))
        setProfileMenuOpen(false);
    };

    document.addEventListener("pointerdown", closeProfileMenuOnOutsideClick);
    return () =>
      document.removeEventListener(
        "pointerdown",
        closeProfileMenuOnOutsideClick,
      );
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!manufacturerMenuOpen && !catalogImportMenuOpen) return;
    const closeMenusOnOutsideClick = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!manufacturerFilterRef.current?.contains(target)) setManufacturerMenuOpen(false);
      if (!catalogImportMenuRef.current?.contains(target)) setCatalogImportMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeMenusOnOutsideClick);
    return () => document.removeEventListener('pointerdown', closeMenusOnOutsideClick);
  }, [manufacturerMenuOpen, catalogImportMenuOpen]);

  function openCreate() {
    setEditing(null);
    setForm({
      ...emptyForm,
      categoryId: categoryId || categories[0]?.id || "",
    });
    setModalOpen(true);
  }

  function openEdit(item: ComponentItem) {
    setEditing(item);
    setForm({
      categoryId: item.categoryId ?? item.categoryEntity?.id ?? "",
      manufacturer: item.manufacturer,
      model: item.model,
      description: descriptionText(item.description),
      price: item.price == null ? "" : String(item.price),
      powerW: item.powerW == null ? "" : String(item.powerW),
      specifications: formatSpecificationsForEdit(item),
      imageUrl: item.imageUrl ?? "",
      imageUrls: getComponentImages(item).slice(1).join("\n"),
    });
    setModalOpen(true);
  }

  async function saveComponent(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const payload = {
      categoryId: form.categoryId,
      manufacturer: form.manufacturer.trim(),
      model: form.model.trim(),
      description: form.description || null,
      price: form.price === "" ? null : Number(form.price),
      powerW:
        categories.find((category) => category.id === form.categoryId)?.slug ===
          "psu" && form.powerW !== ""
          ? Number(form.powerW)
          : null,
      specifications: form.specifications || null,
      imageUrl: form.imageUrl.trim() || null,
      imageUrls: JSON.stringify([
        ...new Set(
          [
            form.imageUrl.trim(),
            ...form.imageUrls.split(/\r?\n/).map((url) => url.trim()),
          ].filter((url) => /^https?:\/\//i.test(url)),
        ),
      ]),
    };
    try {
      const response = await fetch(
        editing ? `/api/v1/components/${editing.id}` : "/api/v1/components",
        {
          method: editing ? "PATCH" : "POST",
          headers: authHeaders(true),
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(
          Array.isArray(body?.message)
            ? body.message.join(", ")
            : body?.message || "Не удалось сохранить комплектующую",
        );
      }
      setModalOpen(false);
      await loadComponents();
      await loadCategories();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  }

  async function deleteComponent(item: ComponentItem) {
    if (!window.confirm(`Удалить «${item.manufacturer} ${item.model}»?`))
      return;
    try {
      const response = await fetch(`/api/v1/components/${item.id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!response.ok) throw new Error("Не удалось удалить комплектующую");
      await loadComponents();
      await loadCategories();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка удаления");
    }
  }

  const comparedConfigurations = savedConfigurations.filter((configuration) => comparisonIds.includes(configuration.id));
  const matchesCategory = (item: ComponentItem, slug: string) => {
    const values = [item.category, item.categoryEntity?.slug, item.categoryEntity?.name].filter((value): value is string => Boolean(value)).map((value) => value.toLowerCase());
    if (values.includes(slug)) return true;
    return slug === 'psu' && values.some((value) => /psu|power.?supply|блок.*питан/.test(value));
  };
  const numericSpec = (configuration: SavedConfiguration, slug: string, pattern: RegExp) => configuration.components.filter((item) => matchesCategory(item, slug)).reduce((sum, item) => { const raw = getSpecificationEntries(item).find((entry) => pattern.test(entry.label))?.value ?? ""; return sum + Number(raw.replace(",", ".").match(/\d+(?:\.\d+)?/)?.[0] ?? 0); }, 0);
  const hasCategoryComponent = (configuration: SavedConfiguration, slug: string) => configuration.components.some((item) => matchesCategory(item, slug));

  return (
    <div className={`app-shell ${adminPageOpen ? "admin-page-open" : ""}`}>
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="PC Configurator">
          <span className="brand-mark">
            PC<span>.</span>
          </span>
          <span className="brand-caption">CONFIGURATOR</span>
        </a>
        <div className="side-label">РАБОЧАЯ ОБЛАСТЬ</div>
        <a
          className={`nav-link ${activeNav === "catalog" ? "active" : ""}`}
          href="#catalog"
          onClick={(event) => navigateToSection(event, "catalog")}
        >
          <Cpu size={18} /> Комплектующие
        </a>
        <a
          className={`nav-link ${activeNav === "builder" ? "active" : ""}`}
          href="#builder"
          onClick={(event) => navigateToSection(event, "builder")}
        >
          <SlidersHorizontal size={18} /> Конфигуратор
        </a>
        <a
          className={`nav-link ${activeNav === "saved-configurations" ? "active" : ""}`}
          href="#saved-configurations"
          onClick={(event) => navigateToSection(event, "saved-configurations")}
        >
          <Bookmark size={18} /> Сохранённые сборки
        </a>
        <div className="sidebar-bottom">
          {isAdmin && <button className="nav-link admin-sidebar-link" type="button" onClick={() => { setAdminPageOpen(true); void loadAdministration(); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><ShieldCheck size={18} /> Администрирование</button>}
          <div className="api-indicator">
            <span className={`status-dot ${apiStatus}`} />
            <div>
              <strong>Сервер API</strong>
              <small>
                {apiStatus === "online"
                  ? "Подключение установлено"
                  : apiStatus === "checking"
                    ? "Проверка соединения…"
                    : "Нет соединения"}
              </small>
            </div>
          </div>
          <div className="version">
            PC CONFIGURATOR <span>v0.2.0</span>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            Рабочая область <span>/</span> Каталог комплектующих
          </div>
          <div className="topbar-right">
            <span className="status-pill">
              <span className={`status-dot ${apiStatus}`} />{" "}
              {apiStatus === "online"
                ? "SYSTEM READY"
                : apiStatus === "checking"
                  ? "CONNECTING"
                  : "API OFFLINE"}
            </span>
            {authUser ? (
              <div className="profile-control" ref={profileControlRef}>
                <button
                  className="profile-trigger"
                  type="button"
                  onClick={() => setProfileMenuOpen((open) => !open)}
                  aria-expanded={profileMenuOpen}
                  aria-label="Открыть меню профиля"
                >
                  <span className="user-label">
                    {authUser.displayName || authUser.email}
                  </span>
                  <span className="avatar">
                    {authUser.avatarUrl ? (
                      <img src={authUser.avatarUrl} alt="Фото профиля" />
                    ) : (
                      (authUser.displayName || authUser.email)[0].toUpperCase()
                    )}
                  </span>
                </button>
                {profileMenuOpen && (
                  <div className="profile-menu">
                    <strong>{authUser.displayName || "Профиль"}</strong>
                    <small>{authUser.email}</small>
                    <button type="button" onClick={openProfile}>
                      <Settings size={15} /> Настройки профиля
                    </button>
                    {isAdmin && <button className="mobile-admin-link" type="button" onClick={() => { setProfileMenuOpen(false); setAdminPageOpen(true); void loadAdministration(); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                      <ShieldCheck size={15} /> Админ-панель
                    </button>}
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        logout();
                      }}
                    >
                      <LogOut size={15} /> Выйти
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <button
                  className="auth-button"
                  type="button"
                  onClick={() => {
                    setAuthMode("login");
                    setAuthModalOpen(true);
                  }}
                >
                  <LogIn size={15} /> Войти
                </button>
                <div className="avatar">G</div>
              </>
            )}
          </div>
        </header>
        <section className="hero" id="home">
          <div className="hero-copy">
            <div className="eyebrow">
              <span /> PC BUILDING PLATFORM
            </div>
            <h1>
              Собери ПК.
              <br />
              <em>Без компромиссов.</em>
            </h1>
            <p>
              Подбери комплектующие, отфильтруй каталог и создай основу своей
              конфигурации.
            </p>
            <a className="primary-button" href="#catalog">
              Открыть каталог <ArrowRight size={17} />
            </a>
          </div>
          <div className="hero-graphic" aria-hidden="true">
            <div className="graphic-ring ring-one" />
            <div className="graphic-ring ring-two" />
            <div className="graphic-core">
              <Cpu size={76} strokeWidth={1.1} />
            </div>
            <div className="graphic-tag tag-top">
              COMPONENTS <b>02</b>
            </div>
            <div className="graphic-tag tag-bottom">
              <span /> BUILD YOUR SYSTEM
            </div>
            <div className="graphic-cross cross-one">+</div>
            <div className="graphic-cross cross-two">+</div>
          </div>
          <div className="hero-index">
            <strong>{selectedComponents.length}</strong>{" "}
            <span>КОМПЛЕКТУЮЩИХ В СБОРКЕ</span>
          </div>
        </section>

        <section className="section" id="catalog">
          <div className="section-heading">
            <div>
              <div className="eyebrow">COMPONENT SELECTOR</div>
              <h2>Каталог комплектующих</h2>
              <p>
                Выбирай категорию, сравнивай основные параметры и открывай
                карточку комплектующей, чтобы изучить подробные характеристики
                перед добавлением в сборку.
              </p>
            </div>
            {isAdmin && (
              <div className="catalog-admin-actions">
                <div className="catalog-import-menu" ref={catalogImportMenuRef}>
                  <button className="outline-button" type="button" onClick={() => setCatalogImportMenuOpen((open) => !open)} aria-expanded={catalogImportMenuOpen}>
                    <ArrowRight size={15} /> Импорт и обновление каталога
                  </button>
                  {catalogImportMenuOpen && <div className="catalog-import-options">
                    <button type="button" onClick={() => { setCatalogImportMenuOpen(false); void importOnlinerCatalog(); }} disabled={openDbImportBusy || catalogEnrichmentBusy}>
                      <strong>Загрузить актуальный каталог Onliner</strong><span>Товары, цены и все доступные изображения</span>
                    </button>
                    <button type="button" onClick={() => { setCatalogImportMenuOpen(false); void enrichSpecifications(); }} disabled={openDbImportBusy || catalogEnrichmentBusy}>
                      <strong>Дополнить характеристики из Onliner, OpenDB и Open Icecat</strong><span>Сначала находит артикулы Onliner, затем добавляет только отсутствующие параметры</span>
                    </button>
                    <button type="button" onClick={() => { setCatalogImportMenuOpen(false); void enrichCatalog(); }} disabled={openDbImportBusy || catalogEnrichmentBusy}>
                      <strong>Добавить изображения Icecat</strong><span>Только товарам, у которых пока нет фото</span>
                    </button>
                    <button type="button" onClick={() => { setCatalogImportMenuOpen(false); setCatalogDataImportOpen(true); setCatalogDataError(""); }} disabled={catalogDataBusy}>
                      <strong>Загрузить прайс-лист магазина</strong><span>Импортировать CSV или XLSX с предложениями продавца</span>
                    </button>
                  </div>}
                </div>
                <button
                  className="primary-button catalog-add"
                  type="button"
                  onClick={openCreate}
                >
                  <Plus size={17} /> Добавить компонент
                </button>
              </div>
            )}
          </div>
          <div className="category-grid">
            {categories.map((category, index) => {
              const Icon = categoryIcons[category.slug] ?? Cpu;
              return (
                <button
                  className={`category-card ${categoryId === category.id ? "selected" : ""}`}
                  key={category.id}
                  type="button"
                  onClick={() =>
                    setCategoryId(categoryId === category.id ? "" : category.id)
                  }
                >
                  <div className="category-top">
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <ArrowRight size={16} />
                  </div>
                  <div className="category-content">
                    <div className="category-icon">
                      <Icon size={30} strokeWidth={1.5} />
                    </div>
                    <div className="category-copy">
                      <strong>{category.name}</strong>
                      <small>
                        {categoryCounts[category.id] ??
                          categoryCounts[category.slug] ??
                          0}{" "}
                        компонентов
                      </small>
                    </div>
                  </div>
                  <span className="card-accent" />
                </button>
              );
            })}
          </div>

          <div className="catalog-toolbar">
            <label className="catalog-search">
              <Search size={18} />
              <input
                name="catalog-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по модели, производителю..."
              />
            </label>
            {activeSpecificationFilters.filter((filter) => (specificationFilterOptions[filter.key] ?? []).length > 0).map((filter) => (
              <label className="catalog-spec-filter" key={filter.key}>
                <span>{filter.label}</span>
                <select
                  name={`filter-${filter.key}`}
                  value={specificationFilters[filter.key] ?? ""}
                  onChange={(event) => {
                    setSpecificationFilters((current) => ({
                      ...current,
                      [filter.key]: event.target.value,
                    }));
                    setCatalogPage(1);
                  }}
                >
                  <option value="">Все значения</option>
                  {(specificationFilterOptions[filter.key] ?? []).map((value) => (
                    <option value={value} key={value}>{value}</option>
                  ))}
                </select>
              </label>
            ))}
            {activeCharacteristicFilter && characteristicBounds.max > 0 ? (
              <label className="catalog-range-filter">
                <span>{activeCharacteristicFilter.label}: {characteristicMin || characteristicBounds.min} — {characteristicMax || characteristicBounds.max} {activeCharacteristicFilter.unit}</span>
                <div className="dual-range"><input name="characteristic-minimum" aria-label={`${activeCharacteristicFilter.label} от`} type="range" min={characteristicBounds.min} max={characteristicBounds.max} step={characteristicBounds.max <= 10 ? '0.1' : '1'} value={characteristicMin || characteristicBounds.min} onChange={(e) => { setCharacteristicMin(e.target.value); if (characteristicMax && Number(e.target.value) > Number(characteristicMax)) setCharacteristicMax(e.target.value); }} /><input name="characteristic-maximum" aria-label={`${activeCharacteristicFilter.label} до`} type="range" min={characteristicBounds.min} max={characteristicBounds.max} step={characteristicBounds.max <= 10 ? '0.1' : '1'} value={characteristicMax || characteristicBounds.max} onChange={(e) => { setCharacteristicMax(e.target.value); if (characteristicMin && Number(e.target.value) < Number(characteristicMin)) setCharacteristicMin(e.target.value); }} /></div>
              </label>
            ) : (
              <div className="catalog-filter-hint">
                Выберите категорию выше, чтобы фильтровать по характеристикам.
              </div>
            )}
            {activeCategory && manufacturers.length > 0 && <div className="manufacturer-filter" ref={manufacturerFilterRef}><button type="button" onClick={() => setManufacturerMenuOpen((open) => !open)} aria-expanded={manufacturerMenuOpen}>Производители{manufacturerFilters.length ? `: ${manufacturerFilters.length}` : ''}</button>{manufacturerMenuOpen && <div className="manufacturer-options">{manufacturers.map((manufacturer) => <label key={manufacturer}><input type="checkbox" checked={manufacturerFilters.includes(manufacturer)} onChange={() => { setManufacturerFilters((current) => current.includes(manufacturer) ? current.filter((item) => item !== manufacturer) : [...current, manufacturer]); setCatalogPage(1); }} />{manufacturer}</label>)}</div>}</div>}
            <select aria-label="Сортировка" value={catalogSort} onChange={(e) => setCatalogSort(e.target.value as typeof catalogSort)}>
              <option value="name">По названию</option>
              <option value="price-asc">Сначала дешевле</option>
              <option value="price-desc">Сначала дороже</option>
            </select>
            <div className="catalog-price-filter"><span>Цена, BYN</span><input name="minimum-price" aria-label="Минимальная цена" type="text" inputMode="decimal" placeholder="от" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} /><b>—</b><input name="maximum-price" aria-label="Максимальная цена" type="text" inputMode="decimal" placeholder="до" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} /></div>
          </div>
          {error && (
            <div className="catalog-error" role="alert">
              {error}
            </div>
          )}
          {importMessage && (
            <div className="import-success" role="status">
              {importMessage}
            </div>
          )}
          {(catalogEnrichmentBusy || openDbImportBusy) && onlinerProgress && (
            <div className="enrichment-progress" role="status">
              <div>
                <strong>{openDbImportBusy ? (catalogImportSource === 'onliner' ? 'Импорт каталога Onliner' : catalogImportSource === 'specifications' ? (enrichmentStageLabels[onlinerProgress.stage ?? 'opendb'] ?? 'Дополнение характеристик') : 'Импорт комплектующих') : (enrichmentStageLabels[onlinerProgress.stage ?? 'icecat'] ?? 'Обновление каталога')}: {onlinerProgress.processed} из {onlinerProgress.total}</strong>
                <span>Осталось: {Math.max(0, onlinerProgress.total - onlinerProgress.processed)}{formatRemainingTime(onlinerProgress.estimatedRemainingSeconds) ? ` · примерно ${formatRemainingTime(onlinerProgress.estimatedRemainingSeconds)}` : ''} · добавлено: {onlinerProgress.inserted ?? 0} · обновлено: {onlinerProgress.updatedPrices} · пропущено: {onlinerProgress.skipped} · ошибок: {onlinerProgress.failed}</span>
                {catalogEnrichmentBusy && <>
                  <span>Добавлено фото: {onlinerProgress.addedImages ?? 0} · уже актуальны: {onlinerProgress.unchanged ?? 0} · не найдены в Icecat: {onlinerProgress.notFound ?? 0} · ограничены подпиской: {onlinerProgress.accessDenied ?? 0} · без артикула и ссылки: {onlinerProgress.noPartNumber ?? 0} · без фото: {onlinerProgress.noImages ?? 0}</span>
                  {onlinerProgress.lastMessage && <span>{onlinerProgress.lastMessage}</span>}
                </>}
              </div>
              {(catalogEnrichmentBusy || (openDbImportBusy && (catalogImportSource === 'onliner' || catalogImportSource === 'specifications'))) && <button className="enrichment-cancel" type="button" onClick={() => void cancelActiveCatalogImport()} title="Отменить операцию" aria-label="Отменить операцию"><X size={16} /></button>}
              <div className="enrichment-progress-track"><span style={{ width: `${onlinerProgress.total ? (onlinerProgress.processed / onlinerProgress.total) * 100 : 0}%` }} /></div>
            </div>
          )}
          <div className="catalog-results-heading">
            <strong>Найдено компонентов: {catalogTotal}</strong>
            <button
              className="text-button"
              type="button"
              onClick={() => {
                setSearch("");
                setCategoryId("");
                setCharacteristicMin("");
                setCharacteristicMax("");
                setManufacturerFilters([]);
                setSpecificationFilters({});
                setCatalogSort('name');
                setMinPrice("");
                setMaxPrice("");
              }}
            >
              Сбросить фильтры <X size={15} />
            </button>
          </div>
          {loading ? (
            <div className="catalog-empty">Загружаем каталог…</div>
          ) : filteredComponents.length === 0 ? (
            <div className="catalog-empty">
              <Cpu size={30} />
              <strong>Комплектующие не найдены</strong>
              <span>
                {isAdmin
                  ? "Измени параметры поиска или добавь первый компонент."
                  : "Измени параметры поиска или загляни позже — каталог будет пополняться."}
              </span>
              {isAdmin && (
                <button
                  className="outline-button"
                  type="button"
                  onClick={openCreate}
                >
                  <Plus size={16} /> Добавить компонент
                </button>
              )}
            </div>
          ) : (
            <>
              {catalogPageCount > 1 && (
                <nav id="catalog-pagination-top" className="catalog-pagination catalog-pagination-top" aria-label="Страницы каталога">
                  <button
                    type="button"
                    className="outline-button"
                    disabled={catalogPage === 1}
                    onClick={() => goToCatalogPage(catalogPage - 1)}
                  >
                    Назад
                  </button>
                  <label className="catalog-page-input">
                    <span className="sr-only">Номер страницы</span>
                    <input
                      aria-label="Номер страницы"
                      type="number"
                      min={1}
                      max={catalogPageCount}
                      step={1}
                      value={catalogPage}
                      onChange={(event) => {
                        const page = event.currentTarget.valueAsNumber;
                    if (Number.isFinite(page)) goToCatalogPage(page);
                      }}
                    />
                    <span>из {catalogPageCount}</span>
                  </label>
                  <button
                    type="button"
                    className="outline-button"
                    disabled={catalogPage === catalogPageCount}
                    onClick={() => goToCatalogPage(catalogPage + 1)}
                  >
                    Вперёд
                  </button>
                </nav>
              )}
              <div className="component-grid" id="catalog-components">
                {visibleComponents.map((item) => {
                const images = getComponentImages(item);
                const Icon = getComponentIcon(item);
                const isSelected = selectedComponents.some(
                  (selected) => selected.id === item.id,
                );
                const quantity = selectedComponents.filter(
                  (selected) => selected.id === item.id,
                ).length;
                const canSetQuantity = multiQuantityCategories.has(item.category);
                const specs = getSpecificationEntries(item).slice(0, 3);
                return (
                  <article className="component-card" key={item.id}>
                    <button
                      className="component-card-visual"
                      type="button"
                      onClick={() => {
                        setDetailsImageIndex(0);
                        setDetailsItem(item);
                      }}
                      aria-label={`Подробнее: ${item.manufacturer} ${item.model}`}
                    >
                      {getComponentPreviewImages(item)[0] ? (
                        <img
                          src={getComponentPreviewImages(item)[0]}
                          alt={`${item.manufacturer} ${item.model}`}
                          width="640"
                          height="400"
                          loading="lazy"
                        />
                      ) : (
                        <Icon size={42} strokeWidth={1.35} />
                      )}
                      {images.length > 1 && (
                        <span className="card-image-count">
                          <ImageIcon size={12} /> {images.length}
                        </span>
                      )}
                    </button>
                    <div className="component-card-body">
                      <span className="component-category">
                        {item.categoryEntity?.name ??
                          categories.find((c) => c.id === item.categoryId)
                            ?.name ??
                          item.category}
                      </span>
                      <h3>
                        {item.manufacturer} {item.model}
                      </h3>
                      {specs.length > 0 && (
                        <div className="card-specs">
                          {specs.map((entry, index) => (
                            <span key={`${entry.label}-${index}`}>
                              <b>{entry.label}:</b> {entry.value}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="component-card-bottom">
                        <div className="component-price">
                          {item.price != null ? (
                            <>
                              <strong>
                                {Number(item.price).toLocaleString("ru-RU", {
                                  maximumFractionDigits: 2,
                                })}
                              </strong>
                              <span>BYN</span>
                            </>
                          ) : (
                            <span>Цена не указана</span>
                          )}
                        </div>
                        <div className="component-actions">
                          <button
                            type="button"
                            title="Подробнее"
                            aria-label="Подробнее"
                            onClick={() => {
                              setDetailsImageIndex(0);
                              setDetailsItem(item);
                            }}
                          >
                            <Search size={16} />
                          </button>
                          {canSetQuantity ? (
                            <div className="catalog-component-quantity" aria-label={`Количество ${item.manufacturer} ${item.model}`}>
                              {quantity > 0 && <>
                                <button
                                  type="button"
                                  title="Уменьшить количество"
                                  aria-label={`Уменьшить количество ${item.model}`}
                                  onClick={() => setComponentQuantity(item, quantity - 1)}
                                >
                                  <Minus size={15} />
                                </button>
                                <output aria-label={`Выбрано: ${quantity}`}>×{quantity}</output>
                              </>}
                              <button
                                type="button"
                                title="Увеличить количество"
                                aria-label={`Увеличить количество ${item.model}`}
                                disabled={quantity >= 10}
                                onClick={() => setComponentQuantity(item, quantity + 1)}
                              >
                                <Plus size={15} />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className={isSelected ? "component-selected" : ""}
                              title={isSelected ? "Убрать из сборки" : "Добавить в сборку"}
                              aria-label={isSelected ? "Убрать из сборки" : "Добавить в сборку"}
                              onClick={() => toggleSelectedComponent(item)}
                            >
                              {isSelected ? <Minus size={16} /> : <Plus size={16} />}
                            </button>
                          )}
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                title="Редактировать"
                                aria-label="Редактировать"
                                onClick={() => openEdit(item)}
                              >
                                <Pencil size={16} />
                              </button>
                              <button
                                type="button"
                                title="Удалить"
                                aria-label="Удалить"
                                onClick={() => void deleteComponent(item)}
                              >
                                <Trash2 size={16} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
                })}
              </div>
            </>
          )}
          {catalogPageCount > 1 && (
            <nav className="catalog-pagination" aria-label="Страницы каталога">
              <button
                type="button"
                className="outline-button"
                disabled={catalogPage === 1}
                onClick={() => goToCatalogPage(catalogPage - 1, true)}
              >
                Назад
              </button>
              <label className="catalog-page-input">
                <span className="sr-only">Номер страницы</span>
                <input
                  aria-label="Номер страницы"
                  type="number"
                  min={1}
                  max={catalogPageCount}
                  step={1}
                  value={catalogPage}
                  onChange={(event) => {
                    const page = event.currentTarget.valueAsNumber;
                    if (Number.isFinite(page)) goToCatalogPage(page, true);
                  }}
                />
                <span>из {catalogPageCount}</span>
              </label>
              <button
                type="button"
                className="outline-button"
                disabled={catalogPage === catalogPageCount}
                    onClick={() => goToCatalogPage(catalogPage + 1, true)}
              >
                Вперёд
              </button>
            </nav>
          )}
        </section>

        <section className="builder-panel" id="builder">
          <div className="builder-panel-copy">
            <div className="eyebrow">YOUR PC BUILD</div>
            <h2>
              Твоя конфигурация
              <br />
              <em>начинается здесь.</em>
            </h2>
            <p>
              Добавляй комплектующие из каталога, оценивай общую стоимость и
              сохраняй сборки в своём аккаунте.
            </p>
            <label className="configuration-name-label">
              Название сборки
              <input
                value={configurationName}
                maxLength={100}
                onChange={(event) => setConfigurationName(event.target.value)}
                placeholder="Например, игровой ПК"
              />
            </label>
            <button
              className="primary-button save-configuration-button"
              type="button"
              onClick={() => void saveConfiguration()}
              disabled={configurationBusy}
            >
              <Save size={16} />
              {configurationBusy ? "Сохранение…" : "Сохранить конфигурацию"}
            </button>
            <button
              className="outline-button clear-build-button"
              type="button"
              onClick={clearCurrentBuild}
              disabled={!selectedComponents.length}
            >
              <Trash2 size={16} />
              Очистить текущую сборку
            </button>
            {!authUser && (
              <p className="configuration-hint">
                Собирать компьютер можно без регистрации. Вход нужен только для
                сохранения.
              </p>
            )}
            {configurationMessage && (
              <div
                key={configurationMessage}
                className={`configuration-message ${configurationMessage.startsWith("Конфигурация сохранена") || configurationMessage.startsWith("Сборка «") || configurationMessage.startsWith("Загружена сборка") ? "configuration-message-success" : "configuration-message-error"}`}
                role="status"
                aria-live="polite"
              >
                {configurationMessage}
              </div>
            )}
          </div>
          <div className="build-summary">
            <div className="summary-header">
              <span>ТЕКУЩАЯ СБОРКА</span>
              <span className="draft-label">
                {selectedComponents.length} шт.
              </span>
            </div>
            {compatibilityError && (
              <div
                className="compatibility-panel compatibility-error"
                role="alert"
              >
                <AlertTriangle size={15} />
                {compatibilityError}
              </div>
            )}
            {compatibility && (["error", "warning", "info"] as const).map((level) => {
              const findings = compatibility.findings.filter((finding) => finding.level === level);
              if (!findings.length) return null;
              return (
                <div
                  className={`compatibility-panel compatibility-${level}`}
                  role={level === "error" ? "alert" : "status"}
                  aria-live="polite"
                  key={level}
                >
                  {findings.map((finding, index) => (
                    <div
                      className="compatibility-finding"
                      key={`${finding.rule}-${index}`}
                    >
                      {level === "error" ? (
                        <AlertTriangle size={15} />
                      ) : level === "info" ? (
                        <CheckCircle2 size={15} />
                      ) : (
                        <Info size={15} />
                      )}
                      <span>{finding.message}</span>
                      {finding.level === 'error' && (() => {
                        const targets = replacementTargets(finding.rule);
                        const quantityReduction = ramQuantityReduction(finding);
                        if (!targets.length && !quantityReduction) return null;
                        return (
                          <div className="replacement-tools">
                            {targets.length > 0 && <><span>Подобрать замену:</span>
                              {targets.map((item) => <button key={item.id} type="button" onClick={() => void loadReplacementSuggestions(item.id, finding.rule)} disabled={replacementLoadingFor !== null}>{replacementCategoryLabel(item)}</button>)}</>}
                            {quantityReduction && <button type="button" onClick={() => { setComponentQuantity(quantityReduction.item, quantityReduction.nextQuantity); setReplacementSuggestion(null); }}>Уменьшить количество до ×{quantityReduction.nextQuantity}</button>}
                            {replacementLoadingFor && <small>Подбираем совместимые варианты…</small>}
                            {replacementSuggestion?.rule === finding.rule && <div className="replacement-options">
                              {replacementSuggestion.message && <small>{replacementSuggestion.message}</small>}
                              {replacementSuggestion.candidates.map(({ component, improvement, priceDifferencePercent }) => (
                                <div className="replacement-option" key={component.id}>
                                  <div>
                                    <strong>{component.manufacturer} {component.model}</strong>
                                    <span><b className={priceDifferencePercent > 0 ? 'replacement-price-higher' : 'replacement-price-lower'}>{component.price == null ? 'Цена не указана' : `${Number(component.price).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} BYN`} · {priceDifferencePercent > 0 ? '+' : ''}{priceDifferencePercent}%</b> · {improvement === 'better' ? 'характеристики выше' : improvement === 'equal' ? 'аналогичные характеристики' : 'совместимый вариант'}</span>
                                  </div>
                                  <div className="replacement-option-actions">
                                    <button type="button" onClick={() => { setDetailsImageIndex(0); setDetailsItem(component); }}>Характеристики</button>
                                    <button type="button" onClick={() => applyReplacement(replacementSuggestion.targetComponentId, component)}>Выбрать</button>
                                  </div>
                                </div>
                              ))}
                              {!replacementSuggestion.candidates.length && !replacementSuggestion.message && <small>Подходящие варианты не найдены.</small>}
                            </div>}
                          </div>
                        );
                      })()}
                    </div>
                  ))}
                </div>
              );
            })}
            <div className="build-category-slots" id="compatibility">
              <div className="build-slots-heading">
                ВЫБРАННЫЕ КОМПЛЕКТУЮЩИЕ ПО КАТЕГОРИЯМ
              </div>
              {categories.map((category) => {
                const matches = selectedComponents.filter(
                  (item) =>
                    (item.categoryId ?? item.categoryEntity?.id) ===
                      category.id || item.category === category.slug,
                );
                const uniqueMatches = matches.filter(
                  (item, index) =>
                    matches.findIndex(
                      (candidate) => candidate.id === item.id,
                    ) === index,
                );
                return (
                  <div className="build-category-slot" key={category.id}>
                    <span className="build-category-name">{category.name}</span>
                    <div className="build-category-items">
                      {matches.length ? (
                        uniqueMatches.map((item) => {
                          const quantity = matches.filter(
                            (selected) => selected.id === item.id,
                          ).length;
                          const canSetQuantity = multiQuantityCategories.has(
                            item.category,
                          );
                          return (
                            <div className="build-slot-item" key={item.id}>
                              <button
                                type="button"
                                className="selected-component-name"
                                onClick={() => {
                                  setDetailsImageIndex(0);
                                  setDetailsItem(item);
                                }}
                                title="Посмотреть характеристики"
                              >
                                {item.manufacturer} {item.model}
                              </button>
                              {canSetQuantity && (
                                <span className="component-quantity">
                                  <button
                                    type="button"
                                    aria-label={`Уменьшить количество ${item.model}`}
                                    disabled={quantity <= 1}
                                    onClick={() =>
                                      setComponentQuantity(item, quantity - 1)
                                    }
                                  >
                                    <Minus size={12} />
                                  </button>
                                  <output>×{quantity}</output>
                                  <button
                                    type="button"
                                    aria-label={`Увеличить количество ${item.model}`}
                                    disabled={quantity >= 10}
                                    onClick={() =>
                                      setComponentQuantity(item, quantity + 1)
                                    }
                                  >
                                    <Plus size={12} />
                                  </button>
                                </span>
                              )}
                              <strong>
                                {item.price == null
                                  ? "—"
                                  : `${(Number(item.price) * quantity).toLocaleString("ru-RU", { maximumFractionDigits: 2 })} BYN`}
                              </strong>
                              <button
                                type="button"
                                aria-label={`Убрать ${item.model}`}
                                onClick={() => setComponentQuantity(item, 0)}
                              >
                                <X size={14} />
                              </button>
                            </div>
                          );
                        })
                      ) : (
                        <span className="build-slot-empty">Не выбрано</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="summary-footer">
              <span>ОБЩАЯ СТОИМОСТЬ</span>
              <strong>
                {selectedComponents
                  .reduce((sum, item) => sum + Number(item.price ?? 0), 0)
                  .toLocaleString("ru-RU", { maximumFractionDigits: 2 })}{" "}
                <small>BYN</small>
              </strong>
              <span className="summary-power">МОЩНОСТЬ</span>
              <strong className="summary-power-value">
                {selectedComponents
                  .reduce((sum, item) => sum + Number(item.powerW ?? 0), 0)
                  .toLocaleString("ru-RU")} <small>Вт</small>
              </strong>
            </div>
          </div>
        </section>
        <section
          className="section saved-configurations"
          id="saved-configurations"
        >
          <div className="section-heading">
            <div>
              <div className="eyebrow">YOUR SAVED BUILDS</div>
              <h2>Сохранённые конфигурации</h2>
              <p>Твои сборки доступны после повторного входа в аккаунт.</p>
            </div>
          </div>
          {!authUser ? (
            <div className="catalog-empty">
              <Bookmark size={26} />
              <strong>Войди, чтобы увидеть сохранённые сборки</strong>
              <button
                className="outline-button"
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  setAuthModalOpen(true);
                }}
              >
                Войти в аккаунт
              </button>
            </div>
          ) : savedConfigurations.length === 0 ? (
            <div className="catalog-empty">
              <Bookmark size={26} />
              <strong>Сохранённых сборок пока нет</strong>
              <span>Добавь комплектующие и сохрани первую конфигурацию.</span>
            </div>
          ) : (
            <div className="saved-config-list">
              {savedConfigurations.map((configuration) => (
                <article className="saved-config-card" key={configuration.id}>
                  <div>
                    <strong>{configuration.name}</strong>
                    <span>
                      {configuration.components.length} комплектующих ·{" "}
                      {Number(configuration.totalPrice).toLocaleString(
                        "ru-RU",
                        { maximumFractionDigits: 2 },
                      )}{" "}
                      BYN · {configuration.totalPowerW} Вт
                    </span>
                    <small>
                      {new Date(
                        configuration.updatedAt || configuration.createdAt,
                      ).toLocaleDateString("ru-RU")}
                    </small>
                  </div>
                  <div className="saved-config-actions">
                    <button
                      className="outline-button"
                      type="button"
                      onClick={() =>
                        loadConfigurationIntoBuilder(configuration)
                      }
                    >
                      Открыть
                    </button>
                    <button
                      className="text-button"
                      type="button"
                      onClick={() =>
                        setPendingConfigurationConfirmation({
                          action: "delete",
                          configuration,
                        })
                      }
                    >
                      Удалить
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
        <section
          className="section configuration-insights"
          aria-labelledby="configuration-insights-title"
        >
          <div className="section-heading">
            <div>
              <h2 id="configuration-insights-title">Сравнение сборок</h2>
            </div>
          </div>
          <div className="power-summary">
            <span>Текущая конфигурация</span>
            <strong>
              {selectedComponents
                .reduce((sum, item) => sum + Number(item.powerW ?? 0), 0)
                .toLocaleString("ru-RU")}{" "}
              <small>Вт</small>
            </strong>
            <small>Комплектующих: {selectedComponents.length}</small>
          </div>
          {!authUser && <div className="comparison-empty"><LogIn size={22} /><strong>Войдите в аккаунт для сравнения сборок</strong><span>Сохранённые конфигурации доступны после авторизации.</span></div>}
          {authUser && (
            <div className="comparison-panel">
              {savedConfigurations.length === 0 ? <div className="comparison-empty"><Bookmark size={22} /><strong>Добавьте сохранённые сборки</strong><span>Сохраните хотя бы две конфигурации, чтобы сравнить их параметры.</span></div> : <div className="comparison-picker">
                <div className="comparison-picker-heading"><strong>Выберите сборки для сравнения</strong><small>До трёх конфигураций</small></div>
                <div className="comparison-options">{savedConfigurations.map((configuration) => (
                  <label className={comparisonIds.includes(configuration.id) ? "selected" : ""} key={configuration.id}>
                    <input
                      type="checkbox"
                      name={`compare-${configuration.id}`}
                      checked={comparisonIds.includes(configuration.id)}
                      onChange={() =>
                        setComparisonIds((ids) =>
                          ids.includes(configuration.id)
                            ? ids.filter((id) => id !== configuration.id)
                            : ids.length < 3
                              ? [...ids, configuration.id]
                              : ids,
                        )
                      }
                    /><span><b>{configuration.name}</b>{configuration.compatibilityStatus === "incompatible" && <em className="comparison-error-badge" title={`Критических ошибок совместимости: ${configuration.compatibilityErrorCount ?? 1}`}><AlertTriangle size={12} /> Есть ошибки</em>}<small>{Number(configuration.totalPrice).toLocaleString("ru-RU")} BYN · {configuration.totalPowerW} Вт</small></span>
                  </label>
                ))}</div></div>}
              {comparisonIds.length >= 2 && (
                <div
                  className="comparison-table"
                  role="region"
                  aria-label="Сравнение конфигураций"
                >
                  <div className="comparison-row comparison-header">
                    <span>Параметр</span>
                    {savedConfigurations
                      .filter((configuration) =>
                        comparisonIds.includes(configuration.id),
                      )
                      .map((configuration) => (
                        <strong key={configuration.id}>
                          {configuration.name}{configuration.compatibilityStatus === "incompatible" && <em className="comparison-header-error" title={`В сборке критических ошибок: ${configuration.compatibilityErrorCount ?? 1}`}><AlertTriangle size={13} /></em>}
                        </strong>
                      ))}
                  </div>
                  {[
                    [
                      "Комплектующих",
                      (configuration: SavedConfiguration) =>
                        configuration.components.length,
                    ],
                    [
                      "Стоимость",
                      (configuration: SavedConfiguration) =>
                        `${Number(configuration.totalPrice).toLocaleString("ru-RU")} BYN`,
                    ],
                    [
                      "Энергопотребление",
                      (configuration: SavedConfiguration) =>
                        `${Number(configuration.totalPowerW).toLocaleString("ru-RU")} Вт`,
                    ],
                  ].map(([label, value]) => (
                    <div className="comparison-row" key={String(label)}>
                      <span>{String(label)}</span>
                      {savedConfigurations
                        .filter((configuration) =>
                          comparisonIds.includes(configuration.id),
                        )
                        .map((configuration) => (
                          <strong className={label === "Стоимость" ? (Number(configuration.totalPrice) > 0 && Number(configuration.totalPrice) === Math.min(...comparedConfigurations.map((item) => Number(item.totalPrice)).filter((value) => value > 0)) ? "comparison-best" : "") : label === "Энергопотребление" ? (Number(configuration.totalPowerW) > 0 && Number(configuration.totalPowerW) === Math.min(...comparedConfigurations.map((item) => Number(item.totalPowerW)).filter((value) => value > 0)) ? "comparison-best" : "") : ""} key={configuration.id}>
                            {(
                              value as (
                                configuration: SavedConfiguration,
                              ) => string | number
                            )(configuration)}
                          </strong>
                        ))}
                    </div>
                  ))}
                  {([['Видеопамять', 'gpu', /память видеокарты|объём памяти/i, 'ГБ'], ['Мощность БП', 'psu', /мощност/i, 'Вт'], ['ОЗУ', 'ram', /объём памяти|ёмкост/i, 'ГБ'], ['Частота ОЗУ', 'ram', /частот/i, 'МГц'], ['Ядра CPU', 'cpu', /яд(?:ра|ер)/i, ''], ['Потоки CPU', 'cpu', /потоки/i, ''], ['Частота CPU', 'cpu', /частот/i, 'ГГц'], ['Накопители', 'storage', /ёмкост|объём/i, 'ГБ'] ] as const).map(([label, slug, pattern, unit]) => { const values = comparedConfigurations.map((configuration) => ({ value: numericSpec(configuration, slug, pattern), present: hasCategoryComponent(configuration, slug) })); const comparable = values.filter((entry) => entry.present && entry.value > 0); const best = comparable.length >= 2 ? Math.max(...comparable.map((entry) => entry.value)) : null; return <div className="comparison-row" key={label}><span>{label}</span>{values.map((entry, index) => <strong className={!entry.present ? 'comparison-missing' : best != null && entry.value === best ? 'comparison-best' : ''} title={!entry.present ? `В сборке «${comparedConfigurations[index].name}» компонент не выбран` : undefined} key={comparedConfigurations[index].id}>{!entry.present ? 'Не выбрано' : entry.value ? `${entry.value} ${unit}` : '—'}</strong>)}</div>; })}
                </div>
              )}
            </div>
          )}
        </section>
        {isAdmin && adminPageOpen && (
          <section
            className="section admin-section"
            aria-labelledby="admin-title"
          >
            <div className="section-heading">
              <div>
                <div className="eyebrow">ADMINISTRATION</div>
                <h2 id="admin-title">
                  Пользователи и сохранённые конфигурации
                </h2>
                <p>
                  Управляйте ролями зарегистрированных пользователей и
                  просматривайте все сохранённые сборки.
                </p>
              </div>
              <div className="admin-header-actions"><button className="outline-button" type="button" onClick={() => void loadAdministration()}>Обновить</button><button className="text-button" type="button" onClick={() => setAdminPageOpen(false)}>Вернуться в каталог</button></div>
            </div>
            {adminError && (
              <div className="catalog-error" role="alert">
                {adminError}
              </div>
            )}
            <div className="admin-grid">
              <section>
                <h3>Пользователи</h3>
                <input className="admin-user-filter" name="admin-user-search" value={adminUserSearch} onChange={(event) => setAdminUserSearch(event.target.value)} placeholder="Поиск по имени или email" />
                <div className="admin-list">
                  {adminUsers.filter((user) => `${user.displayName ?? ""} ${user.email}`.toLowerCase().includes(adminUserSearch.toLowerCase())).map((user) => (
                    <div className="admin-row" key={user.id}>
                      <span>
                        <strong>{user.displayName || user.email}</strong>
                        <small>
                          {user.email} · сборок: {user.configurationCount}
                        </small>
                      </span>
                      <select
                        name={`role-${user.id}`}
                        value={user.role}
                        onChange={(event) =>
                          void updateUserRole(
                            user.id,
                            event.target.value as "USER" | "ADMIN",
                          )
                        }
                      >
                        <option value="USER">Пользователь</option>
                        <option value="ADMIN">Администратор</option>
                      </select>
                      <button className="outline-button" type="button" onClick={() => setAdminConfigurationOwnerId((ownerId) => ownerId === user.id ? null : user.id)}>Сборки</button>
                    </div>
                  ))}
                </div>
              </section>
              <section>
                <h3>Сохранённые сборки пользователей</h3>
                <div className="admin-list">
                  {adminConfigurations.filter((configuration) => !adminConfigurationOwnerId || configuration.ownerId === adminConfigurationOwnerId).map((configuration) => (
                    <div className="admin-row admin-configuration-row" key={configuration.id}>
                      <span>
                        <strong>{configuration.name}</strong>
                        <small>
                          {configuration.ownerName || configuration.ownerEmail}{" "}
                          · {configuration.componentCount} шт. ·{" "}
                          {Number(configuration.totalPowerW).toLocaleString(
                            "ru-RU",
                          )}{" "}
                          Вт
                        </small>
                      </span>
                      <strong>
                        {Number(configuration.totalPrice).toLocaleString(
                          "ru-RU",
                        )}{" "}
                        BYN
                      </strong>
                      <button className="outline-button" type="button" onClick={() => { setSelectedComponents(configuration.components); setAdminPageOpen(false); setTimeout(() => document.getElementById("builder")?.scrollIntoView({ behavior: "smooth" }), 0); }}>Открыть</button>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </section>
        )}
        {isAdmin && adminPageOpen && (
          <section
            className="section admin-reference"
            aria-labelledby="reference-title"
          >
            <div className="section-heading">
              <div>
                <div className="eyebrow">REFERENCE DATA</div>
                <h2 id="reference-title">Справочник категорий</h2>
                <p>
                  Категории используются для организации каталога и проверки
                  совместимости.
                </p>
              </div>
              <button
                className="outline-button"
                type="button"
                onClick={() => setCategoryEditor({ category: null, name: "", slug: "", description: "" })}
              >
                Добавить категорию
              </button>
            </div>
            <div className="admin-list reference-list">
              {adminCategories.map((category) => (
                <div className="admin-row" key={category.id}>
                  <span>
                    <strong>{category.name}</strong>
                    <small>
                      {category.slug}
                      {category.description ? ` · ${category.description}` : ""}
                    </small>
                  </span>
                  <span className="reference-actions">
                    <button type="button" className="text-button" onClick={() => void moveCategory(category.id, -1)}>↑</button>
                    <button type="button" className="text-button" onClick={() => void moveCategory(category.id, 1)}>↓</button>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setCategoryEditor({ category, name: category.name, slug: category.slug, description: category.description ?? "" })}
                    >
                      Переименовать
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => void manageCategory("delete", category)}
                    >
                      Удалить
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
        <footer className="footer">
          <span>
            PC<span className="red">.</span> CONFIGURATOR
          </span>
          <span>
            BUILT FOR YOUR NEXT BUILD <Activity size={13} />
          </span>
          <span>2026</span>
        </footer>
      </main>

      {pendingConfigurationConfirmation && (
        <div
          className="modal-backdrop confirmation-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !configurationBusy)
              setPendingConfigurationConfirmation(null);
          }}
        >
          <section
            className="component-modal action-confirmation-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="configuration-confirmation-title"
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">PC CONFIGURATOR</div>
                <h2 id="configuration-confirmation-title">
                  {pendingConfigurationConfirmation.action === "delete"
                    ? "Удалить сборку?"
                    : pendingConfigurationConfirmation.action === "clear"
                      ? "Очистить текущую сборку?"
                      : "Обновить сборку?"}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Закрыть"
                disabled={configurationBusy}
                onClick={() => setPendingConfigurationConfirmation(null)}
              >
                <X size={20} />
              </button>
            </div>
            <p>
              {pendingConfigurationConfirmation.action === "delete" && pendingConfigurationConfirmation.configuration ? (
                <>
                  Вы действительно хотите удалить сборку{" "}
                  <strong>
                    «{pendingConfigurationConfirmation.configuration.name}»
                  </strong>
                  ?
                </>
              ) : pendingConfigurationConfirmation.action === "clear" ? (
                <>Все выбранные комплектующие будут удалены из конструктора. Сохранённые сборки не изменятся.</>
              ) : (
                <>
                  Сборка с названием{" "}
                  <strong>
                    «{pendingConfigurationConfirmation.configuration?.name}»
                  </strong>{" "}
                  уже существует. Заменить её текущей конфигурацией? Старый
                  состав сборки будет перезаписан.
                </>
              )}
            </p>
            {(pendingConfigurationConfirmation.action === "delete" || pendingConfigurationConfirmation.action === "clear") && (
              <p className="confirmation-warning">
                Это действие нельзя отменить.
              </p>
            )}
            <div className="confirmation-modal-actions">
              <button
                className="outline-button"
                type="button"
                disabled={configurationBusy}
                onClick={() => setPendingConfigurationConfirmation(null)}
              >
                Отмена
              </button>
              <button
                className="primary-button"
                type="button"
                disabled={configurationBusy}
                onClick={confirmPendingConfigurationAction}
              >
                {configurationBusy
                  ? pendingConfigurationConfirmation.action === "delete"
                    ? "Удаление…"
                    : "Сохранение…"
                  : pendingConfigurationConfirmation.action === "delete"
                    ? "Да, удалить"
                    : pendingConfigurationConfirmation.action === "clear"
                      ? "Да, очистить"
                      : "Да, обновить"}
              </button>
            </div>
          </section>
        </div>
      )}

      {authModalOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setAuthModalOpen(false);
          }}
        >
          <form className="component-modal auth-modal" onSubmit={submitAuth} noValidate>
            <div className="modal-heading">
              <div>
                <div className="eyebrow">PC CONFIGURATOR ACCOUNT</div>
                <h2>
                  {authMode === "login" ? "Вход в систему" : "Регистрация"}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Закрыть"
                onClick={() => setAuthModalOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <label>
              Email
              <input
                name="email"
                autoComplete="email"
                required
                type="email"
                maxLength={254}
                value={authEmail}
                aria-invalid={Boolean(authError && (!authEmail.trim() || !emailPattern.test(authEmail.trim())))}
                aria-describedby={authError ? "auth-validation-error" : undefined}
                onChange={(e) => {
                  setAuthEmail(e.target.value);
                  setAuthError("");
                }}
              />
            </label>
            <label>
              Пароль
              <input
                name="password"
                autoComplete={
                  authMode === "login" ? "current-password" : "new-password"
                }
                required
                type="password"
                minLength={authMode === "register" ? 8 : 1}
                maxLength={72}
                value={authPassword}
                aria-invalid={Boolean(authError && !authPassword)}
                aria-describedby={authError ? "auth-validation-error" : undefined}
                onChange={(e) => {
                  setAuthPassword(e.target.value);
                  setAuthError("");
                }}
              />
            </label>
            {authError && (
              <div id="auth-validation-error" className="catalog-error" role="alert">
                {authError}
              </div>
            )}
            <div className="modal-actions">
              <button
                className="text-button"
                type="button"
                onClick={() => {
                  setAuthMode(authMode === "login" ? "register" : "login");
                  setAuthError("");
                }}
              >
                {authMode === "login"
                  ? "Создать аккаунт"
                  : "Уже есть аккаунт? Войти"}
              </button>
              <button className="primary-button" type="submit">
                {authMode === "login" ? "Войти" : "Зарегистрироваться"}
              </button>
            </div>
          </form>
        </div>
      )}

      {profileModalOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !profileBusy)
              setProfileModalOpen(false);
          }}
        >
          <form
            className="component-modal profile-modal"
            onSubmit={submitProfile}
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">ACCOUNT SETTINGS</div>
                <h2>Настройки профиля</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Закрыть"
                disabled={profileBusy}
                onClick={() => setProfileModalOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="profile-avatar-editor">
              <span className="profile-avatar-large">
                {profileAvatarUrl ? (
                  <img
                    src={profileAvatarUrl}
                    alt="Предпросмотр фото профиля"
                    width="64"
                    height="64"
                  />
                ) : (
                  (authUser?.displayName ||
                    authUser?.email ||
                    "G")[0].toUpperCase()
                )}
              </span>
              <label className="avatar-upload">
                <Camera size={16} /> Выбрать фото
                <input
                  name="profile-avatar"
                  type="file"
                  accept="image/*"
                  onChange={(e) =>
                    void selectProfileAvatar(e.target.files?.[0] ?? null)
                  }
                />
              </label>
              {profileAvatarUrl && (
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setProfileAvatarUrl(null)}
                >
                  Удалить фото
                </button>
              )}
            </div>
            <label>
              Имя аккаунта
              <input name="profile-display-name" autoComplete="name" minLength={2} maxLength={80} value={profileDisplayName} onChange={(e) => setProfileDisplayName(e.target.value)} />
            </label>
            <label>
              Email
              <input
                name="profile-email"
                autoComplete="email"
                required
                type="email"
                maxLength={254}
                value={profileEmail}
                onChange={(e) => setProfileEmail(e.target.value)}
              />
            </label>
            <label>
              Текущий пароль{" "}
              <small className="field-hint">
                Нужен только при смене почты или пароля.
              </small>
              <input
                name="current-password"
                autoComplete="current-password"
                type="password"
                maxLength={72}
                value={profileCurrentPassword}
                onChange={(e) => setProfileCurrentPassword(e.target.value)}
              />
            </label>
            <label>
              Новый пароль
              <input
                name="new-password"
                autoComplete="new-password"
                type="password"
                minLength={8}
                maxLength={72}
                value={profileNewPassword}
                onChange={(e) => setProfileNewPassword(e.target.value)}
                placeholder="Оставьте пустым, чтобы не менять"
              />
            </label>
            {profileError && (
              <div className="catalog-error" role="alert">
                {profileError}
              </div>
            )}
            <div className="modal-actions">
              <button
                className="text-button"
                type="button"
                disabled={profileBusy}
                onClick={() => setProfileModalOpen(false)}
              >
                Отмена
              </button>
              <button
                className="primary-button"
                type="submit"
                disabled={profileBusy}
              >
                {profileBusy ? "Сохранение…" : "Сохранить изменения"}
              </button>
            </div>
          </form>
        </div>
      )}

      {catalogDataImportOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !catalogDataBusy)
              setCatalogDataImportOpen(false);
          }}
        >
          <form
            className="component-modal catalog-import-modal"
            onSubmit={importCatalogData}
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">CATALOG DATA IMPORT</div>
                <h2>Цены и изображения</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Закрыть"
                disabled={catalogDataBusy}
                onClick={() => setCatalogDataImportOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <p className="details-description">
              Импорт сопоставляет позиции только по артикулу производителя
              (MPN), поэтому не подменяет цену или фото у похожей, но другой
              модели.
            </p>
            <label>
              Название источника
              <input
                required
                maxLength={120}
                value={catalogDataSource}
                placeholder="Например, OnLife / Open Icecat"
                onChange={(e) => setCatalogDataSource(e.target.value)}
              />
            </label>
            <label>
              Файл прайс-листа
              <input
                required
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) =>
                  setCatalogDataFile(e.target.files?.[0] ?? null)
                }
              />
              <small className="field-hint">
                Столбцы: partNumber (или mpn/артикул), manufacturer, price,
                productUrl, imageUrl, imageUrls, shop. Если указан shop, price
                импортируется как отдельное предложение магазина. Цена — в BYN;
                поддерживаются CSV и XLSX.
              </small>
            </label>
            {catalogDataError && (
              <div className="catalog-error" role="alert">
                {catalogDataError}
              </div>
            )}
            <div className="modal-actions">
              <button
                className="text-button"
                type="button"
                disabled={catalogDataBusy}
                onClick={() => setCatalogDataImportOpen(false)}
              >
                Отмена
              </button>
              <button
                className="primary-button"
                type="submit"
                disabled={catalogDataBusy}
              >
                {catalogDataBusy ? "Импорт…" : "Загрузить прайс-лист"}
              </button>
            </div>
          </form>
        </div>
      )}

      {detailsItem && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDetailsItem(null);
          }}
        >
          <div
            className="component-modal details-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Характеристики комплектующей"
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">COMPONENT DETAILS</div>
                <h2>
                  {detailsItem.manufacturer} {detailsItem.model}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Закрыть"
                onClick={() => setDetailsItem(null)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="details-meta">
              <span>
                {detailsItem.categoryEntity?.name ??
                  categories.find((c) => c.id === detailsItem.categoryId)
                    ?.name ??
                  detailsItem.category}
              </span>
              <strong>
                {detailsItem.price == null
                  ? "Цена не указана"
                  : `${Number(detailsItem.price).toLocaleString("ru-RU", { maximumFractionDigits: 2 })} BYN`}
              </strong>
            </div>
            {getComponentImages(detailsItem).length > 0 && (
              <div className="details-gallery">
                <div className="details-gallery-main">
                  <img
                    src={
                      getComponentImages(detailsItem)[
                        Math.min(
                          detailsImageIndex,
                          getComponentImages(detailsItem).length - 1,
                        )
                      ]
                    }
                    alt={`${detailsItem.manufacturer} ${detailsItem.model}, фото ${detailsImageIndex + 1}`}
                  />
                  {getComponentImages(detailsItem).length > 1 && (
                    <>
                      <button
                        type="button"
                        className="gallery-arrow gallery-prev"
                        aria-label="Предыдущее изображение"
                        onClick={() =>
                          setDetailsImageIndex(
                            (index) =>
                              (index -
                                1 +
                                getComponentImages(detailsItem).length) %
                              getComponentImages(detailsItem).length,
                          )
                        }
                      >
                        <ChevronLeft size={20} />
                      </button>
                      <button
                        type="button"
                        className="gallery-arrow gallery-next"
                        aria-label="Следующее изображение"
                        onClick={() =>
                          setDetailsImageIndex(
                            (index) =>
                              (index + 1) %
                              getComponentImages(detailsItem).length,
                          )
                        }
                      >
                        <ChevronRight size={20} />
                      </button>
                      <span className="gallery-counter">
                        {detailsImageIndex + 1} /{" "}
                        {getComponentImages(detailsItem).length}
                      </span>
                    </>
                  )}
                </div>
                {getComponentImages(detailsItem).length > 1 && (
                  <div className="details-gallery-thumbs">
                    {getComponentImages(detailsItem).map((url, index) => (
                      <button
                        type="button"
                        key={url}
                        className={index === detailsImageIndex ? "active" : ""}
                        onClick={() => setDetailsImageIndex(index)}
                        aria-label={`Показать фото ${index + 1}`}
                      >
                        <img src={url} alt="" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {detailsItem.manufacturerPartNumber && (
              <p className="details-source">
                Артикул производителя: {detailsItem.manufacturerPartNumber}
              </p>
            )}
            {detailsItem.priceSource && (
              <p className="details-source">
                Источник цены:{" "}
                {detailsItem.priceUrl ? (
                  <a
                    href={detailsItem.priceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {detailsItem.priceSource}
                  </a>
                ) : (
                  detailsItem.priceSource
                )}
                {detailsItem.priceUpdatedAt
                  ? ` · обновлено ${new Date(detailsItem.priceUpdatedAt).toLocaleDateString("ru-RU")}`
                  : ""}
              </p>
            )}
            {getPriceOffers(detailsItem).length > 0 && (
              <section className="price-offers">
                <h3>Предложения магазинов</h3>
                {getPriceOffers(detailsItem).map((offer, index) => (
                  <div
                    className="price-offer"
                    key={`${offer.shop}-${offer.price}-${index}`}
                  >
                    <span>{offer.shop}</span>
                    <strong>
                      {offer.price.toLocaleString("ru-RU", {
                        maximumFractionDigits: 2,
                      })}{" "}
                      BYN
                    </strong>
                    {offer.url && (
                      <a href={offer.url} target="_blank" rel="noreferrer">
                        В магазин
                      </a>
                    )}
                  </div>
                ))}
              </section>
            )}
            {detailsItem.imageSource && (
              <p className="details-source">
                Источник изображения:{" "}
                {detailsItem.imageSource === "Open Icecat" ? (
                  <a href="https://icecat.biz" target="_blank" rel="noreferrer">
                    Specs Icecat
                  </a>
                ) : (
                  detailsItem.imageSource
                )}
              </p>
            )}
            {getSpecificationEntries(detailsItem).length === 0 &&
              descriptionText(detailsItem.description) && (
                <p className="details-description">
                  {descriptionText(detailsItem.description)}
                </p>
              )}
            {getSpecificationEntries(detailsItem).length ? (
              <div className="specification-groups">
                {groupSpecifications(getSpecificationEntries(detailsItem)).map(
                  (group) => (
                    <section className="specification-group" key={group.title}>
                      <h3>{group.title}</h3>
                      <div className="specification-grid">
                        {group.entries.map((entry, index) => (
                          <div
                            className="specification-item"
                            key={`${entry.label}-${index}`}
                          >
                            <span>{entry.label}</span>
                            <strong>{entry.value}</strong>
                          </div>
                        ))}
                      </div>
                    </section>
                  ),
                )}
              </div>
            ) : (
              <div className="catalog-empty details-empty">
                Для этой комплектующей подробные характеристики пока не
                загружены.
              </div>
            )}
            <div className="modal-actions">
              <button
                className="outline-button"
                type="button"
                onClick={() => {
                  toggleSelectedComponent(detailsItem);
                  setDetailsItem(null);
                }}
              >
                <Plus size={15} /> Добавить в сборку
              </button>
              {isAdmin && (
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => {
                    const item = detailsItem;
                    setDetailsItem(null);
                    openEdit(item);
                  }}
                >
                  Редактировать
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {modalOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <form className="component-modal" onSubmit={saveComponent}>
            <div className="modal-heading">
              <div>
                <div className="eyebrow">
                  {editing ? "EDIT COMPONENT" : "NEW COMPONENT"}
                </div>
                <h2>{editing ? "Редактирование" : "Новая комплектующая"}</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Закрыть"
                onClick={() => setModalOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <label>
              Категория
              <select
                required
                value={form.categoryId}
                onChange={(e) =>
                  setForm({ ...form, categoryId: e.target.value })
                }
              >
                <option value="">Выберите категорию</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="modal-two-columns">
              <label>
                Производитель
                <input
                  required
                  maxLength={120}
                  value={form.manufacturer}
                  onChange={(e) =>
                    setForm({ ...form, manufacturer: e.target.value })
                  }
                />
              </label>
              <label>
                Модель
                <input
                  required
                  maxLength={180}
                  value={form.model}
                  onChange={(e) => setForm({ ...form, model: e.target.value })}
                />
              </label>
            </div>
            <div className="modal-two-columns">
              <label>
                Цена, BYN
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                />
              </label>
              {categories.find((category) => category.id === form.categoryId)
                ?.slug === "psu" && (
                <label>
                  Мощность блока питания, Вт
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={form.powerW}
                    onChange={(e) =>
                      setForm({ ...form, powerW: e.target.value })
                    }
                  />
                </label>
              )}
            </div>
            <label>
              Описание
              <textarea
                rows={3}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
              />
            </label>
            <label>
              Характеристики
              <textarea
                rows={6}
                placeholder="Например: Сокет: AM5\nЯдра: 8\nПотоки: 16"
                value={form.specifications}
                onChange={(e) =>
                  setForm({ ...form, specifications: e.target.value })
                }
              />
              <small className="field-hint">
                Указывай по одной характеристике на строку в формате «Название:
                значение».
              </small>
            </label>
            <label>
              Ссылка на изображение
              <input
                type="url"
                maxLength={1000}
                value={form.imageUrl}
                onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
              />
            </label>
            <label>
              Дополнительные изображения
              <textarea
                rows={3}
                placeholder="https://...\nhttps://..."
                value={form.imageUrls}
                onChange={(e) =>
                  setForm({ ...form, imageUrls: e.target.value })
                }
              />
              <small className="field-hint">
                Добавляй по одной HTTPS-ссылке на строку. Они появятся в галерее
                комплектующей.
              </small>
            </label>
            <div className="modal-actions">
              <button
                className="text-button"
                type="button"
                onClick={() => setModalOpen(false)}
              >
                Отмена
              </button>
              <button
                className="primary-button"
                type="submit"
                disabled={saving}
              >
                {saving
                  ? "Сохранение…"
                  : editing
                    ? "Сохранить"
                    : "Создать компонент"}
              </button>
            </div>
          </form>
        </div>
      )}
      {categoryEditor && <div className="modal-backdrop"><form className="component-modal" onSubmit={saveCategoryEditor}><div className="modal-heading"><h2>{categoryEditor.category ? "Редактирование категории" : "Новая категория"}</h2><button className="modal-close" type="button" onClick={() => setCategoryEditor(null)}><X size={20} /></button></div><label>Название<input required value={categoryEditor.name} onChange={(e) => setCategoryEditor({ ...categoryEditor, name: e.target.value })} /></label><label>Системный код<input required disabled={Boolean(categoryEditor.category)} value={categoryEditor.slug} onChange={(e) => setCategoryEditor({ ...categoryEditor, slug: e.target.value })} /></label><label>Описание<textarea rows={3} value={categoryEditor.description} onChange={(e) => setCategoryEditor({ ...categoryEditor, description: e.target.value })} /></label><div className="modal-actions"><button className="text-button" type="button" onClick={() => setCategoryEditor(null)}>Отмена</button><button className="primary-button" type="submit">Сохранить</button></div></form></div>}
    </div>
  );
}
export default App;
