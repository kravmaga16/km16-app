// Shipped admin page and modules in real browsers; every external request is blocked.
// Authentication, read APIs, review journal and notification data are fictional doubles.
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, stat} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve, extname, sep} from 'node:path';
import {chromium, webkit} from 'playwright';

const root=resolve('.');
const types={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png'};
const server=createServer(async(req,res)=>{try{
 const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
 if(!path.startsWith(root+sep)||!(await stat(path)).isFile())throw Error('Invalid path');
 res.writeHead(200,{'Content-Type':types[extname(path)]||'application/octet-stream','Cache-Control':'no-store'});
 res.end(await readFile(path));
}catch{res.writeHead(404);res.end('Not found');}});
let origin;
before(async()=>{await new Promise(done=>server.listen(0,'127.0.0.1',done));origin='http://127.0.0.1:'+server.address().port;});
after(async()=>{await new Promise(done=>server.close(done));});
const admin={user:{id:'fixture-admin',email:'alexandre.marchat@gmail.com',email_confirmed_at:'2026-01-01T00:00:00Z',is_anonymous:false},access_token:'fixture-only'};

async function harness(browser){
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
 const unexpected=[],errors=[];
 await context.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin===origin)return route.continue();
  if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('supabase'))return route.fulfill({status:200,contentType:'text/javascript',body:'/* Local auth double installed before app scripts. */'});
  unexpected.push(url.origin+url.pathname);return route.abort();
 });
 await context.addInitScript(({admin})=>{
  const listeners=[];
  const state=window.__km16EmailTest={session:null,ready:false,calls:[],violations:[],mode:'normal',holdSignOut:false,delivered:0,
   reviewCalls:[],reviewMode:'normal',reviewWrites:0,reviewDelivered:0};
  state.notify=(session,event='SIGNED_IN')=>{state.session=session;for(const listener of listeners)listener(event,session);};
  state.login=()=>state.notify(admin);
  const auth={
   mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:state.assurance||'aal2'},error:null})},
   getSession:async()=>({data:{session:state.session},error:null}),
   onAuthStateChange:listener=>{listeners.push(listener);state.ready=true;return {data:{subscription:{unsubscribe(){}}}};},
   signOut:async()=>{if(state.holdSignOut)await new Promise(done=>{state.finishSignOut=done;});state.notify(null,'SIGNED_OUT');return {error:null};},
   signInWithPassword:async()=>{state.login();return {data:{session:state.session},error:null};}
  };
  const readRpcs=new Set(['km16_admin_action_progress_list','km16_admin_scheduled_campaigns_list','km16_admin_followup_dashboard','km16_admin_external_payment_summary','km16_admin_external_payment_statuses','km16_admin_health_documents']);
  // The client dashboard also reads the selected season's club payments on login.
  // Only this bounded read is simulated; writes and other tables remain rejected.
  const clubRegistrationRead=()=>{
   const expected=[
    ['select',['id,client_id,first_name,last_name,email,method,amount_cents,received_on']],
    ['match',[{season_id:document.querySelector('#season').value,test:document.querySelector('#test').checked}]],
    ['order',['created_at',{ascending:false}]],['order',['id']],['range',[0,499]]
   ];
   const query=Object.fromEntries(['select','match','order','range'].map(method=>[method,(...args)=>{
    const next=expected.shift();
    if(!next||next[0]!==method||JSON.stringify(next[1])!==JSON.stringify(args)){
     state.violations.push('table:km16_club_registrations:'+method);throw Error('Unexpected club registration read');
    }
    if(method!=='range')return query;
    if(state.holdClub)return new Promise(resolve=>{state.releaseClub=data=>resolve({data,error:null});});
    return Promise.resolve({data:[],error:null});
   }]));
   return query;
  };
  async function readRpc(name){
   if(!readRpcs.has(name)){state.violations.push('rpc:'+name);throw Error('Unexpected RPC');}
   return {data:[],error:null};
  }
  window.supabase={createClient:()=>({auth,
   rpc:name=>name==='km16_admin_course_alert_counts'?{single:async()=>({data:{unlinked:7,attendance_due:3},error:null})}:readRpc(name),
   from:table=>{if(table==='km16_club_registrations')return clubRegistrationRead();state.violations.push('table:'+table);throw Error('Unexpected table');}
  })};
  const row=(id,action,reference='fixture-'+id)=>({categorie:id===3?'emails_programmes':'achats',notification_id:id,reference,destinataire:'test@example.invalid',statut:action==='validation_requise'?'failed':action==='verification_manuelle'?'uncertain':'sending',derniere_tentative:'2026-11-18T08:00:00Z',action_requise:action});
  const first=[row(1,'validation_requise','<img src=x onerror="window.__emailInjected=true">'),row(2,'blocage_a_verifier'),row(3,'verification_manuelle')];
  state.alertRows=first;
  const cursor={observed_at:'2026-11-18T09:00:00.000Z',purchases_after:2,campaigns_after:3};
  const review=(id,note='Vérification fictive '+id)=>({id,request_id:'00000000-0000-4000-8000-'+String(id).padStart(12,'0'),
   categorie:'achats',notification_id:1,decision:'a_reexaminer',note,observed_state:id===20?'uncertain':'failed',
   observed_attempted_at:id===20?'2026-11-17T08:00:00Z':'2026-11-18T08:00:00Z',previous_review_id:id-1,
   recorded_by:'00000000-0000-4000-8000-000000000001',recorded_at:'2026-11-18T09:00:00Z'});
  state.reviewRows=[review(20,'<img src=x onerror="window.__reviewInjected=true">'),review(19),review(18)];
  const realFetch=window.fetch.bind(window);
  window.fetch=async(input,options={})=>{
   const url=new URL(typeof input==='string'?input:input.url,location.href);
   if(url.origin===location.origin)return realFetch(input,options);
   const body=JSON.parse(options.body||'{}');
   let data,status=200;
   if(url.pathname==='/functions/v1/km16-admin-email-alerts'){
    state.calls.push({body,method:options.method,authorization:options.headers?.Authorization});
    if(state.mode==='hold'){
     // Deliberately deliver despite cancellation to verify the stale-response guard too.
     await new Promise(done=>{state.release=done;});
     data={alerts:[row(99,'validation_requise','LATE-RESPONSE')],page:body.page,has_more:false,cursor:{...cursor,purchases_after:99}};
    }else if(state.mode==='error'){status=503;data={error:'Consultation indisponible'};}
    else data={alerts:body.page===0?first:[first[2],row(4,'validation_requise')],page:body.page,has_more:body.page===0,cursor:body.page===0?cursor:{...cursor,purchases_after:4}};
   }else if(url.pathname==='/functions/v1/km16-admin-email-reviews'){
    state.reviewCalls.push({body,method:options.method,authorization:options.headers?.Authorization,cache:options.cache});
    if(body.action==='history'){
     if(state.reviewMode==='hold-history')await new Promise(done=>{state.releaseReview=done;});
     const source=state.reviewRows.filter(x=>x.categorie===body.categorie&&x.notification_id===body.notification_id&&(!body.before_id||x.id<body.before_id)).sort((a,b)=>b.id-a.id);
     const reviews=source.slice(0,2),has_more=source.length>2;
     data=state.reviewMode==='invalid-history'?{reviews:[null],has_more:false,next_before_id:null}:{reviews,has_more,next_before_id:has_more?reviews.at(-1).id:null};
    }else if(body.action==='record'){
     if(state.reviewMode==='conflict'){status=409;data={error:'Le suivi a changé'};}
     else{
      let saved=state.reviewRows.find(x=>x.request_id===body.request_id);
      if(!saved){
       const latest=state.reviewRows.filter(x=>x.categorie===body.categorie&&x.notification_id===body.notification_id).sort((a,b)=>b.id-a.id)[0]?.id||0;
       if(body.expected_last_review_id!==latest){status=409;data={error:'Version périmée'};}
       else{
        const id=Math.max(0,...state.reviewRows.map(x=>x.id))+1;
        saved={id,request_id:body.request_id,categorie:body.categorie,notification_id:body.notification_id,decision:body.decision,note:body.note,
         observed_state:body.expected_state,observed_attempted_at:body.expected_attempted_at,previous_review_id:body.expected_last_review_id,
         recorded_by:'00000000-0000-4000-8000-000000000001',recorded_at:'2026-11-18T09:30:00Z'};
        state.reviewRows.unshift(saved);state.reviewWrites++;
       }
      }
      if(saved){
       if(state.reviewMode==='hold-record')await new Promise(done=>{state.releaseReview=done;});
       if(state.reviewMode==='ambiguous-once'){state.reviewMode='normal';throw new TypeError('Connection lost after commit');}
       data={review:saved};
      }
     }
    }else{state.violations.push('review-action:'+body.action);throw Error('Unexpected review operation');}
    state.reviewDelivered++;
   }else if(url.pathname==='/functions/v1/km16-clients'&&body.action==='clients'){state.clientReads=(state.clientReads||0)+1;data={clients:state.clients||[],test:body.test,season:body.season,seasons:[],updated_at:'2026-11-18T09:00:00Z'};}
   else if(url.pathname==='/functions/v1/km16-shirts'&&body.action==='list')data={orders:[]};
   else if(url.pathname==='/functions/v1/km16-communications'&&body.action==='status')data={email_ready:false,campaigns:[]};
   else{state.violations.push('fetch:'+url.pathname+':'+body.action);throw Error('Unexpected external request');}
   if(url.pathname==='/functions/v1/km16-admin-email-alerts')state.delivered++;
   return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
  };
 },{admin});
 const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
 await page.goto(origin+'/clients.html#km16-email-relances');
 await page.waitForFunction(()=>window.__km16EmailTest?.ready);
 return {page,context,async check(){assert.deepEqual(unexpected,[],'no request escaped to an external server');assert.deepEqual(errors,[],'no page errors');assert.deepEqual(await page.evaluate(()=>window.__km16EmailTest.violations),[],'only known reads and explicit journal records; no send operation');}};
}
async function login(page){await page.evaluate(()=>window.__km16EmailTest.login());await page.waitForFunction(()=>!document.querySelector('#km16-email-relances').hidden);}
async function rows(page,count){await page.waitForFunction(count=>document.querySelectorAll('#km16-email-relances-rows tr').length===count,count);}
async function settle(page){await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));}
async function openReview(page,checkMobileButton=false){
 await login(page);await page.locator('#km16-email-relances-refresh').click();await rows(page,3);
 const follow=page.locator('#km16-email-relances-rows tr').first().getByRole('button',{name:/Suivi/});
 if(checkMobileButton){
  await follow.scrollIntoViewIfNeeded();
  const fits=await follow.evaluate(button=>{
   const rect=button.getBoundingClientRect();
   return innerWidth===390&&button.closest('.table-wrap').scrollLeft===0&&rect.left>=0&&rect.right<=innerWidth&&rect.top>=0&&rect.bottom<=innerHeight;
  });
  assert.equal(fits,true,'Suivi is fully visible on 390px without horizontal table scrolling, before clicking');
 }
 await follow.click();
 await page.waitForFunction(()=>!document.querySelector('#km16-email-review-save').disabled);
}
async function fillReview(page,note='Vérification effectuée auprès du fournisseur'){
 await page.locator('#km16-email-review-decision').selectOption('verification_effectuee');
 await page.locator('#km16-email-review-note').fill(note);
}
const engines=process.env.KM16_CHROMIUM_ONLY?[['Chromium',chromium]]:[['Chromium',chromium],['WebKit',webkit]];
for(const [name,engine] of engines)test('Email alerts: '+name,{timeout:90000},async t=>{
 const browser=await engine.launch({headless:true,...(name==='Chromium'&&process.env.KM16_CHROMIUM_EXECUTABLE?{executablePath:process.env.KM16_CHROMIUM_EXECUTABLE}:{})});
 try{
  await t.test('guest and nonadmin never see the panel or query alerts',async()=>{
   const h=await harness(browser);try{
    assert.equal(await h.page.locator('#km16-email-relances').isVisible(),false);
    await h.page.evaluate(()=>window.__km16EmailTest.notify({user:{id:'fixture-member',email:'member@example.invalid'},access_token:'fixture-member-token'}));
    await h.page.waitForFunction(()=>!document.querySelector('#forbidden').hidden);
    assert.equal(await h.page.locator('#km16-email-relances').isVisible(),false);
    assert.equal(await h.page.evaluate(()=>window.__km16EmailTest.calls.length),0);
    await h.check();
   }finally{await h.context.close();}
  });
  await t.test('client results are searchable while the club payment read is pending',async()=>{
   const h=await harness(browser);try{
    await h.page.evaluate(()=>{
     const state=window.__km16EmailTest;
     state.holdClub=true;
     state.clients=[{id:'fixture-client',group:'Adultes',first_name:'Élise',last_name:'Martin',
      email:'elise@example.invalid',address:[],products:[],amounts:{}}];
    });
    await login(h.page);
    const row=h.page.locator('#rows tr').filter({hasText:'Martin Élise'});
    await row.waitFor({state:'attached'});
    assert.match(await row.textContent(),/En cours/);
    assert.equal(await h.page.locator('#export').isDisabled(),true);
    await h.page.locator('#search').fill('E\u0301LISE');
    await h.page.waitForFunction(()=>document.querySelector('#client-results-count').textContent.startsWith('1 fiche'));
    await h.page.locator('#search').fill('inconnu');
    await h.page.waitForFunction(()=>document.querySelector('#client-results-count').textContent.startsWith('0 fiche'));
    await h.page.evaluate(()=>window.__km16EmailTest.releaseClub([{id:'fixture-payment',client_id:'fixture-client',
     first_name:'Élise',last_name:'Martin',email:'elise@example.invalid',method:'cash',amount_cents:1250,received_on:'2026-11-18'}]));
    await h.page.locator('#search').fill('règlement au club');
    await row.waitFor({state:'attached'});
    assert.match(await row.textContent(),/12,50/);
    assert.equal(await h.page.locator('#export').isEnabled(),true);
    await h.check();
   }finally{await h.context.close();}
  });
  await t.test('directory pages contain at most 50 clients and search spans all pages',async()=>{
   const h=await harness(browser);try{
    await h.page.evaluate(()=>{
     window.__km16EmailTest.clients=Array.from({length:101},(_,index)=>({
      id:'fixture-'+index,group:index<100?'Adultes':'Enfants',first_name:'Camille',last_name:'Fiche '+index,
      email:'fixture'+index+'@example.invalid',address:[],products:[],amounts:{}
     }));
    });
    await login(h.page);
    await h.page.waitForFunction(()=>document.querySelector('#export').disabled===false);
    assert.equal(await h.page.locator('#rows tr').count(),50);
    assert.equal(await h.page.locator('#rows .km16-mobile-card-summary').first().isVisible(),true);
    assert.equal(await h.page.locator('#rows tr').first().locator('td').nth(3).isVisible(),false);
    assert.equal(await h.page.locator('#kpi-course-unlinked').textContent(),'7');
    assert.equal(await h.page.locator('#kpi-course-attendance').textContent(),'3');
    await h.page.locator('#client-page-next').click();
    assert.match(await h.page.locator('#rows tr').first().textContent(),/Fiche 50/);
    await h.page.locator('#client-page-next').click();
    assert.equal(await h.page.locator('#rows tr').count(),1);
    assert.match(await h.page.locator('#rows tr').textContent(),/Fiche 100/);
    await h.page.locator('#search').fill('Camille');
    await h.page.waitForFunction(()=>document.querySelector('#client-page-status').textContent.includes('Page 1 sur 3'));
    await h.page.locator('#client-page-next').click();
    await h.page.locator('#rows .km16-open-profile').first().click();
    assert.equal(await h.page.locator('#member-profile').isVisible(),true);
    const before=await h.page.evaluate(()=>window.__km16EmailTest.clientReads);
    await h.page.evaluate(()=>{const state=window.__km16EmailTest;state.notify({...state.session,access_token:'renewed-fixture'},'TOKEN_REFRESHED');});
    await settle(h.page);
    assert.equal(await h.page.locator('#member-profile').isVisible(),true);
    assert.equal(await h.page.locator('#search').inputValue(),'Camille');
    assert.equal(await h.page.evaluate(()=>window.__km16EmailTest.clientReads),before);
    assert.match(await h.page.locator('#client-page-status').textContent(),/Page 2 sur 3/);
    await h.page.locator('#member-profile-close').click();
    const workbook=await h.page.evaluate(async()=>{
     const create=URL.createObjectURL;
     let blob;
     URL.createObjectURL=value=>{blob=value;return create.call(URL,value);};
     try{document.querySelector('#export').click();return await blob.text();}
     finally{URL.createObjectURL=create;}
    });
    assert.ok(workbook.includes('fixture0@example.invalid')&&workbook.includes('fixture100@example.invalid'),'export covers clients outside the rendered page');
    await h.page.locator('#search').fill('fixture0@example.invalid');
    await h.page.waitForFunction(()=>document.querySelector('#client-pagination').hidden);
    assert.match(await h.page.locator('#rows tr').textContent(),/Fiche 0 Camille/);
    await h.page.evaluate(()=>{const state=window.__km16EmailTest;state.assurance='aal1';state.notify({...state.session,access_token:'fixture-aal1'},'TOKEN_REFRESHED');});
    await h.page.waitForFunction(()=>document.querySelector('#workspace').hidden);
    assert.equal(await h.page.locator('#rows tr').count(),0);
    await h.check();
   }finally{await h.context.close();}
  });
  await t.test('manual read, filtering, literal text and deduplicated pagination',async()=>{
   const h=await harness(browser);try{
    await login(h.page);assert.equal(await h.page.evaluate(()=>window.__km16EmailTest.calls.length),0,'no automatic query');
    await h.page.locator('#km16-email-relances-refresh').click();await rows(h.page,3);
    assert.match(await h.page.locator('#km16-email-relances-rows').textContent(),/<img src=x/);
    assert.equal(await h.page.locator('#km16-email-relances-rows img').count(),0);
    assert.equal(await h.page.evaluate(()=>!!window.__emailInjected),false);
    await h.page.locator('#km16-email-relances-filter').selectOption('verification_manuelle');await rows(h.page,1);
    assert.match(await h.page.locator('#km16-email-relances-rows').textContent(),/fixture-3/);
    assert.match(await h.page.locator('#km16-email-relances-count').textContent(),/1 alerte\(s\) affichée\(s\) sur 3 chargée\(s\)/);
    await h.page.locator('#km16-email-relances-filter').selectOption('');await rows(h.page,3);
    await h.page.locator('#km16-email-relances-more').click();await rows(h.page,4);
    assert.match(await h.page.locator('#km16-email-relances-count').textContent(),/4 alerte\(s\) affichée\(s\) sur 4 chargée\(s\)/);
    assert.equal(await h.page.locator('#km16-email-relances-more').isVisible(),false);
    const calls=await h.page.evaluate(()=>window.__km16EmailTest.calls);
    assert.equal(calls.length,2);assert.equal(calls[0].body.page,0);assert.equal(calls[1].body.page,1);
    assert.equal(calls[1].body.cursor.observed_at,'2026-11-18T09:00:00.000Z');
    assert.ok(calls.every(call=>call.method==='POST'&&call.authorization==='Bearer fixture-only'));
    assert.equal(await h.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'mobile overflow');
    await h.check();
   }finally{await h.context.close();}
  });
  await t.test('auth refresh during a request restores controls and rejects late rows',async()=>{
   const h=await harness(browser);try{
    await login(h.page);await h.page.evaluate(()=>{window.__km16EmailTest.mode='hold';});
    await h.page.locator('#km16-email-relances-refresh').click();
    await h.page.waitForFunction(()=>!!window.__km16EmailTest.release);
    assert.equal(await h.page.locator('#km16-email-relances-refresh').isDisabled(),true);
    await h.page.evaluate(()=>{const s=window.__km16EmailTest;s.notify(s.session,'TOKEN_REFRESHED');});
    await h.page.waitForFunction(()=>!document.querySelector('#km16-email-relances-refresh').disabled);
    await h.page.evaluate(()=>window.__km16EmailTest.release());await h.page.waitForFunction(()=>window.__km16EmailTest.delivered===1);await settle(h.page);
    assert.equal(await h.page.locator('#km16-email-relances-rows tr').count(),0);
    await h.page.evaluate(()=>{window.__km16EmailTest.mode='normal';});
    await h.page.locator('#km16-email-relances-refresh').click();await rows(h.page,3);
    assert.doesNotMatch(await h.page.locator('#km16-email-relances-rows').textContent(),/LATE-RESPONSE/);
    await h.check();
   }finally{await h.context.close();}
  });
  await t.test('logout clears visible addresses before a delayed signOut completes',async()=>{
   const h=await harness(browser);try{
    await login(h.page);await h.page.locator('#km16-email-relances-refresh').click();await rows(h.page,3);
    await h.page.evaluate(()=>{window.__km16EmailTest.holdSignOut=true;});
    await h.page.locator('#logout').click();await h.page.waitForFunction(()=>!!window.__km16EmailTest.finishSignOut);
    assert.equal(await h.page.locator('#km16-email-relances').isVisible(),false);
    assert.equal(await h.page.locator('#km16-email-relances-rows tr').count(),0);
    await h.page.evaluate(()=>window.__km16EmailTest.finishSignOut());
    await h.page.waitForFunction(()=>!document.querySelector('#login').hidden);
    await login(h.page);assert.equal(await h.page.locator('#km16-email-relances-refresh').isEnabled(),true);
    await h.check();
   }finally{await h.context.close();}
  });
  await t.test('failed refresh removes old rows and permits a new attempt',async()=>{
   const h=await harness(browser);try{
    await login(h.page);await h.page.locator('#km16-email-relances-refresh').click();await rows(h.page,3);
    await h.page.evaluate(()=>{window.__km16EmailTest.mode='error';});
    await h.page.locator('#km16-email-relances-refresh').click();
    await h.page.waitForFunction(()=>document.querySelector('#km16-email-relances-status').textContent.includes('indisponibles'));
    assert.equal(await h.page.locator('#km16-email-relances-rows tr').count(),0);
    assert.equal(await h.page.locator('#km16-email-relances-refresh').isEnabled(),true);
    assert.equal(await h.page.locator('#km16-email-relances-more').isVisible(),false);
    await h.check();
   }finally{await h.context.close();}
  });
  await t.test('journal history, old-attempt marker and explicit save render text safely',async()=>{
   const h=await harness(browser);try{
    await openReview(h.page,true);
    assert.equal(await h.page.locator('#km16-email-review-history li').count(),2);
    assert.match(await h.page.locator('#km16-email-review-history').textContent(),/<img src=x/);
    assert.equal(await h.page.locator('#km16-email-review-history img').count(),0);
    assert.match(await h.page.locator('#km16-email-review-history .km16-email-review-old').textContent(),/ancienne tentative/);
    await h.page.locator('#km16-email-review-more').click();
    await h.page.waitForFunction(()=>document.querySelectorAll('#km16-email-review-history li').length===3);
    const note='  Contrôle <img src=x onerror="window.__reviewInjected=true"> terminé  ';
    await fillReview(h.page,note);await h.page.locator('#km16-email-review-save').click();
    await h.page.waitForFunction(()=>document.querySelector('#km16-email-review-status').textContent.includes('Vérification enregistrée'));
    assert.equal(await h.page.locator('#km16-email-review-history li').count(),4);
    assert.equal(await h.page.locator('#km16-email-review-history img').count(),0);
    assert.equal(await h.page.evaluate(()=>!!window.__reviewInjected),false);
    assert.equal(await h.page.locator('#km16-email-relances-rows tr').count(),3,'annotation never removes an alert');
    const calls=await h.page.evaluate(()=>window.__km16EmailTest.reviewCalls);
    const record=calls.find(x=>x.body.action==='record');
    assert.equal(record.body.note,note.trim());assert.equal(record.body.expected_last_review_id,20,'older pages do not replace newest revision');
    assert.equal(record.body.expected_state,'failed');assert.equal(record.body.expected_attempted_at,'2026-11-18T08:00:00Z');
    assert.equal(record.body.recorded_by,undefined,'actor must be server-owned');
    assert.ok(calls.every(x=>x.method==='POST'&&x.authorization==='Bearer fixture-only'&&x.cache==='no-store'));
    assert.equal(await h.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'journal mobile overflow');
    await h.check();
   }finally{await h.context.close();}
  });
  await t.test('journal preserves microsecond attempts and 1000 Unicode code points',async()=>{
   const h=await harness(browser);try{
    await h.page.evaluate(()=>{
     const state=window.__km16EmailTest;
     state.alertRows[0].derniere_tentative='2026-11-18T08:00:00.123457Z';
     state.reviewRows[0].observed_state='failed';state.reviewRows[0].observed_attempted_at='2026-11-18T09:00:00.123456+01:00';
     state.reviewRows[0].note='🥋'.repeat(1000);
     state.reviewRows[1].observed_attempted_at='2026-11-18T09:00:00.123457+01:00';
    });
    await openReview(h.page);
    assert.equal(await h.page.locator('#km16-email-review-history li').first().locator('.km16-email-review-old').count(),1,'one microsecond difference is a different attempt');
    assert.equal(await h.page.locator('#km16-email-review-history li').nth(1).locator('.km16-email-review-old').count(),0,'equivalent offsets preserve the same instant');
    assert.equal(await h.page.locator('#km16-email-review-history li').first().locator('.km16-email-review-note').textContent(),'🥋'.repeat(1000));
    await fillReview(h.page,'🥋'.repeat(1000));await h.page.locator('#km16-email-review-save').click();
    await h.page.waitForFunction(()=>document.querySelector('#km16-email-review-status').textContent.includes('Vérification enregistrée'));
    const record=await h.page.evaluate(()=>window.__km16EmailTest.reviewCalls.find(x=>x.body.action==='record').body);
    assert.equal(Array.from(record.note).length,1000);assert.equal(record.expected_attempted_at,'2026-11-18T08:00:00.123457Z');
    await h.check();
   }finally{await h.context.close();}
  });
  await t.test('ambiguous save locks editing; double click and retry retain one request ID',async()=>{
   const h=await harness(browser);try{
    await openReview(h.page);await fillReview(h.page,'Vérification avec réponse perdue');
    await h.page.evaluate(()=>{window.__km16EmailTest.reviewMode='ambiguous-once';const button=document.querySelector('#km16-email-review-save');button.click();button.click();});
    await h.page.waitForFunction(()=>document.querySelector('#km16-email-review-status').textContent.includes('Résultat non confirmé'));
    assert.equal(await h.page.locator('#km16-email-review-note').isDisabled(),true);
    assert.equal(await h.page.locator('#km16-email-review-decision').isDisabled(),true);
    assert.equal(await h.page.evaluate(()=>window.__km16EmailTest.reviewCalls.filter(x=>x.body.action==='record').length),1);
    assert.equal(await h.page.locator('#km16-email-review-history li').count(),2,'no optimistic history entry');
    await h.page.locator('#km16-email-review-save').click();
    await h.page.waitForFunction(()=>document.querySelector('#km16-email-review-status').textContent.includes('Vérification enregistrée'));
    const records=await h.page.evaluate(()=>window.__km16EmailTest.reviewCalls.filter(x=>x.body.action==='record'));
    assert.equal(records.length,2);assert.deepEqual(records[0].body,records[1].body);
    assert.match(records[0].body.request_id,/^[0-9a-f-]{36}$/);
    assert.equal(await h.page.evaluate(()=>window.__km16EmailTest.reviewWrites),1);
    assert.equal(await h.page.locator('#km16-email-review-history li').count(),3);
    assert.equal(await h.page.locator('#km16-email-review-note').inputValue(),'');
    await h.check();
   }finally{await h.context.close();}
  });
  await t.test('conflict never reports success or retries and requires alert refresh',async()=>{
   const h=await harness(browser);try{
    await openReview(h.page);await fillReview(h.page);
    await h.page.evaluate(()=>{window.__km16EmailTest.reviewMode='conflict';});
    await h.page.locator('#km16-email-review-save').click();
    await h.page.waitForFunction(()=>document.querySelector('#km16-email-review-status').textContent.includes('Le suivi ou la tentative a changé'));
    assert.equal(await h.page.locator('#km16-email-review-save').isDisabled(),true);
    assert.equal(await h.page.locator('#km16-email-review-history li').count(),2);
    assert.equal(await h.page.evaluate(()=>window.__km16EmailTest.reviewWrites),0);
    await h.page.locator('#km16-email-review-reload').click();
    await h.page.waitForFunction(()=>document.querySelector('#km16-email-review-status').textContent.includes('Historique rechargé'));
    assert.equal(await h.page.locator('#km16-email-review-save').isDisabled(),true);
    assert.equal(await h.page.evaluate(()=>window.__km16EmailTest.reviewCalls.filter(x=>x.body.action==='record').length),1);
    await h.page.locator('#km16-email-relances-refresh').click();await rows(h.page,3);
    assert.equal(await h.page.locator('#km16-email-review').isVisible(),false);
    assert.equal(await h.page.locator('#km16-email-review-note').inputValue(),'');
    assert.equal(await h.page.locator('#km16-email-review-history li').count(),0);
    await h.check();
   }finally{await h.context.close();}
  });
  for(const action of ['close','logout'])await t.test(action+' clears journal and rejects a late save response',async()=>{
   const h=await harness(browser);try{
    await openReview(h.page);await fillReview(h.page,'LATE-REVIEW');
    await h.page.evaluate(()=>{window.__km16EmailTest.reviewMode='hold-record';});
    await h.page.locator('#km16-email-review-save').click();
    await h.page.waitForFunction(()=>!!window.__km16EmailTest.releaseReview);
    await h.page.locator(action==='close'?'#km16-email-review-close':'#logout').click();
    assert.equal(await h.page.locator('#km16-email-review').isVisible(),false);
    assert.equal(await h.page.locator('#km16-email-review-note').inputValue(),'');
    assert.equal(await h.page.locator('#km16-email-review-history li').count(),0);
    await h.page.evaluate(()=>window.__km16EmailTest.releaseReview());
    await h.page.waitForFunction(()=>window.__km16EmailTest.reviewDelivered===2);await settle(h.page);
    assert.equal(await h.page.locator('#km16-email-review-history li').count(),0);
    assert.equal(await h.page.locator('#km16-email-review-status').textContent(),'');
    assert.equal(await h.page.locator('#km16-email-review').isVisible(),false);
    await h.check();
   }finally{await h.context.close();}
  });
  await t.test('malformed history cannot enable an annotation',async()=>{
   const h=await harness(browser);try{
    await login(h.page);await h.page.locator('#km16-email-relances-refresh').click();await rows(h.page,3);
    await h.page.evaluate(()=>{window.__km16EmailTest.reviewMode='invalid-history';});
    await h.page.locator('#km16-email-relances-rows tr').first().getByRole('button',{name:/Suivi/}).click();
    await h.page.waitForFunction(()=>document.querySelector('#km16-email-review-status').textContent.includes('Historique indisponible'));
    assert.equal(await h.page.locator('#km16-email-review-save').isDisabled(),true);
    assert.equal(await h.page.locator('#km16-email-review-history li').count(),0);
    assert.equal(await h.page.evaluate(()=>window.__km16EmailTest.reviewCalls.filter(x=>x.body.action==='record').length),0);
    await h.check();
   }finally{await h.context.close();}
  });
 }finally{await browser.close();}
});

