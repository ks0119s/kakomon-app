// 過去問の一覧・1年度ぶんのページ（PDF・大問・通しの記録・復習・解答・Claude）・ファイル表示
import { S, getBytes, deletePath, fileAt, qnFor } from './core.js';
import { STATUS_LABEL } from './store.js';
import { examKey, examTitle, splitKey, answerType, USER_ANSWER_TYPES, subjectColor } from './catalog.js';
import { esc, toast, dialog, confirmBox, today, md, uid, pct, kb, ext, baseName, saveBytes } from './ui.js';
import { PdfViewer } from './pdfview.js';
import { renderMarkdown } from './md.js';
import { loadLib } from './libs.js';
import { href, subjHref } from './routes.js';
import { lastMax } from './stats.js';
import { qSection, qDialog, qOptions } from './qrecord.js';
import { claudeJobDialog } from './views-claude.js';
import { uploadAnswers } from './views-upload.js';

// ---------- 状態の印と1行（ホームの「今日やること」でも使う） ----------
function statusBadge(key) {
  const s = S.store.status(key);
  const b = S.store.best(key);
  const r = S.store.rec(key);
  let t = STATUS_LABEL[s];
  if (s === 'done' && b != null) t += ` ${b}%`;
  if (s === 'plan') t += ` ${md(r.nextDate)}`;
  return `<span class="badge s-${s}">${esc(t)}</span>`;
}

export function examRow(key, extra = '') {
  const { subject } = splitKey(key);
  return `<li><a class="row-link" href="${href('exam', key)}"><i class="sdot" style="background:${subjectColor(subject)}"></i><span class="t">${esc(examTitle(key))}</span>${statusBadge(key)}${extra}</a></li>`;
}

// ---------- 一覧 ----------
const LF = { q: '', univ: '', subject: '', status: '' };
export function listView(el) {
  const univs = S.cat.univs;
  const subjects = [...new Set(S.cat.exams.map(e => e.subject))];
  const opt = (v, cur, label = v) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
  el.innerHTML = `
  <section>
    <div class="toolbar">
      <h1>過去問一覧</h1>
      <a class="btn" href="#/upload">アップロード</a>
    </div>
    <div class="filters">
      <input type="search" id="q" value="${esc(LF.q)}" placeholder="検索（例：2019 数学、メモの言葉）">
      <select id="fu">${opt('', LF.univ, 'すべての大学')}${univs.map(u => opt(u, LF.univ)).join('')}</select>
      <select id="fs">${opt('', LF.subject, 'すべての科目')}${subjects.map(s => opt(s, LF.subject)).join('')}</select>
      <select id="fst">${opt('', LF.status, 'すべての状態')}${Object.entries(STATUS_LABEL).map(([k, v]) => opt(k, LF.status, v)).join('')}</select>
    </div>
    <p id="cnt" class="muted"></p>
    <ul class="rows" id="rows"></ul>
  </section>`;
  const draw = () => {
    const terms = LF.q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = S.cat.exams.filter(e => {
      if (LF.univ && e.univ !== LF.univ) return false;
      if (LF.subject && e.subject !== LF.subject) return false;
      if (LF.status && S.store.status(e.key) !== LF.status) return false;
      if (!terms.length) return true;
      const r = S.store.rec(e.key);
      const hay = `${e.univ} ${e.subject} ${e.year} ${e.files.map(f => f.path).join(' ')} ${r.notes} ${(r.tags || []).join(' ')}`.toLowerCase();
      return terms.every(t => hay.includes(t));
    });
    el.querySelector('#cnt').textContent = `${list.length} 件`;
    el.querySelector('#rows').innerHTML = list.map(e => {
      const n = (S.cat.answers.get(e.key) || []).length;
      return examRow(e.key, `<span class="meta">PDF ${e.files.length}${n ? `・解答 ${n}` : ''}</span>`);
    }).join('') || '<li class="muted pad">見つかりません。</li>';
  };
  el.querySelector('#q').oninput = e => { LF.q = e.target.value; draw(); };
  el.querySelector('#fu').onchange = e => { LF.univ = e.target.value; draw(); };
  el.querySelector('#fs').onchange = e => { LF.subject = e.target.value; draw(); };
  el.querySelector('#fst').onchange = e => { LF.status = e.target.value; draw(); };
  draw();
}

