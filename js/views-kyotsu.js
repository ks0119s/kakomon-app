// 共通テストのページ（#/kt）。中心は「解答を入力して自動採点」と「得点の推移」
// #/kt 科目ごとの推移 → #/kt/<科目> グラフと得点一覧 → #/kt/<科目|年|区分> 解答欄と結果
import { S, uploadBytes, uploadText, fileAt, refresh } from './core.js';
import { esc, toast, dialog, confirmBox, baseName, kb, uid, today, md, copyToast, options, whileUploading } from './ui.js';
import { fileButtons, download } from './files.js';
import { href } from './routes.js';
import { scoreChart, radarSvg, barsHtml } from './charts.js';
import {
  KT_SUBJECTS, KINDS, ROLES, KT_FULL, ktKey, ktPath, parseKtName, ktFiles, itemsOf, ktYears, countBy, partRows, circled,
  liveTries, scoreOf, subjectsOf, moveSubject, grade, numbersOf, applyTry, removeTry, scoredExams, statsOf, splitClassReply, applyClass, rateStats, weakPoints, themesOf, KT_DIR,
} from './kyotsu.js';
import { buildKtJob, ktAsked, ktPrompt, claudeLink } from './claude.js';
import { submitJob } from './views-claude.js';

const ktHref = (...a) => href('kt', a.join('|'));
const files = () => ktFiles(S.files);
const data = () => S.kt.data;
const hasQ = list => (list || []).some(f => f.role === '問題');

export function ktView(el, arg) {
  const [subject, year, kind] = String(arg || '').split('|');
  if (!KT_SUBJECTS[subject]) return homeView(el);
  sorting = false;
  if (+year) return examView(el, subject, +year, kind === '追試' ? '追試' : '本試');
  return subjectView(el, subject);
}

// ---------- 推移のグラフ ----------
const legend = '<p class="kt-legend"><span>●本試</span><span>○追試</span></p>';

// 年度順：本試と追試を1本の線にまとめ、同じ年度は本試→追試の順。得点のある回だけを並べる
function byYear(subject, links) {
  const list = scoredExams(data(), subject).sort((a, b) => a.year - b.year || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  return {
    labels: list.map(x => `'${String(x.year).slice(2)}${x.kind[0]}`),
    series: [{ pts: list.map(x => ({ y: x.score, hollow: x.kind === '追試', tip: `${x.year}年${x.kind} ${x.score}点`, href: links ? ktHref(subject, x.year, x.kind) : '' })) }],
    max: KT_FULL[subject], links,
  };
}

// 解いた順：採点は1回ずつ。手で入れた点は入れた日があるものだけ
function byTime(subject) {
  const list = [];
  for (const [key, e] of Object.entries(data().exams)) {
    const [s, year, kind] = key.split('|');
    if (s !== subject) continue;
    const tries = liveTries(e);
    if (tries.length) for (const t of tries) list.push({ date: t.date, order: t.id, score: t.score, year, kind });
    else if (e.date && scoreOf(e) != null) list.push({ date: e.date, order: '', score: scoreOf(e), year, kind });
  }
  list.sort((a, b) => a.date.localeCompare(b.date) || a.order.localeCompare(b.order));
  return {
    labels: list.map(x => md(x.date)),
    series: [{ pts: list.map(x => ({ y: x.score, hollow: x.kind === '追試', tip: `${md(x.date)} ${x.year}年${x.kind} ${x.score}点`, href: ktHref(subject, x.year, x.kind) })) }],
    max: KT_FULL[subject],
  };
}

const statLine = subject => {
  const st = statsOf(data(), subject);
  return st.n ? `平均 <b>${st.avg}</b>　最高 <b>${st.best}</b>　${st.n}回　<small>${KT_FULL[subject]}点満点</small>` : 'まだ得点がありません';
};

let sorting = false; // 科目の並び替え中

function homeView(el) {
  const list = subjectsOf(data());
  const card = s => `<section><a class="kt-card" href="${ktHref(s)}">
    <div class="kt-cardhead"><h2>${s}</h2><p>${statLine(s)}</p></div>
    ${statsOf(data(), s).n ? `<div class="chart kt-chart mini" data-s="${s}"></div>` : ''}
  </a></section>`;
  const move = (s, step, mark, off) => `<button type="button" class="btn" data-s="${s}" data-move="${step}" aria-label="${s}を${step < 0 ? '上' : '下'}へ"${off ? ' disabled' : ''}>${mark}</button>`;
  const row = (s, i) => `<li><span>${s}</span>${move(s, -1, '↑', i === 0)}${move(s, 1, '↓', i === list.length - 1)}</li>`;
  el.innerHTML = `<div class="kt-page">
  <header class="kt-top kt-head"><h1>共通テスト</h1>
    <button type="button" class="btn sm" data-act="sort">${sorting ? '完了' : '並び替え'}</button></header>
  ${sorting ? `<section><ol class="kt-sort">${list.map(row).join('')}</ol></section>` : list.map(card).join('')}</div>`;
  for (const box of el.querySelectorAll('.chart[data-s]')) scoreChart(box, byYear(box.dataset.s, false));
  el.onclick = e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.act === 'sort') sorting = !sorting;
    else if (t.dataset.move) S.kt.mutate(d => moveSubject(d, t.dataset.s, +t.dataset.move));
    else return;
    S.rerender(true);
  };
}

