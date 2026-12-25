// 画面共通の小道具
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

const pad2 = n => String(n).padStart(2, '0');
export const ymd = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export const today = () => ymd();
export const md = s => { // 'YYYY-MM-DD' → 'M/D'
  if (!s) return '';
  const [, m, d] = s.split('-');
  return `${+m}/${+d}`;
};
export const stamp = (d = new Date()) =>
  `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
export const nowText = (d = new Date()) => `${ymd(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const pct = (s, m) => (m > 0 && s !== '' && s != null ? Math.round((s / m) * 100) : null);
export const kb = n => (n > 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB');
export const ext = p => (p.match(/\.([^./]+)$/)?.[1] || '').toLowerCase();
export const baseName = p => p.split('/').pop();

// 更新が新しい方の記録（同じなら後ろ）。片方がなければある方
export const newer = (x, y) => (!x ? y : !y ? x : (y.updatedAt || 0) >= (x.updatedAt || 0) ? y : x);
// 入力欄の数。空欄は空文字のまま
export const formNum = (fd, name) => { const v = fd.get(name); return v === '' || v == null ? '' : +v; };
// 選択肢。list は値の配列（表示を変えるときは [値, 表示]）
export const options = (list, cur) => list.map(x => {
  const [v, label] = Array.isArray(x) ? x : [x, x];
  return `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
}).join('');

export function toast(msg, ms = 2800) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), ms);
}

// モーダル。[data-close="値"] を押すとその値で閉じる
export function dialog(html, onMount) {
  const d = $('#dlg');
  d.innerHTML = `<div class="dlg-body">${html}</div>`;
  return new Promise(resolve => {
    let done = false;
    const close = v => { if (done) return; done = true; if (d.open) d.close(); resolve(v); };
    // 直前のダイアログの close イベントが遅れて届くことがあるので、開いている間は無視する
    d.onclose = () => { if (!d.open) close(undefined); };
    d.onclick = e => {
      const b = e.target.closest('[data-close]');
      if (b) { e.preventDefault(); close(b.dataset.close || undefined); }
      else if (e.target === d) close(undefined);
    };
    d.showModal();
    onMount?.(d, close);
  });
}

export const confirmBox = (msg, okLabel = 'OK') =>
  dialog(`<p class="pre">${esc(msg)}</p>
    <div class="row end"><button class="btn" data-close="">キャンセル</button>
    <button class="btn primary" data-close="ok">${esc(okLabel)}</button></div>`).then(v => v === 'ok');

// アップロードの間はボタンを止めて進み具合を出す。失敗したら知らせて元に戻す
export async function whileUploading(btn, run) {
  const label = btn.textContent;
  btn.disabled = true;
  try {
    await run((n, total) => { btn.textContent = `アップロード中… ${n}/${total}`; });
  } catch (err) {
    toast('アップロードできません：' + err.message);
    btn.disabled = false;
    btn.textContent = label;
  }
}

// ブラウザに保存させる
export function saveBytes(bytes, name, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove(); return ok;
  }
}
export const copyToast = async text => toast((await copyText(text)) ? 'コピーしました' : 'コピーできませんでした');

// 大きい写真はアップロード前に縮小（リポジトリを重くしないため）
export async function shrinkImage(file, maxSide = 2400, quality = 0.85) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.5 * 1048576) return null;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', quality));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch { return null; }
}
