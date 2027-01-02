// Growth engine, browser side (docs/GROWTH-ENGINE.md). Loads the engine's
// first-party SDK (growth.hopperlace.ai/sdk.js) and reports these funnel steps:
// landing_view (the SDK's own automatic view on an entry page), signup,
// story_signin_required, story_started, story_completed and checkout_opened. Money events never come from here —
// purchase and renewal are sent server-side from verified Stripe webhooks
// (server/growth.ts). story_start_saved is sent server-side too, from the
// story save that first stores an original turn; the browser only marks that
// save (startSavedReport).
//
// Off by default: the SDK URL reaches the client only through the services
// payload (GROWTH_SDK_URL, a server env var — the same seam as the social
// credit URL, so no engine host is written into client code). Unset means no
// script is loaded and nothing is sent.
//
// Opt-in: even when configured, nothing happens until the visitor allows
// analytics in the consent notice. Before that no script is loaded, no event
// is sent and nothing is written to storage: the landing's UTMs and any early
// steps are held in memory for this page load only, and dropped on "No
// thanks". The one thing stored without consent is the answer itself
// (localStorage growth.consent: granted or denied plus a date, no identifier).
// Withdrawing later stops every send and clears this tab's growth keys.
//
// Privacy: no cookies, no third-party pixels, and no personal data — events
// carry only a step name. Never an email, name, user id, story content or
// IP. With consent, UTM parameters are kept in this tab's sessionStorage so a
// later checkout can carry them into Stripe metadata; values containing '@'
// are dropped in case a link ever smuggles an address in.

export const GROWTH_CLIENT_ID='once-and-ours';
export const ATTRIBUTION_KEYS=['utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_id','platform','placement'] as const;
export type AttributionKey=typeof ATTRIBUTION_KEYS[number];
// landing_seen is true when the tab's landing page was observed with consent,
// with or without a campaign link. Missing means unknown, which is not the
// same as organic: the engine keeps such events apart as unattributed.
export type Attribution=Partial<Record<AttributionKey,string>>&{landing_seen?:true};
export type GrowthConsent='granted'|'denied';
export type GrowthStep='signup'|'story_signin_required'|'story_started'|'story_completed'|'checkout_opened';

declare global { interface Window { growth?:{track:(stage:string,step?:string|null,extra?:Record<string,unknown>)=>void} } }

const ATTRIBUTION_STORAGE_KEY='growth.attribution';
const CONSENT_STORAGE_KEY='growth.consent';
// Every sessionStorage key of this module and of the SDK starts with this.
const STORAGE_PREFIX='growth.';
const MAX_ATTRIBUTION_LENGTH=200;
const ENTRY_PATHS=new Set(['/','/pricing']);
// A first sign-in stamps the account's confirmation and its sign-in in the
// same request; a returning sign-in has a confirmation from an earlier day.
const SIGNUP_STAMP_WINDOW_MS=60_000;
const SIGNUP_RECENT_MS=10*60_000;

// ---- Pure helpers (exercised by scripts/check-growth.mjs) ----

// Keeps only the known attribution keys, as short single-line strings, and
// the landing marker when it is true (the string 'true' in Stripe metadata).
export function cleanAttribution(input:unknown):Attribution{
 const out:Attribution={};
 if(!input||typeof input!=='object')return out;
 const seen=(input as Record<string,unknown>).landing_seen;
 if(seen===true||seen==='true')out.landing_seen=true;
 for(const key of ATTRIBUTION_KEYS){
  const value=(input as Record<string,unknown>)[key];
  if(typeof value!=='string')continue;
  const trimmed=value.trim();
  if(!trimmed||trimmed.length>MAX_ATTRIBUTION_LENGTH||/[\u0000-\u001f\u007f@]/.test(trimmed))continue;
  out[key]=trimmed;
 }
 return out;
}
export function attributionFromSearch(search:string):Attribution{
 const params=new URLSearchParams(search);
 return cleanAttribution(Object.fromEntries(ATTRIBUTION_KEYS.map(key=>[key,params.get(key)??undefined])));
}
// The same values as string pairs, for Stripe metadata.
export function attributionMetadata(attribution:Attribution):[string,string][]{
 const pairs=ATTRIBUTION_KEYS.flatMap((key):[string,string][]=>attribution[key]?[[key,attribution[key]]]:[]);
 return attribution.landing_seen?[...pairs,['landing_seen','true']]:pairs;
}
// True when the tab's landing had a campaign link that the page URL no longer
// shows (the app moved to /pricing or a legal page, or the page was reloaded).
export function campaignHidden(known:Attribution,search:string):boolean{
 const visible=attributionFromSearch(search);
 return ATTRIBUTION_KEYS.some(key=>known[key]!==undefined&&known[key]!==visible[key]);
}

