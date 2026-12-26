import { useState, type InputHTMLAttributes } from "react";
import { decimal, numericInput, type NumericKind } from "./validation";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "type" | "onChange" | "inputMode"> & {
  kind: NumericKind;
  value: string;
  onChange: (value: string) => void;
};

export function NumericInput({ kind, value, onChange, onBlur, ...props }: Props) {
  const positive = kind === "positive" || kind === "positiveCount";
  const error = value && positive && decimal(value) <= 0 ? "Введите число больше нуля." : "";
  return (
    <input {...props} type="text" inputMode={kind === "price" || kind === "positive" ? "decimal" : "numeric"}
      value={value}
      ref={node => node?.setCustomValidity(error)}
      onChange={event => {
        const next = numericInput(event.target.value, kind);
        if (next !== null) onChange(next);
      }}
      onBlur={event => {
        onBlur?.(event);
        if (/[.,]$/.test(value)) onChange(value.slice(0, -1));
      }}
    />
  );
}

export function PageInput({ page, pages, onChange }: { page: number; pages: number; onChange: (page: number) => void }) {
  const [empty, setEmpty] = useState(false);
  return (
    <label className="catalog-page-input">
      <span className="sr-only">Номер страницы</span>
      <NumericInput kind="positiveCount" aria-label="Номер страницы" value={empty ? "" : String(page)}
        onBlur={() => setEmpty(false)}
        onFocus={event => event.currentTarget.select()}
        onChange={value => {
          if (!value) return setEmpty(true);
          const next = Number(value);
          if (next < 1 || next > pages) return;
          setEmpty(false);
          onChange(next);
        }} />
      <span>из {pages}</span>
    </label>
  );
}
