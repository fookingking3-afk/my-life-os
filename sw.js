const C="lifeos-v11", F=["./","index.html","app.js?v=10","core.js?v=10","finance.html","app.css?v=10","finance-store.js?v=10","manifest.webmanifest","icon-192.png","icon-512.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(u=>new Request(u,{cache:"reload"})))));self.skipWaiting()});
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
// open from the saved copy at once, so a slow or blocked host never leaves a blank screen.
// Updates: change C whenever any file changes; the new set is downloaded whole, then used on the next open.
self.addEventListener("fetch",e=>{
  if(e.request.method!=="GET"||new URL(e.request.url).origin!==location.origin) return;
  e.respondWith(caches.open(C).then(async c=>await c.match(e.request,{ignoreSearch:e.request.mode==="navigate"})||fetch(e.request)));
});
self.addEventListener("push",e=>{
  let d={};try{d=e.data.json()}catch{}
  e.waitUntil(self.registration.showNotification(d.title||"My Life OS",{body:d.body||"",tag:d.tag,icon:"icon-192.png"}));
});
self.addEventListener("notificationclick",e=>{e.notification.close();e.waitUntil(self.clients.openWindow("./"))});
