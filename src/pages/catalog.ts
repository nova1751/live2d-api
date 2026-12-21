import { cdnPreference, loadModelCatalog, loadWidget, selectWidgetModel, setCdnPreference } from '../widget.mjs';
import { entryZoom } from '../distribution';

const gameNames = {
  nine: ['9-nine-', '9-nine-'],
  'girls-frontline': ['少女前线','Girls’ Frontline'], 'azur-lane': ['碧蓝航线','Azur Lane'],
  'bang-dream': ['BanG Dream!','BanG Dream!'], houkai2: ['崩坏学园 2','Guns GirlZ'],
  'iron-saga': ['机动战队','Iron Saga'], 'warship-girls': ['战舰少女 R','Warship Girls R'],
  'baoshi-yanwuyu': ['宝石研物语','Baoshi Yanwuyu'],
};
const params = new URL(location.href).searchParams;
const zoom = entryZoom(params);
function withZoom(url: URL) {
  for (const [key, value] of Object.entries(zoom)) {
    if (Number.isFinite(value)) url.searchParams.set(key, String(value));
  }
  return url.href;
}
const requestedGame = params.get('collection') ?? '';
const game = Object.prototype.hasOwnProperty.call(gameNames, requestedGame) ? requestedGame as keyof typeof gameNames : 'girls-frontline';
const catalogUrl = new URL(game === 'girls-frontline' ? './library.json' : './games/' + game + '.json', import.meta.url);
const find = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const locale = params.get('lang') === 'en' ? 'en' : 'zh-CN';
const english = locale === 'en';
const t = (zh: string, en: string) => english ? en : zh;
// The inline script at the end of index.html already applied the language, the active
// collection tab and the heading before first paint.
const language = find<HTMLAnchorElement>('language');
function updateLanguageLink() {
  const target = new URL(location.href);
  target.searchParams.set('lang', english ? 'zh-CN' : 'en');
  language.href = target.href;
}
updateLanguageLink();
// Collection tabs cross-fade between documents. A scrolled page looks nothing like the next page,
// which always opens at the top: blending the two only shows a double image, so switch instantly.
addEventListener('pageswap', event => {
  if (scrollY > 0) (event as Event & { viewTransition?: { skipTransition(): void } | null }).viewTransition?.skipTransition();
});
// Warm the next collection's catalog while the pointer rests on its tab.
for (const link of Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-game]'))) {
  link.href = withZoom(new URL(link.href));
  const warm = () => {
    const name = link.dataset.game as keyof typeof gameNames;
    if (name === game) return;
    const hint = document.createElement('link');
    hint.rel = 'prefetch';
    hint.href = new URL(name === 'girls-frontline' ? './library.json' : './games/' + name + '.json', import.meta.url).href;
    document.head.append(hint);
  };
  link.addEventListener('pointerenter', warm, { once: true });
  link.addEventListener('focus', warm, { once: true });
  link.addEventListener('touchstart', warm, { once: true, passive: true });
}
const search = find<HTMLInputElement>('search');
const category = find<HTMLSelectElement>('category');
const variant = find<HTMLSelectElement>('variant');
const cards = find('cards');
const result = find('result');
const notice = find('notice');
const poster = find<HTMLImageElement>('poster');
const more = find<HTMLButtonElement>('more');
const host = find('model-host');
const categories: Record<string, string> = english ? { fairy: 'Fairy', doll: 'T-Doll', adjutant: 'Adjutant', npc: 'NPC', squad: 'Squad', background: 'Background' } : { fairy: '妖精', doll: '人形', adjutant: '副官', npc: '其他人物', squad: '小队', background: '背景' };
const names: Record<string, string> = english ? {
  air_attack: 'Airstrike Fairy', airborne: 'Parachute Fairy', armor: 'Armor Fairy', command: 'Command Fairy',
  fighting: 'Warrior Fairy', fortress: 'Fortress Fairy', golden: 'Golden Fairy', shield: 'Shield Fairy', target: 'Taunt Fairy',
  npc_kalina: 'Kalina', gelina: 'Kalina', william: 'William', 'm4-sopmod-ii': 'M4 SOPMOD II',
} : {
  air_attack: '空袭妖精', airborne: '空降妖精', armor: '装甲妖精', command: '指挥妖精',
  fighting: '勇士妖精', fortress: '工事妖精', golden: '黄金妖精', shield: '护盾妖精', target: '嘲讽妖精',
  'm4-sopmod-ii': 'M4 SOPMOD II', npc_kalina: '格琳娜', gelina: '格琳娜', william: '威廉',
};
const versions: Record<string, string> = english ? { base: 'Original', mod: 'Neural upgrade', archive: 'Archive', 'archive-alt': 'Archive (alternate)', 'archive-christmas': 'Christmas archive' } : { base: '原版', mod: '心智升级', archive: '旧档', 'archive-alt': '旧档·另一造型', 'archive-christmas': '圣诞旧档' };
const tiers: Record<string,string> = english
  ? { '1': 'Tier 1', '2': 'Tier 2', '3': 'Tier 3' }
  : { '1': '一阶', '2': '二阶', '3': '三阶' };
