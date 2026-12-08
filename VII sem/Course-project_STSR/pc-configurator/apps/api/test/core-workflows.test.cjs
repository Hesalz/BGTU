const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { AuthService } = require('../dist/auth/auth.service');
const { ConfigurationsService } = require('../dist/configurations/configurations.service');
const { CompatibilityService } = require('../dist/components/compatibility.service');
const { AdminGuard } = require('../dist/auth/roles.guard');
const { JwtAuthGuard } = require('../dist/auth/auth.guard');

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

function configurationFixture() {
  const available = [
    { id: 'cpu-1', categoryEntity: { slug: 'cpu' }, offers: [{ price: 120 }], specificationEntries: [{ key: 'wattage', valueJson: '65' }] },
    { id: 'ram-1', categoryEntity: { slug: 'ram' }, offers: [{ price: 40 }], specificationEntries: [{ key: 'wattage', valueJson: '5' }] },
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
    find: async ({ where }) => rows.filter((row) => row.ownerId === where.ownerId).map(hydrate),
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
  return { service: new ConfigurationsService(configurations, items, components, { publish: () => undefined }), rows, itemRows };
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
    items.filter((item) => where.id.value.includes(item.id)) });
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

test('missing socket data leads to needs-data rather than compatible', async () => {
  const result = await compatibilityFixture([cpu, { ...board, specificationEntries: [] }])
    .check(['cpu', 'board']);
  assert.equal(result.status, 'needs-data');
  assert.ok(result.findings.some((finding) => finding.rule === 'cpu-motherboard' &&
    finding.level === 'warning'));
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
  assert.equal(result.status, 'needs-data');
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