// ---------- 分析の表（黒一色） ----------
const table = (head, rows, numCols = []) => `<table class="kt-tbl">
  <thead><tr>${head.map((h, i) => `<th${numCols.includes(i) ? ' class="n"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${numCols.includes(i) ? ' class="n"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

// 内訳の図。項目は決まった一覧。一覧にない値と未入力は、図の下に数だけ書く
// rate があれば長さは率（間違い÷出題）、なければ間違いの数
// balance（分野・時代など）で5〜8項目ならレーダーチャート、ほかは多い順の横棒
function breakdown(items, k, opts, { rate, balance } = {}) {
  const counts = countBy(items, k, opts);
  const rows = counts.slice(0, opts.length).map(([name, all]) => {
    if (!rate) return { name, v: all, num: all, unit: '問', sub: '', faded: !all };
    const c = rate.by[k].get(name) || { n: 0, miss: 0 };
    if (!c.n) return { name, v: 0, num: '—', unit: '', sub: '出題なし', faded: true, few: true, miss: 0 };
    const v = c.miss / c.n;
    return { name, v, num: Math.round(v * 100), unit: '%', sub: `${c.miss}/${c.n}問${all === c.miss ? '' : `・全${all}`}`, few: c.n < 5, miss: c.miss };
  });
  const base = rate ? rate.miss / rate.n : null;
  const rest = counts.slice(opts.length).map(([name, n]) => `${name} ${n}問`).join('、');
  let fig;
  if (balance && rows.length >= 5 && rows.length <= 8) fig = radarSvg(rows, base);
  else {
    // 横棒は、出題が少ない項目（率がぶれる）を薄くして下に置く
    const sorted = [...rows].sort((a, b) => (a.few || 0) - (b.few || 0) || b.v - a.v || (b.miss || 0) - (a.miss || 0));
    fig = barsHtml(sorted.map(r => ({ ...r, faded: r.faded || r.few })), base);
  }
  return fig + (rest ? `<p class="muted kt-rest">ほかに ${esc(rest)}</p>` : '');
}

// 今の弱点と様子見（「間違いの分析」のいちばん上）
function weakHtml(subject, w) {
  if (!w.ready) return `<h3>今の弱点</h3><p class="muted">全問の分類がある回が3回分たまると出ます（今は${w.exams}回分）。</p>`;
  const p = v => Math.round(v * 100);
  const why = r => (r.rate != null ? `${p(r.rate)}%（${r.miss}/${r.n}問・${r.at}回）` : `間違いの${p(r.share)}%（${r.miss}問・${r.at}回）`);
  const rows = l => table(['項目', '根拠'], l.map(r => [r.name, why(r)]));
  return `<h3>今の弱点</h3>${w.weak.length ? rows(w.weak) : '<p class="muted">はっきりした弱点は、今はありません。</p>'}
    ${w.watch.length ? `<h3>様子見</h3>${rows(w.watch)}` : ''}
    <p class="muted">弱点は、落とす率が全体（${p(w.base)}%）より5ポイント以上高く、出題10問以上・別々の3回以上で間違えた項目です。出題や回数が足りないものは様子見にします。「まとまり」は出題数を数えていないので、10問以上あって間違いの4分の1以上を占めるものだけを出します。</p>`;
}

function analysis(subject) {
  const spec = KT_SUBJECTS[subject];
  const items = itemsOf(data(), subject);
  if (!items.length) return '<p class="muted">まだ記録がありません。解答を採点すると、間違えた問題がここに集まります。</p>';
  const exams = [...new Set(items.map(x => x.exam))].sort((a, b) => b.localeCompare(a, 'ja'));
  const byExam = exams.map(key => {
    const [, y, kind] = key.split('|');
    const m = data().exams[key] || {};
    const n = items.filter(x => x.exam === key).length;
    const sc = scoreOf(m);
    return [`${y} ${kind}`, m.total ? `${n}/${m.total}` : String(n), sc != null ? `${sc}点` : ''];
  });
  const blocks = [['回ごと', table(['回', '間違い', '得点'], byExam, [1, 2])]];
  const rate = rateStats(data(), subject);
  const pct = c => (c?.n ? `${Math.round((c.miss / c.n) * 100)}%` : '');
  // 全問の分類がある回があれば、分野などは率で比べる
  for (const d of spec.dims) blocks.push([`${d.label}別`, breakdown(items, d.k, d.opts, { rate: rate.exams ? rate : null, balance: true })]);
  if (items.some(x => x.cause)) blocks.push(['原因別', breakdown(items, 'cause', spec.causes)]);
  const w = weakPoints(data(), subject);
  if (w.themeExams) blocks.push(['まとまり別', table(['まとまり', '間違い', '出た回'], w.themes.map(t => [t.name, `${t.miss}問`, `${t.at}/${w.themeExams}回`]), [1, 2])]);
  if (spec.wrongField) {
    const wrong = items.filter(x => x.wrongField);
    if (wrong.length) blocks.push(['誤答の分野が正解と違った', breakdown(wrong, 'wrongField', spec.dims.find(d => d.k === 'field').opts)]);
  }
  const topics = spec.topic ? items.filter(x => x.topic) : [];
  const dim = spec.dims[0]; // 日本史・世界史は時代、生物基礎・化学基礎は分野の順に並べる
  const rank = x => (dim.opts.indexOf(x[dim.k]) + 1) || 99;
  const part = rate.exams && rate.exams < exams.length;
  return `<p class="kt-total">間違い ${items.length}問（${exams.length}回分${rate.exams && !part ? `・全${rate.n}問の${pct(rate)}` : ''}）</p>
    ${weakHtml(subject, w)}
    ${rate.exams ? `<p class="muted">率は、出題された問題のうち間違えた割合です。点線と縦の線は全体の率で、それを超える項目が弱点の目安です。${part ? `率は、全問の分類がある${rate.exams}回分で数えています（全体は${pct(rate)}）。` : ''}薄い横棒は出題が5問未満なので、参考程度です。</p>` : ''}
    <div class="kt-grid">${blocks.map(([t, h]) => `<div><h3>${t}</h3>${h}</div>`).join('')}</div>
    ${topics.length ? `<h3>間違えた内容</h3>${table([dim.label, '内容', '回・番号'],
      [...topics].sort((a, b) => rank(a) - rank(b)).map(x => {
        const [, y, kind] = x.exam.split('|');
        return [x[dim.k] || '未分類', x.topic, `${y} ${kind} ${x.q}`];
      }))}` : ''}`;
}


// ---------- 科目のページ ----------
let trendMode = 'year';

function subjectView(el, subject) {
  const fs = files();
  const items = itemsOf(data(), subject);
  const years = ktYears(subject, fs, data());
  const cell = (y, kind) => {
    const key = ktKey(subject, y, kind);
    const e = data().exams[key];
    const sc = scoreOf(e);
    const n = liveTries(e).length;
    const v = sc != null ? `<b>${sc}</b>${n > 1 ? `<small>${n}回目</small>` : ''}` : '<span class="kt-none">—</span>';
    return `<td><a href="${ktHref(subject, y, kind)}" aria-label="${y}年${kind} ${sc != null ? sc + '点' : '未記録'}">${v}</a></td>`;
  };
  el.innerHTML = `<div class="kt-page">
    <header class="kt-top">
      <p><a href="#/kt">← 共通テスト</a></p>
      <h1>${subject}</h1>
      <p>${statLine(subject)}</p>
    </header>
    <section>
      <div class="kt-head"><h2>得点の推移</h2>
        <div class="kt-switch" role="group" aria-label="並べ方">${[['year', '年度順'], ['time', '解いた順']].map(([v, t]) =>
          `<button type="button" data-mode="${v}" aria-pressed="${trendMode === v}">${t}</button>`).join('')}</div>
      </div>
      ${legend}
      <div class="chart kt-chart" id="trend"></div>
    </section>
    <section>
      <h2>得点一覧</h2>
      <p class="muted">回を押すと、解答を入力できます。${(KT_SUBJECTS[subject].firstYear || 0) > 2020 ? '' : '2020年度まではセンター試験です。'}</p>
      <table class="kt-tbl kt-years">
        <thead><tr><th>年度</th><th>本試</th><th>追試</th></tr></thead>
        <tbody>${years.map(y => `<tr><th scope="row">${y}</th>${KINDS.map(k => cell(y, k)).join('')}</tr>`).join('')}</tbody>
      </table>
    </section>
    <section><details><summary>間違いの分析（${items.length}問）</summary>${analysis(subject)}</details></section>
    <section><details><summary>過去問PDFを追加する</summary>
      <form id="ktu" class="form">
        <label>PDF（複数可）<input type="file" name="file" multiple accept=".pdf" required></label>
        <p class="muted">ファイル名から年度（西暦）・本試/追試・問題/正解を読み取り、名前をそろえて保存します。本試/追試が書かれていなければ本試、問題/正解がなければ問題にします。</p>
        <button class="btn primary">GitHubにアップロード</button>
      </form>
    </details></section>
  </div>`;
  const t = trendMode === 'year' ? byYear(subject, true) : byTime(subject);
  const box = el.querySelector('#trend');
  if (t.series.some(s => s.pts.some(Boolean))) scoreChart(box, t);
  else box.outerHTML = `<p class="muted">${trendMode === 'time' && statsOf(data(), subject).n ? '日付のある記録がまだありません。' : 'まだ得点がありません。下の表から回を選んで採点すると、ここにグラフが出ます。'}</p>`;
  const f = el.querySelector('#ktu');
  f.onsubmit = e => { e.preventDefault(); upload(f, subject, {}); };
  el.onclick = e => {
    const b = e.target.closest('[data-mode]');
    if (b && b.dataset.mode !== trendMode) { trendMode = b.dataset.mode; S.rerender(true); }
  };
}

// fixed：年度・区分・種類が画面で決まっているときの指定
async function upload(form, subject, fixed) {
  const picked = [...form.file.files];
  if (!picked.length) return toast('ファイルを選んでください');
  const role = fixed.role || form.role?.value;
  const plan = [], bad = [];
  for (const file of picked) {
    const p = parseKtName(file.name);
    const year = fixed.year || p.year;
    if (!year || !/\.pdf$/i.test(file.name)) { bad.push(file.name); continue; }
    plan.push({ file, path: ktPath(subject, year, fixed.kind || p.kind || '本試', role || p.role || '問題') });
  }
  if (bad.length) return toast(`年度を読み取れないか、PDFではありません：${bad.join('、')}`, 6000);
  if (new Set(plan.map(x => x.path)).size !== plan.length) return toast('同じ保存先になるファイルがあります。名前を分けてください', 6000);
  const lines = plan.map(x => `${x.file.name}\n　→ ${baseName(x.path)}${fileAt(x.path) ? '（上書き）' : ''}`).join('\n');
  if (!(await confirmBox(`この名前で保存します。\n${lines}`, 'アップロード'))) return;
  await whileUploading(form.querySelector('button'), async progress => {
    for (let i = 0; i < plan.length; i++) {
      progress(i + 1, plan.length);
      await uploadBytes(plan[i].path, new Uint8Array(await plan[i].file.arrayBuffer()), `アプリ: ${baseName(plan[i].path)} を追加`);
    }
    toast(`${plan.length}件アップロードしました`);
    S.rerender(true);
  });
}

// ---------- 解答欄の下書き（端末に残すので、PDFを開いて戻っても消えない） ----------
const DRAFT = 'kk-kt-draft';
let memDrafts = {};
function drafts() {
  try { return JSON.parse(localStorage.getItem(DRAFT)) || {}; } catch { return memDrafts; }
}
function setDraft(key, d) {
  const all = drafts();
  if (d) all[key] = d; else delete all[key];
  memDrafts = all;
  try { localStorage.setItem(DRAFT, JSON.stringify(all)); } catch { /* 保存できない環境 */ }
}

const CHOICES = [...'1234567890'];

function sheetHtml(k, draft, hasTries) {
  const nums = numbersOf(k);
  const row = (q, any) => `<div class="ms-row" data-q="${q}"><span class="ms-q">${q}${any ? '<small>順不同</small>' : ''}</span><span class="ms-c">${
    CHOICES.map(c => `<button type="button" data-c="${c}" aria-pressed="${draft.a[q] === c}" aria-label="解答番号${q}に${c}">${c}</button>`).join('')}</span></div>`;
  return `<section id="sheet">
    <h2>${draft.edit ? '入力を直す' : '解答を入力'}</h2>
    <p class="muted">選んだ番号を押します。もう一度押すと取り消せます。</p>
    ${k.parts.map((p, i) => `<h3>第${i + 1}問<small>　${p.points}点</small></h3>${p.units.map(u => u.q.map(q => row(q, u.any)).join('')).join('')}`).join('')}
    <div class="ms-bar">
      <span id="ms-count">${nums.filter(q => draft.a[q]).length} / ${nums.length}</span>
      <span class="ms-acts">${hasTries ? '<button type="button" class="btn" data-act="cancel">やめる</button>' : ''}
      <button type="button" class="btn primary" data-act="grade">採点する</button></span>
    </div>
  </section>`;
}

// 採点のあと：Claude に解説と分類を頼むボタンと、できた解説
const EXTRA_HINT = '正解した問題も解説してほしいときは、文の最後の行に番号を書き足してから送ります。';
const ASK_HINT = '正解した問題の解説も、頼むときに番号を入れると足せます。';

function askHtml(key, nWrong, asked, hasProblem) {
  const link = claudeLink(S.cfg.repo, ktPrompt(S.cfg.repo, key));
  const open = asked.explain ? `<a class="btn primary" href="${href('file', asked.explain.path)}">解説を読む</a>` : '';
  if (asked.pending) return `<div class="ms-ask">
    <p>依頼を保存しました。自動処理が終わると、解説と分類が入ります。始まらないときは Claude に文を送ります。</p>
    <div class="row">
      <button type="button" class="btn primary" data-act="reload">反映を確かめる</button>
      <a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Claudeを開く（文は入力済み）</a>
      <button type="button" class="btn" data-act="copyask">文をコピー</button>
    </div>
    <p class="muted">${EXTRA_HINT}</p>
    ${open ? `<div class="row">${open}</div>` : ''}
  </div>`;
  if (!hasProblem) return `<div class="ms-ask">${open ? `<div class="row">${open}</div>` : ''}
    <p class="muted">この回の問題PDFがないので、解説は頼めません。上の「問題と正解」から追加してください。</p></div>`;
  const spec = KT_SUBJECTS[key.split('|')[0]];
  const classNames = [...spec.dims.map(d => d.label), ...(spec.topic ? ['内容'] : []), ...(spec.themes ? ['まとまり'] : []), '原因'].join('・');
  return `<div class="ms-ask">
    <div class="row">${open}<button type="button" class="btn${asked.explain ? '' : ' primary'}" data-act="ask">${asked.explain ? 'もう一度頼む' : 'Claudeに解説と分類を頼む'}</button></div>
    ${asked.explain ? '' : `<p class="muted">${nWrong ? `間違えた${nWrong}問の解説を作り、${classNames}を「間違えた問題」に入れます。` : ''}${ASK_HINT}</p>`}
  </div>`;
}

// 依頼を作る。追加の番号を聞き、APIキーがあれば、その場で作ることも選べる
async function askClaude(subject, key, k, list, last) {
  const g = grade(k, last.answers);
  const pdf = role => list.find(f => f.role === role)?.path;
  const job = buildKtJob({
    key, spec: KT_SUBJECTS[subject], score: g.score, full: g.full, problem: pdf('問題'), correctPdf: pdf('正解'),
    wrong: g.rows.filter(r => !r.ok).map(r => ({ q: r.q, mine: circled(r.mine), correct: circled(r.correct) })),
  });
  job.sentence = ktPrompt(S.cfg.repo, key);
  job.hint = EXTRA_HINT;
  const wrongCount = g.rows.filter(r => !r.ok).length;
  job.save = async (out, head) => {
    const { md: text, list: classes } = splitClassReply(out);
    await uploadText(job.outputs[0], head + text + '\n', `アプリ: ${job.title}の解説`);
    if (!wrongCount) return '解説を保存しました';
    if (!classes) return '解説は保存しました。分類は読み取れませんでした';
    S.kt.mutate(d => applyClass(d, key, classes));
    return '解説を保存して、分類を入れました';
  };
  const api = !!S.cfg.apiKey;
  let extra = '';
  const go = await dialog(`<h2>解説と分類を頼む</h2><p class="muted">${esc(job.title)}</p>
    ${api ? '<p>「今すぐ作る」はこの画面で作ります（API利用料がかかります）。</p>' : ''}
    <div class="form"><label>追加で解説してほしい番号（任意）<input name="extra" placeholder="例：5、8"></label></div>
    <div class="row end">
      <button type="button" class="btn" data-close="">キャンセル</button>
      <button type="button" class="btn${api ? '' : ' primary'}" data-close="queue">GitHub経由で依頼</button>
      ${api ? '<button type="button" class="btn primary" data-close="api">今すぐ作る（API）</button>' : ''}
    </div>`, d => {
    const input = d.querySelector('[name=extra]');
    input.oninput = () => { extra = input.value.trim(); };
  });
  if (!go) return;
  if (extra) {
    job.wish = `正解した解答番号 ${extra} の解説も足してください（分類には入れません）。`;
    job.hint = '';
  } else if (go === 'api' && !wrongCount) return toast('解説してほしい番号を入れてください');
  if (S.kt.dirty) await S.kt.save(); // Claude が読む記録を先に保存する
  return submitJob(job, go);
}

function resultHtml(k, tries, ask) {
  const last = tries[tries.length - 1];
  const g = grade(k, last.answers);
  const right = g.rows.filter(r => r.ok).length;
  const num = v => (Number.isInteger(v) ? v : v.toFixed(1));
  const body = g.parts.map((p, i) => `<tr class="ms-part"><th colspan="5">第${i + 1}問　${num(p.got)} / ${p.points}点</th></tr>` +
    p.units.map(u => u.rows.map((r, j) => `<tr${r.ok ? '' : ' class="ng"'}>
      <td>${r.q}</td><td>${esc(circled(r.mine) || '—')}</td><td>${esc(circled(r.correct))}${u.any ? '<small>順不同</small>' : ''}</td><td>${r.ok ? '○' : '×'}</td>
      ${j === 0 ? `<td class="n" rowspan="${u.rows.length}">${num(u.got)}<small>/${u.p}</small></td>` : ''}</tr>`).join('')).join('')).join('');
  return `<section id="result">
    <h2>結果</h2>
    <p class="kt-score"><b>${num(g.score)}</b> / ${g.full}点</p>
    <p>正解 ${right} / ${g.rows.length}問　${md(last.date)}に解答</p>
    ${askHtml(ask.key, g.rows.length - right, ask.asked, ask.hasProblem)}
    <table class="kt-tbl ms-res">
      <thead><tr><th>番号</th><th>自分</th><th>正解</th><th>判定</th><th class="n">点</th></tr></thead>
      <tbody>${body}</tbody>
    </table>
    <div class="row ms-after">
      <button type="button" class="btn" data-act="fix">入力を直す</button>
      <button type="button" class="btn primary" data-act="again">もう一度解く</button>
    </div>
    <h3>これまでの採点</h3>
    <table class="kt-tbl"><tbody>${tries.map((t, i) => `<tr><td>${i + 1}回目</td><td>${md(t.date)}</td><td class="n">${num(t.score)}点</td>
      <td class="n"><button type="button" class="btn sm" data-deltry="${t.id}">消す</button></td></tr>`).join('')}</tbody></table>
  </section>`;
}

// ---------- 1回分のページ ----------
function examView(el, subject, year, kind) {
  const spec = KT_SUBJECTS[subject];
  const key = ktKey(subject, year, kind);
  const fs = files();
  const list = fs.get(key) || [];
  const meta = data().exams[key] || {};
  const items = itemsOf(data(), subject).filter(x => x.exam === key);
  const years = ktYears(subject, fs, data());
  const i = years.indexOf(year);
  const newer = years[i - 1], older = years[i + 1];
  const k = S.keys?.[key];
  const tries = liveTries(meta);
  const draft = k ? drafts()[key] || (tries.length ? null : { a: {}, edit: null }) : null;
  const parts = partRows(meta.parts, items, meta.first || (k ? numbersOf(k)[0] : 1));
  const asked = ktAsked(key, S.cat.requests, S.cat.answers.get(`${KT_DIR}|${subject}|${year}`) || []);
  const tags = x => spec.dims.map(d => x[d.k]).filter(Boolean).join('／') + (x.topic ? `　${x.topic}` : '') + (x.theme ? `［${themesOf(x).join('・')}］` : '') + (x.wrongField ? `（選んだ誤答は${x.wrongField}）` : '');

  const scoreForm = `<form id="sc" class="form"><div class="row">
      <label>得点<input type="number" inputmode="numeric" name="score" min="0" max="${KT_FULL[subject]}" value="${esc(scoreOf(meta) ?? '')}"></label>
      <label>解答数（問題の数）<input type="number" inputmode="numeric" name="total" min="0" max="60" value="${esc(meta.total ?? '')}"></label>
    </div></form>`;

  el.innerHTML = `<div class="kt-page">
  <header class="kt-top">
    <p><a href="${ktHref(subject)}">← ${subject}</a></p>
    <h1>${year}年 ${kind}</h1>
    <p class="kt-pager">${newer ? `<a href="${ktHref(subject, newer, kind)}">← ${newer}年</a>` : '<span></span>'}
      ${older ? `<a href="${ktHref(subject, older, kind)}">${older}年 →</a>` : ''}</p>
  </header>

  <section>
    <h2>問題と正解</h2>
    ${list.length ? `<ul class="files">${list.map(f => `<li><span class="t">${f.role}<small>${kb(f.size)}</small></span>
      <span class="acts">${fileButtons(f)}</span></li>`).join('')}</ul>`
      : '<p class="muted">この回のPDFはまだありません。</p>'}
    ${ROLES.every(r => list.some(f => f.role === r)) ? '' : `<details><summary>PDFを追加する</summary><form id="ktu" class="form upload">
      <div class="row">
        <label>種類<select name="role">${ROLES.map(r => `<option${list.some(f => f.role === r) ? '' : ' data-miss'}>${r}</option>`).join('')}</select></label>
        <label>PDF<input type="file" name="file" accept=".pdf" required></label>
      </div>
      <button class="btn">GitHubにアップロード</button>
    </form></details>`}
  </section>

  ${k ? (draft ? sheetHtml(k, draft, tries.length > 0) : resultHtml(k, tries, { key, asked, hasProblem: hasQ(list) })) : `<section>
    <h2>得点</h2>
    ${asked.explain ? `<div class="row"><a class="btn primary" href="${href('file', asked.explain.path)}">解説を読む</a></div>` : ''}
    <p class="muted">${S.keys ? 'この回は正解表がないので、得点は手で入れます。'
      : S.keysError ? `正解表を読み込めませんでした（${esc(S.keysError)}）。` : '正解表を読み込んでいます。'}</p>
    ${S.keys ? '' : '<div class="row"><button type="button" class="btn" data-act="reload">もう一度読み込む</button></div>'}
    ${scoreForm}
  </section>`}

  <section>
    <div class="toolbar"><h2>間違えた問題（${items.length}）</h2><button type="button" class="btn" data-act="add">追加</button></div>
    ${items.length ? `<table class="kt-tbl">
      <thead><tr><th>${spec.qLabel}</th><th>自分→正解</th><th>分類・原因</th><th></th></tr></thead>
      <tbody>${items.map(x => `<tr>
        <td>${x.q}</td>
        <td${(x.correct || '').length > 4 ? '' : ' class="nw"'}>${esc(x.mine || '—')}→${esc(x.correct || '—')}</td>
        <td>${esc(tags(x)) || '<span class="kt-none">未分類</span>'}${x.cause ? `<br>${esc(x.cause)}` : ''}${x.note ? `<br>${esc(x.note)}` : ''}</td>
        <td class="n"><button type="button" class="btn sm" data-edit="${x.q}">編集</button></td>
      </tr>`).join('')}</tbody></table>
      <p class="muted">「編集」で分野と原因を入れると、間違いの分析に出ます。</p>` : '<p class="muted">まだ記録がありません。</p>'}
    ${parts.length && items.length ? `<p class="kt-parts">大問別（間違い/問題数）：${parts.map(p => `${p.name} ${p.miss}/${p.size}`).join('、')}</p>` : ''}
  </section>

  ${k && !tries.length ? `<section><details><summary>採点せずに得点だけ記録する</summary>${scoreForm}</details></section>` : ''}
  </div>`;

  const miss = el.querySelector('#ktu option[data-miss]');
  if (miss) miss.selected = true;
  const up = el.querySelector('#ktu');
  if (up) up.onsubmit = e => { e.preventDefault(); upload(up, subject, { year, kind }); };

  const sc = el.querySelector('#sc');
  if (sc) {
    sc.onsubmit = e => e.preventDefault();
    sc.onchange = () => {
      const fd = new FormData(sc);
      const num = n => (fd.get(n) === '' ? null : +fd.get(n));
      const score = num('score');
      if (score != null && (score < 0 || score > KT_FULL[subject])) return toast(`得点は0〜${KT_FULL[subject]}で入れてください`);
      S.kt.mutate(d => {
        const old = d.exams[key] || {};
        const next = { ...old, score, total: num('total'), updatedAt: Date.now() };
        if (old.tries) next.manual = score; // 採点を消したあとに手で入れた点
        if (score !== scoreOf(old)) next.date = today();
        d.exams[key] = next;
      });
      toast('保存しました');
    };
  }

  const redraw = target => {
    S.rerender(true);
    document.querySelector(target)?.scrollIntoView();
  };

  el.onclick = async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.c) {
      const row = t.closest('.ms-row');
      const q = row.dataset.q;
      const d = drafts()[key] || draft;
      if (d.a[q] === t.dataset.c) delete d.a[q]; else d.a[q] = t.dataset.c;
      for (const b of row.querySelectorAll('button')) b.setAttribute('aria-pressed', String(d.a[q] === b.dataset.c));
      setDraft(key, d);
      draft.a = d.a;
      el.querySelector('#ms-count').textContent = `${numbersOf(k).filter(n => d.a[n]).length} / ${numbersOf(k).length}`;
      return;
    }
    if (t.dataset.dl) return download(t.dataset.dl);
    const act = t.dataset.act;
    if (act === 'grade') {
      const d = drafts()[key] || draft;
      const nums = numbersOf(k);
      const blank = nums.filter(n => !d.a[n]);
      if (blank.length === nums.length) return toast('解答を入力してください');
      if (blank.length && !(await confirmBox(`未入力が${blank.length}問あります（番号 ${blank.join('、')}）。\n不正解として採点しますか？`, '採点する'))) return;
      const old = liveTries(data().exams[key]).find(x => x.id === d.edit);
      const rec = { id: old?.id || uid(), date: old?.date || today(), answers: { ...d.a } };
      S.kt.mutate(dt => applyTry(dt, key, k, rec));
      setDraft(key, null);
      return redraw('#result');
    }
    if (act === 'cancel') { setDraft(key, null); return redraw('#result'); }
    if (act === 'fix') { const last = tries[tries.length - 1]; setDraft(key, { a: { ...last.answers }, edit: last.id }); return redraw('#sheet'); }
    if (act === 'again') { setDraft(key, { a: {}, edit: null }); return redraw('#sheet'); }
    if (t.dataset.deltry) {
      const n = tries.findIndex(x => x.id === t.dataset.deltry);
      if (!(await confirmBox(`${n + 1}回目の採点（${tries[n].score}点）を消しますか？\nこの採点で自動で入った「間違えた問題」も消えます。`, '消す'))) return;
      S.kt.mutate(dt => removeTry(dt, key, k, t.dataset.deltry));
      setDraft(key, null);
      return S.rerender(true);
    }
    if (act === 'copyask') return copyToast(ktPrompt(S.cfg.repo, key));
    if (act === 'reload') {
      t.disabled = true;
      try { await refresh(); toast('最新の状態にしました'); } catch (err) { toast('更新できません：' + err.message); }
      t.disabled = false;
      return S.rerender(true);
    }
    if (act === 'ask') {
      t.disabled = true;
      try { await askClaude(subject, key, k, list, tries[tries.length - 1]); } catch (err) { toast('依頼できません：' + err.message); }
      t.disabled = false;
      return;
    }
    if (act === 'add') return itemDialog(subject, key, null);
    if (t.dataset.edit) return itemDialog(subject, key, items.find(x => x.q === +t.dataset.edit));
  };
}

