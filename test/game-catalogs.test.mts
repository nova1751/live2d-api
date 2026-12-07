import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = async (name) =>
  JSON.parse(
    await readFile(
      new URL('../catalog/games/' + name + '.json', import.meta.url),
      'utf8',
    ),
  );

test('each game catalog can be deployed independently using immutable model sources', async () => {
  for (const game of ['azur-lane', 'bang-dream', 'houkai2']) {
    const catalog = await read(game);
    assert.deepEqual(
      Object.keys(catalog.gallery).sort(),
      Object.keys(catalog.models).sort(),
    );
    for (const [id, [asset]] of Object.entries(catalog.models)) {
      assert.equal(id.split('/').length, 3);
      assert.ok(catalog.gallery[id].name && catalog.gallery[id].outfit);
      const base = catalog.sources[asset.source].baseUrl;
      if (base.startsWith('./')) {
        const location = new URL('../catalog/games/', import.meta.url);
        assert.ok((await readFile(new URL(asset.manifest, new URL(base, location)))).length);
        continue;
      }
      const url = new URL(asset.manifest, base);
      if (asset.source.startsWith('our-notes-')) {
        assert.equal(game, 'bang-dream');
        assert.match(url.href, /^https:\/\/cdn\.jsdelivr\.net\/gh\/nova1751\/live2d-api@cdn-our-notes-[a-z-]+-[a-f0-9]{12}\//);
        continue;
      }
      assert.equal(url.hostname, 'raw.githubusercontent.com');
      assert.match(url.pathname, /\/[0-9a-f]{40}\//);
    }
  }
});

test('supplemental BanG Dream! controls load from the catalog snapshot and retain their upstream asset paths', async () => {
  const catalog = await read('bang-dream');
  const { parseModelCatalog } = await import('../src/library/catalog.ts');
  const { bandDreamManifest } = await import('../src/library/band-dream-export.ts');
  const base = new URL('https://cdn.jsdmirror.com/gh/nova1751/live2d-api@catalog-test/catalog/games/bang-dream.json');
  const library = parseModelCatalog(catalog, base, 'bang-dream');
  const outfits = Object.entries(catalog.models).filter(([, [model]]) => model.source === 'bestdori');
  assert.equal(outfits.length, 716);
  for (const [id, [model]] of outfits) {
    const path = model.files['buildData.asset'];
    const asset = library.resolve(id);
    assert.equal(asset.files['buildData.asset'], new URL(path, base).href);
    const file = new URL('../catalog/games/' + path, import.meta.url);
    const manifest = bandDreamManifest(JSON.parse(await readFile(file, 'utf8')));
    assert.ok(manifest.motions.idle?.length);
    assert.match(new URL(manifest.model, asset.modelUrl).href, /AstraVeil0207\/bangdream-live2d@.+\.moc$/);
  }
});

test('Sakiko’s additional outfits use complete, separate Our Notes asset packs', async () => {
  const catalog = await read('bang-dream');
  const { packs } = await read('our-notes/sources');
  const { parseModelCatalog } = await import('../src/library/catalog.ts');
  const library = parseModelCatalog(catalog, new URL('https://cdn.jsdmirror.com/catalog/games/bang-dream.json'), 'bang-dream');
  assert.equal(library.ids.filter(id => id.startsWith('avemujica/035/')).length, 8);
  for (const { name, tag, entries } of packs) {
    for (const { id, manifest } of entries) {
      assert.equal(library.resolve(id).modelUrl, 'https://cdn.jsdmirror.com/gh/nova1751/live2d-api@' + tag + '/' + manifest);
      const path = new URL('../catalog/games/our-notes/' + name + '/' + manifest, import.meta.url);
      const { FileReferences: refs } = JSON.parse(await readFile(path, 'utf8'));
      assert.equal(refs.Motions.Idle[0].File, 'motions/mtn_idle01_C.motion3.json');
      const files = [refs.Moc, refs.Physics, ...refs.Textures, ...refs.Expressions.map(exp => exp.File),
        ...Object.values(refs.Motions).flat().map(motion => motion.File)];
      for (const file of files) {
        assert.doesNotMatch(file, /^(?:\/|https?:)/);
        assert.ok((await readFile(new URL(file, path))).length);
      }
      if (id.endsWith('live_01_mask')) assert.equal(refs.Motions.maskoff01_C[0].File, 'motions/mtn_maskoff01_C.motion3.json');
    }
  }
});

test('recovered motions and expressions use the exact bundle of the original outfit', async () => {
  const catalog = await read('bang-dream'),
    audit = await read('audit');
  for (const { id } of audit.unavailable) assert.equal(catalog.models[id], undefined);
  for (const { id, file } of audit.optionalPhysics) assert.equal(catalog.models[id][0].files[file], null);
  for (const [id, general, expected] of [
    ['hhw/012/012_dream_festival_4_ur', '014', 13],
    ['mygo/039/039_live_event_297_ur_活动297', '039', 2],
  ]) {
    const records = audit.repairs.filter((row) => row.id === id);
    assert.equal(records.length, expected);
    for (const row of records) {
      assert.equal(catalog.models[id][0].files[row.file], row.from);
      assert.match(
        row.from,
        new RegExp(
          '/' +
            general +
            '_(general|dream_festival_4_ur|live_event_297_ur)_rip/',
        ),
      );
      assert.match(row.sha256, /^[a-f0-9]{64}$/);
    }
  }
  const az = await read('azur-lane');
  assert.match(
    az.models['ship/10117/lafei'][0].cues.touch_head.sound,
    /\/101170\/headtouch\.ogg$/,
  );
  assert.ok(az.models['ship/10117/lafei'][0].cues.touch_head.caption);
  const bh = await read('houkai2');
  for (const row of audit.unresolved) {
    assert.equal(bh.models[row.id][0].files[row.file], null);
    assert.match(row.file, /\.wav$|^Ev_Cv/i);
  }
});
import { loadModelCatalog } from '../src/library/catalog.ts';

test('resolving the same Azur Lane event in either language keeps its original recording', async (t) => {
  const catalog = await read('azur-lane');
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { baseURI: 'https://example.test/' },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else delete globalThis.document;
  });
  t.mock.method(globalThis, 'fetch', async () => Response.json(catalog));
  const cue = async (locale) =>
    (
      await loadModelCatalog(
        '/catalog/games/azur-lane.json',
        'azur-lane',
        locale,
      )
    ).resolve('ship/10117/lafei').cues.touch_head;
  const zh = await cue('zh-CN'),
    en = await cue('en');
  assert.equal(zh.sound, en.sound);
  assert.match(zh.caption, /指挥官/);
  assert.match(en.caption, /Commander/);
});