const states: Record<string, string> = english ? { normal: 'Standard', destroy: 'Damaged' } : { normal: '标准', destroy: '战损' };
Object.assign(categories, {ship:t('舰船','Ships'),character:t('角色','Characters'),hhw:'Hello, Happy World!',afterglow:'Afterglow',avemujica:'Ave Mujica',morfonica:'Morfonica',mygo:'MyGO!!!!!',pastelpalettes:'Pastel＊Palettes',poppinparty:'Poppin’Party',ras:'RAISE A SUILEN',roselia:'Roselia'});
const gflPortrait = (id: string) => './portraits/' + encodeURIComponent(id.split('/').join('--')) + '.webp';
// Portraits load through <img>, outside the widget's CDN fallback: retry a refused mirror on jsDelivr once.
const mirror = 'https://cdn.jsdmirror.com/gh/';
function portraitFallback(image: HTMLImageElement) {
  image.addEventListener('error', () => {
    if (image.src.startsWith(mirror)) image.src = 'https://cdn.jsdelivr.net/gh/' + image.src.slice(mirror.length);
  });
}
portraitFallback(find<HTMLImageElement>('poster'));

async function copyText(text: string, done: string) {
  try { await navigator.clipboard.writeText(text); notice.textContent = done; }
  catch { notice.textContent = text; }
}

// The inline head script applies a stored theme before first paint; this keeps the toggle in sync.
const themeKey = 'live2d-gallery-theme';
const prefersDark = matchMedia('(prefers-color-scheme: dark)');
const themeButton = find<HTMLButtonElement>('theme');
const themeColors = { light: '#f4f6f2', dark: '#0d1412' };
function applyTheme() {
  const root = document.documentElement;
  const chosen = root.dataset.theme;
  const effective = chosen === 'light' || chosen === 'dark' ? chosen : prefersDark.matches ? 'dark' : 'light';
  root.dataset.themeEffective = effective;
  themeButton.setAttribute('aria-label', effective === 'dark' ? t('切换到浅色模式', 'Switch to light mode') : t('切换到深色模式', 'Switch to dark mode'));
  for (const meta of Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'))) {
    meta.content = chosen ? themeColors[effective] : themeColors[meta.media.includes('dark') ? 'dark' : 'light'];
  }
}
themeButton.addEventListener('click', () => {
  const next = document.documentElement.dataset.themeEffective === 'dark' ? 'light' : 'dark';
  // Choosing the system theme again goes back to following the system.
  const follow = next === (prefersDark.matches ? 'dark' : 'light');
  try { if (follow) localStorage.removeItem(themeKey); else localStorage.setItem(themeKey, next); } catch {}
  if (follow) delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = next;
  applyTheme();
});
prefersDark.addEventListener('change', applyTheme);
applyTheme();

// Assets come from jsDelivr and raw GitHub first. Where those are slow or blocked, the mainland
// mirror starts after about a second and wins (runtime/cdn.ts), and this browser then prefers it
// for a day. ?cdn=mainland or ?cdn=global picks the hosts for one visit instead.
const cdnChoice = params.get('cdn');
if (cdnChoice === 'mainland' || cdnChoice === 'global') setCdnPreference(cdnChoice, false);
// Suggest the embed host that serves this visitor; it follows the CDN that answered.
const embedCode = () => {
  const origin = cdnPreference() === 'mainland' ? 'https://cdn.jsdmirror.com' : 'https://cdn.jsdelivr.net';
  // Nine is hosted with this gallery, outside the shared CDN snapshot.
  const url = game === 'nine'
    ? new URL('../collections.mjs', import.meta.url)
    : new URL('/gh/nova1751/live2d-api@widget-latest/collections.mjs', origin);
  url.searchParams.set('collection', game);
  if (english) url.searchParams.set('lang', 'en');
  return '<script type="module" src="' + withZoom(url) + '"></script>';
};
const showEmbedCode = () => { find('embed-code').textContent = embedCode(); };
showEmbedCode();
// The first model load may have switched hosts since the page opened.
find('embed').addEventListener('toggle', showEmbedCode);
find('copy-embed').addEventListener('click', () => void copyText(embedCode(), t('接入代码已复制', 'Embed code copied.')));

