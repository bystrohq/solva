# Offline Experience & Custom Install Prompts

## 1. Custom Install Banner UX (beforeinstallprompt)

```javascript
let deferredPrompt;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  // Show custom in-app install button
  const installBtn = document.getElementById('pwa-install-btn');
  if (installBtn) {
    installBtn.style.display = 'inline-flex';
    installBtn.addEventListener('click', async () => {
      installBtn.style.display = 'none';
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      console.log(`User response: ${outcome}`);
      deferredPrompt = null;
    });
  }
});
```

## 2. iOS Safari Install Instructions

iOS Safari does not support `beforeinstallprompt`. Show a custom banner for iOS:
```javascript
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
const isStandalone = window.matchMedia('(display-mode: standalone)').matches;

if (isIOS && !isStandalone) {
  // Show tooltip: "To install, tap the Share icon and select 'Add to Home Screen'"
}
```

## 3. Offline Fallback Page (/offline.html)

Cache a standalone offline HTML page during the Service Worker `install` event:
```javascript
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open('offline-v1').then((cache) => cache.addAll(['/offline.html']))
  );
});
```
