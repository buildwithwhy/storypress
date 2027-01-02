import {getCountries,getCountryCallingCode,parsePhoneNumberFromString,type CountryCode} from 'libphonenumber-js/min';
import type {Language} from './story';

// Phone sign-in primitives (founder decision Dec 28): everything here is pure
// — parse, format, mask, pick a default country — so the check script can
// exercise it without a network and the components stay thin.

// The picker's featured order (founder brief): the app's target markets
// first, then every other dialling region, name-sorted for the UI language.
const FEATURED:CountryCode[]=['GB','US','ES','MX','HK','TW','SG'];

// Regions this version cannot text (founder decision Jan 2): mainland China
// (+86) is a separate future product, and Twilio geo permissions block +86, so
// the number is kept out of the picker entirely and refused up front with its
// own message rather than sending a code that never arrives.
const UNSUPPORTED:CountryCode[]=['CN'];
export function isUnsupportedRegion(code:CountryCode|undefined):boolean{return !!code&&UNSUPPORTED.includes(code);}

export interface PhoneCountry{code:CountryCode;dial:string;}

let allCache:PhoneCountry[]|null=null;
function allCountries():PhoneCountry[]{
 if(!allCache)allCache=getCountries().filter(code=>!isUnsupportedRegion(code)).map(code=>({code,dial:getCountryCallingCode(code)}));
 return allCache;
}

// One cache per UI language; the sorted list is only recomputed when the
// language picker changes it.
const sortedCache=new Map<Language,PhoneCountry[]>();
export function phoneCountriesSorted(language:Language):PhoneCountry[]{
 let sorted=sortedCache.get(language);
 if(!sorted){
  const locale={en:'en',zh:'zh',es:'es'}[language];
  const names=new Intl.DisplayNames([locale],{type:'region'});
  const collator=new Intl.Collator(locale);
  const featured=FEATURED.map(code=>({code,dial:getCountryCallingCode(code)}));
  const rest=allCountries().filter(entry=>!FEATURED.includes(entry.code))
   .sort((a,b)=>collator.compare(names.of(a.code)??a.code,names.of(b.code)??b.code));
  sorted=[...featured,...rest];
  sortedCache.set(language,sorted);
 }
 return sorted;
}

export function countryName(code:CountryCode,language:Language):string{
 const key=language+':'+code;
 let name=NAME_CACHE.get(key);
 if(!name){
  try{name=new Intl.DisplayNames([{en:'en',zh:'zh',es:'es'}[language]],{type:'region'}).of(code)||code;}
  catch{name=code;}
  NAME_CACHE.set(key,name);
 }
 return name;
}
const NAME_CACHE=new Map<string,string>();

export function countryFlag(code:CountryCode):string{
 return String.fromCodePoint(...[...code].map(char=>0x1f1e6+char.charCodeAt(0)-65));
}

// Browser locale first (en-US → US, zh-TW → TW, es-MX → MX, en-SG → SG …),
// then the UI language's default (en → GB, zh → GB, es → ES). zh-CN is not
// mapped: mainland China is unsupported in this version, so a zh-CN browser
// falls through to its next locale or the fallback.
const LANGUAGE_FALLBACK:Record<Language,CountryCode>={en:'GB',zh:'GB',es:'ES'};
const REGION_MAP:Record<string,CountryCode>={
 'en-GB':'GB','en-US':'US','en-SG':'SG',
 'es-ES':'ES','es-MX':'MX',
 'zh-HK':'HK','zh-TW':'TW','zh-SG':'SG',
};
export function defaultCountry(language:Language,locales:readonly string[]):CountryCode{
 for(const tag of locales){
  const match=/^([a-z]{2,3})[-_]([a-z]{2,4})/i.exec(tag.trim());
  if(!match)continue;
  const code=REGION_MAP[`${match[1].toLowerCase()}-${match[2].toUpperCase()}`];
  if(code)return code;
 }
 return LANGUAGE_FALLBACK[language];
}

export type PhoneParse={ok:true;e164:string;country:CountryCode}|{ok:false;reason:'invalid'|'unsupported'};

// Accepts anything a person would type into the field — national form
// ('07911 123456'), international form ('+44 7911 123456'), punctuated — and
// answers in strict E.164. The country picker supplies the default region;
// an explicit '+…' prefix always wins over it.
export function normalizePhone(raw:string,country:CountryCode):PhoneParse{
 const trimmed=raw.trim();
 if(!trimmed)return{ok:false,reason:'invalid'};
 const parsed=parsePhoneNumberFromString(trimmed,country);
 if(!parsed||!parsed.isValid())return{ok:false,reason:'invalid'};
 if(isUnsupportedRegion(parsed.country)||parsed.countryCallingCode==='86')return{ok:false,reason:'unsupported'};
 return{ok:true,e164:parsed.number,country:parsed.country??country};
}

// The masked display for account surfaces: the calling code in full, every
// digit of the national number hidden except the last few. Digit groups are
// formed from the right, so the readable tail always stays together.
export function maskPhone(e164:string):string{
 const parsed=parsePhoneNumberFromString(e164);
 if(!parsed)return e164;
 const national=parsed.nationalNumber;
 const keep=Math.min(4,Math.ceil(national.length/2));
 const hidden=national.slice(0,national.length-keep).replace(/\d/g,'•');
 const body=hidden+national.slice(national.length-keep);
 const groups=[];
 for(let index=body.length;index>0;index-=4)groups.unshift(body.slice(Math.max(0,index-4),index));
 return `+${parsed.countryCallingCode} ${groups.join(' ')}`;
}

// Build-time public flag gating WhatsApp delivery (scripts/bundle.mjs inlines
// process.env.STORYPRESS_WHATSAPP_SIGN_IN into the client bundle). Unset or
// empty means off: WhatsApp ships hidden until the founder's WhatsApp Business
// sender exists (Meta business verification) and the variable is set at build.
export function whatsAppSignInEnabled(value:string|undefined):boolean{
 return ['on','true','1'].includes((value??'').trim().toLowerCase());
}
export const whatsAppSignIn=whatsAppSignInEnabled(process.env.STORYPRESS_WHATSAPP_SIGN_IN);