var CACHE='stock-v4';
var ASSETS=['./index.html','./style.css','./app.js'];
self.addEventListener('install',function(e){e.waitUntil(caches.open(CACHE).then(function(c){return c.addAll(ASSETS)}));self.skipWaiting();});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k!==CACHE}).map(function(k){return caches.delete(k)}))}));self.clients.claim();});
self.addEventListener('fetch',function(e){if(e.request.url.includes('gtimg.cn')||e.request.url.includes('gstatic.com')){e.respondWith(fetch(e.request));return;}e.respondWith(caches.match(e.request).then(function(r){return r||fetch(e.request).then(function(res){var c=res.clone();caches.open(CACHE).then(function(cache){cache.put(e.request,c)});return res})}));});
