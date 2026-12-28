// Local-only Supabase Auth test double for phone sign-in QA (founder brief:
// the phone flag must be forced on client-side / via test doubles — never by
// enabling the phone provider in the real project). Answers every endpoint
// the app touches with deterministic fixtures, entirely on loopback.
//
//   node scripts/dev-mock-supabase.mjs            # phone enabled (as if Twilio were configured)
//   MOCK_PHONE=off node scripts/dev-mock-supabase.mjs   # phone disabled (hidden-option evidence)
//
// NOTHING here sends an SMS or an email — there is no Twilio, no Resend, no
// network beyond 127.0.0.1. Screenshots taken against this server therefore
// satisfy the email-safety and SMS-safety rules.
import http from 'node:http';

const port=Number(process.env.MOCK_SUPABASE_PORT||4599);
const phoneEnabled=process.env.MOCK_PHONE!=='off';
const userId='99999999-9999-4999-8999-999999999999';
const accessToken='mock.'+Buffer.from(JSON.stringify({sub:userId,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.signature';
const CORS={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,PUT,PATCH,DELETE,OPTIONS','Access-Control-Allow-Headers':'*','Access-Control-Max-Age':'86400'};

function userFor(phone){return{id:userId,aud:'authenticated',role:'authenticated',email:null,phone:phone||'+447911123456',app_metadata:{provider:'phone',providers:['phone']},user_metadata:{},created_at:new Date().toISOString()};}
function sessionFor(phone){return{access_token:accessToken,token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:'mock-refresh',user:userFor(phone)};}

const server=http.createServer(async(request,response)=>{
 const url=new URL(request.url||'/','http://127.0.0.1:'+port);
 if(request.method==='OPTIONS'){response.writeHead(204,CORS);response.end();return;}
 const send=(status,body,extra={})=>{response.writeHead(status,{'Content-Type':'application/json',...CORS,...extra});response.end(JSON.stringify(body));};
 let body=null;
 if(!['GET','HEAD'].includes(request.method)){const chunks=[];for await(const chunk of request)chunks.push(chunk);const raw=Buffer.concat(chunks).toString();try{body=raw?JSON.parse(raw):null;}catch{body=null;}}
 if(url.pathname==='/auth/v1/settings'){
  if(phoneEnabled)return send(200,{external:{email:true,phone:true},disable_signup:false,sms_provider:'twilio'});
  return send(200,{external:{email:true},disable_signup:false});
 }
 if(url.pathname==='/auth/v1/otp'){
  console.log('[mock] OTP send',body?.phone,'channel',body?.channel||'sms','— not delivered anywhere, this is loopback only');
  return send(200,{});
 }
 if(url.pathname==='/auth/v1/verify'){
  const token=(body?.token||'').replace(/\s/g,'');
  if(token==='000000')return send(403,{code:'otp_expired',msg:'Token has expired or is invalid'});
  if(token.length<6)return send(400,{code:'validation_failed',msg:'Invalid token'});
  return send(200,sessionFor(body?.phone));
 }
 if(url.pathname==='/auth/v1/user'&&request.method==='GET')return send(200,userFor());
 if(url.pathname==='/auth/v1/user'&&['PUT','PATCH','POST'].includes(request.method)){
  console.log('[mock] updateUser',Object.keys(body||{}).join(','),'— no confirmation sent, loopback only');
  return send(200,{...userFor(body?.phone),...(body?.email?{email:body.email}:{}),...(body?.phone?{phone:body.phone}:{})});
 }
 if(url.pathname==='/auth/v1/logout')return response.writeHead(204,CORS).end();
 if(url.pathname.startsWith('/rest/v1/')||url.pathname.startsWith('/pg/'))return send(200,[]);
 if(url.pathname.startsWith('/auth/v1/'))return send(400,{code:'validation_failed',msg:'mock: unexpected auth path '+url.pathname});
 return send(404,{mock:'not found'});
});
server.listen(port,'127.0.0.1',()=>console.log(`[mock] Supabase test double on http://127.0.0.1:${port} — phone sign-in ${phoneEnabled?'ENABLED (fixture, sends nothing)':'DISABLED'}; no SMS, no email, no external network.`));
