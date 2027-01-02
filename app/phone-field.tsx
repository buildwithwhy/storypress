import {useMemo} from 'react';
import {countryFlag,countryName,phoneCountriesSorted} from '../lib/phone';
import type {CountryCode} from 'libphonenumber-js/min';
import type {Language} from '../lib/story';

// The country picker + number input pair shared by phone sign-in and the
// billing page's phone management. The picker's options render flag, local
// country name (Intl.DisplayNames, so en/zh/es localization is native), and
// dial code; the input takes anything a person types and the caller
// normalizes it to E.164 on submit.
export function PhoneField({language,country,onCountry,phone,onPhone,countryLabel,phoneLabel,disabled,idPrefix}:{language:Language;country:CountryCode;onCountry:(code:CountryCode)=>void;phone:string;onPhone:(value:string)=>void;countryLabel:string;phoneLabel:string;disabled?:boolean;idPrefix:string}){
 const countries=useMemo(()=>phoneCountriesSorted(language),[language]);
 return <div className="phone-input-row">
  <label className="sr-only" htmlFor={`${idPrefix}-country`}>{countryLabel}</label>
  <select id={`${idPrefix}-country`} className="phone-country" value={country} disabled={disabled} onChange={e=>onCountry(e.target.value as CountryCode)}>
   {countries.map(entry=><option key={entry.code} value={entry.code}>{countryFlag(entry.code)} {countryName(entry.code,language)} +{entry.dial}</option>)}
  </select>
  <label className="sr-only" htmlFor={`${idPrefix}-number`}>{phoneLabel}</label>
  <input id={`${idPrefix}-number`} type="tel" autoComplete="tel" spellCheck={false} required disabled={disabled} value={phone} maxLength={25} onChange={e=>onPhone(e.target.value)}/>
 </div>;
}