test('the Eve story motion uses the recording and subtitles from the same talk command', async () => {
  const { parseModelCatalog } = await import('../src/library/catalog.ts');
  const catalog = await read('bang-dream');
  const location = new URL('https://cdn.jsdmirror.com/gh/nova1751/live2d-api@catalog-test/catalog/games/bang-dream.json');
  const source = await read('voices/event154-06');
  const zh = parseModelCatalog(catalog, location, 'bang-dream').resolve(source.id).cues;
  const en = parseModelCatalog(catalog, location, 'bang-dream', 'en').resolve(source.id).cues;
  for (const [motion, cue] of Object.entries(source.cues)) {
    const path = new URL('./voices/' + cue.sound, location);
    assert.equal(zh[motion].sound, path.href);
    assert.equal(en[motion].sound, path.href);
    assert.equal(zh[motion].caption, cue.caption);
    assert.equal(en[motion].caption, cue.captionEn);
    const audio = await readFile(new URL('../catalog/games/voices/' + cue.sound, import.meta.url));
    assert.equal(createHash('sha256').update(audio).digest('hex'), source.recordings[cue.sound].sha256);
  }
});

test('recovered BanG Dream costumes keep their model, shared motions and original story recordings on the catalog CDN', async () => {
  const { parseModelCatalog } = await import('../src/library/catalog.ts');
  const catalog = await read('bang-dream');
  const { entries, storyRecordings } = await read('band-dream-cn/sources');
  const root = new URL('../catalog/games/', import.meta.url);
  const cdn = new URL('https://cdn.jsdmirror.com/gh/nova1751/live2d-api@catalog-test/catalog/games/bang-dream.json');
  const library = parseModelCatalog(catalog, cdn, 'bang-dream');
  assert.equal(entries.length, 11);
  assert.equal(storyRecordings.length, 66);
  const checked = new Set();
  for (const { id, manifest } of entries) {
    const relative = './band-dream-cn/' + manifest;
    assert.equal(library.resolve(id).modelUrl, new URL(relative, cdn).href);
    const path = new URL(relative, root);
    const model = JSON.parse(await readFile(path, 'utf8'));
    const motions = Object.values(model.motions).flat();
    const files = [model.model, ...model.textures, model.physics, ...model.expressions.map(e => e.file), ...motions.map(m => m.file)];
    for (const file of files.filter(Boolean)) {
      const asset = new URL(file, path);
      if (checked.has(asset.href)) continue;
      assert.ok(asset.href.startsWith(root.href) && (await readFile(asset)).length);
      checked.add(asset.href);
    }
    const cues = storyRecordings.filter(row => row.id === id);
    assert.equal(motions.filter(clip => clip.sound).length, cues.length);
    for (const { sound, motion, sha256 } of cues) {
      const recording = '../../voices/' + sound;
      assert.ok(motions.find(clip => clip.sound === recording && clip.file === motion)?.text);
      assert.equal(new URL(recording, new URL(relative, cdn)).href, new URL('./voices/' + sound, cdn).href);
      assert.equal(createHash('sha256').update(await readFile(new URL(recording, path))).digest('hex'), sha256);
    }
  }
});

