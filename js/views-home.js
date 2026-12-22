// 初期設定・ホーム（英語か数学かを選ぶ）・英語のページ
import { S, saveCfg, connect, refresh, uploadText, fileAt, clearLocalData } from './core.js';
import { GitHub } from './gh.js';
import { DATA_PATH } from './store.js';
import { splitKey, subjectColor } from './catalog.js';
import { esc, today, md } from './ui.js';
import { claudeMd } from './claudemd.js';
import { subjHref } from './routes.js';
import { examsOf, univsWith, subjStats, recommend } from './stats.js';
import { examRow } from './views-exam.js';
import { KT_SUBJECTS, itemsOf } from './kyotsu.js';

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
      if (!same) clearLocalData();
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

// ---------- 教科カード ----------
// 年度ごとの小さなマス
function yearStrip(univ, subject) {
  const exams = examsOf(univ, subject).filter(e => e.year).sort((a, b) => a.year - b.year);
  return `<span class="strip" aria-hidden="true">${exams.map(e => `<i class="st-${S.store.status(e.key)}"></i>`).join('')}</span>`;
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

// 共通テストへの入口
function ktPick() {
  return `<a class="scard big" href="#/kt" style="--sc:var(--kt)">
    <span class="scard-name">共通テスト</span>
    <span class="scard-kpis">${Object.keys(KT_SUBJECTS).map(s => `<span>${s}　間違い <b>${itemsOf(S.kt.data, s).length}</b></span>`).join('')}</span>
  </a>`;
}

// ---------- ホーム：まず教科を選ぶ ----------
export function homeView(el) {
  const main = S.cfg.mainUniv;
  const t = today();
  const exam = S.cfg.examDate ? new Date(S.cfg.examDate + 'T00:00:00') : null;
  const days = exam ? Math.ceil((exam - new Date(t + 'T00:00:00')) / 864e5) : null;
  const mainSubjects = S.cat.subjectsByUniv.get(main) || [];
  const enSubs = univsWith('英語').filter(u => u !== main);
  const rest = [...new Set(S.cat.exams.map(e => e.subject))].filter(x => x !== '英語' && x !== '数学');
  const pick = subject => {
    if (mainSubjects.includes(subject)) {
      return subjectCard(main, subject, true, {
        href: subject === '英語' ? '#/en' : '#/math', tag: '',
        note: subject === '英語' && enSubs.length ? `演習用：${enSubs.join('・')}` : '',
      });
    }
    const u = univsWith(subject)[0];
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
    ${pick('英語')}${pick('数学')}${ktPick()}
    ${!S.cat.exams.length ? '<p class="muted">PDFがまだありません。<a href="#/upload">アップロード</a></p>' : ''}
  </section>
  ${todoSection()}
  <section class="quick">
    ${rest.map(x => `<a class="btn sm" href="${subjHref(univsWith(x)[0], x)}">${esc(x)}</a>`).join('')}
    <a class="btn sm" href="#/list">過去問一覧</a>
    <a class="btn sm" href="#/upload">アップロード</a>
  </section>`;
}

// ---------- 英語：一橋大と演習用の大学を並べる ----------
export function englishView(el) {
  const main = S.cfg.mainUniv;
  const univs = univsWith('英語');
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
