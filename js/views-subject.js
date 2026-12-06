// 教科ごとのページ（数学は大問マップ・分野別の得点率まで作り込み）
import { S, targetFor, fieldOf, qnFor } from './core.js';
import { briefOf } from './analysis.js';
import { examTitle, subjectColor, MATH_FIELDS, fieldShort, fieldVar } from './catalog.js';
import { STATUS_LABEL, RESULT } from './store.js';
import { esc, toast, dialog, md, pct } from './ui.js';
import { lineChart, stackBars } from './charts.js';
import { href, subjHref } from './routes.js';
import { examsOf, univsWith, subjStats, fieldRows, recommend } from './stats.js';
import { nandoDots } from './problem-parts.js';
import { qDialog, fieldChips } from './qrecord.js';
import { submitJob, claudeJobDialog } from './views-claude.js';
import { buildFieldJob, buildPracticeJob } from './claude.js';

// ---------- 部品 ----------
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
  const rows = exams.map(e => `<div class="qm-r"><a class="qm-y" href="${href('exam', e.key)}">${e.year ?? '不明'}</a>${Array.from({ length: qn }, (_, i) => {
    const n = i + 1, f = isMath ? fieldOf(e.key, n) : '', last = S.store.qLast(e.key, n);
    if (f) present.add(f);
    const b = isMath ? briefOf(e.key, n) : null;
    const tip = b ? `${b.topic}（${S.analysis.names[b.ess]?.name || ''}・${b.level.label}）` : '';
    return `<button type="button" class="qc${f ? ' has-f' : ''}${last ? ' r-' + last.result : ''}" data-k="${esc(e.key)}" data-n="${n}" data-f="${esc(f)}"
      style="${f ? `--fc:${fieldVar(f)}` : ''}" title="${esc(tip)}" aria-label="${e.year}年 第${n}問 ${esc(f)}${b ? ` ${b.level.label}` : ''} ${last ? RESULT[last.result]?.label || '' : '未演習'}">
      ${f ? `<span class="qf">${esc(fieldShort(f))}</span>` : ''}${b ? `<span class="qn" aria-hidden="true">${nandoDots(b.level.v, b.level.max)}</span>` : ''}<span class="qr">${last ? RESULT[last.result]?.mark || '・' : ''}</span></button>`;
  }).join('')}</div>`).join('');
  const chips = isMath && present.size ? `<div class="fchips" role="group" aria-label="分野で絞り込み">
      <button type="button" class="fchip on" data-ff="">すべて</button>
      ${MATH_FIELDS.filter(f => present.has(f.name)).map(f => `<button type="button" class="fchip" data-ff="${esc(f.name)}"><i class="chip-dot" style="background:${fieldVar(f.name)}"></i>${esc(f.name)}</button>`).join('')}
    </div>` : '';
  return `${chips}<div class="qm" style="--qn:${qn}">
    <div class="qm-h" aria-hidden="true"><span>年度</span>${Array.from({ length: qn }, (_, i) => `<span>第${i + 1}問</span>`).join('')}</div>
    ${rows}</div>
    <p class="hint">マスを押すと、その大問の結果・時間・分野を記録できます。${isMath ? '点は難易度（5段階）。記録の画面から、分析と類題のページへ進めます。' : ''}${isMath && !present.size ? '分野は「Claudeに分類してもらう」か、記録のときに選べます。' : ''}</p>`;
}

// ---------- 教科ページ ----------
// 数学のページ（#/math）は一橋大だけを主役にし、ほかの大学はページの下に小さく置く
export const mathView = el => subjectView(el, `${S.cfg.mainUniv}|数学`);

