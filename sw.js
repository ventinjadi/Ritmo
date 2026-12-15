const CACHE='ritmo-v29';
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(async c=>{for(const path of ['./index.html','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png']){const res=await fetch(path,{cache:'reload'});if(!res.ok)throw Error(path);await c.put(path,res)}}).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('ritmo-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
if(e.request.mode==='navigate'){e.respondWith(fetch(e.request,{cache:'no-store'}).then(async res=>{if(res.ok){const c=await caches.open(CACHE);await c.put('./index.html',res.clone())}return res}).catch(()=>caches.match('./index.html').then(r=>r||Response.error())));return}
e.respondWith(fetch(e.request).then(async r=>{if(r.ok){const c=await caches.open(CACHE);await c.put(e.request,r.clone())}return r}).catch(()=>caches.match(e.request).then(r=>r||Response.error())))});
// Aviso de fim de descanso ou troca de movimento, com o app fechado ou em segundo plano.
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch{}
e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{if(list.some(c=>c.visibilityState==='visible'&&new URL(c.url).pathname.startsWith(new URL(self.registration.scope).pathname)))return;
return self.registration.showNotification(d.title||'Ritmo',{body:d.body||'',tag:'ritmo-contagem',renotify:true,vibrate:[300,120,300],icon:'icon-192.png',data:{id:d.id}})}))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{const c=list.find(c=>c.url.startsWith(self.registration.scope));return c?c.focus():self.clients.openWindow('./')}))});
