// 初期設定・ホーム・一覧・過去問の詳細・ファイル表示
import { S, saveCfg, connect, refresh, getBytes, uploadBytes, uploadText, deletePath, fileAt, limitFor } from './core.js';
import { GitHub } from './gh.js';
import { DATA_PATH, STATUS_LABEL } from './store.js';
import { examKey, examTitle, splitKey, answerDir, answerType, ANSWER_TYPES } from './catalog.js';
import { esc, toast, dialog, confirmBox, today, md, uid, pct, kb, ext, baseName, saveBytes, shrinkImage, stamp } from './ui.js';
import { PdfViewer } from './pdfview.js';
import { renderMarkdown } from './md.js';
import { claudeMd } from './claudemd.js';
import { claudeJobDialog } from './views-more.js';

const href = (name, arg = '') => `#/${name}${arg !== '' ? '/' + encodeURIComponent(arg) : ''}`;
export { href };

// ---------- 初期設定 ----------
export function setupView(el) {
  const c = S.cfg;
  el.innerHTML = `
  <section class="narrow">
    <h1>はじめに</h1>
    <p>過去問PDFが入っている非公開リポジトリに接続します。トークンはこの端末のブラウザにだけ保存されます。</p>
    <form id="f" class="form">
      <label>リポジトリ<input name="repo" required value="${esc(c.repo)}" placeholder="ユーザー名/リポジトリ名" autocapitalize="off" autocomplete="off"></label>
      <label>ブランチ<input name="branch" required value="${esc(c.branch)}" autocapitalize="off"></label>
      <label>GitHubトークン（github_pat_…）<input name="token" type="password" required value="${esc(c.token)}" autocomplete="off"></label>
      <label class="check"><input type="checkbox" name="md" checked> Claude用の説明書（CLAUDE.md）がなければ作る</label>
      <button class="btn primary wide">接続する</button>
      <p id="msg" class="msg"></p>
    </form>
    <details class="help"><summary>トークンの作り方</summary>
      <ol>
        <li>GitHub 右上のアイコン → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token</li>
        <li>Repository access：Only select repositories で過去問のリポジトリを選ぶ</li>
        <li>Repository permissions → Contents を「Read and write」にする</li>
        <li>Generate token を押し、表示された文字列をここに貼る</li>
      </ol>
    </details>
  </section>`;
  el.querySelector('#f').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = el.querySelector('#msg');
    const cfg = { repo: fd.get('repo').trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, ''), branch: fd.get('branch').trim(), token: fd.get('token').trim() };
    msg.textContent = '確認中…';
    try {
      const gh = new GitHub(cfg);
      const info = await gh.repoInfo();
      if (!info.permissions?.push) throw new Error('トークンに書き込み権限がありません（Contents: Read and write にしてください）');
      Object.assign(S.cfg, cfg);
      saveCfg();
      localStorage.removeItem('kk-data'); localStorage.removeItem('kk-data-sha'); localStorage.removeItem('kk-dirty'); localStorage.removeItem('kk-tree');
      connect();
      msg.textContent = 'ファイル一覧を読み込み中…';
      await refresh();
      if (fd.get('md') && !fileAt('CLAUDE.md')) await uploadText('CLAUDE.md', claudeMd(S.cfg.mainUniv), 'アプリ: CLAUDE.md を作成');
      if (!fileAt(DATA_PATH)) await S.store.save();
      location.hash = '#/';
    } catch (err) {
      msg.textContent = 'エラー：' + (err.message || err);
    }
  };
}

// ---------- 共通部品 ----------
function statusBadge(key) {
  const s = S.store.status(key);
  const b = S.store.best(key);
  const r = S.store.rec(key);
  let t = STATUS_LABEL[s];
  if (s === 'done' && b != null) t += ` ${b}%`;
  if (s === 'plan') t += ` ${md(r.nextDate)}`;
  return `<span class="badge s-${s}">${esc(t)}</span>`;
}

function cell(key) {
  const exam = S.cat.byKey.get(key);
  if (!exam) return '<td class="na">—</td>';
  const s = S.store.status(key);
  const b = S.store.best(key);
  const r = S.store.rec(key);
  const t = s === 'done' ? (b != null ? b + '%' : '済') : s === 'redo' ? '再' : s === 'plan' ? md(r.nextDate) : '';
  return `<td class="c s-${s}"><a href="${href('exam', key)}" aria-label="${esc(examTitle(key))} ${STATUS_LABEL[s]}">${esc(t)}</a></td>`;
}

