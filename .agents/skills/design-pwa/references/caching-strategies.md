# Service Worker Caching Strategies

## 1. The 5 Core Caching Patterns

### Pattern A: Cache-First (Fastest, Best for Static Assets)
Use for images, fonts, bundled CSS, and JS:
```javascript
self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      return cachedResponse || fetch(event.request).then((networkResponse) => {
        return caches.open('static-v1').then((cache) => {
          cache.put(event.request, networkResponse.clone());
          return networkResponse;
        });
      });
    })
  );
});
```

### Pattern B: Network-First (Best for Fresh Dynamic Data)
Use for user feeds, checkout, and API requests:
```javascript
self.addEventListener('fetch', (event) => {
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
```

### Pattern C: Stale-While-Revalidate (Instant Content with Background Updates)
Use for articles, avatars, and profile pages:
```javascript
self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetched = fetch(event.request).then((response) => {
        caches.open('dynamic-v1').then((cache) => cache.put(event.request, response.clone()));
        return response;
      });
      return cached || fetched;
    })
  );
});
```
