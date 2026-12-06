// 記録の集計（教科ごとの成績・分野別の得点率・次に解く1題・前回の満点）。画面は作らない
import { S, qnFor, fieldOf, limitFor } from './core.js';
import { splitKey, MATH_FIELDS, fieldVar } from './catalog.js';
import { pct } from './ui.js';

export const examsOf = (univ, subject) => S.cat.exams.filter(e => e.univ === univ && e.subject === subject);
export const univsWith = subject => S.cat.univs.filter(u => (S.cat.subjectsByUniv.get(u) || []).includes(subject));
// 大問1題の目標時間（教科の制限時間を大問の数で割る）
export const qLimit = (univ, subject) => Math.max(5, Math.round(limitFor(subject) / (qnFor(univ, subject) || 1)));

export function subjStats(univ, subject) {
  const exams = examsOf(univ, subject);
  const qn = qnFor(univ, subject);
  const st = { exams, qn, total: exams.length, years: 0, part: 0, redo: 0, pcts: [], att: [], q: { tried: 0, o: 0, t: 0, x: 0, min: 0, minN: 0 } };
  for (const e of exams) {
    const r = S.store.data.exams[e.key];
    if (!r) continue;
    if (r.attempts?.length) st.years++; else if (S.store.qDone(e.key)) st.part++;
    if (r.redo) st.redo++;
    for (const a of r.attempts || []) {
      st.att.push({ e, a });
      const p = pct(a.score, a.max);
      if (p != null) st.pcts.push(p);
    }
    for (const [n, q] of Object.entries(r.qs || {})) {
      if (!q.tries?.length || +n > qn) continue;
      st.q.tried++;
      const last = q.tries[q.tries.length - 1];
      if (st.q[last.result] != null) st.q[last.result]++;
      for (const t of q.tries) if (+t.minutes) { st.q.min += +t.minutes; st.q.minN++; }
    }
  }
  st.att.sort((x, y) => (x.a.date || '').localeCompare(y.a.date || '') || (x.a.id || '').localeCompare(y.a.id || ''));
  st.avg = st.pcts.length ? Math.round(st.pcts.reduce((a, b) => a + b, 0) / st.pcts.length) : null;
  st.best = st.pcts.length ? Math.max(...st.pcts) : null;
  st.qRate = st.q.tried ? Math.round(((st.q.o + st.q.t * 0.5) / st.q.tried) * 100) : null;
  st.qAvgMin = st.q.minN ? Math.round(st.q.min / st.q.minN) : null;
  return st;
}

// 分野ごとの ○△× と出題数（各大問の最新の結果）。none：分野が決まっていない大問の記録の数
export function fieldRows(univ, subject, qn) {
  const acc = new Map(MATH_FIELDS.map(f => [f.name, { o: 0, t: 0, x: 0, count: 0, open: 0 }]));
  let none = 0;
  for (const e of examsOf(univ, subject)) {
    const full = S.store.rec(e.key).attempts?.length;
    for (let n = 1; n <= qn; n++) {
      const f = fieldOf(e.key, n), last = S.store.qLast(e.key, n);
      if (!f) { if (last) none++; continue; }
      const a = acc.get(f);
      a.count++;
      if (last) a[last.result] = (a[last.result] || 0) + 1; else if (!full) a.open++;
    }
  }
  const rows = [...acc].filter(([, a]) => a.count).map(([name, a]) => ({
    label: name, swatch: fieldVar(name), o: a.o, t: a.t, x: a.x, n: a.o + a.t + a.x,
    rate: a.o + a.t + a.x ? (a.o + a.t * 0.5) / (a.o + a.t + a.x) : null,
    count: a.count,
  }));
  rows.sort((p, q) => (p.rate == null) - (q.rate == null) || (p.rate ?? 0) - (q.rate ?? 0) || q.n - p.n);
  return { rows, none };
}

// 次に解く大問：苦手な分野と新しい年度を優先し、分野が重ならないように k 題選ぶ
export function recommend(univ, subject, qn, k = 3) {
  const exams = examsOf(univ, subject).filter(e => e.year);
  if (!exams.length || !qn) return [];
  const ys = exams.map(e => e.year), minY = Math.min(...ys), maxY = Math.max(...ys);
  const { rows } = fieldRows(univ, subject, qn);
  const rate = new Map(rows.map(r => [r.label, r.rate]));
  const cands = [];
  for (const e of exams) {
    if (S.store.rec(e.key).attempts?.length) continue;
    for (let n = 1; n <= qn; n++) {
      if (S.store.qTries(e.key, n).length) continue;
      const f = fieldOf(e.key, n);
      const rt = f ? rate.get(f) : undefined;
      const weak = f ? (rt == null ? 0.55 : 1 - rt) : 0.35;
      const score = weak + (maxY > minY ? ((e.year - minY) / (maxY - minY)) * 0.3 : 0) + Math.random() * 0.05;
      const why = !f ? '新しい年度から' : rt == null ? `${f}はまだ記録がありません` : `${f}の得点率 ${Math.round(rt * 100)}%`;
      cands.push({ e, n, f, score, why });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  const out = [], used = new Set();
  for (const c of cands) { if (out.length >= k) break; if (c.f && used.has(c.f)) continue; used.add(c.f); out.push(c); }
  for (const c of cands) { if (out.length >= k) break; if (!out.includes(c)) out.push(c); }
  return out;
}

// 記録の入力欄に最初から入れておく満点（同じ大学・教科でいちばん新しい記録のもの）
export function lastMax(key) {
  const { univ, subject } = splitKey(key);
  let best = null;
  for (const [k, r] of Object.entries(S.store.data.exams)) {
    const s = splitKey(k);
    if (s.univ !== univ || s.subject !== subject) continue;
    for (const a of r.attempts || []) if (a.max && (!best || (a.date || '') > (best.date || ''))) best = a;
  }
  return best?.max ?? '';
}
// 大問の配点（同じ大学・教科の大問の記録でいちばん新しいもの）
export function lastQMax(univ, subject) {
  let best = null;
  for (const e of examsOf(univ, subject)) for (const q of Object.values(S.store.data.exams[e.key]?.qs || {}))
    for (const t of q.tries || []) if (t.max && (!best || (t.date || '') >= (best.date || ''))) best = t;
  return best?.max ?? '';
}
