#!/usr/bin/env node
/* Load-time + behaviour smoke test for the Russian 75U8QTUK Free My TV
 * native bundle. Mirrors the upstream native-home-75u8qtuk.test.cjs harness
 * but loads the extended part list (wallpaper extension + Russian locale)
 * and asserts the translated UI and the extended wallpaper cycle.
 * Run: node free-my-tv-75u8qtuk-ru.test.cjs
 */
'use strict';
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { sources } = require('./build-native-75u8qtuk-ru.cjs');

const KEYMAP = { BACK: 8, BACKSPACE: 8, ENTER: 13, LEFT: 37, RIGHT: 39, UP: 38,
  DOWN: 40, HOME: 36, EXIT: 27, LAUNCHER: 547, SOURCE: 505, KEYPAD_INPUT: 610 };

const storageWrites = [];
const spoken = [];
let ttsEnabled = false;
const store = {};
let meList = [];
let meThrow = false;
const meCalls = { invoke: [] };
class SDK {
  constructor() {
    this.key = { KEYMAP };
    this.storage = {
      get: key => (key in store ? store[key] : null),
      set: (key, value) => { store[key] = value; storageWrites.push({ key, value }); }
    };
    this.apc = { CMDMETHOD: { LAUNCHER_RECOMMEND: '52', KEY_INPUT_START: '207' }, start: () => {} };
    this.router = { isCurrentPathEqualTo: () => true };
    this.tts = { isEnable: () => ttsEnabled, speak: text => spoken.push(text) };
    this.i18n = { t: key => key };
    this.message = { on: () => {}, off: () => {} };
    this.me = { req: () => ({
      getData: () => ({ result: meList }),
      invoke: (method, args) => {
        if (meThrow) throw new Error('boom');
        meCalls.invoke.push({ method, args });
      },
      open: () => {}
    }) };
  }
}

const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  setInterval: () => 1,
  clearInterval: () => {},
  innerWidth: 1920,
  addEventListener: () => {},
  removeEventListener: () => {},
  document: { body: { addEventListener: () => {}, removeEventListener: () => {} } },
  _V_M_: { launcher: () => ({
    name: 'Launcher', version: '1', meta: {}, page: {}, data: {}, key: {},
    init: () => {}, reset: () => {},
    route: [{ path: '/Launcher', component: () => null }, { path: '/Launcher/myApps', component: () => null }]
  }) },
  _V_SDK_: { vre: { SDK } }
};
sandbox.self = sandbox;
sandbox.window = sandbox;
vm.createContext(sandbox);

sources().forEach(part => {
  vm.runInContext(part.code, sandbox, { filename: part.name });
});

assert.equal(typeof sandbox.AlvidaaNativePlatform, 'function', 'adapter did not attach');
assert.equal(typeof sandbox.AlvidaaFreeMyTV, 'function', 'frontend did not attach');
assert.ok(sandbox.AlvidaaFmtvWallpapers, 'inlined wallpapers must be present');
assert.ok(sandbox.AlvidaaFmtvWallpapers.fjord.indexOf('data:image/jpeg;base64,') === 0);
assert.ok(sandbox.AlvidaaFmtvWallpapers.waves.indexOf('data:image/jpeg;base64,') === 0);
['nebula', 'copper', 'veil', 'ridge'].forEach(id => {
  assert.ok(sandbox.AlvidaaFmtvWallpapers[id] &&
    sandbox.AlvidaaFmtvWallpapers[id].indexOf('data:image/jpeg;base64,') === 0,
    'V4 wallpaper ' + id + ' must be inlined');
});

const stock = sandbox._V_M_.launcher();
assert.equal(stock.route.length, 2, 'other vendor routes must survive');
const component = stock.route[0].component;
assert.equal(typeof component.render, 'function');

function h(tag, data, children) {
  return { tag, data: data || {}, children: children || [] };
}

function makeVm() {
  const calls = { changeSource: [], launchApp: [], refresh: 0, settings: 0 };
  const state = Object.assign({}, component.data.call({}), component.methods);
  state.apps = [
    { appId: 1, appName: 'YouTube', img: '', typeCode: '600002' },
    { appId: 2, appName: 'TV Browser', img: '', typeCode: '600002' }
  ];
  state.sources = [
    { sourceId: 'HDMI1', name: 'HDMI 1', rename: '', icon: 'v-ic-hdmi' },
    { sourceId: 'HDMI2', name: 'HDMI 2', rename: '', icon: 'v-ic-hdmi' }
  ];
  state.status = 'Native · 2 apps · 2 inputs';
  state._platform = {
    changeSource: id => { calls.changeSource.push(id); return 'switched'; },
    launchApp: id => { calls.launchApp.push(id); return 'started'; },
    refresh: () => { calls.refresh++; },
    openSettings: () => { calls.settings++; },
    stop: () => {}
  };
  return { state, calls };
}