// The stored answer: the choice and the day it was made, nothing else.
export function consentRecord(choice:GrowthConsent,now=new Date()):string{return `${choice}:${now.toISOString().slice(0,10)}`;}
export function parseConsent(raw:unknown):GrowthConsent|null{
 const match=typeof raw==='string'?/^(granted|denied):\d{4}-\d{2}-\d{2}$/.exec(raw):null;
 return match?match[1] as GrowthConsent:null;
}

// The script URL, or null when unset or not https. The engine serves one SDK
// per client, selected by ?client=.
export function sdkScriptUrl(raw:unknown):string|null{
 if(typeof raw!=='string'||!raw.trim())return null;
 try{
  const url=new URL(raw.trim());
  if(url.protocol!=='https:')return null;
  if(!url.searchParams.get('client'))url.searchParams.set('client',GROWTH_CLIENT_ID);
  return url.toString();
 }catch{return null;}
}

// The SDK sends a view as soon as it loads. That view is the landing_view, so
// it is named on an entry page and switched off everywhere else: a step sent
// after a sign-in or checkout return loads the SDK late, on a page that is not
// a landing. The SDK refuses to run without data-consent="granted", and the
// script is only ever added after the visitor allowed analytics.
// data-landing="true" tells the SDK this landing had no campaign link (direct
// or organic). It reads campaign links from the page URL only, so a landing
// whose link the URL no longer shows is not marked: its events then stay
// unattributed, or keep the campaign the SDK saved for this tab, instead of
// being counted as organic.
export function sdkScriptAttributes(isEntry:boolean,hiddenCampaign=false):Record<string,string>{
 return {'data-consent':'granted','data-landing':String(isEntry&&!hiddenCampaign),...(isEntry?{'data-view-step':'landing_view'}:{'data-auto-view':'false'})};
}

