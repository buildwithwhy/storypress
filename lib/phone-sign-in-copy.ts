import type {Language} from './story';

// Copy for the phone sign-in flow (lib/email-sign-in-copy.ts pattern), in the
// same per-surface convention. The friendly refusals mirror the email flow's
// error keys; phone adds the channel toggle (SMS vs WhatsApp) and the country
// picker label.
export interface PhoneSignInCopy{
 title:string;help:string;phone:string;country:string;
 send:string;sendWhatsapp:string;sending:string;
 sent:string;sentTo:string;viaSms:string;viaWhatsapp:string;inbox:string;
 code:string;verify:string;verifying:string;resend:string;wait:string;seconds:string;change:string;
 invalid:string;limited:string;unavailable:string;failed:string;codeHelp:string;invalidNumber:string;unsupportedRegion:string;
 whatsapp:string;backToSms:string;
}
export const phoneSignInCopy:Record<Language,PhoneSignInCopy>={
 en:{
  title:'Continue with phone',help:'Use your mobile number. We’ll send a sign-in code by text—no password needed.',phone:'Your mobile number',country:'Country or region',
  send:'Send me a code',sendWhatsapp:'Send me a code on WhatsApp',sending:'Sending your code…',
  sent:'Check your messages',sentTo:'We sent a sign-in code to',viaSms:'by text message',viaWhatsapp:'on WhatsApp',inbox:'Enter it here to continue.',
  code:'Sign-in code',verify:'Verify and continue',verifying:'Signing you in…',resend:'Send a new code',wait:'Send again in',seconds:'seconds',change:'Use a different number',
  invalid:'That code is incorrect or has expired. Check the latest message or request a new code.',limited:'Too many codes requested right now. Wait a little before trying again, or continue with Google.',unavailable:'Phone sign-in is temporarily unavailable. Your draft is safe; you can try again or continue with Google.',failed:'We couldn’t complete sign-in. Your draft is safe. Please try again.',codeHelp:'Enter the numbers from the message.',invalidNumber:'That number doesn’t look valid. Check the country and the number, then try again.',unsupportedRegion:'We can’t send texts to mainland China (+86) numbers yet. Please continue with email or Google instead.',
  whatsapp:'Send by WhatsApp instead',backToSms:'Send by text message (SMS) instead'
 },
 zh:{
  title:'使用手机号登录',help:'输入手机号即可。我们会通过短信发送登录验证码，无需设置密码。',phone:'你的手机号码',country:'国家或地区',
  send:'发送验证码',sendWhatsapp:'通过 WhatsApp 发送验证码',sending:'正在发送验证码……',
  sent:'请查收验证码',sentTo:'登录验证码已发送至',viaSms:'（短信）',viaWhatsapp:'（WhatsApp）',inbox:'在这里输入验证码即可继续。',
  code:'登录验证码',verify:'验证并继续',verifying:'正在登录……',resend:'重新发送验证码',wait:'重新发送还需',seconds:'秒',change:'使用其他手机号',
  invalid:'验证码不正确或已过期。请查看最新短信，或重新获取验证码。',limited:'目前验证码请求过多。请稍后重试，或使用 Google 登录。',unavailable:'手机号登录暂时不可用。草稿已保留，你可以重试或使用 Google 登录。',failed:'未能完成登录，草稿已保留。请重试。',codeHelp:'请输入短信中的数字验证码。',invalidNumber:'手机号码格式似乎不正确。请检查国家/地区和号码后重试。',unsupportedRegion:'暂时无法向中国大陆（+86）手机号发送短信。请改用邮箱或 Google 登录。',
  whatsapp:'改用 WhatsApp 发送',backToSms:'改用短信（SMS）发送'
 },
 es:{
  title:'Continuar con teléfono',help:'Usa tu número de móvil. Te enviaremos un código de acceso por SMS, sin contraseña.',phone:'Tu número de móvil',country:'País o región',
  send:'Enviarme un código',sendWhatsapp:'Enviarme un código por WhatsApp',sending:'Enviando tu código…',
  sent:'Revisa tus mensajes',sentTo:'Enviamos un código de acceso a',viaSms:'por SMS',viaWhatsapp:'por WhatsApp',inbox:'Introdúcelo aquí para continuar.',
  code:'Código de acceso',verify:'Verificar y continuar',verifying:'Iniciando sesión…',resend:'Enviar otro código',wait:'Volver a enviar en',seconds:'segundos',change:'Usar otro número',
  invalid:'El código es incorrecto o ha caducado. Revisa el último mensaje o solicita otro código.',limited:'Hay demasiadas solicitudes de código. Espera un poco o continúa con Google.',unavailable:'El acceso por teléfono no está disponible ahora. Tu borrador está a salvo; puedes reintentarlo o continuar con Google.',failed:'No pudimos completar el acceso. Tu borrador está a salvo. Inténtalo de nuevo.',codeHelp:'Introduce los números del mensaje.',invalidNumber:'El número no parece válido. Revisa el país y el número e inténtalo de nuevo.',unsupportedRegion:'Todavía no podemos enviar SMS a números de China continental (+86). Continúa con tu correo electrónico o con Google.',
  whatsapp:'Enviar por WhatsApp',backToSms:'Enviar por mensaje de texto (SMS)'
 }
};
