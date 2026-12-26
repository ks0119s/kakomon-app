// Claude への依頼（依頼ダイアログ・その場で作る API・依頼の画面）
import { S, getBytes, getText, uploadText, limitFor, rebuild } from './core.js';
import { b64FromBytes } from './gh.js';
import { examTitle, answerType, SUBJECTS, REQ_DIR } from './catalog.js';
import { esc, toast, dialog, confirmBox, ext, baseName, copyToast, nowText, options } from './ui.js';
import { deleteAfterConfirm } from './files.js';
import { buildAnswerJob, buildExplainJob, buildGradeJob, buildMockJob, buildFreeJob, requestFile, requestPath, parseRequest, claudePrompt, claudeLink, apiSystem, callClaude, findSameRequest } from './claude.js';
import { href } from './routes.js';

const MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

// =========================================================
// Claude への依頼ダイアログ
// =========================================================
export async function claudeJobDialog({ kind, key, scope = '', n = 0, inputs = [] }) {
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
  } else if (kind === 'explain') {
    body = `<h2>Claudeに詳しい解説を作ってもらう</h2><p class="muted">${esc(examTitle(key))} 第${n}問</p>
      <p class="muted">「プロセス → 解答例 → 解説 → 答え」の順で、詳しい解説を作ります。</p>`;
  } else if (kind === 'grade') {
    body = `<h2>答案を採点してもらう</h2><p class="muted">${esc(examTitle(key))}</p>
      <fieldset><legend>答案</legend>${radios('answer', answers, f => baseName(f.path))}</fieldset>
      <fieldset><legend>問題PDF</legend>${radios('problem', exam.files, f => f.label)}</fieldset>`;
  } else if (kind === 'mock') {
    const univ = S.cfg.mainUniv;
    const subs = S.cat.subjectsByUniv.get(univ) || ['英語'];
    body = `<h2>Claudeに予想問題を作ってもらう</h2>
      <div class="row">
        <label>大学<select name="univ">${options(S.cat.univs, univ)}</select></label>
        <label>科目<select name="subject">${options([...new Set([...subs, ...SUBJECTS])])}</select></label>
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
  if (kind !== 'free') body += '<label>追加の要望（任意）<textarea name="wish" rows="3" placeholder="例：別解も、図の説明をくわしく"></textarea></label>';
  const res = await jobForm(body, { api: hasApi && kind !== 'free' }, f => {
    if (kind === 'mock') f.subject.onchange = () => { f.minutes.value = limitFor(f.subject.value); };
  });
  if (!res) return;
  const { fd, go } = res;
  let job;
  if (kind === 'answer') job = buildAnswerJob({ key, problem: fd.get('problem'), scope: fd.get('scope').trim(), wish: fd.get('wish').trim() });
  else if (kind === 'explain') job = buildExplainJob({ key, n, inputs, wish: fd.get('wish').trim() });
  else if (kind === 'grade') job = buildGradeJob({ key, problem: fd.get('problem'), answer: fd.get('answer'), wish: fd.get('wish').trim() });
  else if (kind === 'mock') {
    const univ = fd.get('univ'), subject = fd.get('subject');
    const refs = S.cat.exams.filter(e => e.univ === univ && e.subject === subject && e.year).slice(0, 3).map(e => e.files[0].path);
    job = buildMockJob({ univ, subject, form: fd.get('form'), minutes: fd.get('minutes'), level: fd.get('level'), refs, b4: go === 'queue' && !!fd.get('b4'), wish: fd.get('wish').trim() });
  } else job = buildFreeJob({ text: fd.get('text').trim(), inputs: [] });

  return submitJob(job, go);
}

// 依頼の入力画面。送り方のボタンを付けて、{ fd: 入力内容, go: 'api' | 'queue' } を返す（やめたら undefined）
export function jobForm(body, { title = '', api = !!S.cfg.apiKey } = {}, onMount) {
  return dialog(`${title ? `<h2>${title}</h2>` : ''}<form id="jf" class="form">${body}
      <div class="row end">
        <button type="button" class="btn" data-close="">キャンセル</button>
        ${api ? '<button class="btn" name="go" value="api">今すぐ作る（API）</button>' : ''}
        <button class="btn primary" name="go" value="queue">GitHub経由で依頼</button>
      </div></form>`, (d, close) => {
    const f = d.querySelector('#jf');
    onMount?.(f);
    f.onsubmit = e => {
      e.preventDefault();
      close({ fd: new FormData(f), go: e.submitter?.value || 'queue' });
    };
  });
}

// 依頼を GitHub に保存する（go = 'api' ならその場で作る）
let sending = false; // 続けて押しても1件だけ送る
export async function submitJob(job, go = 'queue') {
  if (go === 'api') return runApi(job);
  if (sending) return;
  sending = true;
  let saved = false;
  try {
    // 別の端末や Claude が処理した分も見るため、一覧を取り直してから照合する
    S.files = await S.gh.tree();
    rebuild();
    const same = await findSameRequest(job, S.cat.requests, f => getText(f), p => S.cat.paths.has(p));
    if (same && !(await confirmResend(job, same))) return S.rerender(true); // 取り直した状態を画面に出す
    await uploadText(requestPath(job), requestFile(job), `アプリ: Claudeへの依頼（${job.title}）`);
    saved = true;
  } catch (err) { toast('依頼を保存できません：' + err.message); }
  finally { sending = false; }
  if (!saved) return;
  S.rerender(true);
  await promptDialog('依頼をGitHubに保存しました', job.sentence, job.hint);
}

// 同じ依頼があるときに確かめる。送るなら true
async function confirmResend(job, same) {
  if (same.pending) {
    const v = await dialog(`<h2>同じ依頼がまだ処理されていません</h2>
      <p>${esc(job.title)}（${esc(job.type)}）は依頼済みです。Claude に下の文を送ると処理されます。</p>
      <pre class="prompt">${esc(job.sentence || claudePrompt(S.cfg.repo))}</pre>
      <div class="row end">
        <button class="btn" data-close="send">もう1件送る</button>
        <button class="btn" data-close="prompt">Claudeに送る文を使う</button>
        <button class="btn primary" data-close="">閉じる</button>
      </div>`);
    if (v === 'prompt') await promptDialog('依頼済みです', job.sentence, job.hint);
    return v === 'send';
  }
  let note = job.wish || ''; // 入力画面で書いた要望は引き継ぐ
  const v = await dialog(`<h2>この依頼は処理済みです</h2>
    <p>${esc(job.title)}（${esc(job.type)}）の結果があります。作り直すときは、直してほしい点を書いてください。</p>
    <div class="form"><label>直してほしい点<textarea name="note" rows="3" placeholder="例：第2問の解説をくわしく／解答番号8の解説も足す">${esc(note)}</textarea></label></div>
    <div class="row end">
      <button type="button" class="btn" data-close="">キャンセル</button>
      <button type="button" class="btn" data-close="again"${note ? '' : ' disabled'}>書いた点を直して再依頼</button>
      ${same.outputs.length ? '<button type="button" class="btn primary" data-close="open">結果を開く</button>' : ''}
    </div>`, d => {
    const t = d.querySelector('[name=note]'), b = d.querySelector('[data-close=again]');
    t.oninput = () => { note = t.value.trim(); b.disabled = !note; };
  });
  if (v === 'open') location.hash = href('file', same.outputs[0]);
  if (v !== 'again') return false;
  const before = same.outputs.length ? `前回の結果（${same.outputs.join('、')}）を読んだうえで、` : '';
  job.wish = `${before}次の点を直す：${note}`;
  return true;
}

async function promptDialog(title, text = claudePrompt(S.cfg.repo), hint = '') {
  await dialog(`<h2>${esc(title)}</h2>
    <p>自動処理が終わると、結果がアプリに表示されます。始まらないときは、Claude（GitHub連携のできる画面）で次の文を送ります。「Claudeを開く」なら文は入力済みです。</p>
    ${hint ? `<p>${esc(hint)}</p>` : ''}
    <pre class="prompt">${esc(text)}</pre>
    <div class="row end">
      <button class="btn" data-copy>文をコピー</button>
      <a class="btn" href="${esc(claudeLink(S.cfg.repo, text))}" target="_blank" rel="noopener">Claudeを開く</a>
      <button class="btn primary" data-close="">閉じる</button>
    </div>`, d => {
    d.querySelector('[data-copy]').onclick = () => copyToast(text);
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
      apiKey: S.cfg.apiKey, model: job.model || S.cfg.model, system: apiSystem(job), docs, signal: ctrl.signal, maxTokens: job.maxTokens,
      text: '添付の資料をもとに、依頼どおりに作成してください。',
      onText: t => { sv.textContent = t; sv.scrollTop = sv.scrollHeight; },
    });
    st.textContent = 'GitHubに保存中…';
    const head = `<!-- ${job.type}：${job.model || S.cfg.model}（API）${nowText()} -->\n\n`;
    let done = '保存しました';
    if (job.save) {
      done = await job.save(out, head);
    } else if (job.outputs[1]?.endsWith('_解答.md')) {
      const [q, a = ''] = out.split(/^\s*===解答===\s*$/m);
      await uploadText(job.outputs[0], head + q.trim() + '\n', `アプリ: ${job.title}`);
      await uploadText(job.outputs[1], head + a.trim() + '\n', `アプリ: ${job.title}（解答）`);
    } else {
      await uploadText(job.outputs[0], head + out.trim() + '\n', `アプリ: ${job.title}（${job.type}）`);
    }
    d.close();
    toast(done);
    location.hash = href('file', job.outputs[0]);
  } catch (err) {
    if (ctrl.signal.aborted) { toast('中止しました'); return; }
    st.textContent = 'エラー：' + (err.message || err);
    d.querySelector('#stop').textContent = '閉じる';
  }
}

// =========================================================
// Claude の画面（依頼一覧・Claudeの解答と採点・予想問題）
// =========================================================
const reqCache = new Map(); // sha → parsed

export function claudeView(el) {
  const claudeFiles = [];
  for (const [key, list] of S.cat.answers) for (const f of list) {
    const t = answerType(f.path);
    if (t === 'Claude解答' || t === 'Claude解説' || t === '採点') claudeFiles.push({ key, f, t });
  }
  claudeFiles.sort((a, b) => baseName(b.f.path).replace(/^\D+/, '').localeCompare(baseName(a.f.path).replace(/^\D+/, '')));
  el.innerHTML = `
  <section>
    <h1>Claude</h1>
    <div class="row">
      <button class="btn primary" data-act="copy">文をコピー</button>
      <a class="btn" href="${esc(claudeLink(S.cfg.repo, claudePrompt(S.cfg.repo)))}" target="_blank" rel="noopener">Claudeを開く</a>
      <button class="btn" data-act="free">自由に依頼する</button>
      <button class="btn" data-act="mock">予想問題を作ってもらう</button>
    </div>
    <details class="about"><summary>説明と依頼の文</summary>
      <p>アプリの依頼は <code>${esc(REQ_DIR)}/</code> に保存されます。自動処理を設定していれば、保存すると処理が始まります。そうでないときや始まらないときは、Claude に下の文を送ると、未処理の依頼をまとめて処理して GitHub に結果を保存します。</p>
      <pre class="prompt">${esc(claudePrompt(S.cfg.repo))}</pre>
      ${S.cfg.apiKey ? '' : '<p class="muted">設定で Anthropic の APIキーを入れると、その場で作る「今すぐ作る（API）」も使えます（API利用料は別にかかります）。</p>'}
    </details>
  </section>
  <section>
    <h2>依頼一覧</h2>
    <ul class="rows" id="reqs"><li class="muted pad">読み込み中…</li></ul>
    <details id="olds" class="older" hidden><summary></summary><ul class="rows"></ul></details>
  </section>
  <section id="others" hidden>
    <h2>依頼一覧にない解答・採点</h2>
    <ul class="rows"></ul>
  </section>
  <section>
    <h2>予想問題（模試フォルダ）</h2>
    ${S.cat.mockFiles.length ? `<ul class="rows">${S.cat.mockFiles.map(f => `<li><a class="row-link" href="${href('file', f.path)}"><span class="t">${esc(baseName(f.path))}</span></a></li>`).join('')}</ul>` : '<p class="muted">まだありません。</p>'}
  </section>`;

  el.onclick = async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.act === 'copy') copyToast(claudePrompt(S.cfg.repo));
    if (t.dataset.act === 'free') claudeJobDialog({ kind: 'free' });
    if (t.dataset.act === 'mock') claudeJobDialog({ kind: 'mock' });
    if (t.dataset.rm) await deleteAfterConfirm(t.dataset.rm, 'この依頼を削除しますか？（作られた結果は消えません）');
  };

  (async () => {
    const ul = el.querySelector('#reqs');
    const files = S.cat.requests.slice(0, 40);
    const rows = [];
    for (const f of files) {
      try {
        if (!reqCache.has(f.sha)) reqCache.set(f.sha, parseRequest(await getText(f)));
        rows.push({ f, m: reqCache.get(f.sha) });
      } catch { rows.push({ f, m: { outputs: [], inputs: [] } }); }
    }
    if (!ul.isConnected) return;
    // 依頼一覧のボタンから開けないファイルだけを下に出す（削除した依頼や、APIで作った解答）
    const listed = new Set(rows.flatMap(r => r.m.outputs));
    const rest = claudeFiles.filter(x => !listed.has(x.f.path));
    const others = el.querySelector('#others');
    others.hidden = !rest.length;
    others.querySelector('ul').innerHTML = rest.slice(0, 30).map(({ key, f, t }) => `<li><a class="row-link" href="${href('file', f.path)}"><span class="t">${esc(examTitle(key))}</span><span class="badge">${esc(t)}</span><span class="meta">${esc(baseName(f.path))}</span></a></li>`).join('');
    if (!rows.length) { ul.innerHTML = '<li class="muted pad">依頼はまだありません。過去問の画面の「解答を作ってもらう」などから依頼できます。</li>'; return; }
    // 未処理は全部、完了は新しい3件だけ出して、残りはたたむ
    const shown = [], older = [];
    let doneCount = 0;
    for (const { f, m } of rows) {
      const made = m.outputs.filter(p => S.cat.paths.has(p));
      const done = m['状態'] === '完了' || (m.outputs.length && made.length === m.outputs.length);
      (done && ++doneCount > 3 ? older : shown).push(`<li class="req"><div class="req-main">
          <span class="t">${esc(m['件名'] || baseName(f.path))}</span>
          <span class="badge ${done ? 's-done' : ''}">${done ? '完了' : '未処理'}</span>
          <span class="meta">${esc(m['種類'] || '')}　${esc(m['依頼日'] || '')}</span></div>
        <div class="acts">${made.map(p => `<a class="btn sm" href="${href('file', p)}">${esc(baseName(p).replace(/\.md$/, ''))}</a>`).join('')}
          <a class="btn sm" href="${href('file', f.path)}">依頼文</a><button class="btn sm" data-rm="${esc(f.path)}">削除</button></div></li>`);
    }
    ul.innerHTML = shown.join('');
    const olds = el.querySelector('#olds');
    olds.hidden = !older.length;
    olds.querySelector('summary').textContent = `前の依頼（${older.length}件）`;
    olds.querySelector('ul').innerHTML = older.join('');
  })();
}
