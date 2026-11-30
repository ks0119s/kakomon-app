// 問題分析（分野・難易度・本質・類題カード）と、類題の探し方
import { S, analysisOf } from './core.js';
import { esc } from './ui.js';
import { splitKey } from './catalog.js';

export const qHref = (key, n) => `#/q/${encodeURIComponent(`${key}|${n}`)}`;
export const essName = code => S.analysis.names[code]?.name || code || '';
export const subLabel = sub => ({ I: 'Ⅰ', II: 'Ⅱ' }[sub] || sub || '');

// ---------- 難易度（1〜5。類題カードの再評価を優先、なければ data.json の4段階） ----------
const LEVELS = ['', '易', 'やや易', '標準', 'やや難', '難'];
export function levelOf(it) {
  if (it.card?.難) return { v: it.card.難, max: 5, label: it.card.難易度 || LEVELS[it.card.難] };
  const v = +it.難 || 0;
  return { v, max: 4, label: v ? `${v}／4` : '' };
}
export const nandoDots = (v, max = 5) => {
  const n = Math.max(0, Math.min(max, +v || 0));
  return `<span class="nando" role="img" aria-label="難易度 ${n}／${max}">${'●'.repeat(n)}<i>${'●'.repeat(max - n)}</i></span>`;
};
export const essChip = (code, main) => `<span class="ess${main ? ' main' : ''}" title="${esc(S.analysis.names[code]?.desc || '')}">${esc(essName(code))}</span>`;
export const hasAnalysis = (key, n) => analysisOf(key, n).length > 0;
export const fieldOfItem = it => it.card?.分野 || it.分野 || '';

// 大問マップ・大問行の1行要約
export function briefOf(key, n) {
  const a = analysisOf(key, n);
  if (!a.length) return null;
  const lv = a.map(levelOf).reduce((p, c) => (c.v > p.v ? c : p));
  return { level: lv, ess: a[0].本質主, topic: a.map(x => x.card?.題材 || x.題材).join(' ／ ') };
}

// =========================================================
// 類題の探し方（類題検索方法・改訂版の配点に合わせた5観点、100点満点）
//   構造30・解法と発想25・条件20・求めるもの15・公式と単元10
//   文章の近さは2文字組（bigram）の TF-IDF コサイン。
//   各観点は、全組み合わせの上位1%の値を満点としてそろえる。
// =========================================================
const W = { struct: 30, method: 25, cond: 20, goal: 15, unit: 10 };
const LATEX = /\\(mathrm|overrightarrow|left|right|frac|dfrac|sqrt|cdot|quad|displaystyle|le|ge|ne|iff|mid|pmod|equiv|to|mapsto|alpha|beta|gamma|theta|varphi|pi|sum|int|log|sin|cos|tan|vec|dots|times|infty)\b/g;
const norm = s => String(s || '')
  .replace(/(本試)?\d{4}\[\d[ⅠⅡ]?\]/g, '')
  .replace(LATEX, ' ')
  .replace(/[\\${}_^()[\]、。・／＝,.:;\s]+/g, ' ');
function grams(s) {
  const out = new Map();
  for (const w of norm(s).split(' ')) {
    const c = Array.from(w);
    if (!c.length) continue;
    if (c.length === 1) out.set(c[0], (out.get(c[0]) || 0) + 1);
    for (let i = 0; i < c.length - 1; i++) { const g = c[i] + c[i + 1]; out.set(g, (out.get(g) || 0) + 1); }
  }
  return out;
}
const nz = v => (v && v !== '-' ? v : '');
const TEXT = {
  A: it => it.card?.特徴?.A,
  chain: it => (it.card?.構造 || []).join(' '),
  meth: it => [it.card?.特徴?.B || '', it.card?.要点 || '', it.本質文 || '', it.最初の一手 || '', nz(it.隠れ構造), nz(it.典型名)].join(' '),
  give: it => `${it.card?.設定?.与える || ''} ${it.card?.設定?.置く || ''}`,
  cnd: it => it.card?.設定?.条件,
  goal: it => it.card?.設定?.求める,
  D: it => it.card?.特徴?.D,
};
const GOAL_RE = [['確率', /確率/], ['期待値', /期待値/], ['面積体積', /面積|体積/]];
const GOAL_W = { 値: 0.3, 式: 0.3 };
const GOAL_LABEL = { 組: '整数の組', 範囲: '範囲', 最大最小: '最大・最小', 図示: '図示', 証明: '証明', 個数: '個数', 比較: '大小比較', 比: '比', 確率: '確率', 期待値: '期待値', 面積体積: '面積・体積' };