function texts(vnode) {
  const out = [];
  (function walk(node) {
    if (!node) return;
    const children = node.children;
    if (typeof children === 'string') { out.push(children); return; }
    if (Array.isArray(children)) children.forEach(c => {
      if (typeof c === 'string') out.push(c); else walk(c);
    });
  })(vnode);
  return out;
}

// 1. Preferences rows are fully Russian, wallpaper and icons rows included.
{
  const { state } = makeVm();
  state.view = 'prefs'; state.zone = 'shelf'; state.index = 0;
  assert.deepEqual(Array.from(state.list()), [
    'Настройки ТВ',
    'Тема: авто',
    'Управление полкой',
    'Порядок на полке',
    'Обои: Нет',
    'О программе и лицензиях',
    'Значки: во всю плитку',
    'Расставить приложения',
    'Свой порядок: выкл',
    'Домашняя полка: избранное',
    'Слайд-шоу: выкл'
  ]);
}

// 2. Theme cycling stays index-based and shows Russian theme names.
{
  const { state } = makeVm();
  state.view = 'prefs'; state.zone = 'shelf'; state.index = 1;
  state.select();
  assert.equal(state.theme, 'dark');
  assert.equal(state.list()[1], 'Тема: тёмная');
}

// 3. Wallpaper row cycles gradients, the inlined static images, then the
//    eight file-backed photos (19 positions, manual cycle keeps them all).
{
  const { state, calls } = makeVm();
  state.view = 'prefs'; state.zone = 'shelf'; state.index = 4;
  const seen = [];
  for (let i = 0; i < 19; i++) { seen.push(state.wallpaper); state.select(); }
  assert.deepEqual(Array.from(seen),
    ['none', 'dusk', 'ocean', 'ember', 'aurora', 'fjord', 'waves',
     'nebula', 'copper', 'veil', 'ridge',
     'night-city', 'lake-sunset', 'harbor-boats', 'mountain-lake',
     'sunset-sail', 'van-gogh-field', 'moonlit-river', 'bogatyri']);
  assert.equal(state.wallpaper, 'none', 'cycle wraps back to none after 19');
  assert.equal(state.list()[4], 'Обои: Нет');
  assert.equal(calls.refresh, 19, 'OK on the wallpaper row still refreshes');
  const last = storageWrites[storageWrites.length - 1];
  assert.equal(last.key, 'alvidaa.freeMyTV');
  assert.equal(last.value.wallpaper, 'none');
  // Selected wallpapers render from inlined data URIs, never file:// URLs.
  state.wallpaper = 'night-city';
  const vnode = component.render.call(state, h);
  assert.match(vnode.children[0].data.style.backgroundImage,
    /^url\("data:image\/jpeg;base64,/, 'selected set paints via data URI');
  assert.ok(vnode.children[0].data.style.backgroundImage.indexOf('file://') < 0,
    'no file:// dependency');
  // Russian labels for the selected set.
  state.wallpaper = 'bogatyri';
  assert.equal(state.list()[4], 'Обои: Богатыри');
}

// 4. Render: Russian tab bar, header, hints, status and date.
{
  const { state } = makeVm();
  state.view = 'home'; state.zone = 'shelf'; state.index = 0;
  state.now = new Date(2026, 10, 28, 21, 30); // Sat Nov 28 2026
  const vnode = component.render.call(state, h);
  const labels = Array.from(vnode.children
    .filter(node => node.data && node.data.attrs && node.data.attrs['aria-label'])
    .map(node => node.data.attrs['aria-label']));
  assert.deepEqual(labels.slice(0, 5),
    ['Домой', 'Все', 'Входы', 'Настройки ТВ', 'Параметры']);
  const all = texts(vnode);
  assert.ok(all.includes('Для вас'), 'header must be Russian');
  assert.ok(all.includes('Сб, 28 ноября 2026'), 'date must be Russian, got: ' +
    all.filter(t => /2026/.test(t)).join(', '));
  assert.ok(all.includes('Ваши приложения. Ваш телевизор. Без лент и рекламы.'));
  assert.ok(all.includes('Нативно · 2 приложения · 2 входа'), 'status must be Russian');
  assert.ok(all.includes('YouTube'), 'app names stay untouched');
  assert.ok(all.includes('HDMI 1'), 'input names stay untouched');
}

// 5. Static image wallpaper paints a data-URI overlay; gradients still work.
{
  const { state } = makeVm();
  state.view = 'home'; state.zone = 'shelf'; state.index = 0;
  state.wallpaper = 'fjord';
  let vnode = component.render.call(state, h);
  const overlay = vnode.children[0].data.style;
  assert.ok(overlay.backgroundImage.indexOf('url("data:image/jpeg;base64,') === 0,
    'fjord must paint the inlined JPEG');
  assert.equal(overlay.pointerEvents, 'none');
  state.wallpaper = 'dusk';
  vnode = component.render.call(state, h);
  assert.match(vnode.children[0].data.style.backgroundImage, /linear-gradient/);
  state.wallpaper = 'none';
  vnode = component.render.call(state, h);
  assert.ok(!vnode.children[0].data.style ||
    !vnode.children[0].data.style.backgroundImage, 'no overlay for "none"');
}

// 6. Reorder status suffix and TTS announcements are Russian.
{
  Object.keys(store).forEach(key => { delete store[key]; }); // fresh-install defaults
  const { state } = makeVm();
  state.view = 'reorder'; state.zone = 'shelf'; state.index = 0; state.moving = true;
  state.status = 'Native · 2 apps · 2 inputs';
  const all = texts(component.render.call(state, h));
  assert.ok(all.includes('Нативно · 2 приложения · 2 входа · ПЕРЕМЕЩЕНИЕ'));
  assert.ok(all.includes('OK — взять или поставить приложение · Влево и Вправо — переместить'));

  ttsEnabled = true;
  spoken.length = 0;
  state.view = 'home'; state.zone = 'top'; state.index = 0; state.moving = false;
  state.announce();
  assert.deepEqual(spoken, ['Домой']);
  state.view = 'prefs'; state.zone = 'shelf'; state.index = 4;
  state.announce();
  assert.deepEqual(spoken, ['Домой', 'Обои: Нет']);
  ttsEnabled = false;
}

// 7. Apps + inputs merge, input dispatch and Down-from-Home are unaffected.
{
  const { state, calls } = makeVm();
  state.view = 'apps'; state.zone = 'shelf'; state.index = 2; state.moving = false;
  assert.equal(state.list().length, 4);
  state.select();
  assert.deepEqual(calls.changeSource, ['HDMI1']);
  state.view = 'home'; state.moving = false;
  assert.equal(state.handleKey(KEYMAP.DOWN), true);
  assert.equal(state.view, 'apps');
}

// 8. About screen and error patterns.
{
  const { translate } = sandbox.AlvidaaFreeMyTVRu;
  assert.equal(translate('Free My TV · native VIDAA port'), 'Free My TV · нативный порт для VIDAA');
  assert.equal(translate('Native · 1 apps · 1 inputs'), 'Нативно · 1 приложение · 1 вход');
  assert.equal(translate('Native · 5 apps · 11 inputs'), 'Нативно · 5 приложений · 11 входов');
  assert.equal(translate('Native · 21 apps · 3 inputs'), 'Нативно · 21 приложение · 3 входа');
  assert.equal(translate('Action failed: boom'), 'Не удалось выполнить: boom');
  assert.equal(translate('Could not save preferences: full'), 'Не удалось сохранить настройки: full');
  assert.equal(translate('✓ YouTube'), '✓ YouTube');
  assert.equal(translate('Icons: full tile'), 'Значки: во всю плитку');
  assert.equal(translate('Icons: normal'), 'Значки: обычные');
}

// 9. Icons preference row: default full tile, toggle persists and survives
//    later saves of other settings.
{
  const { state } = makeVm();
  assert.equal(state.iconsMode, 'full', 'iconsMode defaults to full tile');
  state.view = 'prefs'; state.zone = 'shelf'; state.index = 6;
  state.select();
  assert.equal(state.iconsMode, 'normal');
  assert.equal(state.list()[6], 'Значки: обычные');
  assert.equal(store['alvidaa.freeMyTV'].iconsMode, 'normal');
  state.select();
  assert.equal(state.iconsMode, 'full');
  assert.equal(state.list()[6], 'Значки: во всю плитку');
  // A theme save rewrites the prefs object; iconsMode must be put back.
  state.index = 1;
  const themeBefore = state.theme;
  state.select();
  assert.equal(store['alvidaa.freeMyTV'].iconsMode, 'full', 'theme save must keep iconsMode');
  assert.notEqual(store['alvidaa.freeMyTV'].theme, themeBefore, 'theme still cycles');
  // Existing wallpaper handlers stay on their rows.
  state.index = 4;
  state.select();
  assert.equal(state.wallpaper, 'dusk', 'wallpaper row still cycles at index 4');
}

// 10. Full-tile icons (V5 layout): dimmed cover backdrop + centred contain
//     logo, label only on the focused tile; broken/unprobed icons keep the
//     stock contain layout with a visible label.
{
  assert.ok(sandbox.AlvidaaFreeMyTVTileIcons, 'tile-icons patch must attach');
  const tiles = vnode => vnode.children.filter(node =>
    Array.isArray(node.children) && node.children.length >= 2 &&
    node.children[0].data && node.children[0].data.style &&
    node.children[0].data.style.backgroundImage &&
    node.children[0].data.style.backgroundSize);
  const view = state => {
    state.view = 'apps'; state.zone = 'shelf'; state.index = 0;
    return component.render.call(state, h);
  };
  const pending = [];
  sandbox.Image = class {
    constructor() { pending.push(this); }
    set src(value) { this._src = value; }
    load(w, h2) { this.naturalWidth = w; this.naturalHeight = h2; this.onload(); }
    fail() { this.onerror(); }
  };

  const big = makeVm().state;
  big.iconsMode = 'full';
  big.apps = [
    { appId: 9, appName: 'Focused One', img: 'var/local/storeAppIcon/big.png', typeCode: '600002' },
    { appId: 10, appName: 'Quiet Two', img: 'var/local/storeAppIcon/big2.png', typeCode: '600002' }
  ];
  let nodes = tiles(view(big));
  assert.equal(nodes[0].children.length, 2, 'unprobed icon keeps the stock layout');
  assert.equal(pending.length, 2, 'one probe per icon URL');
  pending[0].load(512, 512);
  pending[1].load(96, 96); // small artwork: still covered (owner decision)
  nodes = tiles(view(big));

  const focused = nodes[0];
  assert.equal(focused.children.length, 3, 'V5 tile = backdrop + logo + label');
  const bg = focused.children[0].data.style;
  assert.equal(bg.backgroundSize, 'cover');
  assert.equal(bg.width, '100%');
  assert.match(bg.backgroundImage, /linear-gradient\(rgba\(8,10,14,\.45\)/, 'dimmed backdrop');
  assert.match(bg.backgroundImage, /big\.png/);
  const logo = focused.children[1].data.style;
  assert.equal(logo.backgroundSize, 'contain', 'logo is never cropped');
  assert.equal(logo.width, '90%');
  assert.match(logo.backgroundImage, /big\.png/);
  const labelOn = focused.children[2].data.style;
  assert.notEqual(labelOn.display, 'none', 'focused tile shows its label');
  assert.match(labelOn.backgroundImage, /linear-gradient/, 'label sits on a scrim');
  assert.equal(labelOn.color, '#fff');

  const quiet = nodes[1];
  assert.equal(quiet.children.length, 3, 'small icons get the same V5 layout');
  assert.equal(quiet.children[2].data.style.display, 'none',
    'unfocused tiles hide the label so it never collides with baked-in artwork text');

  const broken = makeVm().state;
  broken.iconsMode = 'full';
  broken.apps = [{ appId: 11, appName: 'Broken', img: 'var/local/storeAppIcon/broken.png', typeCode: '600002' }];
  tiles(view(broken));
  pending[pending.length - 1].fail();
  nodes = tiles(view(broken));
  assert.equal(nodes[0].children.length, 2, 'failed icon loads keep the stock layout');
  assert.equal(nodes[0].children[0].data.style.backgroundSize, 'contain');
  assert.notEqual(nodes[0].children[1].data.style.display, 'none',
    'stock layout keeps the label visible');

  const off = makeVm().state;
  off.iconsMode = 'normal';
  off.apps = [{ appId: 12, appName: 'Plain', img: 'var/local/storeAppIcon/big.png', typeCode: '600002' }];
  nodes = tiles(view(off));
  assert.equal(nodes[0].children.length, 2, 'normal mode never rebuilds tiles');
  assert.equal(nodes[0].children[0].data.style.backgroundSize, 'contain');

  delete sandbox.Image;
}

// 11. Manual apps order: reorder UX over all apps, applied to All apps,
//     persisted, resettable; shelf reorder keeps its own scope.
{
  Object.keys(store).forEach(key => { delete store[key]; });
  const { state } = makeVm();
  state.apps = [
    { appId: 'a1', appName: 'Alpha', img: '', typeCode: '600002' },
    { appId: 'b2', appName: 'Beta', img: '', typeCode: '600002' },
    { appId: 'c3', appName: 'Gamma', img: '', typeCode: '600002' }
  ];
  state.sources = [];
  state.view = 'prefs'; state.zone = 'shelf'; state.index = 7;
  assert.equal(state.list()[7], 'Расставить приложения');
  state.select();
  assert.equal(state.view, 'reorder');
  assert.equal(state.reorderScope, 'apps');
  assert.deepEqual(Array.from(state.list().map(a => a.appName)), ['Alpha', 'Beta', 'Gamma']);
  state.index = 0;
  state.handleKey(KEYMAP.ENTER); // pick up (delegated to the stock reorder toggle)
  assert.equal(state.moving, true);
  state.handleKey(KEYMAP.RIGHT);
  state.handleKey(KEYMAP.RIGHT);
  assert.equal(state.index, 2);
  assert.deepEqual(Array.from(state.appsOrder), ['b2', 'c3', 'a1']);
  state.handleKey(KEYMAP.ENTER); // drop
  assert.equal(state.moving, false);
  assert.deepEqual(Array.from(store['alvidaa.freeMyTV'].appsOrder), ['b2', 'c3', 'a1']);
  // All apps applies the order; merged inputs stay at the end.
  state.sources = [{ sourceId: 'HDMI1', name: 'HDMI 1', rename: '', icon: 'v-ic-hdmi' }];
  state.view = 'apps'; state.index = 0; state.moving = false;
  assert.deepEqual(Array.from(state.list().map(it => typeof it === 'string' ? it : it.appName)),
    ['Beta', 'Gamma', 'Alpha', 'HDMI 1']);
  // A theme save must not erase the custom order.
  state.view = 'prefs'; state.index = 1;
  state.select();
  assert.deepEqual(Array.from(store['alvidaa.freeMyTV'].appsOrder), ['b2', 'c3', 'a1']);
  assert.equal(state.list()[8], 'Свой порядок: вкл · OK — сброс');
  // Reset restores the vendor order.
  state.index = 8;
  state.select();
  assert.equal(state.appsOrder, null);
  assert.equal(state.list()[8], 'Свой порядок: выкл');
  state.view = 'apps';
  assert.deepEqual(Array.from(state.list().map(it => typeof it === 'string' ? it : it.appName)),
    ['Alpha', 'Beta', 'Gamma', 'HDMI 1']);
  // Reorder shelf keeps editing favorites, scope does not leak.
  state.view = 'prefs'; state.index = 3;
  state.select();
  assert.equal(state.view, 'reorder');
  assert.equal(state.reorderScope, 'shelf');
}

// 12. Recent shelf: launches from Free My TV are stamped strictly
//     newest-first, the dock shows them first and pads from favorites.
{
  Object.keys(store).forEach(key => { delete store[key]; });
  const { state } = makeVm();
  state.apps = [
    { appId: 'a1', appName: 'Alpha', img: '', typeCode: '600002' },
    { appId: 'b2', appName: 'Beta', img: '', typeCode: '600002' },
    { appId: 'c3', appName: 'Gamma', img: '', typeCode: '600002' }
  ];
  state.sources = [];
  state.view = 'apps'; state.zone = 'shelf'; state.moving = false;
  state.index = 2; state.select(); // launch Gamma
  state.index = 0; state.select(); // launch Alpha (same millisecond tolerated)
  const launches = store['alvidaa.freeMyTV'].launches;
  assert.ok(launches.c3 > 0, 'launch stamped');
  assert.ok(launches.a1 > launches.c3, 'newest stamp wins even within one ms');
  // Inputs are not recorded as launches.
  state.sources = [{ sourceId: 'HDMI1', name: 'HDMI 1', rename: '', icon: 'v-ic-hdmi' }];
  state.index = 3; state.select();
  assert.deepEqual(Array.from(Object.keys(store['alvidaa.freeMyTV'].launches)).sort(), ['a1', 'c3']);
  // Switch the dock to recent.
  state.view = 'prefs'; state.index = 9;
  state.select();
  assert.equal(state.shelfMode, 'recent');
  assert.equal(state.list()[9], 'Домашняя полка: недавние');
  state.view = 'home'; state.index = 0;
  assert.deepEqual(Array.from(state.list().map(a => a.appName)), ['Alpha', 'Gamma', 'Beta'],
    'recent first, then padding from the default shelf');
  // The mode survives a reload (fresh data() from the same store).
  const fresh = makeVm().state;
  assert.equal(fresh.shelfMode, 'recent');
  assert.equal(fresh.appsOrder, null);
}

// 13. Glass menu buttons: tabs and menu rows become dark translucent glass,
//     focus keeps its high-contrast look, app tiles are untouched.
{
  const { GLASS_BG, FOCUS_SHADOW } = sandbox.AlvidaaFreeMyTVGlass;
  const { state } = makeVm();
  state.view = 'home'; state.zone = 'top'; state.index = 2; state.moving = false;
  let vnode = component.render.call(state, h);
  const tabs = vnode.children.filter(node =>
    node.data && node.data.attrs && node.data.attrs.role === 'button' &&
    node.data.style && node.data.style.top === '172px');
  assert.equal(tabs.length, 5, 'five tab buttons');
  tabs.forEach((tab, i) => {
    const style = tab.data.style;
    if (i === 2) {
      assert.equal(style.backgroundColor, '#F5F5F7', 'focused tab keeps the stock contrast');
      assert.equal(style.boxShadow, FOCUS_SHADOW, 'focused tab gains a glow');
    } else {
      assert.equal(style.backgroundColor, GLASS_BG, 'unfocused tab is glass');
      assert.equal(style.color, '#F5F5F7');
      assert.match(style.backgroundImage, /linear-gradient/);
      assert.match(style.border, /rgba\(255,255,255,\.16\)/);
      assert.ok(style.boxShadow, 'static shadow');
    }
  });

  state.view = 'prefs'; state.zone = 'shelf'; state.index = 0;
  vnode = component.render.call(state, h);
  const rows = vnode.children.filter(node =>
    node.data && node.data.attrs && node.data.attrs.role === 'button' &&
    node.data.style && node.data.style.width === '1000px');
  assert.equal(rows.length, 6, 'first prefs page has six menu rows');
  assert.equal(rows[0].data.style.backgroundColor, '#F5F5F7',
    'focused prefs row keeps the stock contrast');
  assert.equal(rows[0].data.style.boxShadow, FOCUS_SHADOW);
  assert.equal(rows[1].data.style.backgroundColor, GLASS_BG, 'unfocused prefs row is glass');
  assert.match(rows[1].data.style.backgroundImage, /linear-gradient/);

  // App tiles keep their own styling (colour accents / cover icons).
  state.view = 'apps'; state.zone = 'shelf'; state.index = 0; state.iconsMode = 'normal';
  vnode = component.render.call(state, h);
  const tileNode = vnode.children.filter(node =>
    node.data && node.data.attrs && node.data.attrs.role === 'button' &&
    node.data.style && node.data.style.top === '370px')[0];
  assert.ok(tileNode, 'app tile present');
  assert.notEqual(tileNode.data.style.backgroundColor, GLASS_BG,
    'app tiles are not glassed');
}

// 14. Preferences paging: focus past row 5 renders its own page, rows keep
//     geometry and focus styling, short last page drops leftovers, page
//     indicator appears only when needed.
{
  const rows = vnode => vnode.children.filter(node =>
    node && node.data && node.data.attrs && node.data.attrs.role === 'button' &&
    node.data.style && node.data.style.width === '1000px');
  Object.keys(store).forEach(key => { delete store[key]; }); // fresh defaults
  const { state } = makeVm();
  state.view = 'prefs'; state.zone = 'shelf'; state.moving = false;

  state.index = 4;
  let vnode = component.render.call(state, h);
  let labels = rows(vnode).map(n => n.data.attrs['aria-label']);
  assert.equal(rows(vnode).length, 6, 'page 1 shows six rows');
  assert.equal(labels[4], 'Обои: Нет');
  assert.equal(rows(vnode)[4].data.style.border.indexOf('#79a9ff') >= 0, true,
    'focus ring on row 5 of page 1');
  assert.ok(!texts(vnode).includes('1/2') && !texts(vnode).includes('2/2') ||
    texts(vnode).some(t => t === '1/2'), 'indicator reflects page 1');

  // Walk focus down to row 11 (index 10): every step must keep the focused
  // row visible — this is what was broken on TV.
  for (let i = 5; i <= 10; i++) {
    assert.equal(state.handleKey(KEYMAP.DOWN), true);
    assert.equal(state.index, i);
    vnode = component.render.call(state, h);
    const focused = rows(vnode).filter(n =>
      n.data.style.border.indexOf('#79a9ff') >= 0);
    assert.equal(focused.length, 1, 'exactly one focused row at index ' + i);
    assert.equal(focused[0].data.attrs['aria-label'], state.list()[i],
      'focused row is the row under the cursor');
  }
  labels = rows(vnode).map(n => n.data.attrs['aria-label']);
  assert.deepEqual(Array.from(labels), [
    'Значки: во всю плитку',
    'Расставить приложения',
    'Свой порядок: выкл',
    'Домашняя полка: избранное',
    'Слайд-шоу: выкл'
  ], 'page 2 renders rows 7-11');
  assert.equal(rows(vnode).length, 5, 'short last page drops leftover rows');
  assert.equal(rows(vnode)[0].data.style.top, '340px', 'page 2 reuses row geometry');
  assert.ok(texts(vnode).includes('2/2'), 'page indicator shows 2/2');

  // Row 7-10 actions work from page 2: toggle icons mode right there.
  state.index = 6;
  vnode = component.render.call(state, h);
  state.select();
  assert.equal(state.iconsMode, 'normal', 'icons toggle reachable on page 2');
  assert.equal(state.list()[6], 'Значки: обычные');

  // Back up to page 1.
  for (let i = 9; i >= 0; i--) assert.equal(state.handleKey(KEYMAP.UP), true) || true;
  assert.equal(state.zone, 'top', 'UP from the first row returns to the tab bar');
  state.index = 0; state.zone = 'shelf';
  vnode = component.render.call(state, h);
  assert.equal(rows(vnode).length, 6, 'back on page 1');
  assert.ok(texts(vnode).includes('1/2'));
}

// 15. Slideshow on the 8-file set: default off, explicit toggle, one
//     interval with fade, probe-and-skip on file errors, editing/launch/
//     lifecycle stop, no timer leaks, persistence.
{
  Object.keys(store).forEach(key => { delete store[key]; });
  Object.keys(sandbox.AlvidaaFreeMyTVSlideshow.failedFiles).forEach(key => {
    delete sandbox.AlvidaaFreeMyTVSlideshow.failedFiles[key];
  });
  const timers = new Map();
  let timerId = 0;
  const realSet = sandbox.setTimeout, realClear = sandbox.clearTimeout;
  sandbox.setTimeout = (fn, ms) => {
    const id = ++timerId;
    timers.set(id, { ms, fn: () => { timers.delete(id); fn(); } });
    return id;
  };
  sandbox.clearTimeout = id => { timers.delete(id); };
  const probed = [];
  let harborUri = null;
  sandbox.Image = class {
    set src(value) {
      probed.push(value);
      if (value === harborUri) this.onerror(); else this.onload();
    }
  };
  const KEY = 'alvidaa.freeMyTV';
  const FILES = ['night-city', 'lake-sunset', 'harbor-boats', 'mountain-lake',
    'sunset-sail', 'van-gogh-field', 'moonlit-river', 'bogatyri'];

  const { state } = makeVm();
  assert.equal(state.slideshow, 'off', 'slideshow defaults to off');
  state.view = 'prefs'; state.zone = 'shelf'; state.moving = false;
  assert.equal(state.list()[10], 'Слайд-шоу: выкл');
  state._slideStart();
  assert.equal(timers.size, 0, 'off: no timer is ever scheduled');

  // Toggle on: one 10-minute cycle timer; the slideshow cycle is the 8 files.
  state.wallpaper = 'aurora'; // not in the file set: first candidate is file 1
  state.index = 10;
  state.select();
  assert.equal(state.slideshow, '10min');
  assert.equal(state.list()[10], 'Слайд-шоу: 10 минут');
  assert.equal(store[KEY].slideshow, '10min');
  assert.equal(timers.size, 1, 'exactly one cycle timer');
  const cycle = Array.from(timers.values())[0];
  assert.equal(cycle.ms, 10 * 60 * 1000);
  assert.equal(probed.length, 1, 'one next-image decode per cycle');
  assert.match(probed[0], /^data:image\/jpeg;base64,/, 'slideshow probes the inlined JPEG');
  assert.equal(probed[0], sandbox.AlvidaaFmtvWallpapers['night-city'],
    'the first candidate is the first selected photo');
  harborUri = sandbox.AlvidaaFmtvWallpapers['harbor-boats'];

  // One interval: probe -> fade out -> swap -> fade in -> save -> reschedule.
  state.view = 'home'; state.zone = 'shelf'; state.index = 0;
  state.wallpaper = 'fjord';
  cycle.fn();
  assert.equal(state.fadeOut, true, 'fade starts after a successful probe');
  assert.equal(probed.length, 1, 'the preloaded candidate is not probed twice');
  assert.equal(timers.size, 1, 'only the fade timer is pending');
  const fade = Array.from(timers.values())[0];
  assert.equal(fade.ms, 400);
  let vnode = component.render.call(state, h);
  let overlay = vnode.children.filter(n => n.data && n.data.style &&
    n.data.style.transition === 'opacity .4s ease')[0];
  assert.ok(overlay, 'overlay carries the fade transition');
  assert.equal(overlay.data.style.opacity, '0');
  fade.fn();
  assert.equal(state.wallpaper, 'night-city', 'advanced into the file set');
  assert.equal(store[KEY].wallpaper, 'night-city', 'auto-advance persists');
  assert.equal(state.fadeOut, false);
  assert.equal(timers.size, 1, 'exactly one timer after a full cycle (no leak)');
  assert.equal(probed.length, 2, 'one decode for the new next image');
  assert.equal(probed[1], sandbox.AlvidaaFmtvWallpapers['lake-sunset']);

  // File error: the failing file is skipped, the screen never fades to black.
  state.wallpaper = 'lake-sunset';
  Array.from(timers.values())[0].fn(); // tick: harbor-boats fails, must skip
  assert.equal(state.fadeOut, true, 'fade starts only for the good candidate');
  assert.ok(probed.indexOf(harborUri) >= 0, 'the failing image was probed');
  Array.from(timers.values())[0].fn(); // fade completes on mountain-lake
  assert.equal(state.wallpaper, 'mountain-lake', 'failing file is skipped');
  assert.equal(store[KEY].wallpaper, 'mountain-lake');
  // The failed file stays skipped for the session (no repeated decodes).
  const harborProbes = probed.filter(u => u === harborUri).length;
  state.wallpaper = 'lake-sunset';
  Array.from(timers.values())[0].fn();
  assert.equal(probed.filter(u => u === harborUri).length, harborProbes,
    'cached failure: the bad image is not decoded again');
  Array.from(timers.values())[0].fn();
  assert.equal(state.wallpaper, 'mountain-lake');

  // Editing screens skip the cycle without touching the wallpaper.
  state.view = 'prefs'; state.moving = false;
  Array.from(timers.values())[0].fn();
  assert.equal(state.wallpaper, 'mountain-lake', 'no wallpaper change while editing');
  assert.equal(timers.size, 1, 'cycle rescheduled after a skipped tick');

  // App launch stops the timer; nothing keeps running in the background.
  state.view = 'apps'; state.zone = 'shelf'; state.index = 0; state.moving = false;
  state.apps = [{ appId: 'a1', appName: 'Alpha', img: '', typeCode: '600002' }];
  state.sources = [];
  state.select();
  assert.equal(timers.size, 0, 'launch stops the slideshow');
  assert.equal(state.slideshow, '10min', 'setting itself is kept');

  // Manual wallpaper OK restarts the countdown.
  state._slideStart();
  assert.equal(timers.size, 1);
  state.view = 'prefs'; state.index = 4;
  state.select();
  assert.equal(timers.size, 1, 'manual OK resets to exactly one fresh timer');
  assert.equal(Array.from(timers.values())[0].ms, 10 * 60 * 1000);

  // deactivated / beforeDestroy clear everything.
  state.view = 'home';
  component.deactivated.call(state);
  assert.equal(timers.size, 0, 'deactivated clears all timers');
  state._slideStart();
  component.beforeDestroy.call(state);
  assert.equal(timers.size, 0, 'beforeDestroy clears all timers');

  // Toggle off clears the timer and persists.
  state.view = 'prefs'; state.zone = 'shelf'; state.index = 10;
  state._slideStart();
  state.select();
  assert.equal(state.slideshow, 'off');
  assert.equal(store[KEY].slideshow, 'off');
  assert.equal(timers.size, 0, 'off clears the timer');

  // Neighbouring fields survive slideshow saves.
  state.index = 1;
  state.select();
  assert.equal(store[KEY].slideshow, 'off');
  assert.ok('wallpaper' in store[KEY]);

  sandbox.setTimeout = realSet;
  sandbox.clearTimeout = realClear;
  delete sandbox.Image;
}

// 16. Selected-set integrity: every bundled data URI decodes back to the
//     EXACT original bytes (sha256 per the manifest), and nothing in the
//     bundle references file:// wallpaper paths.
{
  const fs = require('node:fs');
  const crypto = require('node:crypto');
  const path = require('node:path');
  const manifest = JSON.parse(fs.readFileSync(
    path.join(__dirname, 'out/wallpapers-selected/manifest.json'), 'utf8'));
  assert.equal(manifest.files.length, 8);
  manifest.files.forEach(entry => {
    const uri = sandbox.AlvidaaFmtvWallpapers[entry.id];
    assert.ok(uri && uri.indexOf('data:image/jpeg;base64,') === 0,
      entry.id + ' must be inlined');
    const decoded = Buffer.from(uri.slice('data:image/jpeg;base64,'.length), 'base64');
    const sha = crypto.createHash('sha256').update(decoded).digest('hex');
    assert.equal(sha, entry.sha256, entry.id + ': base64 must restore the original bytes');
    assert.equal(decoded.length, entry.bytes, entry.id + ': byte length restored');
  });
  const all = Object.values(sandbox.AlvidaaFmtvWallpapers).join('\n');
  assert.ok(all.indexOf('file://') < 0, 'no file:// wallpaper URLs remain');
}

console.log('free-my-tv-75u8qtuk-ru.test.cjs: V5.3.2 locale + 19 wallpapers + tile icons + app order + glass + prefs paging + inlined slideshow smoke OK');
