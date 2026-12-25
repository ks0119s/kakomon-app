// 設定（試験日・メインの大学・制限時間・Claude API・ログアウト）
import { S, saveCfg, uploadText, fileAt, limitFor, rebuild, DEFAULT_LIMITS, clearLocalData, clearBlobCache, saveAll } from './core.js';
import { esc, toast, confirmBox } from './ui.js';
import { MODELS } from './claude.js';
import { claudeMd } from './claudemd.js';

export function settingsView(el) {
  const c = S.cfg;
  // 過去問がある科目だけ出す（ほかの科目の時間は保存されたまま残る）
  const has = new Set(S.cat.exams.map(e => e.subject));
  const subs = [...new Set([...Object.keys(DEFAULT_LIMITS), ...has])].filter(s => has.has(s));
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
      ${fileAt('CLAUDE.md') ? '' : '<button class="btn" data-act="md">CLAUDE.md を作成</button>'}
      <button class="btn" data-act="cache">PDFのキャッシュを消す</button>
      <button class="btn" data-act="out">この端末からログアウト</button>
    </div>
    <p class="muted">記録は ${esc(c.repo)} の kakomon-data/records.json（共通テストは kyotsu.json）に保存され、どの端末からでも同じ内容が見られます。</p>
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
      if (fileAt('CLAUDE.md')) return;
      try { await uploadText('CLAUDE.md', claudeMd(c.mainUniv), 'アプリ: CLAUDE.md を作成'); toast('保存しました'); S.rerender(true); } catch (err) { toast(err.message); }
    }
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