const jacS = (A, B) => { let i = 0; for (const x of A) if (B.has(x)) i++; const u = A.size + B.size - i; return u ? i / u : 0; };
const inter = (a, b) => { const B = new Set(b || []); return [...new Set(a || [])].filter(x => B.has(x)); };
const goalCats = it => {
  const s = new Set(String(it.答形 || '値').split(';').filter(Boolean));
  for (const [k, r] of GOAL_RE) if (r.test(it.card?.設定?.求める || '')) s.add(k);
  return s;
};
const wjac = (a, b) => {
  let i = 0, u = 0;
  for (const x of new Set([...a, ...b])) { const w = GOAL_W[x] ?? 1; u += w; if (a.has(x) && b.has(x)) i += w; }
  return u ? i / u : 0;
};
const techs = it => { const l = it.card?.指標 || {}; return [...(l.評価 || []), ...(l.最大最小 || []), ...(l['対称・不変'] || [])]; };
function ess(A, B) {
  const am = A.am, bm = B.am, as = A.as, bs = B.as;
  let s = 0;
  if (am && am === bm) s += 1;
  else if ((am && bs.has(am)) || (bm && as.has(bm))) s += 0.55;
  for (const x of as) if (bs.has(x)) { s += 0.25; break; }
  return Math.min(1, s);
}
// 1問ぶんの比較用の材料（組ごとに作り直さない）
const prep = it => {
  const l = it.card?.指標 || {};
  return {
    am: it.本質主, as: new Set(it.本質副 || []), dai: new Set(it.題材タグ || []), kime: new Set(it.決め手タグ || []),
    tech: new Set(techs(it)), goal: goalCats(it), cases: new Set(l.場合分け || []), logic: l.論理 ?? null, field: fieldOfItem(it),
  };
};
// 比べるための難しさ（難易度に、手止まり・計算量を少し足す）
const diffOf = it => {
  const l = it.card?.指標;
  const base = it.card?.難 ?? ((+it.難 || 3) * 1.25);
  return base + (l ? 0.3 * (l.手止まり - 2) + 0.2 * (l.計算量 - 3) : 0);
};

let IDX = null;
function index() {
  const a = S.analysis;
  if (IDX && IDX.ver === a.ver && IDX.items === a.all) return IDX;
  const items = a.all;
  const N = items.length;
  const vec = {};
  for (const f of Object.keys(TEXT)) {
    const tf = items.map(it => grams(TEXT[f](it)));
    const df = new Map();
    for (const m of tf) for (const g of m.keys()) df.set(g, (df.get(g) || 0) + 1);
    vec[f] = tf.map(m => {
      const v = new Map(); let n2 = 0;
      for (const [g, c] of m) { const x = c * Math.log((N + 1) / (df.get(g) + 0.5)); v.set(g, x); n2 += x * x; }
      const n = Math.sqrt(n2) || 1;
      for (const [g, x] of v) v.set(g, x / n);
      return v;
    });
  }
  const pos = new Map(items.map((it, i) => [it.uid, i]));
  const pre = items.map(prep);
  const curated = new Map();
  for (const g of a.groups) for (const x of g.uids) for (const y of g.uids) if (x !== y) curated.set(`${x}\n${y}`, g);
  IDX = { ver: a.ver, items, vec, pos, pre, curated, scale: null };
  IDX.scale = scaleOf(IDX);
  return IDX;
}
function cosine(v1, v2) {
  if (v1.size > v2.size) [v1, v2] = [v2, v1];
  let s = 0;
  for (const [g, x] of v1) { const y = v2.get(g); if (y) s += x * y; }
  return s;
}
function comps(ix, i, j) {
  const A = ix.pre[i], B = ix.pre[j];
  const c = f => cosine(ix.vec[f][i], ix.vec[f][j]);
  return {
    struct: 0.5 * c('A') + 0.3 * c('chain') + 0.2 * jacS(A.dai, B.dai),
    method: 0.4 * ess(A, B) + 0.2 * jacS(A.kime, B.kime) + 0.25 * c('meth') + 0.15 * jacS(A.tech, B.tech),
    cond: 0.5 * c('give') + 0.2 * c('cnd') + 0.15 * (A.logic != null && A.logic === B.logic) + 0.15 * jacS(A.cases, B.cases),
    goal: 0.7 * wjac(A.goal, B.goal) + 0.3 * c('goal'),
    unit: 0.6 * (A.field === B.field) + 0.4 * c('D'),
  };
}
// 各観点の満点の基準＝全組み合わせ（多いときは4万組の見本）での上位1%の値
function scaleOf(ix) {
  const n = ix.items.length;
  const vals = Object.fromEntries(Object.keys(W).map(k => [k, []]));
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const push = (i, j) => { const c = comps(ix, i, j); for (const k in W) vals[k].push(c[k]); };
  if (n * (n - 1) <= 40000) { for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) push(i, j); }
  else for (let t = 0; t < 40000; t++) { const i = Math.floor(rnd() * n); let j = Math.floor(rnd() * (n - 1)); if (j >= i) j++; push(i, j); }
  const sc = {};
  for (const k in W) { const v = vals[k].sort((x, y) => x - y); sc[k] = v[Math.floor(v.length * 0.99)] || 1; }
  return sc;
}
const CURATED_FLOOR = { 同型: 92, 決め手が同じ: 80, 題材が近い: 70 };
export const BANDS = [[90, 'ほぼ同型'], [80, '非常に近い類題'], [70, '明確な類題'], [60, '準類題'], [50, '一部が共通']];
export const bandOf = s => (BANDS.find(([t]) => s >= t) || [0, ''])[1];
export const stars = v => `<span class="stars" role="img" aria-label="難易度 ${v}／5（この問題を3とする）">${'★'.repeat(v)}<i>${'★'.repeat(5 - v)}</i></span>`;

