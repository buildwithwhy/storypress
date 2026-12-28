import {useEffect,useRef,useState,type ReactNode} from 'react';
import {Share2,Link,Lock,Check,X,ArrowRight} from 'lucide-react';
import {type Story,storySchema} from '../lib/story';
import {downloadableEdition} from '../lib/edition-download';
import {accountRequest,signInWithGoogle,signOut,type AccountConfig} from '../lib/account-client';
import {sharingCopy} from '../lib/sharing-copy';
import {shareFlowCopy} from '../lib/share-flow-copy';
import {readImportableDraft,type DraftSnapshot} from '../lib/draft-handoff';
import {ConfirmDialog} from './confirm-dialog';
import {confirmCopy,draftPreviewLabel} from '../lib/confirm-copy';
import {type SavedStory} from '../lib/story-saver';
import {saveCopy} from '../lib/save-copy';
import {editionRowNote,parseStoryRows,type StoryListRow} from '../lib/editions';
import {startCheckout,startBillingPortal,type CheckoutPlan} from '../lib/billing-client';
import {type BillingStatus} from '../lib/billing';
import {paywallCopy} from '../lib/paywall-copy';
import {purchaseCopy} from '../lib/purchase-copy';
import {EmailSignIn} from './email-sign-in';
import {PhoneSignIn,usePhoneSignInAvailable} from './phone-sign-in';
import {maskPhone} from '../lib/phone';
import {readerCopy} from '../lib/reader';
import {artifactSharePayload,shareSheetAvailable} from '../lib/share-payload';
export function Sharing({story,config,saved,onSave,onSaveSeparate,onChangeSharing,onLoad,onNew,onDelete,onPrepareSignIn,onRestoreEarlier,accountError,accountOnly=false,onClose,onViewPlans,cardsTrigger,signInContext='story',planFirst=false,returnTo}:{story:Story;config:AccountConfig;saved:SavedStory|null;onSave:()=>Promise<SavedStory|null>;onSaveSeparate:()=>Promise<void>;onChangeSharing:(action:'share'|'private')=>Promise<SavedStory>;onLoad:(s:Story,saved:SavedStory|null)=>Promise<void>;onNew:()=>Promise<void>;onDelete:(id:string)=>Promise<void>;storageKey:string;onPrepareSignIn:(email?:string)=>()=>void;onRestoreEarlier?:()=>void;accountError?:string;accountOnly?:boolean;onClose?:()=>void;onViewPlans?:()=>void;cardsTrigger?:ReactNode;signInContext?:'story'|'account';planFirst?:boolean;returnTo?:string;}){
 const c={...sharingCopy[story.language],...shareFlowCopy[story.language]},sc=saveCopy[story.language];const [pending,setPending]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[emailPending,setEmailPending]=useState(false),[phonePending,setPhonePending]=useState(false),[rows,setRows]=useState<StoryListRow[]>([]);
 const user=config.supabase?config.user:null,linkField=useRef<HTMLInputElement>(null);
 const phoneAvailable=usePhoneSignInAvailable(!!config.supabase);
 const cc=confirmCopy[story.language];
 // The in-app confirm surface (device-draft privacy): draft import and
 // sign-out each ask through ConfirmDialog instead of native confirm().
 const [dialog,setDialog]=useState<null|{kind:'import';draft:DraftSnapshot}|{kind:'logout'}>(null);
 const url=saved?.share_token?`${location.origin}/s/${saved.share_token}`:'';
 async function run(fn:()=>Promise<void>){setPending(true);setNotice('');setError('');try{await fn();}catch(e){if((e as Error).name!=='AbortError')setError((e as Error).message);}finally{setPending(false);}}
 async function refresh(){if(user){const data=await accountRequest();setRows(parseStoryRows(data.stories));}}
 useEffect(()=>{if(accountOnly)void run(refresh);},[user?.id,accountOnly]);
 async function newspaperFile(){return new File([await downloadableEdition(story)],'storypress-keepsake.html',{type:'text/html'});}
 async function download(){const file=await newspaperFile(),href=URL.createObjectURL(file),a=document.createElement('a');a.href=href;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);setNotice(c.fileSaved);}
 // Wave 6: one "Share keepsake" action. Send and download built the identical
 // storypress-keepsake.html, so they merge: the native sheet shares the file
 // where the browser can share files, and the download is the fallback.
 async function shareKeepsake(){const file=await newspaperFile();if(shareSheetAvailable([file]))await navigator.share(artifactSharePayload([file],story.paper!.headline));else await download();}
 async function copyLinkTo(link:string){try{await navigator.clipboard.writeText(link);setNotice(c.copied);}catch{linkField.current?.focus();linkField.current?.select();setNotice(c.copyManual);}}
 // Wave 6: "Share link" always publishes first — the PATCH refreshes the
 // shared snapshot and bumps the revision — then shares the fresh /s/ url.
 // The label never flips on url presence; every press re-shares the latest
 // edition, and the clipboard is the fallback when no share sheet exists.
 async function shareLink(){const next=await onChangeSharing('share');const link=next.share_token?`${location.origin}/s/${next.share_token}`:url;if(!navigator.share)return copyLinkTo(link);try{await navigator.share({url:link,title:story.paper?.headline||c.sharedTitle});}catch(e){if((e as Error).name!=='AbortError')return copyLinkTo(link);}setNotice(c.linkReady);}
 return <section className="sharing-panel no-print" aria-label={c.account}>
 {onClose&&<button className="icon-button close" onClick={onClose} aria-label={c.close}><X size={21}/></button>}
 {/* Wave 6 rework: the paper share panel is exactly one small brand line
   above the three stacked actions — no heading, no paragraphs. The account
   modal keeps its own header. */}
 {accountOnly?<><p className="eyebrow">{c.account}</p><h2>{c.title}</h2><p>{c.private}</p></>:<p className="eyebrow">{c.brand}</p>}
 {/* Wave 6 share column: exactly three stacked full-width actions. The
   standing help paragraphs left the group — feedback lives in the transient
   notice line only. */}
 {!accountOnly&&<div className="sharing-actions sharing-actions--stack">{cardsTrigger}<button className="secondary" disabled={!story.approved||pending} onClick={()=>void run(shareKeepsake)}><Share2 size={17}/>{c.shareKeepsake}</button>{user&&config.linkSharing&&<button className="primary" disabled={!story.approved||pending} onClick={()=>void run(shareLink)}><Link size={17}/>{c.shareLink}</button>}</div>}
 {!config.storage?<p className="account-note">{c.notReady}</p>:!user?<><p className="account-note">{signInContext==='account'?purchaseCopy[story.language].accountSignInHelp:c.googleHelp}</p><p className="account-note">{purchaseCopy[story.language].accountMadeForYou}</p><button type="button" className="secondary wide google-sign-in" disabled={pending||emailPending||phonePending} onClick={()=>void run(async()=>{const cancelHandoff=onPrepareSignIn();try{await signInWithGoogle(returnTo);}catch(problem){cancelHandoff();throw problem;}})}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>{c.googleLogin}</button><EmailSignIn language={story.language} disabled={pending} onPrepareSignIn={onPrepareSignIn} onPending={setEmailPending}/>{phoneAvailable===true&&<PhoneSignIn language={story.language} disabled={pending} onPrepareSignIn={onPrepareSignIn} onPending={setPhonePending}/>}</>:<>
 {/* Wave 6 rework: the explicit save button is gone. Every signed-in story
   auto-saves — a 700ms debounced flush on every change, a flush on pagehide
   and navigation, and the error banner with Retry when the flush fails — so
   nothing could persist only through that button. */}
 {accountOnly&&<p className="account-email"><Lock size={15}/>{user.email}</p>}
 {!accountOnly&&url&&<div className="share-link"><label className="sr-only" htmlFor="published-story-link">{readerCopy[story.language].link}</label><input id="published-story-link" ref={linkField} type="url" value={url} readOnly spellCheck={false} dir="ltr" onFocus={e=>e.currentTarget.select()}/><div className="sharing-actions"><a className="secondary" href={url} target="_blank" rel="noreferrer">{c.openReader}</a></div><button className="text-button" disabled={pending} onClick={()=>void run(async()=>{await onChangeSharing('private');})}>{c.off}</button></div>}
 {accountOnly&&<><p className="account-note">{sc.listHelp}</p><button className="primary" disabled={pending} onClick={()=>void run(onNew)}>{sc.startNew}</button><p className="quiet left">{c.allowance}</p><UpgradePanel billing={config.billing} language={story.language} ownerTree planFirst={planFirst} onViewPlans={onViewPlans}/><div className="saved-stories">{rows.length?rows.map(row=><div className="saved-story" key={row.id}><strong>{row.title}{editionRowNote(row,rows,story.language)&&<span className="saved-story-edition">{editionRowNote(row,rows,story.language)}</span>}</strong><button className="text-button" disabled={pending} onClick={()=>{void run(async()=>{await onSave();const data=await accountRequest(undefined,row.id);await onLoad(storySchema.parse(data.data),data);onClose?.();});}}>{c.open}</button><button className="text-button" disabled={pending} onClick={()=>{if(!confirm(c.confirmDelete))return;void run(async()=>{await onDelete(row.id);await refresh();});}}>{c.delete}</button></div>):<p>{sc.empty}</p>}</div>
 <div className="sharing-actions">{onRestoreEarlier&&<button className="text-button" disabled={pending} onClick={onRestoreEarlier}>{c.earlierDraft}</button>}<button className="text-button" disabled={pending} onClick={()=>{
 const device=readImportableDraft(localStorage,user?.id);
 // A draft owned by another account (or no draft at all) is invisible here —
 // the button offers nothing rather than importing a stranger's words
 // (device-draft privacy).
 if(device)setDialog({kind:'import',draft:device});}}>{c.import}</button><button className="text-button" disabled={pending} onClick={()=>setDialog({kind:'logout'})}>{c.logout}</button></div></>}
 </>}
 {accountError&&<div><p role="alert" className="error">{sc.error} {accountError}</p>{user&&<><p>{sc.separateHelp}</p><button className="secondary" disabled={pending} onClick={()=>void run(async()=>{await onSaveSeparate();await refresh();setNotice(c.saved);})}>{sc.saveSeparate}</button></>}</div>}
 {dialog&&<ConfirmDialog title={dialog.kind==='import'?c.importConfirm:c.confirmLogout} body={dialog.kind==='import'?cc.consentBody:undefined} detail={dialog.kind==='import'?draftPreviewLabel(story.language,dialog.draft):undefined} confirmLabel={dialog.kind==='import'?cc.accept:c.logout} cancelLabel={cc.cancel} onConfirm={()=>{const current=dialog;setDialog(null);if(current.kind==='import')void run(async()=>{await onLoad(storySchema.parse(current.draft.story),null);onClose?.();});else void run(async()=>{await onSave();await signOut();});}} onCancel={()=>setDialog(null)}/>}
 {notice&&<p role="status" className="sharing-notice"><Check size={16}/>{notice}</p>}{error&&<p role="alert" className="error">{error}</p>}
 </section>;
}


