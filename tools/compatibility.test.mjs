import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { applyPatches, compileGroups } from './compatibility.mjs';
import { createSaveSupport } from './save-support.mjs';

const [patch, css] = await Promise.all(
  ['./homepage.patch', '../skills.css'].map(path => readFile(new URL(path, import.meta.url), 'utf8')),
);
const groups = compileGroups(patch, css, createSaveSupport.toString());
const fragments = patch.split(/^@@ .* @@\n/m).slice(1).map(hunk => hunk.split('\n')
  .filter(line => line.startsWith(' ') || line.startsWith('-'))
  .map(line => `${line.slice(1)}\n`).join(''));
fragments.splice(8, 0, `function storeSave(){
  try{localStorage.setItem(STORE,JSON.stringify(save));storageIssue=false;}
  catch{storageIssue=true;}
`);
// The close brace of storeSave is already in the following fragment.
const homepage = fragments.join('');

test('styles can change without disabling gameplay', () => {
  const updated = homepage.replace(/@media[^\n]*\n/, '@media (max-width: 361px) {}\n\n');
  const { html, unavailable } = applyPatches(updated, groups);

  assert.deepEqual(unavailable, []);
  assert.match(html, /@media \(max-width: 361px\) \{\}/);
  assert.match(html, /id="skillButton"/);
  assert.match(html, /id="packOverviewView"/);
  assert.match(html, /id="shelfRefresh"/);
});

test('market drift leaves open-pack enhancements and restore UI active', () => {
  const updated = homepage.replace('const slot=slotKey(now);', 'const slot=upstreamSlot(now);');
  const { html, enabled, unavailable } = applyPatches(updated, groups);

  assert.deepEqual(enabled, { skills: true, packs: true, market: false, merge: false });
  assert.match(unavailable.find(result => result.id === 'market')?.reason ?? '', /marketState/);
  assert.match(html, /id="saveButton"/);
  assert.match(html, /id="packOverviewView"/);
  assert.match(html, /const slot=upstreamSlot\(now\);/);
  assert.doesNotMatch(html, /id="shelfRefresh"|function updateMarketReserves/);
});

test('ambiguous open-pack logic preserves the complete original pack group', () => {
  const portrait = fragments.find(fragment => fragment.includes('function portrait(canvas,p)'));
  const updated = homepage.replace(portrait, portrait + portrait);
  const { html, enabled } = applyPatches(updated, groups);

  assert.deepEqual(enabled, { skills: true, packs: false, market: true, merge: true });
  assert.match(html, /id="shelfRefresh"/);
  assert.doesNotMatch(html, /id="packOverviewView"|const packExp=/);
});

test('both known returning-player variants can load, while an unknown save mutation falls back untouched', () => {
  const older = homepage.replace("    hadArchiveSave=typeof raw==='object'&&!Array.isArray(raw);\n", '');
  assert.deepEqual(applyPatches(older, groups).unavailable, []);

  const unknown = homepage.replace('if(!raw)return fresh;', 'if(!raw)return newSave();');
  const result = applyPatches(unknown, groups);
  assert.equal(result.enabled.skills, false);
  assert.equal(result.html, unknown);
});

const gameKey = 'human-archive-pixel-2';
function sampleStorage(raw) {
  const entries = new Map([[gameKey, JSON.stringify(raw)]]);
  return {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  };
}

test('an original-game save keeps new cards and recovers plugin skills captured before fallback', () => {
  const skills = { ranks: { study: 3, salvage: 1 }, chestProgress: 4 };
  const shelfReserve = { ready: 1, nextAt: 1000 };
  const storage = sampleStorage({ keys: [], skills, market: { baseAt: 10, shelfReserve } });
  createSaveSupport(storage).capture();

  const original = { keys: ['8637:300'], level: { lv: 15 }, market: { baseAt: 10 } };
  storage.setItem(gameKey, JSON.stringify(original));

  assert.deepEqual(JSON.parse(createSaveSupport(storage).exportText()), {
    ...original, skills, market: { baseAt: 10, shelfReserve },
  });
  assert.deepEqual(JSON.parse(storage.getItem(gameKey)), original);
});

test('an original-game claim invalidates the old reserve and a new import replaces old skills', () => {
  const storage = sampleStorage({
    skills: { ranks: { study: 3 } }, market: { baseAt: 10, baseReserve: { ready: 2, nextAt: 0 } },
  });
  const saves = createSaveSupport(storage);
  saves.capture();

  const updated = { market: { baseAt: 11 } };
  storage.setItem(gameKey, JSON.stringify(updated));
  assert.deepEqual(JSON.parse(saves.exportText()).market, updated.market);

  const imported = { skills: { ranks: {}, chestProgress: 0 }, market: null };
  storage.setItem(gameKey, JSON.stringify(imported));
  saves.remember(imported);
  assert.deepEqual(saves.restore({ market: null }), imported);
});