export function progressTable(univ) {
  const subs = S.cat.subjectsByUniv.get(univ) || [];
  const years = S.cat.yearsByUniv.get(univ) || [];
  if (!subs.length) return '<p class="muted">PDFがまだありません。</p>';
  return `<div class="scroll"><table class="grid">
    <thead><tr><th>年度</th>${subs.map(s => `<th>${esc(s)}</th>`).join('')}</tr></thead>
    <tbody>${years.map(y => `<tr><th>${y ?? '不明'}</th>${subs.map(s => cell(examKey(univ, s, y))).join('')}</tr>`).join('')}</tbody>
  </table></div>`;
}

const LEGEND = `<p class="legend"><span class="sw s-done">78%</span>演習済（最高得点率）
  <span class="sw s-redo">再</span>やり直し <span class="sw s-plan">12/3</span>予定 <span class="sw s-todo"></span>未着手</p>`;

function countFor(univ) {
  const es = S.cat.exams.filter(e => e.univ === univ);
  let done = 0, redo = 0;
  for (const e of es) {
    const r = S.store.data.exams[e.key];
    if (r?.attempts?.length) done++;
    if (r?.redo) redo++;
  }
  return { total: es.length, done, redo };
}

function examRow(key, extra = '') {
  return `<li><a class="row-link" href="${href('exam', key)}"><span class="t">${esc(examTitle(key))}</span>${statusBadge(key)}${extra}</a></li>`;
}

