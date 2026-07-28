const CACHE_NAME = "duoduo-ledger-v3";
const APP_SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./chart.min.js",
  "./manifest.json",
  "./icon.svg"
];

// 安装：缓存 App Shell
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(APP_SHELL).catch(() => {})
    )
  );
  self.skipWaiting();
});

// 激活：清理旧缓存
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// 请求拦截：本地文件用网络优先（保证更新生效），CDN 用缓存优先
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;

  const url = new URL(e.request.url);

  // CDN 资源：缓存优先
  if (url.origin !== self.location.origin) {
    e.respondWith(
      caches.match(e.request).then((cached) => {
        if (cached) return cached;
        return fetch(e.request).then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(e.request, clone).catch(() => {});
          });
          return response;
        }).catch(() => cached);
      })
    );
    return;
  }

  // 本地文件：网络优先，网络失败才用缓存（保证代码更新立即生效）
  e.respondWith(
    fetch(e.request).then((response) => {
      const clone = response.clone();
      caches.open(CACHE_NAME).then((cache) => {
        cache.put(e.request, clone).catch(() => {});
      });
      return response;
    }).catch(() => {
      return caches.match(e.request).then((cached) => {
        return cached || new Response("离线且无缓存", { status: 503 });
      });
    })
  );
});
