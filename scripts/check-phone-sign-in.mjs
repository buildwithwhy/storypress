// Phone sign-in checks (founder brief Dec 28). Everything runs against local
// fixtures only — no real Supabase project, no SMS, no email is ever sent.
// Covers:
//   1. E.164 normalization and the country defaults (lib/phone.ts).
//   2. The hidden-when-disabled rule: the option only reports available when
//      Supabase's public /auth/v1/settings reports phone sign-in configured.
//   3. The null-email paths: phone-only accounts carry no email, the account
//      payload maps them safely, and Stripe checkout omits customer_email.
//   4. en/zh/es copy parity for both new copy modules.
//   5. The WhatsApp build-time flag: unset/empty hides the toggle entirely
//      (phone sign-in itself still offered); only an affirmative value shows it.
import assert from 'node:assert/strict';
import {build} from 'esbuild';

// ---- Network fixture -------------------------------------------------------
// A single mock fetch answers the supabase-js client, the settings probe and
// the Stripe checkout API. `settingsMode` flips the hidden-when-disabled rule.
let settingsMode='enabled';
const stripeCalls=[];
const PHONE_ONLY_USER={id:'11111111-1111-4111-8111-111111111111',phone:'+85291234567'};
const accessToken='fixture.'+Buffer.from(JSON.stringify({sub:PHONE_ONLY_USER.id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.signature';
globalThis.location={origin:'https://phone-fixture.example.test'};
globalThis.fetch=async(input,init={})=>{
 const url=String(input);
 if(url==='/api/account')return Response.json({user:null,supabase:{url:'https://phone-fixture.supabase.invalid',key:'fixture-public'},storage:true,linkSharing:false,dailyUnits:40,billing:{configured:false,plan:'free',addons:[],storiesCreated:0,freeStoryLimit:3,subscriptionStoriesThisMonth:0,packCreditsRemaining:0},pricing:null});
 if(url.includes('/auth/v1/settings')){
  if(settingsMode==='disabled')return Response.json({external:{email:true,google:false},disable_signup:false});
  if(settingsMode==='no_provider')return Response.json({external:{email:true,phone:true},disable_signup:false});
  if(settingsMode==='error')return new Response('boom',{status:500});
  return Response.json({external:{email:true,phone:true},sms_provider:'twilio',disable_signup:false});
 }
 if(url.includes('/auth/v1/otp'))return Response.json({});
 if(url.includes('/auth/v1/verify'))return Response.json({access_token:accessToken,refresh_token:'fixture-refresh',token_type:'bearer',expires_in:3600,user:PHONE_ONLY_USER});
 if(url.includes('/auth/v1/user'))return Response.json(PHONE_ONLY_USER);
 if(url.includes('/api.stripe.com')){stripeCalls.push(new URLSearchParams(init.body||''));return Response.json({url:'https://checkout.stripe.com/c/pay/fixturesession'});}
 throw new Error('Unexpected network request in fixture: '+url);
};

// ---- 1. Pure phone helpers -------------------------------------------------
const lib=await (async()=>{
 const result=await build({entryPoints:['lib/phone.ts'],bundle:true,write:false,platform:'node',format:'esm'});
 return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
})();
// Each brief market, in the form a person would actually type.
const cases=[
 ['07911 123456','GB','+447911123456'],
 ['+44 7911 123456','US','+447911123456'],
 ['(650) 555-1234','US','+16505551234'],
 ['612 345 678','ES','+34612345678'],
 ['55 1234 5678','MX','+525512345678'],
 ['9123 4567','HK','+85291234567'],
 ['912 345 678','TW','+886912345678'],
 ['9123 4567','SG','+6591234567'],
];
for(const [raw,country,e164] of cases){
 const parsed=lib.normalizePhone(raw,country);
 assert.ok(parsed.ok,`${raw} (${country}) should parse`);
 assert.equal(parsed.e164,e164,`${raw} (${country}) normalizes to E.164`);
}
for(const bad of ['','07911','123456789012345','not a phone','+44 1234']){
 assert.equal(lib.normalizePhone(bad,'GB').ok,false,`"${bad}" must be refused`);
}
// Mainland China (+86) is unsupported in this version: refused with its own
// reason whether typed in national or international form, and absent from the
// picker, so no code is ever requested for it.
for(const [raw,country] of [['138 0013 8000','CN'],['+86 138 0013 8000','GB'],['+8613800138000','US']]){
 const parsed=lib.normalizePhone(raw,country);
 assert.ok(!parsed.ok&&parsed.reason==='unsupported',`${raw} is refused as an unsupported region`);
}
assert.equal(lib.normalizePhone('07911','GB').reason,'invalid','a malformed number stays invalid, not unsupported');
// An international prefix typed by hand wins over the picker's country.
const typed=lib.normalizePhone('+821012345678','GB');
assert.ok(typed.ok&&typed.e164==='+821012345678','explicit + prefix wins over the picker');
// Country defaults: browser locale first, UI language fallback second.
assert.equal(lib.defaultCountry('en',['en-US']),'US');
assert.equal(lib.defaultCountry('en',['en-GB']),'GB');
assert.equal(lib.defaultCountry('en',['en-SG']),'SG');
assert.equal(lib.defaultCountry('es',['es-MX']),'MX');
assert.equal(lib.defaultCountry('es',['es-ES']),'ES');
assert.equal(lib.defaultCountry('zh',['zh-TW']),'TW');
assert.equal(lib.defaultCountry('zh',['zh-HK']),'HK');
assert.equal(lib.defaultCountry('zh',['zh-CN','en-US']),'US','zh-CN is not mapped; the next locale wins');
assert.equal(lib.defaultCountry('zh',['zh-CN']),'GB','a zh-CN-only browser falls back, never to CN');
assert.equal(lib.defaultCountry('en',['fr-FR','en-US']),'US','first mapped locale wins');
assert.equal(lib.defaultCountry('en',[]),'GB');
assert.equal(lib.defaultCountry('zh',[]),'GB');
assert.equal(lib.defaultCountry('es',[]),'ES');
// Masking: calling code visible, only the tail digits readable.
const masked=lib.maskPhone('+447911123456');
assert.ok(masked.startsWith('+44 '),masked);
assert.ok(masked.endsWith('3456'),masked);
assert.ok(!masked.includes('79111'),masked);
assert.equal(lib.maskPhone(''),'');
// The featured markets lead the picker; the full dialling region list follows.
const list=lib.phoneCountriesSorted('en');
assert.equal(list[0].code,'GB');
for(const code of ['US','ES','MX','HK','TW','SG'])assert.ok(list.findIndex(e=>e.code===code)<8,`${code} stays featured`);
assert.ok(list.length>150,'the full country list is present');
for(const language of ['en','zh','es'])assert.ok(!lib.phoneCountriesSorted(language).some(e=>e.code==='CN'),`mainland China is not offered in the ${language} picker`);
assert.equal(lib.countryName('GB','zh'),'英国');

// ---- 2 + 3. Client behavior against the fixture ----------------------------
const client=await (async()=>{
 const result=await build({entryPoints:['lib/account-client.ts'],bundle:true,write:false,platform:'node',format:'esm'});
 return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
})();
const observed=[];
const account=await client.setupAccount(next=>observed.push(next));
assert.ok(account.config.supabase,'the fixture reports Supabase configured');

// Hidden when disabled: no phone provider → not available.
settingsMode='disabled';
assert.equal(await client.phoneSignInSettings(),false,'phone disabled → hidden');
settingsMode='no_provider';
assert.equal(await client.phoneSignInSettings(),false,'phone flag on but no SMS provider → hidden');
settingsMode='error';
assert.equal(await client.phoneSignInSettings(),false,'a settings read failure → hidden, never broken');
settingsMode='enabled';
assert.equal(await client.phoneSignInSettings(),true,'phone + sms_provider → shown');

// Wrong code length never reaches the provider.
await assert.rejects(client.verifyPhoneCode('+447911123456','12'),/Enter the code/);
// Correct code verifies as type 'sms' against the phone.
const captured={};
globalThis.fetch=(async(input,init={})=>{
 const url=String(input);
 if(url.includes('/auth/v1/verify')){captured.verify=JSON.parse(init.body);return Response.json({access_token:accessToken,refresh_token:'fixture-refresh',token_type:'bearer',expires_in:3600,user:PHONE_ONLY_USER});}
 if(url==='/api/account')return Response.json({user:PHONE_ONLY_USER,supabase:{url:'https://phone-fixture.supabase.invalid',key:'fixture-public'},storage:true,linkSharing:false,dailyUnits:40,billing:{configured:false,plan:'free',addons:[],storiesCreated:0,freeStoryLimit:3,subscriptionStoriesThisMonth:0,packCreditsRemaining:0},pricing:null});
 if(url.includes('/auth/v1/otp')){captured.otp=captured.otp||[];captured.otp.push(JSON.parse(init.body));return Response.json({});}
 if(url.includes('/auth/v1/settings'))return Response.json({external:{phone:true},sms_provider:'twilio'});
 if(url.includes('/auth/v1/user'))return Response.json(PHONE_ONLY_USER);
 throw new Error('Unexpected network request in fixture: '+url);
});
await client.signInWithPhone('+447911123456','sms');
await client.signInWithPhone('+525512345678','whatsapp');
assert.equal(captured.otp[0].phone,'+447911123456','the OTP request carries the E.164 phone');
assert.equal(captured.otp[0].channel,'sms','the default channel is sms');
assert.equal(captured.otp[1].channel,'whatsapp','the WhatsApp option sends channel whatsapp');
await client.verifyPhoneCode('+447911123456','123 456');
assert.equal(captured.verify.phone,'+447911123456','verification uses the phone');
assert.equal(captured.verify.token,'123456','verification uses the digits-only token');
assert.equal(captured.verify.type,'sms','verification verifies as type sms');
assert.ok(observed.some(next=>next?.id===PHONE_ONLY_USER.id&&next?.phone==='+85291234567'),'the signed-in account carries the phone');
const accountUser=observed[observed.length-1];
assert.equal(accountUser.email||'','','a phone-only account has no email');

// Phone-change and receipts-email requests (billing page flows).
await client.requestPhoneChange('+34612345678');
const changeCalls=[];
globalThis.fetch=(async(input,init={})=>{
 const url=String(input);
 if(url.includes('/auth/v1/user')){changeCalls.push({url,method:init.method,body:init.body?JSON.parse(init.body):null});return Response.json(PHONE_ONLY_USER);}
 if(url.includes('/api.stripe.com')){stripeCalls.push(new URLSearchParams(init.body||''));return Response.json({url:'https://checkout.stripe.com/c/pay/fixturesession'});}
 if(url==='/api/account')return Response.json({user:PHONE_ONLY_USER,supabase:{url:'https://phone-fixture.supabase.invalid',key:'fixture-public'},storage:true,linkSharing:false,dailyUnits:40,billing:{configured:false,plan:'free',addons:[],storiesCreated:0,freeStoryLimit:3,subscriptionStoriesThisMonth:0,packCreditsRemaining:0},pricing:null});
 throw new Error('Unexpected network request in fixture: '+url);
});
await client.requestPhoneChange('+34612345678');
await assert.rejects(client.requestEmailChange('not-an-email'),/valid/);
await client.requestEmailChange('receipts@example.test');
const updateUserCalls=changeCalls.filter(entry=>entry.method==='PUT'||entry.method==='PATCH'||entry.method==='POST');
assert.equal(updateUserCalls[0].body.phone,'+34612345678','requestPhoneChange posts the E.164 phone');
assert.equal(updateUserCalls[1].body.email,'receipts@example.test','requestEmailChange posts the trimmed email');

// ---- 3b. Stripe checkout with a phone-only owner ---------------------------
const server=await (async()=>{
 const result=await build({entryPoints:['server/billing.ts'],bundle:true,write:false,platform:'node',format:'esm'});
 return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
})();
const env={STRIPE_SECRET_KEY:'sk_test_fixture',STRIPE_PRICE_SUBSCRIPTION_MONTHLY:'price_monthly',STRIPE_PRICE_SUBSCRIPTION_ANNUAL:'price_annual',STRIPE_PRICE_PACK_30:'price_pack30',STRIPE_PRICE_PACK_100:'price_pack100'};
stripeCalls.length=0;
await server.createCheckoutSession(env,PHONE_ONLY_USER.id,'','payment','pack30','en','https://phone-fixture.example.test');
assert.ok(stripeCalls.length===1,'one Stripe checkout call');
assert.ok(!stripeCalls[0].has('customer_email'),'a phone-only owner sends no customer_email — Stripe collects one itself');
await server.createCheckoutSession(env,PHONE_ONLY_USER.id,'buyer@example.test','payment','pack30','en','https://phone-fixture.example.test');
assert.equal(stripeCalls[1].get('customer_email'),'buyer@example.test','an emailed owner still passes customer_email');
assert.ok(!stripeCalls[0].has('subscription_data[metadata][userId]'),'a one-time pack checkout carries no subscription_data');
// A phone-only subscriber's renewals and cancellations must resolve without an
// email lookup: the subscription itself carries the owner's id.
await server.createCheckoutSession(env,PHONE_ONLY_USER.id,'','subscription','monthly','en','https://phone-fixture.example.test');
assert.equal(stripeCalls[2].get('subscription_data[metadata][userId]'),PHONE_ONLY_USER.id,'a subscription checkout stamps the owner id onto the subscription');
assert.ok(!stripeCalls[2].has('customer_email'),'a phone-only subscriber sends no customer_email either');

// Two standalone bundles (no splitting: the copy modules share no runtime
// imports, only the erased Language type). Extra esbuild options (jsx, define)
// let callers compile app components with build-time flags baked in.
async function bundleModule(entry,opts={}){
 const result=await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'esm',...opts});
 return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
}
const {phoneSignInCopy}=await bundleModule('lib/phone-sign-in-copy.ts');
const {billingPhoneCopy}=await bundleModule('lib/billing-phone-copy.ts');
const keySet=record=>Object.keys(record).sort().join(',');
assert.equal(keySet(phoneSignInCopy.en),keySet(phoneSignInCopy.zh),'phoneSignInCopy en/zh key parity');
assert.equal(keySet(phoneSignInCopy.en),keySet(phoneSignInCopy.es),'phoneSignInCopy en/es key parity');
for(const key of Object.keys(phoneSignInCopy.en)){
 for(const language of ['zh','es'])assert.ok(phoneSignInCopy[language][key],`phoneSignInCopy.${key} exists in ${language}`);
}
assert.equal(Object.keys(billingPhoneCopy.en).sort().join(','),Object.keys(billingPhoneCopy.zh).sort().join(','),'billingPhoneCopy en/zh key parity');
assert.equal(Object.keys(billingPhoneCopy.en).sort().join(','),Object.keys(billingPhoneCopy.es).sort().join(','),'billingPhoneCopy en/es key parity');
for(const key of Object.keys(billingPhoneCopy.en)){
 for(const language of ['zh','es'])assert.ok(billingPhoneCopy[language][key],`billingPhoneCopy.${key} exists in ${language}`);
}

// ---- 4. WhatsApp build-time flag (founder revision) -------------------------
// The flag is compiled in by scripts/bundle.mjs; unset or empty must hide the
// WhatsApp toggle entirely while the phone option itself stays offered.
const {whatsAppSignInEnabled}=await bundleModule('lib/phone.ts');
assert.equal(whatsAppSignInEnabled(undefined),false,'flag unset → WhatsApp off');
assert.equal(whatsAppSignInEnabled(''),false,'flag empty → WhatsApp off');
assert.equal(whatsAppSignInEnabled('off'),false,'flag not affirmative → WhatsApp off');
assert.equal(whatsAppSignInEnabled('false'),false,'flag false → WhatsApp off');
assert.equal(whatsAppSignInEnabled('on'),true,'flag on → WhatsApp on');
assert.equal(whatsAppSignInEnabled(' TRUE '),true,'flag accepts true, any case/spacing');
assert.equal(whatsAppSignInEnabled('1'),true,'flag accepts 1');

// Render the actual entry screen with the flag compiled in — two bundles,
// exactly like two builds. Off: no toggle, no WhatsApp copy, SMS channel only;
// the phone option itself still renders. React is external and the bundle is
// imported from a temp file inside the repo so the component shares ONE react
// instance with react-test-renderer (a data: URL cannot resolve bare imports).
import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const React=(await import('react')).default;
const {default:TestRenderer}=await import('react-test-renderer');
async function renderPhoneEntry(flag){
 const tmp=`.tmp-phone-check-${flag||'off'}.mjs`;
 await build({entryPoints:['app/phone-sign-in.tsx'],bundle:true,write:true,outfile:tmp,platform:'node',format:'esm',jsx:'automatic',external:['react','react-dom','lucide-react'],define:{'process.env.NODE_ENV':'"production"','process.env.STORYPRESS_WHATSAPP_SIGN_IN':JSON.stringify(flag)}});
 try{
  const mod=await import(pathToFileURL(tmp).href);
  const renderer=TestRenderer.create(React.createElement(mod.PhoneSignIn,{language:'en',disabled:false,onPrepareSignIn:()=>()=>{},onPending:()=>{}}));
  const tree=JSON.stringify(renderer.toJSON());
  renderer.unmount();
  return tree;
 }finally{await fs.unlink(tmp).catch(()=>{});}
}
const flagOffTree=await renderPhoneEntry('');
assert.ok(flagOffTree.includes('Continue with phone'),'flag unset → phone sign-in still offered');
assert.ok(!flagOffTree.includes('phone-channel-toggle'),'flag unset → no WhatsApp toggle rendered');
assert.ok(!flagOffTree.includes('Send by WhatsApp instead'),'flag unset → no WhatsApp copy');
const flagOnTree=await renderPhoneEntry('on');
assert.ok(flagOnTree.includes('phone-channel-toggle'),'flag on → WhatsApp toggle present');
assert.ok(flagOnTree.includes('Send by WhatsApp instead'),'flag on → WhatsApp toggle copy');

account.dispose();
console.log('Passed: E.164 normalization across all brief markets, invalid-number refusals, locale-driven country defaults, masked display, hidden-when-disabled (no provider / no SMS provider / settings failure), OTP + verify request shapes, phone-only account mapping, phone-change and receipts-email requests, Stripe checkout without customer_email for phone-only owners, en/zh/es copy parity, and the WhatsApp build-time flag (unset/empty hides the toggle with phone sign-in still offered; on shows it). Provider and Stripe fully mocked; no SMS or email sent.');

