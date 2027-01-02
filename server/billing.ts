import {z} from 'zod';
import {db,identity,sameOrigin,billingConfigured,billingStatus,supabase,json,packCreditsForPrice,type Bindings} from './storage';
import {ServiceError} from '../lib/providers';
import {legalCopy} from '../lib/legal-copy';
import {cleanAttribution,attributionMetadata,type Attribution} from '../lib/growth';
import {reportGrowthEvent} from './growth';

// Paywall §3 — the money path: checkout sessions, the webhook-lag status
// rescue, and signature-verified idempotent webhooks. Everything here stays
// dormant until STRIPE_SECRET_KEY exists: checkout refuses cleanly, status
// reports the free tier, and the webhook verifies against a configured
// STRIPE_WEBHOOK_SECRET (absent secret → fail closed, Stripe keeps retrying).
// Price amounts live in Stripe products; the repo reads price IDs from env.

const STRIPE_API='https://api.stripe.com';
const uuid=z.string().uuid();
// The entitlement columns a webhook or rescue may write. Since the lifetime
// unlock retired (zero-rows gate confirmed no legacy rows exist), no webhook
// or rescue may ever write a plan other than 'free'|'subscription' — payment
// mode grants pack credits instead, and the account read boundary fails any
// stray legacy plan value back to the free tier. The upsert never touches the
// addons column: add-ons arrive as separate one-time unlocks and a plan
// change must not erase them.
export type EntitlementWrite={plan:'free'|'subscription';subscription_status?:string;current_period_end?:string|null;stripe_customer_id?:string|null};

async function applyEntitlement(env:Bindings,ownerId:string,write:EntitlementWrite){
 await db(env,'storypress_entitlements?on_conflict=owner_id','POST',{owner_id:ownerId,...write},{prefer:'return=representation, resolution=merge-duplicates'});
}

// ---- Checkout sessions ----

// Payment mode is pack-only since the lifetime unlock retired (wave 8 §2):
// a payment/subscription-plan combination has no price and must never reach
// Stripe, so the legacy client shape (mode:'payment',plan:'monthly') is
// refused here rather than mispriced later.
const checkoutInput=z.object({action:z.literal('checkout'),mode:z.enum(['subscription','payment']),plan:z.enum(['monthly','annual','pack30','pack100']).default('monthly'),language:z.enum(['en','zh','es']).default('en'),attribution:z.unknown().optional().transform(cleanAttribution)}).superRefine((input,ctx)=>{
 if(input.mode==='payment'?(input.plan!=='pack30'&&input.plan!=='pack100'):(input.plan!=='monthly'&&input.plan!=='annual'))ctx.addIssue({code:z.ZodIssueCode.custom,message:`${input.mode} checkout does not carry plan ${input.plan}`});
});
const statusInput=z.object({action:z.literal('status'),sessionId:z.string().trim().min(1).max(200)});
const portalInput=z.object({action:z.literal('portal')});
const billingInput=z.union([checkoutInput,statusInput,portalInput]);

function priceFor(env:Bindings,mode:'subscription'|'payment',plan:'monthly'|'annual'|'pack30'|'pack100'){
 const price=mode==='payment'?(plan==='pack30'?env.STRIPE_PRICE_PACK_30:env.STRIPE_PRICE_PACK_100):plan==='annual'?env.STRIPE_PRICE_SUBSCRIPTION_ANNUAL:env.STRIPE_PRICE_SUBSCRIPTION_MONTHLY;
 if(!price?.trim())throw new ServiceError('Online checkout is not set up yet. Please try again soon.',503);
 return price.trim();
}

