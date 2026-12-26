import { Plus, Trash2 } from "lucide-react";

export type ExtraRow = {
  id: number;
  name: string;
  value: unknown;
  original?: { key: string; name: string; value: unknown };
};

const suggestions: Record<string, string[]> = {
  cpu: ["Ядра", "Потоки", "Базовая частота", "Максимальная частота", "Кэш", "Техпроцесс"],
  motherboard: ["Чипсет", "Wi-Fi", "Bluetooth", "Количество фаз питания"],
  ram: ["Частота", "Тайминги", "CAS Latency", "Напряжение", "Поддержка ECC"],
  storage: ["Ёмкость", "Тип накопителя", "Последовательное чтение", "Последовательная запись", "Ресурс записи"],
  gpu: ["Объём памяти", "Тип памяти", "Разрядность шины памяти", "Видеовыходы"],
  cooling: ["Уровень шума", "Количество вентиляторов", "Размер вентилятора", "Подсветка"],
  psu: ["Сертификат эффективности", "Модульные кабели", "Размер вентилятора"],
  case: ["Цвет", "Материал корпуса", "Боковая панель", "Вентиляторы в комплекте"],
};

const blank = (id: number): ExtraRow => ({ id, name: "", value: "" });
const normalized = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase().replace(/ё/g, "е");
const fieldLabel = (labels: Record<string, string>, key: string) =>
  typeof labels[key] === "string" ? labels[key] : key;

export function extraRows(values: Record<string, unknown>, labels: Record<string, string>) {
  const entries = Object.entries(values);
  if (!entries.length) return [blank(0)];
  return entries.map(([key, value], id): ExtraRow => {
    const name = fieldLabel(labels, key);
    return { id, name, value, original: { key, name, value } };
  });
}

function rowKey(row: ExtraRow) {
  const name = row.name.trim();
  return row.original?.name === name ? row.original.key : name;
}

function savedValue(value: unknown, original: unknown): unknown {
  if (value === original) return original;
  if (typeof value === "string") {
    const text = value.trim();
    const numeric = text.replace(",", ".");
    return typeof original === "number" && /^-?\d+(\.\d+)?$/.test(numeric) && Number.isFinite(Number(numeric))
      ? Number(numeric) : text;
  }
  if (Array.isArray(value) && Array.isArray(original)) {
    return value.map((part, i) => savedValue(part, original[i]));
  }
  if (value && typeof value === "object" && original && typeof original === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, part]) =>
      [key, savedValue(part, (original as Record<string, unknown>)[key])]));
  }
  return value;
}

export function extraValues(rows: ExtraRow[]) {
  return Object.fromEntries(rows.filter(row => row.name.trim()).map(row =>
    [rowKey(row), savedValue(row.value, row.original?.value)]));
}

type ValueProps = {
  label: string;
  labels: Record<string, string>;
  value: unknown;
  required: boolean;
  onChange: (value: unknown) => void;
};

// Imported values can contain several properties, e.g. core and thread counts.
// Edit each leaf without converting the original structure into a string.
function ValueField({ label, labels, value, required, onChange }: ValueProps) {
  if (value !== null && typeof value === "object") {
    return <div className="extra-parts">
      {Object.entries(value).map(([key, part]) => (
        <label key={key}>
          {Array.isArray(value) ? `Значение ${Number(key) + 1}` : fieldLabel(labels, key)}
          <ValueField label={`${label}, ${fieldLabel(labels, key)}`} labels={labels} value={part} required
            onChange={next => onChange(Array.isArray(value)
              ? value.map((v, i) => i === Number(key) ? next : v)
              : { ...value, [key]: next })} />
        </label>
      ))}
    </div>;
  }
  if (typeof value === "boolean") {
    return <select aria-label={label} value={String(value)} onChange={e => onChange(e.target.value === "true")}>
      <option value="true">Да</option><option value="false">Нет</option>
    </select>;
  }
  return <input aria-label={label} placeholder="Значение" required={required}
    value={String(value ?? "")}
    ref={node => node?.setCustomValidity(required && !String(value ?? "").trim() ? "Укажите значение характеристики." : "")}
    onChange={e => onChange(e.target.value)} />;
}

type Props = {
  rows: ExtraRow[];
  onChange: (rows: ExtraRow[]) => void;
  category: string;
  labels: Record<string, string>;
  requiredFields: { key: string; label: string }[];
};

export function AdditionalSpecifications({ rows, onChange, category, labels, requiredFields }: Props) {
  const reserved = new Set(requiredFields.flatMap(f => [f.key, f.label, labels[f.key] ?? f.label]).map(normalized));
  const names = new Map<string, number>();
  const keys = new Map<string, number>();
  for (const row of rows) {
    const name = normalized(row.name);
    const key = normalized(rowKey(row));
    names.set(name, (names.get(name) ?? 0) + 1);
    keys.set(key, (keys.get(key) ?? 0) + 1);
  }
  const update = (row: ExtraRow, patch: Partial<ExtraRow>) =>
    onChange(rows.map(current => current.id === row.id ? { ...current, ...patch } : current));
  const add = () => {
    const id = (rows[rows.length - 1]?.id ?? -1) + 1;
    onChange([...rows, blank(id)]);
    requestAnimationFrame(() => document.getElementById(`extra-name-${id}`)?.focus());
  };
  return (
    <fieldset className="extra-specifications">
      <legend>Дополнительные характеристики</legend>
      <p className="field-hint">Выберите название из подсказок или введите своё.</p>
      <datalist id="extra-name-options">
        {(suggestions[category] ?? []).filter(name => !names.has(normalized(name)) && !reserved.has(normalized(name)))
          .map(name => <option key={name} value={name} />)}
      </datalist>
      {rows.map((row, index) => {
        const name = normalized(row.name);
        const hasValue = typeof row.value !== "string" || !!row.value.trim();
        const unchanged = row.original?.name === row.name.trim();
        const duplicate = !unchanged && ((names.get(name) ?? 0) > 1 || (keys.get(name) ?? 0) > 1);
        const error = !name ? (hasValue ? "Укажите название характеристики." : "")
          : !unchanged && reserved.has(name) ? "Это обязательная характеристика. Заполните её выше."
          : duplicate ? "Характеристика с таким названием уже добавлена." : "";
        return (
          <div className="extra-row" key={row.id}>
            <input id={`extra-name-${row.id}`} aria-label={`Название характеристики ${index + 1}`}
              list="extra-name-options" placeholder="Название" maxLength={160} value={row.name}
              ref={node => node?.setCustomValidity(error)}
              onChange={e => update(row, { name: e.target.value })} />
            <ValueField label={`Значение характеристики ${index + 1}`} labels={labels} value={row.value}
              required={!!name} onChange={value => update(row, { value })} />
            <button type="button" className="extra-remove" title="Удалить характеристику"
              aria-label={`Удалить характеристику ${row.name || index + 1}`}
              onClick={() => onChange(rows.filter(other => other.id !== row.id))}>
              <Trash2 size={16} />
            </button>
            {name && error && <small role="alert">{error}</small>}
          </div>
        );
      })}
      <button type="button" className="extra-add" onClick={add}>
        <Plus size={16} /> Добавить характеристику
      </button>
    </fieldset>
  );
}