test('recovered Iron Saga and Houkai recordings resolve with the original motion or voice key', async () => {
  const { parseModelCatalog } = await import('../src/library/catalog.ts');
  const [iron, slokai, houkai, preview, audit] = await Promise.all([
    'iron-saga', 'voices/iron-saga-slokai-cn', 'houkai2', 'voices/houkai2-recorded-preview', 'audit',
  ].map(read));
  const cdn = 'https://cdn.jsdmirror.com/gh/nova1751/live2d-api@catalog-test/catalog/games/';
  const chinese = parseModelCatalog(iron, new URL('iron-saga.json', cdn), 'iron-saga').resolve(slokai.model);
  const library = parseModelCatalog(houkai, new URL('houkai2.json', cdn), 'houkai2');
  assert.equal(Object.keys(slokai.recordings).length, 7);
  assert.equal(preview.recordings.length, 7);
  const originalSlokaiVoiceBase = 'https://cdn.jsdmirror.com/gh/Eikanya/Live2d-model@7e446cbd95ec352cdb0f73c079e4d075d7d528ac/机动战队/siluokayi/voice/';
  for (const [motion, sound] of [
    ['motions/tap_A1/tap3.mtn', 'siluokayi31.mp3'],
    ['motions/tap_A1/tap4.mtn', 'siluokayi26.mp3'],
    ['motions/tap_A3/tap6.mtn', 'siluokayi12.mp3'],
    ['motions/idle/idle4-t1.mtn', 'siluokayi11.mp3'],
  ]) {
    assert.equal(chinese.cues[motion].sound, originalSlokaiVoiceBase + sound);
    assert.ok(!Object.hasOwn(slokai.recordings, motion));
  }
  for (const [file, { sound, sha256 }] of Object.entries(slokai.recordings)) {
    assert.equal(chinese.cues[file].sound, new URL('voices/' + sound, cdn).href);
    const audio = await readFile(new URL('../catalog/games/voices/' + sound, import.meta.url));
    assert.equal(createHash('sha256').update(audio).digest('hex'), sha256);
  }
  for (const { id, file, sound, sha256 } of preview.recordings) {
    assert.equal(library.resolve(id).cues[file].sound, new URL('voices/' + sound, cdn).href);
    assert.ok(library.resolve(id).cues[file].caption);
    assert.ok(!audit.unresolved.some(record => record.id === id && record.file === file));
    const audio = await readFile(new URL('../catalog/games/voices/' + sound, import.meta.url));
    assert.equal(createHash('sha256').update(audio).digest('hex'), sha256);
  }
});

