self.addEventListener('install', () => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    const reqUrl = new URL(event.request.url);
    if (reqUrl.origin !== self.location.origin) return;

    event.respondWith(
        fetch(event.request).catch(() => new Response('تعذر الاتصال بالإنترنت حالياً، يرجى المحاولة لاحقاً.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        }))
    );
});
