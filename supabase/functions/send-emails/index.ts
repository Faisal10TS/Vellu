import{serve}from"https://deno.land/std@0.168.0/http/server.ts";
import { staffInvoiceMoney, needsCatalog } from "./staffShare.ts";
// Team Vellu-opmaak (woordmerk, voorvertoningsregel) voor de mail "betaling niet gelukt" (08-12-2026).
import { teamMail as tmMail, head as tmHead, card as tmCard, tileIcon as tmIcon, lab as tmLab, val as tmVal, sub as tmSub, subLink as tmLink, kv as tmKV, btn as tmBtn, note as tmNote, foot as tmFoot } from "../_shared/teamMail.ts";
const R=Deno.env.get("RESEND_API_KEY"),F="noreply@vellu.cc";
const SU=Deno.env.get("SUPABASE_URL"),SK=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const AO=["https://vellu.cc","https://www.vellu.cc","https://vellu.io","https://www.vellu.io","http://localhost:5173","http://localhost:5174","http://localhost:5175","http://localhost:5176"];
function cors(o){const a=o&&AO.includes(o)?o:"https://vellu.cc";return{"Access-Control-Allow-Origin":a,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-internal-secret","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};}
function esc(s){if(s===null||s===undefined)return"";return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\"/g,"&quot;").replace(/'/g,"&#39;");}
function plainText(s){if(s===null||s===undefined)return"";return String(s).replace(/[\r\n]+/g," ").slice(0,200);}
function safeImgSrc(url){if(!url||typeof url!=="string")return null;try{const u=new URL(url);if(u.protocol!=="https:"&&u.protocol!=="http:")return null;return u.toString();}catch{return null;}}
async function verifyUserToken(tok){if(!tok||!SU||!SK)return null;try{const r=await fetch(`${SU}/auth/v1/user`,{headers:{"Authorization":`Bearer ${tok}`,"apikey":SK}});if(!r.ok)return null;const u=await r.json();return u?.id||null;}catch{return null;}}
// Mag deze ingelogde gebruiker facturen versturen? Alleen relevant voor
// MEDEWERKERS: de eigenaar staat niet in staff_members en mag altijd.
// De eigenaar zet dit uit voor personeel in loondienst (Instellingen > Team).
async function staffMayInvoice(uid){if(!uid||!SU||!SK)return true;try{const h={"apikey":SK,"Authorization":`Bearer ${SK}`};const r=await fetch(`${SU}/rest/v1/staff_members?user_id=eq.${uid}&select=owner_id&limit=1`,{headers:h});const rows=r.ok?await r.json():[];if(!rows?.length)return true;const own=rows[0].owner_id;if(own===uid)return true;const r2=await fetch(`${SU}/rest/v1/profiles?id=eq.${own}&select=staff_can_invoice`,{headers:h});const p=r2.ok?await r2.json():[];return p?.[0]?.staff_can_invoice!==false;}catch{return true;}}
// Naive HTML→text for a multipart/alternative plain-text part. HTML-only
// emails score higher on spam filters (SpamAssassin MIME_HTML_ONLY), so
// always ship a text version too — it helps inbox placement.
function htmlToText(html){return String(html||"").replace(/<div style="display:none;font-size:1px;line-height:1px;max-height:0;[^"]*">[\s\S]*?<\/div>/i,"").replace(/<style[\s\S]*?<\/style>/gi," ").replace(/<a\b[^>]*\bhref="(https?:[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,(m,h,t)=>{const u=h.replace(/&amp;/g,"&");const l=t.replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim();const bare=(x)=>x.replace(/^https?:\/\//i,"").replace(/^www\./i,"").replace(/\/$/,"").toLowerCase();return !l||bare(l)===bare(u)?` ${u} `:`${l}: ${u}`;}).replace(/<br\s*\/?>(?=)/gi,"\n").replace(/<\/(p|div|tr|h1|h2|h3|li)>/gi,"\n").replace(/<[^>]+>/g," ").replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/&#39;/gi,"'").replace(/&quot;/gi,'"').replace(/[ \t]+/g," ").replace(/\n{3,}/g,"\n\n").trim();}
// `from` overrides the default sender (used to add the salon's display name),
// `replyTo` routes replies to the salon so the mail looks legitimate.
async function sendEmail(to,subject,html,from,replyTo){if(!R)throw new Error("RESEND_API_KEY not configured");const payload={from:from||F,to,subject,html,text:htmlToText(html)};if(replyTo)payload.reply_to=replyTo;const res=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":`Bearer ${R}`,"Content-Type":"application/json"},body:JSON.stringify(payload)});const data=await res.json();if(!res.ok){console.error("Resend API error:",data);throw new Error(data?.message||`Email send failed (${res.status})`);}return data;}
const txt=(l,nl,en,es)=>l==="es"?(es||en):(l==="en"?en:nl);
// Leesvraag op de database met de service-sleutel. Gooit bij een fout: de
// aanroeper krijgt dan een 500 en er gaat niets de deur uit (liever geen mail
// dan een mail met gegevens die we niet konden controleren).
async function rest(path){const r=await fetch(`${SU}/rest/v1/${path}`,{headers:{"apikey":SK,"Authorization":`Bearer ${SK}`}});if(!r.ok)throw new Error(`db ${r.status}: ${(await r.text().catch(()=>"")).slice(0,200)}`);return await r.json();}
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Stempelkaart van de klant (12-12-2026): de vaste link van deze klant bij deze
// salon (loyalty_card_token_for; maakt hem de eerste keer aan). Alleen als de
// klant meedoet (stempelkaart aan, bij "gekozen klanten" het vinkje, een
// echte klant van de salon); hooguit 3 seconden. Anders null en geen knop:
// een mail wacht nooit op de stempelkaart. De link komt nooit uit de aanvraag.
async function cardUrlFor(ownerId,email,lang){if(!SU||!SK||!UUID_RE.test(String(ownerId||""))||!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email||"").trim()))return null;const ac=new AbortController();const tm=setTimeout(()=>ac.abort(),3000);try{const r=await fetch(`${SU}/rest/v1/rpc/loyalty_card_token_for`,{method:"POST",headers:{"apikey":SK,"Authorization":`Bearer ${SK}`,"Content-Type":"application/json"},body:JSON.stringify({p_owner:ownerId,p_email:String(email).trim().toLowerCase()}),signal:ac.signal});if(!r.ok)return null;const t=String(await r.json()||"");return /^[0-9a-f]{64}$/.test(t)?`https://www.vellu.cc/card/${t}?l=${["nl","en","es"].includes(lang)?lang:"en"}`:null;}catch(e){console.error("stempelkaartlink:",e);return null;}finally{clearTimeout(tm);}}
// Loginadres van de eigenaar uit Supabase Auth (niet profiles.email), voor de
// regel "Je Vellu-login" in platformmails (08-12-2026). Een salon tikte bij
// "Wachtwoord vergeten?" haar Gmail-adres zonder puntje en kreeg niets. Elke
// fout of time-out = null: de mail gaat dan gewoon zonder die regel uit.
async function loginEmailOf(ownerId){if(!SU||!SK||!UUID_RE.test(String(ownerId||"")))return null;const ac=new AbortController();const tm=setTimeout(()=>ac.abort(),3000);try{const r=await fetch(`${SU}/auth/v1/admin/users/${ownerId}`,{headers:{"apikey":SK,"Authorization":`Bearer ${SK}`},signal:ac.signal});if(!r.ok)return null;const u=await r.json();const e=String(u?.email||"").trim().toLowerCase();return e.includes("@")?e:null;}catch{return null;}finally{clearTimeout(tm);}}
// Betaallink zonder inloggen (08-12-2026; uitleg bij PAY_LINK_TYPES verderop en
// in supabase/functions/pay-link). Maakt een token van 32 willekeurige bytes,
// bewaart alleen de sha256 ervan in pay_links (7 dagen geldig) en geeft de link
// terug. Elke fout of time-out = null: de mail gaat dan uit met de oude knop.
// Ruimt meteen links op die al 30 dagen verlopen zijn.
const hexOf=(u8)=>Array.from(u8).map((x)=>x.toString(16).padStart(2,"0")).join("");
async function payLinkFor(ownerId,purpose,plan,interval,lang){if(!SU||!SK||!UUID_RE.test(String(ownerId||"")))return null;const ac=new AbortController();const tm=setTimeout(()=>ac.abort(),3000);try{const token=hexOf(crypto.getRandomValues(new Uint8Array(32)));const hash=hexOf(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))));const h={"apikey":SK,"Authorization":`Bearer ${SK}`,"Content-Type":"application/json","Prefer":"return=minimal"};const r=await fetch(`${SU}/rest/v1/pay_links`,{method:"POST",headers:h,body:JSON.stringify({owner_id:ownerId,token_hash:hash,purpose,plan:plan==="professional"?"professional":"starter",billing_interval:interval==="yearly"?"yearly":"monthly",expires_at:new Date(Date.now()+7*864e5).toISOString()}),signal:ac.signal});if(!r.ok){console.error("betaallink opslaan mislukt:",r.status,(await r.text().catch(()=>"")).slice(0,200));return null;}await fetch(`${SU}/rest/v1/pay_links?expires_at=lt.${encodeURIComponent(new Date(Date.now()-30*864e5).toISOString())}`,{method:"DELETE",headers:h,signal:ac.signal}).catch(()=>{});return `https://www.vellu.cc/pay/${token}?l=${["nl","en","es"].includes(lang)?lang:"nl"}`;}catch(e){console.error("betaallink mislukt:",e instanceof Error?e.message:String(e));return null;}finally{clearTimeout(tm);}}
// Valutasymbool per land, gelijk aan CURRENCIES/COUNTRIES in src/shared.jsx
// (CW/SX "XCG ", AW "Afl. ", BQ "$"). Onbekend land = €.
const CUR_BY_COUNTRY={BQ:"$",AW:"Afl. ",CW:"XCG ",SX:"XCG ",GB:"£",US:"$"};
// Tijdzone per land, zelfde tabel als TZ_BY_COUNTRY in shared.jsx en de andere
// edge-functies. Onbekend land = Amsterdam.
const TZ_BY_COUNTRY={NL:"Europe/Amsterdam",BE:"Europe/Brussels",GB:"Europe/London",AW:"America/Curacao",CW:"America/Curacao",BQ:"America/Curacao",SX:"America/Curacao",US:"America/New_York"};
// VS (15-11-2026): de salon kiest een eigen zone (profiles.timezone, b.timezone);
// telt alleen bij het eigen land. Zelfde lijst als US_TIMEZONES in shared.jsx.
const SALON_TZS={US:["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu"]};
const tzFor=(cc,tz)=>{const c=String(cc||"").toUpperCase();if(tz&&(SALON_TZS[c]||[]).includes(tz))return tz;return TZ_BY_COUNTRY[c]||"Europe/Amsterdam";};
// Kalenderdatum (YYYY-MM-DD) van een tijdstempel op de klok van de salon. Een
// kale datum blijft zoals hij is. String(ts).slice(0,10) gaf de UTC-datum: een
// proef die op Curaçao om 21:30 begon, "eindigde" in de mail een dag later.
function localYmd(ts,cc,tz){const s=String(ts||"");if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;const d=new Date(s);if(isNaN(d.getTime()))return s.slice(0,10);try{return new Intl.DateTimeFormat("en-CA",{timeZone:tzFor(cc,tz),year:"numeric",month:"2-digit",day:"2-digit"}).format(d);}catch{return d.toISOString().slice(0,10);}}
serve(async(req)=>{
const origin=req.headers.get("origin");const headers=cors(origin);
if(req.method==="OPTIONS")return new Response("ok",{headers});
let authed=false;let callerId=null;
const sec=req.headers.get("x-internal-secret");
if(sec&&sec===SK){authed=true;}else{
const a=req.headers.get("authorization")||"";
const tok=a.startsWith("Bearer ")?a.slice(7):null;
if(tok){callerId=await verifyUserToken(tok);authed=!!callerId;}
}
if(!authed)return new Response(JSON.stringify({error:"unauthorized"}),{status:401,headers:{...headers,"Content-Type":"application/json"}});
// VS-opmaak (fase 2, 15-11-2026), gelijk aan src/regionFormat.js: alleen een
// salon (of, bij de Vellu-mails, een eigenaar) in de VS schrijft $1,234.50,
// 2:30 PM en "Thursday, November 19, 2026"; elk ander land blijft precies zoals
// het was, ook Bonaire met de dollar. US wordt per aanvraag gezet zodra het land
// bekend is (na het inlezen en na het ophalen van het salonprofiel).
let US=false;
const isUsCc=(cc)=>String(cc||"").toUpperCase()==="US";
// "14:30" -> "2:30 PM"; alles wat geen kale kloktijd is gaat ongewijzigd door.
const usTime=(hm)=>{const s=hm==null?"":String(hm);if(!US)return s;const m=/^\s*(\d{1,2})[:.](\d{2})(?::\d{2})?\s*$/.exec(s);if(!m)return s;const h=Number(m[1]);if(h>24||Number(m[2])>59)return s;return `${h%12||12}:${m[2]} ${h>=12&&h<24?"PM":"AM"}`;};
const fmtD=(ds,l="nl")=>{try{const d=new Date(ds+"T12:00:00");if(l==="es"){const dy=["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];const mo=["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];return`${dy[d.getDay()]} ${d.getDate()} de ${mo[d.getMonth()]} de ${d.getFullYear()}`;}if(l==="en"){const dy=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];const mo=["January","February","March","April","May","June","July","August","September","October","November","December"];if(US)return`${dy[d.getDay()]}, ${mo[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;return`${dy[d.getDay()]} ${d.getDate()} ${mo[d.getMonth()]} ${d.getFullYear()}`;}const dy=["Zondag","Maandag","Dinsdag","Woensdag","Donderdag","Vrijdag","Zaterdag"];const mo=["januari","februari","maart","april","mei","juni","juli","augustus","september","oktober","november","december"];return`${dy[d.getDay()]} ${d.getDate()} ${mo[d.getMonth()]} ${d.getFullYear()}`;}catch{return esc(ds);}};
// Mails renderen op witte/creme kaarten. Een (bijna) wit salon-accent
// (Honeysets koos #ffffff, 27-08-2026) maakt koppen en knoppen onzichtbaar —
// zak zulke accenten naar neutrale donkere inkt, net als readableAccent in
// de app (shared.jsx) dat voor het lichte thema doet.
const _lum=(hex)=>{const h=hex.slice(1);const v=(i)=>{const x=parseInt(h.slice(i,i+2),16)/255;return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4);};return 0.2126*v(0)+0.7152*v(2)+0.0722*v(4);};
const acOf=(b)=>{const a=/^#[0-9a-fA-F]{6}$/.test(String(b.salon_accent||""))?b.salon_accent:"#c9a96e";return _lum(a)>0.72?"#3a3a3a":a;};
// LOGO: begrens ALLEEN de breedte en laat de hoogte meelopen (height:auto).
// Met max-width ÉN max-height samen rekt een deel van de mailprogramma's — op
// iPhone onder meer — het beeld naar precies die twee maten in plaats van de
// verhouding te bewaren. Een salon op Bonaire (24-08-2026) zag haar logo van
// 512x397 daardoor uitgeplet als een band van 200x60. Eén dimensie vastzetten
// kan per definitie niet vervormen. display:block + margin:auto centreert, want
// text-align op de ouder doet niets met een blok-element.
// WITTE KAART ERONDER. Vrijwel elk salonlogo is getekend voor een witte
// achtergrond — vaak een JPEG, die per definitie geen transparantie heeft. In
// een mailprogramma op donkere modus werd dat een rauwe witte rechthoek midden
// in een zwarte mail. Transparant maken lost het NIET op: het lijnwerk in zulke
// logo's is meestal zwart en valt dan juist weg tegen het donker. Dus geven we
// het logo bewust een eigen wit kaartje met afgeronde hoeken en wat lucht — dan
// oogt het als een beeldmerk in plaats van een uitgeknipt vlak, en staat het in
// beide modi op de achtergrond waar het voor ontworpen is.
// Table i.p.v. div: Outlook rekent met de Word-engine en doet niets met
// inline-block. border-collapse:separate is nodig om border-radius op een cel
// te laten werken; waar afgeronde hoeken niet gaan (Outlook desktop) blijft het
// gewoon een net wit vlak met padding.
const lH=(b)=>{const ac=acOf(b);const logo=safeImgSrc(b.salon_logo);const n=esc(b.salon_name);if(logo)return`<div style="text-align:center;margin-bottom:32px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 12px;border-collapse:separate;"><tr><td style="background:#ffffff;border-radius:14px;padding:14px 18px;text-align:center;"><img src="${esc(logo)}" alt="${n}" style="width:auto;height:auto;max-width:180px;display:block;border:0;" /></td></tr></table><div style="width:40px;height:1px;background:${ac};margin:0 auto;"></div></div>`;return`<div style="text-align:center;margin-bottom:32px;"><h1 style="font-size:32px;font-weight:300;letter-spacing:0.1em;margin:0;">vellu</h1><div style="width:40px;height:1px;background:${ac};margin:12px auto;"></div></div>`;};
// CURSYM en fP staan BINNEN de serve-callback (die opent bij serve(async(req)=>{
// hierboven en sluit pas helemaal onderaan): elke aanvraag krijgt haar eigen
// symbool, ook als aanvragen elkaar tussen twee awaits afwisselen. Audit E2-14
// las dit als een variabele op moduleniveau; nagelopen op 05-10-2026, dat is hij
// niet.
let CURSYM="€";
// Bedrag achter het symbool zoals de app het toont (shared.jsx fmtAmt): altijd
// met een komma ("€45,00", "$45,00", "XCG 45,00" — Faisal 24-09-2026). Symbolen
// als "XCG " en "Afl. " houden hun spatie: b.currency wordt hieronder alleen aan
// de voorkant getrimd (tot 24-09-2026 stond er "XCG45.00" en "Afl.45.00").
// Betaallink en SEPA-QR (verderop) houden de punt — dat is een machineformaat.
// Duizendtallen met een punt ("$1.500,00"), gelijk aan fmtAmt in de app (28-09).
const fN=(p)=>{const v=parseFloat(p)||0;const [i,d]=Math.abs(v).toFixed(2).split(".");const neg=v<0&&+Math.abs(v).toFixed(2)!==0?"-":"";if(US)return neg+i.replace(/\B(?=(\d{3})+(?!\d))/g,",")+"."+d;return neg+i.replace(/\B(?=(\d{3})+(?!\d))/g,".")+","+d;};
// VS: "-$12.50" (min vóór het symbool); elders ongewijzigd "€-12,50".
const fP=(p)=>{const n=fN(p);return US&&n.startsWith("-")?`-${CURSYM}${n.slice(1)}`:`${CURSYM}${n}`;};
// BOUWSTENEN VAN DE NIEUWE BEVESTIGINGSMAIL (29-11-2026): zelfde opbouw als het
// scherm na het boeken (ClientApp DoneScreen): vinkje, kaart met Wanneer /
// Behandeling / Salon / Totaal met een icoontegel per regel, agendaknoppen.
// Iconen = de NavIcon-lijnen als PNG van vellu.cc/api/email-icon (Gmail en
// Outlook tonen geen SVG). Lettertypen (12-12-2026): DM Sans + Oswald van vellu.cc, zoals de
// app en de website; waar een mailprogramma geen webfonts laadt (Gmail) Helvetica/Arial en een
// smalle systeemletter voor de titels. Zelfde stapels als _shared/clientMail.ts.
const SANS="'DM Sans',Helvetica,Arial,sans-serif",DISP="'Oswald','Avenir Next Condensed','Arial Narrow','sans-serif-condensed',Arial,sans-serif";
// @font-face binnen @media screen: klassiek Outlook (Word) negeert dat blok;
// zag het de regel wel, dan viel het voor álle tekst terug op Times New Roman.
const FONTS=`<style>@media screen{@font-face{font-family:'DM Sans';font-style:normal;font-weight:200 800;src:url(https://www.vellu.cc/fonts/DMSans-latin.woff2) format('woff2');}@font-face{font-family:'Oswald';font-style:normal;font-weight:200 700;src:url(https://www.vellu.cc/fonts/Oswald-latin.woff2) format('woff2');}}</style>`;
// Icoontjes in de accentkleur van de salon, getekend door vellu.cc/api/email-icon
// (een jaar gecachet per kleur). Elk icoon staat er twee keer in: de lichte
// versie zichtbaar, de donkere verborgen. Mailprogramma's die donkere modus aan
// de mail doorgeven (Apple Mail, iOS Mail, Outlook.com en de Outlook-apps)
// wisselen ze via de <style> van mailDoc; Gmail doet dat niet en laat
// plaatjes in donkere modus ongemoeid, daarom zit de lichte tegel in het
// plaatje zelf en blijft het icoon daar leesbaar. Klassiek Outlook (Word) kent
// display:none niet altijd, daarom staat de donkere versie ook in een
// [if !mso]-blok.
const ICON_API="https://www.vellu.cc/api/email-icon";
// ICON_V: ophogen als api/email-icon.js een icoon anders tekent; de PNG's
// worden een jaar gecachet per URL (CDN én Gmail). 2 = agenda met puntjes
// (11-12-2026). Zelfde getal in _shared/clientMail.ts en _shared/teamMail.ts.
const ICON_V=3;
const icoUrl=(n,ac,m)=>`${ICON_API}?n=${n}&c=${String(ac||"#c9a96e").replace("#","").toLowerCase()}&m=${m}&v=${ICON_V}`;
const dualImg=(n,ac,w,h,style,inline)=>`<img class="vl-l" src="${icoUrl(n,ac,"light")}" width="${w}" height="${h}" alt="" style="${style}border:0;" /><!--[if !mso]><!--><img class="${inline?"vl-di":"vl-d"}" src="${icoUrl(n,ac,"dark")}" width="${w}" height="${h}" alt="" style="display:none;${style.replace(/display:[a-z-]+;/,"")}border:0;max-height:0;overflow:hidden;mso-hide:all;" /><!--<![endif]-->`;
// Accentkleur voor tekst in donkere modus: het accent lichter tot het
// (WCAG) 4,5:1 afsteekt tegen de donkere kaart, net als de iconen in de route.
const acDarkText=(hex)=>{const h=/^#[0-9a-fA-F]{6}$/.test(String(hex||""))?String(hex).slice(1):"c9a96e";const rgb=[0,2,4].map((i)=>parseInt(h.slice(i,i+2),16));const L=(c)=>{const l=c.map((v)=>{v/=255;return v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4;});return 0.2126*l[0]+0.7152*l[1]+0.0722*l[2];};const bg=L([36,33,30]);let c=rgb.map((v)=>v*0.75+255*0.25);for(let i=0;i<20&&(L(c)+0.05)/(bg+0.05)<4.5;i++)c=c.map((v)=>v*0.88+255*0.12);return"#"+c.map((v)=>Math.round(v).toString(16).padStart(2,"0")).join("");};
// Hele document om de nieuwe klantmails: color-scheme zegt "ik heb een eigen
// donkere versie" (dan kleurt Apple Mail niet zelf om), de @media-regels geven
// die versie. Aparte <style>-blokken: een mailprogramma dat een regel niet
// snapt gooit soms het hele blok weg, dan blijven de lettertypen wel staan.
const mailDoc=(ac,body)=>{const dk=acDarkText(ac);const dRing=(()=>{const h=String(ac||"#c9a96e").replace("#","");const c=[0,2,4].map((i)=>Math.round(parseInt(h.slice(i,i+2),16)*0.45+[31,28,25][i/2]*0.55).toString(16).padStart(2,"0"));return"#"+c.join("");})();
const rules=`.vl-l{display:none!important}.vl-d{display:block!important;max-height:none!important}.vl-di{display:inline-block!important;max-height:none!important}.vl-body,.vl-bg{background:#171513!important;color:#ece6de!important}.vl-t{color:#f3eee7!important}.vl-m{color:#a9a196!important}.vl-card{background:#24211e!important;border-color:#37322c!important}.vl-sep{border-color:#37322c!important}.vl-ac{color:${dk}!important}.vl-btn{background:#24211e!important;border-color:${dRing}!important;color:${dk}!important}.vl-cx{background:#2a201e!important;border-color:#4a302b!important}.vl-badge{background:#24211e!important;color:${dk}!important}.vl-cxb{background:#24211e!important;border-color:#6a3a33!important;color:#ec9d92!important}`;
// Outlook.com en de Outlook-apps kleuren zelf om en zetten dan data-ogsc op de
// elementen; daar alleen de donkere iconen tonen, de kleuren doet Outlook.
const og=`[data-ogsc] .vl-l{display:none!important}[data-ogsc] .vl-d{display:block!important;max-height:none!important}[data-ogsc] .vl-di{display:inline-block!important;max-height:none!important}`;
return`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">${FONTS}<style>:root{color-scheme:light dark;supported-color-schemes:light dark;}@media (prefers-color-scheme:dark){${rules}}@media (max-width:359px){.vl-amt{font-size:21px!important}}</style><style>${og}</style></head><body class="vl-body" style="margin:0;padding:0;">${body}</body></html>`;};
// Accent gemengd met wit (f = aandeel accent) als gewone #rrggbb: klassiek
// Outlook (Word) kent geen #rrggbbaa.
const acMix=(hex,f)=>{const h=/^#[0-9a-fA-F]{6}$/.test(String(hex||""))?String(hex).slice(1):"c9a96e";const c=(i)=>Math.round(parseInt(h.slice(i,i+2),16)*f+255*(1-f)).toString(16).padStart(2,"0");return`#${c(0)}${c(2)}${c(4)}`;};
// Zoekterm voor "Route", gelijk aan mapsQueryOf in ClientApp: plaats niet
// dubbel, "Nederland" als plaats buiten NL weg, land erachter als het er nog
// niet in staat (Willemstad = Curaçao, niet Noord-Brabant).
const MAPS_C={NL:["Netherlands",["nederland","netherlands"]],BQ:["Caribbean Netherlands",["bonaire","saba","sint eustatius","statia","caribbean netherlands","caribisch nederland"]],CW:["Curaçao",["curacao","korsou"]],AW:["Aruba",["aruba"]],SX:["Sint Maarten",["sint maarten","st maarten"]],US:["United States",["united states","usa"]],BE:["Belgium",["belgie","belgium"]],GB:["United Kingdom",["united kingdom","uk"]]};
const mapsQ=(address,city,cc0)=>{const fold=(x)=>String(x||"").normalize("NFKC").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase();const word=(t,w)=>new RegExp(`(^|[^a-z0-9])${w}($|[^a-z0-9])`).test(fold(t));const cc=String(cc0||"").toUpperCase();const addr=String(address||"").normalize("NFKC").replace(/\s+/g," ").trim();let town=String(city||"").normalize("NFKC").replace(/\s+/g," ").trim();if(cc&&cc!=="NL"&&["nederland","netherlands","the netherlands","holland"].includes(fold(town)))town="";let q=addr?(town&&!fold(addr).includes(fold(town))?`${addr}, ${town}`:addr):town;if(!q)return"";const c=MAPS_C[cc];if(c&&!c[1].some((w)=>word(q,w)))q+=`, ${c[0]}`;return q;};
const W=`<div style="font-family:Georgia,serif;max-width:500px;margin:0 auto;padding:40px 20px;color:#1a1a1a;">`;
const bS=`style="background:#f9f7f4;border-radius:12px;padding:24px;margin-bottom:28px;"`;
const tS=`style="width:100%;border-collapse:collapse;"`;
const cL=`style="padding:8px 0;color:#888;font-size:13px;"`;
const cR=`style="padding:8px 0;font-weight:500;text-align:right;"`;
const gL=`style="border-top:1px solid #e8e0d5;"`;
const gA=`style="padding:12px 0 4px;font-weight:600;color:#c9a96e;"`;
const gR=`style="padding:12px 0 4px;font-weight:600;color:#c9a96e;text-align:right;"`;
try{
const body=await req.json();let type=body?.type;const b=body?.booking;US=isUsCc(b?.country_code);
// VOORBEELD (30-11-2026): de app toont de factuur precies zoals de klant hem
// krijgt, zonder hem te versturen. Alleen voor de factuur en alleen met een
// login: dezelfde controles als versturen (salon uit de database, afspraak van
// deze salon, medewerkersrechten), maar geen mailplafond-telling en geen mail.
// Het antwoord bevat alleen onderwerp + HTML, nooit het adres van de klant.
// Een EIGEN type (invoice_preview) en geen vlag naast "invoice": een oudere
// versie van deze functie kent dat type niet en weigert het (403), in plaats
// van een vlag te negeren en de factuur echt naar de klant te sturen.
const isPreview=type==="invoice_preview";
if(isPreview){if(!callerId)return new Response(JSON.stringify({error:"preview_not_supported"}),{status:400,headers:{...headers,"Content-Type":"application/json"}});type="invoice";}
// Een ingelogde gebruiker (eigenaar of medewerker in de app) mag alleen de mails
// versturen die de app zelf verstuurt (src/shared.jsx sendEmails). Alleen van de
// server, met x-internal-secret: de platformmails die als "Vellu" uitgaan
// (payment_failed, trial_ending, trial_expired, renewal_reminder,
// subscription_invoice, en sinds 10-10-2026 trial_autopay_on,
// trial_autopay_ending, trial_autopay_today), appointment_reminder, owner_cancellation, de
// aanmeldmails van de wachtlijst (waitlist_confirmation, waitlist_joined) en de
// vooruitbetalingsmails (booking_pending_payment, prepay_reminder,
// prepay_expired). waitlist_spot_open en de salonfactuur (invoice) blijven vanuit
// de app. Tot 05-10-2026 kon elk account met een login ook de server-types sturen.
// staff_invite (uitnodiging voor een teamlid) is ook alleen van de server
// (create-staff-account).
// fee_request (03-12-2026): mail aan de klant over de no-show- of late-
// annuleringsvergoeding, direct na het markeren in de app. Bedrag, soort en
// klant komen uit de database (zie hieronder), nooit uit de aanvraag.
const BROWSER_TYPES=["booking_confirmation","booking_notification","refund_sent","appointment_updated","invoice","booking_cancelled","waitlist_spot_open","fee_request"];
if(callerId&&!BROWSER_TYPES.includes(type))return new Response(JSON.stringify({error:"type_not_allowed"}),{status:403,headers:{...headers,"Content-Type":"application/json"}});
// AANROEPER MET EEN LOGIN: DE SERVER BEPAALT SALON, ONTVANGER EN BETAALGEGEVENS
// (audit E2-02 / R-01, 05-10-2026). Tot die dag kwamen afzendernaam, logo,
// ontvanger en IBAN/betaallink gewoon uit de aanvraag: elk account (aanmelden
// is open) kon een "factuur" van een echte salon met het IBAN van een
// oplichter naar willekeurige adressen sturen. Nu:
//  - de salon van de aanroeper komt uit de database: een actieve
//    staff_members-rij van een ANDERE eigenaar = medewerker van die salon,
//    anders haar eigen profiel = eigenaar, anders 403 no_salon;
//  - naam, logo, accent, slug, salonadres, valuta en de zichtbaarheids-
//    schakelaars voor personeel komen uit dat profiel;
//  - elk type over een afspraak EIST appointment_id: de klant (adres, naam,
//    telefoon) komt uit die afspraak van deze salon, en een medewerker moet
//    zelf op die afspraak staan (tenzij de salon "alles zien" aan heeft);
//    waitlist_spot_open EIST waitlist_id van een wachtlijstrij die de app in
//    het afgelopen uur op 'notified' zette;
//  - booking_notification gaat alleen naar de eigenaar (adres uit de database)
//    en naar teamleden van deze salon, hooguit 10 adressen;
//  - IBAN, betaallink, adres, KVK en btw-nummer komen uit het extra
//    factuurprofiel (invoice_profile_id / _index), de regel van
//    book-appointment 12a (één stylist met eigen gegevens) of het salon-
//    profiel; voor een medewerker haar eigen rekening (IBAN en link samen) of
//    anders die van de salon, en adres/KVK/btw uit haar rij met het profiel als
//    terugval;
//  - een annuleerlink alleen met een token van deze afspraak (de link wordt
//    opnieuw opgebouwd als vellu.cc/cancel/<token>); "vellu" in de salonnaam
//    wordt "Salon" (afzender, onderwerp en tekst).
// Inhoud (regels, bedragen, belasting, datum/tijd, taal) blijft uit de
// aanvraag komen. Aanroepen met x-internal-secret veranderen niet.
if(callerId){
const deny=(code,status=403)=>new Response(JSON.stringify({error:code}),{status,headers:{...headers,"Content-Type":"application/json"}});
const enc=encodeURIComponent;
const me=(await rest(`staff_members?user_id=eq.${enc(callerId)}&owner_id=neq.${enc(callerId)}&active=eq.true&select=id,owner_id,name,email,address,kvk_number,btw_id,iban,iban_holder,payment_link&limit=1`))?.[0]||null;
const salonId=me?me.owner_id:callerId;
// Voorbeeld alleen voor de eigenaar: het antwoord bevat de factuur-HTML met
// bedragen, en een medewerker met staff_view_revenue=false mag die niet lezen
// (01-12-2026). Alleen de eigenaar-app gebruikt het voorbeeld.
if(isPreview&&me)return deny("preview_owner_only");
const pr=(await rest(`profiles?id=eq.${enc(salonId)}&select=business_name,salon_email,email,logo_url,accent_color,slug,country_code,timezone,iban,iban_holder,payment_link,address,kvk_number,btw_id,invoice_profiles,show_logo_on_invoice,staff_view_client_contact,staff_view_revenue,staff_see_all,staff_can_invoice,deactivated_at,fee_email_enabled,cancel_deadline_hours`))?.[0];
if(!pr)return deny("no_salon");
// Gedeactiveerde salon (23-10-2026): ook met een nog geldige login geen mails
// meer vanuit de app.
if(pr.deactivated_at)return deny("salon_deactivated");
const salonName=String(pr.business_name||"");
// Vroeg de app om een mail aan de eigenaar (booking_notification)? Vastleggen
// vóór owner_email hieronder door het adres uit de database wordt vervangen.
const ownerAsked=!!b.owner_email;
b.salon_name=salonName;
b.salon_logo=pr.logo_url||"";
b.salon_accent=pr.accent_color||"";
b.salon_slug=pr.slug||"";
b.salon_email=pr.salon_email||"";
b.owner_email=pr.salon_email||pr.email||null;
b.country_code=pr.country_code||"NL";US=isUsCc(b.country_code);
b.timezone=pr.timezone||null;
b.currency=CUR_BY_COUNTRY[String(pr.country_code||"").toUpperCase()]||"€";
b.staff_view_client_contact=pr.staff_view_client_contact;
b.staff_view_revenue=pr.staff_view_revenue;
// Annuleerlink: alleen met een token van deze afspraak (hieronder gecontroleerd),
// en altijd opnieuw opgebouwd als https://vellu.cc/cancel/<token>. De app bouwt
// hem met window.location.origin, dus vanaf localhost, een preview of www. komt
// er een andere host mee; die nemen we niet over, maar de link valt ook niet weg.
const cm=/^https?:\/\/[^\/?#\s]+\/cancel\/([0-9a-f]{64})$/.exec(String(b.cancel_url||""));
b.cancel_url=null;
const APPT_TYPES=["booking_confirmation","booking_notification","refund_sent","appointment_updated","invoice","booking_cancelled","fee_request"];
if(APPT_TYPES.includes(type)){
// OVERGANG (05-10-2026): tabbladen die nog de oude app draaien sturen geen
// appointment_id mee. Dan de jongste afspraak van DEZE salon met precies dat
// e-mailadres; zonder zo’n afspraak blijft het 400. Niet zwakker dan de nieuwe
// regel (er moet een afspraak van de salon met dat adres bestaan). Weghalen
// zodra alle tabbladen herladen zijn (na een paar dagen).
if(!UUID_RE.test(String(b.appointment_id||""))&&typeof b.client_email==="string"&&b.client_email.includes("@")){
const old=(await rest(`appointments?owner_id=eq.${enc(salonId)}&client_email=eq.${enc(b.client_email)}&select=id&order=created_at.desc&limit=1`))?.[0];
if(old)b.appointment_id=old.id;
}
if(!UUID_RE.test(String(b.appointment_id||"")))return deny("appointment_id_required",400);
const ap=(await rest(`appointments?id=eq.${enc(b.appointment_id)}&owner_id=eq.${enc(salonId)}&select=id,client_email,client_name,client_phone,staff_id,staff_assignments,service_breakdown,service_price,service_name,date,time,status,cancellation_reason,no_show_fee,late_cancel_fee,amount_paid,paid_at,fee_email_sent_at,products,payment_method&limit=1`))?.[0];
if(!ap)return deny("appointment_not_found");
const apStaff=[...new Set([ap.staff_id,...Object.values(ap.staff_assignments||{}),...(Array.isArray(ap.service_breakdown)?ap.service_breakdown.map((p:any)=>p?.staff_id):[])].filter((x:any)=>typeof x==="string"&&x))];
if(me&&pr.staff_see_all!==true&&!apStaff.includes(me.id))return deny("appointment_not_found");
b.client_email=ap.client_email||"";
b.client_name=ap.client_name||"";
b.client_phone=ap.client_phone||null;
// FACTUUR VAN EEN MEDEWERKER (05-12-2026, Tammy Taylor Bonaire: "Facturen
// versturen" aan, "Omzet & prijzen" uit). Met omzet verborgen kent de app de
// bedragen niet en stuurt ze niet mee; daarom rekent de server haar factuur
// ALTIJD zelf uit, met dezelfde regels als de app (staffShare.ts; 100.000
// willekeurige afspraken gaven 0 verschil in de bedragen met wat de app stuurt
// als de omzet zichtbaar is). Ook met omzet zichtbaar: een tabblad dat nog "omzet uit"
// denkt (de eigenaar zette hem net aan) stuurt anders niets en kreeg dan de
// hele boeking zonder betaalregels. Wat de aanvraag aan bedragen meestuurt telt
// voor een medewerker dus nooit. Alleen haar eigen afspraak, ook als het team
// elkaars agenda ziet: haar aandeel in de afspraak van een collega bestaat
// niet, en de app biedt alleen eigen afspraken aan.
// Volgorde: eerst "mag zij factureren" (van DEZE salon; staffMayInvoice verderop
// zoekt op user_id en kan bij iemand in twee salons de andere vinden), dan de
// afspraak, dan het adres (klantgegevens kunnen verborgen zijn, dan weet de app
// het niet; een eigen foutcode zodat de app "geen e-mailadres" meldt).
// Lezen van team of catalogus mislukt: geen factuur (fout 500, de app zegt
// "probeer opnieuw") in plaats van een factuur met de verkeerde bedragen.
if(type==="invoice"&&me){
if(pr.staff_can_invoice===false)return deny("invoicing_not_allowed");
if(!apStaff.includes(me.id))return deny("appointment_not_found");
if(!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(String(ap.client_email||"").trim()))return deny("no_client_email",400);
let svcs:any[]=[],ovStaff:any[]=[];const names:string[]=[String(me.name||"")].filter(Boolean);
// Teamnamen zoals de app ze heeft: alleen actieve leden, op positie, haar eigen
// naam eerst (partLabelOf stopt bij de eerste naam die het vindt).
const team=await rest(`staff_members?owner_id=eq.${enc(salonId)}&active=eq.true&select=id,name&order=position.asc`);for(const t of (team||[]))if(t?.id!==me.id&&t?.name&&!names.includes(t.name))names.push(String(t.name));
if(needsCatalog(ap)){
// Oudere gedeelde boeking zonder opgeslagen deelprijzen: de prijzen per deel uit
// de catalogus, net als de app (diensten met varianten en extra's, teamprijzen).
const ids=[...new Set(ap.service_breakdown.map((p:any)=>p?.service_id).filter((x:any)=>typeof x==="string"&&UUID_RE.test(x)))];
if(ids.length){
const rows=await rest(`services?owner_id=eq.${enc(salonId)}&id=in.(${ids.join(",")})&select=id,price,service_variants(id,name_nl,name_en,name_es,price,position),service_extras(name_nl,name_en,name_es,price,position)`);
svcs=(rows||[]).map((s:any)=>({id:s.id,price:s.price,variants:(s.service_variants||[]).sort((x:any,y:any)=>(x.position||0)-(y.position||0)),extras:(s.service_extras||[]).sort((x:any,y:any)=>(x.position||0)-(y.position||0))}));
const ov=await rest(`staff_service_prices?service_id=in.(${ids.join(",")})&select=staff_id,service_id,variant_id,price`);const per:Record<string,any[]>={};for(const o of (ov||[]))(per[o.staff_id]=per[o.staff_id]||[]).push({service_id:o.service_id,variant_id:o.variant_id,price:o.price});ovStaff=Object.entries(per).map(([id,price_overrides])=>({id,price_overrides}));
}
}
const mny=staffInvoiceMoney(ap,{id:me.id,name:String(me.name||"")},svcs,ovStaff,names);
b.price=mny.price;b.items=mny.items;b.service_name=mny.service_name;b.amount_paid=mny.amount_paid;b.paid_in_full=mny.paid_in_full;b.payment_request=mny.payment_request;
b.date=ap.date||b.date;
// De app rekent de belasting voor een medewerker met één tarief (salon_btw_rate);
// regels per tarief horen bij de eigenaarsfactuur en passen niet bij dit bedrag.
delete b.tax_lines;
}
// Een medewerker zonder zicht op omzet stuurt geen prijs mee (StaffApp); dan het
// bedrag van de afspraak zelf, anders stond er "Totaal 0,00" in de bevestiging.
if(b.price===undefined||b.price===null||b.price==="")b.price=ap.service_price;
// Annuleerlink voor een medewerker (05-12-2026): zij leest geen tokens meer
// (RLS alleen de eigenaar; met het token gaf cancel-appointment prijs en
// e-mailadres van de klant terug). Bij een bevestiging of wijziging zoekt de
// server het open token van deze afspraak zelf op; wat de app meestuurt telt
// voor haar niet. Geen open token = mail zonder link, zoals voorheen.
if(me&&(type==="booking_confirmation"||type==="appointment_updated")){try{const tk=await rest(`cancellation_tokens?appointment_id=eq.${enc(ap.id)}&used=not.is.true&expires_at=gt.${enc(new Date().toISOString())}&select=token&order=created_at.desc&limit=1`);const t=String(tk?.[0]?.token||"");if(/^[0-9a-f]{64}$/.test(t))b.cancel_url=`https://vellu.cc/cancel/${t}`;}catch(e){console.error("annuleertoken opzoeken mislukt:",e);}}
else if(cm){const tk=await rest(`cancellation_tokens?token=eq.${cm[1]}&appointment_id=eq.${enc(ap.id)}&select=id&limit=1`);if(tk?.length)b.cancel_url=`https://vellu.cc/cancel/${cm[1]}`;}
// Bedrijfs- en betaalgegevens. Eerst de terugval (het salonprofiel), daarna
// overschrijven met het extra factuurprofiel, de stylist (regel 12a) of de
// medewerker zelf.
let pay={iban:pr.iban||"",iban_holder:pr.iban_holder||salonName,payment_link:pr.payment_link||"",address:pr.address||"",kvk:pr.kvk_number||"",btw:pr.btw_id||""};
// Vergoedingsmail: de rekening hoort bij de AFSPRAAK (salon, of regel 12a), niet
// bij wie op de knop drukte. Anders kon een medewerker die de no-show van een
// collega markeerde de hele vergoeding naar haar eigen rekening laten vragen.
if(me&&type!=="fee_request"){
// IBAN, tenaamstelling en betaallink horen bij één rekening, net als bij regel
// 12a: heeft zij een eigen IBAN of betaallink, dan alleen de hare; anders die van
// de salon. Per veld terugvallen gaf een factuur met HAAR IBAN en QR maar een
// "Betaal online"-knop naar de SALON (of andersom). Adres, KVK en btw-nummer
// vallen wel per veld terug op het profiel.
const own=String(me.iban||"").trim()||String(me.payment_link||"").trim();
const acct=own?{iban:me.iban||"",iban_holder:me.iban_holder||me.name||"",payment_link:me.payment_link||""}:{iban:pay.iban,iban_holder:pay.iban_holder,payment_link:pay.payment_link};
pay={...acct,address:me.address||pay.address,kvk:me.kvk_number||pay.kvk,btw:me.btw_id||pay.btw};
if(type==="invoice")b.salon_name=`${salonName} — ${me.name||""}`.replace(/ — $/,"");
}else{
const extras=Array.isArray(pr.invoice_profiles)?pr.invoice_profiles:[];
const idx=Number.isInteger(b.invoice_profile_index)?b.invoice_profile_index:null;
const ext=type==="fee_request"?null:(b.invoice_profile_id?extras.find((x:any)=>x&&x.id&&x.id===b.invoice_profile_id):null)||(idx!==null&&idx>=0&&idx<extras.length?extras[idx]:null);
if(ext){
// Extra factuurprofiel: zijn EIGEN gegevens, zonder terugval op de salon —
// zo deed de app het ook (een tweede persoon factureert met haar eigen rekening).
pay={iban:ext.iban||"",iban_holder:ext.iban_holder||ext.label||"",payment_link:ext.payment_link||"",address:ext.address||"",kvk:ext.kvk_number||"",btw:ext.btw_id||""};
if(type==="invoice"&&ext.label)b.salon_name=`${salonName} — ${ext.label}`;
}else if(apStaff.length===1){
// Regel 12a van book-appointment: precies één stylist op de afspraak met
// eigen IBAN of betaallink → haar rekening (vooruitbetaling ging daar ook heen).
const s=(await rest(`staff_members?id=eq.${enc(apStaff[0])}&owner_id=eq.${enc(salonId)}&select=name,iban,iban_holder,payment_link&limit=1`))?.[0];
if(s&&(String(s.iban||"").trim()||String(s.payment_link||"").trim()))pay={...pay,iban:String(s.iban||""),iban_holder:String(s.iban_holder||s.name||""),payment_link:String(s.payment_link||"")};
}
}
b.salon_iban=pay.iban;b.iban_holder=pay.iban_holder;b.payment_link=pay.payment_link;
b.salon_address=pay.address;b.salon_kvk=pay.kvk;b.salon_btw=pay.btw;
if(type==="invoice"&&pr.show_logo_on_invoice===false)b.salon_logo="";
if(type==="fee_request"){
// Vergoedingsmail (03-12-2026): alles uit de afspraak zelf. Soort uit de status
// (no_show, of cancelled met reden late_cancel), bedrag uit de kolom die de
// trigger bij het markeren vulde, min wat de klant al betaalde (vooruitbetaling).
// De schakelaar van de salon geldt ook hier, niet alleen in de app.
if(pr.fee_email_enabled!==true)return deny("fee_email_off",409);
const kind=ap.status==="no_show"?"no_show":(ap.status==="cancelled"&&ap.cancellation_reason==="late_cancel"?"late_cancel":null);
const fee=Math.round((parseFloat(kind==="no_show"?ap.no_show_fee:ap.late_cancel_fee)||0)*100)/100;
const price=parseFloat(ap.service_price)||0;
const paid=ap.amount_paid!==null&&ap.amount_paid!==undefined?Math.max(0,parseFloat(ap.amount_paid)||0):(ap.paid_at?price:0);
const due=Math.round((fee-paid)*100)/100;
if(!kind||!(fee>0)||due<=0.005)return deny("no_fee_due",409);
if(ap.fee_email_sent_at)return deny("already_sent",409);
if(!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(String(ap.client_email||"").trim()))return deny("no_client_email",400);
b.fee_kind=kind;b.fee=fee;b.fee_paid=paid;b.fee_due=due;b.price=price;
b.fee_pct=price>0?Math.round(fee/price*100):0;
b.cancel_hours=parseInt(String(pr.cancel_deadline_hours??0))||0;
b.service_name=ap.service_name||"";b.date=ap.date||"";b.time=ap.time||"";
}
if(type==="booking_notification"){
// Ontvangers: de eigenaar (adres uit de database) als een MEDEWERKER de
// afspraak maakte of als de app er zelf om vraagt (de eigenaar die zelf een
// afspraak intikt krijgt er geen mail over, zoals voorheen), plus teamleden
// van DEZE salon. Samen hooguit 10 adressen.
const team=await rest(`staff_members?owner_id=eq.${enc(salonId)}&active=not.is.false&email=not.is.null&select=email`);
const teamSet=new Set((team||[]).map((r:any)=>String(r.email||"").trim().toLowerCase()).filter(Boolean));
const wantOwner=(!!me||ownerAsked)&&!!b.owner_email;
const ownerLc=wantOwner?String(b.owner_email).trim().toLowerCase():"";
const staffOut:string[]=[];
for(const em of (Array.isArray(b.staff_emails)?b.staff_emails:[])){const e=String(em||"").trim();const lc=e.toLowerCase();if(e&&teamSet.has(lc)&&lc!==ownerLc&&!staffOut.some(x=>x.toLowerCase()===lc))staffOut.push(e);}
b.owner_email=wantOwner?b.owner_email:null;
b.staff_emails=staffOut.slice(0,wantOwner?9:10);
}
}else if(type==="waitlist_spot_open"){
// OVERGANG (05-10-2026), zelfde reden als bij appointment_id: de oude app stuurt
// geen waitlist_id. Dan de zojuist (laatste uur) op notified gezette rij van deze
// salon met precies dat e-mailadres. Weghalen na een paar dagen.
if(!UUID_RE.test(String(b.waitlist_id||""))&&typeof b.client_email==="string"&&b.client_email.includes("@")){
const recent=new Date(Date.now()-60*60*1000).toISOString();
const old=(await rest(`waitlist?owner_id=eq.${enc(salonId)}&client_email=eq.${enc(b.client_email)}&status=eq.notified&notified_at=gte.${enc(recent)}&select=id&order=notified_at.desc&limit=1`))?.[0];
if(old)b.waitlist_id=old.id;
}
if(!UUID_RE.test(String(b.waitlist_id||"")))return deny("waitlist_id_required",400);
// notified_at schrijft de app met de klok van het toestel. Een uur speling,
// zodat een telefoon die achterloopt de klant niet stil overslaat (een klok die
// voorloopt komt altijd door de gte).
const since=new Date(Date.now()-60*60*1000).toISOString();
const w=(await rest(`waitlist?id=eq.${enc(b.waitlist_id)}&owner_id=eq.${enc(salonId)}&status=eq.notified&notified_at=gte.${enc(since)}&select=*&limit=1`))?.[0];
if(!w)return deny("waitlist_entry_not_found");
b.client_email=w.client_email||"";
b.client_name=w.client_name||"";
if(["nl","en","es"].includes(w.lang))b.lang=w.lang;
}
// MAILPLAFOND PER SALON (audit 05-10-2026, zwakke plek 2; sinds 12-11-2026).
// Aanmelden is open en een eigenaar mag afspraken met elk adres aanmaken; zo
// kon één account onbeperkt mails via Vellu laten versturen. claim_salon_email
// telt elke aanvraag met een login en weigert boven 120 per uur / 400 per 24
// uur (salon jonger dan 7 dagen: 30 / 100). Server-aanroepen tellen niet mee.
// Lukt de telling zelf niet, dan gaat de mail gewoon uit: liever een gemiste
// telling dan een gemiste bevestiging.
if(!isPreview)try{
const lr=await fetch(`${SU}/rest/v1/rpc/claim_salon_email`,{method:"POST",headers:{"apikey":SK,"Authorization":`Bearer ${SK}`,"Content-Type":"application/json"},body:JSON.stringify({p_owner:salonId,p_kind:String(type||"")})});
if(lr.ok){const v=await lr.json();if(v==="hour"||v==="day")return deny("mail_limit",429);}
else console.error("claim_salon_email failed:",lr.status,(await lr.text().catch(()=>"")).slice(0,200));
}catch(e){console.error("claim_salon_email error:",e);}
}
const lang=b.lang||"nl";const nD=fmtD(b.date,lang);CURSYM=(typeof b.currency==="string"&&b.currency.trim())?b.currency.replace(/^\s+/,""):"€";
// Owner-facing emails (booking_notification, owner_cancellation,
// waitlist_joined) render in the SALON's language, not the client's booking
// language — callers pass owner_lang (derived from the salon's country).
// Fallback nl = the historical behaviour, so old callers are unaffected.
const oLang=["nl","en","es"].includes(b.owner_lang)?b.owner_lang:"nl";
// Friendly sender: show the salon's name and route replies to the salon. A
// recognisable From name + Reply-To improves trust and inbox placement vs bare
// noreply@. Dat geldt voor mails die NAMENS de salon naar haar klanten gaan.
//
// PLATFORMMAILS (Vellu → eigenaar, over haar eigen abonnement) zijn iets anders.
// Tot 05-10-2026 liepen die door dezelfde regel: de aanroepers geven salon_name
// = haar bedrijfsnaam en owner_email = haar adres mee, dus de mail kwam binnen
// als "<salonnaam> <noreply@vellu.cc>" met haar EIGEN adres als Reply-To, terwijl
// de tekst zegt "Antwoord gewoon op deze mail". Haar antwoord kwam in haar eigen
// inbox terecht en nooit bij ons. Deze types gaan daarom altijd uit als Vellu,
// met ons adres als Reply-To (zelfde als send-source-request).
const PLATFORM_TYPES=["renewal_reminder","trial_ending","trial_expired","payment_failed","subscription_invoice","trial_autopay_on","trial_autopay_ending","trial_autopay_today"];
const VELLU_REPLY_TO="mirahventures@vellu.cc";
const isPlatform=PLATFORM_TYPES.includes(type);
// Een salon mag niet als "Vellu" (of "Vellu Support") mailen: met een login
// wordt zo'n salonnaam "Salon", in de afzender én in onderwerp en tekst (die
// lezen b.salon_name). Platformmails en interne aanroepen blijven. Op 05-10-2026
// heeft geen enkele salon "vellu" in haar naam.
if(callerId&&/vellu/i.test(String(b.salon_name||"")))b.salon_name="Salon";
let fromName=isPlatform?"Vellu":(String(b.salon_name||"Vellu").replace(/[<>\r\n"]/g,"").trim()||"Vellu").slice(0,64);
if(callerId&&/vellu/i.test(fromName))fromName="Salon";
const fromLine=`${fromName} <${F}>`;
const replyTo=isPlatform?VELLU_REPLY_TO:((String(b.salon_email||b.owner_email||"").trim())||null);
// rt = afwijkend Reply-To voor één mail (zie ownerReplyFor); weggelaten = replyTo.
const send=(to,subject,html,rt)=>sendEmail(to,subject,html,fromLine,rt===undefined?replyTo:rt);
// "Je Vellu-login" in platformmails (08-12-2026): het loginadres alleen tonen
// als de mail naar precies dat adres gaat. Gaat hij naar een ander adres (een
// los salon- of balieadres), dan noemen we de login niet. De factuur toont het
// adres al, dus daarvoor geen opzoeking.
const loginMail=isPlatform&&type!=="subscription_invoice"?await loginEmailOf(b.owner_id):null;
const showLogin=!!loginMail&&loginMail===String(plainText(b.owner_email)||"").trim().toLowerCase();
// Kaartregel "Je Vellu-login" voor de platformmails in de Team Vellu-opmaak
// (sinds 08-12-2026 alle abonnementsmails). Lang adres mag afbreken.
const loginRow=showLogin?[tmIcon("user"),tmLab(txt(oLang,"Je Vellu-login","Your Vellu login","Tu acceso a Vellu"))+tmVal(`<span style="word-break:break-word;overflow-wrap:anywhere;">${esc(loginMail)}</span>`)+tmSub(txt(oLang,"Log altijd in met precies dit adres.","Always sign in with exactly this address.","Inicia sesión siempre con exactamente esta dirección."))]:null;
// Datum midden in een zin: fmtD geeft NL/ES een hoofdletter ("Dinsdag 8 december").
const lcO=(s)=>oLang==="en"?String(s):String(s).charAt(0).toLowerCase()+String(s).slice(1);
// BETAALLINK ZONDER INLOGGEN (08-12-2026, na Get Niq'd Up: ze kon niet inloggen
// en de knop in "je betaling is niet gelukt" ging naar vellu.cc/owner, waar je
// eerst moet inloggen). Deze vier mails krijgen een persoonlijke link
// www.vellu.cc/pay/<token>: daar betaalt ze met één tik het abonnement van haar
// eigen salon, zonder login (edge function pay-link, pagina src/PayLink.jsx).
// Alleen de sha256 van het token gaat de database in (public.pay_links), met
// het plan en interval waar de mail over gaat; geldig 7 dagen. Lukt het opslaan
// niet, dan gaat de mail gewoon uit met de oude knop naar het dashboard.
// Alleen van de server (x-internal-secret): met een login komen deze types hier
// niet (BROWSER_TYPES).
const PAY_LINK_TYPES=["payment_failed","renewal_reminder","trial_expired","trial_ending"];
const payIntervalOf=(t)=>t==="renewal_reminder"?"yearly":t==="payment_failed"&&b.billing_interval==="yearly"?"yearly":"monthly";
const payUrl=!callerId&&PAY_LINK_TYPES.includes(type)?await payLinkFor(b.owner_id,type,b.plan,payIntervalOf(type),oLang):null;
// Regel onder de betaalknop: zo weet wie niet kan inloggen dat het zonder kan.
const payNoteTxt=txt(oLang,"Deze knop werkt 7 dagen, ook als je niet bent ingelogd.","This button works for 7 days, even if you're not signed in.","Este botón funciona durante 7 días, aunque no hayas iniciado sesión.");
// MELDINGEN AAN DE SALON over een klant (booking_notification,
// owner_cancellation, waitlist_joined en de salonkopie van prepay_expired)
// hadden het adres van de salon zelf als Reply-To: wie antwoordde, schreef
// zichzelf. Een antwoord op zo'n melding is voor de KLANT bedoeld, dus gaat het
// Reply-To naar het klantadres. Twee uitzonderingen, beide terug naar het
// salonadres: er is geen bruikbaar klantadres (een afspraak die de salon zelf
// intikte kan "." als adres hebben; Resend weigert de hele mail op een ongeldig
// Reply-To), of de ontvanger is een medewerker voor wie klantgegevens uit staan
// (staff_view_client_contact) — het Reply-To zou haar het adres alsnog geven.
const clientReply=/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(String(b.client_email||"").trim())?String(b.client_email).trim():null;
const ownerReplyFor=(em)=>(clientReply&&!(em!==b.owner_email&&b.staff_view_client_contact===false))?clientReply:replyTo;
const eC=esc(b.client_name),eS=esc(b.salon_name),eSv=esc(b.service_name),eT=esc(usTime(b.time)),eD=esc(nD),ePh=esc(b.client_phone),eIN=esc(b.invoice_number),eAd=esc(b.salon_address),eKv=esc(b.salon_kvk),eBt=esc(b.salon_btw),eIb=esc(b.salon_iban),eSl=esc(b.salon_slug);
// Salon accent colour — every salon email is branded with it (falls back to
// Vellu gold when not provided, e.g. Vellu's own subscription invoice).
const AC=acOf(b);
const sCU=safeImgSrc(b.cancel_url);
// NIEUWE OPMAAK VOOR DE KLANTMAILS (29-11-2026). Eerst alleen de bevestiging,
// dezelfde dag ook de rest ("doe die ook"): reservering + betaalherinnering,
// terugbetaling, vervallen reservering, annulering, wijziging, factuur,
// herinnering en de twee wachtlijstmails. Opbouw zoals het scherm na het
// boeken: rond icoon, titel, korte tekst, één kaart met regels (icoontegel +
// label + waarde, bedrag rechts groot), daaronder knoppen. Elk gekleurd element
// heeft een vl-klasse; mailDoc geeft daar de donkere versie bij. Een element
// zonder klasse blijft in donkere modus licht (of donkere tekst op donker).
// Meldingen aan de salon (booking_notification e.d.) volgen sinds 06-12-2026
// ook (sMail, onder replyHint).
const nLab=(t)=>`<div class="vl-m" style="font-family:${SANS};font-size:10px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:#8a837a;line-height:1.4;">${t}</div>`;
const nVal=(t)=>`<div class="vl-t" style="font-family:${SANS};font-size:15px;font-weight:500;color:#1a1a1a;line-height:1.4;margin-top:2px;">${t}</div>`;
const nSub=(t)=>`<div class="vl-m" style="font-family:${SANS};font-size:13px;color:#6b655e;line-height:1.45;margin-top:2px;">${t}</div>`;
// Regel in de kaart. icon leeg = geen tegel (bijv. bedrijfsgegevens).
const nRow=(icon,body,right,last)=>`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="${last?"":"vl-sep"}" style="border-collapse:collapse;${last?"":"border-bottom:1px solid #e9e3d9;"}"><tr>${icon?`<td width="42" valign="top" style="width:42px;padding:14px 0;">${dualImg(icon,AC,30,30,"display:block;")}</td>`:""}<td valign="${right?"middle":"top"}" style="padding:14px 0;">${body}</td>${right?`<td class="vl-ac vl-amt" valign="middle" align="right" style="padding:14px 0 14px 12px;white-space:nowrap;font-family:${DISP};font-size:21px;line-height:1;color:${AC};">${right}</td>`:""}</tr></table>`;
// Bedragregel binnen een kaartregel: label links, bedrag rechts.
// k: leeg = gewone regel, 1 = post (naam donker), 2 = eindbedrag (vet, accent).
const nKV=(l,r,k,w)=>`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-top:4px;"><tr><td class="${k?"vl-t":"vl-m"}" valign="top" style="padding:0;font-family:${SANS};font-size:13px;line-height:1.45;color:${k?"#1a1a1a":"#6b655e"};${k===2?"font-weight:600;":""}">${l}</td><td class="${k===2?"vl-ac":"vl-t"}" valign="top" align="right" style="padding:0 0 0 12px;${w?"":"white-space:nowrap;"}font-family:${SANS};font-size:13px;line-height:1.45;font-weight:${k===2?600:500};color:${k===2?AC:"#1a1a1a"};">${r}</td></tr></table>`;
// Groot bedrag op een eigen regel onder het label, voor een totaal met een uitsplitsing eronder
// (een derde kolom naast nKV-regels wordt te breed op een telefoon en scheidt het bedrag van zijn label).
const nBig=(t)=>`<div class="vl-ac" style="font-family:${DISP};font-size:21px;line-height:1.25;color:${AC};margin:4px 0 4px;white-space:nowrap;">${t}</div>`;
// Kaart: regels als [icoon, inhoud, bedrag rechts]; null wordt overgeslagen.
const nCard=(rows)=>{const r=rows.filter(Boolean);return r.length?`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="vl-card" style="border-collapse:separate;background:#f9f7f4;border:1px solid #ebe5dc;border-radius:16px;margin:0 0 28px;"><tr><td style="padding:2px 20px;">${r.map((x,i)=>nRow(x[0],x[1],x[2]||"",i===r.length-1)).join("")}</td></tr></table>`:"";};
const nHead=(icon,title,intro)=>`<div style="text-align:center;">${dualImg(icon,AC,56,56,"display:block;margin:0 auto 16px;")}</div><h2 class="vl-t" style="font-family:${DISP};font-weight:400;font-size:24px;line-height:1.25;margin:0 0 8px;text-align:center;color:#1a1a1a;">${title}</h2>${intro?`<p class="vl-m" style="font-family:${SANS};color:#6b655e;font-size:14px;line-height:1.55;text-align:center;margin:0 auto 24px;max-width:420px;">${intro}</p>`:`<div style="height:16px;line-height:16px;font-size:0;">&nbsp;</div>`}`;
// Hoofdknop in de accentkleur (acOf maakt een heel licht accent al donkerder,
// dus witte tekst blijft leesbaar). href onbewerkt meegeven: hier ge-escaped.
const nBtn=(href,label)=>`<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;border-collapse:separate;"><tr><td style="background:${AC};border-radius:8px;text-align:center;"><a href="${esc(href)}" style="display:inline-block;padding:12px 28px;font-family:${SANS};font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#ffffff;text-decoration:none;">${label}</a></td></tr></table>`;
// Tweede knop (wit met een accentrand, donker in donkere modus via .vl-btn),
// zoals btn2 in _shared/clientMail.ts. Nu voor "Bekijk je stempelkaart".
const nBtn2=(href,label)=>`<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 24px;border-collapse:separate;"><tr><td class="vl-btn" style="background:#ffffff;border:1px solid ${acMix(AC,0.32)};border-radius:8px;text-align:center;"><a class="vl-ac" href="${esc(href)}" style="display:inline-block;padding:12px 26px;font-family:${SANS};font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${AC};text-decoration:none;">${label}</a></td></tr></table>`;
const nCardBtn=(u)=>u?nBtn2(u,txt(lang,"Bekijk je stempelkaart","View your loyalty card","Ver tu tarjeta de fidelidad")):"";
const nCancel=(text)=>sCU?`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="vl-cx" style="border-collapse:separate;background:#fdf7f6;border:1px solid #f0dcd8;border-radius:16px;margin:0 0 28px;"><tr><td style="padding:18px 20px;text-align:center;"><p class="vl-m" style="font-family:${SANS};color:#6b655e;font-size:13px;line-height:1.5;margin:0 0 12px;">${text}</p><a class="vl-cxb" href="${esc(sCU)}" style="display:inline-block;background:#ffffff;color:#b4443a;border:1px solid #ecc4be;text-decoration:none;padding:10px 22px;border-radius:8px;font-family:${SANS};font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;">${txt(lang,"Afspraak annuleren","Cancel appointment","Cancelar cita")}</a></td></tr></table>`:"";
const nNote=(t)=>`<p class="vl-m" style="font-family:${SANS};color:#6b655e;font-size:13px;line-height:1.55;text-align:center;margin:0 0 16px;">${t}</p>`;
const nFoot=(t)=>`<p class="vl-m" style="font-family:${SANS};color:#8a837a;font-size:13px;text-align:center;margin:0;">${t}</p>`;
const nMail=(inner)=>mailDoc(AC,`<div class="vl-bg" style="font-family:${SANS};max-width:500px;margin:0 auto;padding:40px 20px;color:#1a1a1a;"><div style="font-family:${DISP};">${lH(b)}</div>${inner}</div>`);
// Doorgestreepte oude waarde bij een wijziging.
const nWas=(t)=>`<span style="text-decoration:line-through;">${t}</span>`;
const row=(l,r)=>`<tr><td ${cL}>${l}</td><td ${cR}>${r}</td></tr>`;
const totRow=(l,r)=>`<tr ${gL}><td style="padding:12px 0 4px;font-weight:600;color:${AC};">${l}</td><td style="padding:12px 0 4px;font-weight:600;color:${AC};text-align:right;">${r}</td></tr>`;
// Regel onder een melding aan de salon: zegt erbij waar een antwoord heen gaat,
// zodat niemand per ongeluk de klant schrijft. Alleen als het Reply-To voor
// deze ontvanger ook echt het klantadres is (zie ownerReplyFor).
const replyHint=(em)=>ownerReplyFor(em)===clientReply&&clientReply?`<p class="vl-m" style="font-family:${SANS};color:#8a837a;font-size:12px;line-height:1.5;text-align:center;margin:0;word-break:break-word;overflow-wrap:anywhere;">${txt(oLang,`Antwoord je op deze mail, dan gaat je bericht rechtstreeks naar ${eC}.`,`If you reply to this email, your message goes straight to ${eC}.`,`Si respondes a este correo, tu mensaje llega directamente a ${eC}.`)}</p>`:"";
// MELDINGEN AAN DE SALON IN DE NIEUWE OPMAAK (06-12-2026; tot dan alleen de
// klantmails, zie hierboven). Zelfde bouwstenen (nHead, nCard, mailDoc met
// donkere modus), in de taal van de salon (oLang). Inhoud, onderwerp, ontvangers
// en Reply-To zijn niet veranderd. Datum en tijd staan samen in één vak, zoals
// in de klantmails. sLab = label in de salontaal; sTxt = langere tekst van de
// klant (reden, notitie) die ook zonder spaties binnen de kaart afbreekt.
const sWrap="word-break:break-word;overflow-wrap:anywhere;";
const sLab=(nl,en,es)=>nLab(txt(oLang,nl,en,es));
const sTxt=(t)=>`<div class="vl-t" style="font-family:${SANS};font-size:14px;color:#1a1a1a;line-height:1.5;margin-top:2px;${sWrap}">${t}</div>`;
// Klantregel: naam, daaronder (als de ontvanger klantgegevens mag zien) de
// extra regels die de aanroeper meegeeft (telefoon, e-mail). Ook die breken af
// (lange naam of e-mailadres zonder spaties maakt de kaart anders breder dan 320px).
const sClient=(subs)=>["user",sLab("Klant","Client","Cliente")+`<div style="${sWrap}">${nVal(eC)}${subs.filter(Boolean).map((x)=>nSub(x)).join("")}</div>`];
const sWhen=(lbl)=>["calendar",lbl+nVal(esc(fmtD(b.date,oLang)))+(b.time?nSub(eT):"")];
const sMail=(icon,title,intro,rows,em)=>nMail(`${nHead(icon,title,intro)}${nCard(rows)}${replyHint(em)}`);
// Betaalblok: betaallink (bunq.me/PayPal.Me met bedrag), SEPA-QR + IBAN.
// Gedeeld door de factuur (type invoice) en Vooruitbetalen (booking_pending_
// payment / prepay_reminder). Leeg als de salon geen link én geen IBAN heeft.
// The SEPA EPC QR + bunq.me amount-append are euro-only. For non-euro salons
// (Bonaire/Aruba/Curacao) we skip the QR and show plain bank details instead,
// with the amount in the salon's own currency (CURSYM) — never a euro QR.
const payBlockHtml=(gross,payRef)=>{
const link=safeImgSrc(b.payment_link);
const ibanP=String(b.salon_iban||"").replace(/\s+/g,"");
if(!link&&!ibanP)return"";
const isEur=CURSYM==="€";
let linkAmt=link;
if(link&&gross>0&&isEur){try{const u=new URL(link);const host=u.hostname.toLowerCase().replace(/^www\./,"");const segs=u.pathname.split("/").filter(Boolean);if((host==="bunq.me"||host==="paypal.me")&&segs.length===1){linkAmt=link.replace(/\/+$/,"")+"/"+gross.toFixed(2);}}catch{/* keep base link */}}
const holder=esc(b.iban_holder||b.salon_name||"");
// Nieuwe opmaak (29-11-2026): een kaart zoals de rest van de klantmail, tint als
// gewone #rrggbb (klassiek Outlook kent geen #rrggbbaa), vl-klassen voor donker.
const pm=(t)=>`<div class="vl-m" style="font-family:${SANS};font-size:12px;color:#6b655e;line-height:1.6;">${t}</div>`;
let h=`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="vl-card" style="border-collapse:separate;background:${acMix(AC,0.06)};border:1px solid ${acMix(AC,0.3)};border-radius:16px;margin:0 0 28px;"><tr><td style="padding:20px;text-align:center;">`;
h+=`<div class="vl-m" style="font-family:${SANS};font-size:10px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#8a837a;margin:0 0 4px;">${txt(lang,"Betalen","Payment","Pago")}</div><div class="vl-ac" style="font-family:${DISP};font-size:24px;line-height:1.15;color:${AC};margin:0 0 14px;">${fP(gross)}</div>`;
if(link)h+=nBtn(linkAmt,txt(lang,"Betaal online","Pay online","Pagar en línea"));
if(ibanP&&gross>0&&isEur){
const qrUrl=`${SU}/functions/v1/payment-qr?iban=${encodeURIComponent(ibanP)}&name=${encodeURIComponent(String(b.iban_holder||b.salon_name||"").slice(0,70))}&amount=${gross.toFixed(2)}&ref=${encodeURIComponent(payRef)}&currency=EUR`;
h+=`<div style="margin:${link?"16px":"0"} 0 8px;">${pm(txt(lang,link?"Of scan met je bank-app:":"Scan met je bank-app:",link?"Or scan with your banking app:":"Scan with your banking app:",link?"O escanea con tu app bancaria:":"Escanea con tu app bancaria:"))}</div>`;
// Witte rand om de QR: in donkere modus heeft een scanner wit nodig rondom.
h+=`<img src="${esc(qrUrl)}" width="150" height="150" alt="SEPA QR" style="display:block;margin:0 auto 10px;border-radius:8px;border:6px solid #ffffff;background:#ffffff;" />`;
// Niet elke bank-app leest deze SEPA-QR (25-09-2026: ABN AMRO weigerde 'm,
// ING niet). Faisal: geen bank bij naam noemen, gewoon zeggen dat het IBAN
// hieronder ook te kopiëren is.
h+=`<div class="vl-m" style="font-family:${SANS};font-size:11px;color:#8a837a;line-height:1.5;margin:0 0 8px;">${txt(lang,"Werkt de QR-code niet in je bank-app? Kopieer dan gewoon het IBAN hieronder en maak het bedrag zelf over, met het kenmerk erbij.","QR code not working in your banking app? Just copy the IBAN below and transfer the amount yourself, adding the reference.","¿El código QR no funciona en tu app bancaria? Copia el IBAN de abajo y transfiere el importe tú mismo, añadiendo la referencia.")}</div>`;
h+=pm(`${esc(ibanP)}${holder?` ${txt(lang,"t.n.v.","in the name of","a nombre de")} ${holder}`:""}<br/>${txt(lang,"o.v.v.","reference:","referencia:")} ${esc(payRef)}`);
}else if(ibanP&&gross>0){
h+=`<div style="margin:${link?"16px":"0"} 0 8px;">${pm(txt(lang,link?"Of maak het bedrag over naar:":"Maak het bedrag over naar:",link?"Or transfer the amount to:":"Transfer the amount to:",link?"O transfiere el importe a:":"Transfiere el importe a:"))}</div>`;
h+=pm(`${holder?`${holder}<br/>`:""}${esc(ibanP)}<br/>${txt(lang,"Bedrag","Amount","Importe")}: ${fP(gross)}<br/>${txt(lang,"o.v.v.","reference:","referencia:")} ${esc(payRef)}`);
}
h+=`</td></tr></table>`;
return h;};
// Annuleerblok onder de klantmails (bevestiging, reservering, herinnering).
// ANNULEERTERMIJN KOMT VAN DE SALON — zie de uitleg bij booking_confirmation.
const cancelBlock=()=>{if(!sCU)return"";
const cdh=parseInt(String(b.cancel_deadline_hours??""));
const cTxt=Number.isFinite(cdh)&&cdh>0
?txt(lang,`Kun je niet komen? Annuleer tot ${cdh} uur van tevoren:`,`Can't make it? Cancel up to ${cdh} hours in advance:`,`¿No puedes venir? Cancela hasta ${cdh} horas antes:`)
:txt(lang,"Kun je niet komen? Annuleer je afspraak hier:","Can't make it? Cancel your appointment here:","¿No puedes venir? Cancela tu cita aquí:");
return nCancel(cTxt);};
// "Toevoegen aan agenda" (29-11-2026): dezelfde twee knoppen als op het scherm
// na het boeken (Google Agenda en Apple / Outlook), onder de bevestiging en de
// verzette afspraak. Ze gaan naar appointment-calendar met het annuleertoken
// uit deze mail; die functie leest de afspraak op het moment van klikken, dus
// ook na verzetten klopt de tijd. Zonder geldig annuleertoken geen knoppen.
// Vanaf de nieuwe opmaak (zelfde dag) met kalendericoontje als PNG.
const calBlock=()=>{const m=/\/cancel\/([0-9a-f]{64})$/.exec(String(sCU||""));if(!m)return"";
const base=`${SU}/functions/v1/appointment-calendar?t=${m[1]}`;
// Zoals de knoppen op het scherm na het boeken: hoofdletters, kalendericoontje,
// twee even brede cellen (ook op de telefoon naast elkaar). Rand = accent voor
// 35% gemengd met wit.
const tint=acMix(AC,0.35);
// Geen nowrap: op een smalle telefoon (Gmail op 360px) liep de rij anders
// buiten de mail; dan liever twee regels in de knop.
// De rand zit op de cel, niet op de link: zo zijn beide knoppen even hoog,
// ook als er op een smalle telefoon één tekst over twee regels gaat.
const cell=(href,label,pad)=>`<td class="vl-btn" width="48%" valign="middle" style="width:48%;background:#ffffff;border:1px solid ${tint};border-radius:8px;text-align:center;"><a class="vl-ac" href="${esc(href)}" style="display:block;color:${AC};text-decoration:none;padding:11px 4px;font-family:${SANS};font-size:11px;line-height:1.35;font-weight:600;letter-spacing:0.05em;text-transform:uppercase;text-align:center;">${dualImg("calbtn",AC,13,13,"display:inline-block;vertical-align:-2px;margin-right:6px;",true)}${label}</a></td>`;
return`<div style="text-align:center;margin:0 0 28px;"><p class="vl-m" style="color:#8a837a;font-family:${SANS};font-size:10px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;margin:0 0 10px;">${txt(lang,"Toevoegen aan agenda","Add to calendar","Agregar al calendario")}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>${cell(base+"&k=google",txt(lang,"Google Agenda","Google Calendar","Google Calendar"))}<td width="4%" style="width:4%;font-size:0;line-height:0;">&nbsp;</td>${cell(base+"&k=ics","Apple / Outlook")}</tr></table></div>`;};
// Vooruitbetalen: de reservering (pending_payment) staat vast tot due_text;
// pas na "Betaling ontvangen" in de app volgt de gewone booking_confirmation
// (met payment "prepaid"). Verstuurd door book-appointment.
if(type==="booking_pending_payment"||type==="prepay_reminder"){
const amt=parseFloat(b.price||0);const eDue=esc(b.due_text||"");
const pb=payBlockHtml(amt,String(b.payment_ref||`${b.salon_name||"Vellu"} ${b.date||""}`).slice(0,100));
const isRem=type==="prepay_reminder";
const subj=isRem
?txt(lang,`Herinnering: betaal vóór ${b.due_text} voor je afspraak bij ${b.salon_name}`,`Reminder: pay before ${b.due_text} for your appointment at ${b.salon_name}`,`Recordatorio: paga antes del ${b.due_text} para tu cita en ${b.salon_name}`)
:txt(lang,`Reservering bij ${b.salon_name}: betaal om te bevestigen`,`Reservation at ${b.salon_name}: pay to confirm`,`Reserva en ${b.salon_name}: paga para confirmar`);
const h2=isRem?txt(lang,"Nog even betalen","One more step: payment","Solo falta el pago"):txt(lang,"Je reservering staat vast","Your reservation is in","Tu reserva está registrada");
const intro=isRem
?txt(lang,`Je reservering bij <strong>${eS}</strong> voor <strong>${eD}</strong> om <strong>${eT}</strong> staat nog open. Maak <strong>${fP(amt)}</strong> over vóór <strong>${eDue}</strong>, anders vervalt de reservering en komt de tijd weer vrij.`,`Your reservation at <strong>${eS}</strong> for <strong>${eD}</strong> at <strong>${eT}</strong> is still open. Transfer <strong>${fP(amt)}</strong> before <strong>${eDue}</strong>, otherwise the reservation expires and the slot is released.`,`Tu reserva en <strong>${eS}</strong> para el <strong>${eD}</strong> a las <strong>${eT}</strong> sigue pendiente. Transfiere <strong>${fP(amt)}</strong> antes del <strong>${eDue}</strong>; si no, la reserva caduca y la hora vuelve a quedar libre.`)
:txt(lang,`Bedankt voor je boeking bij <strong>${eS}</strong>. Maak <strong>${fP(amt)}</strong> over vóór <strong>${eDue}</strong>. Zodra de salon je betaling ziet, is je afspraak definitief en krijg je een bevestiging. Niet op tijd betaald? Dan vervalt de reservering vanzelf en komt de tijd weer vrij.`,`Thank you for booking at <strong>${eS}</strong>. Transfer <strong>${fP(amt)}</strong> before <strong>${eDue}</strong>. As soon as the salon sees your payment, your appointment is final and you receive a confirmation. Not paid in time? The reservation expires automatically and the slot is released.`,`Gracias por reservar en <strong>${eS}</strong>. Transfiere <strong>${fP(amt)}</strong> antes del <strong>${eDue}</strong>. En cuanto el salón vea tu pago, tu cita será definitiva y recibirás una confirmación. ¿No pagas a tiempo? La reserva caduca automáticamente y la hora vuelve a quedar libre.`);
await send(plainText(b.client_email),plainText(subj),nMail(`${nHead("hclock",h2,intro)}${nCard([["calendar",nLab(txt(lang,"Wanneer","When","Cuándo"))+nVal(eD)+nSub(eT)],["scissors",nLab(txt(lang,"Behandeling","Treatment","Servicio"))+nVal(eSv)],["clock",nLab(txt(lang,"Betalen vóór","Pay before","Pagar antes del"))+nVal(eDue)],["tag",nLab(txt(lang,"Totaal","Total","Total")),fP(amt)]])}${pb}${cancelBlock()}${nFoot(txt(lang,`Tot dan, ${eC}!`,`See you then, ${eC}!`,`¡Hasta entonces, ${eC}!`))}`));}
// Termijn verstreken zonder betaling: prepay-watch heeft de reservering op
// cancelled gezet. Klant krijgt uitleg + boekknop; salon een korte melding.
// Te veel betaald en teruggestort door de salon (prijs omlaag na een
// vooruitbetaling). Verstuurd vanuit de app bij "Terugbetaald" op de kaart.
if(type==="refund_sent"){
const refund=parseFloat(b.refund||0)||0;const paidAmt=parseFloat(b.amount_paid||0)||0;
await send(plainText(b.client_email),plainText(txt(lang,`Terugbetaling van ${fP(refund)} door ${b.salon_name}`,`Refund of ${fP(refund)} from ${b.salon_name}`,`Devolución de ${fP(refund)} de ${b.salon_name}`)),nMail(`${nHead("hreceipt",txt(lang,"Terugbetaling","Refund","Devolución"),txt(lang,`<strong>${eS}</strong> heeft <strong>${fP(refund)}</strong> aan je teruggestort: je had ${fP(paidAmt)} vooruitbetaald en je behandeling kost ${fP(b.price)}. Het bedrag staat meestal binnen één tot twee werkdagen op je rekening.`,`<strong>${eS}</strong> has refunded <strong>${fP(refund)}</strong> to you: you paid ${fP(paidAmt)} in advance and your treatment costs ${fP(b.price)}. The amount usually arrives within one or two working days.`,`<strong>${eS}</strong> te ha devuelto <strong>${fP(refund)}</strong>: pagaste ${fP(paidAmt)} por adelantado y tu tratamiento cuesta ${fP(b.price)}. El importe suele llegar en uno o dos días laborables.`))}${nCard([["scissors",nLab(txt(lang,"Behandeling","Treatment","Servicio"))+nVal(eSv)],["calendar",nLab(txt(lang,"Datum","Date","Fecha"))+nVal(eD)+(b.time?nSub(eT):"")],["tag",nLab(txt(lang,"Teruggestort","Refunded","Devuelto"))+nBig(fP(refund))+nKV(txt(lang,"Vooruitbetaald","Paid in advance","Pagado por adelantado"),fP(paidAmt))+nKV(txt(lang,"Prijs behandeling","Treatment price","Precio del tratamiento"),fP(b.price))]])}${nFoot(txt(lang,`Tot de volgende keer, ${eC}!`,`See you next time, ${eC}!`,`¡Hasta la próxima, ${eC}!`))}`));}
if(type==="prepay_expired"){
const eDue=esc(b.due_text||"");const salonUrl=b.salon_slug?`https://vellu.cc/${eSl}`:"https://vellu.cc";
await send(plainText(b.client_email),plainText(txt(lang,`Je reservering bij ${b.salon_name} is vervallen`,`Your reservation at ${b.salon_name} has expired`,`Tu reserva en ${b.salon_name} ha caducado`)),nMail(`${nHead("hx",txt(lang,"Reservering vervallen","Reservation expired","Reserva caducada"),txt(lang,`We hebben geen betaling ontvangen vóór ${eDue}, dus je reservering bij <strong>${eS}</strong> voor <strong>${eD}</strong> om <strong>${eT}</strong> is vervallen en de tijd is weer vrijgegeven. Wil je alsnog komen? Boek gerust opnieuw.`,`We did not receive a payment before ${eDue}, so your reservation at <strong>${eS}</strong> for <strong>${eD}</strong> at <strong>${eT}</strong> has expired and the slot has been released. Still want to come? Feel free to book again.`,`No recibimos ningún pago antes del ${eDue}, así que tu reserva en <strong>${eS}</strong> para el <strong>${eD}</strong> a las <strong>${eT}</strong> ha caducado y la hora vuelve a estar libre. ¿Aún quieres venir? Reserva de nuevo cuando quieras.`))}${nCard([b.date?["calendar",nLab(txt(lang,"Was gepland op","Was scheduled for","Estaba programada para"))+nVal(eD)+(b.time?nSub(eT):"")]:null,b.service_name?["scissors",nLab(txt(lang,"Behandeling","Treatment","Servicio"))+nVal(eSv)]:null])}${nBtn(salonUrl,txt(lang,"Opnieuw boeken","Book again","Reservar de nuevo"))}`));
const rcp=[];if(b.owner_email)rcp.push(b.owner_email);if(b.staff_emails?.length>0)rcp.push(...b.staff_emails);
const eDueO=esc(b.due_text_owner||b.due_text||"");
// Zelfde zichtbaarheidsregel als _hideContact verderop (die const bestaat hier nog niet).
const hideC=(em)=>em!==b.owner_email&&b.staff_view_client_contact===false;
for(const em of rcp){await send(plainText(em),plainText(txt(oLang,`Reservering vervallen: ${b.client_name}`,`Reservation expired: ${b.client_name}`,`Reserva caducada: ${b.client_name}`)),sMail("hx",txt(oLang,"Reservering vervallen","Reservation expired","Reserva caducada"),txt(oLang,`<strong>${eC}</strong> heeft niet vóór ${eDueO} vooruitbetaald. De reservering bij <strong>${eS}</strong> is vervallen en de tijd is weer vrij in je agenda.`,`<strong>${eC}</strong> did not pay in advance before ${eDueO}. The reservation at <strong>${eS}</strong> has expired and the slot is free again in your agenda.`,`<strong>${eC}</strong> no pagó por adelantado antes del ${eDueO}. La reserva en <strong>${eS}</strong> ha caducado y la hora vuelve a estar libre en tu agenda.`),[sClient([(b.client_phone&&!hideC(em))?ePh:""]),sWhen(sLab("Was gepland op","Was scheduled for","Estaba programada para")),["scissors",sLab("Behandeling","Treatment","Servicio")+nVal(eSv)]],em),ownerReplyFor(em));}}
if(type==="booking_confirmation"){
// ANNULEERTERMIJN KOMT VAN DE SALON, niet uit een vaste tekst. Hier stond
// "tot 24 uur van tevoren" hardgecodeerd terwijl cancel-appointment
// profiles.cancel_deadline_hours handhaaft. Bij een salon met 12 uur dacht de
// klant 18 uur van tevoren dat het al te laat was en kwam die gewoon niet
// opdagen; bij een salon met 48 uur klikte de klant juist op een link die al
// dood was. Ontbreekt de waarde (oudere caller) of staat hij op 0 — altijd
// annuleerbaar — dan noemen we bewust GEEN termijn, liever dan een verkeerde.
// (de termijntekst zelf staat in cancelBlock)
// NIEUWE OPMAAK (29-11-2026, op verzoek: "meer zoals het scherm na het
// boeken"). Extra gegevens voor de kaart (duur, adres, vestiging, namen van het
// team) uit de database: de afspraak van het gecontroleerde appointment_id
// (login) of van het annuleertoken in deze mail (server). Lukt dat niet, dan
// gaat de mail gewoon uit zonder die regels.
let vi=null;
try{
let apId=UUID_RE.test(String(b.appointment_id||""))?String(b.appointment_id):"";
const tm=/\/cancel\/([0-9a-f]{64})$/.exec(String(sCU||""));
if(!apId&&tm&&!callerId){const t=await rest(`cancellation_tokens?token=eq.${tm[1]}&select=appointment_id&limit=1`);apId=String(t?.[0]?.appointment_id||"");}
if(UUID_RE.test(apId)){
const a=(await rest(`appointments?id=eq.${encodeURIComponent(apId)}&select=owner_id,service_duration,location_id,client_email&limit=1`))?.[0];
if(a&&UUID_RE.test(String(a.owner_id||""))){
const o=encodeURIComponent(a.owner_id);
const pr2=(await rest(`profiles?id=eq.${o}&select=address,city,country_code,booking_policy,booking_policy_en,booking_policy_es,duration_display&limit=1`))?.[0]||{};
const polOf=(k)=>String(pr2[k]||"").trim();
// Welke vestiging: die van de afspraak. Afspraken uit de eigenaar- en
// medewerkers-app hebben (nog) geen location_id; dan alleen een adres als er
// geen twijfel is (geen vestigingen = profieladres, precies één = die). Bij
// meerdere vestigingen zonder keuze GEEN adres, liever niets dan de verkeerde
// vestiging met een routelink erbij. Adres en plaats komen altijd samen van
// één bron, nooit half vestiging en half profiel.
let loc=UUID_RE.test(String(a.location_id||""))?((await rest(`locations?id=eq.${encodeURIComponent(a.location_id)}&owner_id=eq.${o}&select=name,address,city&limit=1`))?.[0]||null):null;
let addrOk=true;
if(!loc){const all=(await rest(`locations?owner_id=eq.${o}&active=eq.true&select=name,address,city&limit=2`))||[];if(all.length===1)loc=all[0];else if(all.length>1)addrOk=false;}
const src=loc&&(String(loc.address||"").trim()||String(loc.city||"").trim())?loc:pr2;
const st=await rest(`staff_members?owner_id=eq.${o}&select=name`);
vi={dur:parseInt(String(a.service_duration??""))||0,durH:pr2.duration_display==="hours",addr:addrOk?String(src.address||"").trim():"",city:addrOk?String(src.city||"").trim():"",place:String(loc?.name||"").trim(),cc:pr2.country_code||b.country_code||"",staff:(st||[]).map((r)=>String(r?.name||"").trim()).filter(Boolean),pol:(lang==="nl"?polOf("booking_policy"):lang==="es"?(polOf("booking_policy_es")||polOf("booking_policy_en")||polOf("booking_policy")):(polOf("booking_policy_en")||polOf("booking_policy"))).slice(0,3000)};
// "Nederland" als plaats bij een salon buiten NL (standaard bij aanmelden) niet tonen.
if(String(vi.cc||"").toUpperCase()!=="NL"&&["nederland","netherlands","the netherlands","holland"].includes(vi.city.toLowerCase()))vi.city="";
// Stempelkaart: alleen voor de klant van deze afspraak (het adres van de mail
// moet dat van de afspraak zijn).
const aMail=String(a.client_email||"").trim().toLowerCase();
if(aMail&&aMail===String(b.client_email||"").trim().toLowerCase())vi.card=await cardUrlFor(a.owner_id,aMail,lang);
}}
}catch(e){console.error("booking_confirmation extra info:",e);vi=null;}
// Behandeling zoals op het succes-scherm: naam, " · medewerker" grijs, extra's
// op een eigen regel. service_name = "Dienst — optie (Medewerker) + extra, extra"
// per dienst, samen " · ", kortingscode als " [CODE]" aan het eind. Alleen
// splitsen op een naam die echt in het team van de salon staat; anders de
// hele tekst als één regel (liever ongesplitst dan verkeerd).
let svcTxt=String(b.service_name||"");let dCode="";
// Alleen book-appointment (server, geen callerId) plakt " [CODE]" erachter, in
// hoofdletters zonder spaties; "Nagelolie [10ml]" uit de app blijft heel.
if(!callerId){const dm=/\s\[([^\]\s]{2,40})\]\s*$/.exec(svcTxt);if(dm&&dm[1]===dm[1].toUpperCase()){dCode=dm[1];svcTxt=svcTxt.slice(0,dm.index);}}
// Boeking: "Dienst (Medewerker) + extra". Eigenaar-app: "Dienst + extra (Medewerker)".
const svcParts=svcTxt.split(" · ").map((pt)=>{let hit=null;for(const nm of (vi?.staff||[])){const k=pt.lastIndexOf(` (${nm})`);if(k>0&&(!hit||k>hit.k))hit={k,nm};}
if(!hit)return{main:pt,who:"",ex:""};const rest2=pt.slice(hit.k+hit.nm.length+3);let main=pt.slice(0,hit.k);let ex=rest2.startsWith(" + ")?rest2.slice(3):rest2.trim();
if(!ex&&callerId){const p=main.indexOf(" + ");if(p>0){ex=main.slice(p+3);main=main.slice(0,p);}}
return{main,who:hit.nm,ex};});
const lab=nLab,val=nVal,sub=nSub,cRow=nRow;
const payTxt=b.payment==="prepaid"?txt(lang,"Vooruitbetaald","Paid in advance","Pagado por adelantado"):b.payment==="online"?txt(lang,"Betaalverzoek na afloop","Payment request afterwards","Solicitud de pago después"):txt(lang,"Betalen bij afspraak","Pay at appointment","Pago en la cita");
// Duur zoals op de boekingspagina: "90 min" of "1 uur 30 min" (profiles.duration_display); kopie van fmtDur in src/duration.js.
const durTxt=(n:number,hours:boolean)=>!hours||n<60?`${n} min`:`${Math.floor(n/60)}\u00a0${lang==="nl"?"uur":"h"}${n%60?` ${n%60}\u00a0min`:""}`;
const whenRow=cRow("calendar",lab(txt(lang,"Wanneer","When","Cuándo"))+val(eD)+sub(`${eT}${vi&&vi.dur>0?` · ${durTxt(vi.dur,vi.durH)}`:""}`),"",false);
const svcRow=cRow("scissors",lab(txt(lang,"Behandeling","Treatment","Servicio"))+svcParts.map((x)=>val(`${esc(x.main)}${x.who?`<span class="vl-m" style="color:#6b655e;font-weight:400;"> · ${esc(x.who)}</span>`:""}`)+(x.ex?sub(`+ ${esc(x.ex)}`):"")).join("")+(dCode?sub(`${txt(lang,"Kortingscode","Discount code","Código de descuento")}: ${esc(dCode)}`):""),"",false);
const where=vi?[vi.addr,vi.city].filter(Boolean).join(", "):"";
const mq=vi?mapsQ(vi.addr,vi.city,vi.cc):"";
const whereRow=where?cRow("mappin",lab(esc(vi.place||b.salon_name||""))+val(esc(where))+(mq?`<a href="${esc(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mq)}`)}" class="vl-ac" style="display:inline-block;margin-top:6px;font-family:${SANS};font-size:12px;font-weight:600;color:${AC};text-decoration:underline;">${txt(lang,"Route","Directions","Cómo llegar")}</a>`:""),"",false):"";
const totalRow=cRow("tag",lab(txt(lang,"Totaal","Total","Total"))+sub(payTxt),fP(b.price),true);
const intro=b.payment==="prepaid"?txt(lang,`We hebben je betaling ontvangen, bedankt! Je afspraak bij <strong>${eS}</strong> is nu definitief.`,`We have received your payment, thank you! Your appointment at <strong>${eS}</strong> is now final.`,`Hemos recibido tu pago, ¡gracias! Tu cita en <strong>${eS}</strong> ya es definitiva.`):txt(lang,`Bedankt voor je boeking bij <strong>${eS}</strong>`,`Thank you for booking at <strong>${eS}</strong>`,`Gracias por tu reserva en <strong>${eS}</strong>`);
const cs=cancelBlock();
// Beleid van de salon onder de groet (29-11-2026): dezelfde tekst die de klant bij het boeken accepteerde,
// in de taal van de mail met de terugval van de boekingspagina (es -> en -> nl, en -> nl).
const polTxt=String(vi?.pol||"").trim();
const polBlock=polTxt?`<div class="vl-sep" style="border-top:1px solid #e9e3d9;margin:28px 0 0;padding-top:20px;">${nLab(txt(lang,"Beleid van de salon","Salon policy","Política del salón"))}<p class="vl-m" style="font-family:${SANS};color:#6b655e;font-size:12px;line-height:1.6;margin:6px 0 0;">${esc(polTxt).replace(/\r?\n/g,"<br>")}</p></div>`:"";
const html=mailDoc(AC,`<div class="vl-bg" style="font-family:${SANS};max-width:500px;margin:0 auto;padding:40px 20px;color:#1a1a1a;"><div style="font-family:${DISP};">${lH(b)}</div><div style="text-align:center;">${dualImg("check",AC,56,56,"display:block;margin:0 auto 16px;")}</div><h2 class="vl-t" style="font-family:${DISP};font-weight:400;font-size:24px;line-height:1.25;margin:0 0 8px;text-align:center;color:#1a1a1a;">${txt(lang,"Je afspraak is bevestigd","Your appointment is confirmed","Tu cita está confirmada")}</h2><p class="vl-m" style="font-family:${SANS};color:#6b655e;font-size:14px;line-height:1.55;text-align:center;margin:0 auto 24px;max-width:420px;">${intro}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="vl-card" style="border-collapse:separate;background:#f9f7f4;border:1px solid #ebe5dc;border-radius:16px;margin:0 0 28px;"><tr><td style="padding:2px 20px;">${whenRow}${svcRow}${whereRow}${totalRow}</td></tr></table>${calBlock()}${cs}${nCardBtn(vi?.card)}<p class="vl-m" style="font-family:${SANS};color:#8a837a;font-size:13px;text-align:center;margin:0;">${txt(lang,`Tot dan, ${eC}!`,`See you then, ${eC}!`,`¡Hasta entonces, ${eC}!`)}</p>${polBlock}</div>`);
await send(plainText(b.client_email),plainText(txt(lang,`Bevestiging afspraak bij ${b.salon_name}`,`Appointment confirmed at ${b.salon_name}`,`Cita confirmada en ${b.salon_name}`)),html);}
// Staff copies respect the owner's visibility toggles (Instellingen → Team):
// phone/e-mail weg als klantgegevens uit staat, prijsregel weg als omzet uit
// staat. De EIGENAAR krijgt altijd de volledige mail. Vlaggen afwezig
// (oudere callers) = alles tonen, zoals voorheen.
const _hideContact=(em:string)=>em!==b.owner_email&&b.staff_view_client_contact===false;
const _hidePrice=(em:string)=>em!==b.owner_email&&b.staff_view_revenue===false;
if(type==="booking_notification"){
const rcp=[];if(b.owner_email)rcp.push(b.owner_email);if(b.staff_emails?.length>0)rcp.push(...b.staff_emails);
// Vooruitbetalen: het is nog een reservering. De salon moet hem in de app op
// "Betaling ontvangen" zetten zodra het geld er is — anders vervalt hij vanzelf.
const pend=!!b.pending_payment;const eDueO=esc(b.due_text||"");
const subj=pend?txt(oLang,`Nieuwe reservering (wacht op betaling): ${b.client_name}`,`New reservation (awaiting payment): ${b.client_name}`,`Nueva reserva (pendiente de pago): ${b.client_name}`):txt(oLang,`Nieuwe boeking: ${b.client_name}`,`New booking: ${b.client_name}`,`Nueva reserva: ${b.client_name}`);
const h2=pend?txt(oLang,"Nieuwe reservering: wacht op betaling","New reservation: awaiting payment","Nueva reserva: pendiente de pago"):txt(oLang,"Nieuwe boeking!","New booking!","¡Nueva reserva!");
const intro=pend?txt(oLang,`<strong>${eC}</strong> heeft gereserveerd bij <strong>${eS}</strong> en betaalt vooruit, uiterlijk <strong>${eDueO}</strong>. Zet de afspraak in de app op "Betaling ontvangen" zodra het geld binnen is; dan krijgt de klant haar bevestiging. Blijft de betaling uit, dan vervalt de reservering vanzelf en komt de tijd weer vrij.`,`<strong>${eC}</strong> reserved at <strong>${eS}</strong> and pays in advance, by <strong>${eDueO}</strong> at the latest. Mark the appointment as "Payment received" in the app once the money is in; the client then gets her confirmation. If the payment does not arrive, the reservation expires automatically and the slot is released.`,`<strong>${eC}</strong> ha reservado en <strong>${eS}</strong> y paga por adelantado, como muy tarde el <strong>${eDueO}</strong>. Marca la cita como "Pago recibido" en la app en cuanto llegue el dinero; el cliente recibirá entonces su confirmación. Si el pago no llega, la reserva caduca automáticamente y la hora vuelve a quedar libre.`):txt(oLang,`Er is een nieuwe afspraak gemaakt bij <strong>${eS}</strong>`,`A new appointment was booked at <strong>${eS}</strong>`,`Se ha reservado una nueva cita en <strong>${eS}</strong>`);
// Nieuwe opmaak (06-12-2026): bel bovenaan bij een boeking, klok bij een
// reservering die nog op betaling wacht (zoals de klant die mail ook krijgt).
for(const em of rcp){await send(plainText(em),plainText(subj),sMail(pend?"hclock":"hbell",h2,intro,[sClient([(b.client_phone&&!_hideContact(em))?ePh:""]),sWhen(sLab("Wanneer","When","Cuándo")),["scissors",sLab("Behandeling","Treatment","Servicio")+nVal(eSv)],pend?["clock",sLab("Betaling","Payment","Pago")+nVal(txt(oLang,`Vooruitbetaling vóór ${eDueO}`,`Prepayment before ${eDueO}`,`Pago por adelantado antes del ${eDueO}`))]:null,_hidePrice(em)?null:["tag",sLab("Totaal","Total","Total"),fP(b.price)]],em),ownerReplyFor(em));}}
// Owner/staff notification that a CLIENT cancelled their own appointment
// (via the cancel link in their booking email). Fired server-side by the
// cancel-appointment edge function so it lands even if the client closes
// the tab. Optional cancellation reason. Since 06-12-2026 in the new layout
// (round x like the client's cancellation mail; before: a red heading).
if(type==="owner_cancellation"){
const rcp=[];if(b.owner_email)rcp.push(b.owner_email);if(b.staff_emails?.length>0)rcp.push(...b.staff_emails);
const eR=b.reason?esc(String(b.reason).slice(0,300)):"";
const subj=txt(oLang,`Afspraak geannuleerd: ${b.client_name}`,`Appointment cancelled: ${b.client_name}`,`Cita cancelada: ${b.client_name}`);
// Nieuwe opmaak (06-12-2026): rond kruis in de salonkleur, zoals de annuleringsmail
// aan de klant (de rode kop van vroeger valt weg); de reden met een tekstwolkje.
for(const em of rcp){await send(plainText(em),plainText(subj),sMail("hx",txt(oLang,"Afspraak geannuleerd","Appointment cancelled","Cita cancelada"),txt(oLang,`<strong>${eC}</strong> heeft de afspraak bij <strong>${eS}</strong> geannuleerd. Deze tijd is nu weer vrij in je agenda.`,`<strong>${eC}</strong> cancelled their appointment at <strong>${eS}</strong>. This slot is now free again in your agenda.`,`<strong>${eC}</strong> canceló su cita en <strong>${eS}</strong>. Este horario vuelve a estar libre en tu agenda.`),[sClient([(b.client_phone&&!_hideContact(em))?ePh:""]),sWhen(sLab("Was gepland op","Was scheduled for","Estaba programada para")),["scissors",sLab("Behandeling","Treatment","Servicio")+nVal(eSv)],eR?["chat",sLab("Reden","Reason","Motivo")+sTxt(eR)]:null],em),ownerReplyFor(em));}}
// Annulering, bericht aan de KLANT. Twee paden sturen dit type:
//  - de klant zegt zelf af via haar annuleerlink (cancel-appointment, met het
//    interne geheim): "succesvol geannuleerd", een bevestiging van wat ze deed;
//  - de SALON annuleert in de agenda (OwnerApp.cancelAppt, ingelogde sessie).
//    Tot 05-10-2026 kreeg de klant dan dezelfde tekst: iemand die niets had
//    gedaan las een mail alsof ze zelf had afgezegd.
// cancelled_by ("salon" / "client") beslist. Ontbreekt die (een browser met een
// oudere bundel), dan zegt de aanroeper genoeg: alleen de eigenaar-app stuurt
// dit type met een gebruikers-JWT (callerId); het klantpad kan dat niet, dat
// komt altijd met het interne geheim.
// De tekst zegt bewust alleen DAT de salon annuleerde en niet "helaas moeten":
// eigenaren gebruiken dezelfde knop als een klant telefonisch afzegt.
if(type==="booking_cancelled"){
const bySalon=b.cancelled_by==="salon"||(b.cancelled_by!=="client"&&!!callerId);
const who=eS?`<strong>${eS}</strong>`:txt(lang,"De salon","The salon","El salón");
const subj=bySalon&&b.salon_name?txt(lang,`Je afspraak bij ${b.salon_name} is geannuleerd`,`Your appointment at ${b.salon_name} has been cancelled`,`Tu cita en ${b.salon_name} ha sido cancelada`):txt(lang,"Afspraak geannuleerd","Appointment cancelled","Cita cancelada");
const intro=bySalon?txt(lang,`${who} heeft je afspraak geannuleerd. De afspraak hieronder gaat dus niet door.`,`${who} has cancelled your appointment. The appointment below will not take place.`,`${who} ha cancelado tu cita. La cita de abajo no tendrá lugar.`):txt(lang,"Je afspraak is succesvol geannuleerd.","Your appointment has been successfully cancelled.","Tu cita se ha cancelado correctamente.");
const rebookUrl=b.salon_slug?`https://vellu.cc/${String(b.salon_slug)}`:"";
// Salon annuleerde: vraag-regel + knop naar de boekingspagina (of vellu.cc).
// Klant annuleerde zelf: knop "Opnieuw boeken" als de salon bekend is; anders
// de oude regel "Ga naar vellu.cc".
const foot=bySalon
?`${nNote(txt(lang,"Heb je een vraag? Neem gerust contact op met de salon. Een nieuwe afspraak maak je zo weer online:","Any questions? Feel free to contact the salon. You can book a new appointment online any time:","¿Tienes alguna pregunta? Ponte en contacto con el salón. Puedes reservar una nueva cita en línea cuando quieras:"))}${rebookUrl?nBtn(rebookUrl,txt(lang,"Opnieuw boeken","Book again","Reservar de nuevo")):nFoot(`<a href="https://vellu.cc" class="vl-ac" style="color:${AC};text-decoration:none;">vellu.cc</a>`)}`
:(rebookUrl?`${nNote(txt(lang,"Wil je opnieuw boeken?","Want to rebook?","¿Quieres reservar de nuevo?"))}${nBtn(rebookUrl,txt(lang,"Opnieuw boeken","Book again","Reservar de nuevo"))}`:nFoot(txt(lang,"Wil je opnieuw boeken? Ga naar vellu.cc","Want to rebook? Visit vellu.cc","¿Quieres reservar de nuevo? Visita vellu.cc")));
await send(plainText(b.client_email),plainText(subj),nMail(`${nHead("hx",txt(lang,"Afspraak geannuleerd","Appointment cancelled","Cita cancelada"),intro)}${nCard([["scissors",nLab(txt(lang,"Behandeling","Treatment","Servicio"))+nVal(eSv)],["calendar",nLab(txt(lang,"Was gepland op","Was scheduled for","Estaba programada para"))+nVal(eD)+nSub(eT)]])}${foot}`));}
// VERGOEDING NO-SHOW / LATE ANNULERING (03-12-2026, verzoek van Eydy). De app
// stuurt dit direct na het markeren als de salon "Mail de klant over de
// vergoeding" aan heeft. Alleen met een login: de controles hierboven (bij
// APPT_TYPES) leggen soort, bedrag en klant vast uit de database. Eén keer per
// afspraak: fee_email_sent_at wordt vóór het versturen gezet met een
// voorwaardelijke update (twee tabbladen of een dubbele tik sturen geen twee
// mails); lukt het versturen niet, dan gaat de markering weer weg.
// Een late annulering krijgt alleen deze mail, niet ook booking_cancelled
// (de app slaat die dan over): deze mail zegt al dat de afspraak niet doorgaat.
if(type==="fee_request"){
if(!callerId||!b.fee_kind)return new Response(JSON.stringify({error:"not_allowed"}),{status:403,headers:{...headers,"Content-Type":"application/json"}});
const claimTs=new Date().toISOString();
// Terugdraaien raakt alleen ONZE claim (zelfde tijdstempel), nooit die van een ander verzoek.
const unclaim=()=>fetch(`${SU}/rest/v1/appointments?id=eq.${encodeURIComponent(b.appointment_id)}&fee_email_sent_at=eq.${encodeURIComponent(claimTs)}`,{method:"PATCH",headers:{"apikey":SK,"Authorization":`Bearer ${SK}`,"Content-Type":"application/json"},body:JSON.stringify({fee_email_sent_at:null})}).catch(()=>{});
const claimR=await fetch(`${SU}/rest/v1/appointments?id=eq.${encodeURIComponent(b.appointment_id)}&fee_email_sent_at=is.null`,{method:"PATCH",headers:{"apikey":SK,"Authorization":`Bearer ${SK}`,"Content-Type":"application/json","Prefer":"return=representation"},body:JSON.stringify({fee_email_sent_at:claimTs})});
// Mislukte claim (5xx, time-out) is iets anders dan "al verstuurd": de app
// rekent already_sent als geslaagd en zou dan ook de annuleringsmail overslaan.
if(!claimR.ok){console.error("fee_request claim mislukt:",claimR.status,(await claimR.text().catch(()=>"")).slice(0,200));return new Response(JSON.stringify({error:"claim_failed"}),{status:500,headers:{...headers,"Content-Type":"application/json"}});}
const claimed=await claimR.json().catch(()=>undefined);
// Onleesbaar antwoord: de claim is misschien wel gezet. Terugdraaien en als fout melden.
if(!Array.isArray(claimed)){await unclaim();return new Response(JSON.stringify({error:"claim_failed"}),{status:500,headers:{...headers,"Content-Type":"application/json"}});}
if(claimed.length===0)return new Response(JSON.stringify({error:"already_sent"}),{status:409,headers:{...headers,"Content-Type":"application/json"}});
const late=b.fee_kind==="late_cancel";
const pct=Number(b.fee_pct)||0;const hrs=Number(b.cancel_hours)||0;
const fee=Number(b.fee)||0,paid=Number(b.fee_paid)||0,due=Number(b.fee_due)||0;
const who=eS?`<strong>${eS}</strong>`:txt(lang,"de salon","the salon","el salón");
const subj=late
?txt(lang,`Vergoeding voor je late annulering bij ${b.salon_name}`,`Late cancellation fee from ${b.salon_name}`,`Cargo por cancelación tardía de ${b.salon_name}`)
:txt(lang,`Vergoeding voor je gemiste afspraak bij ${b.salon_name}`,`Missed appointment fee from ${b.salon_name}`,`Cargo por cita perdida de ${b.salon_name}`);
const h2=late?txt(lang,"Late annulering","Late cancellation","Cancelación tardía"):txt(lang,"Gemiste afspraak","Missed appointment","Cita perdida");
const pctTxt=pct>0?txt(lang,`${pct}% van het afspraakbedrag`,`${pct}% of the appointment price`,`el ${pct}% del importe de la cita`):txt(lang,"een vergoeding","a fee","un cargo");
const intro=late
?(hrs>0
?txt(lang,`Je afspraak bij ${who} is minder dan ${hrs} uur van tevoren afgezegd. Volgens het boekingsbeleid van de salon wordt daarvoor ${pctTxt} in rekening gebracht.`,`Your appointment at ${who} was cancelled less than ${hrs} hours in advance. Under the salon's booking policy, ${pctTxt} is charged for this.`,`Tu cita en ${who} se canceló con menos de ${hrs} horas de antelación. Según la política de reservas del salón, se cobra ${pctTxt}.`)
:txt(lang,`Je afspraak bij ${who} is kort van tevoren afgezegd. Volgens het boekingsbeleid van de salon wordt daarvoor ${pctTxt} in rekening gebracht.`,`Your appointment at ${who} was cancelled at short notice. Under the salon's booking policy, ${pctTxt} is charged for this.`,`Tu cita en ${who} se canceló con poca antelación. Según la política de reservas del salón, se cobra ${pctTxt}.`))
:txt(lang,`Je bent niet verschenen op je afspraak bij ${who} en had niet afgezegd. Volgens het boekingsbeleid van de salon wordt daarvoor ${pctTxt} in rekening gebracht.`,`You did not attend your appointment at ${who} and had not cancelled. Under the salon's booking policy, ${pctTxt} is charged for this.`,`No acudiste a tu cita en ${who} y no la habías cancelado. Según la política de reservas del salón, se cobra ${pctTxt}.`);
const feeLabel=pct>0?txt(lang,`Vergoeding (${pct}%)`,`Fee (${pct}%)`,`Cargo (${pct}%)`):txt(lang,"Vergoeding","Fee","Cargo");
const pb=payBlockHtml(due,String(`${b.salon_name||"Salon"} ${b.date||""}`).slice(0,100));
try{
await send(plainText(b.client_email),plainText(subj),nMail(`${nHead("hreceipt",h2,intro)}${nCard([["scissors",nLab(txt(lang,"Behandeling","Treatment","Servicio"))+nVal(eSv)],["calendar",nLab(txt(lang,"Was gepland op","Was scheduled for","Estaba programada para"))+nVal(eD)+(b.time?nSub(eT):"")],["tag",nLab(txt(lang,"Te betalen","Amount due","Importe a pagar"))+nBig(fP(due))+nKV(txt(lang,"Prijs behandeling","Treatment price","Precio del tratamiento"),fP(b.price))+nKV(feeLabel,fP(fee))+(paid>0.005?nKV(txt(lang,"Al betaald","Already paid","Ya pagado"),fP(paid)):"")]])}${pb||nNote(txt(lang,"De salon laat je weten hoe je kunt betalen.","The salon will let you know how to pay.","El salón te indicará cómo pagar."))}${nFoot(txt(lang,"Klopt er iets niet? Beantwoord deze mail, dan komt je bericht bij de salon.","Something not right? Reply to this email and your message goes to the salon.","¿Algo no está bien? Responde a este correo y tu mensaje llegará al salón."))}`));
}catch(e){
await unclaim();
throw e;}
}
if(type==="appointment_updated"){
const oldDate=b.old_date?esc(fmtD(b.old_date,lang)):"";
const oldTime=esc(usTime(b.old_time||""));
const oldPrice=b.old_price!=null?fP(b.old_price):"";
const newPrice=fP(b.price);
// Wat er veranderde staat doorgestreept onder de nieuwe waarde ("Was: ...").
const dateCh=!!oldDate&&oldDate!==eD,timeCh=!!oldTime&&oldTime!==eT,priceCh=!!oldPrice&&oldPrice!==newPrice;
const wasL=txt(lang,"Was","Was","Antes");
const whenBody=nLab(txt(lang,"Wanneer","When","Cuándo"))+nVal(eD)+nSub(eT)+((dateCh||timeCh)?nSub(`${wasL}: ${nWas(`${dateCh?oldDate:eD} · ${timeCh?oldTime:eT}`)}`):"");
const cs=nCancel(txt(lang,"Past de nieuwe tijd je niet? Annuleren kan via:","Doesn't work for you? Cancel via:","¿No te viene bien el nuevo horario? Puedes cancelar aquí:"));
// Al (vooruit)betaald? Dan is dit meteen het betaalverzoek voor het verschil:
// "Al betaald -€45 / Nog te betalen €30" + betaalblok voor €30. Lagere prijs
// dan betaald → geen verzoek maar een terugbetaalregel.
const paidAmt=Math.max(0,parseFloat(b.amount_paid||0)||0);const openAmt=Math.round((parseFloat(b.price||0)-paidAmt)*100)/100;
const payRows=paidAmt>0?`${nKV(txt(lang,"Al betaald","Already paid","Ya pagado"),`-${fP(paidAmt)}`)}${openAmt<-0.005?nKV(txt(lang,"Te veel betaald, de salon betaalt dit terug","Overpaid, the salon will refund this","Pagado de más, el salón lo devolverá"),fP(-openAmt)):nKV(txt(lang,"Nog te betalen","Still to pay","Pendiente de pago"),fP(Math.max(0,openAmt)),2)}`:"";
const payReq=paidAmt>0&&openAmt>0.005?`${nNote(txt(lang,`Je had al ${fP(paidAmt)} vooruitbetaald. Het verschil van <strong>${fP(openAmt)}</strong> kun je hieronder overmaken, of in de salon betalen.`,`You already paid ${fP(paidAmt)} in advance. You can transfer the difference of <strong>${fP(openAmt)}</strong> below, or pay it in the salon.`,`Ya pagaste ${fP(paidAmt)} por adelantado. Puedes transferir la diferencia de <strong>${fP(openAmt)}</strong> aquí abajo, o pagarla en el salón.`))}${payBlockHtml(openAmt,String(b.payment_ref||`${b.salon_name||"Vellu"} ${b.date||""}`).slice(0,100))}`:"";
const totExtra=!!(priceCh||payRows);
const totBody=nLab(txt(lang,"Totaal","Total","Total"))+(totExtra?nBig(newPrice):"")+(priceCh?nSub(`${wasL}: ${nWas(oldPrice)}`):"")+payRows;
await send(plainText(b.client_email),plainText(txt(lang,`Wijziging afspraak bij ${b.salon_name}`,`Appointment updated at ${b.salon_name}`,`Cita modificada en ${b.salon_name}`)),nMail(`${nHead("hrefresh",txt(lang,"Je afspraak is gewijzigd","Your appointment has been updated","Tu cita ha sido modificada"),txt(lang,`<strong>${eS}</strong> heeft de details van je afspraak aangepast. Hieronder zie je de nieuwe gegevens:`,`<strong>${eS}</strong> updated the details of your appointment. The new details are below:`,`<strong>${eS}</strong> actualizó los detalles de tu cita. A continuación puedes ver los nuevos datos:`))}${nCard([["calendar",whenBody],["scissors",nLab(txt(lang,"Behandeling","Treatment","Servicio"))+nVal(eSv)],["tag",totBody,totExtra?"":newPrice]])}${payReq}${calBlock()}${cs}${nFoot(txt(lang,`Zien we je dan, ${eC}!`,`See you then, ${eC}!`,`¡Nos vemos entonces, ${eC}!`))}`));}
if(type==="invoice"){
if(callerId&&!(await staffMayInvoice(callerId)))return new Response(JSON.stringify({error:"invoicing_not_allowed"}),{status:403,headers:{...headers,"Content-Type":"application/json"}});
// Nieuwe opmaak (29-11-2026): bedragregels staan als nKV-regels in de kaart.
// row/totRow hier overschaduwd zodat de berekening hieronder ongewijzigd blijft.
const row=(l,r)=>nKV(l,r);const totRow=(l,r)=>nKV(l,r,2);
const bd=[];if(b.salon_address)bd.push(eAd);if(b.salon_kvk)bd.push(`KVK: ${eKv}`);if(b.salon_btw)bd.push(`${b.tax_id_label?esc(String(b.tax_id_label)):"BTW"}: ${eBt}`);if(b.salon_iban)bd.push(`IBAN: ${eIb}`);
const bSec=bd.length>0?nCard([["",nLab(txt(lang,"Bedrijfsgegevens","Business details","Datos de la empresa"))+nVal(eS)+bd.map((d)=>nSub(d)).join("")]]):"";
const gross=parseFloat(b.price||0);
// Regels: bij een gedeelde boeking (twee behandelingen bij twee stylistes)
// elke behandeling met haar stylist en eigen prijs, plus producten — één
// factuur, en toch ziet de klant €67 bij de een en €58 bij de ander (TTNB
// 09-09). Eén regel → de vertrouwde "Behandeling"-rij.
const items=Array.isArray(b.items)?b.items.filter((it:any)=>it&&Number.isFinite(parseFloat(it.price))):[];
const itemRows=items.length>=2
 ? items.map((it:any)=>nKV(`${esc(String(it.name||""))}${it.staff?`<span class="vl-m" style="color:#8a837a;"> · ${esc(String(it.staff))}</span>`:""}${(parseInt(it.qty)||1)>1?`<span class="vl-m" style="color:#8a837a;"> ×${parseInt(it.qty)}</span>`:""}`,fP(parseFloat(it.price)),1)).join("")
 : nVal(eSv);
const rate=Math.max(0,parseFloat(b.salon_btw_rate!=null?b.salon_btw_rate:21))/100;
let vatRows="";
const TAXL=b.tax_label?esc(String(b.tax_label)):txt(lang,"Btw","VAT","IVA");
// Belasting komt sinds de per-jurisdictie-omzetting kant-en-klaar mee als
// tax_lines: een regel per tarief, al uitgerekend door src/taxEngine.js. Dat
// moet, want een factuur kan twee grondslagen hebben — op Bonaire is de
// behandeling belast (ABB) en het doorverkochte product niet, want daarover is
// bij invoer al ABB betaald. Eén percentage over het totaal klopt dan nooit.
//
// show_tax_line is false op Aruba: daar mag het BEDRAG aan BBO/BAVP/BAZV sinds
// 1-1-2019 niet apart op de factuur staan. De prijs is en blijft inclusief.
//
// Oudere aanroepers sturen alleen salon_btw_rate; die val blijft bestaan zodat
// een niet-bijgewerkte client geen kale factuur produceert.
const taxLines=Array.isArray(b.tax_lines)?b.tax_lines.filter((l:any)=>l&&(parseFloat(l.tax)||0)!==0):null;
const showTaxLine=b.show_tax_line!==undefined?!!b.show_tax_line:!!b.salon_btw;
const pctStr=(v:any)=>parseFloat((parseFloat(v)||0).toFixed(2)).toString().replace(".",lang==="nl"&&!US?",":".");
if(showTaxLine&&taxLines&&taxLines.length){
  const taxTotal=taxLines.reduce((n:number,l:any)=>n+(parseFloat(l.tax)||0),0);
  const netTotal=gross-taxTotal;
  // De grondslag erbij zodra die kleiner is dan het factuurtotaal. Op Bonaire
  // staat er anders "ABB 6%  5,66" naast een subtotaal van 144,34 en dat is
  // 3,9% — de klant of een controleur kan het niet narekenen omdat het
  // onbelaste product nergens zichtbaar is. Bij één tarief dat het hele
  // bedrag dekt (NL/BE) blijft de factuur er precies uitzien zoals voorheen.
  const baseSum=taxLines.reduce((n:number,l:any)=>n+(parseFloat(l.gross)||0),0);
  const showBase=taxLines.length>1||baseSum<gross-0.005;
  vatRows=`${row(`${txt(lang,"Subtotaal","Subtotal","Subtotal")} (${txt(lang,"excl.","excl.","sin")} ${TAXL})`,fP(netTotal))}`
    +taxLines.map((l:any)=>row(`${TAXL} ${pctStr(l.rate)}%`+(showBase?` (${txt(lang,"over","on","sobre")} ${fP(parseFloat(l.gross)||0)})`:""),fP(parseFloat(l.tax)||0))).join("");
}else if(showTaxLine&&!taxLines&&b.salon_btw&&rate>0){
  const net=gross/(1+rate);const vat=gross-net;
  vatRows=`${row(`${txt(lang,"Subtotaal","Subtotal","Subtotal")} (${txt(lang,"excl.","excl.","sin")} ${TAXL})`,fP(net))}${row(`${TAXL} ${pctStr(rate*100)}%`,fP(vat))}`;
}
const totLabel=vatRows?`${txt(lang,"Totaal","Total","Total")} (${txt(lang,"incl.","incl.","con")} ${TAXL})`:txt(lang,"Totaal","Total","Total");
// Alleen melden dat er geen belasting is berekend als dat ook echt zo is. Op
// Aruba zit de belasting wél in de prijs, hij mag er alleen niet bij staan —
// "geen belasting in rekening gebracht" zou daar pertinent onwaar zijn.
const taxCharged=(taxLines&&taxLines.length>0)||(!!b.salon_btw&&rate>0);
const noVatNote=taxCharged?"":nNote(txt(lang,"Geen belasting in rekening gebracht.","No tax charged.","No se aplican impuestos."));
// Factuurdatum op de klok van de SALON. Hier stond vast Europe/Amsterdam: een
// factuur die een salon op Bonaire om 18:30 verstuurde, droeg de datum van
// morgen (Amsterdam loopt zes uur voor).
const invDate=fmtD(localYmd(new Date().toISOString(),b.country_code,b.timezone),lang);
// Al (vooruit)betaald bedrag: aftrekken en alleen het restant vragen. Eén
// factuur voor de hele behandeling, met de vooruitbetaling erop verrekend.
const paidAmt=Math.max(0,parseFloat(b.amount_paid||0)||0);const openAmt=Math.round((gross-paidAmt)*100)/100;
// paid_in_full: ter plekke helemaal betaald (pin, contant, overschrijving).
// Dan is er niets vooruitbetaald en niets open: één regel "Betaald" in plaats
// van "Vooruitbetaald -€X / Voldaan €0,00", wat elke kassabon ten onrechte een
// vooruitbetaling noemde. Was er wél een vooruitbetaling, dan staat het ter
// plekke betaalde restant er als eigen regel onder.
const paidInFull=b.paid_in_full===true;
const restPaid=paidInFull&&paidAmt>0&&openAmt>0.005?openAmt:0;
const paidRows=paidInFull&&paidAmt<=0.005
?row(txt(lang,"Betaald","Paid","Pagado"),fP(gross))
:paidAmt>0?`${row(txt(lang,"Vooruitbetaald","Paid in advance","Pagado por adelantado"),`-${fP(paidAmt)}`)}${restPaid>0?row(txt(lang,"Betaald","Paid","Pagado"),`-${fP(restPaid)}`):""}${openAmt<-0.005?row(txt(lang,"Te veel betaald, wordt terugbetaald","Overpaid, will be refunded","Pagado de más, se devolverá"),fP(-openAmt)):totRow(openAmt>0.005&&!paidInFull?txt(lang,"Te betalen","Amount due","Importe a pagar"):txt(lang,"Voldaan","Paid in full","Pagado"),fP(paidInFull?0:Math.max(0,openAmt)))}`:"";
// Betaalblok bij "Betaalverzoek na afloop" (payment_request) óf zodra er na
// een vooruitbetaling nog iets openstaat; altijd voor het OPEN bedrag. De
// opbouw zelf staat in payBlockHtml, gedeeld met Vooruitbetalen. Nooit als
// alles al betaald is (paid_in_full).
const payBlock=!paidInFull&&(b.payment_request||paidAmt>0)&&openAmt>0.005?payBlockHtml(openAmt,String(b.invoice_number||`${b.salon_name||"Vellu"} ${b.date||""}`).slice(0,100)):"";
// Gecorrigeerde factuur (30-11-2026): de salon paste het bedrag aan en stuurt
// dezelfde factuur (zelfde nummer) opnieuw. Onderwerp en een regel bovenaan
// zeggen dat deze versie de eerder verstuurde vervangt, zodat de klant niet
// twee facturen met één nummer en verschillende bedragen naast elkaar heeft.
const corrected=b.corrected===true;
const invSubj=plainText(corrected?`${txt(lang,"Gecorrigeerde factuur","Corrected invoice","Factura corregida")} ${b.invoice_number||""} - ${b.salon_name}`:`${txt(lang,"Factuur","Invoice","Factura")} ${b.invoice_number||""} - ${b.salon_name}`);
const corrNote=corrected?nNote(txt(lang,"Deze factuur vervangt de eerder verstuurde factuur met hetzelfde nummer.","This invoice replaces the one sent earlier with the same number.","Esta factura sustituye a la enviada anteriormente con el mismo número.")):"";
const invHtml=nMail(`${nHead("hreceipt",corrected?txt(lang,"Gecorrigeerde factuur","Corrected invoice","Factura corregida"):txt(lang,"Factuur","Invoice","Factura"),eS)}${b.invoice_number?`<div style="text-align:center;margin:-8px 0 24px;"><span class="vl-badge" style="display:inline-block;background:${acMix(AC,0.1)};color:${AC};border-radius:6px;padding:6px 12px;font-family:${SANS};font-size:12px;font-weight:600;letter-spacing:0.04em;">${eIN}</span></div>`:""}${corrNote}${bSec}${nCard([["calendar",nLab(txt(lang,"Datum afspraak","Appointment date","Fecha de la cita"))+nVal(eD)+nKV(txt(lang,"Factuurdatum","Invoice date","Fecha de factura"),invDate,0,1)+nKV(txt(lang,"Klant","Client","Cliente"),eC,0,1)],["scissors",nLab(items.length>=2?txt(lang,"Specificatie","Items","Detalle"):txt(lang,"Behandeling","Treatment","Servicio"))+itemRows],(vatRows||paidRows)?["tag",nLab(totLabel)+nBig(fP(gross))+vatRows+paidRows]:["tag",nLab(totLabel),fP(gross)]])}${noVatNote}${payBlock}${nFoot(txt(lang,"Bedankt voor je bezoek!","Thank you for your visit!","¡Gracias por tu visita!"))}`);
if(isPreview)return new Response(JSON.stringify({preview:true,subject:invSubj,html:invHtml}),{headers:{...headers,"Content-Type":"application/json"}});
await send(plainText(b.client_email),invSubj,invHtml);}
if(type==="appointment_reminder"){
// Deze mail zei altijd "morgen", maar de salon kiest zelf hoeveel uur van
// tevoren de herinnering vertrekt (profiles.reminder_hours): bij 1, 2, 4 of 12
// uur gaat het over een afspraak van VANDAAG en bij 48 uur over overmorgen.
// Daarom rekenen we het verschil in hele dagen uit tussen de afspraakdatum en
// vandaag. b.today is de datum in SALONTIJD (meegegeven door send-reminders) —
// onze eigen klok is UTC en zou een salon op Bonaire of in Nederland rond
// middernacht een dag mis laten zitten. Ontbreekt b.today, dan is UTC de
// terugval; onbekend of onleesbaar verschil valt netjes op de datum zelf terug.
const rTd=/^\d{4}-\d{2}-\d{2}$/.test(String(b.today||""))?b.today:new Date().toISOString().split("T")[0];
const rDf=(()=>{const t0=Date.parse(rTd+"T00:00:00Z"),d0=Date.parse(String(b.date||"")+"T00:00:00Z");return(isNaN(t0)||isNaN(d0))?null:Math.round((d0-t0)/86400000);})();
// Twee varianten van dezelfde aanduiding: het onderwerp is platte tekst (nD),
// de body HTML (eD). Het Spaans zet de tijdsaanduiding vooraan in de zin
// ("Mañana tienes una cita"), dus daar is ook een hoofdletterversie nodig.
// fmtD levert de weekdag met hoofdletter ("Maandag 17 augustus 2026"). Dat is
// goed waar de datum een regel opent (de Datum-tabelrij) en in het Engels ook
// midden in de zin ("on Monday"), maar in het Nederlands en Spaans hoort hij
// midzin klein: "Je hebt op maandag … een afspraak". Alleen hier verlagen, niet
// in fmtD zelf — eD in de tabelrij hieronder moet zijn hoofdletter houden.
const lcW=(s)=>s.charAt(0).toLowerCase()+s.slice(1);
const rWs=rDf===0?txt(lang,"vandaag","today","hoy"):rDf===1?txt(lang,"morgen","tomorrow","mañana"):txt(lang,`op ${lcW(nD)}`,`on ${nD}`,`el ${lcW(nD)}`);
const rW=rDf===0?txt(lang,"vandaag","today","hoy"):rDf===1?txt(lang,"morgen","tomorrow","mañana"):txt(lang,`op ${lcW(eD)}`,`on ${eD}`,`el ${lcW(eD)}`);
const rWc=rW.charAt(0).toUpperCase()+rW.slice(1);
const rCard=await cardUrlFor(b.owner_id,b.client_email,lang);
await send(plainText(b.client_email),plainText(txt(lang,`Herinnering: Afspraak ${rWs} bij ${b.salon_name}`,`Reminder: Appointment ${rWs} at ${b.salon_name}`,`Recordatorio: Cita ${rWs} en ${b.salon_name}`)),nMail(`${nHead("hbell",txt(lang,"Niet vergeten!","Don't forget!","¡No lo olvides!"),txt(lang,`Je hebt ${rW} een afspraak bij <strong>${eS}</strong>`,`You have an appointment ${rW} at <strong>${eS}</strong>`,`${rWc} tienes una cita en <strong>${eS}</strong>`))}${nCard([["calendar",nLab(txt(lang,"Wanneer","When","Cuándo"))+nVal(eD)+nSub(eT)],["scissors",nLab(txt(lang,"Behandeling","Treatment","Servicio"))+nVal(eSv)],["tag",nLab(txt(lang,"Totaal","Total","Total")),fP(b.price)]])}${calBlock()}${nCardBtn(rCard)}${nFoot(txt(lang,`We zien je ${rW}, ${eC}!`,`See you ${rW}, ${eC}!`,`¡Nos vemos ${rW}, ${eC}!`))}${b.salon_slug?`<p style="text-align:center;margin:16px 0 0;"><a href="https://vellu.cc/${eSl}" class="vl-ac" style="font-family:${SANS};color:${AC};text-decoration:none;font-size:12px;">vellu.cc/${eSl}</a></p>`:""}`));}
if(type==="waitlist_spot_open"){
const salonUrl=b.salon_slug?`https://vellu.cc/${eSl}`:"https://vellu.cc";
await send(plainText(b.client_email),plainText(txt(lang,`Er is een plek vrij bij ${b.salon_name}`,`A spot opened up at ${b.salon_name}`,`Se ha liberado un lugar en ${b.salon_name}`)),nMail(`${nHead("hbell",txt(lang,"Goed nieuws!","Great news!","¡Buenas noticias!"),txt(lang,`Er is een plek vrijgekomen bij <strong>${eS}</strong> op <strong>${eD}</strong>. Wees er snel bij en boek je afspraak — wachtlijst-plekken zijn snel weg.`,`A spot has opened up at <strong>${eS}</strong> on <strong>${eD}</strong>. Book quickly to secure it — waitlist spots go fast.`,`Se ha liberado un lugar en <strong>${eS}</strong> el <strong>${eD}</strong>. Reserva rápido para asegurarlo — los lugares de la lista de espera se agotan rápido.`))}<div style="margin:0 0 28px;">${nBtn(salonUrl,txt(lang,"Boek nu","Book now","Reservar ahora"))}</div>${nFoot(txt(lang,`Tot snel, ${eC}!`,`See you soon, ${eC}!`,`¡Hasta pronto, ${eC}!`))}`));}
// Client-facing "you're on the waitlist" confirmation. b.dates is the list of
// requested days (one waitlist row per day on the client side).
if(type==="waitlist_confirmation"){
const ds=(Array.isArray(b.dates)?b.dates:(b.date?[b.date]:[]));
await send(plainText(b.client_email),plainText(txt(lang,`Je staat op de wachtlijst bij ${b.salon_name}`,`You're on the waitlist at ${b.salon_name}`,`Estás en la lista de espera de ${b.salon_name}`)),nMail(`${nHead("hclock",txt(lang,"Je staat op de wachtlijst","You're on the waitlist","Estás en la lista de espera"),txt(lang,`Bedankt ${eC}! We hebben je aanmelding voor <strong>${eS}</strong> ontvangen. Zodra er een plek vrijkomt op ${ds.length===1?"deze dag":"een van deze dagen"}, nemen we contact met je op.`,`Thanks ${eC}! We've received your waitlist request for <strong>${eS}</strong>. As soon as a spot opens up on ${ds.length===1?"this day":"one of these days"}, we'll reach out.`,`¡Gracias ${eC}! Hemos recibido tu solicitud para la lista de espera de <strong>${eS}</strong>. En cuanto se libere un lugar ${ds.length===1?"ese día":"uno de esos días"}, nos pondremos en contacto contigo.`))}${nCard([["calendar",nLab(txt(lang,ds.length===1?"Gewenste dag":"Gewenste dagen",ds.length===1?"Preferred day":"Preferred days",ds.length===1?"Día preferido":"Días preferidos"))+ds.map((d)=>nVal(esc(fmtD(d,lang)))).join("")]])}${nFoot(txt(lang,"Je hoeft verder niets te doen — we laten het je weten.","Nothing else to do — we'll let you know.","No tienes que hacer nada más — te avisaremos."))}`));}
// Salon-facing "someone joined your waitlist" notification. Goes to the owner
// and the anchored stylist (if any).
if(type==="waitlist_joined"){
const rcp=[];if(b.owner_email)rcp.push(b.owner_email);if(b.staff_emails?.length>0)rcp.push(...b.staff_emails);
const ds=(Array.isArray(b.dates)?b.dates:(b.date?[b.date]:[]));
const eNo=b.notes?esc(String(b.notes).slice(0,300)):"";
const eEm=esc(b.client_email);
const subj=txt(oLang,`Nieuwe wachtlijst-aanmelding: ${b.client_name}`,`New waitlist request: ${b.client_name}`,`Nueva solicitud de lista de espera: ${b.client_name}`);
// Nieuwe opmaak (06-12-2026): klok bovenaan, zoals de wachtlijstmail aan de klant.
// Medewerker onder de behandeling ("Medewerker: Noor"); zonder behandeling een
// eigen regel. Elke gewenste dag op een eigen regel.
const staffL=b.staff_name?`${txt(oLang,"Medewerker","Staff","Personal")}: ${esc(b.staff_name)}`:"";
for(const em of rcp){await send(plainText(em),plainText(subj),sMail("hclock",txt(oLang,"Nieuwe wachtlijst-aanmelding","New waitlist request","Nueva solicitud de lista de espera"),txt(oLang,`<strong>${eC}</strong> wil op de wachtlijst bij <strong>${eS}</strong>.`,`<strong>${eC}</strong> wants to join the waitlist at <strong>${eS}</strong>.`,`<strong>${eC}</strong> quiere unirse a la lista de espera de <strong>${eS}</strong>.`),[sClient(_hideContact(em)?[]:[eEm,b.client_phone?ePh:""]),["calendar",sLab(ds.length===1?"Gewenste dag":"Gewenste dagen",ds.length===1?"Preferred day":"Preferred days",ds.length===1?"Día preferido":"Días preferidos")+ds.map((d)=>nVal(esc(fmtD(d,oLang)))).join("")],b.service_name?["scissors",sLab("Behandeling","Treatment","Servicio")+nVal(eSv)+(staffL?nSub(staffL):"")]:(staffL?["scissors",sLab("Medewerker","Staff","Personal")+nVal(esc(b.staff_name))]:null),eNo?["chat",sLab("Notitie","Note","Nota")+sTxt(eNo)]:null],em),ownerReplyFor(em));}}
// Uitnodiging voor een teamlid (R-02, 05-10-2026). Alleen van de server:
// create-staff-account maakt een eenmalig token en vraagt deze mail aan. De
// link is het bewijs dat de stylist dit postvak bezit; zonder link geen
// koppeling aan de salon (het oude koppelen op alleen het e-mailadres kon door
// iedereen die het adres kende). Alleen een link naar vellu.cc/owner?invite=
// met een hex-token wordt geaccepteerd.
if(type==="staff_invite"){
const inv=String(b.invite_url||"");
if(!/^https:\/\/vellu\.cc\/owner\?invite=[0-9a-f]{64}$/.test(inv))return new Response(JSON.stringify({error:"invalid_invite_url"}),{status:400,headers:{...headers,"Content-Type":"application/json"}});
// NIEUWE OPMAAK (08-12-2026, Faisal: "do them all"): in de stijl van de salon
// (logo en accent, nMail), zoals de klantmails: de salon nodigt uit en de mail
// komt van haar naam. Zelfde inhoud; het adres waarmee ze een account maakt en
// de geldigheid staan nu als regels in een kaart.
const eN=esc(b.staff_name||"");
const eE=esc(String(b.client_email||"").trim());
const wie=eS?`<strong>${eS}</strong>`:txt(lang,"Een salon","A salon","Un salón");
const intro=eN
?txt(lang,`Hoi ${eN}, ${wie} heeft je uitgenodigd als teamlid in Vellu.`,`Hi ${eN}, ${wie} has invited you to join their team in Vellu.`,`Hola ${eN}: ${wie} te ha invitado a su equipo en Vellu.`)
:txt(lang,`${wie} heeft je uitgenodigd als teamlid in Vellu.`,`${wie} has invited you to join their team in Vellu.`,`${wie} te ha invitado a su equipo en Vellu.`);
const rows=[
  eE?["user",nLab(txt(lang,"Gebruik dit e-mailadres","Use this email address","Usa esta dirección de correo"))+`<div style="word-break:break-word;overflow-wrap:anywhere;">${nVal(eE)}</div>`+nSub(txt(lang,"Maak er een account mee aan, of log in als je er al een hebt.","Create an account with it, or log in if you already have one.","Crea una cuenta con ella, o inicia sesión si ya tienes una."))]:null,
  ["clock",nLab(txt(lang,"Geldig","Valid for","Válida durante"))+nVal(txt(lang,"7 dagen","7 days","7 días"))],
];
await send(plainText(b.client_email),plainText(b.salon_name?txt(lang,`${b.salon_name} nodigt je uit in Vellu`,`${b.salon_name} invited you to Vellu`,`${b.salon_name} te ha invitado a Vellu`):txt(lang,"Uitnodiging voor Vellu","Invitation to Vellu","Invitación a Vellu")),nMail(`${nHead("huser",txt(lang,"Je bent uitgenodigd","You're invited","Te han invitado"),intro)}${nCard(rows)}${nBtn(inv,txt(lang,"Uitnodiging accepteren","Accept invitation","Aceptar invitación"))}<div style="height:24px;line-height:24px;font-size:0;">&nbsp;</div>${nFoot(txt(lang,"Verwachtte je deze uitnodiging niet? Dan kun je deze mail gewoon negeren.","Not expecting this invitation? You can simply ignore this email.","¿No esperabas esta invitación? Puedes ignorar este correo."))}`));}
// Betaling voor het Vellu-abonnement niet gelukt. Ging hier eerder NIETS uit:
// mollie-webhook logde alleen een regel naar de console, dus de salon zag een
// laadscherm en hoorde daarna nooit meer iets. Dat kostte een klant op Bonaire
// een avond speculeren of er nu wel of niet EUR 350 was afgeschreven.
//
// Toon: geruststellen eerst (er is niets afgeschreven), dan pas wat te doen.
// De reden komt van Mollie; die codes zijn Engels en technisch, dus ze worden
// hier naar gewone taal vertaald met een nette terugval voor onbekende codes.
// Jaarabonnement loopt bijna af. Verstuurd door send-renewal-reminder, een week
// voor plan_expires_at. Een jaarbetaling verlengt NIET vanzelf (geen
// machtiging), dus zonder deze mail valt de salon er stilzwijgend uit.
if(type==="renewal_reminder"){
const planName=b.plan==="professional"?"Vellu Professional":"Vellu Starter";
// Datum op de klok van de salon (country_code), niet de UTC-datum.
const verlooptOp=b.plan_expires_at?fmtD(localYmd(b.plan_expires_at,b.country_code,b.timezone),oLang):"";
// NIEUWE OPMAAK (08-12-2026, Faisal: "do them all"): Team Vellu-opmaak zoals
// payment_failed. Zelfde inhoud: wat en wanneer in de kaart, waarom het niet
// vanzelf verlengt eronder, één knop (betaallink of dashboard).
const rows=[
  [tmIcon("tag"),tmLab(txt(oLang,"Abonnement","Subscription","Suscripción"))+tmVal(esc(planName))+tmSub(txt(oLang,"Jaarlijks","Yearly","Anual"))],
  [tmIcon("calendar"),tmLab(txt(oLang,"Loopt af op","Expires on","Vence el"))+tmVal(esc(verlooptOp))+tmSub(txt(oLang,"Een jaarabonnement wordt niet automatisch verlengd. Dat is bewust: zo heb je er zelf grip op.","A yearly subscription does not renew automatically. That is by design, so you stay in control.","Una suscripción anual no se renueva automáticamente. Es a propósito, así mantienes el control."))],
  loginRow,
].filter(Boolean);
const intro=payUrl
?txt(oLang,"Verleng het met de knop hieronder, dan blijft alles gewoon doorlopen.","Renew it with the button below and everything keeps running.","Renuévala con el botón de abajo y todo sigue funcionando.")
:txt(oLang,"Verleng het in je dashboard, dan blijft alles gewoon doorlopen.","Renew it in your dashboard and everything keeps running.","Renuévala en tu panel y todo sigue funcionando.");
const pre=verlooptOp?txt(oLang,`Je jaarabonnement ${planName} loopt af op ${lcO(verlooptOp)}.`,`Your yearly ${planName} subscription expires on ${verlooptOp}.`,`Tu suscripción anual ${planName} vence el ${lcO(verlooptOp)}.`):txt(oLang,`Je jaarabonnement ${planName} loopt bijna af.`,`Your yearly ${planName} subscription is about to expire.`,`Tu suscripción anual ${planName} está por vencer.`);
await send(plainText(b.owner_email),
plainText(txt(oLang,`Je Vellu-abonnement loopt bijna af`,`Your Vellu subscription is about to expire`,`Tu suscripción de Vellu está por vencer`)),
tmMail(pre,`${tmHead("hrefresh",txt(oLang,"Je abonnement loopt bijna af","Your subscription is about to expire","Tu suscripción está por vencer"),intro)}${tmCard(rows)}${tmBtn(payUrl||"https://vellu.cc/owner?tab=billing",payUrl?txt(oLang,"Nu verlengen","Renew now","Renovar ahora"):txt(oLang,"Verlengen in je dashboard","Renew in your dashboard","Renovar en tu panel"))}${payUrl?tmNote(payNoteTxt):""}${tmFoot(txt(oLang,"Liever maandelijks betalen, of vragen? Antwoord gewoon op deze mail.","Prefer to pay monthly, or have a question? Just reply to this email.","¿Prefieres pagar mensualmente o tienes una pregunta? Responde a este correo."))}`));}
// Proefperiode: 3 dagen vóór het einde en op de dag dat hij afloopt. Tot
// 11-09-2026 ging hier NIETS uit — twee salons liepen zonder waarschuwing uit
// hun proef. Verstuurd door send-renewal-reminder (dagelijks, met dedupe).
if(type==="trial_ending"||type==="trial_expired"){
const planName=b.plan==="professional"?"Vellu Professional":"Vellu Starter";
const eindigtOp=b.trial_ends_at?fmtD(localYmd(b.trial_ends_at,b.country_code,b.timezone),oLang):"";
const dagen=parseInt(String(b.days_left??""))||0;
// Met betaallink (08-12-2026): de knop betaalt meteen het plan van de proef
// (maandelijks); een ander plan kiezen blijft via het dashboard (regel eronder).
// NIEUWE OPMAAK (08-12-2026): Team Vellu-opmaak zoals payment_failed. Zelfde
// inhoud; datum, wat er met dashboard en boekingspagina gebeurt en de prijzen
// staan nu als regels in een kaart.
const knop=payUrl
?`${tmBtn(payUrl,txt(oLang,`Doorgaan met ${esc(planName)}`,`Continue with ${esc(planName)}`,`Continuar con ${esc(planName)}`))}${tmNote(`${payNoteTxt}<br>${tmLink("https://vellu.cc/owner?tab=billing",txt(oLang,"Liever een ander plan? Kies het in je dashboard.","Prefer a different plan? Choose it in your dashboard.","¿Prefieres otro plan? Elígelo en tu panel."))}`)}`
:tmBtn("https://vellu.cc/owner?tab=settings",txt(oLang,"Plan kiezen","Choose a plan","Elegir un plan"));
// "(incl. btw)" alleen waar Vellu ook echt btw rekent. Elk land buiten de EU
// (de Caribische delen, sinds 15-11-2026 ook de VS) valt buiten het EU-btw-
// gebied: die abonnementsfactuur heeft geen btw-regel (vatForCustomer in
// mollie-webhook), dus de proefmail mag dat daar ook niet beloven. Zelfde regel,
// zelfde terugval (geen land = NL); EU buiten NL krijgt daar nog 21%.
const EU_LANDEN=["AT","BE","BG","CY","CZ","DE","DK","EE","ES","FI","FR","GR","HR","HU","IE","IT","LT","LU","LV","MT","NL","PL","PT","RO","SE","SI","SK"];
const exVat=!EU_LANDEN.includes(String(b.country_code||"NL").toUpperCase());
const prijsVal=exVat
?txt(oLang,"Starter €19 of Professional €35 per maand","Starter €19 or Professional €35 per month","Starter €19 o Professional €35 al mes")
:txt(oLang,"Starter €19 of Professional €35 per maand (incl. btw)","Starter €19 or Professional €35 per month (incl. VAT)","Starter €19 o Professional €35 al mes (IVA incl.)");
const prijsSub=txt(oLang,"Jaarlijks betaal je 10 maanden en krijg je er 2 gratis.","Pay yearly and you get 2 months free.","Pagando anual, 2 meses gratis.");
const proefRij=(lab)=>[tmIcon("calendar"),tmLab(lab)+tmVal(esc(eindigtOp))+tmSub(esc(planName))];
// Nog niet begonnen (01-01-2027): send-renewal-reminder geeft dan mee wat er mist,
// "services" (geen zichtbare dienst) of "appointments" (hooguit 1 echte afspraak).
// Haar vragen om automatisch te betalen voor iets wat ze nog niet geprobeerd heeft
// werkt averechts: eerst de stap die ontbreekt, betalen alleen als tekstlink.
// start_days_left = kalenderdagen op haar klok (0 = vandaag), zodat het aantal klopt
// met de datum in de kaart; days_left telt blokken van 24 uur en hoort bij de gewone mail.
// Zonder (geldige) start_missing de gewone mail eronder, ongewijzigd.
const startMist=b.start_missing==="services"||b.start_missing==="appointments"?b.start_missing:"";
if(type==="trial_ending"&&startMist){
const sv=startMist==="services";
const over=Number.isInteger(b.start_days_left)?b.start_days_left:dagen;
const nog=over<=0
?txt(oLang,"Vandaag is de laatste dag van je Vellu-proef","Today is the last day of your Vellu trial","Hoy es el último día de tu prueba de Vellu")
:over===1
?txt(oLang,"Je kunt Vellu nog tot morgen proberen","You can try Vellu until tomorrow","Puedes probar Vellu hasta mañana")
:txt(oLang,`Je hebt nog ${over} dagen om Vellu te proberen`,`You have ${over} days left to try Vellu`,`Te quedan ${over} días para probar Vellu`);
// Kop korter dan het onderwerp: past op een telefoon op één regel.
const kop=over<=0?txt(oLang,"Je laatste proefdag","Your last trial day","Tu último día de prueba"):over===1?txt(oLang,"Nog tot morgen om te proberen","Yours to try until tomorrow","Puedes probar hasta mañana"):txt(oLang,`Nog ${over} dagen om te proberen`,`${over} days left to try Vellu`,`Te quedan ${over} días de prueba`);
// Nog geen klanten (niets in de agenda, of alleen een eigen test): dan heeft ze niets
// over te nemen en is haar link de stap die wel kan.
const salonPad=String(b.salon_slug||"").trim();
const ap=parseInt(String(b.start_appts??""),10)||0;
const linkRij=!sv&&salonPad&&ap<=1?[tmIcon("link"),tmVal(txt(oLang,"Nog geen klanten? Deel dan je link","No clients yet? Share your link","¿Todavía no tienes clientes? Comparte tu enlace"))+tmSub(`<span style="word-break:break-word;overflow-wrap:anywhere;">${tmLink(`https://vellu.cc/${salonPad}`,esc(`vellu.cc/${salonPad}`))}</span>`)]:null;
const rows=[
  [tmIcon("clock"),tmLab(txt(oLang,"Je proef eindigt op","Your trial ends on","Tu prueba termina el"))+tmVal(esc(eindigtOp))],
  linkRij,
  [tmIcon("card"),tmLab(txt(oLang,"Doe je niets?","If you do nothing","¿Y si no haces nada?"))+tmVal(txt(oLang,"Er wordt niets afgeschreven","Nothing is charged","No se cobra nada"))+tmSub(txt(oLang,"Na je proef gaat je dashboard op pauze tot je een plan kiest. Je boekingspagina blijft online en je gegevens blijven bewaard.","After your trial, your dashboard is paused until you choose a plan. Your booking page stays online and your data is kept.","Después de la prueba, tu panel queda en pausa hasta que elijas un plan. Tu página de reservas sigue en línea y tus datos se conservan."))],
  loginRow,
].filter(Boolean);
// Wat er mist staat één keer, in de zin onder de kop; onder de knop hoe het sneller kan
// en dat de klant meteen een mail krijgt (zelfde opbouw als de mail halverwege).
const wat=sv?txt(oLang,"Je boekingspagina is nog leeg. Maak een foto van je prijslijst, dan zet Vellu je behandelingen klaar.","Your booking page is still empty. Take a photo of your price list and Vellu sets up your treatments.","Tu página de reservas sigue vacía. Toma una foto de tu lista de precios y Vellu prepara tus tratamientos.")
:ap===0?txt(oLang,"Je agenda is nog leeg. Zet je afspraken van de komende dagen erin en zie hoe Vellu werkt.","Your calendar is still empty. Add your appointments for the next few days and see how Vellu works for you.","Tu agenda sigue vacía. Agrega tus citas de los próximos días y verás cómo funciona Vellu para ti.")
:txt(oLang,"Er staat pas 1 afspraak in je agenda. Zet die van de komende dagen erbij en zie hoe Vellu werkt.","There is only 1 appointment in your calendar. Add the ones for the next few days and see how Vellu works for you.","Solo hay 1 cita en tu agenda. Agrega las de los próximos días y verás cómo funciona Vellu para ti.");
const onderKnop=sv?"":tmNote(`${txt(oLang,"Heb je ze in een ander boekingssysteem?","Are they in another booking system?","¿Las tienes en otro sistema de reservas?")} ${tmLink("https://vellu.cc/owner?tab=import",txt(oLang,"Importeer ze","Import them","Impórtalas"),true)}`)+tmNote(txt(oLang,"Vul je een e-mailadres in, dan krijgt je klant meteen een bevestiging. Die kun je uitvinken.","If you fill in an email address, your client gets a confirmation right away. You can untick that.","Si pones un correo, tu cliente recibe enseguida una confirmación. Puedes desmarcarla."));
const prijzen=`${txt(oLang,"Na je proef","After your trial","Después de la prueba")}: ${prijsVal.replace(/\((\S+) (\S+)\)/,"($1&nbsp;$2)")}.`;
const zelf=`${txt(oLang,"Weet je al dat je doorgaat?","Already know you want to continue?","¿Ya sabes que quieres seguir?")} ${tmLink(payUrl||"https://vellu.cc/owner?tab=billing",txt(oLang,"Zet automatisch betalen aan","Turn on automatic payment","Activa el pago automático"))}`;
await send(plainText(b.owner_email),plainText(nog),
tmMail(sv?txt(oLang,"Je behandelingen staan er met één foto op.","One photo puts your treatments on your page.","Con una foto, tus tratamientos quedan en tu página."):txt(oLang,"Begin met je eigen afspraken van de komende dagen.","Start with your own appointments for the next few days.","Empieza con tus propias citas de los próximos días."),
`${tmHead(sv?"hreceipt":"hcalendar",kop,wat)}${tmBtn(sv?"https://vellu.cc/owner?tab=services&pricelist=1":"https://vellu.cc/owner?tab=addappt",sv?txt(oLang,"Prijslijst uploaden","Upload my price list","Subir lista de precios"):txt(oLang,"Afspraak toevoegen","Add an appointment","Agregar cita"))}${onderKnop}<div style="height:20px;line-height:20px;font-size:0;">&nbsp;</div>${tmCard(rows)}${tmNote(`${prijzen}<br>${zelf}`)}${tmFoot(txt(oLang,"Loop je ergens op vast? Antwoord op deze mail, dan helpen we je.","Stuck on something? Reply to this email and we'll help you.","¿Necesitas ayuda con algo? Responde a este correo y te ayudamos."))}`));}
else if(type==="trial_ending"){
// Sinds 10-10-2026 kan een salon tijdens de proef niet meer meteen betalen
// (create-subscription weigert dat); zonder onderbreking doorgaan kan alleen met
// automatisch betalen, dat pas na de proef afschrijft. De oude zin "kies vóór die
// tijd een plan, dan loopt alles gewoon door" beloofde iets wat niet meer kan.
// Met betaallink (08-12-2026): de knop zet automatisch betalen meteen aan
// (pagina /pay, zelfde machtiging als in de app); anders naar het dashboard.
const knopOpties=payUrl
?`${tmBtn(payUrl,txt(oLang,"Automatisch betalen aanzetten","Turn on automatic payment","Activar el pago automático"))}${tmNote(payNoteTxt)}`
:tmBtn("https://vellu.cc/owner?tab=billing",txt(oLang,"Bekijk opties","See options","Ver opciones"));
// Zonder betaallink zegt de regel waar ze het zelf aanzet; met link doet de knop het.
const waar=payUrl?"":" "+txt(oLang,"Aanzetten doe je onder Instellingen, Abonnement & account.","You turn it on under Settings, Subscription & account.","Se activa en Ajustes, Suscripción y cuenta.");
const rows=[
  proefRij(txt(oLang,"Je proef eindigt op","Your trial ends on","Tu prueba termina el")),
  [tmIcon("card"),tmLab(txt(oLang,"Automatisch betalen","Automatic payment","Pago automático"))+tmVal(txt(oLang,"Er wordt nu niets afgeschreven","Nothing is charged now","Ahora no se cobra nada"))+tmSub(txt(oLang,"De eerste afschrijving is pas na het einde van je proef. Je agenda, je klanten en je boekingspagina lopen dan gewoon door.","The first charge only comes after your trial ends. Your agenda, your clients and your booking page then simply continue.","El primer cobro llega después de que termine tu prueba. Tu agenda, tus clientes y tu página de reservas siguen igual.")+waar)],
  [tmIcon("tag"),tmLab(txt(oLang,"Doe je niets?","If you do nothing","¿Y si no haces nada?"))+tmVal(txt(oLang,"Dan kies je na je proef zelf een plan","You choose a plan yourself after your trial","Eliges tú misma un plan después de la prueba"))+tmSub(`${prijsVal}. ${prijsSub}`)],
  loginRow,
].filter(Boolean);
await send(plainText(b.owner_email),plainText(txt(oLang,`Je proefperiode van Vellu eindigt ${dagen<=1?"morgen":`over ${dagen} dagen`}`,`Your Vellu trial ends ${dagen<=1?"tomorrow":`in ${dagen} days`}`,`Tu prueba de Vellu termina ${dagen<=1?"mañana":`en ${dagen} días`}`)),
tmMail(txt(oLang,"Er wordt nu niets afgeschreven. Zo ga je zonder onderbreking door.","Nothing is charged now. Here is how to continue without interruption.","Ahora no se cobra nada. Así sigues sin interrupción."),
`${tmHead("hclock",txt(oLang,"Je proefperiode eindigt bijna","Your trial is almost over","Tu prueba está por terminar"),txt(oLang,"Wil je daarna zonder onderbreking doorgaan? Zet dan automatisch betalen aan.","Want to continue without interruption? Then turn on automatic payment.","¿Quieres seguir sin interrupción? Activa el pago automático."))}${tmCard(rows)}${knopOpties}${tmFoot(txt(oLang,"Twijfel je nog, of lukt betalen niet? Antwoord gewoon op deze mail.","Still deciding, or having trouble paying? Just reply to this email.","¿Aún lo dudas o no consigues pagar? Responde a este correo."))}`));}
else{
const rows=[
  proefRij(txt(oLang,"Je proef eindigde op","Your trial ended on","Tu prueba terminó el")),
  [tmIcon("clock"),tmLab(txt(oLang,"Je dashboard","Your dashboard","Tu panel"))+tmVal(txt(oLang,"Staat op pauze tot je een plan kiest","Paused until you choose a plan","En pausa hasta que elijas un plan"))+tmSub(txt(oLang,"Agenda, klanten en facturen. Alles blijft bewaard.","Agenda, clients and invoices. Everything is kept.","Agenda, clientes y facturas. Todo se conserva."))],
  [tmIcon("link"),tmLab(txt(oLang,"Je boekingspagina","Your booking page","Tu página de reservas"))+tmVal(txt(oLang,"Blijft online","Stays online","Sigue en línea"))+tmSub(txt(oLang,"Klanten kunnen gewoon blijven boeken.","Clients can keep booking.","Los clientes pueden seguir reservando."))],
  [tmIcon("tag"),tmLab(txt(oLang,"Prijzen","Prices","Precios"))+tmVal(prijsVal)+tmSub(prijsSub)],
  loginRow,
].filter(Boolean);
await send(plainText(b.owner_email),plainText(txt(oLang,"Je proefperiode van Vellu is afgelopen","Your Vellu trial has ended","Tu prueba de Vellu ha terminado")),
tmMail(txt(oLang,"Je boekingspagina blijft online en alles blijft bewaard.","Your booking page stays online and everything is kept.","Tu página de reservas sigue en línea y todo se conserva."),
`${tmHead("hclock",txt(oLang,"Je proefperiode is afgelopen","Your trial has ended","Tu prueba ha terminado"),txt(oLang,"Kies een plan en je gaat verder waar je gebleven was.","Choose a plan and pick up where you left off.","Elige un plan y continúa donde lo dejaste."))}${tmCard(rows)}${knop}${tmFoot(txt(oLang,"Lukt betalen niet, bijvoorbeeld omdat je bank online betalen weigert? Antwoord op deze mail, dan helpen we je verder.","Trouble paying, for example because your bank refuses online payments? Reply to this email and we will help you.","¿No consigues pagar, por ejemplo porque tu banco rechaza pagos en línea? Responde a este correo y te ayudamos."))}`));}}
// Automatisch betalen na de proef (sinds 10-10-2026). De salon legt tijdens de
// proef alleen haar betaalgegevens vast (creditcard EUR 0,00, iDEAL EUR 0,01);
// de eerste afschrijving is pas na het einde van de proef (de eerste Amsterdamse
// dag die na het einde begint, zie mollie-webhook). Alleen van de server:
// trial_autopay_on door mollie-webhook zodra de machtiging rond is (geldt ook als
// SEPA-vooraankondiging: datum en bedrag staan erin), _ending (3 dagen vooraf)
// en _today (op de dag van de afschrijving) door send-renewal-reminder.
if(type==="trial_autopay_on"||type==="trial_autopay_ending"||type==="trial_autopay_today"){
// Uiterste moment om automatisch betalen na de proef uit te zetten (sinds
// 10-10-2026): het begin van de eerste afschrijvingsdag in Amsterdam, zoals
// cancel-subscription het hanteert. Getoond op de klok van de salon: in
// Nederland is dat gewoon "vóór <datum>", op Bonaire/Curaçao/Aruba/Sint Maarten
// is het 18:00 of 19:00 de avond ervoor, in Engeland 23:00. Alleen "vóór
// <afschrijvingsdatum>" schrijven liet een Caribische salon na 18:00 nog op de
// knop drukken en dan toch betalen.
const offByTxt=(iso,cc,l,tz)=>{const d=new Date(String(iso||""));if(isNaN(d.getTime()))return "";let hm="";try{hm=new Intl.DateTimeFormat("en-GB",{timeZone:tzFor(cc,tz),hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(d);}catch{hm="";}const dt0=fmtD(localYmd(d.toISOString(),cc,tz),l);const dt=l==="en"?dt0:dt0.charAt(0).toLowerCase()+dt0.slice(1);if(!hm||hm==="00:00")return txt(l,`vóór ${dt}`,`before ${dt}`,`antes del ${dt}`);if(isUsCc(cc))hm=usTime(hm);return txt(l,`vóór ${dt} om ${hm}`,`before ${hm} on ${dt}`,`antes de las ${hm} del ${dt}`);};
const planName=b.plan==="professional"?"Vellu Professional":"Vellu Starter";
const eindigtOp=esc(b.trial_ends_at?fmtD(localYmd(b.trial_ends_at,b.country_code,b.timezone),oLang):"");
// Kale datum: localYmd laat hem zoals hij is (Amsterdamse dag = Mollies dag).
const chargeOp=esc(b.first_charge_date?fmtD(String(b.first_charge_date).slice(0,10),oLang):"");
const bedrag=esc(fP(b.first_charge_amount));
const nu=esc(fP(b.amount_now||0));
const credit=parseInt(String(b.credit_days||0),10)||0;
const dagen=parseInt(String(b.days_left??""))||0;
// Uiterste uitzetmoment op de klok van de salon (offByTxt). Oude aanroepers
// zonder autopay_off_deadline: terugval op "vóór <afschrijvingsdatum>".
const offIso=b.autopay_off_deadline||"";
const offBy=offIso?esc(offByTxt(offIso,b.country_code,oLang,b.timezone)):txt(oLang,`vóór ${chargeOp}`,`before ${chargeOp}`,`antes del ${chargeOp}`);
const offVoorbij=offIso?new Date(String(offIso)).getTime()<=Date.now():false;
// NIEUWE OPMAAK (08-12-2026): Team Vellu-opmaak zoals payment_failed. Zelfde
// inhoud als regels in een kaart: proef, eerste afschrijving (bedrag en datum
// samen: trial_autopay_on is ook de SEPA-vooraankondiging), tegoed, tot wanneer
// uitzetten kan, login.
const knop=(t)=>tmBtn("https://vellu.cc/owner?tab=billing",t);
const voet=tmFoot(txt(oLang,"Vragen? Antwoord gewoon op deze mail.","Questions? Just reply to this email.","¿Preguntas? Responde a este correo."));
const creditRij=credit>0?[tmIcon("tag"),tmLab(txt(oLang,"Tegoed","Credit","Crédito"))+tmVal(txt(oLang,`${credit} ${credit===1?"dag":"dagen"}`,`${credit} ${credit===1?"day":"days"}`,`${credit} ${credit===1?"día":"días"}`))+tmSub(txt(oLang,"Komt bij je eerste betaalde maand: je volgende afschrijving schuift zoveel dagen op.","Added to your first paid month: your next charge moves that many days later.","Se suma a tu primer mes de pago: tu siguiente cobro se retrasa esos días."))]:null;
const knopBeheer=knop(txt(oLang,"Naar je abonnement","Go to your subscription","Ir a tu suscripción"));
const proefRij=(lab)=>[tmIcon("calendar"),tmLab(lab)+tmVal(eindigtOp)+tmSub(esc(planName))];
const afschrijfRij=(sub)=>[tmIcon("card"),tmLab(txt(oLang,"Eerste afschrijving","First charge","Primer cobro"))+tmVal(txt(oLang,`${bedrag} op ${lcO(chargeOp)}`,`${bedrag} on ${chargeOp}`,`${bedrag} el ${lcO(chargeOp)}`))+tmSub(sub)];
const uitRij=(lab,sub)=>[tmIcon("clock"),tmLab(lab)+tmVal(txt(oLang,`Zet het uit ${offBy}`,`Turn it off ${offBy}`,`Desactívalo ${offBy}`))+tmSub(sub)];
// Voorvertoning (teamMail escapet zelf: ruwe tekst).
const chargeRaw=b.first_charge_date?fmtD(String(b.first_charge_date).slice(0,10),oLang):"";
const preCharge=chargeRaw?txt(oLang,`Eerste afschrijving: ${fP(b.first_charge_amount)} op ${lcO(chargeRaw)}.`,`First charge: ${fP(b.first_charge_amount)} on ${chargeRaw}.`,`Primer cobro: ${fP(b.first_charge_amount)} el ${lcO(chargeRaw)}.`):txt(oLang,"Automatisch betalen staat aan.","Automatic payment is on.","El pago automático está activado.");
if(type==="trial_autopay_on"){
const subj=txt(oLang,"Automatisch betalen staat aan","Automatic payment is on","El pago automático está activado");
const p1=(parseFloat(b.amount_now)||0)>0
?txt(oLang,`Je betaalgegevens zijn vastgelegd. Er is nu alleen ${nu} afgeschreven om je rekening te bevestigen.`,`Your payment details are saved. Only ${nu} was charged to confirm your account.`,`Tus datos de pago están guardados. Solo se cobró ${nu} para confirmar tu cuenta.`)
:txt(oLang,"Je betaalgegevens zijn vastgelegd. Er is nu niets afgeschreven.","Your payment details are saved. Nothing has been charged.","Tus datos de pago están guardados. No se ha cobrado nada.");
// Werd het pas aangezet toen de afschrijvingsdag al begonnen was (de proef was
// net voorbij), dan kan uitzetten niet meer (cancel-subscription weigert): geen
// belofte doen die de knop niet waarmaakt.
const offRij=offVoorbij
?[tmIcon("clock"),tmLab(txt(oLang,"Uitzetten","Turning it off","Desactivarlo"))+tmVal(txt(oLang,"Kan niet meer","No longer possible","Ya no es posible"))+tmSub(txt(oLang,"Je proef is al afgelopen, dus de eerste afschrijving start meteen. Zodra de betaling binnen is, kun je opzeggen; je houdt dan toegang tot het einde van de betaalde maand.","Your trial has already ended, so the first charge starts right away. Once the payment is in, you can cancel; you keep access until the end of the paid month.","Tu prueba ya terminó, así que el primer cobro empieza enseguida. Cuando llegue el pago, puedes cancelar; mantienes el acceso hasta el final del mes pagado."))]
:uitRij(txt(oLang,"Bedenk je je?","Changed your mind?","¿Cambias de idea?"),txt(oLang,"Onder Instellingen, Abonnement & account. Dan wordt er niets afgeschreven en loopt je proef gewoon af.","Under Settings, Subscription & account. Nothing will be charged and your trial simply ends.","En Ajustes, Suscripción y cuenta. No se cobrará nada y tu prueba terminará sin más."));
const rows=[proefRij(offVoorbij?txt(oLang,"Je proef eindigde op","Your trial ended on","Tu prueba terminó el"):txt(oLang,"Je proef loopt door tot","Your trial continues until","Tu prueba sigue hasta")),afschrijfRij(txt(oLang,"Daarna elke maand hetzelfde bedrag.","Then the same amount every month.","Después, el mismo importe cada mes.")),creditRij,offRij,loginRow].filter(Boolean);
await send(plainText(b.owner_email),plainText(subj),tmMail(preCharge,`${tmHead("check",esc(subj),p1)}${tmCard(rows)}${knopBeheer}${voet}`));}
else if(type==="trial_autopay_ending"){
// days_left = kalenderdagen tot de einddatum van de proef op de klok van de
// salon (send-renewal-reminder), dus "vandaag"/"morgen" klopt met de datum in de mail.
const subj=dagen<=0
?txt(oLang,"Je proefperiode eindigt vandaag: automatisch betalen staat aan","Your trial ends today: automatic payment is on","Tu prueba termina hoy: el pago automático está activado")
:dagen===1
?txt(oLang,"Je proefperiode eindigt morgen: automatisch betalen staat aan","Your trial ends tomorrow: automatic payment is on","Tu prueba termina mañana: el pago automático está activado")
:txt(oLang,`Je proefperiode eindigt over ${dagen} dagen: automatisch betalen staat aan`,`Your trial ends in ${dagen} days: automatic payment is on`,`Tu prueba termina en ${dagen} días: el pago automático está activado`);
const rows=[
  proefRij(txt(oLang,"Je proef eindigt op","Your trial ends on","Tu prueba termina el")),
  afschrijfRij(txt(oLang,"Daarna elke maand.","Then every month.","Después, cada mes.")),
  creditRij,
  uitRij(txt(oLang,"Wil je dit niet?","Don't want this?","¿No lo quieres?"),txt(oLang,`Dan wordt er niets afgeschreven en loopt je proef op ${lcO(eindigtOp)} gewoon af.`,`Nothing will be charged and your trial simply ends on ${eindigtOp}.`,`No se cobrará nada y tu prueba terminará el ${lcO(eindigtOp)}.`)),
  loginRow,
].filter(Boolean);
await send(plainText(b.owner_email),plainText(subj),tmMail(preCharge,`${tmHead("hclock",txt(oLang,"Je proefperiode eindigt bijna","Your trial is almost over","Tu prueba está por terminar"),txt(oLang,"Automatisch betalen staat aan, dus daarna loopt alles gewoon door. Je hoeft niets te doen.","Automatic payment is on, so everything simply continues. You don't need to do anything.","El pago automático está activado, así que todo sigue igual. No tienes que hacer nada."))}${tmCard(rows)}${knop(txt(oLang,"Automatisch betalen beheren","Manage automatic payment","Gestionar el pago automático"))}${voet}`));}
else{
const subj=txt(oLang,"Je Vellu-abonnement gaat vandaag in","Your Vellu subscription starts today","Tu suscripción de Vellu empieza hoy");
// De afschrijvingsdag begint pas na het einde van de proef, dus "is afgelopen".
const p1=txt(oLang,`Je proefperiode van <strong>${esc(planName)}</strong> is afgelopen en automatisch betalen staat aan.`,`Your trial of <strong>${esc(planName)}</strong> has ended and automatic payment is on.`,`Tu prueba de <strong>${esc(planName)}</strong> ha terminado y el pago automático está activado.`);
const rows=[
  [tmIcon("card"),tmLab(txt(oLang,"Afschrijving vandaag","Charged today","Cobro de hoy"))+tmVal(bedrag)+tmSub(txt(oLang,"Daarna elke maand.","Then every month.","Después, cada mes."))],
  [tmIcon("clock"),tmLab(txt(oLang,"Je dashboard","Your dashboard","Tu panel"))+tmVal(txt(oLang,"Blijft gewoon open","Stays open","Sigue abierto"))+tmSub(txt(oLang,"Betaal je via je bankrekening, dan kan het een paar werkdagen duren voor de afschrijving zichtbaar is.","If you pay from your bank account, it can take a few working days before the charge shows.","Si pagas desde tu cuenta bancaria, el cargo puede tardar unos días hábiles en aparecer."))],
  [tmIcon("receipt"),tmLab(txt(oLang,"Je factuur","Your invoice","Tu factura"))+tmVal(txt(oLang,"Krijg je per mail","Comes by email","Te llega por correo"))+tmSub(txt(oLang,"Zodra de betaling binnen is.","Once the payment is in.","Cuando llegue el pago."))],
  loginRow,
].filter(Boolean);
await send(plainText(b.owner_email),plainText(subj),tmMail(txt(oLang,`Vandaag schrijven we ${fP(b.first_charge_amount)} af, daarna elke maand.`,`Today we charge ${fP(b.first_charge_amount)}, then every month.`,`Hoy cobramos ${fP(b.first_charge_amount)} y después cada mes.`),`${tmHead("check",txt(oLang,"Je abonnement gaat vandaag in","Your subscription starts today","Tu suscripción empieza hoy"),p1)}${tmCard(rows)}${knopBeheer}${voet}`));}}
if(type==="payment_failed"){
// NIEUWE OPMAAK (08-12-2026, Faisal: "Yes, redo it"). Team Vellu-opmaak uit
// _shared/teamMail.ts (woordmerk, voorvertoningsregel, donkere modus), net als
// de welkomst- en activatiemails: dit is Vellu die schrijft, niet de salon.
// Drie situaties, elk met een eigen kop, intro en knop, en een regel "Je
// Vellu-account" die zegt wat er NU met het dashboard is:
//  - renewal (mollie-webhook, mislukte verlenging): de automatische maand- of
//    jaarbetaling is niet gelukt. De salon staat op past_due en krijgt geen
//    verlengingscoulance meer (planIsActive), dus het dashboard gaat dicht op
//    het TIJDSTIP plan_expires_at. Een kaart wordt vaak op de dag zelf
//    geweigerd, dus "open tot vandaag 16:00" i.p.v. "betaal vóór <vandaag>".
//  - after_trial: eerste afschrijving na de proef. Automatisch betalen staat
//    uit (abonnement gestopt), dashboard dicht tot ze een plan kiest en betaalt.
//  - anders: een betaling vanaf het plan-scherm (checkout) is niet gelukt of
//    afgebroken. Een oude checkout na een gelukte tweede betaling komt hier
//    niet (mollie-webhook checkoutSuperseded). Tijdens een lopende proef kan
//    zo'n betaling sinds 10-10-2026 niet (create-subscription weigert), maar
//    de proefzin blijft als vangnet.
// "Het maandabonnement is een kleiner bedrag" alleen bij een JAARbetaling en
// alleen als ze op het plan-scherm uitkomt (daar staat het maandplan; in een
// open dashboard kan ze alleen het jaarbedrag opnieuw betalen). Datums midden
// in een zin met een kleine letter: fmtD geeft NL/ES een hoofdletter. Een
// oudere aanroeper zonder plan_expires_at/renewal krijgt de checkout-versie
// zonder accountregel; er wordt dan niets beweerd over het dashboard.
const planName=b.plan==="professional"?"Vellu Professional":"Vellu Starter";
const jaar=b.billing_interval==="yearly";
const intervalLabel=jaar?txt(oLang,"jaarlijks","yearly","anual"):txt(oLang,"maandelijks","monthly","mensual");
const bedrag=b.amount?`€${fN(b.amount)}`:"";
const naProef=b.after_trial===true;
const verlenging=!naProef&&b.renewal===true;
// Datum (alleen als die nog komt) in de tijdzone van de salon, met kleine
// letter voor gebruik midden in een zin.
const lc=(s)=>oLang==="en"?s:s.charAt(0).toLowerCase()+s.slice(1);
const msOf=(ts)=>{const s=String(ts||"");return s?new Date(/^\d{4}-\d{2}-\d{2}$/.test(s)?s+"T23:59:59":s).getTime():NaN;};
const datum=(ts)=>esc(lc(fmtD(localYmd(ts,b.country_code,b.timezone),oLang)));
const nu=Date.now();
const tEnd=msOf(b.trial_ends_at);
const trialDate=Number.isFinite(tEnd)&&tEnd>nu?datum(b.trial_ends_at):"";
// Einde van de toegang: tijdstip, niet alleen de dag. Minder dan een uur over
// telt als dicht (de mail kan dan al te laat zijn).
const expMs=msOf(b.plan_expires_at);
const expBekend=Number.isFinite(expMs);
const expOpen=expBekend&&expMs-nu>36e5;
const tijd=expOpen?esc(usTime(new Intl.DateTimeFormat("en-GB",{timeZone:tzFor(b.country_code,b.timezone),hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(expMs)))):"";
// Spaans: "a la 1:30", maar "a las 4:30".
const laLas=/^0?1[:.]/.test(tijd)?"la":"las";
const dagVan=(ms)=>localYmd(new Date(ms).toISOString(),b.country_code,b.timezone);
const expDag=expOpen?dagVan(expMs):"";
const openTot=!expOpen?""
  :expDag===dagVan(nu)?txt(oLang,`Je dashboard blijft vandaag open tot ${tijd}`,`Your dashboard stays open until ${tijd} today`,`Tu panel sigue abierto hoy hasta ${laLas} ${tijd}`)
  :expDag===dagVan(nu+864e5)?txt(oLang,`Je dashboard blijft open tot morgen ${tijd}`,`Your dashboard stays open until ${tijd} tomorrow`,`Tu panel sigue abierto hasta mañana a ${laLas} ${tijd}`)
  :txt(oLang,`Je dashboard blijft open tot ${datum(b.plan_expires_at)} om ${tijd}`,`Your dashboard stays open until ${datum(b.plan_expires_at)} at ${tijd}`,`Tu panel sigue abierto hasta el ${datum(b.plan_expires_at)} a ${laLas} ${tijd}`);
// Mollie: failureReason bij kaarten (card_expired; de oude sleutel
// expired_card blijft werken), bij een SEPA-incasso alleen een bankcode
// (AM04 = onvoldoende saldo). Zonder reden is de status zelf de code.
const bank=String(b.bank_reason_code||"").toUpperCase();
const rc0=String(b.reason_code||"");
const rc=bank==="AM04"?"insufficient_funds_bank":bank?"direct_debit":rc0==="card_expired"?"expired_card":rc0;
// Met betaallink betaalt de knop meteen het jaarbedrag; het maandplan kiest ze
// dan zelf in haar dashboard.
const maandTip=!(jaar&&!expOpen&&!trialDate)?""
  :payUrl?txt(oLang," Liever het maandabonnement, een veel kleiner bedrag? Dat kies je in je dashboard."," Prefer the monthly plan, a much smaller amount? You can choose it in your dashboard."," ¿Prefieres el plan mensual, un importe mucho menor? Puedes elegirlo en tu panel.")
  :txt(oLang," Of kies het maandabonnement, dat is een veel kleiner bedrag."," Or choose the monthly plan, which is a much smaller amount."," O elige el plan mensual, que es un importe mucho menor.");
const geweigerd=[txt(oLang,"Je bank heeft de betaling geweigerd.","Your bank declined the payment.","Tu banco rechazó el pago."),
  txt(oLang,"Dat gebeurt vaak bij een limiet voor online of buitenlandse betalingen. Bel je bank, of betaal met een andere kaart.","This often happens with a limit on online or foreign payments. Call your bank, or pay with a different card.","Suele ocurrir por un límite en pagos en línea o extranjeros. Llama a tu banco o paga con otra tarjeta.")+maandTip];
const nietBevestigd=[txt(oLang,"De betaling is niet bevestigd bij je bank.","The payment was not confirmed with your bank.","El pago no se confirmó con tu banco."),
  txt(oLang,"Probeer het opnieuw en bevestig de betaling in je bank-app of met de code van je bank.","Try again and confirm the payment in your bank app or with the code from your bank.","Inténtalo de nuevo y confirma el pago en la app de tu banco o con el código de tu banco.")];
const kaartGegevens=[txt(oLang,"De kaartgegevens werden niet geaccepteerd.","The card details were not accepted.","No se aceptaron los datos de la tarjeta."),
  txt(oLang,"Probeer het opnieuw en controleer het kaartnummer en de naam, of betaal met een andere kaart.","Try again and check the card number and name, or pay with a different card.","Inténtalo de nuevo y revisa el número y el nombre de la tarjeta, o paga con otra tarjeta.")];
const redenen={
  card_declined:geweigerd,refused_by_issuer:geweigerd,possible_fraud:geweigerd,inactive_card:geweigerd,
  insufficient_funds:[txt(oLang,"Er was niet genoeg saldo beschikbaar.","There were not enough funds available.","No había saldo suficiente."),
    txt(oLang,"Zorg voor genoeg saldo, of betaal met een andere kaart.","Make sure there are enough funds, or pay with a different card.","Asegúrate de tener saldo suficiente o paga con otra tarjeta.")+maandTip],
  insufficient_funds_bank:[txt(oLang,"Er stond niet genoeg saldo op je rekening.","There were not enough funds in your bank account.","No había saldo suficiente en tu cuenta bancaria."),
    txt(oLang,"Zorg voor genoeg saldo, of betaal met een kaart.","Make sure there are enough funds, or pay with a card.","Asegúrate de tener saldo suficiente o paga con tarjeta.")+maandTip],
  expired_card:[txt(oLang,"De kaart is verlopen.","The card has expired.","La tarjeta ha caducado."),
    txt(oLang,"Betaal met een kaart die nog geldig is.","Pay with a card that is still valid.","Paga con una tarjeta que siga vigente.")],
  invalid_cvv:[txt(oLang,"De beveiligingscode klopte niet.","The security code was incorrect.","El código de seguridad no era correcto."),
    txt(oLang,"Probeer het opnieuw en let op de drie cijfers achterop de kaart.","Try again and check the three digits on the back of the card.","Inténtalo de nuevo y revisa los tres dígitos del reverso de la tarjeta.")],
  authentication_failed:nietBevestigd,authentication_abandoned:nietBevestigd,authentication_required:nietBevestigd,authentication_unavailable_acs:nietBevestigd,
  invalid_card_number:kaartGegevens,invalid_card_holder_name:kaartGegevens,
  invalid_card_type:[txt(oLang,"Deze kaartsoort wordt niet geaccepteerd.","This type of card is not accepted.","Este tipo de tarjeta no se acepta."),
    txt(oLang,"Betaal met een andere kaart.","Pay with a different card.","Paga con otra tarjeta.")],
  expired:[txt(oLang,"De betaling is niet op tijd afgerond.","The payment was not completed in time.","El pago no se completó a tiempo."),
    txt(oLang,"Je kunt het gewoon opnieuw proberen.","You can simply try again.","Puedes intentarlo de nuevo.")],
  canceled:[txt(oLang,"De betaling is afgebroken voordat hij klaar was.","The payment was cancelled before it was completed.","El pago se canceló antes de completarse."),
    txt(oLang,"Je kunt het opnieuw proberen wanneer het je uitkomt.","You can try again whenever you are ready.","Puedes intentarlo de nuevo cuando quieras.")],
  direct_debit:[txt(oLang,"Je bank heeft de incasso niet uitgevoerd.","Your bank did not accept the direct debit.","Tu banco no aceptó el adeudo directo."),
    txt(oLang,"Controleer of je bankrekening nog open is en genoeg saldo heeft, of betaal met een kaart.","Check that your bank account is still open and has enough funds, or pay with a card.","Comprueba que tu cuenta bancaria sigue abierta y tiene saldo suficiente, o paga con tarjeta.")],
};
// Zonder bekende reden: niet nog eens "niet gelukt" (staat al in kop en
// intro) en geen hulpaanbod (staat al onderaan).
const [watErIs,watTeDoen]=redenen[rc]||[txt(oLang,"De bank of betaalprovider gaf geen reden door.","The bank or payment provider did not give a reason.","El banco o el proveedor de pago no indicó el motivo."),
  txt(oLang,"Probeer het opnieuw, of betaal met een andere kaart of betaalmethode.","Try again, or pay with a different card or payment method.","Inténtalo de nuevo o paga con otra tarjeta u otro método de pago.")];
const eB=esc(b.business_name||"");
const boekingBlijft=txt(oLang,"Je boekingspagina blijft gewoon werken en je gegevens blijven bewaard.","Your booking page keeps working and your data is kept.","Tu página de reservas sigue funcionando y tus datos se conservan.");
const dicht=[txt(oLang,"Je dashboard is gepauzeerd","Your dashboard is paused","Tu panel está en pausa"),
  txt(oLang,"Het gaat weer open zodra je betaalt.","It opens again as soon as you pay.","Se vuelve a abrir en cuanto pagues.")+" "+boekingBlijft];
const open=openTot?[openTot,txt(oLang,"Betaal vóór dat moment om het te blijven gebruiken.","Pay before then to keep using it.","Paga antes de ese momento para seguir usándolo.")]:null;
const account=naProef
  ?[txt(oLang,"Automatisch betalen staat uit","Automatic payment is off","El pago automático está desactivado"),
    (trialDate
      ?txt(oLang,`Je dashboard blijft open tot het einde van je proef op ${trialDate}. Kies daarna een plan en betaal om verder te gaan.`,`Your dashboard stays open until your trial ends on ${trialDate}. After that, choose a plan and pay to keep going.`,`Tu panel sigue abierto hasta que termine tu prueba el ${trialDate}. Después, elige un plan y paga para continuar.`)
      :txt(oLang,"Kies een plan en betaal om je dashboard weer te openen.","Choose a plan and pay to reopen your dashboard.","Elige un plan y paga para volver a abrir tu panel."))+" "+boekingBlijft]
  :verlenging?(open||dicht)
  :trialDate?[txt(oLang,`Je proef loopt nog tot ${trialDate}`,`Your trial runs until ${trialDate}`,`Tu prueba dura hasta el ${trialDate}`),
    txt(oLang,"Je kunt Vellu gewoon blijven gebruiken terwijl je dit regelt.","You can keep using Vellu while you sort this out.","Puedes seguir usando Vellu mientras lo resuelves.")]
  :open?open
  :expBekend?[dicht[0],txt(oLang,"Het gaat open zodra een betaling gelukt is.","It opens as soon as a payment goes through.","Se abre en cuanto un pago se complete.")+" "+boekingBlijft]
  :null;
const voor=bedrag?txt(oLang,`${bedrag} voor ${esc(planName)}`,`${bedrag} for ${esc(planName)}`,`${bedrag} por ${esc(planName)}`):esc(planName);
const niets=txt(oLang,"Er is niets afgeschreven.","Nothing was charged.","No se cobró nada.");
const kop=naProef?txt(oLang,"Je eerste betaling is niet gelukt","Your first payment didn't go through","Tu primer pago no se completó")
  :verlenging?(jaar?txt(oLang,"Je jaarbetaling is niet gelukt","Your yearly payment didn't go through","Tu pago anual no se completó"):txt(oLang,"Je maandbetaling is niet gelukt","Your monthly payment didn't go through","Tu pago mensual no se completó"))
  :txt(oLang,"Je betaling is niet gelukt","Your payment didn't go through","Tu pago no se completó");
const intro=naProef?txt(oLang,`Je proef is afgelopen en we probeerden ${voor} af te schrijven, maar dat is niet gelukt. ${niets}`,`Your trial has ended and we tried to charge ${voor}, but the payment didn't go through. ${niets}`,`Tu prueba ha terminado e intentamos cobrar ${voor}, pero el pago no se completó. ${niets}`)
  :verlenging?txt(oLang,`We probeerden ${voor} af te schrijven, maar dat is niet gelukt. ${niets}`,`We tried to collect ${voor}, but the payment didn't go through. ${niets}`,`Intentamos cobrar ${voor}, pero el pago no se completó. ${niets}`)
  :txt(oLang,`Je betaling van ${voor} is niet gelukt. ${niets}`,`Your payment of ${voor} didn't go through. ${niets}`,`Tu pago de ${voor} no se completó. ${niets}`);
// Knoplabels gelijk aan de knoppen op de pagina waar ze uitkomt
// (Instellingen > Abonnement, of het plan-scherm als het dashboard dicht is).
// Met betaallink (08-12-2026) betaalt de knop meteen, ook na de proef: dan
// "Nu betalen" in plaats van "Plan kiezen".
const knop=naProef?(payUrl?txt(oLang,"Nu betalen","Pay now","Pagar ahora"):txt(oLang,"Plan kiezen","Choose a plan","Elegir un plan"))
  :verlenging?(open?txt(oLang,"Betaalmethode bijwerken","Update payment method","Actualizar método de pago"):txt(oLang,"Nu betalen","Pay now","Pagar ahora"))
  :txt(oLang,"Opnieuw proberen","Try again","Intentar de nuevo");
const rows=[
  [tmIcon("tag"),tmLab(txt(oLang,"Betaling","Payment","Pago"))+tmVal(bedrag||esc(planName))+tmSub(`${esc(planName)}, ${esc(intervalLabel)}`)+(eB?tmSub(eB):"")],
  [tmIcon("card"),tmLab(txt(oLang,"Wat er is gebeurd","What happened","Qué pasó"))+tmVal(esc(watErIs))+tmSub(esc(watTeDoen))],
  account?[tmIcon("clock"),tmLab(txt(oLang,"Je Vellu-account","Your Vellu account","Tu cuenta de Vellu"))+tmVal(account[0])+tmSub(account[1])]:null,
  // Loginadres (alleen als deze mail naar dat adres gaat, zie showLogin). Lang adres mag afbreken.
  showLogin?[tmIcon("user"),tmLab(txt(oLang,"Je Vellu-login","Your Vellu login","Tu acceso a Vellu"))+tmVal(`<span style="word-break:break-word;overflow-wrap:anywhere;">${esc(loginMail)}</span>`)+tmSub(txt(oLang,"Log altijd in met precies dit adres.","Always sign in with exactly this address.","Inicia sesión siempre con exactamente esta dirección."))]:null,
].filter(Boolean);
// Voorvertoning: wat de inbox naast het onderwerp toont. Niet nog eens "er is
// niets afgeschreven" (staat al in het onderwerp); wel wat er met het
// dashboard is, als we dat weten. teamMail escapet zelf, dus zonder entiteiten.
const verder=txt(oLang,"Dit is er gebeurd en zo los je het op.","Here is what happened and how to sort it out.","Esto es lo que pasó y cómo solucionarlo.");
const pre=account?`${account[0].replace(/&amp;/g,"&").replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/&lt;/g,"<").replace(/&gt;/g,">")}. ${verder}`:verder;
await send(plainText(b.owner_email),
plainText(txt(oLang,"Je betaling is niet gelukt — er is niets afgeschreven","Your payment did not go through — nothing was charged","Tu pago no se completó — no se cobró nada")),
tmMail(pre,`${tmHead("hcard",kop,intro)}${tmCard(rows)}${tmBtn(payUrl||"https://www.vellu.cc/owner?tab=billing",knop)}${payUrl?tmNote(payNoteTxt):""}${tmFoot(txt(oLang,"Kom je er niet uit? Antwoord gewoon op deze mail, dan kijken we mee.","Stuck? Just reply to this email and we will help.","¿No lo consigues? Responde a este correo y te ayudamos."))}`));}
if(type==="subscription_invoice"){
const billerName="Mirah Ventures";const billerKvk="42045867";const billerCity="Amersfoort";const billerEmail="mirahventures@vellu.cc";
const planName=b.plan==="professional"?"Vellu Professional":"Vellu Starter";
const intervalLabel=b.billing_interval==="yearly"?txt(lang,"jaarlijks","yearly","anual"):txt(lang,"maandelijks","monthly","mensual");
const total=parseFloat(b.amount||0);
// Vellu's EIGEN abonnementsfactuur. Een klant buiten het EU-BTW-gebied
// (de Caribische delen van het Koninkrijk, sinds 15-11-2026 ook de VS) krijgt GEEN
// Nederlandse BTW: de plaats van dienst ligt bij de afnemer (art. 6 lid 1 Wet
// OB voor een ondernemer, art. 6h voor een elektronische dienst aan een
// particulier). De BES-eilanden zijn staatsrechtelijk Nederland maar
// EU-rechtelijk LGO, dus de BTW-richtlijn geldt er niet.
//
// vat_rate === null betekent "buiten het toepassingsgebied". Dan komt er geen
// tarief EN geen bedrag op de factuur \u2014 ook geen 0,00, want op grond van
// art. 37 Wet OB wordt elke op een factuur vermelde omzetbelasting
// verschuldigd. Het is ook geen "btw verlegd": verleggen veronderstelt een
// afnemer die de heffing binnen hetzelfde stelsel overneemt, en dat bestaat
// buiten de EU niet.
// Expliciet null = buiten bereik. Ontbreekt het veld helemaal (undefined),
// dan is het een oudere aanroeper en volgen we de oude 21%-berekening.
const btwBuitenBereik = b.vat_rate === null;
const exclVat=btwBuitenBereik?total:(b.amount_excl_vat?parseFloat(b.amount_excl_vat):+(total/1.21).toFixed(2));
const vatAmount=btwBuitenBereik?null:(b.vat_amount?parseFloat(b.vat_amount):+(total-exclVat).toFixed(2));
const geenBtwRegel=btwBuitenBereik?tmNote(txt(lang,
  "Niet belast met Nederlandse btw: de plaats van dienst ligt in het land van de afnemer, en dat valt buiten het btw-gebied van de Europese Unie. Eventuele lokale belasting komt voor rekening van de afnemer.",
  "Not subject to Dutch VAT: the place of supply is the customer's country, which falls outside the VAT territory of the European Union. Any local tax is payable by the customer.",
  "No sujeto al IVA neerland\u00e9s: el lugar de prestaci\u00f3n es el pa\u00eds del cliente, que queda fuera del territorio del IVA de la Uni\u00f3n Europea. Cualquier impuesto local corre por cuenta del cliente.")):"";
const invoiceNum=esc(b.invoice_number||"");const ownerEmail=plainText(b.owner_email);const businessName=esc(b.business_name||ownerEmail);
const periodStart=b.period_start?fmtD(String(b.period_start).slice(0,10),lang):"";const credits=parseInt(b.credits_used||0,10);
// period_end is het einde van de TOEGANG: betaalde periode + referral-dagen
// (mollie-webhook telt ze er in UTC bij op). Op de factuur staat de BETAALDE
// periode als "Periode" en de gratis dagen apart met de einddatum. TTNB
// 05-11-2026: de factuur toonde "5 nov - 1 feb" naast "maandelijks €35" en
// "58 dagen", de app "over 89 dagen"; niemand zag dat het één betaalde maand
// plus 58 gratis dagen was.
const accessEndYmd=b.period_end?String(b.period_end).slice(0,10):"";
const paidEndYmd=b.period_end?(credits>0?new Date(new Date(String(b.period_end)).getTime()-credits*86400000).toISOString().slice(0,10):accessEndYmd):"";
const periodEnd=paidEndYmd?fmtD(paidEndYmd,lang):"";
// Midden in een zin zonder hoofdletter ("tot maandag 1 februari 2027"); in het Engels blijft "Monday".
const accessEndInZin=(()=>{const d=accessEndYmd?fmtD(accessEndYmd,lang):"";return lang==="en"?d:d.charAt(0).toLowerCase()+d.slice(1);})();
const subj=`${txt(lang,"Factuur","Invoice","Factura")} ${invoiceNum} - Vellu`;
// NIEUWE OPMAAK (08-12-2026, Faisal: "do them all"): Team Vellu-opmaak zoals de
// andere abonnementsmails. Alle factuurgegevens blijven staan: nummer, van (met
// KVK, plaats, land, e-mail) en aan, beschrijving, periode, subtotaal, btw, totaal,
// de tegoedregel, de regel over btw buiten de EU en de bedrijfsregel onderaan.
const intervalCap=intervalLabel.charAt(0).toUpperCase()+intervalLabel.slice(1);
const bedragen=(btwBuitenBereik?"":`${tmKV(txt(lang,"Subtotaal","Subtotal","Subtotal"),fP(exclVat))}${tmKV(`${txt(lang,"BTW","VAT","IVA")} 21%`,fP(vatAmount))}`)+tmKV(txt(lang,"Totaal","Total","Total"),fP(total),true);
const rows=[
  [tmIcon("tag"),tmLab(txt(lang,"Beschrijving","Description","Descripción"))+tmVal(esc(planName))+tmSub(intervalCap)],
  periodStart&&periodEnd?[tmIcon("calendar"),tmLab(txt(lang,"Periode","Period","Período"))+tmVal(`${periodStart} - ${periodEnd}`)]:null,
  [tmIcon("receipt"),tmLab(txt(lang,"Bedrag","Amount","Importe"))+bedragen],
  credits>0?[tmIcon("clock"),tmLab(txt(lang,"Referral-tegoed","Referral credit","Crédito de referidos"))+tmVal(txt(lang,`${credits} ${credits===1?"dag":"dagen"} gratis`,`${credits} free ${credits===1?"day":"days"}`,`${credits} ${credits===1?"día":"días"} gratis`))+tmSub(txt(lang,`Je toegang loopt door tot ${accessEndInZin}, zonder extra kosten.`,`Your access continues until ${accessEndInZin} at no extra cost.`,`Tu acceso continúa hasta el ${accessEndInZin} sin coste adicional.`))]:null,
].filter(Boolean);
// Van en aan: regels zonder icoon. Een lang adres mag afbreken.
const partijen=[
  ["",tmLab(txt(lang,"Van","From","De"))+tmVal(billerName)+tmSub(`KVK: ${billerKvk}`)+tmSub(`${billerCity}, ${txt(lang,"Nederland","Netherlands","Países Bajos")}`)+tmSub(billerEmail)],
  ["",tmLab(txt(lang,"Aan","To","Para"))+`<div style="word-break:break-word;overflow-wrap:anywhere;">${tmVal(businessName)}${tmSub(esc(ownerEmail))}</div>`],
];
await send(ownerEmail,plainText(subj),tmMail(`${planName}, ${intervalLabel}: ${fP(total)}`,`${tmHead("hreceipt",txt(lang,"Factuur","Invoice","Factura"),`${txt(lang,"Factuurnummer","Invoice number","Número de factura")} ${invoiceNum}`)}${tmCard(rows)}${tmCard(partijen)}${geenBtwRegel}${tmFoot(txt(lang,"Bedankt dat je Vellu gebruikt!","Thank you for using Vellu!","¡Gracias por usar Vellu!"))}${tmNote(`${billerName} - KVK ${billerKvk} - ${billerCity}`)}`));}
return new Response(JSON.stringify({success:true}),{headers:{...headers,"Content-Type":"application/json"}});
}catch(error){console.error("send-emails error:",error);return new Response(JSON.stringify({error:"email_send_failed"}),{status:500,headers:{...headers,"Content-Type":"application/json"}});}});