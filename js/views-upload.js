// アップロード（過去問PDF・解答や答案）と、ファイル名を決まりどおりに整える
import { S, getBytes, uploadBytes, deletePath, fileAt, qnFor } from './core.js';
import { parseFileName, examPath, answerName, badlyNamed } from './naming.js';
import { examTitle, splitKey, answerDir, USER_ANSWER_TYPES, SUBJECTS } from './catalog.js';
import { esc, toast, dialog, confirmBox, ext, baseName, shrinkImage, stamp } from './ui.js';
import { href } from './routes.js';
import { qOptions } from './qrecord.js';

const qOptionsOf = key => { const { univ, subject } = splitKey(key); return qOptions(qnFor(univ, subject)); };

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
        <label>種類<select name="type">${USER_ANSWER_TYPES.map(t => `<option>${t}</option>`).join('')}</select></label>
        <label>大問<select name="q">${S.cat.exams[0] ? qOptionsOf(S.cat.exams[0].key) : ''}</select></label>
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
  af.onchange = e => { if (e.target.name === 'key') af.q.innerHTML = qOptionsOf(af.key.value); hint(); };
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
