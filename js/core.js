// アプリ全体の状態と、GitHub とのやりとり
import { GitHub, b64FromBytes } from './gh.js';
import { Store } from './store.js';
import { buildCatalog } from './catalog.js';
import { $ } from './ui.js';

export const S = { cfg: {}, gh: null, store: null, files: [], cat: null, rerender: () => {} };

const CFG = 'kk-cfg';
const TREE = 'kk-tree';

// 一橋大の制限時間を初期値にしている（設定で変更可）
export const DEFAULT_LIMITS = { 英語: 120, 数学: 120, 国語: 100, 日本史: 120, 世界史: 120, 地理: 120 };

export function loadCfg() {
  let c = {};
  try { c = JSON.parse(localStorage.getItem(CFG)) || {}; } catch { /* ignore */ }
  S.cfg = {
    repo: 'ks0119s/b4-kakomon', branch: 'main', token: '', apiKey: '', model: 'claude-sonnet-5-5',
    mainUniv: '一橋大', limits: { ...DEFAULT_LIMITS }, ...c,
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
    S.files = await S.gh.tree();
    rebuild();
    await S.store.pull();
    S.rerender();
    showSync(S.store.state);
  } catch (e) {
    showSync('error', e);
    throw e;
  }
}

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
