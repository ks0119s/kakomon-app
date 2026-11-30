// 教科ごとのページ（数学は大問・分野まで作り込み）と、大問の記録ダイアログ
import { S, qnFor, targetFor, fieldOf, limitFor } from './core.js';
import { analysisBlock, briefOf, nandoDots, essChip } from './analysis.js';
import { examTitle, splitKey, subjectColor, MATH_FIELDS, fieldShort, fieldVar } from './catalog.js';
import { STATUS_LABEL, RESULT } from './store.js';
import { esc, toast, dialog, confirmBox, today, md, uid, pct } from './ui.js';
import { lineChart, stackBars } from './charts.js';
import { href } from './views-main.js';
import { submitJob, claudeJobDialog } from './views-more.js';
import { buildFieldJob, buildPracticeJob } from './claude.js';

export const subjHref = (univ, subject) => href('subject', `${univ}|${subject}`);
const examsOf = (univ, subject) => S.cat.exams.filter(e => e.univ === univ && e.subject === subject);
const qLimit = (univ, subject) => Math.max(5, Math.round(limitFor(subject) / (qnFor(univ, subject) || 1)));

// ---------- 集計 ----------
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

// 年度ごとの小さなマス（ホームのカードと教科ページで使う）
export function yearStrip(univ, subject) {
  const exams = examsOf(univ, subject).filter(e => e.year).sort((a, b) => a.year - b.year);
  return `<span class="strip" aria-hidden="true">${exams.map(e => `<i class="st-${S.store.status(e.key)}"></i>`).join('')}</span>`;
}

function yearTiles(univ, subject, qn) {
  return `<div class="tiles">${examsOf(univ, subject).map(e => {
    const s = S.store.status(e.key), b = S.store.best(e.key), r = S.store.rec(e.key);
    const sub = s === 'done' ? (b != null ? `${b}%` : '演習済') : s === 'part' ? `${S.store.qDone(e.key)}/${qn || '?'}問` : s === 'redo' ? 'やり直し' : s === 'plan' ? `${md(r.nextDate)} 予定` : '';
    return `<a class="tile t-${s}" href="${href('exam', e.key)}" title="${esc(examTitle(e.key))}：${STATUS_LABEL[s]}"><b>${e.year ?? '不明'}</b><span>${esc(sub)}</span></a>`;
  }).join('')}</div>`;
}

function qMatrix(univ, subject, qn, isMath) {
  const exams = examsOf(univ, subject);
  const present = new Set();
  const rows = exams.map(e => `<tr><th><a href="${href('exam', e.key)}">${e.year ?? '不明'}</a></th>${Array.from({ length: qn }, (_, i) => {
    const n = i + 1, f = isMath ? fieldOf(e.key, n) : '', last = S.store.qLast(e.key, n);
    if (f) present.add(f);
    const b = isMath ? briefOf(e.key, n) : null;
    const tip = b ? `${b.topic}（${S.analysis.names[b.ess]?.name || ''}・${b.level.label}）` : '';
    return `<td><button type="button" class="qc${f ? ' has-f' : ''}${last ? ' r-' + last.result : ''}" data-k="${esc(e.key)}" data-n="${n}" data-f="${esc(f)}"
      style="${f ? `--fc:${fieldVar(f)}` : ''}" title="${esc(tip)}" aria-label="${e.year}年 第${n}問 ${esc(f)}${b ? ` ${b.level.label}` : ''} ${last ? RESULT[last.result]?.label || '' : '未演習'}">
      ${f ? `<span class="qf">${esc(fieldShort(f))}</span>` : ''}${b ? `<span class="qn" aria-hidden="true">${nandoDots(b.level.v, b.level.max)}</span>` : ''}<span class="qr">${last ? RESULT[last.result]?.mark || '・' : ''}</span></button></td>`;
  }).join('')}</tr>`).join('');
  const chips = isMath && present.size ? `<div class="fchips" role="group" aria-label="分野で絞り込み">
      <button type="button" class="fchip on" data-ff="">すべて</button>
      ${MATH_FIELDS.filter(f => present.has(f.name)).map(f => `<button type="button" class="fchip" data-ff="${esc(f.name)}"><i class="chip-dot" style="background:${fieldVar(f.name)}"></i>${esc(f.name)}</button>`).join('')}
    </div>` : '';
  return `${chips}<div class="scroll"><table class="qm">
    <thead><tr><th>年度</th>${Array.from({ length: qn }, (_, i) => `<th>第${i + 1}問</th>`).join('')}</tr></thead>
    <tbody>${rows}</tbody></table></div>
    <p class="hint">マスを押すと、その大問の結果・時間・分野を記録できます。${isMath ? '点は難易度（5段階）。大問を押すと、分析と類題のページへ進めます。' : ''}${isMath && !present.size ? '分野は「Claudeに分類してもらう」か、記録のときに選べます。' : ''}</p>`;
}

