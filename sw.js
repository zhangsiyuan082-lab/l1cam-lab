'use strict';
/* L1CAM 实验工作台 · iPad 本地版 Service Worker：离线缓存应用外壳（不缓存任何实验数据；数据在 IndexedDB） */
const CACHE='l1cam-ipad-v17';
const ASSETS=[
  './','./index.html','./qpcr-bench.html','./qpcr-bench.js','./style.css','./style-ipad.css','./cloud.js','./core.js','./seed-ipad.js','./zipb.js','./ipad-store.js','./app.js','./qpcr-plate.css','./qpcr-reader.js','./qpcr-plate.js','./views.js','./ipad-app.js',
  './manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/apple-touch-icon.png'
];
self.addEventListener('install',e=>{
  /* 绕过 HTTP 缓存强制取最新版应用外壳；只写 Cache Storage，绝不触碰 IndexedDB 科研数据 */
  e.waitUntil(caches.open(CACHE).then(c=>Promise.all(ASSETS.map(u=>fetch(new Request(u,{cache:'reload'})).then(r=>{
    if(!r.ok)throw Error('SW 预缓存失败 '+u+' '+r.status);return c.put(u,r);
  })))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  /* 仅清理旧版本应用外壳缓存；IndexedDB（l1cam-lab-ipad）中的样本/实验/流水/审计/附件不受影响 */
  e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('l1cam-ipad-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET') return;
  let url; try{url=new URL(req.url)}catch{return}
  if(url.origin!==self.location.origin) return; /* 外部脚本（统计）不缓存，离线时自然失败不影响功能 */
  if(req.mode==='navigate'&&url.pathname!==new URL('./qpcr-bench.html',self.registration.scope).pathname){
    e.respondWith(caches.match('./index.html').then(r=>r||fetch(req).catch(()=>caches.match('./index.html'))));
    return;
  }
  e.respondWith(caches.match(req,{ignoreSearch:true}).then(r=>r||fetch(req)));
});
