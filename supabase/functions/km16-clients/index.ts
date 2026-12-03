// Read the assurance level only after Supabase Auth validates this same token.
function hasVerifiedMfa(authorization: string): boolean {
  try {
    const payload = authorization.slice(7).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)).aal === 'aal2';
  } catch {
    return false;
  }
}

const fields=['total_cents','gross_cents','refunded_cents','net_cents','remaining_cents','disputed_cents','future_cents','overdue_cents','cancelled_cents','planned_cents'];
const norm=s=>String(s||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('fr-FR');
const key=c=>c.birth_date&&norm(c.last_name)&&norm(c.first_name)?JSON.stringify([norm(c.last_name),norm(c.first_name),c.birth_date]):null;
function groupFor(c){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(c.birth_date||''))return 'À vérifier';
 const age=2026-Number(c.birth_date.slice(0,4))-(c.birth_date.slice(5)>'09-07'?1:0);
 return age>=6&&age<=8?'Enfants':age>=9&&age<=14?'Ados':age>=15?'Adultes':'À vérifier';
}
function importedClient(row){
 const c=row.payload;
 if(!c||!row.external_id||row.season_id!=='2026/2027')throw Error('Fiche importée invalide');
 const address=[...(c.address||[])];
 for(const part of [c.postal_code,c.city])if(part&&!address.some(a=>norm(a).includes(norm(part))))address.push(part);
 return {...c,address,id:'import:'+row.external_id,group:groupFor(c),external_ids:[row.external_id],external_import:true,external_only:true,
  billing_name:'',guardian_name:'',saint_jean:null,forecast_unknown:false,order_count:0,
  amounts:Object.fromEntries(fields.map(k=>[k,0])),
  products:[{order_id:'import:'+row.external_id,title:c.product_text||'Abonnement importé',category:'',sale_month:'',state:'Importé · '+c.source,external:true,...Object.fromEntries(fields.map(k=>[k,0]))}]};
}
function mergeImported(live,imported){
 const clients=live.map(c=>({...c,products:[...c.products],address:[...c.address]}));
 const index=list=>{const m=new Map();for(const c of list){const k=key(c);if(k)m.set(k,[...(m.get(k)||[]),c]);}return m;};
 const liveIndex=index(clients),imports=imported.map(importedClient),importIndex=index(imports);
 for(const external of imports){
  const k=key(external),matches=k?liveIndex.get(k)||[]:[];
  // Aucun rapprochement par e-mail partagé, nom seul, ou identité ambiguë.
  if(matches.length===1&&importIndex.get(k)?.length===1){
   const c=matches[0];c.external_import=true;c.external_ids=external.external_ids;c.source=external.source;c.import_notes=external.import_notes;
   c.emergency_contacts=external.emergency_contacts;c.additional_addresses=external.additional_addresses;
   if(!c.email)c.email=external.email;if(!c.phone)c.phone=external.phone;
   c.import_email=external.email;c.import_phone=external.phone;c.import_address=external.address;
   if(!c.address.length)c.address=external.address;
   c.products.push(...external.products);
  }else{if(matches.length>1||(k&&importIndex.get(k)?.length>1))external.import_notes=[external.import_notes,'Rapprochement ambigu : fiche conservée séparément'].filter(Boolean).join(' · ');clients.push(external);}
 }
 return clients.sort((a,b)=>String(a.last_name||'').localeCompare(String(b.last_name||''),'fr')||String(a.first_name||'').localeCompare(String(b.first_name||''),'fr')||a.id.localeCompare(b.id));
}

const SEASON='2026/2027';
const START='2026-09-07',END='2027-06-25',RENEWAL='2027-06-01';
function parisDate(at=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(at);
 const v=t=>parts.find(p=>p.type===t).value;return `${v('year')}-${v('month')}-${v('day')}`;
}
function seasonState(at=new Date()){
 const today=parisDate(at);return {archived:today>END,renewalOpen:today>=RENEWAL&&today<'2028-06-01',defaultSeason:today>END?'2027/2028':SEASON};
}
function validSeason(s){return typeof s==='string'&&/^20\d{2}\/20\d{2}$/.test(s)&&Number(s.slice(5))===Number(s.slice(0,4))+1;}
function seasonRows(rows,season){
 if(!validSeason(season))throw Error('Saison invalide');
 // Le rattachement est enregistré avec la commande, jamais recalculé depuis un paiement.
 if(rows.some(r=>!validSeason(r.season_id)))throw Error('Installez la mise à jour des saisons dans la base de données');
 return rows.filter(r=>r.season_id===season);
}