function fieldRows(univ, subject, qn) {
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
    extra: `出題 ${a.count}題・まだ解いていない ${a.open}題`,
  }));
  rows.sort((p, q) => (p.rate == null) - (q.rate == null) || (p.rate ?? 0) - (q.rate ?? 0) || q.n - p.n);
  return { rows, none };
}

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

// ---------- 教科ページ ----------
export function subjectView(el, arg) {
  const [univ, subject] = arg.split('|');
  const st = subjStats(univ, subject);
  if (!st.total) { el.innerHTML = '<section><p>この教科の過去問がありません。</p><a class="btn" href="#/">ホームへ</a></section>'; return; }
  const isMath = subject === '数学';
  const qn = st.qn, target = targetFor(univ, subject);
  const color = subjectColor(subject);
  const subs = S.cat.subjectsByUniv.get(univ) || [];
  const kpi = (v, label, unit = '') => `<div class="kpi"><b>${v ?? '—'}<small>${v != null ? unit : ''}</small></b><span>${label}</span></div>`;
  const recs = isMath ? recommend(univ, subject, qn) : [];
  const fr = isMath ? fieldRows(univ, subject, qn) : null;
  const plans = st.exams.filter(e => { const r = S.store.rec(e.key); return r.redo || r.nextDate; });

  el.innerHTML = `
  <div class="subj" style="--sc:${color}">
    <header class="subj-head${isMath ? ' graph' : ''}">
      <nav class="tabs" aria-label="教科">${subs.map(s => `<a href="${subjHref(univ, s)}" class="${s === subject ? 'on' : ''}" style="--tc:${subjectColor(s)}">${esc(s)}</a>`).join('')}</nav>
      <p class="sh-univ">${esc(univ)}${univ === S.cfg.mainUniv ? '' : '（サブ）'}</p>
      <h1>${esc(subject)}</h1>
      <div class="kpis">${isMath
        ? kpi(st.qRate, '大問の得点率', '%') + kpi(st.q.tried, `解いた大問（全${st.total * qn}題）`, '題') + kpi(st.years, `通しで解いた年度（全${st.total}）`, '年') + kpi(st.qAvgMin, '1題の平均時間', '分')
        : kpi(st.years, `演習した年度（全${st.total}）`, '年') + kpi(st.avg, '平均得点率', '%') + kpi(st.best, '最高', '%') + kpi(st.redo, 'やり直し', '件')}</div>
    </header>

    ${isMath ? `
    <section>
      <div class="sec-head"><h2>次に解く1題</h2><p>苦手な分野と新しい年度を優先して選んでいます。</p></div>
      ${recs.length ? `<div class="recs">${recs.map(c => `<button type="button" class="rec" data-k="${esc(c.e.key)}" data-n="${c.n}" style="${c.f ? `--fc:${fieldVar(c.f)}` : ''}">
          <span class="rec-f">${c.f ? `<i class="chip-dot" style="background:${fieldVar(c.f)}"></i>${esc(c.f)}` : '分野未設定'}</span>
          <b>${c.e.year}年 第${c.n}問</b><span class="rec-why">${esc(c.why)}</span><span class="rec-go">記録する</span></button>`).join('')}</div>`
        : '<p class="muted">まだ解いていない大問がありません。</p>'}
    </section>
    <section>
      <div class="sec-head"><h2>分野別の得点率</h2><p>各大問の最新の結果で集計。△は半分として計算しています。</p></div>
      ${fr.rows.length ? '<div id="fbars" class="fbars"></div>' : `<div class="empty"><p>分野がまだわかりません。Claudeに過去問${st.total}年分の出題分野を分類してもらうと、ここに分野ごとの成績と出題数が出ます。</p><button type="button" class="btn primary" data-act="classify">Claudeに分類してもらう</button></div>`}
      ${fr.none ? `<p class="hint">分野が決まっていない大問の記録が ${fr.none} 件あります。</p>` : ''}
    </section>` : ''}

    <section>
      <div class="sec-head"><h2>得点率の推移</h2><p>${isMath ? '年度を通しで解いたときの得点率。' : ''}点線は目標（${target}%）。</p></div>
      ${st.att.filter(x => pct(x.a.score, x.a.max) != null).length ? '<div class="chart" id="trend"></div>' : '<p class="muted">得点と満点を記録すると、ここにグラフが出ます。</p>'}
    </section>

    ${qn ? `<section>
      <div class="sec-head"><h2>${isMath ? '大問マップ' : '大問ごとの記録'}</h2><p>○完答　△部分点　×解けず${isMath ? '　色は分野' : ''}</p></div>
      ${qMatrix(univ, subject, qn, isMath)}
    </section>` : ''}

    <section>
      <div class="sec-head"><h2>年度</h2><p>押すとその年度のページへ。</p></div>
      ${yearTiles(univ, subject, qn)}
    </section>

    ${plans.length ? `<section><div class="sec-head"><h2>やり直し・予定</h2></div><ul class="rows">${plans.map(e => {
      const r = S.store.rec(e.key);
      return `<li><a class="row-link" href="${href('exam', e.key)}"><span class="t">${e.year}年</span>${r.redo ? '<span class="badge s-redo">やり直し</span>' : ''}${r.nextDate ? `<span class="badge s-plan">${md(r.nextDate)} 予定</span>` : ''}</a></li>`;
    }).join('')}</ul></section>` : ''}

    ${isMath ? `<section>
      <div class="sec-head"><h2>分野を選んで大問セット</h2><p>選んだ分野の大問だけで、時間を計って解くセットを作ります。</p></div>
      <form id="fset" class="form">
        <fieldset class="chips"><legend>分野（複数可）</legend>${MATH_FIELDS.map(f => `<label class="chip"><input type="checkbox" name="f" value="${esc(f.name)}"><span style="--fc:${fieldVar(f.name)}">${esc(f.name)}</span></label>`).join('')}</fieldset>
        <div class="row">
          <label>題数<input type="number" name="count" value="3" min="1" max="10"></label>
          <label>1題の目標時間（分）<input type="number" name="limit" value="${qLimit(univ, subject)}"></label>
        </div>
        <label class="check"><input type="checkbox" name="fresh" checked> まだ解いていない大問を優先する</label>
        <button class="btn primary">大問セットを作る</button>
      </form>
    </section>
    <section>
      <div class="sec-head"><h2>Claude</h2></div>
      <div class="row">
        <button type="button" class="btn" data-act="classify">出題分野を分類してもらう</button>
        <button type="button" class="btn" data-act="practice">苦手分野の演習プリントを作ってもらう</button>
        <button type="button" class="btn" data-act="mockq">予想問題を作ってもらう</button>
      </div>
    </section>` : ''}

    <section>
      <div class="sec-head"><h2>この教科の設定</h2><p>どの端末でも同じ設定になります。</p></div>
      <form id="sset" class="form"><div class="row">
        <label>大問の数（0で大問ごとの記録なし）<input type="number" name="qn" min="0" max="12" value="${qn}"></label>
        <label>目標得点率（%）<input type="number" name="target" min="1" max="100" value="${target}"></label>
      </div></form>
    </section>
  </div>`;

  // グラフ
  const trendBox = el.querySelector('#trend');
  if (trendBox) {
    const pts = st.att.filter(x => pct(x.a.score, x.a.max) != null).map(({ e, a }) => ({
      label: md(a.date), y: pct(a.score, a.max),
      tip: `<b>${e.year}年</b>　${esc(a.date)}<br>${esc(a.score)} / ${esc(a.max)}（${pct(a.score, a.max)}%）${a.minutes ? `　${esc(a.minutes)}分` : ''}`,
    }));
    lineChart(trendBox, pts, { target });
  }
  const fb = el.querySelector('#fbars');
  if (fb) stackBars(fb, fr.rows);

  el.onclick = async e => {
    const c = e.target.closest('.qc, .rec');
    if (c) return qDialog(c.dataset.k, +c.dataset.n);
    const ff = e.target.closest('.fchip');
    if (ff) {
      el.querySelectorAll('.fchip').forEach(b => b.classList.toggle('on', b === ff));
      el.querySelectorAll('.qc').forEach(q => q.classList.toggle('dim', !!ff.dataset.ff && q.dataset.f !== ff.dataset.ff));
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'classify') {
      return submitJob(buildFieldJob({ univ, subject, qn, exams: st.exams.filter(x => x.year) }), 'queue');
    }
    if (act === 'practice') return practiceDialog(univ, subject, fr);
    if (act === 'mockq') return claudeJobDialog({ kind: 'mock' });
  };

  const fset = el.querySelector('#fset');
  if (fset) fset.onsubmit = ev => {
    ev.preventDefault();
    const fd = new FormData(fset);
    const fields = fd.getAll('f');
    if (!fields.length) return toast('分野を選んでください');
    const pool = [];
    for (const x of st.exams.filter(x => x.year)) for (let n = 1; n <= qn; n++) {
      const f = fieldOf(x.key, n);
      if (fields.includes(f)) pool.push({ x, n, f, fresh: !S.store.qTries(x.key, n).length && !S.store.rec(x.key).attempts?.length });
    }
    if (!pool.length) return toast('その分野の大問が見つかりません（分野の分類が必要です）');
    pool.sort(() => Math.random() - 0.5);
    if (fd.get('fresh')) pool.sort((a, b) => b.fresh - a.fresh);
    const lim = +fd.get('limit') || qLimit(univ, subject);
    const items = pool.slice(0, Math.max(1, +fd.get('count') || 3)).map(({ x, n, f }) => ({
      id: uid(), key: x.key, subject, year: x.year, q: n, part: `第${n}問`, label: `${x.year}年 第${n}問（${f}）`,
      files: x.files.map(f2 => f2.path), limit: lim, elapsed: 0, runningSince: null, score: '', max: '', result: '',
    }));
    const d = new Date();
    const m = { id: uid(), createdAt: Date.now(), univ, mode: 'field', status: 'ready', items, memo: '', title: `${subject} ${fields.join('・')} セット（${d.getMonth() + 1}/${d.getDate()}）` };
    S.store.putMock(m);
    location.hash = href('mock', m.id);
  };

  el.querySelector('#sset').onchange = ev => {
    const fd = new FormData(ev.currentTarget);
    S.store.setSubj(univ, subject, { qn: Math.max(0, Math.min(12, +fd.get('qn') || 0)), target: Math.max(1, Math.min(100, +fd.get('target') || 60)) });
    toast('保存しました');
    S.rerender(true);
  };
}

