const { test } = require('node:test');
const assert = require('node:assert/strict');
const { IcecatImagesService } = require('../dist/components/icecat-images.service');
const { OnlinerImagesService } = require('../dist/components/onliner-images.service');
const { OnlinerDirectImportService } = require('../dist/components/onliner-direct-import.service');
const { OpenDbImportService } = require('../dist/components/opendb/opendb-import.service');
const { mergeImageUrls } = require('../dist/components/component-images');

const photo = (name) => `https://content.onliner.by/catalog/device/${name}.jpg`;
const component = (extra = {}) => ({
  id: 'test', manufacturer: 'Brand', model: 'Model', isArchived: false,
  manufacturerPartNumber: null, specifications: null, priceUrl: null,
  imageUrl: null, imageUrls: null, imagePreviewUrl: null, imagePreviewUrls: null, imageSource: null, images: [],
  ...extra,
});
function service(items) {
  const changes = [];
  const galleries = [];
  const repo = {
    find: async (options) => { assert.deepEqual(options.where, { isArchived: false }); return items.filter((item) => !item.isArchived); },
    update: async (id, fields) => { changes.push({ id, fields }); Object.assign(items.find((item) => item.id === id), fields); },
  };
  const imageService = { replace: async (id, pictures) => { galleries.push({ id, pictures }); } };
  const svc = new IcecatImagesService(repo, { get: () => 'test' }, imageService);
  svc.pause = async () => {};
  return { svc, changes, galleries };
}
function mockXml(t, xml) {
  t.mock.method(globalThis, 'fetch', async () => new Response(xml, { status: 200 }));
}

test('Icecat ignores cards that already have a photo, including an Onliner card without MPN', async () => {
  const item = component({ images: [{ position: 0, url: photo('front'), previewUrl: photo('front') }], priceUrl: 'https://catalog.onliner.by/chassis/brand/model' });
  const { svc, changes } = service([item, component({ id: 'archived', isArchived: true })]);
  const result = await svc.enrichImages();
  assert.equal(result.total, 0);
  assert.equal(result.processed, 0);
  assert.equal(result.updated, 0);
  assert.equal(result.failed, 0);
  assert.equal(changes.length, 0);
});

test('HTTP 200 Icecat XML access denial is visible as a subscription skip', async (t) => {
  mockXml(t, '<ICECAT-interface><Product Code="-1" ErrorMessage="You are not allowed to have Full Icecat access" /></ICECAT-interface>');
  const { svc, changes } = service([component({ manufacturerPartNumber: 'SKU' })]);
  const result = await svc.enrichImages();
  assert.equal(result.accessDenied, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.failed, 0);
  assert.equal(result.processed, 1);
  assert.equal(changes.length, 0);
});

test('HTTP 200 missing Icecat sheet has a distinct reason', async (t) => {
  mockXml(t, '<Product Code="-1" ErrorMessage="The requested XML data-sheet is not present in the Icecat database." />');
  const { svc } = service([component({ manufacturerPartNumber: 'SKU' })]);
  const result = await svc.enrichImages();
  assert.equal(result.notFound, 1);
  assert.equal(result.updated, 0);
});

test('missing MPN stays in active total and has an explicit skip reason', async () => {
  const { svc } = service([component()]);
  const result = await svc.enrichImages();
  assert.equal(result.total, 1);
  assert.equal(result.noPartNumber, 1);
  assert.equal(result.processed, result.updated + result.skipped + result.failed);
});

test('actual Icecat gallery is saved with aligned previews, excludes feature logos', async (t) => {
  mockXml(t, `<Product><ProductGallery>
    <ProductPicture No="2" Pic="https://images.icecat.biz/side.jpg" Pic500x500="https://images.icecat.biz/small-side.jpg" />
    <ProductPicture No="1" IsMain="Y" Pic="https://images.icecat.biz/front.jpg" Pic500x500="https://images.icecat.biz/small-front.jpg" />
    <ProductPicture No="3" Type="FeatureLogo" Pic="https://images.icecat.biz/logo.jpg" />
    </ProductGallery></Product>`);
  const { svc, changes, galleries } = service([component({ manufacturerPartNumber: 'SKU' })]);
  const result = await svc.enrichImages();
  assert.equal(result.updatedIcecat, 1);
  assert.equal(result.addedImages, 2);
  assert.equal(changes[0].fields.imageSource, 'Open Icecat');
  assert.deepEqual(galleries[0].pictures, [
    { url: 'https://images.icecat.biz/front.jpg', previewUrl: 'https://images.icecat.biz/small-front.jpg' },
    { url: 'https://images.icecat.biz/side.jpg', previewUrl: 'https://images.icecat.biz/small-side.jpg' },
  ]);
});

test('malformed response is an error, not a silent empty success', async (t) => {
  mockXml(t, '<html>Service unavailable</html>');
  const { svc } = service([component({ manufacturerPartNumber: 'SKU' })]);
  svc.logger.warn = () => {};
  const result = await svc.enrichImages();
  assert.equal(result.failed, 1);
  assert.equal(result.skipped, 0);
  assert.equal(svc.getProgress().running, false);
});

