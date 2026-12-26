const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { AuthService } = require('../dist/auth/auth.service');
const { AdminService } = require('../dist/admin/admin.service');
const { CatalogDataImportService } = require('../dist/components/catalog-data-import.service');
const { ConfigurationsService } = require('../dist/configurations/configurations.service');
const { CompatibilityService } = require('../dist/components/compatibility.service');
const { AdminGuard } = require('../dist/auth/roles.guard');
const { JwtAuthGuard } = require('../dist/auth/auth.guard');
const { QuantityLimitsService } = require('../dist/components/quantity-limits.service');
const { validate } = require('class-validator');
const { CheckCompatibilityDto } = require('../dist/components/dto/check-compatibility.dto');
const { ReplacementRecommendationDto } = require('../dist/components/dto/replacement-recommendation.dto');
const { CreateConfigurationDto } = require('../dist/configurations/dto/create-configuration.dto');

test('a build with more than 32 instances reaches the catalog capacity check', async () => {
  const id = 'a7087300-d762-41a2-873c-895fb36261b1';
  const componentIds = Array(33).fill(id);
  for (const dto of [new CheckCompatibilityDto(), new ReplacementRecommendationDto(), new CreateConfigurationDto()]) {
    assert.deepEqual(await validate(Object.assign(dto, { componentIds, targetComponentId: id, name: 'Test' })), []);
  }
  const drive = {
    id, model: 'SSD', categoryEntity: { slug: 'storage' },
    specificationEntries: [{ key: 'interface', valueJson: '"SATA"' }, { key: 'form_factor', valueJson: '"2.5"' }],
  };
  const repo = {
    find: async () => [drive],
    query: async () => [{ slots: 4, drives: 4 }],
  };
  const service = new CompatibilityService(repo, new QuantityLimitsService(repo));
  const result = await service.check(componentIds);
  assert.equal(result.status, 'incompatible');
  assert.deepEqual(result.findings.map(f => f.rule), ['quantity-limit']);
  assert.match(result.findings[0].message, /до 4 шт/);
});

test('catalog slots limit RAM selection, the selected board determines the displayed limit and conflicts', async () => {
  const part = (id, slug, specs) => ({
    id, model: id, categoryEntity: { slug },
    specificationEntries: Object.entries(specs).map(([key, value]) => ({ key, valueJson: JSON.stringify(value) })),
  });
  const ram = { module_count: 1, capacity: 16, memory_type: 'DDR4' };
  const small = part('small', 'ram', { ...ram, form_factor: 'SO-DIMM' });
  const full = part('full', 'ram', { ...ram, form_factor: 'DIMM' });
  const ddr5 = part('ddr5', 'ram', { ...ram, memory_type: 'DDR5', form_factor: 'DIMM', capacity: 48, module_count: 2 });
  const board = part('board', 'motherboard', { memory_slots: 2, max_memory: 32, memory_type: 'DDR4', m_2_slots: 1, sata_ports: 4 });
  const service = new QuantityLimitsService({
    find: async () => [small, full, ddr5, board],
    query: async () => [{ slots: 4, drives: 6 }],
  });
  assert.equal((await service.limits([], ['small'])).small, 4);
  assert.equal((await service.limits(['small'], ['full'])).full, 3);
  await service.validate(['small'], [small]);
  await assert.rejects(service.validate(Array(5).fill('small'), [small]), /до 4 шт/);
  const limits = await service.limits(['board'], ['small', 'full', 'ddr5']);
  assert.equal(limits.small, 4);
  assert.equal(limits.full, 4);
  assert.equal(limits.ddr5, 2);
  assert.equal((await service.limits(['board', 'ddr5'], ['full'])).full, 2);
  await service.validate(['small', 'board'], [small, board]);
  await service.validate(['board', 'ddr5'], [board, ddr5]);
  const compatibility = new CompatibilityService({}, service);
  const ids = ['board', 'full', 'full', 'full'];
  await service.validate(ids, [board, full]);
  const overflow = compatibility.checkLoaded(ids, [board, full]);
  assert.equal(overflow.ramLimits.full, 2);
  assert.ok(overflow.findings.some(f => f.rule === 'memory-slots' && f.level === 'error'));
  const mixed = compatibility.checkLoaded(['full', 'ddr5', 'board'], [board, full, ddr5]);
  assert.deepEqual(mixed.ramLimits, { full: 0, ddr5: 0 });
  assert.deepEqual(compatibility.checkLoaded(['full'], [full]).ramLimits, {});
  const rules = (...parts) => compatibility.checkLoaded(parts.map(p => p.id), parts).findings.map(f => f.rule);
  assert.ok(rules(board, small).includes('ram-form-factor-small'));
  assert.ok(rules(board, ddr5).includes('memory'));
  assert.ok(rules(ddr5, board).includes('memory-capacity'));
  assert.ok(rules(full, ddr5).includes('memory'));
  assert.ok(rules(small, full).includes('memory'));
});

