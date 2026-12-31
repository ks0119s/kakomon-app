// アプリ全体の状態と、GitHub とのやりとり
import { GitHub, b64FromBytes } from './gh.js';
import { Store, STORE_KEYS } from './store.js';
import { buildCatalog, normalizeField } from './catalog.js';
import { KT_SPEC, KEY_PATH } from './kyotsu.js';
import { $ } from './ui.js';

export const S = { cfg: {}, gh: null, store: null, kt: null, keys: null, keysError: '', files: [], cat: null, fields: {}, analysis: { byQ: new Map(), byUid: new Map(), all: [], names: {}, groups: [], ver: 0 }, rerender: () => {} };
const FIELDS_PATH = 'kakomon-data/fields.json';

const CFG = 'kk-cfg';
const TREE = 'kk-tree';
const BLOBS = 'kk-blobs'; // ファイルの中身のキャッシュ

// 一橋大の制限時間を初期値にしている（設定で変更可）
export const DEFAULT_LIMITS = { 英語: 120, 数学: 120, 国語: 100, 日本史: 120, 世界史: 120, 地理: 120 };

export function loadCfg() {
  let c = {};
  try { c = JSON.parse(localStorage.getItem(CFG)) || {}; } catch { /* ignore */ }
  S.cfg = {
    repo: 'ks0119s/b4-kakomon', branch: 'main', token: '', apiKey: '', model: 'claude-sonnet-5-5',
    mainUniv: '一橋大', examDate: '2027-02-25', limits: { ...DEFAULT_LIMITS }, ...c,
  };
  S.cfg.limits = { ...DEFAULT_LIMITS, ...(c.limits || {}) };
}
export function saveCfg() {
  try { localStorage.setItem(CFG, JSON.stringify(S.cfg)); } catch { /* ignore */ }
}
// この端末に置いた記録とファイル一覧を消す（別のリポジトリにつなぎ直すとき・ログアウトのとき）
export function clearLocalData() {
  for (const k of [...STORE_KEYS, TREE]) { try { localStorage.removeItem(k); } catch { /* ignore */ } }
}
export async function clearBlobCache() {
  try { await caches.delete(BLOBS); } catch { /* 使えない環境 */ }
}
export const limitFor = subject => +S.cfg.limits[subject] || 90;

export function connect() {
  S.store?.dispose();
  S.kt?.dispose();
  S.gh = new GitHub(S.cfg);
  S.keys = null;
  S.keysError = '';
  S.store = new Store(S.gh, syncState);
  S.kt = new Store(S.gh, syncState, KT_SPEC); // 共通テストの記録
  S.store.onAuthError = S.kt.onAuthError = () => { if (!S.authError) { S.authError = true; location.hash = '#/setup'; } };
  try { S.files = JSON.parse(localStorage.getItem(TREE)) || []; } catch { S.files = []; }
  rebuild();
  syncState();
}

export function rebuild() {
  S.cat = buildCatalog(S.files, S.cfg.mainUniv);
  try { localStorage.setItem(TREE, JSON.stringify(S.files)); } catch { /* ignore */ }
}

export async function refresh() {
  showSync('loading');
  try {
    // 一覧と記録は互いに待たなくてよい
    const [files] = await Promise.all([S.gh.tree(), S.store.pull(), S.kt.pull().catch(e => S.kt.setState('error', e))]);
    S.files = files;
    rebuild();
    // 正解表は分析データを待たずに画面へ出す
    await Promise.all([loadFields(), loadAnalysis(), loadKeys().then(() => S.rerender())]);
    S.rerender();
    syncState();
  } catch (e) {
    showSync('error', e);
    if (e.status === 401 && !S.authError) { S.authError = true; location.hash = '#/setup'; }
    throw e;
  }
}

// 共通テストの正解表。通信の一時的な失敗は2回までやり直す。
// それでも読めないときは、前に読めた分を残し、理由を keysError に入れる（画面に出す）
export async function loadKeys() {
  const f = fileAt(KEY_PATH);
  if (!f) { S.keys = S.files.length ? {} : null; return; }
  for (let i = 1; ; i++) {
    try {
      S.keys = JSON.parse(await getText(f)).keys || {};
      S.keysError = '';
      return;
    } catch (e) {
      if (i >= 3) { S.keysError = String(e.message || e); return; }
      await new Promise(r => setTimeout(r, 1000 * i));
    }
  }
}