// An entry page is a fresh landing on the home or pricing page — not a return
// from Stripe Checkout, Google sign-in or an email sign-in link, which reload
// the same paths.
export function isEntryLocation(loc:{pathname:string;search:string;hash:string}):boolean{
 if(!ENTRY_PATHS.has(loc.pathname))return false;
 const params=new URLSearchParams(loc.search);
 if(params.has('billing_checkout')||params.has('code')||params.has('error')||params.has('error_description'))return false;
 return !/(?:^#|&)(?:access_token|error)=/.test(loc.hash);
}

// True only for an account's first sign-in, observed within minutes of it.
export function isFreshSignup(user:{created_at?:string;last_sign_in_at?:string|null;email_confirmed_at?:string|null;confirmed_at?:string|null}|null|undefined,now:number):boolean{
 if(!user?.last_sign_in_at)return false;
 const signedIn=Date.parse(user.last_sign_in_at);
 const confirmed=Date.parse(user.email_confirmed_at||user.confirmed_at||user.created_at||'');
 if(!Number.isFinite(signedIn)||!Number.isFinite(confirmed))return false;
 return Math.abs(signedIn-confirmed)<=SIGNUP_STAMP_WINDOW_MS&&now-signedIn>=-SIGNUP_STAMP_WINDOW_MS&&now-signedIn<=SIGNUP_RECENT_MS;
}

// ---- Browser state ----

let entry=false;
let landingAttribution:Attribution={};
let sdkUrl:string|null=null;
let state:'unknown'|'off'|'on'='unknown';
let consent:GrowthConsent|null=null;
let queued:GrowthStep[]=[];
let loader:Promise<boolean>|null=null;

function session():Storage|null{try{return typeof sessionStorage==='undefined'?null:sessionStorage;}catch{return null;}}
function local():Storage|null{try{return typeof localStorage==='undefined'?null:localStorage;}catch{return null;}}

// Called once before the app renders: remembers whether this load is an entry
// page and its UTMs, before sign-in or checkout handling rewrites the URL.
// Memory only: nothing is stored until the visitor allows analytics.
export function captureGrowthEntry(){
 if(typeof location==='undefined')return;
 entry=isEntryLocation(location);
 landingAttribution=entry?attributionFromSearch(location.search):{};
}

function loadSdk():Promise<boolean>{
 if(loader)return loader;
 if(!sdkUrl||typeof document==='undefined')return Promise.resolve(false);
 if(window.growth)return loader=Promise.resolve(true);
 const src=sdkUrl;
 loader=new Promise<boolean>(resolve=>{
  const script=document.createElement('script');
  script.src=src;script.async=true;
  for(const [name,value] of Object.entries(sdkScriptAttributes(entry,campaignHidden(tabAttribution(),location.search))))script.setAttribute(name,value);
  script.onload=()=>resolve(!!window.growth);
  script.onerror=()=>resolve(false);
  document.head.appendChild(script);
 });
 return loader;
}

// A start is already gated by the first accepted turn in the draft.
// Other steps use the existing tab/day window. The memory set also
// covers repeat attempts when session storage is unavailable.
const seenToday=new Set<string>();
function firstToday(step:GrowthStep):boolean{
 const storage=session();
 const key=`growth.once.${step}.${new Date().toISOString().slice(0,10)}`;
 if(seenToday.has(key))return false;
 seenToday.add(key);
 try{if(storage?.getItem(key))return false;storage?.setItem(key,'1');}catch{/* best effort in memory */}
 return true;
}

function send(step:GrowthStep){
 if(consent!=='granted')return;
 if(step!=='story_started'&&!firstToday(step))return;
 // The engine maps the client's step name through its stage_map; the step
 // is passed explicitly because the SDK sends a missing step as null. Consent
 // is checked again at call time: it may have been withdrawn while loading.
 void loadSdk().then(ok=>{if(ok&&consent==='granted')try{window.growth?.track(step,step);}catch{/* never break the app */}});
}

// This tab's landing record: what sessionStorage holds, or this page load's
// own landing when storage is unavailable. Only read with consent.
function tabAttribution():Attribution{
 try{
  const raw=session()?.getItem(ATTRIBUTION_STORAGE_KEY);
  if(raw)return cleanAttribution(JSON.parse(raw));
 }catch{/* fall through to memory */}
 return entry?{...landingAttribution,landing_seen:true}:{};
}

// Analytics is allowed (just now, or on an earlier visit). A landing with a
// campaign link replaces the tab's record; one without only starts a record,
// so reloading the page does not erase the campaign that brought the visit.
function activate(){
 if(entry){
  try{
   const storage=session();
   if(Object.keys(landingAttribution).length||!storage?.getItem(ATTRIBUTION_STORAGE_KEY))storage?.setItem(ATTRIBUTION_STORAGE_KEY,JSON.stringify({...landingAttribution,landing_seen:true}));
  }catch{/* attribution is best effort */}
  // The SDK sends its own view on load, which is the landing_view: it is
  // loaded eagerly only on entry pages, and lazily elsewhere when a step needs it.
  void loadSdk();
 }
 const pending=queued;queued=[];
 for(const step of pending)send(step);
}

// Declined or withdrawn: queued steps are dropped and this tab's growth keys
// (this module's and the SDK's) are removed. The stored answer stays.
function forget(){
 queued=[];
 try{
  const storage=session();
  if(!storage)return;
  for(let i=storage.length-1;i>=0;i--){const key=storage.key(i);if(key?.startsWith(STORAGE_PREFIX))storage.removeItem(key);}
 }catch{/* nothing to clear */}
}

// Applies the services payload's SDK URL. Without one, queued steps are
// dropped, nothing ever loads and no storage is read. With one, an earlier
// answer is honoured; with no answer yet, steps stay queued in memory until
// the visitor chooses.
export function configureGrowth(raw:unknown){
 sdkUrl=sdkScriptUrl(raw);
 state=sdkUrl?'on':'off';
 if(!sdkUrl){queued=[];return;}
 try{consent=parseConsent(local()?.getItem(CONSENT_STORAGE_KEY));}catch{consent=null;}
 if(consent==='granted')activate();
 else if(consent==='denied')queued=[];
}

// 'off' while the engine is not configured (no notice, no control), 'ask'
// when the visitor has not chosen yet, otherwise their choice.
export function growthConsent():'off'|'ask'|GrowthConsent{return state!=='on'?'off':consent??'ask';}

// The visitor's answer, from the notice or the footer control. Remembered in
// localStorage; if that is unavailable it holds for this page load.
export function setGrowthConsent(choice:GrowthConsent){
 if(state!=='on')return;
 consent=choice;
 try{local()?.setItem(CONSENT_STORAGE_KEY,consentRecord(choice));}catch{/* the answer still holds for this page */}
 if(choice==='granted')activate();else forget();
}

// Held in memory (bounded) until the engine is known to be configured and the
// visitor has answered; send() drops the step unless the answer was "allow".
export function trackGrowth(step:GrowthStep){
 if(state==='off')return;
 if(state==='unknown'||consent===null){if(queued.length<10)queued.push(step);return;}
 send(step);
}

// What the first save that carries an original turn takes along so the server
// can report story_start_saved (server/growth.ts): the marker and, when known,
// this tab's landing record. Undefined unless the growth engine is configured
// and the visitor allowed analytics, so every other save request is unchanged.
export function startSavedReport():{start:true;attribution?:Attribution}|undefined{
 if(state!=='on'||consent!=='granted')return undefined;
 const attribution=checkoutAttribution();
 return {start:true,...(attribution?{attribution}:{})};
}

// This tab's landing record, for Checkout Session metadata: its UTMs and
// landing_seen. Undefined unless the growth engine is configured and the
// visitor allowed analytics, so a dormant deployment's checkout request (and
// one made without consent) is unchanged.
export function checkoutAttribution():Attribution|undefined{
 if(state!=='on'||consent!=='granted')return undefined;
 const value=tabAttribution();
 return Object.keys(value).length?value:undefined;
}