test('Houkai restores native event audio and numbered subtitles from the game bundles', async () => {
  const { parseModelCatalog } = await import('../src/library/catalog.ts');
  const [catalog, audit, voices, captions] = await Promise.all(
    ['houkai2', 'audit', 'voices/houkai2-partner-11.7', 'voices/houkai2-textmap-11.7'].map(read),
  );
  const location = new URL('https://cdn.jsdmirror.com/gh/nova1751/live2d-api@catalog-test/catalog/games/houkai2.json');
  const library = parseModelCatalog(catalog, location, 'houkai2');
  for (const [event, recording] of Object.entries(voices.recordings)) {
    const name = 'houkai2-' + event + '.ogg';
    const asset = library.resolve(recording.model);
    assert.equal(asset.cues[event].sound, new URL('./voices/' + name, location).href);
    assert.ok(asset.cues[event].caption);
    assert.ok(!audit.unresolved.some(row => row.id === recording.model && row.file === event));
    const audio = await readFile(new URL('../catalog/games/voices/' + name, import.meta.url));
    assert.equal(createHash('sha256').update(audio).digest('hex'), recording.sha256);
  }
  for (const [folder, records] of Object.entries(captions.models)) {
    const id = 'character/' + (folder === 'BYC' ? 'yazakura' : folder) + '/' + folder;
    const asset = library.resolve(id);
    for (const [key, record] of Object.entries(records)) {
      assert.equal(asset.cues[key].caption, record.caption);
    }
  }
  const kiana = library.resolve('character/Kiana/Kiana');
  assert.equal(kiana.files['sound/kiana_live2d_001.wav'], null);
  assert.equal(kiana.cues['sound/kiana_live2d_001.wav'].sound, undefined);
  assert.ok(kiana.cues['sound/kiana_live2d_001.wav'].caption);
});

test('the 98K oath recording follows the catalog CDN for both native outfit events', async () => {
  const { parseModelCatalog } = await import('../src/library/catalog.ts');
  const [catalog, recording] = await Promise.all([read('../library'), read('voices/gfl-98k-dialoguewedding')]);
  for (const domain of ['cdn.jsdmirror.com', 'cdn.jsdelivr.net']) {
    const location = new URL(`/gh/nova1751/live2d-api@catalog-test/catalog/library.json`, 'https://' + domain);
    const library = parseModelCatalog(catalog, location, 'girls-frontline');
    for (const [id, event] of [['doll/98k/4301/normal', '430110'], ['doll/98k/8301/normal', '830109']]) {
      const cue = library.resolve(id).cues[event];
      assert.equal(cue.sound, new URL(recording.sound, location).href);
      assert.equal(cue.caption, recording.caption);
    }
  }
  const audio = await readFile(new URL('../catalog/' + recording.sound, import.meta.url));
  assert.equal(createHash('sha256').update(audio).digest('hex'), recording.sha256);
});

test('curated Cubism 2 galleries resolve their published IDs and have real portraits', async (t) => {
  const { loadModelCatalog } = await import('../widget.mjs');
  t.mock.method(globalThis, 'fetch', async (url) => Response.json(await read(new URL(url).pathname.split('/').pop().replace('.json', ''))));
  const document = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { baseURI: 'https://example.org/' } });
  t.after(() => { if (document) Object.defineProperty(globalThis, 'document', document); else delete globalThis.document; });

  for (const [game, count] of [['iron-saga', 5], ['warship-girls', 3], ['baoshi-yanwuyu', 16]]) {
    const url = new URL('/catalog/games/' + game + '.json', 'https://example.org');
    const gallery = await loadModelCatalog(url, game, 'en');
    assert.equal(gallery.ids.length, count);
    assert.deepEqual(gallery.ids.sort(), Object.keys(gallery.gallery).sort());
    for (const id of gallery.ids) {
      const entry = gallery.gallery[id];
      const portrait = await readFile(new URL('../catalog/' + entry.portrait, import.meta.url));
      assert.equal(portrait.toString('ascii', 8, 12), 'WEBP', id);
      assert.ok(entry.en && entry.outfitEn, id);
      assert.match(gallery.resolve(id).modelUrl, /(?:@[\w-]*-assets-[56]\/|\/[\da-f]{40}\/).+\.json$/);
    }
  }
});

