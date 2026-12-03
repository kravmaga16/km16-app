import {createConsoleMfa, hasConsoleMfa} from './admin-mfa.mjs?v=20261203-consoles';
import {adminPerformance} from './admin-performance.mjs';
const diagnostics=adminPerformance();
const $=id=>document.getElementById(id);
const ADMIN='alexandre.marchat@gmail.com';
const supa=window.supabase.createClient('https://tlfewpbgbwesdriklxzb.supabase.co','sb_publishable_OGRSgobOGf54jlfmXGmS8g_04Ftvfsn',{auth:{storageKey:'km16-video-auth',detectSessionInUrl:false,flowType:'implicit'}});
const endpoint='https://tlfewpbgbwesdriklxzb.supabase.co/functions/v1/km16-course-bookings';
let session=null,bookings=[],sessions=[],busy=false,attendance=new Map(),memberLinks=new Map(),externalLinks=new Map();
let accessRevision=0,rosterRevision=0,rosterWrites=0,fullLoaded=false,lastFullRefresh=0;
let activeScopeKey='',scopeVersion=null,scopeRequest=null;
const globalRefreshMs=120000;
const status=(msg,error=false)=>{$('status').textContent=msg;$('status').className=error?'status error':'status';};
async function call(action,other={}){
 const {data:{session:current}}=await supa.auth.getSession();if(!current)throw Error('Session expirée');
 const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+current.access_token},body:JSON.stringify({action,...other})});
 const j=await r.json();if(!r.ok)throw Error(j.error||'Service indisponible');return j;
}
let memberDialogBooking=null,memberDialogChoices=[],memberDialogSelected=null,memberDialogRequest=0,memberDialogSaving=false;
const memberDialog=$('member-dialog');
const memberConfirm=$('member-dialog-confirm'),memberCheck=$('member-identity-check');
function updateMemberConfirm(){memberConfirm.disabled=memberDialogSaving||!memberDialogSelected||!memberCheck.checked;}
function renderMemberChoices(){
 const query=$('member-candidate-search').value.trim().toLocaleLowerCase('fr-FR');const list=$('member-candidate-options');list.replaceChildren();
 const shown=memberDialogChoices.filter(c=>[c.first_name,c.last_name,c.email,c.season_id,c.title,c.birth_date,c.source].join(' ').toLocaleLowerCase('fr-FR').includes(query));
 $('member-candidate-count').textContent=shown.length+' dossier(s) correspondant à la recherche';
 for(const c of shown){const button=document.createElement('button');button.type='button';button.className='member-option';button.setAttribute('aria-pressed',String(memberDialogSelected?.order_id===c.order_id));
 const strong=document.createElement('strong');strong.textContent=[c.first_name,c.last_name].filter(Boolean).join(' ');const detail=document.createElement('small');detail.textContent=[c.birth_date?'Naissance : '+c.birth_date.split('-').reverse().join('/'):'Naissance non renseignée',c.email||'E-mail non renseigné','Saison '+(c.season_id||'non renseignée'),c.title||'Adhésion',c.source||'KM16'].join(' · ');button.append(strong,detail);
 button.onclick=()=>{memberDialogSelected=c;memberCheck.checked=false;$('member-identity-check-wrap').hidden=false;renderMemberChoices();const exact=(c.first_name||'').trim().toLocaleLowerCase('fr-FR')===(memberDialogBooking.first_name||'').trim().toLocaleLowerCase('fr-FR');$('member-selection-warning').textContent=exact?'Vérifiez l’identité avant de confirmer.':'Prénoms différents : vérifiez impérativement l’identité et les coordonnées avant l’association.';updateMemberConfirm();};list.append(button);}
}
async function openMemberDialog(b,linked){
 const request=++memberDialogRequest;memberDialogBooking=b;memberDialogChoices=[];memberDialogSelected=null;memberDialogSaving=false;
 $('member-booking-info').textContent='Réservation : '+b.first_name+' '+b.last_name+' · '+b.email;
 $('member-candidate-search').value='';$('member-selection-warning').textContent='';$('member-candidate-count').textContent='Recherche des dossiers…';$('member-candidate-options').replaceChildren();memberCheck.checked=false;$('member-identity-check-wrap').hidden=true;updateMemberConfirm();$('member-dialog-unlink').hidden=!linked;
 $('member-current-link').textContent=linked?'Dossier actuellement associé : '+linked:'Aucun dossier actuellement associé.';
 if(!memberDialog.open)memberDialog.showModal();
 try{const [{data,error},{data:external,error:externalError}]=await Promise.all([supa.rpc('km16_admin_member_candidates',{p_booking_id:b.id}),supa.rpc('km16_admin_external_candidates',{p_booking_id:b.id})]);if(externalError)throw externalError;if(request!==memberDialogRequest||!memberDialog.open||memberDialogBooking!==b)return;
  if(error)throw error;memberDialogChoices=[...(data||[]).map(c=>({...c,source:'KM16'})),...(external||[]).map(c=>({...c,order_id:'external:'+c.external_id+':'+c.season_id,source:c.source||'Import',external_key:c.external_id}))];renderMemberChoices();if(!memberDialogChoices.length)$('member-selection-warning').textContent='Aucun dossier KM16 ou importé compatible trouvé. Vérifiez le nom et les coordonnées dans le fichier adhérents.';
 }catch(e){if(request===memberDialogRequest&&memberDialog.open)$('member-candidate-count').textContent='Recherche impossible : '+e.message;}
}
async function saveMemberLink(id){const b=memberDialogBooking;if(!b||memberDialogSaving)return;if(id&&(!memberDialogSelected||!memberCheck.checked))return;memberDialogSaving=true;rosterWrites++;rosterRevision++;scopeVersion=null;updateMemberConfirm();$('member-dialog-unlink').disabled=true;
 try{if(id&&((memberLinks.get(b.id)||externalLinks.get(b.id))===id)){memberDialog.close();status('Ce dossier est déjà associé à cette réservation. Aucune modification nécessaire.');return;}if(!id){const [a,z]=await Promise.all([supa.from('km16_booking_member_links').delete().eq('booking_id',b.id),supa.from('km16_booking_external_links').delete().eq('booking_id',b.id)]);if(a.error||z.error)throw a.error||z.error;memberLinks.delete(b.id);externalLinks.delete(b.id);}else if(memberDialogSelected?.external_key){const {data:{user}}=await supa.auth.getUser();if(!user)throw Error('Session expirée');if(memberLinks.has(b.id)||externalLinks.has(b.id))throw Error('Retirez d’abord l’association existante');const {error}=await supa.from('km16_booking_external_links').upsert({booking_id:b.id,external_id:memberDialogSelected.external_key,season_id:memberDialogSelected.season_id,linked_by:user.id},{onConflict:'booking_id'});if(error)throw error;externalLinks.set(b.id,id);}else{if(externalLinks.has(b.id))throw Error('Retirez d’abord le dossier importé existant');const {data:{user}}=await supa.auth.getUser();if(!user)throw Error('Session expirée');const {error}=await supa.from('km16_booking_member_links').upsert({booking_id:b.id,membership_order_id:id,linked_by:user.id,linked_at:new Date().toISOString()},{onConflict:'booking_id'});if(error)throw error;memberLinks.set(b.id,id);}memberDialog.close();status(id?'Dossier associé après vérification manuelle.':'Association retirée.');render();}catch(e){$('member-selection-warning').textContent='Enregistrement impossible : '+e.message;}finally{rosterWrites--;rosterRevision++;memberDialogSaving=false;$('member-dialog-unlink').disabled=false;updateMemberConfirm();}
}
$('member-candidate-search').oninput=renderMemberChoices;
memberCheck.onchange=updateMemberConfirm;
$('member-dialog-cancel').onclick=()=>{if(!memberDialogSaving)memberDialog.close();};
$('member-dialog-unlink').onclick=()=>saveMemberLink('');
memberConfirm.onclick=()=>{if(memberDialogSelected)saveMemberLink(memberDialogSelected.order_id);};
memberDialog.addEventListener('cancel',e=>{if(memberDialogSaving)e.preventDefault();});
memberDialog.addEventListener('close',()=>{memberDialogRequest++;memberDialogBooking=null;memberDialogChoices=[];memberDialogSelected=null;memberCheck.checked=false;});
const requestedView=new URLSearchParams(location.search).get('view');
let view=['unlinked','attendance-pending'].includes(requestedView)?requestedView:'upcoming',selectedSessionId=null,showAllSessions=false,quickDateRange=null,sessionPendingOnly=false,sessionUnlinkedOnly=false,sessionAbsentOnly=false;
if(view!=='upcoming')$('filter-season').value='';
const todayParis=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dateFr=d=>d?d.split('-').reverse().join('/'):'';
let attendanceModeSession=null;
const pendingAttendance=new Set();
async function setCourseAttendance(booking,value){
 if(!session||pendingAttendance.has(booking.id)||attendance.get(booking.id)===value)return false;
 const access=accessRevision;
 pendingAttendance.add(booking.id);
 rosterWrites++;rosterRevision++;scopeVersion=null;
 try{
  const table=supa.from('km16_course_attendance');
  if(value===undefined){
   const {error}=await table.delete().eq('booking_id',booking.id);
   if(error)throw error;
   const {data,error:checkError}=await supa.from('km16_course_attendance').select('booking_id').eq('booking_id',booking.id);
   if(checkError)throw checkError;
   if(data?.length)throw Error('La présence existe toujours dans la base');
   if(access!==accessRevision)return false;
   attendance.delete(booking.id);
  }else{
   const {data:{user}}=await supa.auth.getUser();
   if(!user||access!==accessRevision)throw Error('Session expirée');
   const {error}=await table.upsert({booking_id:booking.id,present:value,recorded_by:user.id,recorded_at:new Date().toISOString()},{onConflict:'booking_id'});
   if(error)throw error;
   const {data,error:checkError}=await supa.from('km16_course_attendance').select('present').eq('booking_id',booking.id).maybeSingle();
   if(checkError)throw checkError;
   if(!data||data.present!==value)throw Error('La présence n’a pas été confirmée dans la base');
   if(access!==accessRevision)return false;
   attendance.set(booking.id,value);
  }
  const label=value===undefined?'Pointage retiré':value?'Présence enregistrée':'Absence enregistrée';
  const message=label+' pour '+booking.first_name+' '+booking.last_name+'.';
  status(message);
  if(attendanceModeSession===booking.session_id)$('km16-attendance-feedback').textContent=message;
  return true;
 }catch(error){
  if(access===accessRevision){
   const message='Pointage impossible : '+error.message;
   status(message,true);
   if(attendanceModeSession===booking.session_id)$('km16-attendance-feedback').textContent=message;
  }
  return false;
 }finally{
  pendingAttendance.delete(booking.id);
  rosterWrites--;rosterRevision++;
 }
}
function renderAttendanceView(focused,entries){
 const view=$('km16-attendance-view');
 const open=Boolean(focused&&attendanceModeSession===focused.id);
 if(!open){
  attendanceModeSession=null;
  $('km16-attendance-list').replaceChildren();
  $('km16-attendance-feedback').textContent='';
 }
 view.hidden=!open;
 $('bookings-panel').hidden=open;
 $('km16-attendance-open').hidden=!focused;
 $('km16-attendance-open').setAttribute('aria-expanded',String(open));
 $('km16-attendance-open').textContent=open?'Retour aux inscriptions':'Ouvrir l’émargement';
 if(!open)return;
 $('km16-attendance-session').textContent=$('session-focus-label').textContent;
 const remaining=entries.filter(entry=>!attendance.has(entry.id)).length;
 $('km16-attendance-count').textContent=entries.length
  ? remaining+' présence(s) à saisir sur '+entries.length
  : 'Aucun inscrit actif à cette séance.';
 const fragment=document.createDocumentFragment();
 for(const entry of [...entries].sort((a,b)=>a.last_name.localeCompare(b.last_name,'fr')||a.first_name.localeCompare(b.first_name,'fr'))){
  const item=document.createElement('fieldset');item.className='km16-attendance-item';
  const name=document.createElement('legend');name.textContent=entry.first_name+' '+entry.last_name;item.append(name);
  for(const [value,label] of [[true,'Présent'],[false,'Absent']]){
   const button=document.createElement('button');
   button.type='button';button.textContent=label;
   button.dataset.booking=entry.id;
   button.dataset.presence=String(value);
   button.setAttribute('aria-pressed',String(attendance.get(entry.id)===value));
   button.disabled=pendingAttendance.has(entry.id);
   button.onclick=async()=>{
    if(attendance.get(entry.id)===value)return;
    for(const control of item.querySelectorAll('button'))control.disabled=true;
    await setCourseAttendance(entry,value);
    render();
    if(attendanceModeSession===entry.session_id){
     const buttons=[...$('km16-attendance-list').querySelectorAll('button')];
     buttons.find(candidate=>candidate.dataset.booking===entry.id&&candidate.dataset.presence===String(value))?.focus({preventScroll:true});
    }
   };
   item.append(button);
  }
  fragment.append(item);
 }
 const active=document.activeElement;
 const list=$('km16-attendance-list');
 const focusWasInList=list.contains(active);
 list.replaceChildren(fragment);
 if(focusWasInList){
  [...list.querySelectorAll('button')].find(button=>
   button.dataset.booking===active.dataset.booking&&button.dataset.presence===active.dataset.presence
  )?.focus({preventScroll:true});
 }
}
function toggleAttendanceView(){
 attendanceModeSession=attendanceModeSession===selectedSessionId?null:selectedSessionId;
 render();
 const target=attendanceModeSession?$('km16-attendance-title'):$('km16-attendance-open');
 target.scrollIntoView({block:'center'});
 target.focus({preventScroll:true});
}
$('km16-attendance-open').onclick=toggleAttendanceView;
$('km16-attendance-close').onclick=toggleAttendanceView;