test('mixed RAM reductions preserve other models and count entire kits for both limits', async () => {
  const part = (id, slug, specs) => ({
    id, model: id, categoryEntity: { slug },
    specificationEntries: Object.entries({ memory_type: 'DDR4', ...specs }).map(([key, value]) => ({ key, valueJson: JSON.stringify(value) })),
  });
  const service = compatibilityFixture([
    part('board', 'motherboard', { memory_slots: 3, max_memory: 48 }),
    part('kit', 'ram', { module_count: 2, capacity: 16, form_factor: 'DIMM' }),
    part('stick', 'ram', { module_count: 1, capacity: 32, form_factor: 'DIMM' }),
  ]);
  const result = await service.check(['board', 'kit', 'stick', 'stick']);
  assert.deepEqual(result.ramLimits, { kit: 0, stick: 1 });
  assert.deepEqual(result.ramCapacityLimits, { kit: 0, stick: 1 });
  assert.equal((await service.check(['board', 'kit', 'stick'])).status, 'compatible');
  const remaining = await service.check(['board', 'stick', 'stick']);
  assert.deepEqual(remaining.ramLimits, { stick: 3 });
  assert.deepEqual(remaining.ramCapacityLimits, { stick: 1 });
  assert.deepEqual(remaining.findings.map(f => f.rule), ['memory-capacity']);
});

test('RAM slots and the combined drive connector count limit selection independently of case bays', async () => {
  const part = (id, slug, specs) => ({
    id, model: id, categoryEntity: { slug },
    specificationEntries: Object.entries(specs).map(([key, value]) => ({ key, valueJson: JSON.stringify(value) })),
  });
  const kit = part('kit', 'ram', { module_count: 2, capacity: 32, form_factor: 'DIMM', memory_type: 'DDR5' });
  const stick = part('stick', 'ram', { module_count: 1, capacity: 16, form_factor: 'DIMM', memory_type: 'DDR5' });
  const sata = part('sata', 'storage', { interface: 'SATA', form_factor: '2.5' });
  const disk = part('disk', 'storage', { interface: 'SATA', form_factor: '3.5' });
  const m2 = part('m2', 'storage', { interface: 'PCIe 4.0', form_factor: 'M.2' });
  const board = part('board', 'motherboard', { memory_slots: 2, max_memory: 32, memory_type: 'DDR5', m_2_slots: 2, sata_ports: 4 });
  const enclosure = part('case', 'case', { internal_2_5_bays: 1, internal_3_5_bays: 0, combined_2_5_3_5_bays: 1 });
  const items = [kit, stick, sata, disk, m2, board, enclosure];
  const service = new QuantityLimitsService({
    find: async () => items,
    query: async () => [{ slots: 4, drives: 13 }],
  });
  const limits = (selection, id) => service.limits(selection, [id]).then(result => result[id]);
  assert.equal(await limits([], 'kit'), 2);
  assert.equal(await limits(['stick'], 'kit'), 1);
  assert.equal(await limits([], 'sata'), 13);
  assert.equal(await limits(['m2','m2'], 'sata'), 11);
  assert.equal(await limits(['m2','m2','m2','m2'], 'kit'), 2);
  assert.equal(await limits(['kit','kit'], 'm2'), 13);
  await service.validate(['kit','kit','m2','m2','m2','m2'], [kit, m2]);
  assert.equal(await limits(['board','m2','m2'], 'kit'), 2);
  assert.equal(await limits(['board','kit'], 'm2'), 6);
  await service.validate(['board','kit','m2','m2','m2'], [board, kit, m2]);
  await assert.rejects(service.validate(['board', ...Array(7).fill('m2')], [board, m2]), /«m2».*до 6 шт/);
  assert.equal(await limits(['board','stick'], 'kit'), 1);
  assert.equal(await limits(['board','sata','sata'], 'sata'), 6);
  assert.equal(await limits(['board','sata','sata'], 'disk'), 4);
  assert.equal(await limits(['board','m2','m2'], 'sata'), 4);
  assert.equal(await limits(['board','case','disk'], 'sata'), 5);
  await service.validate(['board','kit','kit'], [board, kit]);
  await assert.rejects(service.validate(['board','kit','kit','kit'], [board, kit]), /до 2 шт/);
});

