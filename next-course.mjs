import { courseCategoryLabel } from './course-category-label.mjs?v=ages-5-8';
const get = id => document.getElementById(id);
const profile = get('next-profile');
const categorySelect = get('next-profile-category');
const categoryPrefix = 'category:';
const categories = [...categorySelect.options].filter(option => option.value);
const message = get('next-session');
const book = get('next-book');
const remove = get('next-profile-remove');
const clear = get('next-profile-clear');
const key = 'km16-course-profiles';
const form = get('next-profile-form');
const status = get('next-profile-status');
const table = 'km16_next_course_profiles';
const matchers = {enfants: /^enfants/i, adolescents: /^adolescents/i, adultes: /^adultes.*tous niveaux/i, noire: /préparation noire/i};
const dateFormat = new Intl.DateTimeFormat('fr-FR', {dateStyle:'full', timeZone:'Europe/Paris'});
const clock = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Paris', dateStyle:'short', timeStyle:'medium', hourCycle:'h23'});
let state = {profiles: [], selected: ''};
let sessions;
let unavailable = false;
let account = null;
let ready = false;
let busy = false;
let legacyProfiles = [];
try {
 const saved = JSON.parse(localStorage.getItem(key));
 if (Array.isArray(saved?.profiles)) {
  legacyProfiles = saved.profiles.filter(p => typeof p?.name === 'string' &&
    p.name.trim().length > 0 && p.name.trim().length <= 40 &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(p.id) &&
    Object.hasOwn(matchers, p.category));
 }
} catch {}

async function loadProfiles(active = account) {
 const result = await active.client.from(table).select('id,name,category')
  .eq('owner_id', active.id).order('name').order('id');
 if (result.error) throw result.error;
 if (active !== account) return;
 state.profiles = result.data;
 ready = true;
}

async function changeProfiles(action, success) {
 const active = account;
 if (!active || !ready || busy) return;
 busy = true;
 status.textContent = '';
 render();
 try {
  await action(active);
  if (account !== active) return;
  await loadProfiles(active);
  if (account === active) status.textContent = success;
 } catch {
  if (account === active) status.textContent = 'La modification n’a pas pu être confirmée. Réessayez.';
 } finally {
  if (account === active) {
   busy = false;
   render();
  }
 }
}

window.addEventListener('km16-profile-account-ready', async event => {
 const active = event.detail;
 if (account?.id === active?.id) return;
 account = active;
 ready = false;
 busy = false;
 state.profiles = [];
 if (!state.selected.startsWith(categoryPrefix)) state.selected = '';
 status.textContent = active ? 'Chargement des profils…' : '';
 form.reset();
 render();
 if (!active) return;
 try {
  await loadProfiles(active);
  if (account === active) status.textContent = '';
 } catch {
  if (account === active) status.textContent = 'Les profils sont indisponibles. Actualisez la page pour réessayer.';
 }
 if (account === active) render();
});

function render(){
 profile.replaceChildren(
  new Option('Tous les cours',''),
  ...categories.map(option=>new Option(option.textContent,categoryPrefix+option.value)),
  ...state.profiles.map(p=>new Option(p.name,p.id)),
 );
 profile.value = state.selected;
 if (profile.selectedIndex < 0) profile.value = state.selected = '';
 const selected = state.profiles.find(p=>p.id===state.selected);
 const category = selected?.category ?? state.selected.slice(categoryPrefix.length);
 profile.dataset.category = category;
 const matcher = matchers[category];
 remove.hidden = !selected;
 form.hidden = !ready;
 for (const control of form.elements) control.disabled = busy;
 clear.hidden = legacyProfiles.length === 0;
 book.href = './course-booking.html';
 book.textContent = 'Réserver un cours';
 if(!sessions){
  message.textContent = unavailable ? 'Le prochain cours est indisponible. Consultez le planning ou la page de réservation.' : 'Chargement des séances…';
  return;
 }
 const now = clock.format(new Date()).replace(' ','T');
 const next = sessions.find(s=>s.session_date+'T'+s.start_time.slice(0,5)>now.slice(0,16) && (!matcher || matcher.test(s.category)));
 if(!next){
  message.textContent = matcher
   ? 'Aucune séance ouverte pour cette catégorie dans le calendrier actuel.'
   : 'Aucune séance ouverte dans le calendrier actuel.';
  return;
 }
 message.textContent = dateFormat.format(new Date(next.session_date+'T12:00:00Z'))+' · '+next.start_time.slice(0,5)+'–'+next.end_time.slice(0,5)+' · '+next.venue+' · '+courseCategoryLabel(next.category);
 book.href = './course-booking.html?session='+encodeURIComponent(next.id);
 book.textContent = 'Réserver cette séance';
}
profile.addEventListener('change', () => {
 state.selected = profile.value;
 render();
});

form.addEventListener('submit', event => {
 event.preventDefault();
 const name = get('next-profile-name').value.trim();
 const category = categorySelect.value;
 if (!name || !Object.hasOwn(matchers, category)) return;
 const id = globalThis.crypto.randomUUID();
 void changeProfiles(async active => {
  const {error} = await active.client.from(table).insert({owner_id: active.id, id, name, category});
  if (error) throw error;
  if (account === active) {
   state.selected = id;
   form.reset();
  }
 }, 'Profil enregistré dans votre compte.');
});

remove.addEventListener('click', () => {
 const id = state.selected;
 void changeProfiles(async active => {
  const {error} = await active.client.from(table).delete().eq('owner_id', active.id).eq('id', id);
  if (error) throw error;
  if (account === active) state.selected = '';
 }, 'Profil retiré de votre compte.');
});

clear.addEventListener('click', () => {
 void changeProfiles(async active => {
  const profiles = legacyProfiles.map(({id, name, category}) => ({owner_id: active.id, id, name: name.trim(), category}));
  const {error} = await active.client.from(table).upsert(profiles, {onConflict: 'owner_id,id', ignoreDuplicates: true});
  if (error) throw error;
  try { localStorage.removeItem(key); } catch {}
  legacyProfiles = [];
 }, 'Profils importés dans votre compte.');
});
if(new URLSearchParams(location.search).get('profils')==='1'){
 const settings=get('next-course-profiles');
 settings.open=true;
 settings.querySelector('summary').focus();
}
let loading=false;
async function load(){
 if(loading)return;
 loading=true;
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),12000);
 try{
  const response=await fetch('https://tlfewpbgbwesdriklxzb.supabase.co/functions/v1/km16-course-bookings',{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'sessions'}),signal:controller.signal,
  });
  const data=await response.json();
  if(!response.ok || !Array.isArray(data.sessions))throw Error('Calendrier indisponible');
  sessions=data.sessions;
 }catch{
  sessions=undefined;
  unavailable=true;
 }finally{
  clearTimeout(timeout);
  loading=false;
  render();
 }
}
render();
void load();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void load();});
window.addEventListener('online',()=>void load());
setInterval(()=>{if(!document.hidden)render();},60000);