const normalize=s=>String(s||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('fr-FR');
const nonempty=s=>typeof s==='string'&&s.trim();
function ageOn(birth,at){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(birth))throw Error('Date de naissance à vérifier');
 const t=new Date(at);if(!Number.isFinite(t.getTime()))throw Error('Date de référence à vérifier');
 const d=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(t);
 return Number(d.slice(0,4))-Number(birth.slice(0,4))-(d.slice(5)<birth.slice(5)?1:0);
}
function buildClients(rows){
 const people=new Map();
 for(const row of rows){
  const key=JSON.stringify([row.user_id,normalize(row.last_name),normalize(row.first_name),row.birth_date]);
  if(!people.has(key))people.set(key,[]);people.get(key).push(row);
 }
 const result=[];
 for(const entries of people.values()){
  entries.sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at))||a.id.localeCompare(b.id));
  const newest=entries.at(-1),reference=[...entries].reverse().find(x=>x.kind==='annual')||newest;
  const age=ageOn(reference.birth_date,reference.consented_at);
  const group=age>=6&&age<=8?'Enfants':age>=9&&age<=14?'Ados':age>=15?'Adultes':'À vérifier';
  const billed=[...entries].reverse().find(x=>Array.isArray(x.address)&&x.address.some(nonempty));
  const products=entries.map(x=>({order_id:x.id,title:x.title,saint_jean:['enfant-saint-jean','ado-saint-jean','adulte-saint-jean'].includes(x.product_id),category:x.category||'',sale_month:x.sale_month||'',
   state:x.disputed?'Paiement contesté':x.net_cents===0&&x.refunded_cents>0?'Remboursé':x.refunded_cents>0?'Remboursé en partie':'Acheté',
   approval:x.approval,forecast_unknown:!!x.forecast_unknown,future_cents:Number(x.future_cents||0),overdue_cents:Number(x.overdue_cents||0),cancelled_cents:Number(x.cancelled_cents||0),planned_cents:Number(x.net_cents||0)+Number(x.future_cents||0),total_cents:Number(x.total_cents||0),gross_cents:Number(x.net_cents||0)+Number(x.refunded_cents||0),refunded_cents:Number(x.refunded_cents||0),net_cents:Number(x.net_cents||0),disputed_cents:Number(x.disputed_cents||0),remaining_cents:Math.max(0,Number(x.total_cents||0)-Number(x.net_cents||0)-Number(x.refunded_cents||0))}));
  result.push({id:entries[0].id,birth_date:reference.birth_date,group,last_name:newest.last_name,first_name:newest.first_name,
   address:billed?billed.address.filter(nonempty).map(x=>x.trim()):[],billing_name:billed?.billing_name||'',
   email:[...entries].reverse().find(x=>nonempty(x.email))?.email||'',
   phone:[...entries].reverse().find(x=>nonempty(x.phone))?.phone||'',
   guardian_name:[...entries].reverse().find(x=>nonempty(x.guardian_name))?.guardian_name||'',
   saint_jean:products.some(p=>p.saint_jean),products,forecast_unknown:products.some(p=>p.forecast_unknown),amounts:Object.fromEntries(['total_cents','gross_cents','refunded_cents','net_cents','remaining_cents','disputed_cents','future_cents','overdue_cents','cancelled_cents','planned_cents'].map(k=>[k,products.reduce((n,x)=>n+x[k],0)])),order_count:products.length});
 }
 return result.sort((a,b)=>a.last_name.localeCompare(b.last_name,'fr')||a.first_name.localeCompare(b.first_name,'fr')||a.id.localeCompare(b.id));
}

