// 起動とページ切り替え
import { S, loadCfg, connect, refresh } from './core.js';
import { setupView, homeView, listView, examView, fileView } from './views-main.js';
import { mockView, claudeView, uploadView, settingsView } from './views-more.js';
import { $, $$, toast } from './ui.js';
import { subjectView } from './views-subject.js';
import { disposeCharts } from './charts.js';

const ROUTES = {
  '': homeView, list: listView, exam: examView, file: fileView, mock: mockView,
  claude: claudeView, upload: uploadView, settings: settingsView, setup: setupView, subject: subjectView,
};
const NAV = { '': '', subject: '', list: 'list', exam: '-', file: '-', mock: 'mock', claude: 'claude', upload: 'list', settings: 'settings', setup: 'settings' };

let cleanup = null;

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const i = h.indexOf('/');
  const name = i < 0 ? h : h.slice(0, i);
  let arg = '';
  if (i >= 0) { try { arg = decodeURIComponent(h.slice(i + 1)); } catch { arg = h.slice(i + 1); } }
  return { name: name in ROUTES ? name : '', arg };
}

function render() {
  let { name, arg } = parseHash();
  if (!S.cfg.token && name !== 'setup') { location.replace('#/setup'); return; }
  const view = $('#view');
  if (typeof cleanup === 'function') { try { cleanup(); } catch { /* ignore */ } }
  cleanup = null;
  disposeCharts();
  view.onclick = view.onchange = view.oninput = view.onsubmit = null;
  document.body.dataset.route = name || 'home';
  for (const a of $$('[data-nav]')) a.classList.toggle('on', a.dataset.nav === NAV[name]);
  try {
    cleanup = ROUTES[name](view, arg);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<section><p>表示できません：${String(e.message || e)}</p><a class="btn" href="#/">ホームへ</a></section>`;
  }
}

// 入力中は画面を作り直さない（強制のときを除く）
S.rerender = (force = false) => {
  const a = document.activeElement;
  if (!force && a && $('#view').contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  if ($('#dlg').open && !force) return;
  if (parseHash().name === 'setup') return;
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
};

window.addEventListener('hashchange', () => {
  const d = $('#dlg');
  if (d.open) d.close();
  render();
  window.scrollTo(0, 0);
});

// 以前の版の大問タイマーが残っていれば消す
try { localStorage.removeItem('kk-qtimer'); } catch { /* ignore */ }

// スマホでは表を縦積みにするので、各セルに見出しを付ける
new MutationObserver(() => {
  for (const c of $$('.stack td:not([data-l])')) {
    let i = 0, p = c;
    while ((p = p.previousElementSibling)) i += p.colSpan;
    c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || '';
  }
}).observe(document.body, { childList: true, subtree: true });

$('#sync').onclick = async () => {
  if (!S.store) return;
  try {
    if (S.store.dirty) await S.store.save();
    await refresh();
    toast('最新の状態にしました');
  } catch (e) { toast('更新できません：' + e.message); }
};

// 閉じる前に未保存があれば保存
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && S.store?.dirty) S.store.save();
});
window.addEventListener('beforeunload', e => {
  if (S.store?.dirty) { S.store.save(); e.preventDefault(); e.returnValue = ''; }
});

loadCfg();
if (S.cfg.token) {
  connect();
  render();
  refresh().catch(e => {
    if (e.status === 401) { S.authError = true; location.hash = '#/setup'; return; }
    toast('GitHubから読み込めません：' + e.message, 5000);
  });
} else {
  render();
}
