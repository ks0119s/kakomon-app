// 初期設定・ホーム・一覧・過去問の詳細・ファイル表示
import { S, saveCfg, connect, refresh, getBytes, uploadBytes, uploadText, deletePath, fileAt, limitFor, qnFor } from './core.js';
import { GitHub } from './gh.js';
import { DATA_PATH, STATUS_LABEL } from './store.js';
import { examKey, examTitle, splitKey, answerDir, answerType, ANSWER_TYPES, subjectColor } from './catalog.js';
import { esc, toast, dialog, confirmBox, today, md, uid, pct, kb, ext, baseName, saveBytes, shrinkImage, stamp } from './ui.js';
import { PdfViewer } from './pdfview.js';
import { renderMarkdown } from './md.js';
import { loadLib } from './libs.js';
import { claudeMd } from './claudemd.js';
import { claudeJobDialog, uploadAnswers } from './views-more.js';
import { subjStats, yearStrip, recommend, subjHref, qSection, qDialog } from './views-subject.js';

const href = (name, arg = '') => `#/${name}${arg !== '' ? '/' + encodeURIComponent(arg) : ''}`;
export { href };

// ---------- 初期設定 ----------
export function setupView(el) {
  const c = S.cfg;
  el.innerHTML = `
  <section class="narrow">
    <h1>${S.authError ? 'トークンを入れ直す' : 'はじめに'}</h1>
    ${S.authError ? `<p class="notice">GitHubのトークンが期限切れか、使えなくなっています。新しいトークンを作って貼ってください。まだ送れていない記録は、この端末に残っています。</p>` : '<p>過去問PDFが入っている非公開リポジトリに接続します。トークンはこの端末のブラウザにだけ保存されます。</p>'}
    <form id="f" class="form">
      <label>リポジトリ<input name="repo" required value="${esc(c.repo)}" placeholder="ユーザー名/リポジトリ名" autocapitalize="off" autocomplete="off"></label>
      <label>ブランチ<input name="branch" required value="${esc(c.branch)}" autocapitalize="off"></label>
      <label>GitHubトークン（github_pat_…）<input name="token" type="password" required value="${S.authError ? '' : esc(c.token)}" autocomplete="off"></label>
      <label class="check"><input type="checkbox" name="md" checked> Claude用の説明書（CLAUDE.md）がなければ作る</label>
      <button class="btn primary wide">接続する</button>
      <p id="msg" class="msg"></p>
    </form>
    <details class="help"><summary>トークンの作り方</summary>
      <ol>
        <li>GitHub 右上のアイコン → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token</li>
        <li>Expiration（有効期限）は「No expiration」を選ぶ。期限がなくなり、作り直さずに済みます</li>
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
      // 別のリポジトリにつなぎ直すときだけ、この端末の記録を消す（トークンの更新なら未送信の記録を残す）
      const same = cfg.repo === S.cfg.repo && cfg.branch === S.cfg.branch;
      Object.assign(S.cfg, cfg);
      saveCfg();
      S.authError = false;
      if (!same) for (const k of ['kk-data', 'kk-data-sha', 'kk-dirty', 'kk-tree']) localStorage.removeItem(k);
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

function examRow(key, extra = '') {
  const { subject } = splitKey(key);
  return `<li><a class="row-link" href="${href('exam', key)}"><i class="sdot" style="background:${subjectColor(subject)}"></i><span class="t">${esc(examTitle(key))}</span>${statusBadge(key)}${extra}</a></li>`;
}

// 教科カード。opts.href：飛び先（初期値は教科ページ）、opts.title：大きな見出し（初期値は教科名）、opts.tag：見出し横の小さな文字
function subjectCard(univ, subject, big, opts = {}) {
  const st = subjStats(univ, subject);
  const isMath = subject === '数学';
  let next = '';
  if (isMath && st.qn) {
    const r = recommend(univ, subject, st.qn, 1)[0];
    if (r) next = `${r.e.year}年 第${r.n}問${r.f ? `（${r.f}）` : ''}`;
  } else {
    const e = st.exams.find(x => S.store.status(x.key) === 'todo');
    if (e) next = `${e.year ?? ''}年`;
  }
  const tag = opts.tag ?? (big ? '' : univ);
  return `<a class="scard${big ? ' big' : ''}" href="${opts.href || subjHref(univ, subject)}" style="--sc:${subjectColor(subject)}">
    <span class="scard-name">${esc(opts.title || subject)}${tag ? `<small>${esc(tag)}</small>` : ''}</span>
    <span class="scard-main"><b>${isMath && st.qn ? st.q.tried : st.years}</b><small> / ${isMath && st.qn ? `${st.total * st.qn} 大問` : `${st.total} 年度`}</small></span>
    ${yearStrip(univ, subject)}
    <span class="scard-kpis">
      ${isMath && st.qn ? `<span>得点率 <b>${st.qRate ?? '—'}${st.qRate != null ? '%' : ''}</b></span><span>通しで <b>${st.years}</b>年度</span>`
        : `<span>平均 <b>${st.avg ?? '—'}${st.avg != null ? '%' : ''}</b></span><span>最高 <b>${st.best ?? '—'}${st.best != null ? '%' : ''}</b></span>`}
      ${st.redo ? `<span>やり直し <b>${st.redo}</b></span>` : ''}
    </span>
    ${opts.note ? `<span class="scard-note">${esc(opts.note)}</span>` : ''}
    ${next ? `<span class="scard-next">次は ${esc(next)}</span>` : ''}
  </a>`;
}

// 今日やること（予定日が来た過去問・やり直し・この先の予定）。keep(key) で教科を絞る。何もなければ出さない
function todoSection(keep = () => true) {
  const t = today();
  const due = [], redos = [];
  for (const [key, r] of Object.entries(S.store.data.exams)) {
    if (!S.cat.byKey.has(key) || !keep(key)) continue;
    if (r.redo) redos.push(key);
    else if (r.nextDate && r.nextDate <= t) due.push(key);
  }
  due.sort((a, b) => S.store.rec(a).nextDate.localeCompare(S.store.rec(b).nextDate));
  const upcoming = Object.entries(S.store.data.exams)
    .filter(([k, r]) => S.cat.byKey.has(k) && keep(k) && !r.redo && r.nextDate > t)
    .sort((a, b) => a[1].nextDate.localeCompare(b[1].nextDate)).slice(0, 4).map(([k]) => k);
  if (!due.length && !redos.length && !upcoming.length) return '';
  return `<section>
    <div class="sec-head"><h2>今日やること</h2></div>
    ${due.length ? `<ul class="rows">${due.map(k => examRow(k)).join('')}</ul>` : '<p class="muted">予定日が来ている過去問はありません。</p>'}
    ${redos.length ? `<h3>やり直し</h3><ul class="rows">${redos.map(k => examRow(k)).join('')}</ul>` : ''}
    ${upcoming.length ? `<h3>この先の予定</h3><ul class="rows">${upcoming.map(k => examRow(k)).join('')}</ul>` : ''}
  </section>`;
}

const univsOf = subject => S.cat.univs.filter(u => (S.cat.subjectsByUniv.get(u) || []).includes(subject));

// ---------- ホーム：まず英語か数学かを選ぶ ----------
export function homeView(el) {
  const main = S.cfg.mainUniv;
  const t = today();
  const exam = S.cfg.examDate ? new Date(S.cfg.examDate + 'T00:00:00') : null;
  const days = exam ? Math.ceil((exam - new Date(t + 'T00:00:00')) / 864e5) : null;
  const mainSubjects = S.cat.subjectsByUniv.get(main) || [];
  const enSubs = univsOf('英語').filter(u => u !== main);
  const rest = [...new Set(S.cat.exams.map(e => e.subject))].filter(x => x !== '英語' && x !== '数学');
  const pick = subject => {
    if (mainSubjects.includes(subject)) {
      return subjectCard(main, subject, true, {
        href: subject === '英語' ? '#/en' : '#/math', tag: '',
        note: subject === '英語' && enSubs.length ? `演習用：${enSubs.join('・')}` : '',
      });
    }
    const u = univsOf(subject)[0];
    return u ? subjectCard(u, subject, true, { href: subject === '英語' ? '#/en' : subjHref(u, subject), tag: u }) : '';
  };

  el.innerHTML = `
  <section class="home-head">
    <div>
      <h1>${esc(main)}</h1>
      <p class="home-sub">教科を選んでください</p>
    </div>
    ${days != null && days >= 0 ? `<p class="count"><span>前期試験 ${md(S.cfg.examDate)} まで</span><b>${days}</b><span>日</span></p>` : ''}
  </section>
  <section class="shelf pick">
    ${pick('英語')}${pick('数学')}
    ${!S.cat.exams.length ? '<p class="muted">PDFがまだありません。<a href="#/upload">アップロード</a></p>' : ''}
  </section>
  ${todoSection()}
  <section class="quick">
    ${rest.map(x => `<a class="btn sm" href="${subjHref(univsOf(x)[0], x)}">${esc(x)}</a>`).join('')}
    <a class="btn sm" href="#/list">過去問一覧</a>
    <a class="btn sm" href="#/upload">アップロード</a>
  </section>`;
}

// ---------- 英語：一橋大と演習用の大学を並べる ----------
export function englishView(el) {
  const main = S.cfg.mainUniv;
  const univs = univsOf('英語');
  el.innerHTML = `
  <section class="hub-head" style="--sc:${subjectColor('英語')}">
    <h1>英語</h1>
    <p class="home-sub">${esc(main)}と演習用の大学</p>
  </section>
  <section class="shelf">
    ${univs.map(u => subjectCard(u, '英語', false, { title: u, tag: u === main ? 'メイン' : '演習用' })).join('') || '<p class="muted">英語の過去問がまだありません。<a href="#/upload">アップロード</a></p>'}
  </section>
  ${todoSection(k => splitKey(k).subject === '英語')}
  <section class="quick">
    <a class="btn sm" href="#/list">過去問一覧</a>
    <a class="btn sm" href="#/upload">アップロード</a>
  </section>`;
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
        <label>種類<select name="type">${ANSWER_TYPES.filter(t => t !== 'Claude解答' && t !== '採点' && t !== '類題').map(t => `<option>${t}</option>`).join('')}</select></label>
        ${qnFor(univ, subject) ? `<label>大問<select name="q"><option value="">全体</option>${Array.from({ length: qnFor(univ, subject) }, (_, i) => `<option value="${i + 1}">第${i + 1}問</option>`).join('')}</select></label>` : ''}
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

export { limitFor };
