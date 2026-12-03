import {createConsoleMfa, hasConsoleMfa} from './admin-mfa.mjs?v=20261203-consoles';
import {enhanceBirthDate} from './birth-date-input.mjs?v=1';
enhanceBirthDate(document.getElementById('trial-birth'));
import {seasonState,parisDate} from './seasons.mjs?v=1';
const $=id=>document.getElementById(id),endpoint='https://tlfewpbgbwesdriklxzb.supabase.co/functions/v1/km16-trial-reminders';
const client=window.supabase?.createClient('https://tlfewpbgbwesdriklxzb.supabase.co','sb_publishable_OGRSgobOGf54jlfmXGmS8g_04Ftvfsn',{auth:{storageKey:'km16-video-auth',detectSessionInUrl:false,flowType:'implicit'}});
let generation=0,enabled=false,loading=false;const say=t=>{$('status').textContent=t;};
$('season').value=seasonState().defaultSeason;$('trial-date').value=parisDate();$('trial-date').max=parisDate();
async function api(data){const {data:{session}}=await client.auth.getSession();if(!session)throw Error('Reconnectez-vous');const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify(data)});const d=await r.json();if(!r.ok)throw Error(d.error||'Service indisponible');return d;}
function cell(row,text){const td=document.createElement('td');td.textContent=text;row.append(td);return td;}
const trialFocus=new URLSearchParams(location.search);
const selectedTrial=trialFocus.get('dossier');
let focusedTrial=false;
function focusTrial(element){if(focusedTrial)return;focusedTrial=true;element.scrollIntoView({block:'center'});element.focus();}
const label={pending:'en attente',sending:'en cours',accepted:'accepté',failed:'échec',uncertain:'à vérifier',skipped:'annulé'};
async function load(){if(loading)return;loading=true;const gen=generation;try{const r=await api({action:'list',season:$('season').value});if(gen!==generation)return;enabled=r.enabled;$('toggle').textContent=enabled?'Mettre les rappels en pause':'Activer les rappels';$('toggle').disabled=false;$('trial-rows').replaceChildren();$('purchases').replaceChildren();
 for(const t of r.trials){const row=document.createElement('tr');cell(row,t.first_name+' '+t.last_name);cell(row,t.email);cell(row,t.attended_on);cell(row,t.subscribed?'Abonnement trouvé · aucun rappel':t.opted_out?'Désinscription · aucun rappel':t.stopped?'Rappels arrêtés':'Suivi actif');const jobs=r.jobs.filter(j=>j.trial_id===t.id);cell(row,jobs.length?jobs.map(j=>'J+'+j.day+' '+(j.channel==='email'?'e-mail':'push')+' : '+(label[j.state]||j.state)).join(' · '):'Rappels prévus sous réserve de l’absence d’abonnement');const action=cell(row,'');if(!t.subscribed&&!t.opted_out){const button=document.createElement('button');button.textContent=t.stopped?'Réactiver':'Arrêter les rappels';button.onclick=async()=>{button.disabled=true;try{await api({action:'stop',id:t.id,stopped:!t.stopped});await load();}catch(e){say(e.message);button.disabled=false;}};action.append(button);}if(t.order_id&&t.order_id===selectedTrial){const link=document.createElement('a');link.href='./adhesion.html?apres_essai=1&essai='+encodeURIComponent(t.order_id);link.textContent='Lien d’adhésion après l’essai';action.append(document.createElement('br'),link);$('trial-rows').append(row);focusTrial(link);}else $('trial-rows').append(row);}
 if(!r.trials.length){const row=document.createElement('tr');cell(row,'Aucun cours d’essai effectué enregistré pour cette saison.').colSpan=6;if(t.order_id&&t.order_id===selectedTrial){const link=document.createElement('a');link.href='./adhesion.html?apres_essai=1&essai='+encodeURIComponent(t.order_id);link.textContent='Lien d’adhésion après l’essai';action.append(document.createElement('br'),link);$('trial-rows').append(row);focusTrial(link);}else $('trial-rows').append(row);}
 const pending=r.orders.filter(o=>!r.trials.some(t=>t.order_id===o.id)&&o.approval!=='rejected');for(const o of pending){const box=document.createElement('div'),form=document.createElement('form'),date=document.createElement('input'),button=document.createElement('button'),name=document.createElement('p');form.className='row';name.textContent=o.first_name+' '+o.last_name+' · '+o.email;date.type='date';date.required=true;date.max=parisDate();date.value=parisDate();if(o.id===selectedTrial&&/^20\d\d-\d\d-\d\d$/.test(trialFocus.get('date')||'')&&trialFocus.get('date')<=parisDate())date.value=trialFocus.get('date');date.setAttribute('aria-label','Date du cours effectué pour '+o.first_name+' '+o.last_name);button.textContent='Confirmer le cours effectué';form.append(date,button);form.onsubmit=async e=>{e.preventDefault();if(!confirm('Confirmer la présence à ce cours et programmer les rappels ?'))return;button.disabled=true;try{await api({action:'record',order_id:o.id,attended_on:date.value});say('Cours effectué enregistré.');await load();}catch(e){say(e.message);button.disabled=false;}};box.append(name,form);$('purchases').append(box);if(o.id===selectedTrial)focusTrial(button);}
 if(!pending.length)$('purchases').textContent='Aucun achat de cours d’essai à confirmer.';
 }catch(e){if(gen===generation)say(e.message);}finally{loading=false;}}