// The upgrade surface (paywall §5, reworked wave 8 §3): the usage panel —
// plan state, this month's usage against the cap, and remaining pack credits
// — then, only when Stripe is configured and the owner is on the free plan,
// the subscription cadence toggle and its checkout CTA. Packs live on the
// /pricing page (View plans); a cap-hit refusal there points at them. Dormant
// deployments keep the usage legible but never show a pay button that would
// only error. A stray legacy entitlement row reads as the free tier at the
// account read boundary, so the panel renders the free state it validates. The
// guard is the free-forever invariant: outside the owner's Storypress tree the
// panel renders nothing.
export function UpgradePanel({billing,language,ownerTree,planFirst=false,onViewPlans}:{billing:BillingStatus;language:Story['language'];ownerTree:boolean;planFirst?:boolean;onViewPlans?:()=>void}){
 const c=paywallCopy[language];
 const [cadence,setCadence]=useState<'monthly'|'annual'>('monthly');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 // Plan and billing deep-link (follow-up): when the dialog opens from the
 // header's "Plan and billing" entry, the plan heading takes focus and the
 // panel scrolls into view. The scroll honors prefers-reduced-motion; focus
 // moves either way so keyboard and screen-reader users land on the plan.
 const headingRef=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{
  if(!planFirst||!headingRef.current)return;
  const heading=headingRef.current;
  heading.focus({preventScroll:true});
  heading.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 },[]);
 if(!ownerTree)return null;
 const free=billing.plan==='free';
 const planLine=free?c.freeUsage.replace('{used}',String(billing.storiesCreated)).replace('{limit}',String(billing.freeStoryLimit)):c.entitledActive;
 async function pay(plan:CheckoutPlan){setBusy(true);setError('');try{location.assign(await startCheckout(plan,language));}catch(problem){setError((problem as Error).message);setBusy(false);}}
 async function manage(){setBusy(true);setError('');try{location.assign(await startBillingPortal());}catch(problem){setError((problem as Error).message);setBusy(false);}}
 return <div className="upgrade-panel">
  <h3 className="upgrade-heading" ref={headingRef} tabIndex={-1}>{c.planHeading}</h3>
  <p className="upgrade-plan" role="status">{planLine}</p>
  {!free&&<p className="upgrade-plan upgrade-usage" role="status">{c.monthlyUsage.replace('{used}',String(billing.subscriptionStoriesThisMonth)).replace('{cap}',String(billing.subscriptionMonthlyCap))}</p>}
  {billing.packCreditsRemaining>0&&<p className="upgrade-plan upgrade-usage" role="status">{c.packCredits.replace('{size}',String(billing.packCreditsRemaining))}</p>}
  {/* Plan and billing (follow-up, founder's D3 decision): the history block
      renders only when the payload carries rows — the field ships server-side
      in the refund PR (#81). No rows means no block at all: "No purchases
      yet" read as false to an owner who bought and was refunded a pack, so
      the empty state is gone until real purchase data is wired. */}
  {billing.configured&&!!billing.history?.length&&<div className="purchase-history">
   {billing.history.map((row,i)=><div className="purchase-history-row" key={i}><span className="purchase-history-description">{row.description}</span><span className="purchase-history-amount">{row.amount}</span><span className="purchase-history-date">{row.date}</span></div>)}
  </div>}
  {billing.configured&&!free&&<button className="secondary manage-billing" disabled={busy} onClick={()=>void manage()}>{c.manageBilling}</button>}
  {onViewPlans&&<button className="secondary view-plans" onClick={onViewPlans}>{c.viewPlans}<ArrowRight size={17}/></button>}
  {billing.configured&&free&&<><div className="upgrade-cadence" role="group" aria-label={c.planHeading}>
   <button className={cadence==='monthly'?'secondary selected':'secondary'} aria-pressed={cadence==='monthly'} disabled={busy} onClick={()=>setCadence('monthly')}>{c.monthly}</button>
   <button className={cadence==='annual'?'secondary selected':'secondary'} aria-pressed={cadence==='annual'} disabled={busy} onClick={()=>setCadence('annual')}>{c.annual}</button>
  </div>
  <div className="sharing-actions">
   <button className="primary" disabled={busy} onClick={()=>void pay(cadence)}>{c.checkout}</button>
  </div>
  {busy&&<p className="quiet left" role="status">{c.checkoutBusy}</p>}</>}
  {!billing.configured&&<p className="quiet left">{c.dormant}</p>}
  {error&&<p className="quiet left" role="alert">{error}</p>}
 </div>;
}
