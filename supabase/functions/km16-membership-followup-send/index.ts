// Read the assurance level only after Supabase Auth validates this same token.
function hasVerifiedMfa(authorization: string): boolean {
  try {
    const payload = authorization.slice(7).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)).aal === 'aal2';
  } catch {
    return false;
  }
}

import nodemailer from 'npm:nodemailer@7.0.11';
import {createClient} from 'npm:@supabase/supabase-js@2.49.8';
const base=Deno.env.get('SUPABASE_URL')!,service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const db=createClient(base,service,{auth:{persistSession:false}});
const headers={'Content-Type':'application/json','Access-Control-Allow-Origin':'https://app.km16.fr','Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'};
const reply=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers});
Deno.serve(async(req)=>{if(req.method==='OPTIONS')return new Response(null,{status:204,headers});if(req.method!=='POST'||req.headers.get('origin')!=='https://app.km16.fr')return reply({error:'Requête refusée'},403);
 const bearer=req.headers.get('authorization')||'';if(!bearer.startsWith('Bearer '))return reply({error:'Connexion requise'},401);
 const {data:{user},error}=await db.auth.getUser(bearer.slice(7));if(error||!user||user.email?.toLowerCase()!=='alexandre.marchat@gmail.com'||!user.email_confirmed_at)return reply({error:'Accès administrateur requis'},403);
  if(!hasVerifiedMfa(bearer))return reply({error:'Double authentification requise'},403);
 let input:any;try{const raw=await req.text();if(raw.length>5000)return reply({error:'Message trop long'},413);input=JSON.parse(raw);}catch{return reply({error:'Requête invalide'},400);}
 if(input.action!=='send'||typeof input.order_id!=='string'||!/^[0-9a-f-]{36}$/i.test(input.order_id)||typeof input.subject!=='string'||typeof input.body!=='string')return reply({error:'Paramètres invalides'},400);
 const password=Deno.env.get('KM16_DOCUMENTS_SMTP_PASSWORD');if(!password)return reply({error:'Envoi indisponible'},503);
 const caller=createClient(base,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false}});
 const {data:claimed,error:claimError}=await caller.rpc('km16_admin_claim_followup',{p_order:input.order_id,p_subject:input.subject,p_body:input.body});if(claimError)return reply({error:claimError.message},409);
 const job=claimed?.[0];if(!job)return reply({error:'Relance non préparée'},500);
 let state='uncertain',error_code='check_delivery';let transport:any;
 try{transport=nodemailer.createTransport({host:'smtp.mail.ovh.net',port:465,secure:true,auth:{user:'contact@km16.fr',pass:password},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,tls:{rejectUnauthorized:true}});
 const sent=await transport.sendMail({from:'KM16 <contact@km16.fr>',replyTo:'contact@km16.fr',to:job.recipient,subject:job.subject,text:job.body,messageId:'<km16-followup-'+job.id+'@km16.fr>',disableFileAccess:true,disableUrlAccess:true});state=sent.accepted?.length?'accepted':'failed';error_code=state==='failed'?'smtp_rejected':null;
 }catch(e){const code=Number((e as any)?.responseCode);if(code>=400&&code<=599||['EAUTH','ECONNECTION','EDNS'].includes((e as any)?.code)){state='failed';error_code='smtp_error';}}finally{transport?.close();}
 const {error:updateError}=await db.from('km16_membership_followup_outbox').update({state,error_code,...(state==='accepted'?{sent_at:new Date().toISOString()}:{})}).eq('id',job.id).eq('state','sending');if(updateError)return reply({error:'Envoi à vérifier dans le journal avant toute nouvelle tentative'},500);
 if(state==='accepted'){await db.from('km16_membership_followup_log').insert({order_id:input.order_id,recorded_by:user.id,channel:'email',status:'sent_confirmed',note:'Envoi direct KM16 · SMTP accepté · '+job.id});}
 return reply({status:state,message:state==='accepted'?'Message accepté par le serveur e-mail':state==='failed'?'Envoi refusé, consulter le journal':'Résultat incertain, vérifier la réception avant tout renvoi'});
});