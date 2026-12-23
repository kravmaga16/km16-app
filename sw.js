const CACHE='km16-app-20261223-security-headers';
const PAGES=['./','./index.html'];
const VERSIONED=['./stage-visibility.js?v=2','./km16-mobile.css?v=1','./app-navigation.css?v=1','./app-navigation.mjs?v=aria-20261115'];
const IMAGES=['./logo-km16.png','./equipe-km16-480.webp','./equipe-km16-800.webp','./equipe-km16-1200.webp','./icon-192.png','./icon-512.png'];
const absolute=files=>new Set(files.map(file=>new URL(file,self.registration.scope).href));
const pageURLs=absolute(PAGES), versionedURLs=absolute(VERSIONED), imageURLs=absolute(IMAGES);

self.addEventListener('install',event=>{
 event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll([...PAGES,...VERSIONED])).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('km16-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||(!pageURLs.has(request.url)&&!versionedURLs.has(request.url)&&!imageURLs.has(request.url)))return;
 if(pageURLs.has(request.url)){
  event.respondWith(fetch(request).catch(async()=>await caches.match(request,{cacheName:CACHE})||Response.error()));
  return;
 }
 if(versionedURLs.has(request.url)){
  event.respondWith(caches.match(request,{cacheName:CACHE}).then(cached=>cached||fetch(request)));
  return;
 }
 const cache=caches.open(CACHE);
 const refresh=fetch(request).then(async response=>{
  if(response.ok&&response.type==='basic')try{await (await cache).put(request,response.clone());}catch{}
  return response;
 });
 event.waitUntil(refresh.then(()=>{},()=>{}));
 event.respondWith(cache.then(async store=>await store.match(request)||refresh).catch(()=>refresh));
});
self.addEventListener('push',event=>{
 let d={};try{d=event.data?.json()||{};}catch{}
 const url=d.type==='trial'?'./adhesion.html':/^stage-[a-z0-9-]+$/.test(d.stageProduct||'')?'./adhesion.html?categorie=Stages&produit='+encodeURIComponent(d.stageProduct)+'&source_stage=push-48h':'./#accueil';
 const id=/^[0-9a-f-]{36}$/.test(d.id||'')?d.id:'';
 event.waitUntil(self.registration.showNotification(String(d.title||'Actualité KM16').slice(0,120),{
 body:String(d.body||'Une nouvelle actualité est disponible.').slice(0,180),
 icon:'./icon-192.png',badge:'./icon-192.png',tag:id?'km16-news-'+id:'km16-news',
 data:{url}
 }));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
 const candidate=event.notification.data?.url||'';
 const target=/^\.\/adhesion\.html(?:\?categorie=Stages&produit=stage-[a-z0-9-]+(?:&source_stage=push-48h)?)?$/.test(candidate)?candidate:'./#accueil';
 const url=new URL(target,self.registration.scope).href;
 const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 for(const tab of tabs){if(new URL(tab.url).origin===self.location.origin){await tab.navigate(url);return tab.focus();}}
 return self.clients.openWindow(url);
 })());
});