async function practiceDialog(univ, subject, fr) {
  const weak = fr?.rows.find(r => r.rate != null)?.label || MATH_FIELDS[0].name;
  const res = await dialog(`<h2>苦手分野の演習プリント</h2>
    <form id="pf2" class="form">
      <fieldset class="chips"><legend>分野</legend>${MATH_FIELDS.slice(0, 8).map(f => `<label class="chip"><input type="radio" name="f" value="${esc(f.name)}"${f.name === weak ? ' checked' : ''}><span style="--fc:${fieldVar(f.name)}">${esc(f.name)}</span></label>`).join('')}</fieldset>
      <label>題数<input type="number" name="count" value="3" min="1" max="6"></label>
      <label>追加の要望（任意）<textarea name="wish" rows="2" placeholder="例：誘導なしで、証明を含めて"></textarea></label>
      <div class="row end"><button type="button" class="btn" data-close="">キャンセル</button>
        ${S.cfg.apiKey ? '<button class="btn" name="go" value="api">今すぐ作る（API）</button>' : ''}
        <button class="btn primary" name="go" value="queue">GitHub経由で依頼</button></div>
    </form>`, (d, close) => {
    d.querySelector('#pf2').onsubmit = e => { e.preventDefault(); close({ fd: new FormData(e.target), go: e.submitter?.value || 'queue' }); };
  });
  if (!res) return;
  const field = res.fd.get('f');
  const refs = [];
  for (const e of examsOf(univ, subject)) for (let n = 1; n <= qnFor(univ, subject); n++) {
    if (fieldOf(e.key, n) === field && refs.length < 3 && !refs.includes(e.files[0].path)) refs.push(e.files[0].path);
  }
  submitJob(buildPracticeJob({ univ, subject, field, count: +res.fd.get('count') || 3, refs, wish: res.fd.get('wish').trim() }), res.go);
}