test('drive interfaces and repeated RAM mismatches are reported after selection with grouped counts', async () => {
  const part = (id, slug, specs) => ({
    id, model: id, categoryEntity: { slug },
    specificationEntries: Object.entries(specs).map(([key, value]) => ({ key, valueJson: JSON.stringify(value) })),
  });
  const board = part('board', 'motherboard', { memory_slots: 2, memory_type: 'DDR4', max_memory: 64, m_2_slots: 2, sata_ports: 2, m_2_interface: 'SATA' });
  const ram = part('ram', 'ram', { module_count: 1, capacity: 32, memory_type: 'DDR5', form_factor: 'DIMM' });
  const nvme = id => part(id, 'storage', { interface: 'PCIe 4.0', form_factor: 'M.2' });
  const items = [board, ram, nvme('a'), nvme('b'), part('sas', 'storage', { interface: 'SAS', form_factor: '3.5' })];
  const ids = ['board','ram','ram','a','b','sas'];
  const service = new QuantityLimitsService({ find: async () => items, query: async () => [{ slots: 4, drives: 13 }] });
  await service.validate(ids, items);
  assert.equal((await service.limits(ids, ['a'])).a, 2);
  const { findings } = await compatibilityFixture(items).check(ids);
  assert.equal(findings.length, 3);
  assert.equal(findings.find(f => f.rule === 'memory').count, 2);
  const group = findings.find(f => f.rule === 'storage-pcie-a');
  assert.equal(group.count, 2);
  assert.deepEqual(group.rules, ['storage-pcie-a', 'storage-pcie-b']);
  assert.ok(findings.some(f => f.count === 1 && f.message.includes('SAS')));

  const pcie = part('pcie', 'motherboard', { m_2_slots: 1, sata_ports: 2, m_2_interface: 'PCIe 4.0' });
  const sata = part('sata', 'storage', { interface: 'SATA', form_factor: 'M.2' });
  const check = await compatibilityFixture([pcie, sata]).check(['pcie', 'sata', 'sata']);
  assert.ok(check.findings.some(f => f.rule === 'storage-m2'));
  assert.ok(check.findings.some(f => f.rule === 'storage-interface-sata' && f.count === 2));
  assert.deepEqual(check.driveLimits.sata, { connector: 'M.2', max: 1 });
});

test('drive counters use the connector of the model while selection uses the combined port count', async () => {
  const part = (id, slug, specs) => ({
    id, model: id, categoryEntity: { slug },
    specificationEntries: Object.entries(specs).map(([key, value]) => ({ key, valueJson: JSON.stringify(value) })),
  });
  const board = part('board', 'motherboard', { m_2_slots: 1, sata_ports: 4, m_2_interface: 'PCIe 4.0' });
  const ssd = part('ssd', 'storage', { form_factor: 'M.2', interface: 'PCIe 4.0' });
  const hdd = part('hdd', 'storage', { form_factor: '3.5', interface: 'SATA' });
  const disk = part('disk', 'storage', { form_factor: '2.5', interface: 'SATA' });
  const items = [board, ssd, hdd, disk];
  const service = compatibilityFixture(items);
  const selection = ['board', ...Array(5).fill('ssd')];
  const limits = new QuantityLimitsService({ find: async () => items });
  assert.equal((await limits.limits(selection, [])).ssd, 5);
  const overflow = await service.check(selection);
  assert.deepEqual(overflow.driveLimits.ssd, { connector: 'M.2', max: 1 });
  assert.ok(overflow.findings.some(f => f.rule === 'storage-m2'));
  const mixed = await service.check(['board', 'ssd', 'hdd', 'hdd', 'disk']);
  assert.equal(mixed.driveLimits.ssd.max, 1);
  assert.deepEqual(mixed.driveLimits.disk, { connector: 'SATA', max: 2 });
  assert.equal(mixed.driveLimits.hdd.max, 3);
  assert.deepEqual((await service.check(['ssd'])).driveLimits, {});
});

function authFixture() {
  const users = [];
  const repo = {
    findOne: async ({ where }) => users.find((user) =>
      Object.entries(where).every(([key, value]) => user[key] === value)) ?? null,
    create: (data) => ({ id: `user-${users.length + 1}`, ...data }),
    save: async (user) => { users.push(user); return user; },
    createQueryBuilder: () => {
      const query = { addSelect: () => query, where: (_sql, args) => {
        query.args = args;
        return query;
      }, getOne: async () => users.find((user) => Object.entries(query.args)
        .every(([key, value]) => user[key === 'userId' ? 'id' : key] === value)) ?? null };
      return query;
    },
  };
  const jwt = { signAsync: async (payload) => `signed:${payload.sub}:${payload.role}` };
  return { service: new AuthService(repo, jwt, { publish: () => undefined }), users };
}

