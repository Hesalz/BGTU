import { componentImageUrls, decimal, invalidPriceRange, numericInput, validHttpUrl } from "../src/validation.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { characteristicFilters, characteristicValues } from "../src/catalog/filters.ts";
import { getCardPreview, getComponentImages, getPriceOffers } from "../src/catalog/media.ts";
import { activeRequirements, catalogSpecifications, getSpecificationEntries } from "../src/catalog/specifications.ts";

test("CPU cards show mandatory fields before additional facts and stop at four", () => {
  const cpu = {
    category: "cpu",
    specifications: JSON.stringify({ threads: 16, cores: 8, base_clock: 3.5, tdp: 65, socket: "AM5" }),
  };
  const specs = catalogSpecifications(cpu, [
    { key: "tdp", label: "TDP, Вт" },
    { key: "socket", label: "Сокет" },
  ]);
  assert.deepEqual(specs.map(entry => entry.value), ["AM5", "65 Вт", "8", "16"]);
  assert.ok(getSpecificationEntries(cpu).length > specs.length);
});

test("required fields depend on the cooling method and available M.2 slots", () => {
  const fields = [{ condition: "air" }, { condition: "liquid" }, { condition: "hasM2" }];
  assert.deepEqual(activeRequirements(fields, { cooling_method: "воздушное", m_2_slots: 0 }), [fields[0]]);
  assert.deepEqual(activeRequirements(fields, { cooling_method: "жидкостное", m_2_slots: "2" }), fields.slice(1));
});

test("a card with many mandatory fields still only displays four", () => {
  const values = { memory_slots: 4, socket: "AM5", memory_type: "DDR5", form_factor: "ATX", sata_ports: 6 };
  const fields = Object.keys(values).map(key => ({ key, label: key }));
  const item = { category: "motherboard", specifications: JSON.stringify(values) };
  assert.deepEqual(catalogSpecifications(item, fields).map(entry => entry.key),
    ["socket", "memory_type", "form_factor", "memory_slots"]);
});

test("gallery keeps the primary image first, removes duplicates and falls back to full-size images", () => {
  const imageUrl = "https://example.test/1";
  const item = { imageUrl, imageUrls: JSON.stringify(["https://example.test/2", imageUrl, null, "invalid"]) };
  const images = getComponentImages(item);
  assert.deepEqual(images, [imageUrl, "https://example.test/2"]);
  assert.equal(getCardPreview(item, images), imageUrl);
  assert.equal(getCardPreview({ ...item, imagePreviewUrl: "https://example.test/small" }, images), "https://example.test/small");
  assert.deepEqual(getPriceOffers({ priceOffers: "invalid" }), []);
});

test("power filter uses the component power or the specification and skips missing values", () => {
  const { min, max, values } = characteristicValues([
    { id: "a", powerW: 850, specifications: '{"wattage":500}' },
    { id: "b", specifications: '{"wattage":"750,5 Вт"}' },
    { id: "c", specifications: null },
  ], characteristicFilters.psu);
  assert.deepEqual([min, max], [750.5, 850]);
  assert.deepEqual([...values], [["a", 850], ["b", 750.5]]);
});

test("price input supports both decimal separators and rejects an invalid edit as a whole", () => {
  for (const raw of ["", "0", "0,", "123.45", "9999999999,99"]) assert.equal(numericInput(raw, "price"), raw);
  for (const raw of ["1e2", "abc", "5руб", "-90", "1.2.3", "10000000000", "1,002", "  "]) {
    assert.equal(numericInput(raw, "price"), null);
  }
  assert.equal(decimal("45,67"), 45.67);
  assert.equal(invalidPriceRange("100", "99,99"), true);
  assert.equal(invalidPriceRange("10.50", "10,50"), false);
  assert.equal(invalidPriceRange("10", ""), false);
});

test("quantities accept only digits while measurements accept decimals", () => {
  for (const kind of ["count", "positiveCount"]) {
    for (const raw of ["1e3", "-1", "3,2", "4.5", "+2"]) assert.equal(numericInput(raw, kind), null);
  }
  assert.equal(numericInput("0", "count"), "0");
  assert.equal(numericInput("2,5", "positive"), "2,5");
  assert.equal(numericInput("a", "positive"), null);
});

test("gallery input checks all links and deduplicates the cover", () => {
  const url = "https://example.test/image.png";
  assert.deepEqual(componentImageUrls(url, url + "\r\n http://example.test/a "), [url, "http://example.test/a"]);
  assert.ok(validHttpUrl(url));
  for (const value of ["https://", "ftp://example.test", "abc", "https://a b"]) assert.equal(validHttpUrl(value), false);
});
