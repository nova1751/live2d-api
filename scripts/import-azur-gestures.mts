// Writes the game's touch and drag rules (ship_l2d) for every Azur Lane outfit in the catalog to
// catalog/games/azur-lane-l2d/<skin id>.json, and points the catalog entries at them.
// The rules keep the game's field names; src/modern/gestures.ts reads them like CN/view/ship/live2ddrag.lua.
// The tables come from the same game scripts snapshot as the catalog (scripts/extend-azur-catalog.mts).
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ModelCatalog } from '../src/library/catalog.ts';
import { attachAzurGestures, gestureDirectory } from './azur-gestures.mts';
import { azurGameRevision } from './extend-azur-catalog.mts';
import { raw } from './game-sources.mts';
import { parseLuaRecords } from './lua-table.mts';

const games = 'catalog/games';
const catalogPath = join(games, 'azur-lane.json');

async function lua(revision: string, path: string) {
  const response = await fetch(raw + 'AzurLaneTools/AzurLaneLuaScripts/' + revision + '/CN/' + path, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw Error(response.status + ' ' + response.url);
  return response.text();
}
type Row = Record<string, unknown> & { id: number };
async function readTables(revision: string) {
  const [skins, rules] = await Promise.all([
    lua(revision, 'sharecfgdata/ship_skin_template.lua').then(text => parseLuaRecords(text, 'ship_skin_template') as Map<number, { ship_l2d_id?: unknown }>),
    lua(revision, 'sharecfg/ship_l2d.lua').then(text => parseLuaRecords(text, 'ship_l2d') as Map<number, Row>),
  ]);
  if (!skins.size || !rules.size) throw Error('No Azur Lane skins or touch rules at ' + revision);
  return { skins, rules };
}
const catalog: ModelCatalog = JSON.parse(await readFile(catalogPath, 'utf8'));

// Empty strings and zeros are the game's defaults; the shop flag only matters inside the game's shop.
const dropped = new Set(['ship_skin_id', 'shop_action']);
function compact(row: Row) {
  return Object.fromEntries(Object.entries(row).filter(([key, value]) => !dropped.has(key) && value !== '' && value !== 0));
}

const wanted = new Map<number, string>();
for (const [id, variants] of Object.entries(catalog.models)) {
  const skin = catalog.gallery?.[id]?.date;
  if (skin) wanted.set(skin, azurGameRevision(variants[0].source));
}
const tables = new Map(await Promise.all([...new Set(wanted.values())].map(async rev => [rev, await readTables(rev)] as const)));
const directory = join(games, gestureDirectory);
await mkdir(directory, { recursive: true });
const written = new Set<string>();
let missing = 0;
for (const [skin, revision] of wanted) {
  const { skins, rules } = tables.get(revision)!;
  const ids = skins.get(Number(skin))?.ship_l2d_id;
  if (!Array.isArray(ids) || !ids.length) continue;
  const list = ids.map(id => rules.get(Number(id))).filter((row): row is Row => {
    if (!row) missing++;
    return Boolean(row);
  });
  if (!list.length) continue;
  const name = skin + '.json';
  await writeFile(join(directory, name), JSON.stringify({ schemaVersion: 1, skin, rules: list.map(compact) }) + '\n');
  written.add(name);
}
// Outfits that left the catalog take their rules with them.
for (const name of await readdir(directory)) if (!written.has(name)) await rm(join(directory, name));
const attached = attachAzurGestures(catalog, games);
await writeFile(catalogPath, JSON.stringify(catalog) + '\n');
console.log('skins', written.size, 'catalog entries', attached, 'rules missing from ship_l2d', missing);