test('registration normalizes email, hashes password and issues USER token', async () => {
  const { service, users } = authFixture();
  const result = await service.register({ email: '  Test@Example.COM ', password: 'secret-pass' });
  assert.equal(users[0].email, 'test@example.com');
  assert.equal(users[0].role, 'USER');
  assert.notEqual(users[0].passwordHash, 'secret-pass');
  assert.equal(await bcrypt.compare('secret-pass', users[0].passwordHash), true);
  assert.equal(result.accessToken, 'signed:user-1:USER');
  assert.equal('passwordHash' in result.user, false);
});

test('registration rejects a repeated email regardless of letter case', async () => {
  const { service } = authFixture();
  await service.register({ email: 'test@example.com', password: 'secret-pass' });
  await assert.rejects(service.register({ email: 'TEST@EXAMPLE.COM', password: 'another-pass' }),
    { name: 'ConflictException' });
});

test('login accepts the correct password and rejects an incorrect one', async () => {
  const { service } = authFixture();
  await service.register({ email: 'test@example.com', password: 'secret-pass' });
  const result = await service.login({ email: ' TEST@EXAMPLE.COM ', password: 'secret-pass' });
  assert.equal(result.accessToken, 'signed:user-1:USER');
  await assert.rejects(service.login({ email: 'test@example.com', password: 'wrong-pass' }),
    { name: 'UnauthorizedException' });
});

test('CSV import matches part numbers and preserves shop prices and source prices', async () => {
  const updates = [];
  const importer = new CatalogDataImportService(
    { find: async () => [{ id: 'cpu', manufacturerPartNumber: 'AB-123', manufacturer: 'Example' }] },
    { replaceSource: async (...args) => updates.push(args) },
  );
  const result = await importer.importFile({
    originalname: 'prices.csv',
    buffer: Buffer.from([
      'MPN;Бренд;Цена;Магазин;Ссылка',
      'ab123;example;1 250,75;Shop;https://example.test/1',
      'AB-123;;999,99;;',
      'AB-123;Other;125;;',
      '---;;10;;',
    ].join('\n')),
  }, 'Supplier');
  assert.deepEqual(result, { source: 'Supplier', updated: 2, unmatched: 1, invalid: 1 });
  assert.deepEqual(updates, [
    ['cpu', 'Supplier', [{ shop: 'Shop', price: 1250.75, url: 'https://example.test/1' }]],
    ['cpu', 'Supplier', [{ shop: 'Supplier', price: 999.99, url: null }]],
  ]);
});

function configurationFixture() {
  const available = [
    { id: 'cpu-1', categoryEntity: { slug: 'cpu' }, price: 120, offers: [{ price: 95 }], specificationEntries: [{ key: 'wattage', valueJson: '65' }] },
    { id: 'ram-1', categoryEntity: { slug: 'ram' }, price: 40, offers: [], specificationEntries: [{ key: 'wattage', valueJson: '5' }] },
  ];
  const rows = [];
  const itemRows = [];
  const hydrate = (row) => row && Object.assign(row, { items: itemRows.filter((item) => item.configurationId === row.id)
    .map((item) => ({ ...item, component: available.find((component) => component.id === item.componentId) })) });
  const configurations = {
    create: (data) => ({ id: `build-${rows.length + 1}`, ...data }),
    save: async (row) => {
      if (!rows.includes(row)) rows.push(row);
      return row;
    },
    find: async ({ where }) => rows.filter((row) => !where || row.ownerId === where.ownerId).map(hydrate),
    findOne: async ({ where }) => hydrate(rows.find((row) => row.id === where.id && row.ownerId === where.ownerId)) ?? null,
    findOneOrFail: async ({ where }) => hydrate(rows.find((row) => row.id === where.id)),
    remove: async (row) => { rows.splice(rows.findIndex((entry) => entry.id === row.id), 1);
      for (let index = itemRows.length - 1; index >= 0; index--) if (itemRows[index].configurationId === row.id) itemRows.splice(index, 1); },
  };
  const items = {
    create: (data) => data,
    save: async (values) => { itemRows.push(...values); return values; },
    delete: async ({ configurationId }) => { for (let index = itemRows.length - 1; index >= 0; index--) if (itemRows[index].configurationId === configurationId) itemRows.splice(index, 1); },
  };
  const components = { find: async ({ where }) => available.filter((item) => where.id.value.includes(item.id)) };
  const admin = new AdminService({ find: async () => [] }, configurations);
  return { admin, service: new ConfigurationsService(configurations, items, components, { publish: () => undefined }, new CompatibilityService(components), { validate: async () => {} }), rows, itemRows };
}

