import {useEffect,useRef,useState} from 'react';
import {ArrowRight} from 'lucide-react';
import {phoneSignInSettings,signInWithPhone,verifyPhoneCode} from '../lib/account-client';
import {defaultCountry,normalizePhone,whatsAppSignIn} from '../lib/phone';
import {phoneSignInCopy} from '../lib/phone-sign-in-copy';
import type {CountryCode} from 'libphonenumber-js/min';
import type {Story} from '../lib/story';
import {PhoneField} from './phone-field';

// The availability gate is fetched once per page load and shared by every
// sign-in surface (account modal, /stories, /billing, purchase sheet,
// invite). While unknown it renders nothing — the option appears only when
// Supabase reports phone sign-in actually configured, so the founder's
// Twilio setup is the single switch that turns it on.
let availability:Promise<boolean>|null=null;
let availabilityResult:boolean|null=null;
function fetchAvailability():Promise<boolean>{
 if(!availability)availability=phoneSignInSettings().then(enabled=>{availabilityResult=enabled;return enabled;}).catch(error=>{console.error(JSON.stringify({event:'phone_settings_check_failed',message:error instanceof Error?error.message:String(error)}));availabilityResult=false;return false;});
 return availability;
}
export function usePhoneSignInAvailable(supabase:boolean){
 const [enabled,setEnabled]=useState<boolean|null>(availabilityResult);
 useEffect(()=>{
  if(!supabase)return;
  if(availabilityResult!==null){setEnabled(availabilityResult);return;}
  let live=true;
  void fetchAvailability().then(result=>{if(live)setEnabled(result);});
  return()=>{live=false;};
 },[supabase]);
 return supabase?enabled:false;
}

// 'Continue with phone', alongside Google and email in every sign-in surface.
// Same contract as EmailSignIn: the draft handoff is prepared before the code
// is sent and cancelled on error, so an interrupted sign-in never imports
// words silently. The handoff uses the tab-bound seam (no email argument) —
// like Google, the account's email is unknown until the code verifies, and a
// phone-only account may never have one.
export function PhoneSignIn({language,disabled,onPrepareSignIn,onPending}:{language:Story['language'];disabled:boolean;onPrepareSignIn:(email?:string)=>()=>void;onPending:(pending:boolean)=>void}){
 const c=phoneSignInCopy[language];
 const [country,setCountry]=useState<CountryCode>(()=>defaultCountry(language,typeof navigator!=='undefined'&&navigator.languages?navigator.languages:[]));
 const [phone,setPhone]=useState(''),[sentTo,setSentTo]=useState(''),[sentChannel,setSentChannel]=useState<'sms'|'whatsapp'>('sms'),[channel,setChannel]=useState<'sms'|'whatsapp'>('sms'),[code,setCode]=useState(''),[busy,setBusy]=useState<'send'|'verify'|null>(null),[error,setError]=useState(''),[retryAt,setRetryAt]=useState(0),[now,setNow]=useState(Date.now());
 const inFlight=useRef(false),retrySeconds=Math.max(0,Math.ceil((retryAt-now)/1000));
 useEffect(()=>{if(!retryAt)return;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[retryAt]);
 function message(problem:unknown){
  const e=problem as {code?:string;status?:number;message?:string};
  if(e.code==='invalid_code')return c.codeHelp;
  if(e.code==='otp_expired'||e.code==='otp_disabled'||e.status===403)return c.invalid;
  if(e.status===429||e.code==='over_sms_send_rate_limit'||e.code==='over_request_rate_limit')return c.limited;
  if((e.status===400||e.status===422)&&(e.code==='validation_failed'||e.message?.toLowerCase().includes('phone')))return c.invalidNumber;
  if(e.code==='sms_send_failed'||e.code==='phone_provider_disabled'||(e.status||0)>=500)return c.unavailable;
  return c.failed;
 }
 async function run(action:'send'|'verify'){
  if(inFlight.current||disabled||(action==='send'&&Date.now()<retryAt))return;
  const parsed=action==='send'?normalizePhone(phone,country):null;
  if(parsed&&!parsed.ok){setError(parsed.reason==='unsupported'?c.unsupportedRegion:c.invalidNumber);return;}
  inFlight.current=true;setBusy(action);onPending(true);setError('');
  let cancel:(()=>void)|undefined;
  try{
   if(action==='send'){
    const e164=parsed!.ok?parsed!.e164:'';
    cancel=onPrepareSignIn();
    await signInWithPhone(e164,channel);
    setSentTo(e164);setSentChannel(channel);setCode('');setNow(Date.now());setRetryAt(Date.now()+60000);
   }
   else await verifyPhoneCode(sentTo,code);
  }catch(problem){cancel?.();setError(message(problem));if((problem as {status?:number}).status===429){setNow(Date.now());setRetryAt(Date.now()+60000);}}
  finally{inFlight.current=false;setBusy(null);onPending(false);}
 }
 return <section className="email-sign-in phone-sign-in" aria-labelledby="phone-sign-in-title">
  <h3 id="phone-sign-in-title">{c.title}</h3>
  {!sentTo?<form onSubmit={e=>{e.preventDefault();void run('send');}}>
   <p>{c.help}</p>
   <PhoneField language={language} country={country} onCountry={setCountry} phone={phone} onPhone={setPhone} countryLabel={c.country} phoneLabel={c.phone} disabled={disabled||!!busy} idPrefix="phone-sign-in"/>
   <button className="secondary wide" disabled={disabled||!!busy||!!retrySeconds}>{busy==='send'?c.sending:retrySeconds?`${c.wait} ${retrySeconds} ${c.seconds}`:channel==='sms'?c.send:c.sendWhatsapp}</button>
   {/* WhatsApp is its own build-time flag (lib/phone.ts): with the flag off the
       toggle disappears entirely and the channel stays 'sms' — no dead UI, no
       whatsapp-channel requests. */}
   {whatsAppSignIn&&<button type="button" className="text-button phone-channel-toggle" disabled={disabled||!!busy} onClick={()=>setChannel(channel==='sms'?'whatsapp':'sms')}>{channel==='sms'?c.whatsapp:c.backToSms}</button>}
  </form>:<>
   <div role="status" className="email-code-notice"><strong>{c.sent}</strong><p>{c.sentTo} <b>{sentTo}</b> {sentChannel==='sms'?c.viaSms:c.viaWhatsapp}.</p><p>{c.inbox}</p></div>
   <form onSubmit={e=>{e.preventDefault();void run('verify');}}><label>{c.code}<input autoFocus type="text" inputMode="numeric" autoComplete="one-time-code" spellCheck={false} required pattern="[0-9 ]{6,10}" minLength={6} maxLength={10} aria-invalid={!!error} aria-describedby={error?'phone-sign-in-error':undefined} disabled={disabled||!!busy} value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9 ]/g,''))}/></label><button className="primary wide" disabled={disabled||!!busy||code.replace(/\s/g,'').length<6}>{busy==='verify'?c.verifying:c.verify}<ArrowRight size={18}/></button></form>
   <div className="email-code-actions"><button type="button" className="text-button" disabled={disabled||!!busy||!!retrySeconds} onClick={()=>void run('send')}>{retrySeconds?`${c.wait} ${retrySeconds} ${c.seconds}`:c.resend}</button><button type="button" className="text-button" disabled={disabled||!!busy} onClick={()=>{setSentTo('');setCode('');setError('');}}>{c.change}</button></div>
  </>}
  {error&&<p id="phone-sign-in-error" role="alert" className="error">{error}</p>}
 </section>;
}