export function subjectView(el, arg) {
  const [univ, subject] = arg.split('|');
  const st = subjStats(univ, subject);
  if (!st.total) { el.innerHTML = '<section><p>この教科の過去問がありません。</p><a class="btn" href="#/">ホームへ</a></section>'; return; }
  const isMath = subject === '数学';
  const isMain = univ === S.cfg.mainUniv;
  const qn = st.qn, target = targetFor(univ, subject);
  const color = subjectColor(subject);
  const kpi = (v, label, unit = '') => `<div class="kpi"><b>${v ?? '—'}<small>${v != null ? unit : ''}</small></b><span>${label}</span></div>`;
  const recs = isMath ? recommend(univ, subject, qn) : [];
  const fr = isMath ? fieldRows(univ, subject, qn) : null;
  const plans = st.exams.filter(e => { const r = S.store.rec(e.key); return r.redo || r.nextDate; });
  const hasTrend = st.att.some(x => pct(x.a.score, x.a.max) != null);
  const others = isMath ? univsWith('数学').filter(u => u !== univ) : [];
  const back = isMath ? (isMain ? '' : `<a href="#/math">← 数学（${esc(S.cfg.mainUniv)}）</a>`) : '<a href="#/en">← 英語</a>';
  const trend = `<section>
      <div class="sec-head"><h2>得点率の推移</h2><p>${isMath ? '年度を通しで解いたときの得点率。' : ''}点線は目標（${target}%）。</p></div>
      ${hasTrend ? '<div class="chart" id="trend"></div>' : '<p class="muted">得点と満点を記録すると、ここにグラフが出ます。</p>'}
    </section>`;
  const years = `<div class="sec-head"><h2>年度</h2><p>押すとその年度のページへ。</p></div>${yearTiles(univ, subject, qn)}`;

  el.innerHTML = `
  <div class="subj" style="--sc:${color}">
    <header class="subj-head${isMath ? ' graph' : ''}">
      ${back ? `<p class="sh-back">${back}</p>` : ''}
      <p class="sh-univ">${esc(univ)}${isMain ? '' : '（演習用）'}</p>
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
          <b>${c.e.year}年 第${c.n}問</b><span class="rec-why">${esc(c.why)}</span></button>`).join('')}</div>`
        : '<p class="muted">まだ解いていない大問がありません。</p>'}
    </section>` : ''}

    ${!isMath ? trend : ''}

    ${qn ? `<section>
      <div class="sec-head"><h2>${isMath ? '大問マップ' : '大問ごとの記録'}</h2><p>○完答　△部分点　×解けず${isMath ? '　色は分野' : ''}</p></div>
      ${qMatrix(univ, subject, qn, isMath)}
    </section>` : ''}

    ${isMath ? `<section>
      <div class="sec-head"><h2>分野別の得点率</h2><p>各大問の最新の結果で集計。△は半分として計算しています。</p></div>
      ${fr.rows.length ? '<div id="fbars" class="fbars"></div>' : `<div class="empty"><p>分野がまだわかりません。Claudeに過去問${st.total}年分の出題分野を分類してもらうと、ここに分野ごとの成績と出題数が出ます。</p><button type="button" class="btn primary" data-act="classify">Claudeに分類してもらう</button></div>`}
      ${fr.none ? `<p class="hint">分野が決まっていない大問の記録が ${fr.none} 件あります。</p>` : ''}
    </section>
    ${hasTrend ? trend : ''}` : ''}

    ${isMath ? `<section class="fold"><details><summary>年度ごとのページ</summary>${years}</details></section>` : `<section>${years}</section>`}

    ${plans.length ? `<section><div class="sec-head"><h2>やり直し・予定</h2></div><ul class="rows">${plans.map(e => {
      const r = S.store.rec(e.key);
      return `<li><a class="row-link" href="${href('exam', e.key)}"><span class="t">${e.year}年</span>${r.redo ? '<span class="badge s-redo">やり直し</span>' : ''}${r.nextDate ? `<span class="badge s-plan">${md(r.nextDate)} 予定</span>` : ''}</a></li>`;
    }).join('')}</ul></section>` : ''}

    ${isMath ? `<section>
      <div class="sec-head"><h2>Claude</h2></div>
      <div class="row">
        <button type="button" class="btn sm" data-act="classify">出題分野を分類してもらう</button>
        <button type="button" class="btn sm" data-act="practice">苦手分野の演習プリントを作ってもらう</button>
        <button type="button" class="btn sm" data-act="mockq">予想問題を作ってもらう</button>
      </div>
    </section>` : ''}

    <section class="fold"><details><summary>この教科の設定</summary>
      <p class="muted">どの端末でも同じ設定になります。</p>
      <form id="sset" class="form"><div class="row">
        <label>大問の数（0で大問ごとの記録なし）<input type="number" name="qn" min="0" max="12" value="${qn}"></label>
        <label>目標得点率（%）<input type="number" name="target" min="1" max="100" value="${target}"></label>
      </div></form>
    </details></section>

    ${others.length ? `<p class="others">ほかの大学の数学（演習用）：${others.map(u => `<a href="${subjHref(u, '数学')}">${esc(u)}</a>`).join('　')}</p>` : ''}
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
      ${fieldChips('f', weak, MATH_FIELDS.slice(0, 8))}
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