// ---------- 大問の記録ダイアログ ----------
function lastQMax(univ, subject) {
  let best = null;
  for (const e of examsOf(univ, subject)) for (const q of Object.values(S.store.data.exams[e.key]?.qs || {}))
    for (const t of q.tries || []) if (t.max && (!best || (t.date || '') >= (best.date || ''))) best = t;
  return best?.max ?? '';
}

export async function qDialog(key, n) {
  const { univ, subject, year } = splitKey(key);
  const isMath = subject === '数学';
  const exam = S.cat.byKey.get(key);
  const field = fieldOf(key, n);
  const tries = S.store.qTries(key, n);
  const limit = qLimit(univ, subject);
  const v = await dialog(`<div class="qd" style="--sc:${subjectColor(subject)}">
    <div class="qd-head"><span>${esc(univ)} ${esc(subject)} ${year ?? ''}年</span><h2>第${n}問</h2></div>
    ${exam ? `<div class="row"><a class="btn" href="${href('file', exam.files[0].path)}">問題PDFを開く</a><span class="muted">目標 ${limit}分</span></div>` : ''}
    ${isMath ? analysisBlock(key, n) : ''}
    <form id="qf" class="form">
      ${isMath ? `<fieldset class="chips"><legend>分野</legend>${MATH_FIELDS.map(f => `<label class="chip"><input type="radio" name="field" value="${esc(f.name)}"${f.name === field ? ' checked' : ''}><span style="--fc:${fieldVar(f.name)}">${esc(f.name)}</span></label>`).join('')}</fieldset>` : ''}
      <fieldset class="seg"><legend>結果</legend>${Object.entries(RESULT).map(([k, r]) => `<label class="seg-i r-${k}"><input type="radio" name="result" value="${k}"><span><b>${r.mark}</b>${r.label}</span></label>`).join('')}</fieldset>
      <div class="row">
        <label>得点<input type="number" step="any" name="score" inputmode="decimal"></label>
        <label>配点<input type="number" step="any" name="max" inputmode="decimal" value="${esc(lastQMax(univ, subject))}"></label>
        <label>時間（分）<input type="number" name="minutes" inputmode="numeric"></label>
      </div>
      <label>日付<input type="date" name="date" value="${today()}"></label>
      <label>メモ<textarea name="memo" rows="2" placeholder="つまずいた所、使った解法"></textarea></label>
      <div class="row end"><button type="button" class="btn" data-close="">閉じる</button><button class="btn primary">保存</button></div>
    </form>
    ${tries.length ? `<div class="qd-hist"><h3>これまでの記録</h3><ul>${[...tries].reverse().map(t => `<li>
      <span class="rm r-${esc(t.result)}">${RESULT[t.result]?.mark || '・'}</span><span>${esc(t.date)}${t.score !== '' && t.score != null ? `　${esc(t.score)}/${esc(t.max)}` : ''}${t.minutes ? `　${esc(t.minutes)}分` : ''}${t.memo ? `<small>${esc(t.memo)}</small>` : ''}</span>
      <button type="button" class="x" data-del="${esc(t.id)}" aria-label="この記録を削除">×</button></li>`).join('')}</ul></div>` : ''}
    ${exam ? '<button type="button" class="btn ghost" data-claude>Claudeにこの大問の解説を頼む</button>' : ''}</div>`, (d, close) => {
    d.querySelector('#qf').onsubmit = ev => {
      ev.preventDefault();
      close({ fd: new FormData(ev.target) });
    };
    d.querySelectorAll('[data-del]').forEach(b => { b.onclick = () => close({ del: b.dataset.del }); });
    d.querySelectorAll('[data-goq]').forEach(a => { a.onclick = () => close(null); });
    const cl = d.querySelector('[data-claude]');
    if (cl) cl.onclick = () => close({ claude: true });
  });
  if (!v) return;
  if (v.claude) return claudeJobDialog({ kind: 'answer', key, scope: `第${n}問` });
  if (v.del) {
    if (!(await confirmBox('この記録を削除しますか？', '削除'))) return;
    S.store.update(key, r => { const q = r.qs?.[n]; if (q) q.tries = q.tries.filter(t => t.id !== v.del); });
    S.rerender(true);
    return;
  }
  const fd = v.fd;
  const num = k => (fd.get(k) === '' || fd.get(k) == null ? '' : +fd.get(k));
  const result = fd.get('result') || '';
  const hasTry = result || fd.get('score') !== '' || fd.get('minutes') !== '' || fd.get('memo').trim();
  const newField = isMath ? fd.get('field') || field || '' : undefined;
  S.store.addQTry(key, n, isMath && newField !== field ? newField : undefined, hasTry ? {
    id: uid(), date: fd.get('date') || today(), result, score: num('score'), max: num('max'), minutes: num('minutes'), memo: fd.get('memo').trim(),
  } : null);
  toast(hasTry ? '記録しました' : '保存しました');
  S.rerender(true);
}

