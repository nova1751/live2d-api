import {test} from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {createHash} from 'node:crypto';
import {parseModelCatalog} from '../src/library/catalog.ts';
import {indexCharacters} from '../src/library/navigation.ts';

test('Nine character covers open the first painted pose and each outfit has its own card', () => {
  const file = new URL('../catalog/games/nine.json', import.meta.url);
  const {models, gallery} = JSON.parse(readFileSync(file, 'utf8'));
  const ids = Object.keys(models);
  const cards = new Set<string>();
  const characters = indexCharacters(ids);
  for (const id of ids) {
    const first = characters.outfitsFor(id)[0];
    assert.ok(!first.endsWith('/back'), first);
    const image = new URL(gallery[id].portrait, new URL('../', file));
    assert.equal(image.protocol, 'file:');
    const bytes = readFileSync(image);
    assert.equal(bytes.toString('ascii',8,12), 'WEBP', id);
    const digest = createHash('sha256').update(bytes).digest('hex');
    assert.ok(!cards.has(digest), 'Duplicate card for ' + id);
    cards.add(digest);
    if (first === id) assert.equal(gallery[id].portrait, './games/portraits/nine-' + id.split('/')[1] + '.webp');
  }
  assert.equal(characters.outfitsFor('character/noa/uniform/back')[0], 'character/noa/uniform/side');
  assert.equal(cards.size, 73);
});

test('Nine loads 73 content-addressed indices and only sealed model data on Pages', () => {
  const catalog = new URL('../catalog/games/nine.json', import.meta.url);
  const root = new URL('./nine/', catalog);
  const library = parseModelCatalog(JSON.parse(readFileSync(catalog, 'utf8')), catalog, 'nine');
  assert.equal(indexCharacters(library.ids).count, 12);
  assert.equal(library.ids.length, 73);
  const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  const packs = new Set<string>();
  const salts = new Set<string>();
  const nonces = new Set<string>();
  const expected = new Set(['runtime/adapter.mjs', 'runtime/classic.html', 'runtime/edge.html']);
  for (const id of library.ids) {
    const url = new URL(library.resolve(id).modelUrl);
    const index = readFileSync(url);
    const name = 'm/' + digest(index) + '.edge.json';
    assert.equal(url.href, new URL(name, root).href, id);
    assert.ok(!expected.has(name), id);
    expected.add(name);
    const { version, renderer, parts } = JSON.parse(index.toString('utf8'));
    assert.equal(version, 3);
    assert.equal(renderer, 'nine-edge');
    assert.ok(Array.isArray(parts) && parts.length && parts.length <= 16);
    assert.equal(new Set(parts).size, parts.length, id);
    for (const part of parts) {
      assert.match(part, /^[0-9a-f]{64}$/);
      if (packs.has(part)) continue;
      packs.add(part);
      const file = 'packs/' + part + '.bin';
      const bytes = readFileSync(new URL(file, root));
      assert.equal(digest(bytes), part);
      assert.ok(bytes.length >= 57 && bytes.length <= 25 * 1024 * 1024);
      assert.equal(bytes.subarray(0, 4).toString(), 'N9E1');
      salts.add(bytes.subarray(4, 20).toString('hex'));
      nonces.add(bytes.subarray(20, 32).toString('hex'));
      expected.add(file);
    }
  }
  assert.equal(packs.size, 110);
  assert.equal(salts.size, packs.size);
  assert.equal(nonces.size, packs.size);
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => relative(fileURLToPath(root), join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
  assert.deepEqual(new Set(files), expected);
  for (const name of expected) {
    if (name.startsWith('runtime/')) {
      assert.doesNotMatch(readFileSync(new URL(name, root), 'utf8'), /sourceMappingURL|savePortable|\.xp3|\.psd|file:\/\//i);
    }
  }
});
