/* ライフ・リズム Service Worker
 * - アプリ本体をキャッシュして、オフラインでも開けるようにします
 * - 通知(showNotification)の表示と、通知タップ時の画面遷移を担当します
 * ※ サーバーからのプッシュ(Web Push)は使いません。データは端末内だけに保存されます。
 */
var VERSION = "lr-pwa-v1";
var CORE = [
  "./",
  "./index.html",
  "./local-db.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png"
];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(VERSION).then(function (c) {
      // 1つ失敗しても全体が失敗しないよう個別に追加
      return Promise.all(CORE.map(function (u) { return c.add(u).catch(function () {}); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function isFont(url) { return url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com"; }

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);

  // Webフォント: 一度取得したらキャッシュを使い、裏で更新
  if (isFont(url)) {
    e.respondWith(
      caches.open(VERSION).then(function (c) {
        return c.match(req).then(function (hit) {
          var net = fetch(req).then(function (res) { if (res && (res.ok || res.type === "opaque")) c.put(req, res.clone()); return res; }).catch(function () { return hit; });
          return hit || net;
        });
      })
    );
    return;
  }
  if (url.origin !== self.location.origin) return;

  // 画面(HTML): ネットワーク優先(更新がすぐ反映される)。オフライン時はキャッシュ
  if (req.mode === "navigate" || (req.headers.get("accept") || "").indexOf("text/html") >= 0) {
    e.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put("./index.html", copy); }); }
        return res;
      }).catch(function () {
        return caches.match("./index.html").then(function (hit) { return hit || caches.match("./"); });
      })
    );
    return;
  }

  // その他(JS・画像・アイコン): キャッシュを先に返し、裏で最新を取得して次回に反映
  e.respondWith(
    caches.open(VERSION).then(function (c) {
      return c.match(req).then(function (hit) {
        var net = fetch(req).then(function (res) {
          if (res && res.ok) c.put(req, res.clone());
          return res;
        }).catch(function () { return hit; });
        return hit || net;
      });
    })
  );
});

// 通知をタップしたら、アプリを前面に出して該当の項目を開く
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var itemId = e.notification.data && e.notification.data.itemId;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if ("focus" in c) {
          return c.focus().then(function () { if (itemId) c.postMessage({ type: "lr-open-item", itemId: itemId }); });
        }
      }
      if (self.clients.openWindow) {
        var base = self.registration.scope;
        return self.clients.openWindow(itemId ? base + "#item=" + encodeURIComponent(itemId) : base);
      }
    })
  );
});
