const CACHE='ritmo-v17';
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(async c=>{for(const path of ['./index.html','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png']){const res=await fetch(path,{cache:'reload'});if(!res.ok)throw Error(path);await c.put(path,res)}}).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('ritmo-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
if(e.request.mode==='navigate'){e.respondWith(fetch(e.request,{cache:'no-store'}).then(async res=>{if(res.ok){const c=await caches.open(CACHE);await c.put('./index.html',res.clone())}return res}).catch(()=>caches.match('./index.html').then(r=>r||Response.error())));return}
e.respondWith(fetch(e.request).then(async r=>{if(r.ok){const c=await caches.open(CACHE);await c.put(e.request,r.clone())}return r}).catch(()=>caches.match(e.request).then(r=>r||Response.error())))});
