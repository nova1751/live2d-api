import { posix } from 'node:path';
import type { ModelCatalog, GameCue } from '../src/library/catalog.ts';
import { json, pool, raw, readPinnedFile, tree } from './game-sources.mts';

const voiceRepo = 'Fernando2603/AzurLane';
const archives = {
  eikanya: {
    repository: 'Eikanya/Live2d-model', revision: '7e446cbd95ec352cdb0f73c079e4d075d7d528ac',
    directory: '碧蓝航线 Azue Lane/', tree: '8633c05afec0e127730344863182ac814520637f',
    voiceRevision: 'b2bad4ad4e1ff9e7bafa227812d0cfba3c2ef18c', audioTree: '10d656d9a093bd2e427e71a985b72367e2620b92',
    iconTree: 'e7445ec62921b1b5df4493188c62d369a18e641c', gameRevision: '0d35256720813b8dec897935cb667130e4dd8adc',
  },
  'ww-rm': {
    repository: 'ww-rm/azurlane_live2d', revision: '47ed9e2aed0fcf3fbdcd66c8b5a75c5467e00e61',
    directory: 'docs/', tree: '21ccf324164b490edb025a03e4596dc4e76e3b35',
    voiceRevision: 'ba85e32a34c4f90d977c3443eb0d4018b3662b0a', audioTree: 'f55895ce556c0312df62d973cd972b149495916a',
    iconTree: 'cdfa7bbb553502aa5fdaf8f65e479c0d05239192', gameRevision: '0bfaedf72a6ac8e4eea0d85aff6f43130e9d5da0',
  },
} as const;

export function azurGameRevision(source: string) {
  return (source === 'ww-rm' ? archives['ww-rm'] : archives.eikanya).gameRevision;
}

type Fields = Record<string, string>;
type Localize = (text: string) => string;
type Line = { link?: string; line?: string };

async function readData(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(45000) });
  if (!response.ok) throw Error(response.status + ' ' + response.url);
  return response.text();
}