test('saving a build preserves repeated components and calculates totals', async () => {
  const { service, rows, itemRows } = configurationFixture();
  const result = await service.create('owner-1', {
    name: '  Рабочая сборка  ', componentIds: ['cpu-1', 'ram-1', 'ram-1'],
  });
  assert.equal(rows[0].name, 'Рабочая сборка');
  assert.deepEqual(itemRows.map(({ componentId, position, quantity }) => ({ componentId, position, quantity })), [
    { componentId: 'cpu-1', position: 0, quantity: 1 },
    { componentId: 'ram-1', position: 1, quantity: 2 },
  ]);
  assert.equal(result.totalPrice, 200);
  assert.equal(result.totalPowerW, 75);
});

test('saving a build rejects a component missing from the catalog', async () => {
  const { service, rows } = configurationFixture();
  await assert.rejects(service.create('owner-1', {
    name: 'Ошибка', componentIds: ['cpu-1', 'missing'],
  }), { name: 'BadRequestException' });
  assert.equal(rows.length, 0);
});

test('failed update leaves the original name and quantities intact', async () => {
  const { service } = configurationFixture();
  const saved = await service.create('owner-1', { name: 'Моя', componentIds: ['ram-1', 'ram-1'] });
  await assert.rejects(service.update('owner-1', saved.id, {
    name: 'Новая', componentIds: ['missing'],
  }), { name: 'BadRequestException' });
  assert.deepEqual(await service.findMine('owner-1'), [saved]);
});

test('owner and administrator see the same totals and component order after an update', async () => {
  const { service, admin } = configurationFixture();
  const saved = await service.create('owner-1', { name: 'Моя', componentIds: ['cpu-1'] });
  const updated = await service.update('owner-1', saved.id, {
    name: 'Новая', componentIds: ['ram-1', 'cpu-1', 'ram-1'],
  });
  const [listed] = await admin.configurationsList();
  assert.equal(listed.componentCount, 3);
  assert.deepEqual(listed.components.map(item => item.id), ['ram-1', 'ram-1', 'cpu-1']);
  assert.deepEqual(listed.components, updated.components);
  assert.equal(listed.totalPrice, updated.totalPrice);
  assert.equal(listed.totalPowerW, updated.totalPowerW);
});