// Host the standard widget in the preview panel, including a later reopen after it was hidden.
const attachWidget = () => {
  for (const child of Array.from(document.body.querySelectorAll(':scope > #waifu, :scope > #waifu-toggle'))) {
    (child.id === 'waifu-toggle' ? find('stage') : host).append(child);
  }
};
new MutationObserver(attachWidget).observe(document.body, { childList: true });

try {
  notice.textContent = t('正在载入图鉴…', 'Loading catalog…');
  // A browser known to need the mirror links straight to it, images included.
  const library = await loadModelCatalog(catalogUrl, game, locale, cdnPreference() === 'mainland' ? 'mainland' : undefined);
  notice.textContent = '';
  const portrait = (id: string) => library.gallery ? library.gallery[id]?.portrait : gflPortrait(id);
  const models = library.ids.map(id => {
    const [kind, code, version, state] = id.split('/');
    const character = kind + '/' + code;
    const entry = library.gallery?.[id];
    if (entry) {
      const name = english && entry.en || entry.name;
      const form = english && entry.outfitEn || entry.outfit;
      return {id,kind,character,name,form,terms:[id,name,entry.name,form,entry.outfit,categories[kind]].join(' ').toLowerCase()};
    }
    const name = library.labels[character] || names[code] || code.toUpperCase();
    const outfit = library.labels[character + '/' + version]?.replace(name + '-', '') ||
      (kind === 'fairy' ? tiers : versions)[version] || version;
    const form = [outfit, states[state]].filter(Boolean).join(' · ');
    return { id, kind, character, name, form, terms: [id, name, form, categories[kind]].join(' ').toLowerCase() };
  });
  // The Nine manifest lists poses in their original wardrobe order. Keep
  // that order within each character so the first card opens its own pose.
  if (game === 'nine') models.sort((a, b) => a.name.localeCompare(b.name, locale));
  else if (library.gallery) models.sort((a,b)=>a.name.localeCompare(b.name,locale) ||
    (library.gallery![a.id].date ?? Infinity) - (library.gallery![b.id].date ?? Infinity) || a.id.localeCompare(b.id,'en',{numeric:true}));
  type Model = typeof models[number];
  const byId = new Map(models.map(model => [model.id, model]));
  const groups = new Map<string, Model[]>();
  for (const model of models) {
    if (!groups.has(model.character)) groups.set(model.character, []);
    groups.get(model.character)!.push(model);
  }
  if (!models.length) throw new Error(t('目录中没有可预览的模型', 'The catalog has no models to preview.'));
  const kinds = [...new Set(models.map(model => model.kind))];
  for (const kind of kinds) category.add(new Option(categories[kind] ?? kind, kind));
  // Tint card art by category so colours stay put while filtering.
  const tones = new Map(kinds.map((kind, index) => [kind, String(index % 6)]));
  const stat = (value: number, label: string) => {
    const chip = document.createElement('span');
    chip.className = 'stat';
    const number = document.createElement('b');
    number.textContent = value.toLocaleString(locale);
    const text = document.createElement('span');
    text.textContent = label;
    chip.append(number, text);
    return chip;
  };
  find('totals').replaceChildren(stat(groups.size, t('个图鉴条目', groups.size === 1 ? 'entry' : 'entries')), stat(models.length, t('个造型', models.length === 1 ? 'form' : 'forms')));
  const requested = params.get('model');
  const initial = byId.get(library.visibleId(requested ?? '')) ?? models[0];
  const batchTarget = 24;
  const gridColumns = () => getComputedStyle(cards).gridTemplateColumns.trim().split(/\s+/).length;
  let columns = gridColumns(), limit = batchTarget;
  let active = initial, groupCards = true, revision = 0;
  let ready = false, modelShown = false;
  function highlight() {
    for (const button of Array.from(cards.querySelectorAll<HTMLButtonElement>('button[data-id]'))) {
      const row = byId.get(button.dataset.id!)!;
      button.setAttribute('aria-pressed', String(groupCards ? row.character === active.character : row.id === active.id));
    }
  }
  function drawCards(reset = true) {
    if (reset) {
      limit = batchTarget;
      cards.replaceChildren();
    }
    const term = search.value.trim().toLowerCase();
    let items = models.filter(row => (!category.value || row.kind === category.value) && row.terms.includes(term));
    if (groupCards) {
      const seen = new Set<string>();
      items = items.filter(row => {
        if (seen.has(row.character)) return false;
        seen.add(row.character);
        return true;
      });
    }
    const rowLimit = Math.ceil(limit / columns) * columns;
    // Include a short final row rather than making it a separate page.
    const count = items.length - rowLimit < columns ? items.length : rowLimit;
    while (cards.childElementCount > count) cards.lastElementChild!.remove();
    const fragment = document.createDocumentFragment();
    for (const row of items.slice(cards.childElementCount, count)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'card';
      button.dataset.id = row.id;
      button.dataset.tone = tones.get(row.kind)!;
      button.disabled = !ready;
      const art = document.createElement('span');
      art.className = 'art' + (['background', 'squad'].includes(row.kind) ? ' wide' : '');
      if (game === 'nine') art.classList.add('nine');
      const image = document.createElement('img');
      image.alt = '';
      image.width = game === 'nine' ? 536 : 240;
      image.height = game === 'nine' ? 400 : 240;
      image.loading = 'lazy';
      image.decoding = 'async';
      portraitFallback(image);
      const thumbnail = portrait(row.id);
      if (thumbnail) {
        // Fade portraits in once loaded instead of letting them paint top to bottom.
        image.addEventListener('load', () => image.classList.add('loaded'));
        image.src = thumbnail;
        art.append(image);
      }
      else art.textContent = row.name.slice(0,2);
      const caption = document.createElement('span');
      caption.className = 'caption';
      const name = document.createElement('strong');
      name.textContent = row.name;
      const sub = document.createElement('small');
      sub.textContent = groupCards ? categories[row.kind] + ' · ' + groups.get(row.character)!.length + t(' 个造型', groups.get(row.character)!.length === 1 ? ' form' : ' forms') : row.form;
      caption.append(name, sub);
      button.append(art, caption);
      fragment.append(button);
    }
    cards.append(fragment);
    cards.removeAttribute('aria-busy');
    highlight();
    find('matches').textContent = items.length ? t('显示 ', 'Showing ') + count + ' / ' + items.length + t(' 项', ' results') : t('没有匹配的模型，请更换关键词或分类。', 'No matches. Try another name or category.');
    more.hidden = count >= items.length;
  }
  function describe(row: Model) {
    active = row;
    find('model-category').textContent = categories[row.kind];
    find('model-name').textContent = row.name;
    result.textContent = row.id;
    variant.replaceChildren(...groups.get(row.character)!.map(item => new Option(item.form, item.id)));
    variant.value = row.id;
    const manifest = find<HTMLAnchorElement>('manifest');
    // An encrypted index is internal transport data, not a reusable Cubism manifest.
    manifest.hidden = game === 'nine';
    if (!manifest.hidden) manifest.href = library.resolve(row.id).modelUrl;
    highlight();
  }
  const motion = find<HTMLSelectElement>('motion');
  window.addEventListener('live2d:motions', event => {
    if (game === 'girls-frontline') return;
    const clips = (event as CustomEvent<Array<{group:string,index:number,voiced:boolean}>>).detail;
    motion.replaceChildren(...clips.map(({group,index,voiced})=>new Option(
      game === 'nine' ? group : group + ' · ' + (index+1) + (voiced ? t(' · 原声',' · voiced') : ''), JSON.stringify([group,index]))));
    find('audition').hidden = !clips.length;
  });
  find('play-motion').addEventListener('click', () => {
    if (!motion.value) return;
    const [group,index]=JSON.parse(motion.value);
    if (window.loadlive2d.playMotion?.(group,index) && game === 'nine') {
      const url = new URL(location.href);
      if (index < 2 || index >= motion.options.length - 1 && /切换|Toggle/.test(group)) url.searchParams.delete('expression');
      else url.searchParams.set('expression', group);
      history.replaceState(null, '', url);
      updateLanguageLink();
    }
  });
  async function select(id: string) {
    const audition = find('audition');
    audition.hidden = true;
    const ticket = ++revision;
    notice.textContent = t('正在载入…', 'Loading…');
    try {
      await selectWidgetModel(id);
      if (ticket === revision) notice.textContent = '';
    } catch (error) {
      if (ticket === revision) {
        audition.hidden = !motion.options.length || !!document.querySelector('#waifu[data-model-error]');
        variant.value = active.id;
        notice.textContent = t('模型载入失败，可重新选择。', 'Could not load this model. Try selecting it again. ') + (error instanceof Error ? error.message : '');
      }
    }
  }
  cards.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-id]');
    if (!button) return;
    void select(button.dataset.id!);
    const preview = find('stage');
    if (preview.getBoundingClientRect().bottom < 0) preview.scrollIntoView({ block: 'start' });
  });
  variant.addEventListener('change', () => void select(variant.value));
  for (const [id, grouped] of [['by-character', true], ['by-form', false]] as const) {
    find(id).addEventListener('click', () => {
      groupCards = grouped;
      find('by-character').setAttribute('aria-pressed', String(grouped));
      find('by-form').setAttribute('aria-pressed', String(!grouped));
      drawCards();
    });
  }
  search.addEventListener('input', () => drawCards());
  category.addEventListener('change', () => drawCards());
  more.addEventListener('click', () => {
    const previous = cards.childElementCount;
    limit = previous + batchTarget;
    drawCards(false);
    cards.querySelectorAll<HTMLButtonElement>('button')[previous]?.focus({ preventScroll: true });
  });
  find('share').addEventListener('click', () => void copyText(location.href, t('预览链接已复制', 'Preview link copied.')));
  const skinBase = (id:string) => id.replace(/^(character\/miyako\/(?:uniform|hoodie|maid))-(hairpin|glasses)\//,'$1/');
  let activeFace: {id:string, name?:string, expression:number} | undefined;
  window.addEventListener('nine:expression', event => {
    const face = (event as CustomEvent<NonNullable<typeof activeFace>>).detail;
    if (game !== 'nine' || result.dataset.model !== face.id) return;
    activeFace = face;
    const url = new URL(location.href);
    if (face.name) url.searchParams.set('expression',face.name);
    else url.searchParams.delete('expression');
    history.replaceState(null,'',url);
    updateLanguageLink();
  });
  window.addEventListener('live2d:model', event => {
    const id = (event as CustomEvent<string>).detail;
    const row = byId.get(library.visibleId(id));
    if (!row) return;
    describe(row);
    if (!modelShown) {
      modelShown = true;
      // Cross-fade the placeholder out under the model instead of swapping it instantly.
      poster.classList.add('leaving');
      setTimeout(() => { poster.hidden = true; }, 400);
    }
    result.dataset.model = id;
    const url = new URL(location.href);
    if (game === 'nine') {
      const previous = url.searchParams.get('model') || '';
      const paired = previous !== id && skinBase(previous) === skinBase(id);
      const expression = url.searchParams.get('expression');
      const auto = paired && activeFace?.id === previous && activeFace.expression === -1;
      activeFace = undefined;
      if (auto || (expression && (paired || previous === id))) {
        const option = auto ? motion.options[1] : Array.from(motion.options).find(item => item.text === expression);
        if (option) {
          motion.value = option.value;
          const [group, index] = JSON.parse(option.value);
          window.loadlive2d.playMotion?.(group,index);
        }
      } else url.searchParams.delete('expression');
    }
    url.searchParams.set('model', id);
    history.replaceState(null, '', url);
    updateLanguageLink();
  });
  new ResizeObserver(() => {
    const next = gridColumns();
    if (next === columns) return;
    columns = next;
    drawCards(false);
  }).observe(cards);
  describe(initial);
  const initialPortrait = portrait(initial.id);
  if (initialPortrait && game !== 'nine') {
    poster.src = initialPortrait;
    // Show the placeholder only once fully decoded, so it never paints in strips.
    poster.decode().catch(() => {}).then(() => { if (!modelShown) poster.hidden = false; });
  }
  drawCards();
  await loadWidget({ catalog: library, modelId: initial.id, coreUrl: document.documentElement.dataset.coreUrl, ...zoom });
  attachWidget();
  ready = true;
  variant.disabled = false;
  // Enable the existing cards in place; redrawing them would reload and flash every portrait.
  for (const button of Array.from(cards.querySelectorAll<HTMLButtonElement>('button[data-id]'))) button.disabled = false;
} catch (error) {
  notice.textContent = t('图鉴载入失败。', 'Could not load the gallery. ') + (error instanceof Error ? error.message : String(error));
}
