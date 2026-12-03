// 1問ごとの分析ページ（自分用）。タブ：分析・類題・問題・記録
import { S, analysisOf, fileAt, getText, qnFor, fieldOf } from './core.js';
import { esc, toast, copyText, baseName, confirmBox } from './ui.js';
import { splitKey, subjectColor, answerType } from './catalog.js';
import { RESULT } from './store.js';
import { renderMarkdown } from './md.js';
import { qDialog, subjHref } from './views-subject.js';
import { submitJob } from './views-more.js';
import { buildSimilarJob } from './claude.js';
import { qHref, subLabel } from './analysis.js';
import { headMeta, tabBar, bindTabs, tabFromArg, analysisPane, similarPane, simCount, bindSims, hydrate, problemText, fetchProblemText, TEXT_BRANCH } from './problem-parts.js';

const href = (name, arg = '') => `#/${name}${arg !== '' ? '/' + encodeURIComponent(arg) : ''}`;

export function problemView(el, arg) {
  const [main] = String(arg || '').split('/');
  const parts = main.split('|');
  const n = +parts.pop();
  const key = parts.join('|');
  const { univ, subject, year } = splitKey(key);
  const items = analysisOf(key, n);
  const exam = S.cat.byKey.get(key);
  const qn = qnFor(univ, subject) || 5;
  const tries = S.store.qTries(key, n);
  const last = tries[tries.length - 1];
  const answers = (S.cat.answers.get(key) || []).filter(f => ['解説', 'Claude解答', '模範解答', '類題'].includes(answerType(f.path)))
    .filter(f => !/第\d+問/.test(baseName(f.path)) || baseName(f.path).includes(`第${n}問`));
  const textFile = fileAt(`${univ}/${subject}/問題文/${year}.md`);

  if (!items.length && !exam) {
    el.innerHTML = `<section><p>この問題の分析はまだありません。</p><a class="btn" href="${href('exam', key)}">過去問の画面へ</a></section>`;
    return;
  }

  const tabs = [
    ...(items.length ? [{ id: 'ana', label: '分析' }, { id: 'sim', label: '類題', count: simCount(items) }] : []),
    { id: 'text', label: '問題' },
    { id: 'rec', label: '記録', count: tries.length || null },
  ];
  const cur = tabFromArg(arg, tabs.map(t => t.id));
  const mark = it => { const l = S.store.qLast(it.key, it.n); return l ? `<span class="rm r-${esc(l.result)}" title="自分の最新の結果">${RESULT[l.result]?.mark || ''}</span>` : ''; };

  el.innerHTML = `<div class="exam-wrap pv" style="--sc:${subjectColor(subject)}">
  <header class="exam-head">
    <p class="crumb"><a href="${subjHref(univ, subject)}">${esc(univ)} ${esc(subject)}</a> ／ <a href="${href('exam', key)}">${year ?? ''}年</a></p>
    <div class="toolbar"><h1>第${n}問</h1>${last ? `<span class="rm big r-${esc(last.result)}" title="最新の結果">${RESULT[last.result]?.mark || '・'}</span>` : ''}</div>
    ${headMeta(items, fieldOf(key, n))}
    <div class="pv-acts">
      <button class="btn sm primary" data-act="rec">結果を記録</button>
      ${exam ? `<a class="btn sm" href="${href('file', exam.files[0].path)}">問題PDF</a>` : ''}
      ${answers.map(f => `<a class="btn sm" href="${href('file', f.path)}">${esc(answerType(f.path))}${/第\d+問/.test(baseName(f.path)) ? '' : `（${year}年）`}</a>`).join('')}
    </div>
    <p class="pager">${n > 1 ? `<a href="${qHref(key, n - 1)}">← 第${n - 1}問</a>` : '<span></span>'}${n < qn ? `<a href="${qHref(key, n + 1)}">第${n + 1}問 →</a>` : ''}</p>
  </header>

  ${tabBar(tabs, cur)}

  ${items.length ? `<div class="pv-pane" data-pane="ana">${analysisPane(items)}</div>
  <div class="pv-pane" data-pane="sim">${similarPane(items, { mark, after: findMore })}</div>` : ''}

  <div class="pv-pane" data-pane="text"><section class="pv-text">
    <div id="ptext" class="md"><p class="muted">問題文を読み込んでいます…</p></div>
    ${exam ? `<p><a class="btn sm" href="${href('file', exam.files[0].path)}">問題PDFを開く</a></p>` : ''}
  </section></div>

  <div class="pv-pane" data-pane="rec"><section>
    ${tries.length ? `<ul class="pv-tries">${[...tries].reverse().map(t => `<li><span class="rm r-${esc(t.result)}">${RESULT[t.result]?.mark || '・'}</span><span>${esc(t.date || '日付なし')}${t.score !== '' && t.score != null ? `　${esc(t.score)}/${esc(t.max)}` : ''}${t.minutes ? `　${esc(t.minutes)}分` : ''}${t.memo ? `<small>${esc(t.memo)}</small>` : ''}</span></li>`).join('')}</ul>`
      : '<p class="muted">この大問の記録はまだありません。</p>'}
    <p><button class="btn sm primary" data-act="rec">結果を記録</button></p>
  </section></div>
  </div>`;

  bindTabs(el, `#/q/${encodeURIComponent(`${key}|${n}`)}`, tabs, cur);
  bindSims(el);

  let alive = true;
  (async () => {
    try {
      await hydrate(el, () => alive);
      if (!alive) return;
      // 一橋大は main（一覧にある）、ほかの大学は書き起こし用のブランチから読む
      const all = textFile ? await getText(textFile) : await fetchProblemText(S.cfg, univ, subject, year, [TEXT_BRANCH]);
      const t = all ? problemText(all, n) : '';
      if (!alive) return;
      el.querySelector('#ptext').innerHTML = t ? renderMarkdown(t)
        : `<p class="muted">${all ? 'この大問の問題文が見つかりません。' : '問題文のテキストはまだありません。'}問題PDFを開いてください。</p>`;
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

// 類題タブの下：まだ分析していない大学から探す
function findMore(it) {
  const c = it.card || {};
  return `<div class="pv-find">
    <h3>他大学で探す</h3>
    ${c.検索語?.length ? `<p class="muted">押すと検索語をコピーします。</p><p class="pv-words">${c.検索語.map(w => `<button type="button" class="tg btn-tg" data-copy="${esc(w)}">${esc(w)}</button>`).join('')}</p>` : ''}
    <button class="btn sm" data-ask="${esc(it.uid)}">Claudeに他大学の類題を探してもらう</button>
  </div>`;
}