// base と cand の類似度（0〜100）と、その内訳・類似点
export function similarity(base, cand) {
  const ix = index();
  const i = ix.pos.get(base.uid), j = ix.pos.get(cand.uid);
  if (i == null || j == null) return null;
  const c = comps(ix, i, j);
  let score = 0;
  const parts = {};
  for (const k in W) { parts[k] = Math.min(1, c[k] / ix.scale[k]); score += W[k] * parts[k]; }
  const g = ix.curated.get(`${base.uid}\n${cand.uid}`);
  if (g) score = Math.max(score, g.floor ?? CURATED_FLOOR[g.関係] ?? score);
  score = Math.round(score);
  const star = Math.max(1, Math.min(5, 3 + Math.round(diffOf(cand) - diffOf(base))));
  return { it: cand, score, parts, curated: g || null, star, reasons: reasonsOf(base, cand) };
}
function reasonsOf(A, B) {
  const r = [];
  const sa = [A.本質主, ...(A.本質副 || [])].filter(Boolean), sb = [B.本質主, ...(B.本質副 || [])].filter(Boolean);
  if (A.本質主 && A.本質主 === B.本質主) r.push(['本質', essName(A.本質主)]);
  else for (const c of sa.filter(x => sb.includes(x)).slice(0, 2)) r.push(['本質', essName(c)]);
  for (const t of inter(A.決め手タグ, B.決め手タグ).slice(0, 3)) r.push(['決め手', t]);
  for (const t of inter(techs(A), techs(B)).slice(0, 2)) if (!r.some(x => x[1].includes(t) || t.includes(x[1]))) r.push(['技法', t]);
  for (const t of inter(A.題材タグ, B.題材タグ).slice(0, 2)) r.push(['題材', t]);
  const gb = goalCats(B);
  for (const t of [...goalCats(A)].filter(x => gb.has(x) && GOAL_LABEL[x]).slice(0, 2)) r.push(['求める', GOAL_LABEL[t]]);
  return r;
}

// 分析を読み込んだあと、手が空いたときに下ごしらえしておく（最初に分析ページを開くときに待たないように）
export function warmIndex() {
  if (!S.analysis.all.length) return;
  const run = () => { try { index(); } catch { /* 表示のときにもう一度試す */ } };
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 4000 }); else setTimeout(run, 500);
}

// 類題の一覧：類似度の高い順（同程度〜やや難しい問題を少し優先）。50点未満は出さない
export function similarList(base, { limit = 10, min = 50 } = {}) {
  const ix = index();
  if (!ix.pos.has(base.uid)) return [];
  const out = [];
  for (const cand of ix.items) {
    if (cand.uid === base.uid || (cand.key === base.key && cand.n === base.n)) continue;
    const s = similarity(base, cand);
    if (s && s.score >= min) out.push(s);
  }
  const pri = s => s.score + (s.star === 3 || s.star === 4 ? 2 : s.star <= 1 ? -4 : s.star === 2 ? -1 : 0);
  out.sort((x, y) => pri(y) - pri(x) || y.score - x.score || (splitKey(y.it.key).year ?? 0) - (splitKey(x.it.key).year ?? 0));
  return out.slice(0, limit);
}

// ---------- 大問ダイアログ用の短い要約 ----------
export function analysisBlock(key, n) {
  const list = analysisOf(key, n);
  if (!list.length) return '';
  return `<section class="ana">${list.map(it => {
    const lv = levelOf(it);
    return `<div class="ana-q">
      <div class="ana-top">${list.length > 1 ? `<b>［${esc(subLabel(it.sub))}］</b>` : ''}<span class="ana-field">${esc(fieldOfItem(it))}</span>${nandoDots(lv.v, lv.max)}<span class="ana-nando">${esc(lv.label)}</span></div>
      <p class="ana-topic">${esc(it.card?.題材 || it.題材)}</p>
      <div class="ess-row">${essChip(it.本質主, true)}${(it.本質副 || []).map(c => essChip(c, false)).join('')}</div>
      ${it.本質文 ? `<p class="ana-line">${esc(it.本質文)}</p>` : ''}
      ${it.最初の一手 ? `<p class="ana-first"><span>最初の一手</span>${esc(it.最初の一手)}</p>` : ''}
    </div>`;
  }).join('')}
    <a class="btn ana-go" href="${qHref(key, n)}" data-goq>分析と類題を見る</a>
  </section>`;
}
