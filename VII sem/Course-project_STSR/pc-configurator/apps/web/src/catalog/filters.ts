import { getSpecificationEntries } from "./specifications.ts";
import type { ComponentItem } from "./types";

type CharacteristicFilter = {
  label: string;
  unit: string;
  labels: RegExp;
  fromPower?: boolean;
};
type SpecificationFilter = { key: string; label: string; placeholder: string };

export const characteristicFilters: Record<string, CharacteristicFilter> = {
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

export const categorySpecificationFilters: Record<string, SpecificationFilter[]> = {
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

export function characteristicValues(items: ComponentItem[], filter?: CharacteristicFilter) {
  const values = new Map<string, number>();
  if (filter) {
    for (const item of items) {
      const raw = filter.fromPower && item.powerW != null
        ? String(item.powerW)
        : getSpecificationEntries(item).find(entry => filter.labels.test(entry.label))?.value;
      const value = Number(raw?.replace(",", ".").match(/\d+(?:\.\d+)?/)?.[0]);
      if (Number.isFinite(value)) values.set(item.id, value);
    }
  }
  return {
    values,
    min: values.size ? Math.min(...values.values()) : 0,
    max: values.size ? Math.max(...values.values()) : 0,
  };
}