// Lecture Stripe uniquement : aucune création, modification ou relance de paiement.
const stripeId=x=>typeof x==='string'?x:x?.id;
function monthAt(timestamp,n){
 const d=new Date(timestamp*1000),day=d.getUTCDate();
 d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n);
 const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
 d.setUTCDate(Math.min(day,last));return Math.floor(d.getTime()/1000);
}
function projectSchedule(row,schedule,subscription,invoices,now){
 const remaining=Math.max(0,Number(row.total_cents)-Number(row.net_cents)-Number(row.refunded_cents));
 const empty={future_cents:0,overdue_cents:0,cancelled_cents:0,forecast_unknown:false};
 if(!['active','not_started','completed','canceled','released'].includes(schedule.status))throw Error('state');
 if(schedule.status==='released')throw Error('released');
 const overdue=invoices.filter(i=>['open','uncollectible'].includes(i.status)&&Number(i.created)<=now&&(!i.due_date||Number(i.due_date)<=now)).reduce((n,i)=>n+Math.max(0,Number(i.amount_remaining||0)),0);
 if(schedule.status==='canceled'||schedule.status==='completed'||subscription?.status==='canceled')return {...empty,overdue_cents:overdue,cancelled_cents:schedule.status==='completed'?0:Math.max(0,remaining-overdue)};
 if(subscription?.pause_collection||subscription?.status==='paused')throw Error('paused');
 if(row.disputed||Number(row.refunded_cents)>0)throw Error('refund_or_dispute');
 if(schedule.end_behavior!=='cancel'||schedule.phases?.length!==1)throw Error('unsupported');
 const phase=schedule.phases[0],item=phase.items?.[0],price=item?.price;
 if(phase.items.length!==1||price?.currency!=='eur'||price.recurring?.interval!=='month'||price.recurring?.interval_count!==1||!Number.isSafeInteger(price.unit_amount)||price.unit_amount<=0||item.quantity!==1||phase.trial_end||phase.discounts?.length||phase.add_invoice_items?.length||phase.default_tax_rates?.length||phase.automatic_tax?.enabled||schedule.default_settings?.automatic_tax?.enabled)throw Error('unsupported');
 const start=Number(phase.start_date),end=Number(phase.end_date);if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)throw Error('dates');
 let future=0;const cut=Math.min(end,subscription?.cancel_at||end);
 for(let n=0;n<24;n++){
  const date=monthAt(start,n);if(date>=end)break;
  if(n===23)throw Error('too_long');
  // Une facture déjà émise pour cette période remplace la projection théorique.
  const emitted=invoices.some(i=>(i.lines?.data||[]).some(l=>l.period?.start===date));
  if(date>now&&date<cut&&!emitted)future+=price.unit_amount;
 }
 // Factures déjà émises mais non échues : montant restant réel, pas une nouvelle échéance.
 for(const i of invoices){if(i.status==='open'&&Number(i.due_date)>now)future+=Number(i.amount_remaining||0);}
 const overdueOnly=invoices.filter(i=>['open','uncollectible'].includes(i.status)&&Number(i.created)<=now&&(!i.due_date||Number(i.due_date)<=now)).reduce((n,i)=>n+Math.max(0,Number(i.amount_remaining||0)),0);
 if(future+overdueOnly>remaining)throw Error('reconciliation');
 return {...empty,future_cents:future,overdue_cents:overdueOnly,cancelled_cents:subscription?.cancel_at?Math.max(0,remaining-future-overdueOnly):0};
}
async function enrichForecast(rows,test,env,fetcher=fetch){
 const key=env(test?'KM16_CONFIRMATIONS_TEST_STRIPE_SECRET_KEY':'KM16_ADHESIONS_STRIPE_SECRET_KEY');
 const deadline=Date.now()+22000;
 async function get(path){
  if(Date.now()>deadline||!key||!key.startsWith(test?'sk_test_':'sk_live_'))throw Error('unavailable');
  const r=await fetcher('https://api.stripe.com/v1/'+path,{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error('stripe');return r.json();
 }
 let cursor=0;const result=rows.map(r=>({...r,future_cents:0,overdue_cents:0,cancelled_cents:0,forecast_unknown:false}));
 await Promise.all(Array.from({length:Math.min(4,rows.length)},async()=>{
  while(cursor<result.length){const row=result[cursor++];
   if(Number(row.count)===1)continue;
   row.forecast_unknown=true;
   try{
    if(!row.schedule_id||!row.customer_id)throw Error('no_schedule');
    const s=await get('subscription_schedules/'+encodeURIComponent(row.schedule_id)+'?expand[]=phases.items.price');
    if(s.livemode!==!test||stripeId(s.customer)!==row.customer_id||s.metadata?.km16_order!==row.id)throw Error('identity');
    let now=Math.floor(Date.now()/1000);
    if(test&&s.test_clock){const clock=await get('test_helpers/test_clocks/'+encodeURIComponent(stripeId(s.test_clock)));if(clock.status!=='ready')throw Error('clock');now=clock.frozen_time;}
    const sid=stripeId(s.subscription),subscription=sid?await get('subscriptions/'+encodeURIComponent(sid)):null;
    if(subscription&&(subscription.livemode!==!test||stripeId(subscription.customer)!==row.customer_id||subscription.metadata?.km16_order!==row.id))throw Error('identity');
    const invoices=[];
    if(sid){let after='';for(let page=0;page<10;page++){
     const data=await get('invoices?subscription='+encodeURIComponent(sid)+'&limit=100'+after);
     if(!Array.isArray(data.data))throw Error('invoices');
     for(const i of data.data){if(i.livemode!==!test||stripeId(i.customer)!==row.customer_id||i.currency!=='eur'||i.lines?.has_more)throw Error('invoice');invoices.push(i);}
     if(!data.has_more)break;if(page===9)throw Error('pagination');after='&starting_after='+encodeURIComponent(data.data.at(-1).id);
    }}
    Object.assign(row,projectSchedule(row,s,subscription,invoices,now));
   }catch{/* Prévision non vérifiée : ne jamais l'afficher comme nulle ou certaine. */}
  }
 }));
 return result;
}

// Nouvelle fonction km16-clients. JWT OFF : contrôle utilisateur serveur ci-dessous.
const SITE='https://app.km16.fr';
const headers={'Access-Control-Allow-Origin':SITE,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Content-Type':'application/json','Cache-Control':'no-store'};
const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
Deno.serve(async req=>{
 if(req.headers.get('origin')!==SITE)return reply({error:'Origine refusée'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'Méthode refusée'},405);
 try{
  const base=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization=req.headers.get('authorization')||'';
  if(!/^Bearer \S+$/.test(authorization))return reply({error:'Connectez-vous à votre compte KM16'},401);
  const ar=await fetch(base+'/auth/v1/user',{headers:{apikey:key,Authorization:authorization},signal:AbortSignal.timeout(10000)});
  if(!ar.ok)return reply({error:'Session expirée, reconnectez-vous'},401);
  const user=await ar.json();
  if(!user.email_confirmed_at||user.is_anonymous||user.email?.toLowerCase()!=='alexandre.marchat@gmail.com')return reply({error:'Accès réservé au président de KM16'},403);
  if(!hasVerifiedMfa(authorization))return reply({error:'Double authentification requise'},403);
  let data;try{data=await req.json();}catch{return reply({error:'Requête invalide'},400);}
  if(data.action!=='clients'||(data.test!==undefined&&typeof data.test!=='boolean'))return reply({error:'Action invalide'},400);
  const selectedSeason=data.season??seasonState().defaultSeason;
  if(!validSeason(selectedSeason))return reply({error:'Saison invalide'},400);
  const test=data.test===true;let after=null,rows=[];
  for(let i=0;i<100;i++){
   const r=await fetch(base+'/rest/v1/rpc/km16_client_rows',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_test:test,p_after:after}),signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error('database');const page=await r.json();
   if(!Array.isArray(page))throw Error('payload');
   rows.push(...page.map(x=>x.payload));
   if(page.length<200){
    const selected=seasonRows(rows,selectedSeason);
    let imported=[];
    if(!test){
     const ir=await fetch(base+'/rest/v1/rpc/km16_external_client_rows',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_season:selectedSeason}),signal:AbortSignal.timeout(15000)});
     if(!ir.ok)throw Error('external_import');imported=await ir.json();
     if(!Array.isArray(imported))throw Error('external_payload');
    }
    const clients=mergeImported(buildClients(await enrichForecast(selected,test,k=>Deno.env.get(k))),imported);
    return reply({clients,imported_count:imported.length,season:selectedSeason,seasons:[...new Set([SEASON,'2027/2028',...rows.map(r=>r.season_id)])].sort(),test,updated_at:new Date().toISOString()});
   }
   after=page.at(-1).id;
  }
  return reply({error:'Fichier volumineux : contacter KM16 pour un export complet'},503);
 }catch{return reply({error:'Chargement impossible. Vérifiez la configuration du module clients et les migrations des saisons / clients importés'},500);}
});