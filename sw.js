/* เก็บไฟล์หน้าเว็บไว้ในเครื่อง — เน็ตหลุด/ช้ามาก ก็ยังเปิดพาสปอร์ต (QR) และหน้าเครื่องฐานได้
 * ออนไลน์ = ดึงไฟล์ใหม่จากเว็บเสมอ (เก็บสำเนาไว้) · ดึงไม่ได้ภายใน 4 วินาที = ใช้สำเนาในเครื่อง
 * ไม่แตะคำขอไปยัง API (Apps Script) และไฟล์จากเว็บอื่น */
var CACHE = 'oh-v1';
var CORE = ['./', 'index.html', 'style.css', 'config.js', 'common.js', 'passport.js', 'cert.js', 'vendor/qrcode.js', 'img/logo-s.png'];

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(CORE); }).catch(function () { /* ครั้งหน้าค่อยเก็บ */ }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(networkFirst(req));
});

function networkFirst(req) {
  return caches.open(CACHE).then(function (cache) {
    return new Promise(function (resolve) {
      var done = false;
      function finish(res) { if (!done && res) { done = true; resolve(res); } }
      var timer = setTimeout(function () {
        cache.match(req, { ignoreSearch: true }).then(finish);
      }, 4000);
      fetch(req).then(function (res) {
        clearTimeout(timer);
        if (res && res.ok) cache.put(req, res.clone()).catch(function () { /* พื้นที่เต็ม */ });
        finish(res);
      }, function () {
        clearTimeout(timer);
        cache.match(req, { ignoreSearch: true }).then(function (hit) {
          finish(hit || new Response('ออฟไลน์ — ยังไม่เคยเปิดหน้านี้ในเครื่องนี้', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
        });
      });
    });
  });
}
