// アプリ全体の状態と、GitHub とのやりとり
import { GitHub, b64FromBytes } from './gh.js';
import { Store } from './store.js';
import { buildCatalog, normalizeField } from './catalog.js';
import { $ } from './ui.js';

export const S = { cfg: {}, gh: null, store: null, files: [], cat: null, fields: {}, analysis: { byQ: new Map(), all: [], names: {} }, rerender: () => {} };
export const FIELDS_PATH = 'kakomon-data/fields.json';

const CFG = 'kk-cfg';
const TREE = 'kk-tree';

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
export const limitFor = subject => +S.cfg.limits[subject] || 90;

export function connect() {
  S.gh = new GitHub(S.cfg);
  S.store = new Store(S.gh, showSync);
  S.store.onAuthError = () => { if (!S.authError) { S.authError = true; location.hash = '#/setup'; } };
  try { S.files = JSON.parse(localStorage.getItem(TREE)) || []; } catch { S.files = []; }
  rebuild();
  showSync(S.store.state);
}

export function rebuild() {
  S.cat = buildCatalog(S.files, S.cfg.mainUniv);
  try { localStorage.setItem(TREE, JSON.stringify(S.files)); } catch { /* ignore */ }
}

export async function refresh() {
  showSync('loading');
  try {
    // 一覧と記録は互いに待たなくてよい
    const [files] = await Promise.all([S.gh.tree(), S.store.pull()]);
    S.files = files;
    rebuild();
    await Promise.all([loadFields(), loadAnalysis()]);
    S.rerender();
    showSync(S.store.state);
  } catch (e) {
    showSync('error', e);
    if (e.status === 401 && !S.authError) { S.authError = true; location.hash = '#/setup'; }
    throw e;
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

// Claude が作った問題分析（<大学>/<科目>/分析データ/data.json と 本質分類.md）。
// 1問ごとに 分野・難(1〜4)・本質（主・副）・本質文・最初の一手などが入っている。
export async function loadAnalysis() {
  const a = { byQ: new Map(), all: [], names: {} };
  for (const f of S.files.filter(x => /\/分析データ\/data\.json$/.test(x.path))) {
    const dir = f.path.slice(0, f.path.lastIndexOf('/'));
    const [univ, subject] = f.path.split('/');
    try {
      const raw = JSON.parse(await getText(f));
      for (const v of Object.values(raw)) {
        const m = /^(\d+)-(\d+)(.*)$/.exec(v.id || '');
        if (!m) continue;
        const it = { ...v, key: `${univ}|${subject}|${+m[1]}`, n: +m[2], sub: m[3] };
        const k = `${it.key}#${it.n}`;
        if (!a.byQ.has(k)) a.byQ.set(k, []);
        a.byQ.get(k).push(it);
        a.all.push(it);
      }
      const cls = fileAt(`${dir}/本質分類.md`);
      if (cls) for (const line of (await getText(cls)).split('\n')) {
        const p = line.split('|').map(x => x.trim());
        if (/^S\d+$/.test(p[1] || '')) a.names[p[1]] = { name: p[2], desc: p[3] || '' };
      }
    } catch { /* 読めなければ無視 */ }
  }
  S.analysis = a;
}
export const analysisOf = (key, n) => S.analysis.byQ.get(`${key}#${n}`) || [];

// 大問数（教科ごとに設定。数学は5題が初期値）
export const qnFor = (univ, subject) => {
  const v = S.store?.subj(univ, subject).qn;
  return v != null ? +v : subject === '数学' ? 5 : 0;
};
export const targetFor = (univ, subject) => +(S.store?.subj(univ, subject).target) || 60;
export const fieldOf = (key, n) => S.store.data.exams[key]?.qs?.[n]?.field || S.fields[key]?.[n - 1] || normalizeField(analysisOf(key, n)[0]?.分野);

export function upsertFile(f) {
  const i = S.files.findIndex(x => x.path === f.path);
  if (i >= 0) S.files[i] = f; else S.files.push(f);
  rebuild();
}
export function removeFile(path) {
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
  try { cache = await caches.open('kk-blobs'); } catch { /* 使えない環境 */ }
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
export function showSync(state, err) {
  const el = $('#sync');
  if (!el) return;
  const [label, cls] = SYNC[state] || SYNC.saved;
  el.textContent = label;
  el.className = 'sync ' + cls;
  el.title = err ? String(err.message || err) : '';
}