for(const [name,engine] of engines)test('Course console polling: '+name,{timeout:30000},async()=>{
 const browser=await engine.launch({headless:true});
 try{
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
  const errors=[],external=[];
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin===origin)return route.continue();
   if(url.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'text/javascript',body:''});
   external.push(url.pathname);return route.abort();
  });
  await context.addInitScript(({admin})=>{
   const state=window.courseFixture={reads:[],present:null,clock:Date.now()};
   Date.now=()=>state.clock;
   const nativeInterval=window.setInterval;
   window.setInterval=(fn,delay,...args)=>{
    if(delay===30000){state.tick=()=>{state.clock+=delay;fn(...args);};return 1;}
    return nativeInterval(fn,delay,...args);
   };
   const date=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Paris'});
   const course={id:'fixture-session',session_date:date,start_time:'18:00:00',end_time:'19:00:00',category:'Adultes',venue:'Dojo fictif',enabled:true};
   const booking={id:'fixture-booking',session_id:course.id,first_name:'Camille',last_name:'Cours',email:'course-fixture@example.invalid',status:'Inscrit'};
   const courseData={sessions:[course],bookings:[booking]};
   window.supabase={createClient:()=>({
    auth:{
     getSession:async()=>({data:{session:admin}}),
     getUser:async()=>({data:{user:admin.user}}),
     onAuthStateChange(){},
     mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal2'},error:null})},
    },
    rpc:(name,args)=>{
     state.reads.push({name,args});
     if(name==='km16_admin_course_scope')return {abortSignal:async()=>{
      const version=state.present===null?'initial':'presence';
      const unchanged=version===args.p_previous_version;
      const data=unchanged?{version,unchanged}:{version,unchanged,sessions:[course],bookings:[{...booking,present:state.present}]};
      state.lastScope=data;
      return {data,error:null};
     }};
     const data=name==='km16_admin_courses_today_tomorrow'?{today:date,tomorrow:date,sessions:[] }:[];
     return Promise.resolve({data,error:null});
    },
    from:table=>({
     select:fields=>fields==='present'?{eq:()=>({maybeSingle:async()=>({data:{present:state.present},error:null})})}
      :Promise.resolve({data:[],error:null}),
     upsert:async row=>{
      if(table!=='km16_course_attendance'||row.booking_id!==booking.id)throw Error('Unexpected write');
      state.present=row.present;
      return {error:null};
     }
    })
   })};
   const realFetch=window.fetch.bind(window);
   window.fetch=async(url,options)=>{
    if(new URL(url,location.href).origin===location.origin)return realFetch(url,options);
    const request=JSON.parse(options.body||'{}');
    state.reads.push({name:request.action});
    if(request.action!=='admin_list')throw Error('Unexpected course API request');
    await new Promise(resolve=>{state.releaseGlobal=resolve;});
    return Response.json(courseData);
   };
  },{admin});
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/course-admin.html?mesure=1',{waitUntil:'commit'});
  await page.waitForFunction(()=>typeof window.courseFixture?.releaseGlobal==='function');
  assert.match(await page.locator('#rows').textContent(),/Camille Cours/,'daily roster before global data');
  assert.equal(await page.locator('#active').textContent(),'—');
  await page.evaluate(()=>window.courseFixture.releaseGlobal());
  await page.waitForFunction(()=>window.courseFixture.tick);
  assert.equal(await page.locator('#active').textContent(),'1');
  await page.locator('#session-rows .session-open').first().click();
  await page.waitForFunction(()=>window.courseFixture.reads.some(x=>x.args?.p_session_id==='fixture-session'));
  await settle(page);
  await page.evaluate(()=>{window.courseFixture.reads=[];});
  for(let i=1;i<=10;i++){
   await page.evaluate(()=>window.courseFixture.tick());
   await page.waitForFunction(i=>window.courseFixture.reads.filter(x=>x.name==='km16_admin_course_scope').length===i,i);
   await settle(page);
  }
  const snapshot=await page.evaluate(()=>({reads:window.courseFixture.reads,last:window.courseFixture.lastScope}));
  assert.equal(snapshot.reads.filter(x=>x.name==='admin_list').length,0,'no global polls while a session is selected');
  assert.ok(snapshot.reads.filter(x=>x.name==='km16_admin_course_scope').every(x=>x.args.p_previous_version==='initial'));
  assert.deepEqual(snapshot.last,{version:'initial',unchanged:true});
  await page.evaluate(()=>{window.courseFixture.present=true;window.courseFixture.tick();});
  await page.waitForFunction(()=>document.querySelector('#rows select')?.value==='true');
  await page.locator('#km16-attendance-open').click();
  const attendanceView=page.locator('#km16-attendance-view');
  assert.equal(await attendanceView.isVisible(),true);
  assert.match(await attendanceView.locator('#km16-attendance-count').textContent(),/0 présence/);
  const absent=attendanceView.getByRole('button',{name:'Absent',exact:true});
  assert.ok((await absent.boundingBox()).height>=44);
  await absent.click();
  await page.waitForFunction(()=>document.querySelector('#km16-attendance-feedback').textContent.includes('Absence enregistrée'));
  assert.equal(await attendanceView.getByRole('button',{name:'Absent',exact:true}).getAttribute('aria-pressed'),'true');
  await attendanceView.getByRole('button',{name:'Retour aux inscriptions'}).click();
  assert.equal(await page.locator('#bookings-panel').isVisible(),true);
  await page.getByText('Mesures de performance locales',{exact:true}).click();
  const metrics=await page.locator('details').filter({hasText:'Mesures de performance locales'}).textContent();
  assert.match(metrics,/Vue ciblée.*octets JSON/s);
  assert.doesNotMatch(metrics,/Camille|course-fixture@example/);
  assert.deepEqual(errors,[]);
  assert.deepEqual(external,[]);
 }finally{await browser.close();}
});

