// 1問ごとの分析ページ（問題文・本質・設定・流れ・特徴・指標・一般化・類題・他大学の検索）
import { S, analysisOf, fileAt, getText, qnFor, fieldOf } from './core.js';
import { esc, toast, copyText, baseName, confirmBox } from './ui.js';
import { splitKey, subjectColor, fieldVar, answerType } from './catalog.js';
import { RESULT } from './store.js';
import { loadLib } from './libs.js';
import { renderMarkdown } from './md.js';
import { qDialog, subjHref } from './views-subject.js';
import { submitJob } from './views-more.js';
import { buildSimilarJob } from './claude.js';
import { qHref, levelOf, nandoDots, essChip, essName, similarList, bandOf, stars, fieldOfItem, subLabel } from './analysis.js';

const href = (name, arg = '') => `#/${name}${arg !== '' ? '/' + encodeURIComponent(arg) : ''}`;

const STOP = ['', '①即着手（最初の一手が定型）', '②数分で着手（途中で方針を1回選ぶ）', '③発想が要る（決め手に気づかないと進めない）', '④多くの受験生が手を付けられない'];
const LEAD = { 単問: '小問なし', 直列: '前の小問の結果を使う', 並列: '小問どうしは独立', 実験: '前の小問が足がかり', 逆: '後の小問の特別な場合が前の小問' };
const LOGIC = { 値: '値・式を求める', 存在: '存在・個数が条件', 恒等: '恒等式・すべてで一致', 全称: '「すべての〜で成り立つ」', 証明: '証明が主' };
const TYPE = { 実: '実行型（典型の手順が中心）', 混: '小さな気づき＋実行', ひ: 'ひらめき型（非定型の気づきが壁）' };
const TYPICAL = { 高: '有名な典型', 中: '典型手法の組合せ', 低: '類題が少ない' };
const CASE = { 絶: '絶対値', パ: '文字定数の値・位置', 端: '区間の端・等号', 偶: '偶奇', mod: '剰余', 存: '解・点の存在や個数', 接: '接する・重解', 漸: 'n の値', 図: '図形の配置', 符: '符号・大小', 積0: '積が0', 対応: '要素の対応' };
const TECH = { 上下界: '上下から評価して絞る', 相加: '相加相乗', 単調: '単調性', mod評価: '剰余で評価', 三角: '三角不等式', 平方和: '平方の和≧0', 微分: '微分', 平方: '平方完成', 図形: '図形で判断', 端点: '端点の比較', 固定: '1文字固定（予選決勝）', 合成: '三角関数の合成', 判別: '判別式', 比: '隣の項の比', 対称: '対称性', mod: '剰余で分類', 偶奇: '偶奇', 回転: '回転', 周期: '周期', 保存: '変わらない量', 置換: '巡回・入れ替え' };
const tags = (list, dict) => [...new Set((list || []).map(t => dict[t] || t))].map(t => `<span class="tg">${esc(t)}</span>`).join('');

// $...$ を含む文字列を、あとで KaTeX にかけられる形で出す
const rich = s => `<span class="rich">${esc(s)}</span>`;