// ---------- 過去問の詳細 ----------
async function attemptDialog(key, att) {
  const a = att || { id: uid(), date: today(), score: '', max: lastMax(key), minutes: '', part: '', memo: '' };
  const v = await dialog(`
    <h2>${att ? '記録を編集' : '記録を追加'}</h2>
    <p class="muted">${esc(examTitle(key))}</p>
    <form id="af" class="form">
      <label>解いた日<input type="date" name="date" value="${esc(a.date)}" required></label>
      <div class="row">
        <label>得点<input type="number" step="any" inputmode="decimal" name="score" value="${esc(a.score)}"></label>
        <label>満点<input type="number" step="any" inputmode="decimal" name="max" value="${esc(a.max)}"></label>
        <label>時間（分）<input type="number" inputmode="numeric" name="minutes" value="${esc(a.minutes)}"></label>
      </div>
      <label>範囲（空欄なら全部）<input name="part" value="${esc(a.part)}" placeholder="例：大問I・II"></label>
      <label>メモ<textarea name="memo" rows="3">${esc(a.memo)}</textarea></label>
      <div class="row end"><button type="button" class="btn" data-close="">キャンセル</button><button class="btn primary">保存</button></div>
    </form>`, (d, close) => {
    d.querySelector('#af').onsubmit = e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const num = n => (fd.get(n) === '' ? '' : +fd.get(n));
      Object.assign(a, { date: fd.get('date'), score: num('score'), max: num('max'), minutes: num('minutes'), part: fd.get('part').trim(), memo: fd.get('memo').trim() });
      close('ok');
    };
  });
  if (v !== 'ok') return;
  S.store.update(key, r => {
    const i = r.attempts.findIndex(x => x.id === a.id);
    if (i >= 0) r.attempts[i] = a; else r.attempts.push(a);
    r.attempts.sort((x, y) => (x.date || '').localeCompare(y.date || ''));
    if (r.nextDate && r.nextDate <= a.date) r.nextDate = '';
  });
  S.rerender(true);
}

function fileButtons(f) {
  return `<a class="btn" href="${href('file', f.path)}">開く</a><button class="btn" data-dl="${esc(f.path)}">保存</button>`;
}