// ---------- ホーム ----------
export function homeView(el) {
  const main = S.cfg.mainUniv;
  const { total, done, redo } = countFor(main);
  const t = today();
  const due = [], redos = [];
  for (const [key, r] of Object.entries(S.store.data.exams)) {
    if (!S.cat.byKey.has(key)) continue;
    if (r.redo) redos.push(key);
    else if (r.nextDate && r.nextDate <= t) due.push(key);
  }
  due.sort((a, b) => S.store.rec(a).nextDate.localeCompare(S.store.rec(b).nextDate));
  const upcoming = Object.entries(S.store.data.exams)
    .filter(([k, r]) => S.cat.byKey.has(k) && !r.redo && r.nextDate > t)
    .sort((a, b) => a[1].nextDate.localeCompare(b[1].nextDate)).slice(0, 5).map(([k]) => k);
  const recent = [];
  for (const [key, r] of Object.entries(S.store.data.exams)) for (const a of r.attempts || []) recent.push({ key, a });
  recent.sort((x, y) => (y.a.date || '').localeCompare(x.a.date || '') || (y.a.id || '').localeCompare(x.a.id || ''));
  const running = S.store.mocks().filter(m => m.status !== 'done');
  const subs = S.cat.univs.filter(u => u !== main);
  const rate = total ? Math.round((done / total) * 100) : 0;

  el.innerHTML = `
  <section class="hero">
    <div>
      <p class="kicker">メイン</p>
      <h1>${esc(main)}</h1>
      <p class="stat"><b>${done}</b> / ${total} 演習済　やり直し <b>${redo}</b></p>
      <div class="meter" role="img" aria-label="進捗 ${rate}%"><span style="width:${rate}%"></span></div>
    </div>
    <div class="quick">
      <a class="btn primary" href="#/mock">模試を始める</a>
      <a class="btn" href="#/list">過去問を探す</a>
      <a class="btn" href="#/upload">アップロード</a>
    </div>
  </section>
  ${running.length ? `<section><h2>進行中の模試</h2><ul class="rows">${running.map(m => `<li><a class="row-link" href="${href('mock', m.id)}"><span class="t">${esc(m.title)}</span><span class="badge">${m.status === 'running' ? '実施中' : '未開始'}</span></a></li>`).join('')}</ul></section>` : ''}
  <section class="cols">
    <div>
      <h2>今日やること</h2>
      ${due.length ? `<ul class="rows">${due.map(k => examRow(k)).join('')}</ul>` : '<p class="muted">予定日が来ている過去問はありません。</p>'}
      ${upcoming.length ? `<h3>この先の予定</h3><ul class="rows">${upcoming.map(k => examRow(k)).join('')}</ul>` : ''}
    </div>
    <div>
      <h2>やり直し</h2>
      ${redos.length ? `<ul class="rows">${redos.map(k => examRow(k)).join('')}</ul>` : '<p class="muted">やり直し中の過去問はありません。</p>'}
    </div>
  </section>
  <section class="split">
    <div>
    <h2>進捗表　${esc(main)}</h2>
    ${LEGEND}
    ${progressTable(main)}
    </div>
    <div>
    <h2>最近の演習</h2>
    ${recent.length ? `<ul class="rows">${recent.slice(0, 10).map(({ key, a }) => `<li><a class="row-link" href="${href('exam', key)}"><span class="t">${esc(examTitle(key))}</span><span class="meta">${md(a.date)}　${a.max ? `${esc(a.score)}/${esc(a.max)}（${pct(a.score, a.max)}%）` : ''}${a.minutes ? `　${esc(a.minutes)}分` : ''}</span></a></li>`).join('')}</ul>` : '<p class="muted">まだ記録がありません。過去問を開いて「記録を追加」から始めます。</p>'}
    </div>
  </section>
  ${subs.length ? `<section><h2>サブ（演習用）</h2>${subs.map(u => {
    const c = countFor(u);
    return `<details class="sub"><summary><b>${esc(u)}</b>　${c.done} / ${c.total} 演習済</summary>${progressTable(u)}</details>`;
  }).join('')}</section>` : ''}`;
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
function lastMax(key) {
  const { univ, subject } = splitKey(key);
  let best = null;
  for (const [k, r] of Object.entries(S.store.data.exams)) {
    const s = splitKey(k);
    if (s.univ !== univ || s.subject !== subject) continue;
    for (const a of r.attempts || []) if (a.max && (!best || (a.date || '') > (best.date || ''))) best = a;
  }
  return best?.max ?? '';
}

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

  el.innerHTML = `
  <section>
    <p class="crumb"><a href="#/list">一覧</a> ／ ${esc(univ)} ／ ${esc(subject)}</p>
    <div class="toolbar">
      <h1>${esc(examTitle(key))}</h1>
      ${statusBadge(key)}
    </div>
    <p class="pager">${newer != null ? `<a href="${href('exam', examKey(univ, subject, newer))}">← ${newer}</a>` : ''}
      ${older != null ? `<a href="${href('exam', examKey(univ, subject, older))}">${older} →</a>` : ''}</p>
  </section>

  <section>
    <h2>問題PDF</h2>
    ${exam ? `<ul class="files">${exam.files.map(f => `<li><span class="t">${esc(f.label)}<small>${esc(baseName(f.path))}・${kb(f.size)}</small></span><span class="acts">${fileButtons(f)}</span></li>`).join('')}</ul>`
      : '<p class="muted">この年度の問題PDFはありません。</p>'}
  </section>

  <section>
    <div class="toolbar"><h2>演習記録</h2><button class="btn primary" data-act="add">記録を追加</button></div>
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
        <label>種類<select name="type">${ANSWER_TYPES.filter(t => t !== 'Claude解答' && t !== '採点').map(t => `<option>${t}</option>`).join('')}</select></label>
        <label>ファイル（PDF・写真・テキスト）<input type="file" name="file" multiple accept=".pdf,image/*,.md,.txt"></label>
      </div>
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
  </section>`;

  el.onclick = async e => {
    const t = e.target.closest('button,[data-act]');
    if (!t) return;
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
  rv.oninput = () => { clearTimeout(timer); timer = setTimeout(saveReview, 700); };
  rv.onchange = e => { if (e.target.type === 'checkbox' || e.target.type === 'date') { clearTimeout(timer); saveReview(); S.rerender(true); } };
  rv.onsubmit = e => e.preventDefault();

  el.querySelector('#up').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const files = fd.getAll('file').filter(f => f && f.size);
    if (!files.length) return toast('ファイルを選んでください');
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      let n = 0;
      for (const f of files) {
        n++;
        btn.textContent = `アップロード中… ${n}/${files.length}`;
        const small = await shrinkImage(f);
        const bytes = small || new Uint8Array(await f.arrayBuffer());
        const e2 = small ? 'jpg' : ext(f.name) || 'bin';
        const path = `${answerDir(key)}/${fd.get('type')}_${stamp()}${files.length > 1 ? '_' + n : ''}.${e2}`;
        await uploadBytes(path, bytes, `アプリ: ${examTitle(key)} の${fd.get('type')}を追加`);
      }
      toast('アップロードしました');
      S.rerender(true);
    } catch (err) {
      toast('アップロードできません：' + err.message);
      btn.disabled = false; btn.textContent = 'GitHubにアップロード';
    }
  };
  return () => clearTimeout(timer);
}

export async function download(path) {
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
        viewer = new PdfViewer(body);
        await viewer.open(bytes);
      } else if (isImg) {
        url = URL.createObjectURL(new Blob([bytes], { type: e === 'jpg' ? 'image/jpeg' : 'image/' + e }));
        body.innerHTML = `<img src="${url}" alt="${esc(baseName(path))}">`;
      } else if (isText) {
        const text = new TextDecoder().decode(bytes);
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

export { limitFor };