test('supplemental Azur Lane outfits use the original skin for only the inherited voice events', async () => {
  const catalog = await read('azur-lane');
  const outfits = Object.entries(catalog.models).filter(([, [model]]) => model.source === 'ww-rm');
  assert.equal(outfits.length, 4);
  const mail = catalog.models['ship/70213/moluotuofu_2'][0].cues.mail.sound;
  assert.equal(mail, './voices/azur/voiceline/702130/mail.ogg');
  const recording = await readFile(new URL('../catalog/games/' + mail, import.meta.url));
  assert.equal(createHash('sha1').update('blob ' + recording.length + '\0').update(recording).digest('hex'),
    '09d610c91ed2e0d64f747cf06c6e88207ffc2bfe');
  for (const [id, [model]] of outfits) {
    const skin = catalog.gallery[id].date;
    const original = Number(id.split('/')[1]) * 10;
    assert.equal(model.subjectFrame.length, 4);
    assert.ok(model.hiddenDrawables.length > 0);
    const inherited = new Set(['complete', 'mail', 'mission', 'mission_complete', 'wedding']);
    assert.equal(Object.keys(model.cues).length, 13);
    for (const [group, cue] of Object.entries(model.cues)) {
      assert.ok(cue.sound.startsWith('./voices/azur/voiceline/' + (inherited.has(group) ? original : skin) + '/'));
      const audio = await readFile(new URL('../catalog/games/' + cue.sound, import.meta.url));
      assert.equal(audio.toString('ascii', 0, 4), 'OggS');
      assert.ok(cue.caption && cue.captionEn);
    }
    const gestures = await read(model.gestures.replace(/^\.\//, '').replace(/\.json$/, ''));
    assert.equal(gestures.skin, skin);
    assert.ok(gestures.rules.length);
  }
});

test('recovered media stays with its original recording, motion and locale', async () => {
  const az = await read('azur-lane'), bh = await read('houkai2'), audit = await read('audit');
  const boise = az.models['ship/10229/boyixi_2'][0].cues.wedding;
  const dress = az.models['ship/20705/kewei_4'][0].cues;
  for (const [group, file] of [['main_3_ex','main3_ex'], ['touch_special_ex','touch2_ex'], ['home_ex','home_ex']]) {
    assert.ok(dress[group].sound.endsWith('/207053/' + file + '.ogg'));
    assert.ok(dress[group].caption && dress[group].captionEn);
    assert.notEqual(dress[group].caption, dress[group.slice(0,-3)].caption);
  }
  const mei = bh.models['character/mie/mie'][0];
  assert.equal(Object.keys(mei.files).length, 7);
  for (const [file, url] of Object.entries(mei.files)) {
    assert.ok(url.endsWith('/mei/sounds/' + file.split('/')[1]));
    assert.ok(audit.repairs.some(row => row.id === 'character/mie/mie' && row.file === file && row.from === url));
  }
  assert.match(boise.sound, /\/102290\/propose\.ogg$/);
  assert.ok(boise.caption && boise.captionEn);
  const azurRepairs = await read('voices/azur-wiki-voices');
  assert.equal(azurRepairs.length, 9);
  for (const repair of azurRepairs) {
    const cue = az.models[repair.id][0].cues[repair.group];
    assert.equal(az.gallery[repair.id].date, repair.skinId);
    assert.equal(cue.caption, repair.caption);
    assert.equal(cue.captionEn, repair.captionEn);
    assert.equal(cue.sound, repair.sound);
    const audio = await readFile(new URL('../catalog/games/' + repair.sound, import.meta.url));
    assert.equal(audio.toString('ascii', 0, 4), 'OggS');
    assert.equal(createHash('sha256').update(audio).digest('hex'), repair.sha256);
  }
  for (const [id, count] of [['character/xier/xier', 9], ['character/delisha/delisha', 5]]) {
    const asset = bh.models[id][0];
    assert.equal(Object.keys(asset.cues).length, count);
    for (const [key, cue] of Object.entries(asset.cues)) {
      const repair = audit.repairs.find(row => row.id === id && row.file === key);
      assert.ok(cue.caption && cue.captionEn);
      assert.equal(repair.from, asset.files[key]);
      assert.match(repair.sha256, /^[a-f0-9]{64}$/);
    }
  }
});
