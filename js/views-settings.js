// 設定（試験日・メインの大学・制限時間・Claude API・類題検索モード・ログアウト）
import { S, saveCfg, getText, uploadText, fileAt, limitFor, rebuild, DEFAULT_LIMITS, clearLocalData, clearBlobCache, saveAll } from './core.js';
import { PASS_PATH } from './catalog.js';
import { esc, toast, confirmBox, copyToast } from './ui.js';
import { MODELS } from './claude.js';
import { claudeMd } from './claudemd.js';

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
    <h2>類題検索モード（ほかの人に配る用）</h2>
    <p>一橋大・東京大・京都大などの分析済みの問題を、トークンなしで見られるページです。問題を選ぶと分析と類題が出ます。ほかの人は記録・PDF・問題文・答え・設定を見られません。このアプリにログインしている端末で開くと、問題文も出ます。</p>
    <div class="row"><input id="shareUrl" readonly value="${esc(new URL('ruidai/', location.href.split('#')[0]).href)}">
      <button class="btn" data-act="share-copy">リンクをコピー</button><a class="btn" href="ruidai/" target="_blank" rel="noopener">開く</a></div>
    <p>問題文の合言葉：<b id="sharePass">${fileAt(PASS_PATH) ? '読み込んでいます…' : 'まだありません'}</b>
      ${fileAt(PASS_PATH) ? '<button class="btn sm" data-act="pass-copy">合言葉をコピー</button>' : ''}</p>
    <p class="muted">リンクを知っている人なら誰でも、分析と類題を見られます。問題文は合言葉を入れた人だけが見られます。分析データを増やしたときや合言葉を変えたいときは、Claudeに「類題検索モードのデータを更新して」「合言葉を変えて」と頼んでください。</p>
  </section>
  <section class="narrow">
    <h2>そのほか</h2>
    <div class="row">
      <button class="btn" data-act="md">CLAUDE.md を${fileAt('CLAUDE.md') ? '更新' : '作成'}</button>
      <button class="btn" data-act="cache">PDFのキャッシュを消す</button>
      <button class="btn" data-act="out">この端末からログアウト</button>
    </div>
    <p class="muted">記録は ${esc(c.repo)} の kakomon-data/records.json（共通テストは kyotsu.json）に保存され、どの端末からでも同じ内容が見られます。</p>
  </section>`;
  if (fileAt(PASS_PATH)) getText(PASS_PATH).then(t => { const b = el.querySelector('#sharePass'); if (b) b.textContent = t.trim(); }).catch(() => {});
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
    if (t.dataset.act === 'pass-copy') { copyToast(el.querySelector('#sharePass').textContent); return; }
    if (t.dataset.act === 'share-copy') { copyToast(el.querySelector('#shareUrl').value); return; }
    if (t.dataset.act === 'cache') { await clearBlobCache(); toast('消しました'); }
    if (t.dataset.act === 'out') {
      if (!(await confirmBox('この端末からトークンとキャッシュを消してログアウトしますか？（GitHubの記録は残ります）', 'ログアウト'))) return;
      await saveAll();
      c.token = ''; c.apiKey = ''; saveCfg();
      clearLocalData();
      await clearBlobCache();
      location.hash = '#/setup'; location.reload();
    }
  };
}
