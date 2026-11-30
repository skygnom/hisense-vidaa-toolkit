#!/usr/bin/env node
/* Build the Russian 75U8QTUK Free My TV native Home candidate.
 *
 * Reads the vendor stock launcher and the shared frontend parts from the
 * read-only alvidaa checkout, appends the static-wallpaper and Russian-locale
 * patches from this directory, and writes one self-contained bundle.
 * Nothing vendor-derived leaves this private scratch directory: output is
 * restricted to this directory or /tmp, mode 0600.
 *
 * Usage:
 *   node build-native-75u8qtuk-ru.cjs [stock.js] [output.js] [expected-sha256]
 * The caller supplies their own stock app.js; output defaults to ./out/native-candidate-75u8qtuk-ru.js.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const HERE = __dirname;
const SRC = path.join(HERE, 'shared');
const SELECTED_DIR = path.join(HERE, 'out', 'wallpapers-selected');
const SELECTED_MANIFEST = path.join(SELECTED_DIR, 'manifest.json');
const STOCK_DEFAULT = process.env.HISENSE_STOCK_APP_JS || '';

// Known-good stock revisions. Q0924 is the local candidate base; Q0813 is the
// revision pinned by the upstream build-native-75u8qtuk.cjs.
const KNOWN_STOCK_HASHES = {
  'fbffe7293c5d4f118ab5c359da3769b891754cb96d83f6d6dc548791a8920f5e': 'Q0924 (local 50u7dse copy)',
  '380d337ecbfa08487768b18cb8342630db1c2880c6e6c14811e6f7d1c72f2c8f': 'Q0813 (upstream pin)'
};

const SRC_PARTS = [
  'native-platform-75u8qtuk.js',
  'free-my-tv-native.js',
  'free-my-tv-native-75u8qtuk.js'
];
const LOCAL_PARTS = [
  'free-my-tv-75u8qtuk-wallpapers.js',
  'free-my-tv-75u8qtuk-tileicons.js',
  'free-my-tv-75u8qtuk-apporder.js',
  'free-my-tv-75u8qtuk-prefspages.js',
  'free-my-tv-75u8qtuk-slideshow.js',
  'free-my-tv-75u8qtuk-glass.js',
  // The Russian locale loads after every patch that adds visible strings.
  'free-my-tv-75u8qtuk-ru.js',
  // native-entry.js comes from the source tree but must run last.
];
// Parked, NOT in the build: free-my-tv-75u8qtuk-hideapps.js (hide-apps
// checklist) and free-my-tv-75u8qtuk-yamusic.js (one-shot installApp row) —
// both excluded by the owner's request; enable via LOCAL_PARTS if asked.

function hash(buffer) {
  return require('node:crypto').createHash('sha256').update(buffer).digest('hex');
}

function wallpaperGlobal() {
  const wallpaper = require(path.join(SRC, 'wallpaper.cjs'));
  const bundle = wallpaper.bundle();
  const extraPath = path.join(HERE, 'out/wallpapers-v4/wallpapers-v4.json');
  const extra = fs.existsSync(extraPath) ? JSON.parse(fs.readFileSync(extraPath, 'utf8')) : {};
  const items = Object.assign({}, bundle.items, extra);
  // Owner-selected 8: inline the ORIGINAL bytes, verifying each file against
  // the manifest first — the build fails loudly on any byte drift.
  const manifest = JSON.parse(fs.readFileSync(SELECTED_MANIFEST, 'utf8'));
  for (const entry of manifest.files) {
    const bytes = fs.readFileSync(path.join(SELECTED_DIR, entry.name));
    const sha = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
    assert.equal(sha, entry.sha256, 'selected wallpaper drifted: ' + entry.name);
    assert.equal(bytes.length, entry.bytes, 'selected wallpaper size drifted: ' + entry.name);
    items[entry.id] = 'data:image/jpeg;base64,' + bytes.toString('base64');
  }
  return 'self.AlvidaaFmtvWallpapers=' + JSON.stringify(items) + ';';
}

// Ordered sources of the appended bundle, shared with the smoke test.
function sources() {
  const list = SRC_PARTS.map(file => ({
    name: file, code: fs.readFileSync(path.join(SRC, file), 'utf8')
  }));
  list.push({ name: 'AlvidaaFmtvWallpapers (inlined data URIs)', code: wallpaperGlobal() });
  LOCAL_PARTS.forEach(file => list.push({
    name: file, code: fs.readFileSync(path.join(HERE, file), 'utf8')
  }));
  list.push({
    name: 'native-entry.js',
    code: fs.readFileSync(path.join(SRC, 'native-entry.js'), 'utf8')
  });
  return list;
}

function build(stockFile, output, expect) {
  const stock = fs.readFileSync(stockFile);
  const actual = hash(stock);
  if (expect) {
    assert.equal(actual, expect, 'stock launcher hash does not match the requested pin');
  } else {
    assert.ok(KNOWN_STOCK_HASHES[actual],
      'unknown stock launcher revision: sha256 ' + actual +
      ' (pass it explicitly as the third argument to build anyway)');
  }
  const license = fs.readFileSync(path.join(SRC, 'third-party/free-my-tv/LICENSE'), 'utf8');
  const candidate = '/* ALVIDAA_FREE_MY_TV_NATIVE_75U8QTUK_RU_V5_3_2\n' + license + '\n*/\n' +
    stock + '\n;\n' + sources().map(part => part.code).join('\n;\n');
  new vm.Script(candidate, { filename: 'native-candidate-75u8qtuk-ru.js' });
  if (output) {
    const target = path.resolve(output);
    const privateRoot = path.resolve(HERE) + path.sep;
    assert.ok(target.startsWith(privateRoot) || target.startsWith('/tmp/'),
      'vendor-containing output must stay private (this directory or /tmp)');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, candidate, { mode: 0o600 });
    fs.chmodSync(target, 0o600);
  }
  return candidate;
}

if (require.main === module) {
  const [stock, output, expect] = process.argv.slice(2);
  const stockFile = stock || STOCK_DEFAULT;
  if (!stockFile) {
    throw new Error('Pass your stock app.js as the first argument or set HISENSE_STOCK_APP_JS');
  }
  const target = output || path.join(HERE, 'out/native-candidate-75u8qtuk-ru.js');
  const candidate = build(stockFile, target, expect || undefined);
  const buf = Buffer.from(candidate);
  console.log('Built Russian 75U8QTUK native candidate: ' + buf.length +
    ' bytes; sha256 ' + hash(buf));
  console.log('Stock revision: ' + (KNOWN_STOCK_HASHES[hash(fs.readFileSync(stockFile))] || expect));
  console.log('Output: ' + target);
}

module.exports = { build, sources, KNOWN_STOCK_HASHES, STOCK_DEFAULT, SRC };
