// 起動とページ切り替え
import { S, loadCfg, connect, refresh, loadFields, loadAnalysis, loadKeys, saveAll, unsaved } from './core.js';
import { $, $$, toast } from './ui.js';
import { disposeCharts } from './charts.js';
import { setupView, homeView, englishView } from './views-home.js';
import { listView, examView, fileView } from './views-exam.js';
import { subjectView, mathView } from './views-subject.js';
import { problemView } from './views-problem.js';
import { claudeView } from './views-claude.js';
import { uploadView } from './views-upload.js';
import { settingsView } from './views-settings.js';
import { ktView } from './views-kyotsu.js';

const ROUTES = {
  '': homeView, en: englishView, math: mathView, list: listView, exam: examView, file: fileView,
  claude: claudeView, upload: uploadView, settings: settingsView, setup: setupView, subject: subjectView, q: problemView, kt: ktView,
};
// 下のメニューのどれを光らせるか（教科のページは英語か数学か）
const bySubject = arg => (/\|英語(\||$)/.test(arg) ? 'en' : /\|数学(\||$)/.test(arg) ? 'math' : '');
const NAV = {
  '': () => '', en: () => 'en', math: () => 'math', subject: bySubject, exam: bySubject, q: () => 'math', file: () => '-',
  list: () => '', kt: () => 'kt', claude: () => 'claude', upload: () => '', settings: () => 'settings', setup: () => 'settings',
};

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
  // 共通テストを大学の一覧として扱っていた古い版のアドレスは、共通テストのページへ
  if ((name === 'subject' || name === 'exam') && arg.startsWith('共通テスト|')) { location.replace('#/kt'); return; }
  const view = $('#view');
  if (typeof cleanup === 'function') { try { cleanup(); } catch { /* ignore */ } }
  cleanup = null;
  disposeCharts();
  view.onclick = view.onchange = view.oninput = view.onsubmit = null;
  document.body.dataset.route = name || 'home';
  const nav = NAV[name]?.(arg) ?? '';
  for (const a of $$('[data-nav]')) a.classList.toggle('on', a.dataset.nav === nav);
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

// スマホでは表を縦積みにするので、各セルに見出しを付ける（変更が続いても1フレームに1回だけ）
let labelQueued = false;
new MutationObserver(() => {
  if (labelQueued) return;
  labelQueued = true;
  requestAnimationFrame(() => {
    labelQueued = false;
    for (const c of $$('.stack td:not([data-l])')) {
      let i = 0, p = c;
      while ((p = p.previousElementSibling)) i += p.colSpan;
      c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || '';
    }
  });
}).observe(document.body, { childList: true, subtree: true });

$('#sync').onclick = async () => {
  if (!S.store) return;
  try {
    await saveAll();
    await refresh();
    toast('最新の状態にしました');
  } catch (e) { toast('更新できません：' + e.message); }
};

// 閉じる前に未保存があれば保存
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && unsaved()) saveAll();
});
window.addEventListener('beforeunload', e => {
  if (unsaved()) { saveAll(); e.preventDefault(); e.returnValue = ''; }
});

// 新しい版が出たら知らせる（押すと再読み込み）
function showUpdate() {
  if (document.getElementById('upd')) return;
  const b = document.createElement('button');
  b.id = 'upd'; b.type = 'button'; b.textContent = '新しい版があります。押して更新';
  b.onclick = () => { if (unsaved()) saveAll().finally(() => location.reload()); else location.reload(); };
  document.body.appendChild(b);
}
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => { if (e.data?.type === 'updated') showUpdate(); });
  // ホーム画面のアプリは開き直しても再読み込みされないことがあるので、前面に戻ったときにも新しい版を確かめる
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') navigator.serviceWorker.getRegistration().then(r => r?.update()).catch(() => {});
  });
}

loadCfg();
if (S.cfg.token) {
  connect();
  render();
  // 通信を待たずに、手元に保存してある分野・分析で画面を整える
  Promise.all([loadFields(), loadAnalysis()]).then(() => S.rerender()).catch(() => {});
  loadKeys().then(() => S.rerender()).catch(() => {});
  refresh().catch(e => {
    if (e.status === 401) { S.authError = true; location.hash = '#/setup'; return; }
    toast('GitHubから読み込めません：' + e.message, 5000);
  });
} else {
  render();
}