test('another user cannot update or delete a saved build', async () => {
  const { service, rows } = configurationFixture();
  const saved = await service.create('owner-1', { name: 'Моя', componentIds: ['cpu-1'] });
  assert.deepEqual(await service.findMine('owner-2'), []);
  await assert.rejects(service.update('owner-2', saved.id, {
    name: 'Чужая', componentIds: ['ram-1'],
  }), { name: 'NotFoundException' });
  await assert.rejects(service.remove('owner-2', saved.id), { name: 'NotFoundException' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Моя');
});

test('owner can update and delete a saved build', async () => {
  const { service, rows } = configurationFixture();
  const saved = await service.create('owner-1', { name: 'Старая', componentIds: ['cpu-1'] });
  const updated = await service.update('owner-1', saved.id, {
    name: 'Новая', componentIds: ['ram-1'],
  });
  assert.equal(updated.name, 'Новая');
  assert.equal(updated.totalPrice, 40);
  await service.remove('owner-1', saved.id);
  assert.equal(rows.length, 0);
});

function compatibilityFixture(items) {
  return new CompatibilityService({ find: async ({ where }) =>
    items.filter((item) => where.id.value.includes(item.id)) }, { excess: async () => undefined });
}

const cpu = { id: 'cpu', categoryEntity: { slug: 'cpu' }, specificationEntries: [{ key: 'socket', valueJson: '"AM5"' }] };
const board = { id: 'board', categoryEntity: { slug: 'motherboard' }, specificationEntries: [{ key: 'socket', valueJson: '"AM5"' }] };

test('matching CPU and motherboard sockets are compatible', async () => {
  const result = await compatibilityFixture([cpu, board]).check(['cpu', 'board']);
  assert.equal(result.status, 'compatible');
  assert.equal(result.findings.some((finding) => finding.level === 'error'), false);
});

test('different CPU and motherboard sockets produce an explained conflict', async () => {
  const result = await compatibilityFixture([cpu, { ...board,
    specificationEntries: [{ key: 'socket', valueJson: '"LGA1700"' }],
  }]).check(['cpu', 'board']);
  assert.equal(result.status, 'incompatible');
  assert.ok(result.findings.some((finding) => finding.rule === 'cpu-motherboard' &&
    finding.message.includes('AM5') && finding.message.includes('LGA1700')));
});

test('manual edits and imports reject missing required fields before writing a component', async () => {
  const { ComponentSpecificationsService } = require('../dist/components/component-specifications.service');
  const { CategoryRequirement } = require('../dist/components/entities/category-requirement.entity');
  const manager = {
    getRepository: () => ({
      findOne: async () => ({ id: 'cpu', categoryId: 'processors', model: 'Test' }),
      save: async () => assert.fail('invalid component was saved'),
    }),
    findBy: async entity => entity === CategoryRequirement ? fieldsForCategory('cpu') : [],
  };
  const service = new ComponentSpecificationsService({ manager: { transaction: fn => fn(manager) } });
  for (const mode of ['manual', 'import']) {
    await assert.rejects(service.saveComponent({ id: 'cpu' }, () => ({ tdp: 65 }), 'test', mode),
      { name: 'BadRequestException', message: /Сокет/ });
  }
});

test('missing catalog component is reported as incompatible', async () => {
  const result = await compatibilityFixture([cpu]).check(['cpu', 'missing']);
  assert.equal(result.status, 'incompatible');
  assert.ok(result.findings.some((finding) => finding.rule === 'catalog'));
});

test('PCIe, GPU power connectors and PSU form factor produce explained conflicts', async () => {
  const item = (id, slug, specifications) => ({
    id,
    categoryEntity: { slug },
    specificationEntries: Object.entries(specifications).map(([key, value]) => ({ key, valueJson: JSON.stringify(value) })),
  });
  const result = await compatibilityFixture([
    item('gpu', 'gpu', { interface: 'PCI Express x16 4.0', power_connectors: '2x8 pin', tdp: 200 }),
    item('board', 'motherboard', { pcie_slots: '1xPCIe x1 3.0', pcie_version: '3.0' }),
    item('psu', 'psu', { wattage: 700, form_factor: 'ATX', 'PCIe 6+2 pin': 1 }),
    item('case', 'case', { supported_power_supply_form_factors: 'SFX' }),
  ]).check(['gpu', 'board', 'psu', 'case']);
  assert.equal(result.status, 'incompatible');
  assert.ok(result.findings.some((finding) => finding.rule === 'gpu-pcie' && finding.level === 'error'));
  assert.ok(result.findings.some((finding) => finding.rule === 'gpu-power-connectors' && finding.level === 'error'));
  assert.ok(result.findings.some((finding) => finding.rule === 'psu-case' && finding.level === 'error'));
});

test('a newer PCIe storage is reported as operating at the board generation', async () => {
  const item = (id, slug, specifications) => ({
    id,
    categoryEntity: { slug },
    specificationEntries: Object.entries(specifications).map(([key, value]) => ({ key, valueJson: JSON.stringify(value) })),
  });
  const result = await compatibilityFixture([
    item('board', 'motherboard', { m_2_slots: 1, pcie_version: '3.0' }),
    item('storage', 'storage', { interface: 'PCI Express 4.0 x4' }),
  ]).check(['board', 'storage']);
  assert.equal(result.status, 'compatible');
  assert.ok(result.findings.some((finding) => finding.rule === 'storage-pcie-storage' && finding.message.includes('PCIe 3.0')));
});

test('memory kits and selected quantities consume the corresponding number of RAM slots', async () => {
  const item = (id, slug, specifications) => ({ id, categoryEntity: { slug }, specificationEntries: Object.entries(specifications).map(([key, value]) => ({ key, valueJson: JSON.stringify(value) })) });
  const result = await compatibilityFixture([
    item('board', 'motherboard', { memory_slots: 3, memory_type: 'DDR5' }),
    item('ram', 'ram', { memory_type: 'DDR5', module_count: '2 модуля', capacity: 32, type: 'DDR5 DIMM' }),
  ]).check(['board', 'ram', 'ram']);
  assert.ok(result.findings.some((finding) => finding.rule === 'memory-slots' && finding.message.includes('4')));
});

test('RAM form, cooling, AIO, drive bays, PSU length and GPU recommendation are checked', async () => {
  const item = (id, slug, specifications) => ({ id, categoryEntity: { slug }, specificationEntries: Object.entries(specifications).map(([key, value]) => ({ key, valueJson: JSON.stringify(value) })) });
  const result = await compatibilityFixture([
    item('cpu', 'cpu', { socket: 'AM5', tdp: 250 }),
    item('board', 'motherboard', { socket: 'AM5', memory_slots: 4, memory_type: 'DDR5' }),
    item('ram', 'ram', { memory_type: 'DDR5', type: 'DDR5 SO-DIMM', module_count: 1, capacity: 16 }),
    item('cooler', 'cooling', { socket: 'AM5', cooling_capacity: 200, aio_radiator_size: 360, cooling_method: 'жидкостное' }),
    item('gpu', 'gpu', { recommended_psu_wattage: 750, power_connectors: 'нет', tdp: 120 }),
    item('psu', 'psu', { wattage: 650, form_factor: 'ATX', length: 180 }),
    item('case', 'case', { supported_power_supply_form_factors: 'ATX', max_psu_length: 160, supported_aio_radiator_sizes: '240', internal_2_5_bays: 1 }),
    item('drive', 'storage', { form_factor: '2.5"', interface: 'SATA 3.0' }),
  ]).check(['cpu', 'board', 'ram', 'cooler', 'gpu', 'psu', 'case', 'drive', 'drive']);
  for (const rule of ['ram-form-factor-ram', 'cpu-cooler-tdp', 'aio-case', 'storage-case-bays', 'psu-case-length', 'gpu-recommended-power']) {
    assert.ok(result.findings.some((finding) => finding.rule === rule && finding.level === 'error'), `Expected ${rule}`);
  }
});

function context(request) {
  return { switchToHttp: () => ({ getRequest: () => request }) };
}

test('JWT guard rejects a request without a bearer token', async () => {
  const guard = new JwtAuthGuard({ verifyAsync: async () => ({ sub: 'owner-1' }) });
  await assert.rejects(guard.canActivate(context({ headers: {} })),
    { name: 'UnauthorizedException' });
});

test('admin guard rejects USER and accepts ADMIN', () => {
  const guard = new AdminGuard();
  assert.throws(() => guard.canActivate(context({ user: { role: 'USER' } })),
    { name: 'ForbiddenException' });
  assert.equal(guard.canActivate(context({ user: { role: 'ADMIN' } })), true);
});

const { fieldsForCategory, prepareSpecifications } = require('../dist/components/required-specifications');
const fullSpecifications = {
  cpu: { socket: 'AM5', tdp: 65 },
  motherboard: { socket: 'AM5', memory_type: 'DDR5', form_factor: 'ATX', memory_slots: 2,
    max_memory: 64, m_2_slots: 1, sata_ports: 0, pcie_x16_slots: 1, pcie_version: '4.0', m_2_interface: 'PCIe 4.0' },
  ram: { memory_type: 'DDR5', form_factor: 'DIMM', capacity: 16, module_count: 2 },
  gpu: { interface: 'PCIe 4.0', length: 200, tdp: 150, power_connectors: '16 pin (12V-2x6)' },
  cooling: { cooling_method: 'жидкостное', supported_sockets: 'AM5', cooling_capacity: 100, aio_radiator_size: 240 },
  psu: { wattage: 600, form_factor: 'ATX', length: 120, pcie_6_pin: 0, pcie_8_pin: 0, 'pcie_6+2_pin': 0, pcie_gen5: 1 },
  storage: { form_factor: 'M.2', interface: 'PCIe 4.0' },
  case: { supported_motherboard_form_factors: 'ATX', supported_power_supply_form_factors: 'ATX', max_video_card_length: 250,
    max_cpu_cooler_height: 150, max_psu_length: 150, internal_2_5_bays: 0, internal_3_5_bays: 0,
    combined_2_5_3_5_bays: 0, supported_aio_radiator_sizes: '120, 240' },
};

test('each active required field is enforced in every built-in category', () => {
  for (const [slug, specs] of Object.entries(fullSpecifications)) {
    const fields = fieldsForCategory(slug);
    assert.deepEqual(prepareSpecifications(fields, specs).missing, [], slug);
    for (const key of Object.keys(specs)) {
      const incomplete = { ...specs };
      delete incomplete[key];
      assert.ok(prepareSpecifications(fields, incomplete).missing.length, slug + '/' + key);
    }
  }
  const fields = fieldsForCategory('cpu');
  assert.deepEqual(prepareSpecifications(fields, { 'Сокет': 'AM5', tdp: '65 Вт' }).required, fullSpecifications.cpu);
  for (const socket of [' ', 'нет данных', [], {}]) {
    assert.ok(prepareSpecifications(fields, { socket, tdp: 65 }).missing.includes('Сокет'));
  }
  assert.ok(prepareSpecifications(fields, { socket: '', 'Сокет': 'AM5', tdp: 65 }, true).missing.includes('Сокет'));
  assert.ok(prepareSpecifications(fields, { socket: 'AM5', tdp: -1 }).missing.length);
  const air = { ...fullSpecifications.cooling, cooling_method: 'воздушное', height: 120 };
  delete air.aio_radiator_size;
  assert.deepEqual(prepareSpecifications(fieldsForCategory('cooling'), air).missing, []);
});

test('a full build with liquid cooling, zero drive bays and M.2 storage passes every rule', () => {
  const selected = Object.entries(fullSpecifications).map(([slug, specs]) => ({
    id: slug, categoryEntity: { slug },
    specificationEntries: Object.entries(specs).map(([key, value]) => ({ key, valueJson: JSON.stringify(value) })),
  }));
  const check = () => new CompatibilityService({}).checkLoaded(selected.map(item => item.id), selected);
  assert.equal(check().status, 'compatible');
  assert.ok(check().findings.every(finding => finding.level === 'info'));
  selected.find(item => item.id === 'psu').specificationEntries.find(entry => entry.key === 'pcie_gen5').valueJson = '0';
  assert.ok(check().findings.some(finding => finding.rule === 'gpu-power-connectors' && finding.level === 'error'));
});

const { plainToInstance } = require('class-transformer');
const { QueryComponentsDto } = require('../dist/components/dto/query-components.dto');
const { CreateComponentDto } = require('../dist/components/dto/create-component.dto');
const { UpdateComponentDto } = require('../dist/components/dto/update-component.dto');
const { CreateCategoryDto } = require('../dist/admin/admin.dto');
const { RegisterDto, UpdateProfileDto } = require('../dist/auth/dto');
const { ComponentsService } = require('../dist/components/components.service');

test('catalog price filters and manual prices accept cents without implicit number coercion', async () => {
  for (const [Dto, key] of [[QueryComponentsDto, 'minPrice'], [QueryComponentsDto, 'maxPrice'], [UpdateComponentDto, 'price']]) {
    for (const value of ['abc', '1e3', '-5', '20.005', '1,2.3', '10000000000', '0x10', ' ', '', true, ['2'], 1e-7]) {
      const errors = await validate(plainToInstance(Dto, { [key]: value }));
      assert(errors.some(e => e.property === key), key + ': ' + JSON.stringify(value));
    }
    for (const value of [0, '0', '12,30', '12.30', 9999999999.99]) {
      const dto = plainToInstance(Dto, { [key]: value });
      assert.deepEqual(await validate(dto), []);
      assert.equal(dto[key], Number(String(value).replace(',', '.')));
    }
  }
  assert.deepEqual(await validate(plainToInstance(UpdateComponentDto, { price: null })), []);
  await assert.rejects(new ComponentsService().findAll({ minPrice: 3, maxPrice: 2 }), /Минимальная цена/);
});

test('pagination must be integral and false stays false', async () => {
  for (const page of ['0', '3.2', '1e2', 'abc', '']) {
    assert((await validate(plainToInstance(QueryComponentsDto, { page }))).length);
  }
  const dto = plainToInstance(QueryComponentsDto, { page: '2', pageSize: '24', includeSpecifications: 'false' });
  assert.deepEqual(await validate(dto), []);
  assert.equal(dto.includeSpecifications, false);
  assert.equal(dto.page, 2);
});

test('blank names, invalid category codes and whitespace-only new passwords are rejected', async () => {
  for (const [Dto, data, key] of [
    [CreateComponentDto, { manufacturer: '   ' }, 'manufacturer'],
    [UpdateComponentDto, { model: ' ' }, 'model'],
    [UpdateComponentDto, { model: null }, 'model'],
    [CreateConfigurationDto, { name: ' ' }, 'name'],
    [CreateCategoryDto, { slug: '-код' }, 'slug'],
    [CreateCategoryDto, { name: ' A ' }, 'name'],
    [RegisterDto, { password: '        ' }, 'password'],
    [UpdateProfileDto, { displayName: '  ' }, 'displayName'],
    [UpdateProfileDto, { newPassword: '        ' }, 'newPassword'],
  ]) {
    assert((await validate(plainToInstance(Dto, data))).some(error => error.property === key), key);
  }
});

test('image input validates every URL and rejects extra images before saving', async () => {
  const valid = 'https://example.test/x.jpg';
  for (const imageUrls of ['broken', JSON.stringify([valid, 'ftp://invalid']), JSON.stringify(Array(13).fill(valid))]) {
    assert((await validate(plainToInstance(UpdateComponentDto, { imageUrls }))).length);
  }
  assert.deepEqual(await validate(plainToInstance(UpdateComponentDto, { imageUrl: valid, imageUrls: JSON.stringify([valid]) })), []);
});

test('invalid file prices never overwrite an existing price or apply part of a file', async () => {
  const importer = new CatalogDataImportService({ find: async () => assert.fail('must validate before import') });
  for (const price of ['-100', '12oops3', '1.999', '1e3']) {
    await assert.rejects(importer.importFile({
      originalname: 'prices.csv', buffer: Buffer.from('MPN;price\nCPU;120\nRAM;' + price),
    }), /Строка 3/);
  }
});
