import { parseSpecificationValue, parseWattage } from '../components/specification-values';
import type { Configuration } from './configuration.entity';

export function summarizeConfiguration(row: Configuration) {
  const components = [...(row.items ?? [])]
    .sort((left, right) => left.position - right.position)
    .flatMap(item => item.component ? Array.from({ length: item.quantity }, () => item.component) : []);

  let totalPrice = 0;
  let totalPowerW = 0;
  for (const component of components) {
    totalPrice += component.price ?? 0;
    const entry = component.specificationEntries?.find(item => item.key === 'wattage');
    if (entry) totalPowerW += parseWattage(parseSpecificationValue(entry.valueJson)) ?? 0;
  }
  return { components, totalPrice, totalPowerW };
}
