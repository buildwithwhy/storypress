import {type Story} from './story';

// Strings for the optional-analytics consent notice and its footer control
// (docs/GROWTH-ENGINE.md). Shown only when the growth engine is configured.
// The notice says what is counted and why, and offers two equal choices; the
// app works the same whichever is chosen.
export const analyticsCopy:Record<Story['language'],{title:string;body:string;allow:string;decline:string;preferences:string;on:string;off:string}>={
 en:{title:'Optional analytics',body:'May we count which steps of this site are reached, and which advert link brought you here? It shows us whether our adverts bring people who actually use Once & Ours. No personal data, no cookies, and everything works the same if you say no.',allow:'Allow',decline:'No thanks',preferences:'Analytics preferences',on:'Optional analytics is on.',off:'Optional analytics is off.'},
 zh:{title:'可选的统计分析',body:'可以让我们统计访客到达了本站的哪些步骤，以及是哪个广告链接带你来到这里吗？这能帮助我们了解广告带来的访客是否真的在使用 Once & Ours。不涉及个人数据，不使用 Cookie；选择“不用了”也不影响任何功能。',allow:'允许',decline:'不用了',preferences:'统计分析设置',on:'可选的统计分析已开启。',off:'可选的统计分析已关闭。'},
 es:{title:'Analítica opcional',body:'¿Nos permites contar qué pasos de este sitio se alcanzan y qué enlace publicitario te trajo aquí? Así sabemos si nuestros anuncios traen a personas que de verdad usan Once & Ours. Sin datos personales ni cookies, y todo funciona igual si dices que no.',allow:'Permitir',decline:'No, gracias',preferences:'Preferencias de analítica',on:'La analítica opcional está activada.',off:'La analítica opcional está desactivada.'}
};