async function luaRows(base: string, file: string) {
  const source = await readData(base + 'sharecfgdata/' + file);
  const rows = new Map<number, Fields>();
  // Read only the top-level scalar fields used by the catalog. Lua code is never evaluated.
  for (const [, id, block] of source.matchAll(/^_G\.pg\.base\.\w+\[(\d+)\] = \{\n([\s\S]*?)^\}/gm)) {
    const row: Fields = {};
    for (const [, key, string, number, multiline] of block.matchAll(/^\t(\w+) = (?:"((?:[^"\\]|\\.)*)"|(-?\d+)|\[\[([\s\S]*?)\]\]),?$/gm)) {
      row[key] = number ?? multiline ?? string.replace(/\\(["\\nrt])/g, (_, escape) =>
        ({ n: '\n', r: '\r', t: '\t' })[escape] ?? escape);
    }
    rows.set(Number(id), row);
  }
  if (!rows.size) throw Error('No Azur Lane rows in ' + file);
  return rows;
}

const line = (s?: string) => {
  const text = s?.trim();
  return text && text !== 'nil' ? text : undefined;
};

export async function extendAzurCatalog(catalog: ModelCatalog, keys: Record<string, string>, localize: Localize, english: Localize, source: keyof typeof archives) {
  const archive = archives[source];
  const dataBase = raw + 'AzurLaneTools/AzurLaneLuaScripts/' + archive.gameRevision + '/CN/';
  const modelBase = raw + archive.repository + '/' + archive.revision + '/' + archive.directory;
  const voiceBase = raw + voiceRepo + '/' + archive.voiceRevision + '/';
  const [files, audio, icons, skins, words, jpWords, enGameWords, names, enSkins, enWords] = await Promise.all([
    tree(archive.repository, archive.tree),
    tree(voiceRepo, archive.audioTree),
    tree(voiceRepo, archive.iconTree),
    luaRows(dataBase, 'ship_skin_template.lua'),
    luaRows(dataBase, 'ship_skin_words.lua'),
    luaRows(dataBase.replace('/CN/', '/JP/'), 'ship_skin_words.lua'),
    luaRows(dataBase.replace('/CN/', '/EN/'), 'ship_skin_words.lua'),
    readData(dataBase + 'sharecfg/name_code.lua'),
    json(voiceBase + 'skin.json') as Promise<Record<number, { name?: string }>>,
    json(voiceBase + 'voiceline.json') as Promise<Record<number, Record<string, Line>>>,
  ]);
  const nameCodes = new Map([...names.matchAll(/pg\.base\.name_code\[(\d+)\] = \{\n\s+name = "([^"]*)"/g)]
    .map(([, id, name]) => [id, name]));
  const chinese = (text: string) => localize(text.replace(/\{namecode:(\d+)\}/g, (token, id) => nameCodes.get(id) ?? token));
  const byPainting = new Map<string, number>();
  for (const [id, skin] of skins) {
    const painting = skin.painting?.toLowerCase();
    if (!painting || /^900\d{3}$/.test(skin.ship_group)) continue;
    if (byPainting.has(painting)) continue;
    byPainting.set(painting, id);
  }

  const existing = new Set(Object.keys(catalog.models).map(id => id.split('/').at(-1)?.toLowerCase()));
  const paths = [...files.keys()].filter(path => {
    const code = posix.basename(posix.dirname(path));
    return posix.basename(path) === code + '.model3.json' && !existing.has(code.toLowerCase());
  });
  const added = new Map<string, { variant: ModelCatalog['models'][string][number]; display: NonNullable<ModelCatalog['gallery']>[string] }>();
  await pool(paths, async path => {
    const code = posix.basename(posix.dirname(path));
    const skinId = byPainting.get(code.toLowerCase().replace(/_hx$/, ''));
    const skin = skinId && skins.get(skinId);
    if (!skin || !skinId) throw Error('Unknown supplemental Azur Lane outfit ' + code);
    const manifest = await json(modelBase + path);
    const refs = manifest.FileReferences;
    const clips = Object.values(refs.Motions ?? {}).flat() as { File: string; Sound?: string }[];
    const dependencies = [
      refs.Moc, ...(refs.Textures ?? []), refs.Physics, refs.Pose, refs.DisplayInfo, refs.UserData,
      ...(refs.Expressions ?? []).map((entry: { File: string }) => entry.File),
      ...clips.flatMap(clip => [clip.File, clip.Sound]),
    ].filter(Boolean);
    if (!refs.Moc || !refs.Textures?.length || !clips.length ||
        dependencies.some(file => !files.has(posix.join(posix.dirname(path), file)))) {
      throw Error('Incomplete supplemental Azur Lane outfit ' + code);
    }

    const shipId = Number(skin.ship_group) * 10;
    const cues: Record<string, GameCue> = {};
    const groups = Object.keys(refs.Motions ?? {});
    // The web runtime expands an unnamed group into motion filenames for these exports.
    const named = groups.length === 1 && groups[0] === ''
      ? clips.map(clip => posix.basename(clip.File, '.motion3.json')) : groups;
    for (const group of named) {
      const main = /^main_(\d+)$/.exec(group);
      const key = main ? 'main' + main[1] : keys[group];
      if (!key) continue;
      const field = main ? 'main' : key;
      const eventLine = (row?: Fields) => line(main ? row?.[field]?.split('|')[Number(main[1]) - 1] : row?.[field]);
      let zh = eventLine(words.get(skinId));
      let voiceSkin = skinId;
      const voicePath = (id: number) => 'voiceline/' + id + '/' + key + '.ogg';
      const original = words.get(shipId);
      // ShipWordHelper inherits an empty event only if this outfit allows its original voice.
      if (!audio.has(voicePath(skinId)) && skinId !== shipId && words.get(skinId)?.voice_key === '0' &&
          audio.has(voicePath(shipId)) && [words, jpWords, enGameWords].every(table => {
            const own = eventLine(table.get(skinId)), base = eventLine(table.get(shipId));
            return table.has(skinId) && base && (!own || own === base);
          })) {
        voiceSkin = shipId;
        zh ??= eventLine(original);
      }
      const asset = voicePath(voiceSkin);
      const enEntry = enWords[voiceSkin]?.[key];
      const en = enEntry?.link?.endsWith('/audio/' + asset) ? line(enEntry.line) : undefined;
      const blob = audio.get(asset);
      let sound = blob && voiceBase + 'audio/' + asset;
      if (source === 'ww-rm' && blob && sound) {
        const local = './voices/azur/' + asset;
        await readPinnedFile(new URL('../catalog/games/' + local, import.meta.url), sound, blob);
        sound = local;
      }
      if (sound || zh || en) cues[group] = {
        sound,
        caption: zh && chinese(zh),
        captionEn: en && english(en),
      };
    }

    const ship = skins.get(shipId);
    const suffix = code.endsWith('_hx') ? ' · HX' : '';
    const icon = skinId + '/icon.png';
    added.set('ship/' + skin.ship_group + '/' + code, {
      variant: { source, manifest: path, cues },
      display: {
        name: chinese(ship?.name ?? skin.name),
        en: enSkins[shipId]?.name && english(enSkins[shipId].name),
        outfit: (skin.group_index === '0' ? '原版' : chinese(skin.name)) + suffix,
        outfitEn: enSkins[skinId]?.name && (skin.group_index === '0' ? 'Original' : english(enSkins[skinId].name!)) + suffix,
        date: skinId,
        portrait: icons.has(icon) ? voiceBase + 'images/skin/' + icon : undefined,
      },
    });
  });

  catalog.sources[source] = { baseUrl: modelBase };
  for (const [id, { variant, display }] of [...added].sort(([a], [b]) => a.localeCompare(b))) {
    catalog.models[id] = [variant];
    (catalog.gallery ??= {})[id] = display;
  }
  return added.size;
}