function render(){
 const byId=new Map(sessions.map(s=>[s.id,s]));
 const today=todayParis();
 $('active').textContent=bookings.filter(b=>b.status==='Inscrit').length;
 $('cancelled').textContent=bookings.filter(b=>b.status==='Annulé').length;
 $('new').textContent=bookings.filter(b=>!b.read_at).length;
 $('sessions').textContent=sessions.filter(s=>s.enabled&&s.session_date>=today).length;
 $('upcoming').textContent=bookings.filter(b=>b.status==='Inscrit'&&byId.get(b.session_id)?.session_date>=today).length;
 $('today-count').textContent=bookings.filter(b=>b.status==='Inscrit'&&byId.get(b.session_id)?.session_date===today).length;
 $('unlinked-count').textContent=bookings.filter(b=>b.status==='Inscrit'&&!memberLinks.has(b.id)&&!externalLinks.has(b.id)).length;
 $('attendance-pending-count').textContent=bookings.filter(b=>b.status==='Inscrit'&&byId.get(b.session_id)?.session_date<today&&!attendance.has(b.id)).length;
 $('course-priority-summary').textContent=$('unlinked-count').textContent+' inscription(s) sans dossier · '+$('attendance-pending-count').textContent+' présence(s) à compléter · '+$('new').textContent+' nouveauté(s) non lue(s).';
 if(!fullLoaded){
  for(const id of ['active','cancelled','new','sessions','upcoming','today-count','unlinked-count','attendance-pending-count'])$(id).textContent='—';
  $('course-priority-summary').textContent='Chargement des compteurs de la vue générale…';
 }
 const selectedCourse=$('filter-course').value;
 const options=[...new Set(sessions.map(s=>s.category+' · '+s.venue))].sort((a,b)=>a.localeCompare(b,'fr'));
 $('filter-course').replaceChildren(new Option('Tous les cours',''));
 options.forEach(x=>$('filter-course').add(new Option(x,x)));
 $('filter-course').value=selectedCourse;
 const search=$('filter-search').value.trim().toLocaleLowerCase('fr-FR');
 const shown=bookings.filter(b=>{
  const s=byId.get(b.session_id);if(!s)return false;
  if(selectedSessionId&&b.session_id!==selectedSessionId)return false;
  if($('filter-trial').value==='trial'&&!b.trial_order_id)return false;
  if(selectedSessionId&&sessionPendingOnly&&(b.status!=='Inscrit'||attendance.has(b.id)))return false;
  if(selectedSessionId&&sessionAbsentOnly&&(b.status!=='Inscrit'||attendance.get(b.id)!==false))return false;
  if(selectedSessionId&&sessionUnlinkedOnly&&(b.status!=='Inscrit'||memberLinks.has(b.id)||externalLinks.has(b.id)))return false;
  if(view==='upcoming'&&(s.session_date<today||b.status!=='Inscrit'))return false;
  if(view==='new'&&b.read_at)return false;
  if(view==='active'&&b.status!=='Inscrit')return false;
  if(view==='cancelled'&&b.status!=='Annulé')return false;
  if(view==='unlinked'&&(b.status!=='Inscrit'||memberLinks.has(b.id)||externalLinks.has(b.id)))return false;
  if(view==='attendance-pending'&&(b.status!=='Inscrit'||s.session_date>=today||attendance.has(b.id)))return false;
  const season=$('filter-season').value;const inSeason=!season||(season==='2026/2027'?s.session_date>='2026-09-07'&&s.session_date<='2027-06-24':season==='2027/2028'?s.session_date>='2027-09-06'&&s.session_date<'2028-09-01':true);
  return inSeason&&(!quickDateRange||(s.session_date>=quickDateRange[0]&&s.session_date<=quickDateRange[1]))&&(!$('filter-date').value||s.session_date===$('filter-date').value)&&
   (!$('filter-course').value||s.category+' · '+s.venue===$('filter-course').value)&&
   (!$('filter-status').value||($('filter-status').value==='new'?!b.read_at:b.status===$('filter-status').value))&&
   (!search||[b.first_name,b.last_name,b.email,b.last_name+' '+b.first_name,b.first_name+' '+b.last_name].join(' ').toLocaleLowerCase('fr-FR').includes(search));
 }).sort((a,b)=>{const x=byId.get(a.session_id),y=byId.get(b.session_id);return x.session_date.localeCompare(y.session_date)||x.start_time.localeCompare(y.start_time)||a.last_name.localeCompare(b.last_name,'fr')});
 const focused=sessions.find(s=>s.id===selectedSessionId);
 $('session-edit').disabled=$('session-cancel').disabled=!focused?.enabled||focused.session_date<today;
 $('session-focus').hidden=!focused;
 syncSessionMail(focused);
 $('session-focus-label').textContent=focused?'Séance sélectionnée : '+dateFr(focused.session_date)+' · '+focused.start_time.slice(0,5)+' · '+focused.category+' · '+focused.venue:'';
 $('results-count').textContent=shown.length+' inscription(s) affichée(s) · '+(view==='upcoming'?'séances à venir':view==='active'?'inscriptions actives':view==='cancelled'?'annulations':view==='new'?'nouveautés à traiter':view==='unlinked'?'inscriptions sans dossier':view==='attendance-pending'?'présences passées à renseigner':'tout l’historique');
 $('print-roster').disabled=!selectedSessionId||!shown.some(b=>b.status==='Inscrit');
 const bulkCandidates=selectedSessionId?bookings.filter(b=>b.session_id===selectedSessionId&&b.status==='Inscrit'&&!attendance.has(b.id)):[];
 $('session-bulk-tools').hidden=!selectedSessionId;
 $('session-bulk-summary').textContent=selectedSessionId?bulkCandidates.length+' présence(s) non renseignée(s) sur '+bookings.filter(b=>b.session_id===selectedSessionId&&b.status==='Inscrit').length+' inscription(s) active(s).':'';
 const sessionActive=selectedSessionId?bookings.filter(b=>b.session_id===selectedSessionId&&b.status==='Inscrit'):[];
 $('session-total').textContent=String(sessionActive.length);
 $('session-present').textContent=String(sessionActive.filter(b=>attendance.get(b.id)===true).length);
 $('session-absent').textContent=String(sessionActive.filter(b=>attendance.get(b.id)===false).length);
 $('session-unrecorded').textContent=String(sessionActive.filter(b=>!attendance.has(b.id)).length);
 renderAttendanceView(focused,sessionActive);
 $('session-unlinked').textContent=String(sessionActive.filter(b=>!memberLinks.has(b.id)).length);
 const recorded=sessionActive.filter(b=>attendance.has(b.id)).length;
 $('session-attendance-progress').textContent=selectedSessionId?'Émargement : '+recorded+' / '+sessionActive.length+' renseigné(s) ('+(sessionActive.length?Math.round(100*recorded/sessionActive.length):100)+' %).':'Sélectionnez une séance.';
 $('session-only-absent').disabled=!selectedSessionId||sessionAbsentOnly;
 $('session-only-pending').disabled=!selectedSessionId||sessionPendingOnly;
 $('session-only-unlinked').disabled=!selectedSessionId||sessionUnlinkedOnly;
 $('session-show-all').disabled=!selectedSessionId||(!sessionPendingOnly&&!sessionUnlinkedOnly);
 $('session-copy-summary').disabled=!selectedSessionId;
 $('session-mark-present').disabled=!bulkCandidates.length||busy;
 $('session-mark-absent').disabled=!bulkCandidates.length||busy;
 $('rows').replaceChildren();
 for(const b of shown){
  const s=byId.get(b.session_id),tr=document.createElement('tr');
  if(!b.read_at)tr.className='new';
  for(const v of [b.read_at?'Lu':'Nouveau',dateFr(s.session_date)+' · '+s.start_time.slice(0,5)+'–'+s.end_time.slice(0,5),s.category+' · '+s.venue,b.first_name+' '+b.last_name,b.email,b.status]){
   const td=document.createElement('td');td.textContent=v;tr.append(td);
  }
  const presence=document.createElement('td');
  if(b.status==='Inscrit'){
   const select=document.createElement('select');select.setAttribute('aria-label','Présence de '+b.first_name+' '+b.last_name);
   for(const [value,label] of [['',b.trial_order_id&&s.session_date>=today?'À venir':'Non renseignée'],['true',b.trial_order_id?'Venu':'Présent'],['false','Absent']])select.add(new Option(label,value));
   select.value=attendance.has(b.id)?String(attendance.get(b.id)):'';
   select.disabled=pendingAttendance.has(b.id);
   select.onchange=async()=>{
    const next=select.value===''?undefined:select.value==='true';
    select.disabled=true;
    await setCourseAttendance(b,next);
    render();
   };
   presence.append(select);
  }else presence.textContent='—';
  tr.append(presence);
  const linkCell=document.createElement('td');const linked=memberLinks.get(b.id)||externalLinks.get(b.id);
  const linkButton=document.createElement('button');linkButton.type='button';linkButton.textContent=linked?'Dossier associé · Modifier':'Associer un dossier';
  linkButton.setAttribute('aria-label','Associer la réservation de '+b.first_name+' '+b.last_name+' à un dossier adhérent');
  linkButton.onclick=()=>openMemberDialog(b,linked);
  linkCell.append(linkButton);tr.append(linkCell);
  const follow=document.createElement('td');const flags=[];if(b.status==='Inscrit'&&!memberLinks.has(b.id))flags.push('Dossier à associer');if(b.status==='Inscrit'&&s.session_date<today&&!attendance.has(b.id))flags.push('Présence à saisir');const label=document.createElement('span');label.className='km16-state '+(flags.length?'pending':'done');label.textContent=flags.length?flags.join(' · '):b.status==='Annulé'?'Annulée':'À jour';follow.append(label);tr.append(follow);
  if(b.trial_order_id){
   const badge=document.createElement('p');badge.textContent='Cours d’essai';follow.prepend(badge);
   if(b.status==='Inscrit'&&attendance.get(b.id)===true){
    const followUp=document.createElement('a');
    followUp.href='./trials.html?dossier='+encodeURIComponent(b.trial_order_id)+'&date='+encodeURIComponent(s.session_date);
    followUp.textContent='Suivi après l’essai';
    follow.append(document.createElement('br'),followUp);
   }
  }
  [...tr.children].forEach((td,i)=>td.dataset.label=['État','Date / horaire','Cours / lieu','Pratiquant','E-mail','Statut','Présence','Fiche adhérent','Suivi'][i]||'');
  $('rows').append(tr);
 }
 if(!shown.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=9;td.textContent='Aucune inscription pour cette sélection';tr.append(td);$('rows').append(tr);}
 if(shown.some(b=>b.status==='Inscrit'))diagnostics.ready('Liste des présences utilisable');
 $('mark-read').disabled=busy||!shown.some(b=>!b.read_at);
 $('mark-read').onclick=async()=>{if(busy)return;const ids=shown.filter(b=>!b.read_at).map(b=>b.id);if(!ids.length)return;$('mark-read').disabled=true;try{await call('admin_read',{ids});await load();}catch(e){status(e.message,true);$('mark-read').disabled=false;}};
 const counts=new Map();
 for(const b of bookings){if(b.status==='Inscrit')counts.set(b.session_id,(counts.get(b.session_id)||0)+1);}
 $('session-rows').replaceChildren();
 const allUpcoming=sessions.filter(s=>s.session_date>=today).sort((a,b)=>a.session_date.localeCompare(b.session_date)||a.start_time.localeCompare(b.start_time));
 const endDate=new Date(today+'T12:00:00Z');endDate.setUTCDate(endDate.getUTCDate()+13);
 const endIso=endDate.toISOString().slice(0,10);
 const upcoming=showAllSessions?allUpcoming:allUpcoming.filter(s=>s.session_date<=endIso);
 $('session-range-info').textContent=showAllSessions?'Toutes les séances à venir · '+upcoming.length:'14 prochains jours · '+upcoming.length+' séance(s)';
 $('toggle-session-range').textContent=showAllSessions?'Afficher les 14 prochains jours':'Afficher toutes les séances à venir';
 for(const s of upcoming){
  const tr=document.createElement('tr');
  for(const v of [dateFr(s.session_date)+' · '+s.start_time.slice(0,5),s.category,s.venue+(s.enabled?'':' · Annulée'),String(counts.get(s.id)||0)]){
   const td=document.createElement('td');td.textContent=v;tr.append(td);
  }
  const actionCell=document.createElement('td');
  const button=document.createElement('button');button.type='button';button.className='session-open';
  button.textContent='Voir les inscrits';
  button.setAttribute('aria-label','Voir les inscrits du '+dateFr(s.session_date)+' '+s.start_time.slice(0,5)+' '+s.category);
  button.onclick=()=>{
    selectedSessionId=s.id;view='all';
    for(const id of ['filter-date','filter-course','filter-status','filter-search','filter-trial'])$(id).value='';
    render();
    $('bookings-panel').scrollIntoView({behavior:'smooth',block:'start'});
  };
  actionCell.append(button);tr.append(actionCell);
  if(s.id===selectedSessionId)tr.classList.add('session-selected');
  $('session-rows').append(tr);
 }
 if(!upcoming.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=5;td.textContent='Aucune séance future';tr.append(td);$('session-rows').append(tr);}
 for(const [id,value] of [['show-new','new'],['show-upcoming','upcoming'],['show-active','active'],['show-cancelled','cancelled'],['show-all','all'],['show-unlinked','unlinked'],['show-attendance-pending','attendance-pending']]){
  $(id).classList.toggle('primary',view===value);$(id).setAttribute('aria-pressed',String(view===value));
 }
 if(fullLoaded&&!busy)syncCourseScope();
}
let pendingReplacementsLoading=false;
async function loadPendingReplacements(){
 if(pendingReplacementsLoading||session?.user?.email?.toLowerCase()!==ADMIN)return;
 const owner=session.user.id,refresh=$('pending-replacements-refresh');
 const feedback=$('pending-replacements-status'),results=$('pending-replacements-results');
 pendingReplacementsLoading=true;refresh.disabled=true;
 try{
  const {data,error}=await supa.rpc('km16_admin_pending_course_replacements');
  if(session?.user?.id!==owner)return;
  if(error)throw error;
  diagnostics.response('Remplacements en attente',data);
  const fragment=document.createDocumentFragment();
  for(const slot of data){
   const entry=document.createElement('li');
   const label=document.createElement('p');
   label.textContent=dateFr(slot.session_date)+' · '+slot.start_time.slice(0,5)+' · '+slot.category+' · '+slot.venue+' · '+slot.waiting+' sans nouveau créneau sur '+slot.total;
   const open=document.createElement('button');
   open.type='button';open.textContent='Voir les remplacements';
   open.onclick=()=>{
    selectedSessionId=slot.session_id;view='all';
    for(const id of ['filter-date','filter-course','filter-status','filter-search','filter-trial'])$(id).value='';
    render();
    if(!sessions.some(course=>course.id===slot.session_id))syncSessionMail({id:slot.session_id,enabled:false});
    $('replacement-tracking').scrollIntoView({block:'start'});
   };
   entry.append(label,open);fragment.append(entry);
  }
  results.replaceChildren(fragment);
  feedback.textContent=data.length
   ? (data.length===50?'Les 50 séances annulées les plus récentes avec des remplacements en attente sont affichées.':'')
   : 'Aucune réservation en attente de remplacement parmi les annulations suivies.';
 }catch{
  if(session?.user?.id===owner)feedback.textContent='Suivi indisponible. Réessayez avec Actualiser les remplacements.';
 }finally{pendingReplacementsLoading=false;refresh.disabled=false;}
}
$('pending-replacements-refresh').onclick=loadPendingReplacements;
let dailyCourseLoading=false;
async function loadDailyCourses(){
 if(dailyCourseLoading||session?.user?.email?.toLowerCase()!==ADMIN)return;
 const owner=session.user.id,refresh=$('course-today-refresh');
 const feedback=$('course-today-status'),results=$('course-today-results');
 const create=(tag,label,parent)=>{
  const node=document.createElement(tag);node.textContent=label;parent.append(node);return node;
 };
 dailyCourseLoading=true;refresh.disabled=true;
 try{
  const {data,error}=await supa.rpc('km16_admin_courses_today_tomorrow');
  if(session?.user?.id!==owner)return;
  if(error)throw error;
  const fragment=document.createDocumentFragment();
  for(const [label,date] of [['Aujourd’hui',data.today],['Demain',data.tomorrow]]){
   const section=create('section','',fragment);
   create('h3',label+' · '+dateFr(date),section);
   const daily=data.sessions.filter(item=>item.display_date===date);
   if(!daily.length)create('p','Aucun cours prévu.',section);
   for(const item of daily){
    const card=create('div','',section);card.className='summary';
    const state=!item.enabled?'Annulé':item.changed?'Modifié':'Prévu';
    create('strong',item.display_time.slice(0,5)+' · '+item.category+' · '+state,card);
    if(item.session_date!==date)create('p',(item.enabled?'Reporté au ':'Dernier créneau le ')+dateFr(item.session_date)+' à '+item.start_time.slice(0,5)+' · '+item.venue,card);
    else{
     create('p',item.start_time.slice(0,5)+'–'+item.end_time.slice(0,5)+' · '+item.venue,card);
     if(item.enabled&&item.previous_date)create('p','Créneau précédent : '+dateFr(item.previous_date)+' à '+item.previous_start.slice(0,5)+' · '+item.previous_venue,card);
    }
    create('p',item.active_count+' réservation(s) active(s)',card);
    if(item.attendance_pending)create('p',item.attendance_pending+' présence(s) à renseigner',card);
    if(item.mail_alerts)create('p',item.mail_alerts+' alerte(s) d’envoi à vérifier',card);
    const button=create('button','Ouvrir la séance',card);
    button.type='button';
    button.onclick=()=>{
     selectedSessionId=item.id;view='all';
     for(const id of ['filter-date','filter-course','filter-status','filter-search','filter-trial'])$(id).value='';
     render();
     if(!sessions.some(course=>course.id===item.id))syncSessionMail(item);
     $(item.mail_alerts?'session-mail-panel':'bookings-panel').scrollIntoView({block:'start'});
    };
   }
  }
  results.replaceChildren(fragment);feedback.textContent='';
  diagnostics.response('Planning du jour et de demain',data);diagnostics.ready('Planning du jour consultable');
 }catch{
  if(session?.user?.id===owner)feedback.textContent='Planning temporairement indisponible. Réessayez avec Actualiser le planning.';
 }finally{dailyCourseLoading=false;refresh.disabled=false;}
}
$('course-today-refresh').onclick=loadDailyCourses;
let alertQueueLoading=false;
async function loadCourseAlertQueue(){
 if(alertQueueLoading||session?.user?.email?.toLowerCase()!==ADMIN)return;
 const accountId=session.user.id;
 const refresh=$('course-alert-refresh');
 const feedback=$('course-alert-status');
 const results=$('course-alert-results');
 alertQueueLoading=true;refresh.disabled=true;
 try{
  const {data,error}=await supa.rpc('km16_admin_course_alert_queue');
  if(session?.user?.id!==accountId)return;
  if(error)throw error;
  diagnostics.response('Alertes de cours',data);
  const fragment=document.createDocumentFragment();
  for(const item of data){
   const card=document.createElement('div');card.className='summary';
   const heading=document.createElement('h3');heading.textContent=item.subject;
   const description=document.createElement('p');
   description.textContent=dateFr(item.session_date)+' · '+item.start_time.slice(0,5)+' · '+item.venue+' · '+item.category;
   const counts=document.createElement('p');
   counts.textContent=item.failed+' échec(s) · '+item.uncertain+' envoi(s) incertain(s) · '+item.delayed+' en attente prolongée';
   const details=document.createElement('button');
   details.type='button';details.textContent='Voir la séance';
   details.onclick=()=>{
    selectedSessionId=item.session_id;view='all';
    for(const id of ['filter-date','filter-course','filter-status','filter-search','filter-trial'])$(id).value='';
    render();
    if(!sessions.some(s=>s.id===item.session_id))syncSessionMail({id:item.session_id});
    $('session-mail-panel').scrollIntoView({block:'start'});
   };
   card.append(heading,description,counts,details);
   if(item.failed||item.uncertain){
    const acknowledge=document.createElement('button');
    acknowledge.type='button';acknowledge.textContent='Marquer comme vérifié';
    acknowledge.onclick=async()=>{
     acknowledge.disabled=true;
     try{
      const {error}=await supa.rpc('km16_admin_review_course_alert',{p_session:item.session_id,p_created_at:item.created_at,p_subject:item.subject});
      if(error)throw error;
      await loadCourseAlertQueue();
     }catch{feedback.textContent='Impossible de marquer cette alerte comme vérifiée.';}
     finally{acknowledge.disabled=false;}
    };
    card.append(acknowledge);
   }
   fragment.append(card);
  }
  results.replaceChildren(fragment);
  feedback.textContent=data.length
   ? (data.length===50?'Les 50 changements les plus récents sont affichés.':data.length+' changement(s) à vérifier.')
   : 'Aucune alerte à traiter.';
 }catch{
  if(session?.user?.id===accountId)feedback.textContent='Suivi des alertes indisponible. Réessayez avec Actualiser les alertes.';
 }finally{alertQueueLoading=false;refresh.disabled=false;}
}
$('course-alert-refresh').onclick=loadCourseAlertQueue;
let mailSession=null,mailRequest=0,mailCancelled=false;
function syncSessionMail(focused){
 const panel=$('session-mail-panel');
 panel.hidden=!focused;
 if(mailSession===focused?.id&&mailCancelled===(focused?.enabled===false))return;
 mailSession=focused?.id;mailCancelled=focused?.enabled===false;
 $('replacement-tracking').hidden=true;$('replacement-status').textContent='';$('replacement-destinations').replaceChildren();
 mailRequest++;
 $('session-mail-results').replaceChildren();
 $('session-mail-status').textContent='';
 if(mailSession)void loadSessionMail();
}
async function loadReplacements(id,revision){
 const panel=$('replacement-tracking'),feedback=$('replacement-status'),list=$('replacement-destinations');
 panel.hidden=false;
 if(!feedback.textContent)feedback.textContent='Chargement des remplacements…';
 try{
  const {data,error}=await supa.rpc('km16_admin_course_replacements',{p_session:id});
  if(revision!==mailRequest)return;
  if(error)throw error;
  list.replaceChildren();
  if(!data){feedback.textContent='Le suivi détaillé commence avec les nouvelles annulations.';return;}
  feedback.textContent=data.total+' réservation(s) au moment de l’annulation · '+data.moved+' déplacée(s) · '+data.waiting+' sans nouveau créneau · '+data.withdrawn+' retirée(s).';
  for(const slot of data.destinations){
   const item=document.createElement('li');
   item.textContent=dateFr(slot.session_date)+' · '+slot.start_time.slice(0,5)+' · '+slot.venue+' · '+slot.reservations+' réservation(s)';
   list.append(item);
  }
 }catch{
  if(revision===mailRequest){list.replaceChildren();feedback.textContent='Suivi des remplacements indisponible. Réessayez en actualisant les envois.';}
 }
}
async function loadSessionMail(){
 if(!mailSession||!session)return;
 const request=++mailRequest;
 if(mailCancelled)void loadReplacements(mailSession,request);
 const trigger=$('session-mail-refresh');
 const statusNode=$('session-mail-status');
 const target=$('session-mail-results');
 trigger.disabled=true;
 statusNode.textContent='Chargement des envois…';
 try{
  const {data,error}=await supa.rpc('km16_admin_course_mail_summary',{p_session:mailSession});
  if(request!==mailRequest)return;
  if(error)throw error;
  diagnostics.response('Envois de la séance',data);
  target.replaceChildren();
  statusNode.textContent=data.length?'20 changements les plus récents au maximum. « Accepté » indique la prise en charge par la messagerie.':'Aucun e-mail de changement enregistré pour cette séance.';
  if(!data.length)return;
  const table=document.createElement('table');
  const heading=table.createTHead().insertRow();
  for(const title of ['Changement','Destinataires','En attente','Acceptés','Échecs','À vérifier']){
   const th=document.createElement('th');th.scope='col';th.textContent=title;heading.append(th);
  }
  const body=table.createTBody();
  for(const entry of data){
   const row=body.insertRow();
   for(const value of [new Date(entry.created_at).toLocaleString('fr-FR',{timeZone:'Europe/Paris'})+' · '+entry.subject,entry.total,entry.pending,entry.accepted,entry.failed,entry.uncertain])row.insertCell().textContent=value;
  }
  target.append(table);
 }catch{
  if(request===mailRequest)statusNode.textContent='Suivi des e-mails indisponible. Réessayez avec Actualiser les envois.';
 }finally{
  if(request===mailRequest)trigger.disabled=false;
 }
}
$('session-mail-refresh').onclick=loadSessionMail;
function courseScope(){
 const id=selectedSessionId,date=id?null:($('filter-date').value||todayParis());
 return {id,date,key:id?'session:'+id:'date:'+date};
}
function syncCourseScope(){
 const scope=courseScope();
 if(scope.key===activeScopeKey)return;
 activeScopeKey=scope.key;
 scopeVersion=null;
 if(!selectedSessionId&&!$('filter-date').value&&Date.now()-lastFullRefresh>=globalRefreshMs)void load();
 else void refreshCourseScope(scope);
}
function applyCourseScope(data,{id,date}){
 const scopedIds=new Set(sessions.filter(s=>id?s.id===id:s.session_date===date).map(s=>s.id));
 for(const course of data.sessions)scopedIds.add(course.id);
 for(const booking of bookings){
  if(scopedIds.has(booking.session_id)){
   attendance.delete(booking.id);memberLinks.delete(booking.id);externalLinks.delete(booking.id);
  }
 }
 sessions=[...sessions.filter(s=>!scopedIds.has(s.id)),...data.sessions];
 bookings=bookings.filter(b=>!scopedIds.has(b.session_id));
 for(const row of data.bookings){
  const {present,membership_order_id,external_id,season_id,...booking}=row;
  bookings.push(booking);
  if(typeof present==='boolean')attendance.set(row.id,present);
  if(membership_order_id)memberLinks.set(row.id,membership_order_id);
  if(external_id)externalLinks.set(row.id,'external:'+external_id+':'+season_id);
 }
}
async function refreshCourseScope(scope=courseScope()){
 if(busy||rosterWrites||changeSaving||!session||scopeRequest?.key===scope.key)return;
 const request={key:scope.key,access:accessRevision,roster:rosterRevision};
 scopeRequest=request;
 try{
  const {data,error}=await supa.rpc('km16_admin_course_scope',{
   p_date:scope.date,p_session_id:scope.id,p_previous_version:scope.key===activeScopeKey?scopeVersion:null
  }).abortSignal(AbortSignal.timeout(5000));
  if(scopeRequest!==request||request.access!==accessRevision||request.roster!==rosterRevision||courseScope().key!==scope.key||busy)return;
  if(error)throw error;
  if(typeof data?.version!=='string'||typeof data.unchanged!=='boolean')throw Error('Réponse de la séance invalide');
  diagnostics.response('Vue ciblée',data);
  if(!data.unchanged){
   if(!Array.isArray(data.sessions)||!Array.isArray(data.bookings))throw Error('Réponse de la séance invalide');
   applyCourseScope(data,scope);
   activeScopeKey=scope.key;scopeVersion=data.version;
   render();
  }
  $('updated').textContent='Vue ciblée vérifiée à '+new Date().toLocaleTimeString('fr-FR')+' · Vue générale actualisée séparément';
 }catch(e){
  if(scopeRequest===request&&request.access===accessRevision&&courseScope().key===scope.key)status('Actualisation ciblée indisponible : '+e.message,true);
 }finally{if(scopeRequest===request)scopeRequest=null;}
}
async function load({initial=false}={}){
 if(busy||rosterWrites||!session)return;
 busy=true;$('course-refresh-all').disabled=true;
 const access=accessRevision,revision=++rosterRevision;
 try{
  const data=await call('admin_list');
  const results=await Promise.all([
   supa.from('km16_course_attendance').select('booking_id,present'),
   supa.from('km16_booking_member_links').select('booking_id,membership_order_id'),
   supa.from('km16_booking_external_links').select('booking_id,external_id,season_id')
  ]);
  if(access!==accessRevision||revision!==rosterRevision||rosterWrites)return;
  for(const result of results)if(result.error)throw result.error;
  const [attendanceRows,linkRows,externalRows]=results.map(result=>result.data||[]);
  diagnostics.response('Vue générale · réservations et séances',data);
  for(const rows of [attendanceRows,linkRows,externalRows])diagnostics.response('Vue générale · suivi des réservations',rows);
  bookings=data.bookings;sessions=data.sessions;
  attendance=new Map(attendanceRows.map(row=>[row.booking_id,row.present]));
  memberLinks=new Map(linkRows.map(row=>[row.booking_id,row.membership_order_id]));
  externalLinks=new Map(externalRows.map(row=>[row.booking_id,'external:'+row.external_id+':'+row.season_id]));
  fullLoaded=true;scopeVersion=null;lastFullRefresh=Date.now();
  $('updated').textContent='Vue générale mise à jour à '+new Date().toLocaleTimeString('fr-FR');
  status('');
 }catch(e){if(access===accessRevision)status(e.message,true);}
 finally{
  if(access===accessRevision){
   busy=false;$('course-refresh-all').disabled=false;render();void loadCourseAlertQueue();if(!initial)void loadDailyCourses();void loadPendingReplacements();
  }
 }
}
const consoleMfa=supa ? createConsoleMfa(supa.auth, $('workspace')) : null;
let mfaRequest=0;
let mfaPending=false;
async function consoleAdmin(s){
 const request=++mfaRequest;
 const admin=s?.user?.email?.toLowerCase()==='alexandre.marchat@gmail.com';
 mfaPending=false;
 if(!admin){consoleMfa?.reset();return false;}
 const verified=await hasConsoleMfa(supa.auth,s);
 if(request!==mfaRequest)return null;
 mfaPending=!verified;
 if(verified)consoleMfa.reset();
 else consoleMfa.show();
 return verified;
}
async function authState(s){
 const admin=await consoleAdmin(s);
 if(admin===null)return;
 if(admin&&session?.user.id===s.user.id){session=s;return;}
 accessRevision++;rosterRevision++;
 busy=false;fullLoaded=false;lastFullRefresh=0;activeScopeKey='';scopeVersion=null;scopeRequest=null;
 session=admin?s:null;
 bookings=[];sessions=[];attendance.clear();memberLinks.clear();externalLinks.clear();
 selectedSessionId=null;attendanceModeSession=null;renderAttendanceView(null,[]);
 $('course-refresh-all').disabled=false;
 syncSessionMail(null);
 diagnostics.reset();
 $('login').hidden=!!s;$('workspace').hidden=!admin;$('identity').textContent=admin?s.user.email:'';
 if(!admin){
  $('rows').replaceChildren();$('session-rows').replaceChildren();$('course-today-results').replaceChildren();
  if(memberDialog.open)memberDialog.close();
  if(s&&!mfaPending)$('global-status').textContent='Accès réservé à l’administrateur KM16';
  return;
 }
 void loadDailyCourses();
 const access=accessRevision;
 await refreshCourseScope();
 if(access===accessRevision)await load({initial:true});
}
$('login-form').onsubmit=async e=>{e.preventDefault();try{const {error}=await supa.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});if(error)throw error;}catch(e){$('global-status').textContent=e.message}finally{$('password').value=''}};
$('logout').onclick=()=>supa.auth.signOut();
$('course-refresh-all').onclick=()=>void load();
for(const id of ['filter-season','filter-date','filter-course','filter-status'])$(id).onchange=render;
$('filter-search').oninput=render;
for(const [id,value] of [['show-new','new'],['show-upcoming','upcoming'],['show-active','active'],['show-cancelled','cancelled'],['show-all','all'],['show-unlinked','unlinked'],['show-attendance-pending','attendance-pending']])$(id).onclick=()=>{view=value;selectedSessionId=null;render();};
$('clear-session-focus').onclick=()=>{selectedSessionId=null;sessionPendingOnly=false;sessionUnlinkedOnly=false;view='upcoming';render();};
async function bulkAttendance(present){
 if(!selectedSessionId||busy)return;
 const selected=sessions.find(s=>s.id===selectedSessionId);if(!selected)return;
 if(selected.session_date>todayParis()){status('Le pointage collectif est réservé aux séances du jour ou passées.',true);return;}
 const pending=bookings.filter(b=>b.session_id===selectedSessionId&&b.status==='Inscrit'&&!attendance.has(b.id));if(!pending.length)return;
 const label=present?'Présent':'Absent';if(!confirm('Confirmer « '+label+' » pour '+pending.length+' inscription(s) non renseignée(s) du '+dateFr(selected.session_date)+' ? Les présences déjà saisies seront conservées.'))return;
 $('session-mark-present').disabled=true;$('session-mark-absent').disabled=true;
 rosterWrites++;rosterRevision++;scopeVersion=null;
 let retry=false;
 try{const {data:{user}}=await supa.auth.getUser();if(!user)throw Error('Session expirée');
  const rows=pending.map(b=>({booking_id:b.id,present,recorded_by:user.id,recorded_at:new Date().toISOString()}));
  const {error}=await supa.from('km16_course_attendance').upsert(rows,{onConflict:'booking_id',ignoreDuplicates:true});if(error)throw error;
  const check=await supa.from('km16_course_attendance').select('booking_id,present').in('booking_id',pending.map(b=>b.id));if(check.error)throw check.error;
  for(const entry of check.data||[])attendance.set(entry.booking_id,entry.present);
  const confirmed=(check.data||[]).filter(x=>x.present===present).length;
  status(confirmed+' présence(s) confirmée(s) dans la base : '+label+(confirmed<pending.length?' · Certaines étaient déjà renseignées ou ont été modifiées entre-temps.':''));render();
 }catch(e){status('Pointage collectif impossible : '+e.message,true);retry=true;}
 finally{rosterWrites--;rosterRevision++;}
 if(retry)await load();
}
$('session-only-absent').onclick=()=>{sessionAbsentOnly=true;sessionPendingOnly=false;sessionUnlinkedOnly=false;view='all';$('filter-date').value='';quickDateRange=null;render();};
$('session-only-pending').onclick=()=>{sessionAbsentOnly=false;sessionUnlinkedOnly=false;sessionPendingOnly=true;view='all';$('filter-date').value='';quickDateRange=null;render();};
$('session-only-unlinked').onclick=()=>{sessionAbsentOnly=false;sessionPendingOnly=false;sessionUnlinkedOnly=true;view='all';$('filter-date').value='';quickDateRange=null;render();};
$('session-show-all').onclick=()=>{sessionPendingOnly=false;sessionUnlinkedOnly=false;sessionAbsentOnly=false;view='all';$('filter-date').value='';quickDateRange=null;render();};
$('session-copy-summary').onclick=async()=>{const selected=sessions.find(s=>s.id===selectedSessionId);if(!selected)return;const active=bookings.filter(b=>b.session_id===selected.id&&b.status==='Inscrit');const lines=['KM16 · Bilan de séance',dateFr(selected.session_date)+' · '+selected.start_time.slice(0,5)+' · '+selected.category+' · '+selected.venue,'Inscrits : '+active.length,'Présents : '+active.filter(b=>attendance.get(b.id)===true).length,'Absents : '+active.filter(b=>attendance.get(b.id)===false).length,'Présences à renseigner : '+active.filter(b=>!attendance.has(b.id)).length,'Dossiers à associer : '+active.filter(b=>!memberLinks.has(b.id)).length];try{await navigator.clipboard.writeText(lines.join('\n'));status('Bilan de séance copié.');}catch(e){status('Copie impossible : '+e.message,true);}};
$('session-mark-present').onclick=()=>bulkAttendance(true);
$('session-mark-absent').onclick=()=>bulkAttendance(false);
$('print-roster').onclick=()=>{
 const selected=sessions.find(s=>s.id===selectedSessionId);if(!selected)return;
 const participants=bookings.filter(b=>b.session_id===selected.id&&b.status==='Inscrit').sort((a,b)=>(a.last_name||'').localeCompare(b.last_name||'','fr'));
 const w=window.open('','_blank','width=900,height=700');if(!w){status('Autorisez les fenêtres surgissantes pour imprimer la liste.',true);return;}
 w.opener=null;const d=w.document;d.title='KM16 · Émargement '+dateFr(selected.session_date);const style=d.createElement('style');style.textContent='body{font:15px system-ui,sans-serif;margin:30px;color:#222}h1{font-size:24px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #888;padding:12px;text-align:left}th:last-child,td:last-child{width:120px}p{margin:8px 0 22px}';d.head.append(style);
 const h=d.createElement('h1');h.textContent='KM16 · Liste d’émargement';d.body.append(h);
 const info=d.createElement('p');info.textContent=[dateFr(selected.session_date),selected.start_time?.slice(0,5)+'–'+selected.end_time?.slice(0,5),selected.category,selected.venue].join(' · ');d.body.append(info);
 const count=d.createElement('p');count.textContent=participants.length+' inscrit(s) actif(s) · Présence à cocher sur papier';d.body.append(count);
 const table=d.createElement('table');const head=d.createElement('tr');for(const label of ['N°','Nom','Prénom','Présent(e)']){const th=d.createElement('th');th.textContent=label;head.append(th);}table.append(head);
 participants.forEach((b,i)=>{const tr=d.createElement('tr');for(const v of [String(i+1),b.last_name||'',b.first_name||'','☐']){const td=d.createElement('td');td.textContent=v;tr.append(td);}table.append(tr);});d.body.append(table);d.close();w.focus();w.print();
};
const plusDays=(n)=>{const d=new Date(todayParis()+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
$('filter-today').onclick=()=>{selectedSessionId=null;quickDateRange=null;$('filter-date').value=todayParis();view='upcoming';render();};
$('filter-tomorrow').onclick=()=>{selectedSessionId=null;quickDateRange=null;$('filter-date').value=plusDays(1);view='upcoming';render();};
$('filter-next-seven').onclick=()=>{selectedSessionId=null;$('filter-date').value='';quickDateRange=[todayParis(),plusDays(6)];view='upcoming';render();};
$('filter-trial').addEventListener('change',render);
$('filter-date').addEventListener('change',()=>{quickDateRange=null;render();});
$('reset').onclick=()=>{selectedSessionId=null;sessionPendingOnly=false;sessionUnlinkedOnly=false;sessionAbsentOnly=false;quickDateRange=null;for(const id of ['filter-date','filter-course','filter-status','filter-search','filter-trial'])$(id).value='';view='upcoming';render()};
function showCoursePriority(which){selectedSessionId=null;sessionPendingOnly=false;sessionUnlinkedOnly=false;quickDateRange=null;for(const id of ['filter-date','filter-course','filter-status','filter-search','filter-trial'])$(id).value='';$('filter-season').value='';view=which;render();$('results-count').scrollIntoView({behavior:'smooth',block:'start'});}
$('course-action-unlinked').onclick=()=>showCoursePriority('unlinked');
$('course-action-attendance').onclick=()=>showCoursePriority('attendance-pending');
$('course-action-new').onclick=()=>showCoursePriority('new');
$('refresh').onclick=load;
$('toggle-session-range').onclick=()=>{showAllSessions=!showAllSessions;render();};
let editingSession=null;
function endSessionEdit(){
 editingSession=null;$('session-form').reset();$('session-category').readOnly=false;
 $('session-submit').textContent='Ajouter la séance';$('session-exit-edit').hidden=true;
}
$('session-exit-edit').onclick=endSessionEdit;
$('session-edit').onclick=()=>{
 const course=sessions.find(s=>s.id===selectedSessionId);
 if(!course?.enabled)return;
 editingSession=course.id;
 for(const [id,value] of [['session-date',course.session_date],['session-category',course.category],['session-start',course.start_time.slice(0,5)],['session-end',course.end_time.slice(0,5)],['session-venue',course.venue]])$(id).value=value;
 $('session-category').readOnly=true;
 $('session-submit').textContent='Voir l’aperçu du changement';$('session-exit-edit').hidden=false;
 $('session-date').focus();
};
const changeDialog=$('course-change-preview');
let previewRevision=0,changeSaving=false;
changeDialog.addEventListener('cancel',event=>{if(changeSaving)event.preventDefault();});
changeDialog.addEventListener('close',()=>{previewRevision++;});
$('course-change-close').onclick=()=>{if(!changeSaving)changeDialog.close();};
async function previewCourseChange(args){
 const revision=++previewRevision;
 const details=$('course-change-details'),feedback=$('course-change-status');
 const confirm=$('course-change-confirm'),close=$('course-change-close');
 function write(tag,value){
  const node=document.createElement(tag);node.textContent=value;details.append(node);return node;
 }
 details.replaceChildren();confirm.hidden=true;
 feedback.textContent='Calcul de l’impact…';
 if(!changeDialog.open)changeDialog.showModal();
 try{
  const {data,error}=await supa.rpc('km16_admin_course_change',args);
  if(error)throw error;
  if(revision!==previewRevision||!changeDialog.open)return;
  write('p','Créneau actuel : '+data.old_label);
  write('p','Changement prévu : '+data.new_label);
  write('p',data.bookings+' inscription(s) active(s) · '+data.recipients+' adresse(s) à prévenir.');
  feedback.textContent='';
  if(!data.changed){feedback.textContent='Aucun changement à enregistrer.';return;}
  if(data.body){
   write('h3',data.subject);
   const body=write('pre',data.body);body.style.whiteSpace='pre-wrap';body.style.overflowWrap='anywhere';
   if(data.direct_count>0)write('p',data.direct_count+' destinataire(s) recevront un lien de remplacement personnalisé.');
   if(data.direct_body){
    const variant=write('details','');
    const title=document.createElement('summary');title.textContent='Voir la version avec lien personnalisé';variant.append(title);
    const message=document.createElement('pre');message.textContent=data.direct_body;
    message.style.whiteSpace='pre-wrap';message.style.overflowWrap='anywhere';variant.append(message);
   }
  }
  confirm.hidden=false;
  confirm.textContent=args.p_cancel?'Confirmer l’annulation':'Confirmer la modification';
  confirm.onclick=async()=>{
   if(changeSaving)return;
   changeSaving=true;confirm.disabled=true;close.disabled=true;
   try{
    const result=await supa.rpc('km16_admin_course_change',{...args,p_confirmation:data.confirmation});
    if(result.error)throw result.error;
    changeDialog.close();
    endSessionEdit();
    await load();
    status('Changement enregistré. '+result.data.recipients+' e-mail(s) mis en file.');
    void loadSessionMail();
   }catch(error){
    feedback.textContent=error.message;
    confirm.hidden=true;
   }finally{changeSaving=false;confirm.disabled=false;close.disabled=false;}
  };
 }catch(error){if(revision===previewRevision&&changeDialog.open)feedback.textContent=error.message;}
}
$('session-cancel').onclick=()=>{
 const course=sessions.find(s=>s.id===selectedSessionId);
 if(course?.enabled)void previewCourseChange({p_session:course.id,p_cancel:true});
};
$('session-form').onsubmit=async e=>{
 e.preventDefault();
 const date=$('session-date').value,category=$('session-category').value.trim(),start=$('session-start').value,end=$('session-end').value,venue=$('session-venue').value.trim();
 const editing=editingSession;
 if(editing){
  await previewCourseChange({p_session:editing,p_date:date,p_start:start,p_end:end,p_venue:venue});
  return;
 }
 $('session-submit').disabled=true;
 try{
  const values={session_date:date,start_time:start,end_time:end,venue};
  await call('admin_session',{...values,course_key:JSON.stringify([category,start,end,venue]),category});
  endSessionEdit();await load();status('Séance ajoutée.');
 }catch(error){status(error.message,true);}
 finally{$('session-submit').disabled=false;}
};
supa.auth.onAuthStateChange((_event,s)=>{setTimeout(()=>authState(s),0)});
const {data}=await supa.auth.getSession();await authState(data.session);
setInterval(()=>{
 if(document.hidden||!session||busy||rosterWrites||changeSaving)return;
 const focused=selectedSessionId||$('filter-date').value;
 if(!fullLoaded||(!focused&&Date.now()-lastFullRefresh>=globalRefreshMs))void load();
 else void refreshCourseScope();
 const mailPanel=$('session-mail-panel');
 const bounds=mailPanel.getBoundingClientRect();
 if(selectedSessionId&&!mailPanel.hidden&&bounds.top<innerHeight&&bounds.bottom>0&&!$('session-mail-refresh').disabled)void loadSessionMail();
},30000);