export function examView(el, key) {
  const exam = S.cat.byKey.get(key);
  const { univ, subject, year } = splitKey(key);
  const r = S.store.rec(key);
  const answers = S.cat.answers.get(key) || [];
  const years = (S.cat.yearsByUniv.get(univ) || []).filter(y => S.cat.byKey.has(examKey(univ, subject, y)));
  const i = years.indexOf(year);
  const newer = i > 0 ? years[i - 1] : null;
  const older = i >= 0 && i < years.length - 1 ? years[i + 1] : null;
  const reqs = S.cat.requests.length;

  el.innerHTML = `<div class="exam-wrap" style="--sc:${subjectColor(subject)}">
  <header class="exam-head">
    <p class="crumb"><a href="${subjHref(univ, subject)}">${esc(univ)} ${esc(subject)}</a></p>
    <div class="toolbar">
      <h1>${year ?? '年度不明'}<small>年</small></h1>
      ${statusBadge(key)}
    </div>
    <p class="pager">${newer != null ? `<a href="${href('exam', examKey(univ, subject, newer))}">← ${newer}年</a>` : '<span></span>'}
      ${older != null ? `<a href="${href('exam', examKey(univ, subject, older))}">${older}年 →</a>` : ''}</p>
  </header>

  <section>
    <h2>問題PDF</h2>
    ${exam ? `<ul class="files">${exam.files.map(f => `<li><span class="t">${esc(f.label)}<small>${esc(baseName(f.path))}・${kb(f.size)}</small></span><span class="acts">${fileButtons(f)}</span></li>`).join('')}</ul>`
      : '<p class="muted">この年度の問題PDFはありません。</p>'}
  </section>
  ${qSection(key)}

  <section>
    <div class="toolbar"><h2>通しで解いた記録</h2><button class="btn primary" data-act="add">記録を追加</button></div>
    ${r.attempts.length ? `<div class="scroll"><table class="tbl stack">
      <thead><tr><th>日付</th><th>得点</th><th>得点率</th><th>時間</th><th>範囲</th><th>メモ</th><th></th></tr></thead>
      <tbody>${[...r.attempts].reverse().map(a => `<tr>
        <td>${esc(a.date)}</td><td class="num">${a.score !== '' ? `${esc(a.score)} / ${esc(a.max)}` : ''}</td>
        <td class="num">${pct(a.score, a.max) != null ? pct(a.score, a.max) + '%' : ''}</td>
        <td class="num">${a.minutes !== '' && a.minutes != null ? esc(a.minutes) + '分' : ''}</td>
        <td>${esc(a.part)}</td><td class="pre">${esc(a.memo)}</td>
        <td class="acts"><button class="btn sm" data-edit="${esc(a.id)}">編集</button><button class="btn sm" data-del="${esc(a.id)}">削除</button></td>
      </tr>`).join('')}</tbody></table></div>` : '<p class="muted">まだ記録がありません。</p>'}
  </section>

  <section>
    <h2>復習</h2>
    <form id="rv" class="form">
      <div class="row">
        <label class="check big"><input type="checkbox" name="redo"${r.redo ? ' checked' : ''}> やり直す</label>
        <label>次に解く日<input type="date" name="nextDate" value="${esc(r.nextDate)}"></label>
      </div>
      <label>タグ（読点・カンマ区切り）<input name="tags" value="${esc((r.tags || []).join('、'))}" placeholder="例：時間不足、整数、和訳"></label>
      <label>復習メモ<textarea name="notes" rows="6" placeholder="間違えた理由、覚えること、次に気をつけること">${esc(r.notes)}</textarea></label>
      <p class="muted" id="rvmsg">入力すると自動で保存されます。</p>
    </form>
  </section>

  <section>
    <div class="toolbar"><h2>解答・答案</h2></div>
    ${answers.length ? `<ul class="files">${answers.map(f => `<li><span class="t">${esc(answerType(f.path))}<small>${esc(baseName(f.path))}・${kb(f.size)}</small></span>
      <span class="acts">${fileButtons(f)}<button class="btn" data-rm="${esc(f.path)}">削除</button></span></li>`).join('')}</ul>` : '<p class="muted">まだありません。答案の写真・PDFや模範解答を集めておけます。</p>'}
    <form id="up" class="form upload">
      <div class="row">
        <label>種類<select name="type">${USER_ANSWER_TYPES.map(t => `<option>${t}</option>`).join('')}</select></label>
        ${qnFor(univ, subject) ? `<label>大問<select name="q">${qOptions(qnFor(univ, subject))}</select></label>` : ''}
      </div>
      <label>ファイル（PDF・写真・テキスト）<input type="file" name="file" multiple accept=".pdf,image/*,.md,.txt"></label>
      <button class="btn">GitHubにアップロード</button>
    </form>
  </section>

  <section>
    <h2>Claude</h2>
    <p class="muted">依頼はリポジトリに保存され、Claude が処理すると結果がここに表示されます。${S.cfg.apiKey ? 'APIキー設定済みなので、その場で作ることもできます。' : ''}</p>
    <div class="row">
      <button class="btn primary" data-act="ans"${exam ? '' : ' disabled'}>解答を作ってもらう</button>
      <button class="btn" data-act="grade"${exam && answers.some(f => answerType(f.path) === '自分の答案') ? '' : ' disabled'}>答案を採点してもらう</button>
      <a class="btn" href="#/claude">依頼一覧${reqs ? `（${reqs}）` : ''}</a>
    </div>
  </section></div>`;

  el.onclick = async e => {
    const t = e.target.closest('button,[data-act]');
    if (!t) return;
    if (t.dataset.q) return qDialog(key, +t.dataset.q);
    if (t.dataset.act === 'add') return attemptDialog(key);
    if (t.dataset.edit) return attemptDialog(key, r.attempts.find(a => a.id === t.dataset.edit));
    if (t.dataset.del) {
      if (!(await confirmBox('この記録を削除しますか？', '削除'))) return;
      S.store.update(key, x => { x.attempts = x.attempts.filter(a => a.id !== t.dataset.del); });
      return S.rerender(true);
    }
    if (t.dataset.dl) return download(t.dataset.dl);
    if (t.dataset.rm) {
      if (!(await confirmBox(`${baseName(t.dataset.rm)} をGitHubから削除しますか？`, '削除'))) return;
      try { await deletePath(t.dataset.rm); toast('削除しました'); S.rerender(true); } catch (err) { toast('削除できません：' + err.message); }
      return;
    }
    if (t.dataset.act === 'ans') return claudeJobDialog({ kind: 'answer', key });
    if (t.dataset.act === 'grade') return claudeJobDialog({ kind: 'grade', key });
  };

  const rv = el.querySelector('#rv');
  let timer;
  const saveReview = () => {
    const fd = new FormData(rv);
    S.store.update(key, x => {
      x.redo = !!fd.get('redo');
      x.nextDate = fd.get('nextDate');
      x.tags = fd.get('tags').split(/[、,，]/).map(s => s.trim()).filter(Boolean);
      x.notes = fd.get('notes');
    });
    el.querySelector('#rvmsg').textContent = '保存しました。';
  };
  let pending = false;
  rv.oninput = () => { pending = true; clearTimeout(timer); timer = setTimeout(() => { pending = false; saveReview(); }, 700); };
  rv.onchange = e => { if (e.target.type === 'checkbox' || e.target.type === 'date') { clearTimeout(timer); pending = false; saveReview(); S.rerender(true); } };
  rv.onsubmit = e => e.preventDefault();

  el.querySelector('#up').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const files = fd.getAll('file').filter(f => f && f.size);
    if (!files.length) return toast('ファイルを選んでください');
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      await uploadAnswers(key, fd.get('type'), fd.get('q') || '', files, (n, t) => { btn.textContent = `アップロード中… ${n}/${t}`; });
      toast('アップロードしました');
      S.rerender(true);
    } catch (err) {
      toast('アップロードできません：' + err.message);
      btn.disabled = false; btn.textContent = 'GitHubにアップロード';
    }
  };
  // 画面を離れるときは、入力途中のメモをすぐ保存する
  return () => { clearTimeout(timer); if (pending && rv.isConnected) saveReview(); };
}