// Claude が分類した出題分野（kakomon-data/fields.json）。{ "大学|科目|年度": ["整数", …] }
export async function loadFields() {
  const f = fileAt(FIELDS_PATH);
  if (!f) { S.fields = {}; return; }
  try {
    const raw = JSON.parse(await getText(f));
    const out = {};
    for (const [k, v] of Object.entries(raw)) if (Array.isArray(v)) out[k] = v.map(normalizeField);
    S.fields = out;
  } catch { S.fields = {}; }
}


// 大学ごとに項目名が少し違う data.json（例：東京大は「決め手」「きっかけ→最初の一手」「答え」）を、一橋大の形にそろえる
function fillAnalysisKeys(v) {
  const o = { ...v };
  if (!o.最初の一手 && o['きっかけ→最初の一手']) o.最初の一手 = o['きっかけ→最初の一手'];
  if (!o.本質文 && o.決め手) o.本質文 = o.決め手;
  if (!o.答形 && o.答え) o.答形 = /証明|示せ/.test(o.答え) ? '証明' : '値';
  return o;
}

// Claude が作った問題分析（<大学>/<科目>/分析データ/ の data.json・類題カード.json・本質分類.md）。
// data.json：1問ごとの 分野・本質（主・副）・本質文・最初の一手・題材タグ・決め手タグ など
// 類題カード.json：構造・設定・特徴A〜D・検索語・一般化・指標（手止まり・計算量など）と、類題の組
export async function loadAnalysis() {
  const sources = [];
  let essText = '';
  for (const f of S.files.filter(x => /\/分析データ\/data\.json$/.test(x.path))) {
    const dir = f.path.slice(0, f.path.lastIndexOf('/'));
    const [univ, subject] = f.path.split('/');
    try {
      const data = JSON.parse(await getText(f));
      let cards = { problems: {}, 組: [] };
      const cf = fileAt(`${dir}/類題カード.json`);
      if (cf) { try { cards = JSON.parse(await getText(cf)); } catch { /* 壊れていれば無視 */ } }
      sources.push({ univ, subject, data, cards });
      const cls = fileAt(`${dir}/本質分類.md`);
      if (cls) essText += '\n' + await getText(cls);
    } catch { /* 読めなければ無視 */ }
  }
  S.analysis = buildAnalysis(sources, essNames(essText));
  import('./analysis.js').then(m => m.warmIndex()).catch(() => {});
}

// 本質分類.md の表（| S01 | 名前 | 説明 |）から、記号→名前・説明
function essNames(text) {
  const names = {};
  for (const line of String(text).split('\n')) {
    const p = line.split('|').map(x => x.trim());
    if (/^S\d+$/.test(p[1] || '')) names[p[1]] = { name: p[2], desc: p[3] || '' };
  }
  return names;
}

// 大学ごとの data.json・類題カード.json から、アプリで使う形を作る
// sources: [{ univ, subject, data, cards }]
export function buildAnalysis(sources, names = {}) {
  const a = { byQ: new Map(), byUid: new Map(), all: [], names, groups: [], ver: Date.now() };
  for (const { univ, subject, data, cards: c0 } of sources) {
    const cards = c0 || { problems: {}, 組: [] };
    for (const v0 of Object.values(data || {})) {
      const v = fillAnalysisKeys(v0);
      const m = /^(\d+)-(\d+)(.*)$/.exec(v.id || '');
      if (!m) continue;
      const it = { ...v, univ, subject, key: `${univ}|${subject}|${+m[1]}`, n: +m[2], sub: m[3], uid: `${univ}|${subject}|${v.id}`, card: cards.problems?.[v.id] || null };
      const k = `${it.key}#${it.n}`;
      if (!a.byQ.has(k)) a.byQ.set(k, []);
      a.byQ.get(k).push(it);
      a.byUid.set(it.uid, it);
      a.all.push(it);
    }
    // 類題カードに書かれた他大学の類題（例：東京大の問題の「一橋の類題」）。Claude の類似度を、その組の下限点にする
    for (const [id, c] of Object.entries(cards.problems || {})) for (const r of c.一橋の類題 || []) {
      const m = /^(\d+)\[(\d+)([^\]]*)\]/.exec(r.問題 || '');
      if (m && +r.類似度 >= 50) a.groups.push({ 関係: r.関係 || '題材が近い', 共通: '', floor: +r.類似度, uids: [`${univ}|${subject}|${id}`, `一橋大|数学|${m[1]}-${m[2]}${m[3]}`] });
    }
    for (const g of cards.組 || []) a.groups.push({ ...g, uids: (g.ids || []).map(id => `${univ}|${subject}|${id}`) });
  }
  return a;
}
export const analysisOf = (key, n) => S.analysis.byQ.get(`${key}#${n}`) || [];

