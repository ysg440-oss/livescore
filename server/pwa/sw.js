// 경기 분석 앱: 항상 최신 내용을 먼저 받고, 인터넷이 안 될 때만 마지막으로 본 화면을 보여줌
const C = "lv-v1";
self.addEventListener("install", e => { e.waitUntil(caches.open(C).then(c => c.addAll(["icon-192.png", "icon-512.png", "apple-touch-icon.png", "manifest.webmanifest"]))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET" || new URL(r.url).origin !== location.origin) return;
  e.respondWith(fetch(r).then(res => {
    if (res.ok && res.type === "basic") { const cp = res.clone(); caches.open(C).then(c => c.put(r, cp)); }
    return res;
  }).catch(() => caches.match(r).then(m => m || new Response("<meta charset=utf-8><div style='font:16px sans-serif;padding:40px;text-align:center'>인터넷 연결을 확인해 주세요.</div>", { headers: { "Content-Type": "text/html; charset=utf-8" } }))));
});