// ---------- 大問の一覧（過去問の画面で使う） ----------
export function qSection(key) {
  const { univ, subject } = splitKey(key);
  const qn = qnFor(univ, subject);
  if (!qn) return '';
  const isMath = subject === '数学';
  return `<section>
    <div class="sec-head"><h2>大問ごと</h2><p>押すと結果・時間${isMath ? '・分野' : ''}を記録できます。</p></div>
    <div class="qlist">${Array.from({ length: qn }, (_, i) => {
      const n = i + 1, f = isMath ? fieldOf(key, n) : '', last = S.store.qLast(key, n), cnt = S.store.qTries(key, n).length;
      const b = isMath ? briefOf(key, n) : null;
      return `<button type="button" class="qrow${last ? ' r-' + last.result : ''}${b ? ' has-ana' : ''}" data-q="${n}" style="${f ? `--fc:${fieldVar(f)}` : ''}">
        <b>第${n}問</b>${b ? `<span class="qr-ana">${nandoDots(b.level.v, b.level.max)}${essChip(b.ess, true)}<small>${esc(b.topic)}</small></span>` : ''}${f ? `<span class="qf-chip"><i class="chip-dot" style="background:${fieldVar(f)}"></i>${esc(f)}</span>` : isMath ? '<span class="qf-chip none">分野未設定</span>' : ''}
        <span class="qr-mark">${last ? `${RESULT[last.result]?.mark || '・'} ${RESULT[last.result]?.label || ''}` : '未演習'}</span>
        <span class="qr-meta">${last ? `${md(last.date)}${last.minutes ? `・${esc(last.minutes)}分` : ''}${cnt > 1 ? `・${cnt}回目` : ''}` : ''}</span></button>`;
    }).join('')}</div>
  </section>`;
}
