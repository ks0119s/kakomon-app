// 模試・Claude・アップロード・設定
import { S, saveCfg, getBytes, getText, uploadBytes, uploadText, deletePath, fileAt, limitFor, rebuild, DEFAULT_LIMITS, qnFor } from './core.js';
import { parseFileName, examPath, answerName, badlyNamed } from './naming.js';
import { b64FromBytes } from './gh.js';
import { examKey, examTitle, splitKey, answerDir, answerType, ANSWER_TYPES, SUBJECTS, REQ_DIR } from './catalog.js';
import { esc, toast, dialog, confirmBox, today, md, uid, pct, ext, baseName, copyText, shrinkImage, stamp, nowText } from './ui.js';
import { buildAnswerJob, buildGradeJob, buildMockJob, buildFreeJob, requestFile, requestPath, parseRequest, claudePrompt, apiSystem, callClaude, MODELS } from './claude.js';
import { renderMarkdown } from './md.js';
import { claudeMd } from './claudemd.js';
import { href } from './views-main.js';
import { RESULT } from './store.js';

const MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
const fmtTime = ms => {
  const neg = ms < 0; const s = Math.floor(Math.abs(ms) / 1000);
  const t = `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  return neg ? '+' + t : t;
};

// =========================================================
// Claude への依頼ダイアログ
// =========================================================
export async function claudeJobDialog({ kind, key, scope = '' }) {
  const exam = key ? S.cat.byKey.get(key) : null;
  const answers = key ? (S.cat.answers.get(key) || []).filter(f => answerType(f.path) === '自分の答案') : [];
  const hasApi = !!S.cfg.apiKey;
  const radios = (name, files, labelFn) => files.map((f, i) =>
    `<label class="check"><input type="radio" name="${name}" value="${esc(f.path)}"${i === 0 ? ' checked' : ''}> ${esc(labelFn(f))}</label>`).join('');
  let body = '';
  if (kind === 'answer') {
    body = `<h2>解答を作ってもらう</h2><p class="muted">${esc(examTitle(key))}</p>
      <fieldset><legend>問題PDF</legend>${radios('problem', exam.files, f => f.label)}</fieldset>
      <label>範囲（空欄なら全大問）<input name="scope" value="${esc(scope)}" placeholder="例：第3問、大問II の和訳"></label>`;
  } else if (kind === 'grade') {
    body = `<h2>答案を採点してもらう</h2><p class="muted">${esc(examTitle(key))}</p>
      <fieldset><legend>答案</legend>${radios('answer', answers, f => baseName(f.path))}</fieldset>
      <fieldset><legend>問題PDF</legend>${radios('problem', exam.files, f => f.label)}</fieldset>`;
  } else if (kind === 'mock') {
    const univ = S.cfg.mainUniv;
    const subs = S.cat.subjectsByUniv.get(univ) || ['英語'];
    body = `<h2>Claudeに予想問題を作ってもらう</h2>
      <div class="row">
        <label>大学<select name="univ">${S.cat.univs.map(u => `<option${u === univ ? ' selected' : ''}>${esc(u)}</option>`).join('')}</select></label>
        <label>科目<select name="subject">${[...new Set([...subs, ...SUBJECTS])].map(s => `<option>${esc(s)}</option>`).join('')}</select></label>
      </div>
      <div class="row">
        <label>形式<select name="form"><option>本番と同じ大問構成のフルセット</option><option>大問1題</option></select></label>
        <label>制限時間（分）<input type="number" name="minutes" value="${limitFor(subs[0])}"></label>
        <label>難易度<select name="level"><option>本番並み</option><option>やや易しめ</option><option>やや難しめ</option></select></label>
      </div>
      <label class="check"><input type="checkbox" name="b4"> 印刷用のB4 PDFも作る（白黒2値化の圧縮版・依頼ファイル経由のみ）</label>`;
  } else {
    body = `<h2>Claudeへの依頼（自由入力）</h2>
      <label>依頼内容<textarea name="text" rows="6" required placeholder="例：一橋大/数学/一橋数学2019前期.pdf の第5問を、確率の典型解法と比べて解説して"></textarea></label>`;
  }
  const res = await dialog(`<form id="jf" class="form">${body}
      ${kind !== 'free' ? '<label>追加の要望（任意）<textarea name="wish" rows="3" placeholder="例：別解も、図の説明をくわしく"></textarea></label>' : ''}
      <div class="row end">
        <button type="button" class="btn" data-close="">キャンセル</button>
        ${hasApi && kind !== 'free' ? '<button class="btn" name="go" value="api">今すぐ作る（API）</button>' : ''}
        <button class="btn primary" name="go" value="queue">GitHub経由で依頼</button>
      </div></form>`, (d, close) => {
    const f = d.querySelector('#jf');
    if (kind === 'mock') f.subject.onchange = () => { f.minutes.value = limitFor(f.subject.value); };
    f.onsubmit = e => {
      e.preventDefault();
      const fd = new FormData(f);
      close({ fd, go: e.submitter?.value || 'queue' });
    };
  });
  if (!res) return;
  const { fd, go } = res;
  let job;
  if (kind === 'answer') job = buildAnswerJob({ key, problem: fd.get('problem'), scope: fd.get('scope').trim(), wish: fd.get('wish').trim() });
  else if (kind === 'grade') job = buildGradeJob({ key, problem: fd.get('problem'), answer: fd.get('answer'), wish: fd.get('wish').trim() });
  else if (kind === 'mock') {
    const univ = fd.get('univ'), subject = fd.get('subject');
    const refs = S.cat.exams.filter(e => e.univ === univ && e.subject === subject && e.year).slice(0, 3).map(e => e.files[0].path);
    job = buildMockJob({ univ, subject, form: fd.get('form'), minutes: fd.get('minutes'), level: fd.get('level'), refs, b4: go === 'queue' && !!fd.get('b4'), wish: fd.get('wish').trim() });
  } else job = buildFreeJob({ text: fd.get('text').trim(), inputs: [] });

  return submitJob(job, go);
}

// 依頼を GitHub に保存する（go = 'api' ならその場で作る）
export async function submitJob(job, go = 'queue') {
  if (go === 'api') return runApi(job);
  try {
    await uploadText(requestPath(job), requestFile(job), `アプリ: Claudeへの依頼（${job.title}）`);
    S.rerender(true);
    await promptDialog('依頼をGitHubに保存しました');
  } catch (err) { toast('依頼を保存できません：' + err.message); }
}

async function promptDialog(title) {
  const text = claudePrompt(S.cfg.repo);
  await dialog(`<h2>${esc(title)}</h2>
    <p>Claude（GitHub連携のできる画面）で次の文を送ると、依頼が処理されて結果がアプリに表示されます。</p>
    <pre class="prompt">${esc(text)}</pre>
    <div class="row end">
      <button class="btn" data-copy>文をコピー</button>
      <a class="btn" href="https://claude.ai/code" target="_blank" rel="noopener">Claudeを開く</a>
      <button class="btn primary" data-close="">閉じる</button>
    </div>`, d => {
    d.querySelector('[data-copy]').onclick = async () => toast((await copyText(text)) ? 'コピーしました' : 'コピーできませんでした');
  });
}

async function runApi(job) {
  const ctrl = new AbortController();
  let out = '';
  const finished = dialog(`<h2>${esc(job.title)}（${esc(job.type)}）</h2>
    <p class="muted" id="st">Claude に送信中…</p>
    <div class="stream" id="sv"></div>
    <div class="row end"><button class="btn" data-close="stop" id="stop">中止</button></div>`);
  const d = document.querySelector('#dlg');
  const st = d.querySelector('#st'), sv = d.querySelector('#sv');
  finished.then(v => { if (v === 'stop' || v === undefined) ctrl.abort(); });
  try {
    const docs = [];
    for (const p of job.inputs.slice(0, job.outputs[1]?.endsWith('_解答.md') ? 2 : 3)) {
      const e = ext(p);
      const bytes = await getBytes(p);
      if (e === 'md' || e === 'txt') docs.push({ name: baseName(p), text: new TextDecoder().decode(bytes) });
      else if (MIME[e]) docs.push({ name: baseName(p), type: MIME[e], data: b64FromBytes(bytes) });
    }
    st.textContent = '作成中…（数分かかることがあります）';
    out = await callClaude({
      apiKey: S.cfg.apiKey, model: S.cfg.model, system: apiSystem(job), docs, signal: ctrl.signal,
      text: '添付の資料をもとに、依頼どおりに作成してください。',
      onText: t => { sv.textContent = t; sv.scrollTop = sv.scrollHeight; },
    });
    st.textContent = 'GitHubに保存中…';
    const head = `<!-- ${job.type}：${S.cfg.model}（API）${nowText()} -->\n\n`;
    if (job.outputs[1]?.endsWith('_解答.md')) {
      const [q, a = ''] = out.split(/^\s*===解答===\s*$/m);
      await uploadText(job.outputs[0], head + q.trim() + '\n', `アプリ: ${job.title}`);
      await uploadText(job.outputs[1], head + a.trim() + '\n', `アプリ: ${job.title}（解答）`);
    } else {
      await uploadText(job.outputs[0], head + out.trim() + '\n', `アプリ: ${job.title}（${job.type}）`);
    }
    d.close();
    toast('保存しました');
    location.hash = href('file', job.outputs[0]);
  } catch (err) {
    if (ctrl.signal.aborted) { toast('中止しました'); return; }
    st.textContent = 'エラー：' + (err.message || err);
    d.querySelector('#stop').textContent = '閉じる';
  }
}

// =========================================================
// Claude 画面
// =========================================================
const reqCache = new Map(); // sha → parsed

export function claudeView(el) {
  const claudeFiles = [];
  for (const [key, list] of S.cat.answers) for (const f of list) {
    const t = answerType(f.path);
    if (t === 'Claude解答' || t === '採点') claudeFiles.push({ key, f, t });
  }
  claudeFiles.sort((a, b) => baseName(b.f.path).replace(/^\D+/, '').localeCompare(baseName(a.f.path).replace(/^\D+/, '')));
  el.innerHTML = `
  <section>
    <h1>Claude</h1>
    <p>アプリの依頼は <code>${esc(REQ_DIR)}/</code> に保存されます。Claude に下の文を送ると、未処理の依頼をまとめて処理して GitHub に結果を保存します。</p>
    <pre class="prompt">${esc(claudePrompt(S.cfg.repo))}</pre>
    <div class="row">
      <button class="btn primary" data-act="copy">文をコピー</button>
      <a class="btn" href="https://claude.ai/code" target="_blank" rel="noopener">Claudeを開く</a>
      <button class="btn" data-act="free">自由に依頼する</button>
      <button class="btn" data-act="mock">予想問題を作ってもらう</button>
    </div>
    ${S.cfg.apiKey ? '' : '<p class="muted">設定で Anthropic の APIキーを入れると、その場で作る「今すぐ作る（API）」も使えます（API利用料は別にかかります）。</p>'}
  </section>
  <section>
    <h2>依頼一覧</h2>
    <ul class="rows" id="reqs"><li class="muted pad">読み込み中…</li></ul>
  </section>
  <section>
    <h2>Claudeの解答・採点</h2>
    ${claudeFiles.length ? `<ul class="rows">${claudeFiles.slice(0, 30).map(({ key, f, t }) => `<li><a class="row-link" href="${href('file', f.path)}"><span class="t">${esc(examTitle(key))}</span><span class="badge">${esc(t)}</span><span class="meta">${esc(baseName(f.path))}</span></a></li>`).join('')}</ul>` : '<p class="muted">まだありません。</p>'}
  </section>
  <section>
    <h2>予想問題（模試フォルダ）</h2>
    ${S.cat.mockFiles.length ? `<ul class="rows">${S.cat.mockFiles.map(f => `<li><a class="row-link" href="${href('file', f.path)}"><span class="t">${esc(baseName(f.path))}</span></a></li>`).join('')}</ul>` : '<p class="muted">まだありません。</p>'}
  </section>`;

  el.onclick = async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.act === 'copy') toast((await copyText(claudePrompt(S.cfg.repo))) ? 'コピーしました' : 'コピーできませんでした');
    if (t.dataset.act === 'free') claudeJobDialog({ kind: 'free' });
    if (t.dataset.act === 'mock') claudeJobDialog({ kind: 'mock' });
    if (t.dataset.rm) {
      if (!(await confirmBox('この依頼を削除しますか？（作られた結果は消えません）', '削除'))) return;
      try { await deletePath(t.dataset.rm); S.rerender(true); } catch (err) { toast('削除できません：' + err.message); }
    }
  };

  (async () => {
    const ul = el.querySelector('#reqs');
    const files = S.cat.requests.slice(0, 40);
    if (!files.length) { ul.innerHTML = '<li class="muted pad">依頼はまだありません。過去問の画面の「解答を作ってもらう」などから依頼できます。</li>'; return; }
    const rows = [];
    for (const f of files) {
      try {
        if (!reqCache.has(f.sha)) reqCache.set(f.sha, parseRequest(await getText(f)));
        rows.push({ f, m: reqCache.get(f.sha) });
      } catch { rows.push({ f, m: { outputs: [], inputs: [] } }); }
    }
    if (!ul.isConnected) return;
    ul.innerHTML = rows.map(({ f, m }) => {
      const made = m.outputs.filter(p => S.cat.paths.has(p));
      const done = m['状態'] === '完了' || (m.outputs.length && made.length === m.outputs.length);
      return `<li class="req"><div class="req-main">
          <span class="t">${esc(m['件名'] || baseName(f.path))}</span>
          <span class="badge ${done ? 's-done' : ''}">${done ? '完了' : '未処理'}</span>
          <span class="meta">${esc(m['種類'] || '')}　${esc(m['依頼日'] || '')}</span></div>
        <div class="acts">${made.map(p => `<a class="btn sm" href="${href('file', p)}">${esc(baseName(p).replace(/\.md$/, ''))}</a>`).join('')}
          <a class="btn sm" href="${href('file', f.path)}">依頼文</a><button class="btn sm" data-rm="${esc(f.path)}">削除</button></div></li>`;
    }).join('');
  })();
}

// =========================================================
// 模試
// =========================================================
const shuffle = a => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const undone = e => !S.store.data.exams[e.key]?.attempts?.length;
const MODE = { set: '本番セット（同じ年度）', random: '科目ごとにランダムな年度', mix: '大問ミックス（大問ごとに別の年度）' };
const MODE_ALL = { ...MODE, field: '分野別の大問セット' };

function itemFor(e, limit) {
  return { id: uid(), key: e.key, subject: e.subject, year: e.year, label: `${e.subject} ${e.year}`, files: e.files.map(f => f.path),
    part: '', limit, elapsed: 0, runningSince: null, score: '', max: '' };
}

function makeMock(fd) {
  const univ = fd.get('univ'), mode = fd.get('mode'), subs = fd.getAll('sub'), fresh = !!fd.get('fresh');
  const from = +fd.get('from') || 0, to = +fd.get('to') || 9999;
  if (!subs.length) throw new Error('科目を選んでください');
  const lim = s => +fd.get('lim_' + s) || limitFor(s);
  const inRange = e => e.univ === univ && e.year && e.year >= from && e.year <= to;
  let items = [];
  if (mode === 'set') {
    const want = +fd.get('year') || null;
    let years = [...new Set(S.cat.exams.filter(inRange).map(e => e.year))]
      .filter(y => subs.every(s => S.cat.byKey.has(examKey(univ, s, y))));
    if (want) years = years.filter(y => y === want);
    if (!years.length) throw new Error('選んだ科目がそろっている年度がありません');
    const fy = years.filter(y => subs.every(s => undone(S.cat.byKey.get(examKey(univ, s, y)))));
    const pool = fresh && fy.length ? fy : years;
    const y = pool[Math.floor(Math.random() * pool.length)];
    items = subs.map(s => itemFor(S.cat.byKey.get(examKey(univ, s, y)), lim(s)));
  } else if (mode === 'random') {
    for (const s of subs) {
      const es = S.cat.exams.filter(e => inRange(e) && e.subject === s);
      if (!es.length) continue;
      const fs = es.filter(undone);
      const pool = fresh && fs.length ? fs : es;
      items.push(itemFor(pool[Math.floor(Math.random() * pool.length)], lim(s)));
    }
  } else {
    const s = subs[0];
    const n = Math.max(1, +fd.get('n') || 5);
    const es = shuffle(S.cat.exams.filter(e => inRange(e) && e.subject === s));
    const ordered = fresh ? [...es.filter(undone), ...es.filter(e => !undone(e))] : es;
    if (!ordered.length) throw new Error('この科目の過去問がありません');
    items = ordered.slice(0, n).map((e, i) => ({
      ...itemFor(e, Math.round(lim(s) / n)), q: i + 1, part: `第${i + 1}問`, label: `第${i + 1}問 ← ${e.year}年の第${i + 1}問`,
    }));
  }
  if (!items.length) throw new Error('条件に合う過去問がありません');
  const d = new Date();
  return {
    id: uid(), createdAt: Date.now(), univ, mode, status: 'ready', items, memo: '',
    title: `${univ} ${mode === 'mix' ? subs[0] + ' 大問ミックス' : mode === 'set' ? items[0].year + '年 本番セット' : 'ランダム模試'}（${d.getMonth() + 1}/${d.getDate()}）`,
  };
}

function mockForm(univ) {
  const subs = S.cat.subjectsByUniv.get(univ) || [];
  const years = (S.cat.yearsByUniv.get(univ) || []).filter(Boolean);
  return `
    <div class="row">
      <label>大学<select name="univ">${S.cat.univs.map(u => `<option${u === univ ? ' selected' : ''}>${esc(u)}</option>`).join('')}</select></label>
      <label>出題方法<select name="mode">${Object.entries(MODE).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    </div>
    <fieldset><legend>科目と制限時間（分）</legend>
      ${subs.map((s, i) => `<div class="subline"><label class="check"><input type="checkbox" name="sub" value="${esc(s)}"${i < 2 ? ' checked' : ''}> ${esc(s)}</label>
        <input type="number" name="lim_${esc(s)}" value="${limitFor(s)}" aria-label="${esc(s)}の制限時間"></div>`).join('') || '<p class="muted">この大学のPDFがありません。</p>'}
    </fieldset>
    <div class="row">
      <label class="range">年度の範囲<span class="inline"><input type="number" name="from" value="${years.length ? Math.min(...years) : ''}"> 〜 <input type="number" name="to" value="${years.length ? Math.max(...years) : ''}"></span></label>
      <label class="only-set">年度を指定（空欄でランダム）<input type="number" name="year" placeholder="例：2019"></label>
      <label class="only-mix">大問の数（最初にチェックした科目で作ります）<input type="number" name="n" value="5"></label>
    </div>
    <label class="check"><input type="checkbox" name="fresh" checked> まだ解いていない年度を優先する</label>`;
}

export function mockView(el, id) {
  if (id) return mockDetail(el, id);
  const mocks = S.store.mocks();
  const active = mocks.filter(m => m.status !== 'done');
  const done = mocks.filter(m => m.status === 'done');
  el.innerHTML = `
  <section>
    <h1>模試</h1>
    ${active.length ? `<h2>結果を入れていない模試</h2><ul class="rows">${active.map(m => `<li><a class="row-link" href="${href('mock', m.id)}"><span class="t">${esc(m.title)}</span><span class="badge">結果未入力</span></a></li>`).join('')}</ul>` : ''}
    <h2>過去問で模試を作る</h2>
    <form id="mf" class="form" data-mode="set">${mockForm(S.cfg.mainUniv)}
      <button class="btn primary wide">模試を作る</button>
    </form>
  </section>
  <section>
    <h2>Claudeの予想問題</h2>
    <p class="muted">過去問の傾向から、Claude にオリジナルの予想問題と解答を作ってもらえます。</p>
    <button class="btn" data-act="claude">予想問題を作ってもらう</button>
    ${S.cat.mockFiles.length ? `<ul class="rows">${S.cat.mockFiles.slice(0, 10).map(f => `<li><a class="row-link" href="${href('file', f.path)}"><span class="t">${esc(baseName(f.path))}</span></a></li>`).join('')}</ul>` : ''}
  </section>
  <section>
    <h2>これまでの模試</h2>
    ${done.length ? `<div class="scroll"><table class="tbl stack"><thead><tr><th>日付</th><th>模試</th><th>得点</th><th>得点率</th></tr></thead><tbody>
      ${done.map(m => {
        const s = m.items.reduce((a, x) => a + (+x.score || 0), 0), mx = m.items.reduce((a, x) => a + (+x.max || 0), 0);
        return `<tr><td>${esc(md(m.finishedAt || ''))}</td><td><a href="${href('mock', m.id)}">${esc(m.title)}</a></td><td class="num">${mx ? `${s} / ${mx}` : ''}</td><td class="num">${mx ? pct(s, mx) + '%' : ''}</td></tr>`;
      }).join('')}</tbody></table></div>` : '<p class="muted">まだありません。</p>'}
  </section>`;
  const f = el.querySelector('#mf');
  const sync = () => { f.dataset.mode = f.mode.value; };
  f.onchange = e => {
    if (e.target.name === 'univ') { const m = f.mode.value; f.innerHTML = mockForm(e.target.value) + '<button class="btn primary wide">模試を作る</button>'; f.mode.value = m; }
    sync();
  };
  f.onsubmit = e => {
    e.preventDefault();
    try {
      const m = makeMock(new FormData(f));
      S.store.putMock(m);
      location.hash = href('mock', m.id);
    } catch (err) { toast(err.message); }
  };
  el.onclick = e => { if (e.target.closest('[data-act="claude"]')) claudeJobDialog({ kind: 'mock' }); };
  sync();
}

function mockDetail(el, id) {
  const m = S.store.mock(id);
  if (!m) { el.innerHTML = '<section><p>模試が見つかりません。</p><a class="btn" href="#/mock">模試へ</a></section>'; return; }
  const isDone = m.status === 'done';
  const label = (it, p) => S.cat.byKey.get(it.key)?.files.find(f => f.path === p)?.label || baseName(p);
  el.innerHTML = `
  <section>
    <p class="crumb"><a href="#/mock">模試</a></p>
    <div class="toolbar"><h1>${esc(m.title)}</h1><span class="badge ${isDone ? 's-done' : ''}">${isDone ? '終了' : '結果未入力'}</span></div>
    <p class="muted">${esc(MODE_ALL[m.mode] || '')}　合計の制限時間 ${m.items.reduce((a, it) => a + (+it.limit || 0), 0)}分</p>
  </section>
  <section class="mock-items">
    ${m.items.map(it => `<div class="mock-item">
      <div class="mi-head"><b>${esc(it.label)}</b><span>制限 ${esc(it.limit)}分</span></div>
      <div class="row">
        ${it.files.map(p => `<a class="btn" href="${href('file', p)}">${esc(label(it, p))}</a>`).join('')}
        ${it.key ? `<a class="btn" href="${href('exam', it.key)}">過去問の画面</a>` : ''}
      </div>
      ${isDone ? `<p>${it.q && RESULT[it.result] ? `<b>${RESULT[it.result].mark} ${RESULT[it.result].label}</b>　` : ''}得点 <b>${esc(it.score)}</b> / ${esc(it.max)}${pct(it.score, it.max) != null ? `（${pct(it.score, it.max)}%）` : ''}${it.minutes ? `　${esc(it.minutes)}分` : ''}</p>` : ''}
    </div>`).join('')}
  </section>
  <section>
    ${isDone ? (m.memo ? `<h2>メモ</h2><p class="pre">${esc(m.memo)}</p>` : '') : '<button class="btn primary wide" data-act="finish">結果を入れる</button>'}
    <p class="row" style="margin-top:14px"><button class="btn" data-act="del">この模試を削除</button></p>
  </section>`;

  el.onclick = async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.act === 'finish') return finishDialog(m);
    if (t.dataset.act === 'del') {
      if (!(await confirmBox('この模試を削除しますか？', '削除'))) return;
      m.deleted = true; S.store.putMock(m); location.hash = '#/mock';
    }
  };
}

async function finishDialog(m) {
  const v = await dialog(`<h2>得点を入れる</h2>
    <form id="ff" class="form">
      ${m.items.map(it => `<div class="fin-item"><span class="fin-l">${esc(it.label)}</span>
        ${it.q ? `<select name="r_${esc(it.id)}" aria-label="結果"><option value="">結果</option>${Object.entries(RESULT).map(([k, r]) => `<option value="${k}"${it.result === k ? ' selected' : ''}>${r.mark} ${r.label}</option>`).join('')}</select>` : ''}
        <input type="number" step="any" inputmode="decimal" name="s_${esc(it.id)}" placeholder="得点" value="${esc(it.score)}" aria-label="得点">
        <span>/</span><input type="number" step="any" inputmode="decimal" name="m_${esc(it.id)}" placeholder="${it.q ? '配点' : '満点'}" value="${esc(it.max)}" aria-label="満点">
        <input type="number" inputmode="numeric" name="t_${esc(it.id)}" placeholder="分" value="${esc(it.minutes ?? '')}" aria-label="かかった時間（分）"></div>`).join('')}
      <label>メモ<textarea name="memo" rows="3">${esc(m.memo)}</textarea></label>
      <label class="check"><input type="checkbox" name="rec" checked> 各年度・各大問の記録にも追加する</label>
      <div class="row end"><button type="button" class="btn" data-close="">キャンセル</button><button class="btn primary">保存して終了</button></div>
    </form>`, (d, close) => {
    d.querySelector('#ff').onsubmit = e => { e.preventDefault(); close(new FormData(e.target)); };
  });
  if (!v) return;
  for (const it of m.items) {
    it.minutes = v.get('t_' + it.id) === '' ? '' : +v.get('t_' + it.id);
    it.score = v.get('s_' + it.id) === '' ? '' : +v.get('s_' + it.id);
    it.max = v.get('m_' + it.id) === '' ? '' : +v.get('m_' + it.id);
    if (it.q) it.result = v.get('r_' + it.id) || '';
    if (v.get('rec') && it.key && it.q) {
      S.store.addQTry(it.key, it.q, undefined, { id: uid(), date: today(), result: it.result, score: it.score, max: it.max, minutes: it.minutes, memo: `模試「${m.title}」` });
    } else if (v.get('rec') && it.key) {
      S.store.update(it.key, r => {
        r.attempts.push({ id: uid(), date: today(), score: it.score, max: it.max, minutes: it.minutes, part: it.part, memo: `模試「${m.title}」` });
        r.attempts.sort((x, y) => (x.date || '').localeCompare(y.date || ''));
      });
    }
  }
  m.memo = v.get('memo').trim();
  m.status = 'done';
  m.finishedAt = today();
  S.store.putMock(m);
  S.rerender(true);
}

// =========================================================
// アップロード（ファイル名は決まりどおりに自動で整える）
// =========================================================
const qOptions = key => {
  const { univ, subject } = splitKey(key);
  const n = qnFor(univ, subject);
  return `<option value="">全体</option>${Array.from({ length: n }, (_, i) => `<option value="${i + 1}">第${i + 1}問</option>`).join('')}`;
};

export async function uploadAnswers(key, type, q, files, onProgress) {
  let n = 0;
  for (const f of files) {
    n++;
    onProgress?.(n, files.length);
    const small = await shrinkImage(f);
    const name = answerName(type, q, stamp() + (files.length > 1 ? `_${n}` : ''), small ? 'jpg' : ext(f.name));
    await uploadBytes(`${answerDir(key)}/${name}`, small || new Uint8Array(await f.arrayBuffer()), `アプリ: ${examTitle(key)} の${type}を追加`);
  }
}

// 名前の変更（GitHub には名前変更がないので、新しい名前で保存してから古いファイルを消す）
async function renameFile(oldPath, newPath) {
  const oldKey = S.cat.exams.find(e => e.files.some(f => f.path === oldPath))?.key;
  const bytes = await getBytes(oldPath);
  await uploadBytes(newPath, bytes, `アプリ: ${baseName(oldPath)} を ${baseName(newPath)} に名前変更`);
  await deletePath(oldPath);
  const newKey = S.cat.exams.find(e => e.files.some(f => f.path === newPath))?.key;
  const recs = S.store.data.exams;
  if (oldKey && newKey && oldKey !== newKey && recs[oldKey] && !recs[newKey] && !S.cat.byKey.has(oldKey)) {
    recs[newKey] = { ...recs[oldKey], updatedAt: Date.now() };
    delete recs[oldKey];
    S.store.touch();
  }
}

async function renameDialog(path) {
  const p = parseFileName(S.cat, baseName(path));
  const guess = { univ: p.univ || path.split('/')[0] || S.cfg.mainUniv, subject: p.subject || '英語', year: p.year || '', note: p.note, b4: p.b4 };
  const v = await dialog(`<h2>ファイル名を整える</h2>
    <p class="muted">今の名前：${esc(path)}</p>
    <form id="rf" class="form">
      <div class="row">
        <label>大学<input name="univ" list="ul2" value="${esc(guess.univ)}" required><datalist id="ul2">${S.cat.univs.map(u => `<option value="${esc(u)}">`).join('')}</datalist></label>
        <label>科目<select name="subject">${[...SUBJECTS, 'その他'].map(x => `<option${x === guess.subject ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
        <label>年度<input type="number" name="year" value="${esc(guess.year)}" required></label>
      </div>
      <div class="row"><label>補足（任意）<input name="note" value="${esc(guess.note)}"></label><label class="check"><input type="checkbox" name="b4"${guess.b4 ? ' checked' : ''}> B4版</label></div>
      <label>新しい名前<input name="path" required></label>
      <div class="row end"><button type="button" class="btn" data-close="">キャンセル</button><button class="btn primary">名前を変える</button></div>
    </form>`, (d, close) => {
    const f = d.querySelector('#rf');
    let touched = false;
    const gen = () => { if (!touched) f.path.value = examPath(S.cat, { univ: f.univ.value.trim(), subject: f.subject.value, year: f.year.value, note: f.note.value.trim(), b4: f.b4.checked }); };
    f.oninput = e => { if (e.target.name === 'path') touched = true; else gen(); };
    f.onchange = f.oninput;
    gen();
    f.onsubmit = e => { e.preventDefault(); close(f.path.value.trim().replace(/^\/+/, '')); };
  });
  if (!v || v === path) return;
  if (fileAt(v) && !(await confirmBox(`${v} はすでにあります。上書きしますか？`, '上書き'))) return;
  try { toast('名前を変えています…'); await renameFile(path, v); toast('名前を変えました'); S.rerender(true); } catch (err) { toast('変更できません：' + err.message); }
}

export function uploadView(el) {
  const univs = S.cat.univs;
  const y = new Date().getFullYear();
  const bad = badlyNamed(S.cat);
  el.innerHTML = `
  <section class="narrow">
    <h1>アップロード</h1>
    <p>非公開リポジトリ（${esc(S.cfg.repo)}）に保存します。ファイル名は「一橋2027_数学.pdf」のような決まった形に自動で整えます。</p>
  </section>
  <section class="narrow">
    <h2>過去問PDF</h2>
    <form id="pf" class="form">
      <label>PDFファイル（まとめて選べます）<input type="file" name="file" accept=".pdf,application/pdf" multiple required></label>
      <p class="muted">大学・科目・年度は元のファイル名から読み取ります。読み取れないときは下の内容を使います。</p>
      <div class="row">
        <label>大学<input name="univ" list="ul" value="${esc(S.cfg.mainUniv)}" required><datalist id="ul">${univs.map(u => `<option value="${esc(u)}">`).join('')}</datalist></label>
        <label>科目<select name="subject">${SUBJECTS.map(x => `<option>${x}</option>`).join('')}<option>その他</option></select></label>
        <label>年度<input type="number" name="year" value="${y}" required></label>
      </div>
      <div class="row">
        <label>補足（任意）<input name="note" placeholder="例：大問I-II、前期"></label>
        <label class="check"><input type="checkbox" name="b4"> B4版</label>
      </div>
      <div id="plan" class="plan"></div>
      <button class="btn primary wide">GitHubにアップロード</button>
    </form>
  </section>
  <section class="narrow">
    <h2>解答・答案</h2>
    <form id="af" class="form">
      <label>過去問<select name="key">${S.cat.exams.map(e => `<option value="${esc(e.key)}">${esc(examTitle(e.key))}</option>`).join('')}</select></label>
      <div class="row">
        <label>種類<select name="type">${ANSWER_TYPES.filter(t => t !== 'Claude解答' && t !== '採点').map(t => `<option>${t}</option>`).join('')}</select></label>
        <label>大問<select name="q">${S.cat.exams[0] ? qOptions(S.cat.exams[0].key) : ''}</select></label>
      </div>
      <label>ファイル（PDF・写真・テキスト、複数可）<input type="file" name="file" multiple accept=".pdf,image/*,.md,.txt" required></label>
      <p class="muted" id="an"></p>
      <button class="btn primary wide">GitHubにアップロード</button>
    </form>
  </section>
  <section class="narrow">
    <h2>ファイル名の点検</h2>
    ${bad.length ? `<p>大学・科目・年度を読み取れない過去問PDFが ${bad.length} 件あります。名前を整えると一覧や進捗に入ります。</p>
      <ul class="files">${bad.map(f => `<li><span class="t">${esc(baseName(f.path))}<small>${esc(f.path)}</small></span><button class="btn sm" data-ren="${esc(f.path)}">名前を整える</button></li>`).join('')}</ul>`
      : '<p class="muted">すべての過去問PDFが決まりどおりの名前です。</p>'}
  </section>`;

  // 過去問PDF：ファイルごとに保存先を作る
  const pf = el.querySelector('#pf');
  const plan = el.querySelector('#plan');
  const rows = [];
  const form = () => ({ univ: pf.univ.value.trim(), subject: pf.subject.value, year: pf.year.value, note: pf.note.value.trim(), b4: pf.b4.checked });
  const drawPlan = () => {
    const files = [...pf.file.files];
    const base = form();
    files.forEach((f, i) => {
      const r = rows[i] || (rows[i] = { touched: false });
      if (r.name !== f.name) { r.name = f.name; r.touched = false; r.parsed = parseFileName(S.cat, f.name); }
      const p = r.parsed;
      const one = files.length === 1;
      if (!r.touched) r.path = examPath(S.cat, {
        univ: p.univ || base.univ, subject: p.subject || base.subject, year: p.year || base.year,
        note: one ? base.note : p.note || base.note, b4: p.b4 || base.b4,
      });
    });
    rows.length = files.length;
    plan.innerHTML = files.length ? `<p class="plan-h">保存する名前（変更できます）</p>${rows.map((r, i) => `<div class="plan-row">
      <small>${esc(r.name)}</small><input data-i="${i}" value="${esc(r.path)}" aria-label="${esc(r.name)}の保存先">
      ${fileAt(r.path) ? '<span class="warn-t">同じ名前のファイルがあります（上書きになります）</span>' : ''}</div>`).join('')}` : '';
  };
  pf.file.onchange = () => {
    const files = [...pf.file.files];
    if (files.length === 1) {
      const p = parseFileName(S.cat, files[0].name);
      if (p.univ) pf.univ.value = p.univ;
      if (p.subject) pf.subject.value = p.subject;
      if (p.year) pf.year.value = p.year;
      pf.note.value = p.note;
      pf.b4.checked = p.b4;
    }
    drawPlan();
  };
  pf.oninput = e => {
    if (e.target.dataset.i != null) { const r = rows[+e.target.dataset.i]; r.path = e.target.value.trim(); r.touched = true; return; }
    if (e.target.name !== 'file') drawPlan();
  };
  pf.onsubmit = async e => {
    e.preventDefault();
    const files = [...pf.file.files];
    if (!files.length) return;
    drawPlan();
    const paths = rows.map(r => r.path.replace(/^\/+/, ''));
    if (new Set(paths).size !== paths.length) return toast('同じ保存先が重なっています。名前を変えてください');
    const over = paths.filter(p => fileAt(p));
    if (over.length && !(await confirmBox(`次のファイルは上書きになります。\n${over.join('\n')}`, '上書き'))) return;
    const btn = pf.querySelector('button.primary');
    btn.disabled = true;
    try {
      for (let i = 0; i < files.length; i++) {
        btn.textContent = `アップロード中… ${i + 1}/${files.length}`;
        await uploadBytes(paths[i], new Uint8Array(await files[i].arrayBuffer()), `アプリ: ${baseName(paths[i])} を追加`);
      }
      toast(`${files.length}件アップロードしました`);
      const ex = files.length === 1 && S.cat.exams.find(x => x.files.some(f => f.path === paths[0]));
      location.hash = ex ? href('exam', ex.key) : '#/list';
    } catch (err) { toast('アップロードできません：' + err.message); btn.disabled = false; btn.textContent = 'GitHubにアップロード'; }
  };

  // 解答・答案
  const af = el.querySelector('#af');
  const hint = () => {
    const files = [...af.file.files];
    el.querySelector('#an').textContent = files.length
      ? `保存する名前：${answerDir(af.key.value)}/${answerName(af.type.value, af.q.value, stamp() + (files.length > 1 ? '_1' : ''), ext(files[0].name))}${files.length > 1 ? ` ほか${files.length - 1}件` : ''}`
      : '';
  };
  af.onchange = e => { if (e.target.name === 'key') af.q.innerHTML = qOptions(af.key.value); hint(); };
  af.onsubmit = async e => {
    e.preventDefault();
    const files = [...af.file.files];
    if (!files.length) return;
    const btn = af.querySelector('button');
    btn.disabled = true;
    try {
      await uploadAnswers(af.key.value, af.type.value, af.q.value, files, (n, t) => { btn.textContent = `アップロード中… ${n}/${t}`; });
      toast('アップロードしました');
      location.hash = href('exam', af.key.value);
    } catch (err) { toast('アップロードできません：' + err.message); btn.disabled = false; btn.textContent = 'GitHubにアップロード'; }
  };

  el.onclick = e => { const b = e.target.closest('[data-ren]'); if (b) renameDialog(b.dataset.ren); };
}

// =========================================================
// 設定
// =========================================================
export function settingsView(el) {
  const c = S.cfg;
  const subs = [...new Set([...Object.keys(DEFAULT_LIMITS), ...S.cat.exams.map(e => e.subject)])];
  el.innerHTML = `
  <section class="narrow">
    <h1>設定</h1>
    <form id="sf" class="form">
      <h2>リポジトリ</h2>
      <p>${esc(c.repo)}（${esc(c.branch)}）　<a href="#/setup">接続をやり直す</a></p>
      <label>前期試験の日（ホームのカウントダウン）<input type="date" name="examDate" value="${esc(c.examDate || '')}"></label>
      <label>メインの大学<select name="mainUniv">${[...new Set([c.mainUniv, ...S.cat.univs])].map(u => `<option${u === c.mainUniv ? ' selected' : ''}>${esc(u)}</option>`).join('')}</select></label>
      <h2>制限時間（分）</h2>
      <div class="limits">${subs.map(s => `<label>${esc(s)}<input type="number" name="lim_${esc(s)}" value="${limitFor(s)}"></label>`).join('')}</div>
      <h2>Claude API（任意）</h2>
      <p class="muted">Anthropic の APIキー（console.anthropic.com で発行、利用料は別）を入れると、依頼をその場で処理できます。キーはこの端末にだけ保存されます。</p>
      <label>APIキー<input type="password" name="apiKey" value="${esc(c.apiKey)}" placeholder="sk-ant-…" autocomplete="off"></label>
      <label>モデル<select name="model">${MODELS.map(([v, l]) => `<option value="${v}"${v === c.model ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <button class="btn primary wide">保存</button>
    </form>
  </section>
  <section class="narrow">
    <h2>そのほか</h2>
    <div class="row">
      <button class="btn" data-act="md">CLAUDE.md を${fileAt('CLAUDE.md') ? '更新' : '作成'}</button>
      <button class="btn" data-act="cache">PDFのキャッシュを消す</button>
      <button class="btn" data-act="out">この端末からログアウト</button>
    </div>
    <p class="muted">記録は ${esc(c.repo)} の kakomon-data/records.json に保存され、どの端末からでも同じ内容が見られます。</p>
  </section>`;
  el.querySelector('#sf').onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    c.mainUniv = fd.get('mainUniv');
    c.examDate = fd.get('examDate');
    for (const s of subs) if (fd.get('lim_' + s)) c.limits[s] = +fd.get('lim_' + s);
    c.apiKey = fd.get('apiKey').trim();
    c.model = fd.get('model');
    saveCfg(); rebuild();
    toast('保存しました');
  };
  el.onclick = async e => {
    const t = e.target.closest('button[data-act]');
    if (!t) return;
    if (t.dataset.act === 'md') {
      if (fileAt('CLAUDE.md') && !(await confirmBox('CLAUDE.md をアプリの標準内容で上書きしますか？', '上書き'))) return;
      try { await uploadText('CLAUDE.md', claudeMd(c.mainUniv), 'アプリ: CLAUDE.md を更新'); toast('保存しました'); S.rerender(true); } catch (err) { toast(err.message); }
    }
    if (t.dataset.act === 'cache') { try { await caches.delete('kk-blobs'); } catch { /* ignore */ } toast('消しました'); }
    if (t.dataset.act === 'out') {
      if (!(await confirmBox('この端末からトークンとキャッシュを消してログアウトしますか？（GitHubの記録は残ります）', 'ログアウト'))) return;
      if (S.store.dirty) await S.store.save();
      c.token = ''; c.apiKey = ''; saveCfg();
      for (const k of ['kk-data', 'kk-data-sha', 'kk-dirty', 'kk-tree']) localStorage.removeItem(k);
      try { await caches.delete('kk-blobs'); } catch { /* ignore */ }
      location.hash = '#/setup'; location.reload();
    }
  };
}