async function download(path) {
  try {
    toast('ダウンロード中…');
    const bytes = await getBytes(path);
    const type = ext(path) === 'pdf' ? 'application/pdf' : 'application/octet-stream';
    saveBytes(bytes, baseName(path), type);
  } catch (err) { toast('取得できません：' + err.message); }
}

// ---------- ファイル表示 ----------
export function fileView(el, path) {
  const f = fileAt(path);
  const e = ext(path);
  const isPdf = e === 'pdf', isImg = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic'].includes(e), isText = ['md', 'txt'].includes(e);
  el.innerHTML = `
  <div class="viewer-bar">
    <button class="btn sm" data-act="back">← 戻る</button>
    <span class="vt">${esc(baseName(path))}</span>
    ${isPdf ? '<span class="zoom"><button class="btn sm" data-z="-">－</button><button class="btn sm" data-z="0">幅</button><button class="btn sm" data-z="+">＋</button></span>' : ''}
    <button class="btn sm" data-act="dl">保存</button>
  </div>
  <div id="vbody" class="${isPdf ? 'pdf-wrap' : isText ? 'doc' : 'img-wrap'}"><p class="muted pad">読み込み中…</p></div>`;
  const body = el.querySelector('#vbody');
  let viewer = null, url = null;
  el.onclick = ev => {
    const t = ev.target.closest('button');
    if (!t) return;
    if (t.dataset.act === 'back') { if (history.length > 1) history.back(); else location.hash = '#/'; }
    if (t.dataset.act === 'dl') download(path);
    if (t.dataset.z && viewer) viewer.setZoom(t.dataset.z === '0' ? 1 : viewer.zoom * (t.dataset.z === '+' ? 1.25 : 0.8));
  };
  (async () => {
    if (!f) { body.innerHTML = '<p class="pad">ファイルが見つかりません。</p>'; return; }
    try {
      const bytes = await getBytes(f);
      if (!body.isConnected) return;
      if (isPdf) {
        body.innerHTML = '';
        await loadLib('pdf');
        if (!body.isConnected) return;
        viewer = new PdfViewer(body);
        await viewer.open(bytes);
      } else if (isImg) {
        url = URL.createObjectURL(new Blob([bytes], { type: e === 'jpg' ? 'image/jpeg' : 'image/' + e }));
        body.innerHTML = `<img src="${url}" alt="${esc(baseName(path))}">`;
      } else if (isText) {
        const text = new TextDecoder().decode(bytes);
        if (e === 'md') await loadLib('md');
        body.innerHTML = e === 'md' ? `<article class="md">${renderMarkdown(text)}</article>` : `<pre class="pre">${esc(text)}</pre>`;
      } else {
        body.innerHTML = '<p class="pad">この形式は表示できません。「保存」で端末に保存してください。</p>';
      }
    } catch (err) {
      body.innerHTML = `<p class="pad">表示できません：${esc(err.message || err)}</p>`;
    }
  })();
  return () => { viewer?.destroy(); if (url) URL.revokeObjectURL(url); };
}