test('Onliner gallery reads literal product views only, without evaluating scripts', () => {
  const svc = new OnlinerImagesService();
  const html = `<script>window.__NUXT__=(function(){return {gallery:[
    {main:a,retina:"https:\\u002F\\u002Fcontent.onliner.by\\u002Ffront.jpg","sm@x1":"https://content.onliner.by/small.jpg"},
    {main:b,retina:"https://content.onliner.by/side.jpg"}
    ],recommendations:[{retina:"https://content.onliner.by/unrelated.jpg"}]}})();</script>`;
  assert.deepEqual(svc.readPictures(html), [
    { full: 'https://content.onliner.by/front.jpg', preview: 'https://content.onliner.by/small.jpg' },
    { full: 'https://content.onliner.by/side.jpg', preview: 'https://content.onliner.by/side.jpg' },
  ]);
  assert.throws(() => svc.readPictures('<html>captcha</html>'), /галерея/);
  assert.equal(svc.productUrl('https://catalog.onliner.by/chassis/brand/model#prices'), 'https://catalog.onliner.by/chassis/brand/model');
  assert.equal(svc.productUrl('https://example.com/chassis/brand/model'), null);
});

test('header and full-size variants of one Onliner photo count as one view', () => {
  const source = photo('front');
  const encoded = Buffer.from(source).toString('base64url');
  const preview = `https://imgproxy.onliner.by/signature/w:170/h:250/f:jpg/${encoded}`;
  const full = `https://imgproxy.onliner.by/signature/w:700/h:550/f:jpg/${encoded}`;
  assert.deepEqual(mergeImageUrls([full, preview, source]), [full]);
});

test('Onliner catalogue import stores its complete gallery instead of one header preview', async () => {
  const existing = component({
    imageUrl: photo('front'), imageUrls: JSON.stringify([photo('front'), photo('side')]),
    imagePreviewUrl: photo('small-front'), imagePreviewUrls: JSON.stringify([photo('small-front'), photo('small-side')]),
    imageSource: 'Open Icecat', images: [
      { position: 0, url: photo('front'), previewUrl: photo('small-front') },
      { position: 1, url: photo('side'), previewUrl: photo('small-side') },
    ],
  });
  let saved;
  const repo = { findOne: async () => existing, create: (data) => data, save: async (data) => { saved = data; return data; } };
  const images = { details: async () => ({ pictures: [{ full: photo('front'), preview: photo('small-front') }, { full: photo('side'), preview: photo('small-side') }], manufacturerPartNumber: 'MODEL-MPN-001', properties: {} }) };
  const specifications = { object: async () => ({}), replace: async () => {} };
  const offers = { replace: async () => {} };
  let gallery;
  const imageStore = { replace: async (_id, pictures) => { gallery = pictures; } };
  const svc = new OnlinerDirectImportService(repo, {}, images, specifications, offers, imageStore);
  await svc.upsert({ key: 'model', name: 'Model', html_url: 'https://catalog.onliner.by/gpu/brand/model', manufacturer: { name: 'Brand' }, status: 'active', prices: { price_min: { amount: '100' } }, images: { header: photo('header') } }, 'gpu', { id: 'category' });
  assert.equal(saved.imageSource, 'Каталог Onliner');
  assert.deepEqual(gallery.map((picture) => picture.url), [photo('front'), photo('side'), photo('header')]);
});

test('OpenDB matches a differently formatted Onliner model by its manufacturer and SKU', () => {
  const onliner = component({
    manufacturer: 'ASUS', model: 'TUF GAMING GeForce RTX 4070 Ti SUPER 16GB (черный)',
    externalId: 'tufrtx4070tis16g', category: 'gpu', sourceName: 'Каталог Onliner',
  });
  const svc = new OpenDbImportService({}, {});
  const candidates = [{ component: onliner, brand: svc.normalized(onliner.manufacturer), model: svc.normalized(onliner.model), tokens: svc.tokens(onliner.model) }];
  assert.equal(svc.findCandidate(candidates, 'ASUS TUF Gaming GeForce RTX 4070 Ti SUPER 16GB', 'Asus', ['TUF-RTX4070TIS-16G']), onliner);
  assert.equal(svc.findCandidate(candidates, 'ASUS TUF Gaming GeForce RTX 4080 SUPER', 'Asus', []), null);
});

test('OpenDB adds only missing fields and does not replace existing characteristics', () => {
  const svc = new OpenDbImportService({}, {});
  const existing = JSON.stringify({
    socket: 'AM5', power_limit: 125, colors: ['black'], nested: { retained: 'yes', blank: null },
  });
  const merged = svc.mergeSpecifications(existing, {
    socket: 'AM4', cores: { total: 8 }, colors: ['white'],
    nested: { retained: 'no', blank: 'filled', added: true },
  });
  assert.deepEqual(merged, {
    socket: 'AM5', power_limit: 125, colors: ['black'], cores: { total: 8 },
    nested: { retained: 'yes', blank: 'filled', added: true },
  });
});