for(const [name,engine] of engines)test('Mobile home and booking: '+name,{timeout:30000},async()=>{
 const browser=await engine.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+86400000));
  const day=new Intl.DateTimeFormat('fr-FR',{weekday:'long',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
  const child={id:'child-session',session_date:date,start_time:'17:00:00',end_time:'18:00:00',category:'Enfants 5–8 ans',venue:'Dojo des enfants'};
  const adult={id:'adult-session',session_date:date,start_time:'19:30:00',end_time:'20:30:00',category:'Adultes tous niveaux',venue:'Dojo du soir'};
  const planning=[child,adult].map(course=>({
   Jour:day.charAt(0).toUpperCase()+day.slice(1),Catégorie:course.category,
   'Heure de début':course.start_time.slice(0,5),'Heure de fin':course.end_time.slice(0,5),
   Lieu:course.venue,Instructeur:'Équipe KM16'
  }));
  const bookingRequests=[];
  await context.addInitScript(({admin})=>{
   window.supabase={createClient:()=>({
    auth:{
     getSession:async()=>({data:{session:location.pathname.endsWith('/course-booking.html')?admin:null}}),
     onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})
    },rpc:async()=>({data:[],error:null})
   })};
  },{admin});
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin===origin)return route.continue();
   if(url.hostname==='script.google.com')return route.fulfill({contentType:'text/javascript',body:'KM16_receive('+JSON.stringify({Planning:planning})+')'});
   if(url.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'text/javascript',body:''});
   if(url.pathname.endsWith('/km16-course-bookings')){
    const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'content-type,authorization','Access-Control-Allow-Methods':'POST, OPTIONS'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    const body=route.request().postDataJSON();
    if(body.action==='book'){
     bookingRequests.push(body);
     return route.fulfill({headers,json:{cancellation_token:'booking-fixture',account_booking:true}});
    }
    return route.fulfill({headers,json:{sessions:[child,adult]}});
   }
   if(url.pathname.endsWith('/km16-adhesions')){
    return route.fulfill({headers:{'Access-Control-Allow-Origin':origin},json:{products:[]}});
   }
   return route.abort();
  });
  const page=await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(origin+'/index.html');
  const hero=page.locator('.hero-copy');
  assert.equal(await hero.getByRole('link',{name:/Réserver un cours d’essai/}).getAttribute('href'),'./course-booking.html?essai=1');
  assert.equal(await hero.getByRole('link',{name:/Mon espace adhérent/}).getAttribute('href'),'./adhesion.html?espace=1');
  await hero.getByRole('link',{name:'Voir le planning'}).click();
  const adultLink=page.getByRole('link',{name:/Réserver cette séance.*Adultes/});
  await adultLink.waitFor();
  assert.equal(await adultLink.locator('xpath=ancestor::tr').evaluate(row=>getComputedStyle(row).display),'grid');
  assert.ok((await adultLink.boundingBox()).height>=44);
  await adultLink.click();
  await page.waitForURL('**/course-booking.html?*');
  await page.waitForFunction(()=>document.querySelector('#session').value==='adult-session');
  assert.match(await page.locator('#booking-selection').textContent(),/Dojo du soir/);
  await page.locator('#first').fill('Camille');
  await page.locator('#last').fill('Essai');
  await page.locator('#submit').click();
  await page.locator('#confirmation').waitFor({state:'visible'});
  assert.equal(bookingRequests[0].session_id,'adult-session');
  await page.goto(origin+'/index.html');
  const children=page.locator('#accueil article').filter({has:page.getByRole('heading',{name:'Enfants',exact:true})}).first();
  await children.getByRole('button',{name:'Voir le planning'}).click();
  await page.waitForFunction(()=>document.querySelector('#planning-filters button[aria-pressed=true]')?.textContent==='Enfants');
  await page.getByRole('link',{name:/Réserver cette séance.*Enfants/}).click();
  await page.waitForURL('**/course-booking.html?*');
  await page.waitForFunction(()=>document.querySelector('#session').value==='child-session');
  assert.match(await page.locator('#booking-selection').textContent(),/5–8 ans/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 }finally{await browser.close();}
});