async function createCheckoutSession(env:Bindings,userId:string,email:string,mode:'subscription'|'payment',plan:'monthly'|'annual'|'pack30'|'pack100',language:'en'|'zh'|'es',origin:string,attribution:Attribution={}){
 // Stripe accepts form-encoded parameters; no stripe-node SDK — the worker
 // bundle targets platform:'browser'. allow_promotion_codes lets the
 // operator's Stripe-side promotion codes (e.g. friends-and-family) apply at
 // checkout. The success return carries Stripe's
 // {CHECKOUT_SESSION_ID} template so the client can trigger the §5 rescue;
 // cancel returns plain, and both mirror the email sign-in return.
 // Founder order (Nov 22): hosted Checkout must collect terms-of-service
 // acceptance — consent_collection=required makes the ToS checkbox blocking
 // and the session records the answer in consent.terms_of_service. The
 // custom text reuses PR #76's localized checkout consent copy verbatim
 // (never new legal wording), and `locale` renders the hosted page in the
 // buyer's app language (en/zh/es).
 const form=new URLSearchParams({mode,'line_items[0][price]':priceFor(env,mode,plan),'line_items[0][quantity]':'1',allow_promotion_codes:'true',success_url:`${origin}/?billing_checkout={CHECKOUT_SESSION_ID}`,cancel_url:origin+'/',client_reference_id:userId,'metadata[userId]':userId,'consent_collection[terms_of_service]':'required','custom_text[terms_of_service_acceptance][message]':legalCopy[language].checkoutConsentLabel,locale:language});
 if(email)form.set('customer_email',email);
 // Growth engine attribution (docs/GROWTH-ENGINE.md): the landing's UTMs and
 // its landing_seen marker, already cleaned to known keys, ride the session's
 // metadata so the verified webhook can attribute the purchase — and the
 // subscription's, for renewals.
 for(const [key,value] of attributionMetadata(attribution)){
  form.set(`metadata[${key}]`,value);
  if(mode==='subscription')form.set(`subscription_data[metadata][${key}]`,value);
 }
 const response=await fetch(`${STRIPE_API}/v1/checkout/sessions`,{method:'POST',headers:{Authorization:`Bearer ${env.STRIPE_SECRET_KEY!}`,'Content-Type':'application/x-www-form-urlencoded'},body:form.toString(),signal:AbortSignal.timeout(15000)});
 const session=await response.json().catch(()=>null) as {url?:string}|null;
 if(!response.ok||!session?.url)throw new ServiceError('Payment could not be started. Please try again shortly.',502);
 return session.url;
}

// ---- Billing portal sessions ----

// The customer id for the caller is only ever the one the app's own checkout
// and webhook path wrote to the entitlement row — no client-supplied customer
// id is trusted. A failed read propagates (retryable 503, no portal opens
// blind); a row without an id is the honest "nothing to manage yet" case.
async function readStripeCustomerId(env:Bindings,userId:string):Promise<string|null>{
 const rows=await db(env,`storypress_entitlements?owner_id=eq.${userId}&select=stripe_customer_id`) as unknown[]|null;
 const value=Array.isArray(rows)?(rows[0] as {stripe_customer_id?:unknown}|undefined)?.stripe_customer_id:undefined;
 return typeof value==='string'&&value.startsWith('cus_')?value:null;
}

async function createPortalSession(env:Bindings,customerId:string,origin:string){
 // Same pattern as the checkout session: form-encoded POST, no stripe-node SDK
 // (the worker bundle targets platform:'browser'), request-derived origin for
 // the return URL — never a hardcoded domain. The portal's features (cancel
 // at period end, update card, invoice history) are configured Stripe-side;
 // see docs/STRIPE-SETUP.md.
 const form=new URLSearchParams({customer:customerId,return_url:origin+'/'});
 const response=await fetch(`${STRIPE_API}/v1/billing_portal/sessions`,{method:'POST',headers:{Authorization:`Bearer ${env.STRIPE_SECRET_KEY!}`,'Content-Type':'application/x-www-form-urlencoded'},body:form.toString(),signal:AbortSignal.timeout(15000)});
 const session=await response.json().catch(()=>null) as {url?:string}|null;
 if(!response.ok||!session?.url)throw new ServiceError('Billing management could not be opened. Please try again shortly.',502);
 return session.url;
}

// ---- Status rescue (§5): the webhook-lag path ----

const checkoutSessionShape=z.object({id:z.string(),mode:z.enum(['subscription','payment']),payment_status:z.string(),customer:z.string().nullable().optional(),metadata:z.record(z.string()).nullable().optional(),consent:z.unknown().nullable().optional(),line_items:z.unknown().optional()});

