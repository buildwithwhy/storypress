import type {Language} from './story';

// Copy for the billing page's phone management (add or change a phone number,
// and the optional receipts email for phone-only accounts), following the
// per-surface copy convention. {email} placeholders are interpolated by the
// component.
export interface BillingPhoneCopy{
 phoneHeading:string;addPhone:string;changePhone:string;phoneHelp:string;
 sendCode:string;sendingCode:string;codeSentTo:string;enterCode:string;verify:string;verifying:string;
 resend:string;wait:string;seconds:string;cancel:string;change:string;
 wrongCode:string;limited:string;unavailable:string;failed:string;invalidNumber:string;unsupportedRegion:string;
 phoneUpdated:string;
 emailHeading:string;addEmail:string;emailHelp:string;emailLabel:string;sendConfirmation:string;sendingEmail:string;
 emailConfirmationSent:string;emailInvalid:string;
}
export const billingPhoneCopy:Record<Language,BillingPhoneCopy>={
 en:{
  phoneHeading:'Phone number',addPhone:'Add a phone number',changePhone:'Change phone number',phoneHelp:'Use your phone to sign in with a code instead of an email.',
  sendCode:'Send me a code',sendingCode:'Sending your code…',codeSentTo:'We sent a confirmation code to',enterCode:'Confirmation code',verify:'Verify and save',verifying:'Saving…',
  resend:'Send a new code',wait:'Send again in',seconds:'seconds',cancel:'Cancel',change:'Use a different number',
  wrongCode:'That code is incorrect or has expired. Check the latest message or request a new code.',limited:'Too many codes requested right now. Wait a little before trying again.',unavailable:'Phone updates are temporarily unavailable. Please try again shortly.',failed:'We couldn’t save that. Please try again.',invalidNumber:'That number doesn’t look valid. Check the country and the number, then try again.',unsupportedRegion:'We can’t send texts to mainland China (+86) numbers yet, so this number can’t be added.',
  phoneUpdated:'Phone number saved. You can now sign in with it.',
  emailHeading:'Receipts',addEmail:'Add an email for receipts',emailHelp:'Add an email address if you’d like payment receipts sent there.',emailLabel:'Your email address',sendConfirmation:'Send confirmation',sendingEmail:'Sending…',
  emailConfirmationSent:'We sent a confirmation link to {email}. Open it on any device to finish adding your email.',emailInvalid:'That email address doesn’t look valid. Please check it and try again.'
 },
 zh:{
  phoneHeading:'手机号码',addPhone:'添加手机号',changePhone:'更换手机号',phoneHelp:'绑定手机号后，无需邮箱即可用验证码登录。',
  sendCode:'发送验证码',sendingCode:'正在发送验证码……',codeSentTo:'确认验证码已发送至',enterCode:'确认验证码',verify:'验证并保存',verifying:'正在保存……',
  resend:'重新发送验证码',wait:'重新发送还需',seconds:'秒',cancel:'取消',change:'使用其他手机号',
  wrongCode:'验证码不正确或已过期。请查看最新短信，或重新获取验证码。',limited:'目前验证码请求过多。请稍后重试。',unavailable:'手机号更新暂时不可用，请稍后重试。',failed:'未能保存，请重试。',invalidNumber:'手机号码格式似乎不正确。请检查国家/地区和号码后重试。',unsupportedRegion:'暂时无法向中国大陆（+86）手机号发送短信，因此无法添加该号码。',
  phoneUpdated:'手机号已保存，之后可以用它登录。',
  emailHeading:'收据',addEmail:'添加收据邮箱',emailHelp:'添加邮箱地址，支付收据将发送至该邮箱。',emailLabel:'你的电子邮箱',sendConfirmation:'发送确认邮件',sendingEmail:'正在发送……',
  emailConfirmationSent:'确认链接已发送至 {email}，在任何设备上打开该链接即可完成绑定。',emailInvalid:'邮箱地址格式似乎不正确，请检查后重试。'
 },
 es:{
  phoneHeading:'Número de teléfono',addPhone:'Añadir un número de teléfono',changePhone:'Cambiar número de teléfono',phoneHelp:'Con tu teléfono puedes iniciar sesión con un código en lugar de un correo.',
  sendCode:'Enviarme un código',sendingCode:'Enviando tu código…',codeSentTo:'Enviamos un código de confirmación a',enterCode:'Código de confirmación',verify:'Verificar y guardar',verifying:'Guardando…',
  resend:'Enviar otro código',wait:'Volver a enviar en',seconds:'segundos',cancel:'Cancelar',change:'Usar otro número',
  wrongCode:'El código es incorrecto o ha caducado. Revisa el último mensaje o solicita otro código.',limited:'Hay demasiadas solicitudes de código. Espera un poco antes de reintentar.',unavailable:'La actualización del teléfono no está disponible ahora. Inténtalo en breve.',failed:'No pudimos guardarlo. Inténtalo de nuevo.',invalidNumber:'El número no parece válido. Revisa el país y el número e inténtalo de nuevo.',unsupportedRegion:'Todavía no podemos enviar SMS a números de China continental (+86), así que no se puede añadir este número.',
  phoneUpdated:'Número guardado. Ya puedes iniciar sesión con él.',
  emailHeading:'Recibos',addEmail:'Añadir un correo para recibos',emailHelp:'Añade una dirección de correo si quieres recibir allí los recibos de pago.',emailLabel:'Tu correo electrónico',sendConfirmation:'Enviar confirmación',sendingEmail:'Enviando…',
  emailConfirmationSent:'Enviamos un enlace de confirmación a {email}. Ábrelo en cualquier dispositivo para terminar de añadir tu correo.',emailInvalid:'La dirección de correo no parece válida. Revísala e inténtalo de nuevo.'
 }
};
