import {createCheckoutAccess, verifiedAccount, normalizeEmail, getPendingCheckout, takeOrderLoginReturn, validPersonalCheckoutReturn} from './checkout-account.mjs?v=trial-source-1';
export let profileAccount = null;

(async function () {
  'use strict';
  const BASE = 'https://tlfewpbgbwesdriklxzb.supabase.co';
  const KEY = 'sb_publishable_OGRSgobOGf54jlfmXGmS8g_04Ftvfsn';
  const REDIRECT = 'https://app.km16.fr/';
  const el = id => document.getElementById(id);
  let client, session = null, recovery = false, checkoutAccess, selectedVideo = null;
  let catalog = [], owned = new Set(), generation = 0, playerVideo = null;
  let busy = false, pollCount = 0, paymentTimer, videoLoad;
  const emptyCatalog = el('kv-catalog').innerHTML;
  const paymentReturn = new URLSearchParams(location.search).get('payment');
  function message(text, error = false) {
    el('kv-status').textContent = text;
    el('kv-status').classList.toggle('kv-error', error);
  }
  function clearPlayer() {
    el('kv-player').replaceChildren();
    el('kv-player').hidden = true;
    playerVideo = null;
  }
  function withDeadline(promise) {
    let timer;
    return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('La connexion ne répond pas. Réessayez.')),15000);})]).finally(()=>clearTimeout(timer));
  }
  function syncPurchase() {
    el('kv-purchase').hidden=!selectedVideo || recovery;
    el('kv-purchase-email').readOnly=!!session;
    el('kv-purchase-email').disabled=busy;el('kv-purchase-cancel').disabled=busy;el('kv-checkout-reminder').disabled=busy;
    if(session)el('kv-purchase-email').value=session.user.email.trim();
    const alreadyOwned=selectedVideo && owned.has(selectedVideo.id);
    el('kv-purchase-submit').disabled=busy||recovery||!!alreadyOwned;
    el('kv-purchase-submit').textContent=busy?'Préparation de votre demande…':alreadyOwned?'Déjà dans votre vidéothèque':session?'Continuer vers le paiement':'Valider ma demande';
    if(selectedVideo)el('kv-purchase-summary').textContent=selectedVideo.title+' · '+new Intl.NumberFormat('fr-FR',{style:'currency',currency:selectedVideo.currency}).format(selectedVideo.price_cents/100);
  }
  function chooseVideo(video,focus=true) {
    if(selectedVideo?.id!==video.id)el('kv-checkout-reminder').checked=false;
    selectedVideo=video;syncPurchase();
    if(focus){el('kv-purchase').scrollIntoView({behavior:'smooth',block:'start'});if(!session)el('kv-purchase-email').focus({preventScroll:true});}
  }
  function account(next) {
    const previous=session;session=verifiedAccount(next);
    profileAccount = session ? { client, id: session.user.id } : null;
    if (previous?.user.id !== session?.user.id) window.dispatchEvent(new Event('km16-profile-account-change'));
    if(previous&&!session){void checkoutAccess?.clear();el('kv-purchase-email').value='';el('kv-checkout-reminder').checked=false;}
    if(previous&&session&&previous.user.id!==session.user.id)el('kv-checkout-reminder').checked=false;
    const previousEmail=normalizeEmail(el('kv-purchase-email').value);
    if(session&&previousEmail&&previousEmail!==normalizeEmail(session.user.email)){void checkoutAccess?.clear();el('kv-checkout-reminder').checked=false;message('Vous êtes connecté avec '+session.user.email+'. Vérifiez cette adresse avant de valider votre achat.');}
    if(previous?.user.id!==session?.user.id){generation++;owned=new Set();clearPlayer();}
    el('kv-guest').hidden = !!session || recovery;
    el('kv-member').hidden = !session || recovery;
    el('kv-reset').hidden = !session || !recovery;
    el('kv-user-email').textContent = session?.user?.email || '';
    checkoutAccess?.sync(session);syncPurchase();render();
  }
  function render() {
    if (!catalog.length) { el('kv-catalog').innerHTML = emptyCatalog; return; }
    el('kv-catalog').replaceChildren();
    catalog.forEach(video => {
      const card = document.createElement('article'); card.className = 'card kv-video';
      const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = owned.has(video.id) ? 'Dans ma vidéothèque' : 'Vidéo pédagogique KM16';
      const title = document.createElement('h3'); title.textContent = video.title;
      const description = document.createElement('p'); description.textContent = video.description;
      const price = document.createElement('p'); price.className = 'kv-price';
      price.textContent = new Intl.NumberFormat('fr-FR', {style:'currency',currency:video.currency}).format(video.price_cents / 100) + ' · achat unique';
      const button = document.createElement('button'); button.className = 'cta'; button.type = 'button';
      const has = owned.has(video.id);
      button.textContent = has ? 'Regarder la vidéo ▷' : 'Choisir cette vidéo →';
      button.disabled = busy || recovery;
      button.addEventListener('click', () => {
        if (has) watch(video);
        else chooseVideo(video);
      });
      card.append(tag, title, description, price, button);
      el('kv-catalog').append(card);
    });
  }
  async function refresh(silent = false) {
    const current = ++generation, userId = session?.user.id;
    try {
      const {data: videos, error} = await client.from('km16_videos').select('id,title,description,price_cents,currency').eq('published',true).order('title');
      if (error) throw error;
      let purchases = [];
      if (userId) {
        const result = await client.from('km16_purchases').select('video_id').eq('user_id',userId).eq('status','paid');
        if (result.error) throw result.error;
        purchases = result.data;
      }
      if (current !== generation) return;
      catalog = videos; owned = new Set(purchases.map(p => p.video_id));
      if(selectedVideo){selectedVideo=catalog.find(v=>v.id===selectedVideo.id)||null;syncPurchase();}
      if (playerVideo && !owned.has(playerVideo)) clearPlayer();
      render();
      if (!silent) {
        if (!catalog.length) message('Les ventes ne sont pas encore ouvertes. Revenez prochainement.');
        else if (paymentReturn === 'success' && !owned.size) message('Retour du paiement : confirmation en cours. Actualisez vos achats dans quelques instants.');
        else message(userId ? (owned.size ? 'Vos vidéos achetées sont disponibles.' : 'Vous êtes connecté. Choisissez votre vidéo.') : 'Choisissez une vidéo. Votre compte sera créé automatiquement lors de votre demande.');
      }
      if (paymentReturn === 'success' && owned.size) {
        clearTimeout(paymentTimer);
        message('Votre achat est disponible dans votre vidéothèque.');
      }
    } catch {
      if (current !== generation) return;
      owned = new Set(); clearPlayer(); render();
      message('Impossible de vérifier la vidéothèque. Vérifiez votre connexion puis actualisez vos achats.', true);
    }
  }
  async function checkout(video) {
    if(busy||recovery||!video||!el('kv-purchase-form').reportValidity())return;
    const submittedEmail=normalizeEmail(el('kv-purchase-email').value);
    const reminderOptIn=el('kv-checkout-reminder').checked;
    const reminderAccountId=session?.user?.id||null;
    busy=true;syncPurchase();render();message('Préparation de votre demande…');
    try {
      const verified=await checkoutAccess.ensure();
      if(!verified){message('Confirmez votre e-mail avec le lien reçu, puis reprenez votre achat. Votre vidéo est conservée.');return;}
      const expectedAccount={id:verified.user.id,email:normalizeEmail(verified.user.email)};
      if(expectedAccount.email!==submittedEmail)throw Error('Votre connexion a changé. Vérifiez votre adresse avant de continuer.');
      const {data,error}=await withDeadline(client.auth.getSession());
      if(error||!verifiedAccount(data?.session)||data.session.user.id!==expectedAccount.id||normalizeEmail(data.session.user.email)!==expectedAccount.email)throw Error('Votre connexion a changé. Vérifiez votre adresse avant de continuer.');
      const currentVideo=catalog.find(v=>v.id===video.id);
      if(!currentVideo)throw Error('Cette vidéo n’est plus disponible. Choisissez une autre vidéo.');
      if(owned.has(video.id)){message('Cette vidéo est déjà disponible dans votre vidéothèque.');return;}
      const response=await fetch(BASE+'/functions/v1/km16-create-checkout',{
        method:'POST',headers:{'Content-Type':'application/json',apikey:KEY,Authorization:'Bearer '+data.session.access_token},
        body:JSON.stringify({video_id:video.id,reminder_opt_in:reminderOptIn&&el('kv-checkout-reminder').checked&&(!reminderAccountId||reminderAccountId===expectedAccount.id)})
      });
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'Le paiement est indisponible. Réessayez plus tard.');
      const url=new URL(result.url);
      if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com')throw Error('Adresse de paiement non reconnue.');
      const latest=await withDeadline(client.auth.getSession());const active=verifiedAccount(latest.data?.session);
      if(latest.error||!active||active.user.id!==expectedAccount.id||normalizeEmail(active.user.email)!==expectedAccount.email)throw Error('Votre connexion a changé. Reconnectez-vous avec l’adresse de cet achat avant de continuer.');
      await checkoutAccess.clear();location.assign(url.href);
    }catch(error){message(error.message||'Le paiement est indisponible.',true);}
    finally{busy=false;syncPurchase();render();}
  }
  async function watch(video) {
    clearPlayer();
    const current = generation, userId = session?.user.id;
    message('Vérification de votre accès…');
    try {
      const {data, error} = await client.from('km16_video_assets').select('vimeo_id,start_seconds').eq('video_id',video.id).maybeSingle();
      if (current !== generation || userId !== session?.user.id) return;
      if (error || !data || !/^\d+$/.test(data.vimeo_id)) throw new Error('Accès non confirmé. Actualisez vos achats ou contactez KM16.');
      const heading = document.createElement('h3'); heading.textContent = video.title;
      const close = document.createElement('button'); close.type='button'; close.className='kv-link'; close.textContent='Fermer la vidéo'; close.onclick=clearPlayer;
      const frame = document.createElement('iframe'); frame.title=video.title;
      frame.src='https://player.vimeo.com/video/' + data.vimeo_id + '?dnt=1&autopause=1#t=' + Math.max(0,Number(data.start_seconds)||0) + 's';
      frame.allow='fullscreen; picture-in-picture; encrypted-media'; frame.allowFullscreen=true;
      frame.referrerPolicy='strict-origin-when-cross-origin';
      el('kv-player').append(heading,close,frame); el('kv-player').hidden=false; playerVideo=video.id;
      el('kv-player').scrollIntoView({behavior:'smooth',block:'start'}); message('Bonne séance avec KM16.');
    } catch (error) { message(error.message || 'Lecture indisponible.',true); }
  }
  function authError(error) {
    if (error?.status === 429) return 'Trop de tentatives. Patientez quelques minutes avant de réessayer.';
    if (error?.code === 'email_not_confirmed') return 'Confirmez votre adresse avec le lien reçu par e-mail, puis reconnectez-vous.';
    if (error?.code === 'invalid_credentials') return 'Adresse e-mail ou mot de passe incorrect.';
    return 'La demande n’a pas abouti. Vérifiez vos informations et votre connexion, puis réessayez.';
  }
  try {
    await new Promise((resolve,reject) => {
      const script=document.createElement('script');
      script.integrity='sha384-7i/4BYWz4Mn+lJfg2HWfEPfZQ7tmFKF3CTSKlXBpxWjNlLjcg+T6smpHG4gLmU1u'; script.crossOrigin='anonymous';
      script.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2';
      script.onload=resolve; script.onerror=reject; document.head.append(script);
    });
    client = window.supabase.createClient(BASE,KEY,{auth:{flowType:'implicit',detectSessionInUrl:false,storageKey:'km16-video-auth'}});
    checkoutAccess=createCheckoutAccess({
      client,kind:'video',host:el('kv-purchase-verification'),emailInput:el('kv-purchase-email'),returnPath:'./#videos',
      getDraft:()=>({video_id:selectedVideo?.id,email:el('kv-purchase-email').value.trim()}),
      // Consent remains in the open form only; an old draft cannot undo an opt-out.
      applyDraft:d=>{const video=catalog.find(v=>v.id===d.video_id);if(!video){message('La vidéo choisie n’est plus disponible. Choisissez une autre vidéo.',true);return;}el('kv-purchase-email').value=d.email||'';chooseVideo(video);el('kv-checkout-reminder').checked=false;message('Votre vidéo a été conservée. Vérifiez votre choix avant de poursuivre.');},
      onVerified:()=>message('Votre adresse e-mail est confirmée. Vous pouvez poursuivre votre achat.')
    });
    el('kv-purchase-form').onsubmit=e=>{e.preventDefault();void checkout(selectedVideo);};
    el('kv-purchase-email').addEventListener('input',()=>{el('kv-checkout-reminder').checked=false;});
    el('kv-purchase-cancel').onclick=async()=>{if(busy)return;await checkoutAccess.clear();el('kv-checkout-reminder').checked=false;selectedVideo=null;syncPurchase();el('kv-catalog').scrollIntoView({behavior:'smooth',block:'start'});};
    client.auth.onAuthStateChange((event,next) => {
      setTimeout(()=>{
        const changed=next?.user.id!==session?.user.id;
        account(next);window.dispatchEvent(new Event('km16-auth-change'));
        if(changed && videoLoad)void refresh();
      },0);
    });
    const fragment=new URLSearchParams(window.KM16_AUTH_FRAGMENT || '');
    delete window.KM16_AUTH_FRAGMENT;
    const returnParams=new URLSearchParams(location.search);
    const offerReturn=returnParams.get('confirmation')==='offre';
    const registrationReturn=['adhesion','offre'].includes(returnParams.get('confirmation'))&&fragment.get('type')!=='recovery';
    let confirmedReturn=false, confirmedSession=null;
    if (fragment.get('access_token') && fragment.get('refresh_token')) {
      recovery=fragment.get('type')==='recovery';
      const {data,error}=await withDeadline(client.auth.setSession({
        access_token:fragment.get('access_token'),refresh_token:fragment.get('refresh_token')
      })).catch(error=>({error}));
      if (error) {
        recovery=false;
        if(!registrationReturn&&returnParams.get('confirmation')!=='admin-prorata')location.hash='videos';
        message('Ce lien a expiré. Demandez un nouveau lien.',true);
      }
      else if(!recovery){confirmedSession=verifiedAccount(data?.session);confirmedReturn=!!confirmedSession;}
    }
    if(returnParams.get('confirmation')==='admin-prorata'&&fragment.get('type')!=='recovery'){
      const target=new URL('./adhesion-admin.html?vue=prorata',location.href);
      if(!confirmedReturn)target.searchParams.set('connexion','expiree');
      location.replace(target.href);
      return;
    }
    if(['reservation','espace'].includes(returnParams.get('confirmation'))&&fragment.get('type')!=='recovery'){
      const booking=returnParams.get('confirmation')==='reservation';
      const target=new URL(booking?'./course-booking.html':'./adhesion.html?espace=1',location.href);
      const id=returnParams.get(booking?'session':'order');
      if(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id||''))target.searchParams.set(booking?'session':'order',id);
      const trialOrder=returnParams.get('dossier_essai');
      if(booking&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(trialOrder||''))target.searchParams.set('dossier_essai',trialOrder);
      if(!booking&&['member-upcoming-courses','member-confirmed-stages','my-orders'].includes(returnParams.get('section')))target.hash=returnParams.get('section');
      if(!confirmedReturn)target.searchParams.set('connexion','expiree');
      location.replace(target.href);
      return;
    }
    if(registrationReturn){
      const personalReturn=returnParams.get('paiement');
      if(offerReturn&&validPersonalCheckoutReturn(personalReturn)){
        const target=new URL('./adhesion.html',location.href);
        target.searchParams.set('paiement',personalReturn);
        target.searchParams.set('confirmation',confirmedReturn?'1':'erreur');
        location.replace(target.href);
        return;
      }
      const pending=await getPendingCheckout(confirmedSession);
      const target=new URL(pending?.kind==='membership'&&(!offerReturn||pending.url.includes('#offre='))?pending.url:'./adhesion.html',location.href);
      if(offerReturn&&!target.hash)target.searchParams.set('reprendre','offre');
      const product=returnParams.get('produit')||'';
      if(!offerReturn&&pending?.kind!=='membership'&&/^[a-z0-9-]{1,100}$/.test(product))target.searchParams.set('produit',product);
      const sourcePage=returnParams.get('source_essai');
      if(!offerReturn&&['essai','essai-saint-jean'].includes(product)&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(sourcePage||''))target.searchParams.set('source_essai',sourcePage);
      const trialSlot=returnParams.get('creneau_essai');
      if(!offerReturn&&product==='essai'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(trialSlot||''))target.searchParams.set('creneau_essai',trialSlot);
      target.searchParams.set('confirmation',confirmedReturn?'1':'erreur');
      location.replace(target.href);
      return;
    }
    const {data}=await client.auth.getSession(); account(data.session);
    if(confirmedReturn){
      const target=takeOrderLoginReturn(session);
      if(target){location.replace(target);return;}
      const pending=await getPendingCheckout(session);
      if(pending&&pending.kind!=='video'){
        const target=new URL(pending.url,location.href);
        if(target.hash.startsWith('#offre='))target.searchParams.set('confirmation','1');
        location.replace(target.href);return;
      }
      if(!pending){location.replace('./adhesion.html?espace=1');return;}
      location.hash='videos';
    }
    el('kv-auth-submit').disabled=false;el('kv-access-submit').disabled=false;
    el('kv-email-access').onsubmit=async event=>{
      event.preventDefault();const button=el('kv-access-submit');if(button.disabled)return;button.disabled=true;
      try{
        const {error}=await withDeadline(client.auth.signInWithOtp({email:el('kv-access-email').value.trim(),options:{shouldCreateUser:false,emailRedirectTo:REDIRECT}}));
        if(error?.status===429)throw Error('Patientez avant de demander un nouveau lien.');
        if(error&&error.code!=='otp_disabled'&&error.code!=='user_not_found')throw error;
        el('kv-access-status').textContent='Si cette adresse correspond à votre compte KM16, vous recevrez un lien pour retrouver vos achats.';
        setTimeout(()=>button.disabled=false,60000);
      }catch{el('kv-access-status').textContent='Le lien n’a pas pu être envoyé. Vérifiez votre adresse et réessayez dans quelques minutes.';button.disabled=false;}
    };
    el('kv-auth').onsubmit=async event=>{
      event.preventDefault(); const button=el('kv-auth-submit'); button.disabled=true;
      try {
        const credentials={email:el('kv-email').value.trim(),password:el('kv-password').value};
        const result=await withDeadline(client.auth.signInWithPassword(credentials));
        if (result.error) throw result.error;
        el('kv-password').value='';
        if (verifiedAccount(result.data.session)) {
          if(!selectedVideo){location.assign('./adhesion.html?espace=1');return;}
          account(result.data.session); await refresh();
        }
        else message('Confirmez votre adresse e-mail avec le lien reçu pour retrouver votre espace.');
      } catch(error) {message(authError(error),true);} finally {button.disabled=false;}
    };
    el('kv-forgot').onclick=async()=>{
      if (!el('kv-email').reportValidity() || !el('kv-email').value) {el('kv-email').focus();return;}
      const button=el('kv-forgot'); button.disabled=true;
      try {
        const {error}=await client.auth.resetPasswordForEmail(el('kv-email').value.trim(),{redirectTo:REDIRECT});
        if(error)throw error; message('Si cette adresse correspond à un compte, un lien de réinitialisation vous sera envoyé.');
      }catch(error){message(authError(error),true);}finally{button.disabled=false;}
    };
    el('kv-reset').onsubmit=async event=>{
      event.preventDefault(); const button=event.submitter; button.disabled=true;
      try {
        const {error}=await client.auth.updateUser({password:el('kv-new-password').value});
        if(error)throw error; el('kv-new-password').value=''; recovery=false; account(session); await refresh(); message('Votre nouveau mot de passe est enregistré.');
      }catch(error){message(authError(error),true);}finally{button.disabled=false;}
    };
    el('kv-logout').onclick=async()=>{
      const {error}=await client.auth.signOut({scope:'local'});
      if(error){message('La déconnexion a échoué. Réessayez.',true);return;}
      account(null);await checkoutAccess.clear();
      message('Vous êtes déconnecté.');
    };
    document.addEventListener('click',event=>{const tab=event.target.closest('[data-go]');if(tab && tab.dataset.go!=='videos')clearPlayer();});
    window.addEventListener('hashchange',()=>{if(location.hash!=='#videos')clearPlayer();});
    function loadVideoLibrary() {
      videoLoad ??= (async()=>{
        await refresh();
        if(!recovery){await checkoutAccess.restore();checkoutAccess.sync(session);}
      })();
      return videoLoad;
    }
    el('kv-refresh').onclick=()=>videoLoad?refresh():loadVideoLibrary();
    window.addEventListener('km16-view-change',event=>{
      if(event.detail.id==='videos')void loadVideoLibrary();
    });
    if(!el('videos').hidden || paymentReturn || recovery || fragment.has('access_token') || fragment.has('error') || fragment.has('error_code')){
      await loadVideoLibrary();
    }
    if(fragment.get('error')||fragment.get('error_code'))message('Ce lien a expiré ou ne peut pas être utilisé. Demandez un nouveau lien depuis votre demande.',true);
    if (recovery) message('Choisissez votre nouveau mot de passe.');
    if (paymentReturn==='cancelled') message('Paiement annulé. Aucun accès supplémentaire n’a été accordé.');
    if (paymentReturn==='success' && session && !owned.size) {
      const poll=async()=>{await refresh();if(!owned.size && ++pollCount<12)paymentTimer=setTimeout(poll,5000);};
      paymentTimer=setTimeout(poll,3000);
    }
    setInterval(()=>{if(videoLoad && session && !document.hidden && !el('videos').hidden)refresh(true);},30000);
  } catch { message('L’espace vidéo ne peut pas se charger. Vérifiez votre connexion et rechargez la page.',true); }
})();