// 大問数（教科ごとに設定。数学は5題が初期値）
export const qnFor = (univ, subject) => {
  const v = S.store?.subj(univ, subject).qn;
  if (v != null) return +v;
  if (subject !== '数学') return 0;
  // 設定がなければ、分析データの最大の大問番号（東京大は4、一橋大は5）。なければ5
  const A = S.analysis;
  if (!A) return 5;
  if (!A.qnMax) { A.qnMax = {}; for (const x of A.all) { const k = `${x.univ}|${x.subject}`; A.qnMax[k] = Math.max(A.qnMax[k] || 0, x.n); } }
  return A.qnMax[`${univ}|${subject}`] || 5;
};
export const targetFor = (univ, subject) => +(S.store?.subj(univ, subject).target) || 60;
export const fieldOf = (key, n) => S.store.data.exams[key]?.qs?.[n]?.field || S.fields[key]?.[n - 1] || normalizeField(analysisOf(key, n)[0]?.分野);

function upsertFile(f) {
  const i = S.files.findIndex(x => x.path === f.path);
  if (i >= 0) S.files[i] = f; else S.files.push(f);
  rebuild();
}
function removeFile(path) {
  S.files = S.files.filter(x => x.path !== path);
  rebuild();
}
export const fileAt = path => S.files.find(f => f.path === path);

// ファイルの中身（sha ごとにキャッシュ）
export async function getBytes(file) {
  const f = typeof file === 'string' ? fileAt(file) : file;
  if (!f) throw new Error('ファイルが見つかりません');
  const key = new URL(`blob-cache/${f.sha}`, location.href).href;
  let cache = null;
  try { cache = await caches.open(BLOBS); } catch { /* 使えない環境 */ }
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return new Uint8Array(await hit.arrayBuffer());
  }
  const bytes = await S.gh.blob(f.sha);
  if (cache) cache.put(key, new Response(bytes.slice())).catch(() => {});
  return bytes;
}
export const getText = async path => new TextDecoder().decode(await getBytes(path));

export async function uploadBytes(path, bytes, message) {
  const old = fileAt(path);
  const r = await S.gh.put(path, b64FromBytes(bytes), message || `アプリ: ${path} を追加`, old?.sha);
  upsertFile({ path: r.path, sha: r.sha, size: r.size });
  return r;
}
export const uploadText = (path, text, message) => uploadBytes(path, new TextEncoder().encode(text), message);

export async function deletePath(path) {
  const f = fileAt(path);
  if (!f) return;
  await S.gh.remove(path, f.sha, `アプリ: ${path} を削除`);
  removeFile(path);
}

const SYNC = {
  saved: ['同期済み', ''], saving: ['保存中…', 'busy'], dirty: ['未保存', 'busy'],
  loading: ['読み込み中…', 'busy'], error: ['同期エラー（押して再試行）', 'err'],
};
// 2つの記録の状態をまとめて表示する
function syncState() {
  const ss = [S.store, S.kt].filter(Boolean);
  const bad = ss.find(s => s.state === 'error');
  if (bad) return showSync('error', bad.error);
  showSync(ss.some(s => s.state === 'saving') ? 'saving' : ss.some(s => s.dirty) ? 'dirty' : 'saved');
}
// 未保存の記録をまとめて保存する
export const saveAll = () => Promise.all([S.store, S.kt].filter(s => s?.dirty).map(s => s.save()));
export const unsaved = () => !!(S.store?.dirty || S.kt?.dirty);
function showSync(state, err) {
  const el = $('#sync');
  if (!el) return;
  const [label, cls] = SYNC[state] || SYNC.saved;
  el.textContent = label;
  el.className = 'sync ' + cls;
  el.title = err ? String(err.message || err) : '';
}
