import {appendImage} from './news-image.mjs';
const target=document.querySelector('[data-live="actualites"]');
const notices=document.getElementById('home-club-notices');
if(target){
 let busy=false,timer;
 function expiringItems(){
  return [...target.querySelectorAll('[data-expires-at]'),...(notices?.querySelectorAll('[data-expires-at]') ?? [])];
 }
 function prune(){
  for(const item of expiringItems())if(Date.parse(item.dataset.expiresAt)<=Date.now())item.remove();
  if(notices)notices.hidden=!notices.children.length;
 }
 function arm(){
  clearTimeout(timer);
  const next=Math.min(...expiringItems().map(item=>Date.parse(item.dataset.expiresAt)).filter(time=>time>Date.now()));
  if(Number.isFinite(next))timer=setTimeout(()=>{prune();arm();},Math.min(Math.max(1,next-Date.now()),2147483647));
 }
 async function refresh(){
  prune();arm();if(busy||document.hidden)return;busy=true;
  try{
   const r=await fetch('https://tlfewpbgbwesdriklxzb.supabase.co/rest/v1/km16_news?select=id,title,body,category,published_at,expires_at,image_path&order=published_at.desc&limit=30',{headers:{apikey:'sb_publishable_OGRSgobOGf54jlfmXGmS8g_04Ftvfsn'},cache:'no-store'});
   if(!r.ok)throw Error('news');
   const rows=await r.json();if(!Array.isArray(rows))throw Error('news');
   const active=rows.filter(row=>!row.expires_at||Date.parse(row.expires_at)>Date.now());
   const cards=active.filter(row=>row.id!=='3a4316bb-9dad-4e92-b7c2-c66475d518f1').map(row=>{const card=document.createElement('article');card.id='news-'+row.id;if(row.expires_at)card.dataset.expiresAt=row.expires_at;card.className='card';const h=document.createElement('h3');h.textContent=row.title;const p=document.createElement('p');p.textContent=row.body;p.style.whiteSpace='pre-wrap';const date=document.createElement('small');date.textContent=new Date(row.published_at).toLocaleDateString('fr-FR');card.append(h,date);appendImage(card,row.image_path,row.title);card.append(p);return card;});
   target.replaceChildren(...cards);
   if(notices){
    const messages=active.filter(row=>row.category==='cours').map(row=>{
     const article=document.createElement('article');
     if(row.expires_at)article.dataset.expiresAt=row.expires_at;
     const title=document.createElement('strong');title.textContent=row.title;
     const body=document.createElement('p');body.textContent=row.body;
     article.append(title,body);
     return article;
    });
    notices.replaceChildren(...messages);
    notices.hidden=!messages.length;
   }
   arm();
  }catch{
   if(!target.children.length){const p=document.createElement('p');p.dataset.newsError='';p.textContent='Les actualités sont momentanément indisponibles.';target.append(p);}
  }finally{busy=false;}
 }
 refresh();setInterval(()=>{if(!document.hidden)refresh();},60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
}