async function retrieveCheckoutSession(env:Bindings,sessionId:string){
 // line_items expands in the same fetch so a payment-mode session's price is
 // resolvable without a second round trip; webhook events carry no line
 // items and fetch the dedicated endpoint instead (applyPackGrantForSession).
 const response=await fetch(`${STRIPE_API}/v1/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=line_items`,{headers:{Authorization:`Bearer ${env.STRIPE_SECRET_KEY!}`},signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new ServiceError('Payment could not be verified. Please try again shortly.',502);
 return checkoutSessionShape.parse(await response.json().catch(()=>null));
}

// Only subscription sessions reach the entitlement write — payment mode is
// pack-only and grants credits instead, never touching the plan.
function sessionToWrite(session:{customer?:string|null}):EntitlementWrite{
 return {plan:'subscription',subscription_status:'active',...(session.customer?{stripe_customer_id:session.customer}:{})};
}

// The line-items payload a session carries (expanded inline on the rescue's
// fetch, or the body of Stripe's session line-items endpoint). Tolerant of
// the price being a bare id or an expanded price object — the shape differs
// across Stripe API versions; anything else parses as unresolvable.
const lineItemsShape=z.object({data:z.array(z.object({price:z.union([z.string(),z.object({id:z.string()})]).nullable().optional()}).nullable().optional()).nullable().optional()}).nullable().optional();
function priceIdFromLineItems(lineItems:unknown):string|null{
 const parsed=lineItemsShape.safeParse(lineItems);
 if(!parsed.success)return null;
 const price=parsed.data?.data?.[0]?.price;
 return typeof price==='string'?price:price?.id??null;
}

// Grants the pack credits a paid payment-mode session carries, keyed on the
// session id: the grants table's unique checkout_session_id makes the effect
// exactly-once across both checkout event types and their redeliveries, while
// the webhook's per-event claim stays exactly-once per event. The price is
// resolved from inline line items when the caller has them (the rescue's
// expand) and fetched from Stripe otherwise. No resolvable pack price fails
// closed — a logged, stateless skip; the plan is never written.
async function applyPackGrantForSession(env:Bindings,ownerId:string,sessionId:string,lineItems?:unknown){
 const inline=priceIdFromLineItems(lineItems);
 const priceId=inline??priceIdFromLineItems(await retrieveStripeJson(env,`checkout/sessions/${encodeURIComponent(sessionId)}/line_items`));
 const credits=priceId==null?null:packCreditsForPrice(env,priceId);
 if(credits===null){
  // The session id is the Stripe-side anchor a founder searches for when
  // investigating a skipped grant; owner ids and emails never enter logs.
  console.error(JSON.stringify({event:'pack_grant_skipped',reason:priceId?'unknown_price':'price_unresolved',session:sessionId}));
  return;
 }
 // A sibling event's grant (or a redelivery) conflicts on checkout_session_id
 // and reads back empty — the no-op is the exactly-once guarantee at work.
 // PostgREST only honors resolution=ignore-duplicates here: it silently drops
 // unrecognized resolution values (lenient Prefer handling), which turned a
 // conflicted grant into a plain insert and a unique violation — the Nov 17
 // duplicate-replay 503. With the valid value a full conflict reads back [].
 await db(env,'storypress_pack_grants?on_conflict=checkout_session_id','POST',{owner_id:ownerId,checkout_session_id:sessionId,credits},{prefer:'return=representation, resolution=ignore-duplicates'});
}

// The session's recorded terms-of-service consent state (founder order,
// Nov 22). Tolerant of any shape Stripe may send — absent, null, a foreign
// enum value — everything but the exact string 'accepted' reads as not
// accepted, which fails closed at the provisioning gates below.
function tosState(session:{consent?:unknown}):string|undefined{
 const consent=session.consent as {terms_of_service?:unknown}|null|undefined;
 return typeof consent?.terms_of_service==='string'?consent.terms_of_service:undefined;
}

// Durable record of the buyer's ToS agreement, on the pack-grant ledger
// pattern: one row per checkout session (primary key), the conflict reads
// back empty on redeliveries and sibling events, and only the accepted state
// is ever recorded — a refusal provisions nothing, so there is nothing to
// store. The table exists only via the wave-9 migration; service_role only.
async function recordTosAgreement(env:Bindings,ownerId:string,sessionId:string){
 await db(env,'storypress_tos_agreements?on_conflict=checkout_session_id','POST',{owner_id:ownerId,checkout_session_id:sessionId,terms_of_service:'accepted'},{prefer:'return=representation, resolution=ignore-duplicates'});
}

export async function billingApi(request:Request,env:Bindings){
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 try{
  sameOrigin(request);
  const user=await identity(request,env);
  if(!user)return json({error:'Sign in to manage your plan.'},401);
  const input=billingInput.parse(JSON.parse(await request.text()));
  if(!billingConfigured(env)){
   // Dormancy (§2): without Stripe env nothing blocks and nothing crashes —
   // checkout and the portal refuse cleanly and status reports the free tier.
   if(input.action!=='status')throw new ServiceError('Online payment is not connected yet. Your stories remain fully available.',503);
   return json({billing:await billingStatus(env,user.id)});
  }
  if(input.action==='checkout')return json({url:await createCheckoutSession(env,user.id,user.email,input.mode,input.plan,input.language,new URL(request.url).origin,input.attribution)});
  if(input.action==='portal'){
   // Fail closed: without the app-written customer id there is nothing to
   // manage — a clean refusal, never a Stripe call with a guessed customer.
   const customerId=await readStripeCustomerId(env,user.id);
   if(!customerId)throw new ServiceError('Billing management opens after your first subscription checkout.',400,'portal_unavailable');
   return json({url:await createPortalSession(env,customerId,new URL(request.url).origin)});
  }
  // The rescue verifies the session server-side; a paid session belonging to
  // this owner flips the plan (subscription) or grants its pack credits
  // (payment). The browser's report of success is never trusted — only what
  // Stripe itself confirms here.
  const session=await retrieveCheckoutSession(env,input.sessionId);
  const sessionOwner=uuid.safeParse(session.metadata?.userId);
  if(session.payment_status==='paid'&&sessionOwner.success&&sessionOwner.data===user.id){
   // The same ToS fail-closed gate as the webhook (founder order, Nov 22):
   // an accepted agreement is recorded first, then — and only then — the
   // entitlement or pack grant lands. A refusal is a logged skip; nothing is
   // written, exactly like an unknown price.
   if(tosState(session)!=='accepted')console.error(JSON.stringify({event:'tos_consent_blocked',reason:'tos_not_accepted',session:session.id,via:'rescue'}));
   else if(session.mode==='subscription'){await recordTosAgreement(env,user.id,session.id);await applyEntitlement(env,user.id,sessionToWrite(session));}
   else{await recordTosAgreement(env,user.id,session.id);await applyPackGrantForSession(env,user.id,session.id,session.line_items);}
  }
  return json({billing:await billingStatus(env,user.id)});
 }catch(error){
  if(error instanceof ServiceError)return json({error:error.message,code:error.code},error.status);
  if(error instanceof z.ZodError||error instanceof SyntaxError)return json({error:'That request could not be read. Please refresh and try again.'},400);
  return json({error:'That step did not finish. Please try again.'},500);
 }
}

// ---- Webhooks: raw-body signature verification and idempotent effects ----

// Stripe's scheme: HMAC-SHA256 over `${timestamp}.${rawBody}`, hex-encoded in
// the stripe-signature header (t=<ts>,v1=<sig>). WebCrypto is used instead of
// node:crypto because the worker bundle targets platform:'browser', which does
// not resolve Node builtins — subtle provides the identical scheme on Node,
// Cloudflare Workers and Vercel. The digest covers the raw body read before
// any parsing; a tampered or missing signature changes no state.
const SIGNATURE_TOLERANCE_SECONDS=300;
const encoder=new TextEncoder();
async function hmacSha256Hex(key:string,payload:string){
 const cryptoKey=await crypto.subtle.importKey('raw',encoder.encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const digest=await crypto.subtle.sign('HMAC',cryptoKey,encoder.encode(payload));
 return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
// Constant-time content comparison; length differs only between distinct
// hex lengths, which the 64-hex shape check already filters out.
function timingSafeEqual(left:string,right:string){
 const a=encoder.encode(left),b=encoder.encode(right);
 if(a.length!==b.length)return false;
 let diff=0;
 for(let i=0;i<a.length;i++)diff|=a[i]!^b[i]!;
 return diff===0;
}
export async function verifyStripeSignature(raw:string,header:string|null,secret:string|undefined){
 if(!secret)throw new ServiceError('Payment webhooks are not configured yet. Nothing was processed.',503,'webhook_unconfigured');
 if(!header)throw new ServiceError('The webhook was not signed. Nothing was processed.',400,'webhook_invalid');
 const entries=header.split(',').map(part=>part.trim()).filter(Boolean).map(part=>{const eq=part.indexOf('=');return eq<0?[part,'']:[part.slice(0,eq).trim(),part.slice(eq+1).trim()];});
 const seconds=Number(entries.find(([key])=>key==='t')?.[1]);
 const provided=entries.filter(([key])=>key==='v1').map(([,value])=>value);
 if(!Number.isInteger(seconds)||Math.abs(Date.now()/1000-seconds)>SIGNATURE_TOLERANCE_SECONDS)throw new ServiceError('The webhook signature is outside the trusted window. Nothing was processed.',400,'webhook_invalid');
 if(!provided.length)throw new ServiceError('The webhook was not signed. Nothing was processed.',400,'webhook_invalid');
 const expected=await hmacSha256Hex(secret,`${seconds}.${raw}`);
 if(!provided.some(signature=>/^[0-9a-f]{64}$/i.test(signature)&&timingSafeEqual(signature.toLowerCase(),expected)))throw new ServiceError('The webhook signature could not be verified. Nothing was processed.',400,'webhook_invalid');
}

const webhookEvent=z.object({id:z.string().min(1).max(500),type:z.string().min(1).max(200),created:z.number().optional(),data:z.object({object:z.record(z.unknown())})});
const checkoutSessionObject=z.object({id:z.string(),mode:z.enum(['subscription','payment']),payment_status:z.string(),customer:z.string().nullable().optional(),customer_details:z.object({email:z.string().nullable().optional()}).nullable().optional(),metadata:z.record(z.string()).nullable().optional(),consent:z.unknown().nullable().optional(),subscription:z.string().nullable().optional()});
const subscriptionObject=z.object({status:z.string(),current_period_end:z.number().optional(),customer:z.string().nullable().optional(),metadata:z.record(z.string()).nullable().optional(),items:z.object({data:z.array(z.object({current_period_end:z.number().optional()}))}).nullable().optional()});
const invoiceObject=z.object({subscription:z.string().nullable().optional(),customer:z.string().nullable().optional(),customer_email:z.string().nullable().optional(),lines:z.object({data:z.array(z.object({period:z.object({end:z.number().optional()}).optional(),current_period:z.object({end:z.number().optional()}).optional()}))}).nullable().optional()});
// Statuses that end access; everything else stays a subscription in good
// standing (past_due rides its grace period per the spec's lifecycle table).
const CLOSING_STATUSES=['canceled','unpaid','incomplete_expired'];
const stripeTime=(seconds:number)=>new Date(seconds*1000).toISOString();

// Pure mapping from a webhook event to its billing effect — an entitlement
// write, a pack grant keyed on the checkout session, or null (no effect:
// unknown types, sessions still unpaid). Payment-mode sessions never write
// the plan: the session's price decides between a pack grant and a logged,
// stateless skip (fail closed, wave 8 §2). Never touches stories: writes
// target billing tables only, so a downgrade cannot delete or lock anything.
type BillingEffect={kind:'entitlement';write:EntitlementWrite;sessionId?:string}|{kind:'pack';sessionId:string}|{kind:'tos_refused';sessionId:string}|null;
function effectForEvent(type:string,obj:Record<string,unknown>):BillingEffect{
 if(type==='checkout.session.completed'||type==='checkout.session.async_payment_succeeded'){
  const session=checkoutSessionObject.parse(obj);
  if(session.payment_status!=='paid'&&session.payment_status!=='no_payment_required')return null;
  // ToS fail-closed gate (founder order, Nov 22): consent_collection requires
  // acceptance at hosted Checkout, so a paid session without an 'accepted'
  // consent must never provision — blocked like an unknown price: a logged,
  // stateless skip with no grant and no plan write.
  if(tosState(session)!=='accepted')return {kind:'tos_refused',sessionId:session.id};
  if(session.mode==='subscription')return {kind:'entitlement',write:{plan:'subscription',subscription_status:'active',...(session.customer?{stripe_customer_id:session.customer}:{})},sessionId:session.id};
  return {kind:'pack',sessionId:session.id};
 }
 if(type==='customer.subscription.updated'){
  const subscription=subscriptionObject.parse(obj);
  const periodEnd=subscription.current_period_end??subscription.items?.data?.[0]?.current_period_end;
  return {kind:'entitlement',write:{plan:CLOSING_STATUSES.includes(subscription.status)?'free':'subscription',subscription_status:subscription.status,...(periodEnd!==undefined?{current_period_end:stripeTime(periodEnd)}:{})}};
 }
 if(type==='customer.subscription.deleted')return {kind:'entitlement',write:{plan:'free',subscription_status:'canceled',current_period_end:null}};
 if(type==='invoice.paid'){
  const invoice=invoiceObject.parse(obj);
  if(!invoice.subscription)return null;
  const period=invoice.lines?.data?.[0]?.period?.end??invoice.lines?.data?.[0]?.current_period?.end;
  return {kind:'entitlement',write:{plan:'subscription',subscription_status:'active',...(period!==undefined?{current_period_end:stripeTime(period)}:{})}};
 }
 return null;
}

async function retrieveStripeJson(env:Bindings,path:string):Promise<Record<string,unknown>|null>{
 const response=await fetch(`${STRIPE_API}/v1/${path}`,{headers:{Authorization:`Bearer ${env.STRIPE_SECRET_KEY!}`},signal:AbortSignal.timeout(15000)});
 if(response.status===404)return null;
 if(!response.ok)throw new ServiceError('Payment could not be verified. Please try again shortly.',502);
 return await response.json().catch(()=>null) as Record<string,unknown>|null;
}

async function emailOwner(env:Bindings,email:string):Promise<string|null>{
 // Supabase admin lookup, service-role authenticated. An unmatched email is a
 // legitimate null; a failed lookup throws so Stripe retries while the
 // platform recovers. Last resort only — the app's sessions always carry
 // metadata.userId.
 const response=await fetch(`${supabase(env)}/auth/v1/admin/users?email=${encodeURIComponent(email)}`,{headers:{apikey:env.SUPABASE_SECRET_KEY!,Authorization:`Bearer ${env.SUPABASE_SECRET_KEY!}`},signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new ServiceError('The account for this payment could not be looked up. Please try again shortly.',503);
 const users=await response.json().catch(()=>null) as {users?:{id?:unknown;email?:unknown}[]}|null;
 const match=users?.users?.find(entry=>typeof entry.email==='string'&&entry.email.toLowerCase()===email.toLowerCase());
 return match&&typeof match.id==='string'&&uuid.safeParse(match.id).success?match.id:null;
}

async function customerOwner(env:Bindings,customer:unknown):Promise<string|null>{
 if(typeof customer!=='string'||!customer.startsWith('cus_'))return null;
 const data=await retrieveStripeJson(env,`customers/${encodeURIComponent(customer)}`);
 return typeof data?.email==='string'?emailOwner(env,data.email):null;
}

async function resolveEventOwner(env:Bindings,obj:Record<string,unknown>):Promise<string|null>{
 // 1. metadata.userId — how every session this app creates identifies its owner.
 const direct=uuid.safeParse((obj.metadata as {userId?:unknown}|null|undefined)?.userId);
 if(direct.success)return direct.data;
 // 2. Invoices carry no session metadata; the subscription object may.
 if(typeof obj.subscription==='string'&&obj.subscription.startsWith('sub_')){
  const subscription=await retrieveStripeJson(env,`subscriptions/${encodeURIComponent(obj.subscription)}`);
  const indirect=uuid.safeParse((subscription?.metadata as {userId?:unknown}|null|undefined)?.userId);
  if(indirect.success)return indirect.data;
  return customerOwner(env,subscription?.customer);
 }
 // 3. Last resort: an email on the event or its customer.
 const details=(obj.customer_details??null) as {email?:unknown}|null;
 const eventEmail=[obj.customer_email,details?.email].find(candidate=>typeof candidate==='string'&&candidate.includes('@')) as string|undefined;
 if(eventEmail)return emailOwner(env,eventEmail);
 return customerOwner(env,obj.customer);
}

export async function stripeWebhook(request:Request,env:Bindings){
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 try{
  // Invariant order (§3): raw body first, signature over `${t}.${raw}`, then
  // and only then JSON.parse. Nothing below can act on an unverified payload.
  const raw=await request.text();
  if(raw.length>1000000)return json({error:'This webhook payload is too large.'},413);
  await verifyStripeSignature(raw,request.headers.get('stripe-signature'),env.STRIPE_WEBHOOK_SECRET);
  const event=webhookEvent.parse(JSON.parse(raw));
  const effect=effectForEvent(event.type,event.data.object);
  if(!effect)return json({received:true,ignored:event.type});
  // Idempotency claim: the insert conflicts on event_id for redeliveries, so
  // a replay consumes nothing and writes nothing (§ acceptance: single
  // entitlement write per event). resolution=ignore-duplicates is the one
  // value PostgREST honors for DO NOTHING; a fully conflicted insert reads
  // back as an empty array.
  let claimed:unknown[]|null;
  try{
   claimed=await db(env,'storypress_billing_events?on_conflict=event_id','POST',{event_id:event.id},{prefer:'return=representation, resolution=ignore-duplicates'}) as unknown[]|null;
  }catch(error){
   // A non-OK insert is not proof the event is unprocessed: the claim row may
   // already exist. A SELECT decides — a present row is a redelivery (ack, no
   // effects); an absent row means storage genuinely failed and the error must
   // still 5xx so Stripe retries a truly-unprocessed event.
   if(!(error instanceof ServiceError))throw error;
   const rows=await db(env,`storypress_billing_events?event_id=eq.${encodeURIComponent(event.id)}&select=event_id`) as unknown[]|null;
   if(Array.isArray(rows)&&rows.length)return json({received:true,duplicate:true});
   throw error;
  }
  if(!Array.isArray(claimed)||!claimed.length)return json({received:true,duplicate:true});
  let growthOwner:string|null=null;
  try{
   const owner=await resolveEventOwner(env,event.data.object);
   // An owner that cannot be resolved is final (transient lookups throw
   // instead) — acknowledge without effects and keep the claim.
   if(!owner)return json({received:true,unmatched:true});
   // ToS fail-closed (founder order, Nov 22): a paid session without an
   // accepted consent provisions nothing. Acknowledged like a skip so Stripe
   // does not retry a permanent refusal; the log line is the founder's
   // search anchor (session id only — no owner ids or emails).
   if(effect.kind==='tos_refused'){
    console.error(JSON.stringify({event:'tos_consent_blocked',reason:'tos_not_accepted',session:effect.sessionId}));
    return json({received:true});
   }
   if(effect.kind==='entitlement'){
    // The agreement is recorded before the effect it authorizes: a failure
    // here releases the claim below and Stripe retries; the insert's
    // checkout_session_id key keeps retries and sibling events exactly-once.
    // Subscription-lifecycle events carry no session id — no agreement to
    // record; only checkout provisioning is consent-gated.
    if(effect.sessionId!==undefined)await recordTosAgreement(env,owner,effect.sessionId);
    await applyEntitlement(env,owner,effect.write);
   }else{
    // Pack grants record the agreement first, on the same ledger — a pack
    // buyer accepted ToS at hosted Checkout just as a subscriber did.
    await recordTosAgreement(env,owner,effect.sessionId);
    await applyPackGrantForSession(env,owner,effect.sessionId);
   }
   growthOwner=owner;
  }catch(error){
   // A swallowed 500 on the money path is an invisible bug: log the failure
   // (session id only — no owner ids or emails), then release the claim so
   // Stripe's redelivery reprocesses instead of skipping. Best-effort: if the
   // release itself fails, the checkout status rescue still repairs the
   // dominant money path.
   console.error(JSON.stringify({event:'stripe_webhook_error',type:event.type,session:event.data.object&&(event.data.object as {id?:unknown}).id}));
   try{await db(env,`storypress_billing_events?event_id=eq.${encodeURIComponent(event.id)}`,'DELETE');}
   catch{/* claim release failed; the primary error below still returns 5xx */}
   throw error;
  }
  // Growth engine (docs/GROWTH-ENGINE.md): only after the verified effect has
  // landed, and only when the engine env is set. It never throws and waits a
  // bounded few seconds at most, so it cannot fail or stall this webhook.
  if(growthOwner&&(effect.kind==='entitlement'||effect.kind==='pack'))await reportGrowthEvent(env,{id:event.id,type:event.type,created:event.created,object:event.data.object},effect.kind,growthOwner);
  return json({received:true});
 }catch(error){
  if(error instanceof ServiceError)return json({error:error.message,code:error.code},error.status);
  if(error instanceof z.ZodError||error instanceof SyntaxError)return json({error:'The webhook payload could not be read.',code:'webhook_payload'},400);
  return json({error:'The webhook did not finish. Nothing was acknowledged.'},500);
 }
}