$('trial-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await api({action:'record',first_name:$('trial-first').value,last_name:$('trial-last').value,birth_date:$('trial-birth').value,email:$('trial-email').value,attended_on:$('trial-date').value,season:$('season').value});$('trial-form').reset();$('trial-date').value=parisDate();say('Cours effectué enregistré. Les rappels sont programmés si aucun abonnement n’est trouvé.');await load();}catch(e){say(e.message);}finally{b.disabled=false;}};
$('toggle').onclick=async()=>{$('toggle').disabled=true;try{await api({action:'configure',enabled:!enabled});await load();}catch(e){say(e.message);$('toggle').disabled=false;}};
$('refresh').onclick=load;$('season').onchange=()=>{generation++;loading=false;load();};
const consoleMfa=client ? createConsoleMfa(client.auth, $('workspace')) : null;
let mfaRequest=0;
let mfaPending=false;
async function consoleAdmin(s){
 const request=++mfaRequest;
 const admin=s?.user?.email?.toLowerCase()==='alexandre.marchat@gmail.com';
 mfaPending=false;
 if(!admin){consoleMfa?.reset();return false;}
 const verified=await hasConsoleMfa(client.auth,s);
 if(request!==mfaRequest)return null;
 mfaPending=!verified;
 if(verified)consoleMfa.reset();
 else consoleMfa.show();
 return verified;
}
async function authState(s){generation++;loading=false;const admin=await consoleAdmin(s);if(admin===null)return;$('login').hidden=!!s;$('forbidden').hidden=!s||admin||mfaPending;$('workspace').hidden=!admin;$('trial-rows').replaceChildren();$('purchases').replaceChildren();$('password').value='';if(admin){$('identity').textContent=s.user.email;load();}}
$('login-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const {error}=await client.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});if(error)throw error;}catch(e){say(e.message);}finally{b.disabled=false;$('password').value='';}};
const logout=async()=>{await client.auth.signOut();authState(null);};$('logout').onclick=logout;$('other-account').onclick=logout;
$('message1').textContent="Bonjour,\n\nJ’espère que votre cours d’essai chez KM16 vous a plu. Si vous souhaitez continuer, vous pouvez consulter la formule adaptée, le prix et les prochains créneaux ici :\n[lien vers les formules]\n\nUne question avant de vous inscrire ? Répondez directement à ce message et je vous aiderai.\n\nÀ bientôt,\nAlexandre · KM16\n\nNe plus recevoir ces rappels : [lien personnel]";
for(const day of [3,7])$('message'+day).textContent=(day===3?'Bonjour,\n\nNous espérons que votre cours d’essai chez KM16 vous a plu !':'Bonjour,\n\nNous espérons que votre cours d’essai vous a donné envie de poursuivre l’entraînement avec KM16.')+'\n\nPour continuer à progresser avec nous, retrouvez les formules d’abonnement dans l’application :\nhttps://app.km16.fr/adhesion.html\n\nUne question sur les cours, les horaires ou votre inscription ? Répondez à cet e-mail : nous serons ravis de vous aider.\n\n'+(day===3?'Un dernier rappel est prévu sept jours après votre essai si vous n’avez pas pris d’abonnement.':'Ceci est notre dernier rappel automatique après votre essai.')+'\n\nÀ bientôt sur les tatamis !\n\nL’équipe KRAV MAGA 16\ncontact@km16.fr\n\nNe plus recevoir ces rappels : [lien personnel ajouté automatiquement]';
if(client){client.auth.onAuthStateChange((_event,s)=>setTimeout(()=>authState(s),0));const {data}=await client.auth.getSession();authState(data.session);}else say('Connexion indisponible. Rechargez la page.');