function problemText(all, n) {
  const m = new RegExp(`^## ${n}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(all);
  return m ? m[1].trim() : '';
}

export function problemView(el, arg) {
  const parts = String(arg || '').split('|');
  const n = +parts.pop();
  const key = parts.join('|');
  const { univ, subject, year } = splitKey(key);
  const items = analysisOf(key, n);
  const exam = S.cat.byKey.get(key);
  const qn = qnFor(univ, subject) || 5;
  const appField = fieldOf(key, n);
  const tries = S.store.qTries(key, n);
  const last = tries[tries.length - 1];
  const answers = (S.cat.answers.get(key) || []).filter(f => ['解説', 'Claude解答', '模範解答', '類題'].includes(answerType(f.path)))
    .filter(f => !/第\d+問/.test(baseName(f.path)) || baseName(f.path).includes(`第${n}問`));
  const textFile = fileAt(`${univ}/${subject}/問題文/${year}.md`);

  if (!items.length && !exam) {
    el.innerHTML = `<section><p>この問題の分析はまだありません。</p><a class="btn" href="${href('exam', key)}">過去問の画面へ</a></section>`;
    return;
  }

  const head = items[0];
  const lv = head ? levelOf(head) : null;
  el.innerHTML = `<div class="exam-wrap pv" style="--sc:${subjectColor(subject)}">
  <header class="exam-head">
    <p class="crumb"><a href="${subjHref(univ, subject)}">${esc(univ)} ${esc(subject)}</a> ／ <a href="${href('exam', key)}">${year ?? ''}年</a></p>
    <div class="toolbar"><h1>第${n}問</h1>${last ? `<span class="rm big r-${esc(last.result)}" title="最新の結果">${RESULT[last.result]?.mark || '・'}</span>` : ''}</div>
    ${head ? `<div class="pv-meta">
      <span class="qf-chip"><i class="chip-dot" style="background:${appField ? fieldVar(appField) : 'var(--f0)'}"></i>${esc(fieldOfItem(head))}</span>
      <span class="pv-level">${nandoDots(lv.v, lv.max)}${esc(lv.label)}</span>
      ${head.型 ? `<span class="pv-type">${esc(TYPE[head.型] || head.型)}</span>` : ''}
    </div>
    <p class="pv-topic">${items.map(it => esc(it.card?.題材 || it.題材)).join(' ／ ')}</p>` : ''}
    <div class="row pv-acts">
      <button class="btn primary" data-act="rec">結果を記録</button>
      ${exam ? `<a class="btn" href="${href('file', exam.files[0].path)}">問題PDF</a>` : ''}
      ${answers.map(f => `<a class="btn" href="${href('file', f.path)}">${esc(answerType(f.path))}${/第\d+問/.test(baseName(f.path)) ? '' : `（${year}年）`}</a>`).join('')}
    </div>
    <p class="pager">${n > 1 ? `<a href="${qHref(key, n - 1)}">← 第${n - 1}問</a>` : '<span></span>'}${n < qn ? `<a href="${qHref(key, n + 1)}">第${n + 1}問 →</a>` : ''}</p>
  </header>

  <section class="pv-text">
    <h2>問題</h2>
    <div id="ptext" class="md">${textFile ? '<p class="muted">問題文を読み込んでいます…</p>' : '<p class="muted">問題文のテキストはまだありません。問題PDFを開いてください。</p>'}</div>
  </section>

  ${items.map(it => itemSections(it, items.length > 1)).join('')}

  ${tries.length ? `<section><h2>この大問の記録</h2><ul class="pv-tries">${[...tries].reverse().map(t => `<li><span class="rm r-${esc(t.result)}">${RESULT[t.result]?.mark || '・'}</span><span>${esc(t.date || '日付なし')}${t.score !== '' && t.score != null ? `　${esc(t.score)}/${esc(t.max)}` : ''}${t.minutes ? `　${esc(t.minutes)}分` : ''}${t.memo ? `<small>${esc(t.memo)}</small>` : ''}</span></li>`).join('')}</ul></section>` : ''}
  </div>`;

  let alive = true;
  (async () => {
    try {
      await loadLib('md');
      if (!alive) return;
      for (const r of el.querySelectorAll('.rich')) r.innerHTML = renderMarkdown(r.textContent).replace(/^<p>([\s\S]*)<\/p>\s*$/, '$1');
      if (textFile) {
        const t = problemText(await getText(textFile), n);
        if (!alive) return;
        el.querySelector('#ptext').innerHTML = t ? renderMarkdown(t) : '<p class="muted">この大問の問題文が見つかりません。問題PDFを開いてください。</p>';
      }
    } catch (e) {
      const p = el.querySelector('#ptext');
      if (p) p.innerHTML = `<p class="muted">問題文を表示できません：${esc(e.message || e)}</p>`;
    }
  })();

  el.onclick = async e => {
    const t = e.target.closest('[data-act], [data-copy], [data-ask]');
    if (!t) return;
    if (t.dataset.act === 'rec') { await qDialog(key, n); return; }
    if (t.dataset.copy != null) { toast((await copyText(t.dataset.copy)) ? 'コピーしました' : 'コピーできませんでした'); return; }
    if (t.dataset.ask != null) {
      const it = items.find(x => x.uid === t.dataset.ask) || items[0];
      if (!(await confirmBox('他大学の過去問から類題を探す依頼を GitHub に保存します。Claude が処理すると、この画面と過去問の画面に表が出ます。', '依頼する'))) return;
      const dir = `${univ}/${subject}`;
      const inputs = [textFile?.path, fileAt(`${dir}/分析データ/類題カード.json`)?.path, exam?.files[0]?.path].filter(Boolean);
      return submitJob(buildSimilarJob({ key, n, sub: subLabel(it.sub), inputs, card: it.card }), 'queue');
    }
  };
  return () => { alive = false; };
}

function itemSections(it, multi) {
  const c = it.card || {};
  const s = c.設定 || {}, f = c.特徴 || {}, l = c.指標 || null;
  const sim = similarList(it);
  const sub = multi ? `<span class="pv-sub">［${esc(subLabel(it.sub))}］</span>` : '';
  const caseTags = l?.場合分け?.length ? tags(l.場合分け, CASE) : '';
  const techTags = l ? tags([...(l.評価 || []), ...(l.最大最小 || []), ...(l['対称・不変'] || [])], TECH) : '';
  return `
  <section class="pv-ess">
    <h2>${sub}本質</h2>
    <div class="ess-row">${essChip(it.本質主, true)}${(it.本質副 || []).map(x => essChip(x, false)).join('')}</div>
    ${it.本質文 ? `<p class="pv-line">${rich(it.本質文)}</p>` : ''}
    <dl class="pv-dl">
      ${it.きっかけ || it.最初の一手 ? `<dt>着手</dt><dd>${it.きっかけ ? `${rich(it.きっかけ)} を見て、` : ''}${rich(it.最初の一手 || '')}</dd>` : ''}
      ${it.罠 && it.罠 !== '-' ? `<dt>罠</dt><dd>${rich(it.罠)}</dd>` : ''}
      ${it.典型名 && it.典型名 !== '-' ? `<dt>典型</dt><dd>${esc(it.典型名)}</dd>` : ''}
      ${it.出題意図 ? `<dt>出題意図</dt><dd>${esc(it.出題意図)}</dd>` : ''}
    </dl>
  </section>

  ${c.設定 ? `<section>
    <h2>${sub}問題の設定</h2>
    <dl class="pv-dl wide">
      <dt>与えられるもの</dt><dd>${rich(s.与える || '')}</dd>
      <dt>自分で置くもの</dt><dd>${rich(s.置く || '')}</dd>
      <dt>使う条件</dt><dd>${rich(s.条件 || '')}</dd>
      <dt>求めるもの</dt><dd>${rich(s.求める || '')}</dd>
    </dl>
  </section>` : ''}

  ${c.構造?.length ? `<section>
    <h2>${sub}解き方の流れ</h2>
    <ol class="pv-flow">${c.構造.map(x => `<li>${rich(x)}</li>`).join('')}</ol>
  </section>` : ''}

  ${c.特徴 ? `<section>
    <h2>${sub}特徴</h2>
    <dl class="pv-dl wide feat">
      <dt>必須構造<small>A</small></dt><dd>${rich(f.A || '')}</dd>
      <dt>重要構造<small>B</small></dt><dd>${rich(f.B || '')}</dd>
      <dt>発展した形<small>C</small></dt><dd>${rich(f.C || '')}</dd>
      <dt>表面の特徴<small>D</small></dt><dd>${rich(f.D || '')}</dd>
    </dl>
  </section>` : ''}

  ${l ? `<section>
    <h2>${sub}手ごたえの目安</h2>
    <div class="pv-stats">
      <div><span>手の止まりやすさ</span><b>${esc(STOP[l.手止まり] || '')}</b></div>
      <div><span>計算量</span><b>${nandoDots(l.計算量, 5)} ${l.計算量}／5</b></div>
      <div><span>小問のつながり</span><b>${esc(LEAD[l.誘導] || l.誘導 || '')}</b></div>
      <div><span>問われ方</span><b>${esc(LOGIC[l.論理] || l.論理 || '')}</b></div>
      ${it.典型度 ? `<div><span>典型度</span><b>${esc(TYPICAL[it.典型度] || it.典型度)}</b></div>` : ''}
      <div><span>問題文</span><b>${esc({ 短: '短い（2行前後）', 中: 'ふつう（3〜5行）', 長: '長い（6行以上）' }[String(l.問題文).slice(0, 1)] || l.問題文)}${/図/.test(l.問題文) ? '・図あり' : /表/.test(l.問題文) ? '・表あり' : ''}</b></div>
    </div>
    ${caseTags ? `<p class="pv-tags"><span>場合分けのきっかけ</span>${caseTags}</p>` : ''}
    ${techTags ? `<p class="pv-tags"><span>使う技法</span>${techTags}</p>` : ''}
  </section>` : ''}

  ${c.一般化 ? `<section><h2>${sub}数値や条件を変えたら</h2><p class="pv-line">${rich(c.一般化)}</p></section>` : ''}

  <section class="pv-sim">
    <div class="sec-head"><h2>${sub}類題</h2><p>類似度は100点満点（構造30・解法25・条件20・求めるもの15・単元10）。難易度は、この問題を★3としたときの比べ。</p></div>
    ${sim.length ? `<ol class="sims">${sim.map((x, i) => simRow(x, i + 1)).join('')}</ol>`
      : '<p class="muted">分析済みの問題の中に、類似度50点以上の問題はありません。下の「他大学で探す」を使ってください。</p>'}
  </section>

  <section>
    <h2>${sub}他大学で探す</h2>
    ${c.検索語?.length ? `<p class="muted">押すと検索語をコピーします。</p><p class="pv-words">${c.検索語.map(w => `<button type="button" class="tg btn-tg" data-copy="${esc(w)}">${esc(w)}</button>`).join('')}</p>` : ''}
    <button class="btn" data-ask="${esc(it.uid)}">Claudeに他大学の類題を探してもらう</button>
  </section>`;
}

function simRow(x, rank) {
  const it = x.it;
  const { univ, year } = splitKey(it.key);
  const lastC = S.store.qLast(it.key, it.n);
  return `<li class="sim">
    <a class="sim-main" href="${qHref(it.key, it.n)}">
      <span class="sim-rank">${rank}</span>
      <span class="sim-title"><b>${year}年 第${it.n}問${it.sub ? `［${esc(subLabel(it.sub))}］` : ''}</b><small>${esc(univ)}・${esc(fieldOfItem(it))}　${esc(it.card?.題材 || it.題材)}</small></span>
      <span class="sim-score"><b>${x.score}</b><small>${esc(bandOf(x.score))}</small></span>
      <span class="sim-star">${stars(x.star)}${lastC ? `<span class="rm r-${esc(lastC.result)}" title="自分の最新の結果">${RESULT[lastC.result]?.mark || ''}</span>` : ''}</span>
    </a>
    ${x.curated ? `<p class="sim-cur"><b>${esc(x.curated.関係)}</b>${rich(x.curated.共通)}</p>` : ''}
    ${x.reasons.length ? `<p class="sim-why">${x.reasons.map(([k, v]) => `<span class="tg"><i>${esc(k)}</i>${esc(v)}</span>`).join('')}</p>` : ''}
    ${it.本質文 ? `<p class="sim-how">${rich(it.本質文)}</p>` : ''}
  </li>`;
}

