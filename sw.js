// 起動を速くするためのキャッシュ（アプリ本体だけ。GitHub や Claude への通信には触らない）
const VER = 'kk-v10';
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
    const c = await caches.open(VER);
    const hit = await c.match(r, { ignoreSearch: false });
    // ライブラリとフォントは変わらないので、あればそのまま返す
    if (hit && (isLib(u) || font)) return hit;
    // それ以外は「まず手元を返し、裏で最新を取る」
    const net = fetch(r, own && !isLib(u) ? { cache: 'no-cache' } : undefined).then(async res => {
      if (res.ok || res.type === 'opaque') {
        const copy = res.clone();
        if (hit && res.ok) {
          const a = hit.headers.get('etag') || hit.headers.get('last-modified');
          const b = res.headers.get('etag') || res.headers.get('last-modified');
          if (a && b && a !== b && own) notify();
        }
        c.put(r, copy);
      }
      return res;
    });
    if (hit) { net.catch(() => {}); return hit; }
    return net;
  })());
});
