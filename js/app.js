// 起動とページ切り替え
import { S, loadCfg, connect, refresh, getQTimer, clearQTimer } from './core.js';
import { setupView, homeView, listView, examView, fileView } from './views-main.js';
import { mockView, claudeView, uploadView, settingsView } from './views-more.js';
import { $, $$, toast, esc, confirmBox } from './ui.js';
import { subjectView, qDialog } from './views-subject.js';
import { disposeCharts } from './charts.js';
import { splitKey } from './catalog.js';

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

// 大問タイマー（画面の右下に常に表示）
const pill = $('#qtimer');
let pillKey = '';
const mmss = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
function drawTimer() {
  const tm = getQTimer();
  if (!tm) { pill.hidden = true; pillKey = ''; return; }
  const id = `${tm.key}#${tm.n}#${tm.start}`;
  if (id !== pillKey) {
    pillKey = id;
    const k = splitKey(tm.key);
    pill.innerHTML = `<span class="qt-t">${esc(k.subject)} ${k.year ?? ''} 第${tm.n}問</span><b></b><span class="qt-l">/ ${tm.limit}:00</span>
      <button type="button" data-qt="rec">記録</button><button type="button" class="x" data-qt="x" aria-label="タイマーを止める">×</button>`;
  }
  pill.hidden = false;
  const ms = Date.now() - tm.start;
  const b = pill.querySelector('b');
  b.textContent = mmss(ms);
  b.classList.toggle('over', ms > tm.limit * 60000);
}
S.onTimer = drawTimer;
setInterval(drawTimer, 1000);
pill.onclick = async e => {
  const t = e.target.closest('[data-qt]');
  const tm = getQTimer();
  if (!t || !tm) return;
  if (t.dataset.qt === 'rec') return qDialog(tm.key, +tm.n, { minutes: Math.max(1, Math.round((Date.now() - tm.start) / 60000)) });
  if (await confirmBox('タイマーを止めますか？（記録はしません）', '止める')) clearQTimer();
};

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
  if (S.store.state === 'error' || S.store.state === 'dirty') return S.store.save();
  try { await refresh(); toast('最新の状態にしました'); } catch (e) { toast('更新できません：' + e.message); }
};

// 閉じる前に未保存があれば保存
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && S.store?.dirty) S.store.save();
});
window.addEventListener('beforeunload', e => {
  if (S.store?.dirty) { S.store.save(); e.preventDefault(); e.returnValue = ''; }
});

loadCfg();
drawTimer();
if (S.cfg.token) {
  connect();
  render();
  refresh().catch(e => toast('GitHubから読み込めません：' + e.message, 5000));
} else {
  render();
}