// 間違えた問題の追加・編集。「保存して次へ」で続けて入力できる
async function itemDialog(subject, key, item) {
  const spec = KT_SUBJECTS[subject];
  const x = item || {};
  const select = (name, label, opts, cur) => `<label>${label}<select name="${name}"><option value="">—</option>${
    [...new Set([...opts, ...(cur ? [cur] : [])])].map(o => `<option${o === cur ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  const res = await dialog(`<h2>${item ? '記録を編集' : '間違えた問題を追加'}</h2>
    <form id="itf" class="form">
      <div class="row">
        <label>${spec.qLabel}<input type="number" inputmode="numeric" name="q" min="1" max="200" required value="${esc(x.q ?? '')}"></label>
        <label>自分の解答<input name="mine" value="${esc(x.mine || '')}" placeholder="例：3"></label>
        <label>正解<input name="correct" value="${esc(x.correct || '')}" placeholder="例：1"></label>
      </div>
      <div class="row">${spec.dims.map(d => select(d.k, d.label, d.opts, x[d.k])).join('')}${select('cause', '原因', spec.causes, x.cause)}</div>
      ${spec.wrongField ? select('wrongField', '選んだ誤答の分野（正解と違うときだけ）', spec.dims.find(d => d.k === 'field').opts, x.wrongField) : ''}
      ${spec.topic ? `<label>内容<input name="topic" value="${esc(x.topic || '')}" placeholder="例：${esc(spec.topicEx || '抗体を産生する細胞')}"></label>` : ''}
      ${spec.themes ? `<div class="row">${(spec.themeMax === 1 ? [0] : [0, 1]).map(i => select(`theme${i + 1}`, `まとまり${spec.themeMax === 1 ? '' : i + 1}`, spec.themes, themesOf(x)[i])).join('')}</div>` : ''}
      <label>メモ（任意）<textarea name="note" rows="2">${esc(x.note || '')}</textarea></label>
      <div class="row end">
        ${item ? '<button type="button" class="btn" data-close="del">削除</button>' : ''}
        <button type="button" class="btn" data-close="">キャンセル</button>
        ${item ? '' : '<button class="btn" name="go" value="next">保存して次へ</button>'}
        <button class="btn primary" name="go" value="save">保存</button>
      </div>
    </form>`, (d, close) => {
    d.querySelector('#itf').onsubmit = e => { e.preventDefault(); close({ fd: new FormData(e.target), go: e.submitter?.value || 'save' }); };
  });
  if (!res) return;
  const oldId = item ? `${key}|${item.q}` : '';
  const remove = d => { d.items[oldId] = { exam: key, q: item.q, deleted: true, updatedAt: Date.now() }; };
  if (res === 'del') {
    if (!(await confirmBox(`${spec.qLabel}${item.q} の記録を削除しますか？`, '削除'))) return;
    S.kt.mutate(remove);
    return S.rerender(true);
  }
  const v = Object.fromEntries(res.fd);
  delete v.go;
  if (spec.themes) {
    v.theme = [...new Set([v.theme1, v.theme2].filter(Boolean))].join('/');
    delete v.theme1; delete v.theme2;
  }
  const q = +v.q;
  const id = `${key}|${q}`;
  const cur = data().items[id];
  if (id !== oldId && cur && !cur.deleted && !(await confirmBox(`${spec.qLabel}${q} はもう記録があります。上書きしますか？`, '上書き'))) return;
  S.kt.mutate(d => {
    if (item && oldId !== id) remove(d);
    // 自動採点で入った記録は、どの採点のものか（tryId）を残す
    d.items[id] = { ...(item && oldId === id ? item : {}), ...v, exam: key, q, mine: circled(v.mine), correct: circled(v.correct), updatedAt: Date.now() };
    delete d.items[id].causeGuess; // 本人が保存した原因は、番号を直しても消さない
  });
  S.rerender(true);
  if (res.go === 'next') return itemDialog(subject, key, null);
}
