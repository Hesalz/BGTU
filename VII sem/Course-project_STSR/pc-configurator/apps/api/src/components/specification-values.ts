import type { ComponentSpecification } from './entities/component-specification.entity';

export function parseSpecificationValue(valueJson: string): unknown {
  try {
    return JSON.parse(valueJson);
  } catch {
    // Older imports stored some values as plain text.
    return valueJson;
  }
}

export function specificationValues(rows: ComponentSpecification[]): Record<string, unknown> {
  return Object.fromEntries(rows.map(row => [row.key, parseSpecificationValue(row.valueJson)]));
}

export function parseWattage(value: unknown): number | null {
  const watts = Number(String(value ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/)?.[0]);
  return Number.isFinite(watts) ? watts : null;
}
