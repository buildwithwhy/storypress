import {useEffect,useRef,useState} from 'react';
import {requestEmailChange,requestPhoneChange,verifyPhoneChange} from '../lib/account-client';
import {defaultCountry,maskPhone,normalizePhone} from '../lib/phone';
import {billingPhoneCopy} from '../lib/billing-phone-copy';
import type {CountryCode} from 'libphonenumber-js/min';
import type {Story} from '../lib/story';
import {PhoneField} from './phone-field';

// Billing-page account phone management (founder brief item 5): any signed-in
// user can add or change a phone number (updateUser → confirmation code →
// verifyOtp type 'phone_change'), and a phone-only owner — who has no email
// at all — can optionally add one for payment receipts. The email addition
// goes through Supabase's email-change flow: a confirmation link goes to the
// new address, so it must never be exercised in QA (founder email-safety
// rule); it is verified here by mock only.
export function AccountPhoneManager({language,email,phone}:{language:Story['language'];email?:string;phone?:string}){
 const c=billingPhoneCopy[language];
 const [mode,setMode]=useState<'idle'|'phone'|'phone-code'|'email'>('idle');
 const [country,setCountry]=useState<CountryCode>(()=>defaultCountry(language,typeof navigator!=='undefined'&&navigator.languages?navigator.languages:[]));
 const [phoneInput,setPhoneInput]=useState(''),[code,setCode]=useState(''),[pendingPhone,setPendingPhone]=useState(''),[emailInput,setEmailInput]=useState('');
 const [busy,setBusy]=useState<'send'|'verify'|'email'|null>(null),[error,setError]=useState(''),[done,setDone]=useState('');
 const [retryAt,setRetryAt]=useState(0),[now,setNow]=useState(Date.now());
 const inFlight=useRef(false),retrySeconds=Math.max(0,Math.ceil((retryAt-now)/1000));
 useEffect(()=>{if(!retryAt)return;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[retryAt]);
 function message(problem:unknown){
  const e=problem as {code?:string;status?:number;message?:string};
  if(e.code==='invalid_email')return c.emailInvalid;
  if(e.code==='invalid_code')return c.wrongCode;
  if(e.code==='otp_expired'||e.code==='otp_disabled'||e.status===403)return c.wrongCode;
  if(e.status===429||e.code==='over_sms_send_rate_limit'||e.code==='over_request_rate_limit')return c.limited;
  if((e.status===400||e.status===422)&&(e.code==='validation_failed'||e.message?.toLowerCase().includes('phone')))return c.invalidNumber;
  if((e.status||0)>=500)return c.unavailable;
  return c.failed;
 }
 async function run(action:'send'|'verify'|'email'){
  if(inFlight.current||(action==='send'&&Date.now()<retryAt))return;
  inFlight.current=true;setBusy(action);setError('');
  try{
   if(action==='send'){
    const parsed=normalizePhone(phoneInput,country);
    if(!parsed.ok){setError(parsed.reason==='unsupported'?c.unsupportedRegion:c.invalidNumber);return;}
    await requestPhoneChange(parsed.e164);setPendingPhone(parsed.e164);
    setMode('phone-code');setCode('');setNow(Date.now());setRetryAt(Date.now()+60000);
   }else if(action==='verify'){
    await verifyPhoneChange(pendingPhone,code);
    setDone(c.phoneUpdated);setMode('idle');setPhoneInput('');setCode('');setPendingPhone('');
   }else{
    await requestEmailChange(emailInput);
    setDone(c.emailConfirmationSent.replace('{email}',emailInput.trim()));
    setMode('idle');setEmailInput('');
   }
  }catch(problem){setError(message(problem));if((problem as {status?:number}).status===429){setNow(Date.now());setRetryAt(Date.now()+60000);}}
  finally{inFlight.current=false;setBusy(null);}
 }
 function reset(){setMode('idle');setPhoneInput('');setCode('');setPendingPhone('');setError('');}
 const contact=email||maskPhone(phone||'');
 return <div className="account-phone-manager">
  {contact&&<p className="account-email">{contact}</p>}
  {!email&&<p className="quiet left">{c.phoneHelp}</p>}
  {mode==='idle'&&<div className="account-phone-actions">
   <button type="button" className="text-button" onClick={()=>{setDone('');setMode('phone');}}>{phone?c.changePhone:c.addPhone}</button>
   {!email&&<button type="button" className="text-button" onClick={()=>{setDone('');setMode('email');}}>{c.addEmail}</button>}
  </div>}
  {mode==='phone'&&<form onSubmit={e=>{e.preventDefault();void run('send');}}>
   <label>{c.phoneHeading}</label>
   <PhoneField language={language} country={country} onCountry={setCountry} phone={phoneInput} onPhone={setPhoneInput} countryLabel={c.phoneHeading} phoneLabel={c.phoneHeading} disabled={busy!==null} idPrefix="account-phone"/>
   <div className="email-code-actions">
    <button className="secondary" disabled={busy!==null||!!retrySeconds}>{busy==='send'?c.sendingCode:retrySeconds?`${c.wait} ${retrySeconds} ${c.seconds}`:c.sendCode}</button>
    <button type="button" className="text-button" disabled={busy!==null} onClick={reset}>{c.cancel}</button>
   </div>
  </form>}
  {mode==='phone-code'&&<form onSubmit={e=>{e.preventDefault();void run('verify');}}>
   <div role="status" className="email-code-notice"><p>{c.codeSentTo} <b>{pendingPhone}</b>.</p></div>
   <label>{c.enterCode}<input autoFocus type="text" inputMode="numeric" autoComplete="one-time-code" spellCheck={false} required pattern="[0-9 ]{6,10}" minLength={6} maxLength={10} disabled={busy!==null} value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9 ]/g,''))}/></label>
   <div className="email-code-actions">
    <button className="primary" disabled={busy!==null||code.replace(/\s/g,'').length<6}>{busy==='verify'?c.verifying:c.verify}</button>
    <button type="button" className="text-button" disabled={busy!==null||!!retrySeconds} onClick={()=>void run('send')}>{retrySeconds?`${c.wait} ${retrySeconds} ${c.seconds}`:c.resend}</button>
    <button type="button" className="text-button" disabled={busy!==null} onClick={reset}>{c.change}</button>
   </div>
  </form>}
  {mode==='email'&&<form onSubmit={e=>{e.preventDefault();void run('email');}}>
   <label>{c.emailLabel}<input type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required disabled={busy!==null} value={emailInput} maxLength={254} onChange={e=>setEmailInput(e.target.value)}/></label>
   <p className="quiet left">{c.emailHelp}</p>
   <div className="email-code-actions">
    <button className="secondary" disabled={busy!==null}>{busy==='email'?c.sendingEmail:c.sendConfirmation}</button>
    <button type="button" className="text-button" disabled={busy!==null} onClick={reset}>{c.cancel}</button>
   </div>
  </form>}
  {done&&<p role="status" className="quiet left">{done}</p>}
  {error&&<p role="alert" className="error">{error}</p>}
 </div>;
}
