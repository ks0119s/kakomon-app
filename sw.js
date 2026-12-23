// アプリ本体のキャッシュ（GitHub や Claude への通信には触らない）
// アプリ本体は「まず最新を取り、つながらないときだけ手元」。古いファイルと新しいファイルが混ざると画面が壊れるため
const VER = 'kk-v30';
const SHELL = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'icon.svg'];
const isLib = u => /\/lib\//.test(u.pathname);

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VER);
    await c.addAll(SHELL).catch(() => {});
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    let replaced = false;
    for (const k of await caches.keys()) if (k.startsWith('kk-v') && k !== VER) { await caches.delete(k); replaced = true; }
    await self.clients.claim();
    if (replaced) await notify(); // 前の版から入れ替わったら「新しい版があります」を出す
  })());
});

async function notify() {
  for (const c of await self.clients.matchAll()) c.postMessage({ type: 'updated' });
}

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  const own = u.origin === self.location.origin;
  const font = u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com';
  if (!own && !font) return; // GitHub / Anthropic などはそのまま
  if (own && u.pathname.includes('/blob-cache/')) return;
  e.respondWith((async () => {
    const c = await caches.open(font ? 'kk-fonts' : VER); // フォントはアプリを更新しても残す
    const lib = isLib(u) || font; // ライブラリとフォントは変わらないので、あればそのまま返す
    if (lib) { const hit = await c.match(r); if (hit) return hit; }
    try {
      const res = await fetch(r, lib ? undefined : { cache: 'no-cache' });
      if (res.ok || res.type === 'opaque') c.put(r, res.clone());
      return res;
    } catch (err) {
      const hit = await c.match(r);
      if (hit) return hit;
      throw err;
    }
  })());
});
