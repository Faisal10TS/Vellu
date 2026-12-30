// De login van een teamlid: ander adres, nieuwe link. Een salon paste het adres
// aan en "wachtwoord vergeten" gaf niets, want alleen de teamrij was veranderd.
import { build } from "esbuild";
import { join } from "node:path";
import { open, PROJECT, totdat, wacht } from "./lib.mjs";
import { begin } from "./team.mjs";
import { passwordOk, passwordRefused } from "../src/passwordRule.js";

// ── De server: de echte functie, met een nagemaakte database en Auth ──
let handler; const wereld = {};
const laad = async () => {
  if (handler) return handler;
  const nep = { name: "nep", setup(b) {
    b.onResolve({ filter: /^https:/ }, (a) => ({ path: a.path, namespace: "nep" }));
    b.onLoad({ filter: /.*/, namespace: "nep" }, (a) => ({ contents: /supabase-js/.test(a.path) ? "export const createClient = (...a) => globalThis.__tl.client(...a);" : "export const serve = (f) => { globalThis.__tl.handler = f; };" }));
  } };
  const r = await build({ entryPoints: [join(PROJECT, "supabase/functions/create-staff-account/index.ts")], bundle: true, write: false, format: "esm", platform: "neutral", plugins: [nep], logLevel: "silent" });
  globalThis.Deno = { env: { get: (k) => (k === "SUPABASE_URL" ? "https://db.test" : "sleutel-" + k) } }; globalThis.__tl = { client: (...a) => wereld.client(...a) };
  await import("data:text/javascript;base64," + Buffer.from(r.outputFiles[0].contents).toString("base64")); return (handler = globalThis.__tl.handler);
};
// Eén salon (o1) met één teamlid (m1, login u1). `o` past dat aan. Auth doet na
// wat de echte doet: een bezet adres bij wijzigen is een kale 500.
const maak = (o = {}) => {
  const W = Object.assign(wereld, {
    rijen: [{ id: "m1", owner_id: "o1", name: "Mira", email: "oud@example.test", user_id: "u1", active: true, invite_token_hash: null, invite_expires_at: null, ...o.rij }, ...(o.elders ? [{ id: "m7", owner_id: "o7", name: "Mira", email: "x@example.test", user_id: "u1", active: true }] : []), ...(o.bezetTeam ? [{ id: "m9", owner_id: "o1", name: "Eva", email: o.bezet, user_id: "x9", active: true }] : [])],
    profiles: [{ id: "o1", plan: "professional", account_type: "team", business_name: "Voorbeeld", ...o.salon }, ...(o.profiel ? [{ id: "u1", ...o.profiel }] : [])], staff_invite_usage: [{ owner_id: "o1", day: new Date().toISOString().slice(0, 10), get count() { return wereld.teller; } }], app_admins: o.beheer ? [{ user_id: "u1" }] : [], services: o.eigenSalon ? [{ id: "s", owner_id: "u1" }] : [], appointments: o.eigenAfspraak ? [{ id: "a", owner_id: "u1" }] : [],
    users: { o1: { id: "o1", email: "eigenaar@example.test", last_sign_in_at: "2026-12-01" }, u1: { id: "u1", email: "oud@example.test", last_sign_in_at: null, user_metadata: { staff_invite: true }, ...o.login }, ...(o.bezet ? { x9: { id: "x9", email: o.bezet } } : {}) },
    mails: [], links: [], teller: o.teller || 0, stuk: o.stuk || "", linkFout: o.linkFout || null, keer: 0 });
  if (o.login === null) delete W.users.u1;
  W.rij = W.rijen[0];
  const tabel = (t) => {
    const f = []; let wat = null; const fout = { data: null, error: { message: "stuk" } };
    const doe = () => {
      if (W.stuk === t || (wat && W.stuk === "rij")) return fout;
      const r = (t === "staff_members" ? W.rijen : W[t]).filter((x) => f.every((p) => p(x))); if (wat) r.forEach((x) => Object.assign(x, wat)); return { data: r.map((x) => ({ ...x })), error: null };
    };
    const q = { select: () => q, limit: () => q, update: (x) => ((wat = x), q), eq: (k, v) => (f.push((x) => x[k] === v), q), neq: (k, v) => (f.push((x) => x[k] !== v), q), is: (k, v) => (f.push((x) => (x[k] ?? null) === v), q), maybeSingle: async () => { const r = doe(); return r.error ? r : { data: r.data[0] || null, error: null }; }, then: (ja, nee) => Promise.resolve(doe()).then(ja, nee) }; return q;
  };
  W.client = () => ({ from: tabel, rpc: async (n, x) => (W.stuk === n ? { data: null, error: { message: "stuk" } } : { data: n === "login_id_by_email" ? Object.values(W.users).find((u) => u.email === x.p_email)?.id ?? null : ++W.teller, error: null }), auth: {
    resetPasswordForEmail: async (e, x) => { if (W.linkFout) return { error: W.linkFout }; W.links.push([e, x.redirectTo]); return { error: null }; },
    admin: {
      getUserById: async (id) => { if (id === "u1" && ++W.keer === 2 && o.netIngelogd) W.users.u1.last_sign_in_at = "2026-12-30"; return W.stuk === "auth" ? { data: { user: null }, error: { status: 500, message: "stuk" } } : W.users[id] ? { data: { user: { ...W.users[id] } }, error: null } : { data: { user: null }, error: { status: 404, code: "user_not_found", message: "User not found" } }; },
      updateUserById: async (id, x) => { if (/[;.]$/.test(x.email)) return { error: { status: 400, code: "validation_failed", message: "Unable to validate email address: invalid format" } }; if (Object.values(W.users).some((u) => u.id !== id && u.email === x.email)) return { error: { status: 500, code: "unexpected_failure", message: "Error updating user" } }; W.users[id].email = x.email; return { error: null }; },
      deleteUser: async (id) => { if (W.stuk === "wissen") return { error: { status: 500, message: "stuk" } }; delete W.users[id]; return { error: null }; } } } });
  return W;
};
let ip = 0;
const vraag = async (wat, wie = "o1") => {
  const f = await laad(), echt = globalThis.fetch, stil = console.error; console.error = () => {};
  globalThis.fetch = async (u, x) => {
    if (/\/auth\/v1\/user$/.test(u)) return new Response(JSON.stringify({ id: wie }), { status: wie ? 200 : 401 });
    wereld.mails.push(JSON.parse(x.body)); return new Response("{}", { status: 200 });
  };
  try { const r = await f(new Request("https://db.test/f", { method: "POST", headers: { authorization: "Bearer t", "x-real-ip": "ip" + ++ip }, body: JSON.stringify({ staff_id: "m1", lang: "nl", ...wat }) })); return { st: r.status, ...(await r.json()) }; } finally { globalThis.fetch = echt; console.error = stil; }
};
const gebruikt = { last_sign_in_at: "2026-12-20" }, naar = (email) => ({ action: "change_login", email }), opnieuw = { action: "resend_login" };
const klopt = (W, o) => Object.entries(o).every(([k, v]) => (W.rij[k] ?? null) === v);

const FN = "create-staff-account";
const taal = (o) => async (t) => {
  const en = o.taal === "en", w = (nl, e) => (en ? e : nl), h = await begin(t, o), p = h.p, S = h.S, vragen = () => (S.functies || []).filter((x) => x.naam === FN).map((x) => x.wat);
  const blok = () => p.evaluate(() => document.querySelector("[data-staff-login]")?.innerText.replace(/\s+/g, " ") || ""), rij = () => p.evaluate(() => document.querySelector("[data-staff-row=m1]").innerText.replace(/\s+/g, " "));
  const past = () => p.$eval("[data-staff-login]", (e) => [e, ...e.querySelectorAll("button")].every((x) => { const r = x.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && x.scrollWidth <= x.clientWidth + 1; }));
  // Haar login is al gebruikt: zelfde account, ander adres.
  S.antwoord = { [FN]: (b) => [200, { success: true, kind: b.action === "change_login" ? "changed" : "link_sent", email: b.email || "nieuw@example.test", changed: false }] };
  await h.bewerk(); t.goed("mail haar een nieuwe link, met een knop", new RegExp(w("Mail haar dan een nieuwe link.*Nieuwe link mailen", "Send her a new link.*Send new link"), "i").test(await blok()) && (await past()), await blok());
  await h.vul("een0@example.test", "mira@gmial.com"); await wacht(900); t.goed("tikfout in het adres: bedoelde je?", await p.evaluate(() => /mira@gmail\.com/.test(document.querySelector("[data-email-typo]")?.innerText || ""))); if (await p.$("[data-email-typo-fix]")) await h.klik("[data-email-typo-fix]"); await wacht(200);
  await h.vul("mira@gmail.com", "Nieuw@Example.test"); t.goed("ander adres: zegt wat er gebeurt, geen knop", new RegExp(w("Na Opslaan is dit het adres", "After saving, this is the address")).test(await blok()) && !(await p.$("[data-staff-login-mail]")), await blok());
  await h.opslaan(); const v = vragen(); t.goed("opslaan verandert ook haar login", v.length === 1 && v[0].action === "change_login" && v[0].staff_id === "m1" && v[0].email === "nieuw@example.test", JSON.stringify(v));
  t.goed("en zegt het", new RegExp(w("Stylist Een logt nu in met nieuw@example\\.test", "Stylist Een now signs in with nieuw@example\\.test")).test(await h.melding()), await h.melding()); t.goed("rij opgeslagen, nog gekoppeld", h.leden().length === 1 && h.leden()[0].wat.email === "nieuw@example.test" && new RegExp(w("Gekoppeld", "Linked"), "i").test(await rij()), await rij());
  await h.bewerk(); await h.klik("[data-staff-login-mail]"); await wacht(500); t.goed("nieuwe link mailen", vragen().length === 2 && vragen()[1].action === "resend_login" && !vragen()[1].to && new RegExp(w("Link verstuurd naar nieuw@example\\.test", "Link sent to nieuw@example\\.test")).test(await h.melding()), await h.melding());
  // Ze logt in met een ander adres dan hier staat: eerst kiezen, niets stil.
  S.antwoord[FN] = (b) => (b.to ? [200, { success: true, kind: "link_sent", email: b.to === "row" ? "nieuw@example.test" : "eigen.adres.van.mira@example.test", changed: b.to === "row" }] : [409, { error: "other_address", login: "eigen.adres.van.mira@example.test" }]);
  await h.klik("[data-staff-login-mail]"); await wacht(500); t.goed("ander login-adres: zegt welk, met twee keuzes", new RegExp(w("Ze logt nu in met eigen\\.adres\\.van\\.mira@example\\.test", "She currently signs in with eigen\\.adres\\.van\\.mira@example\\.test")).test(await blok()) && (await p.$$("[data-staff-login-mail]")).length === 2 && (await past()), await blok());
  const goed = S.antwoord[FN]; S.antwoord[FN] = (b) => (b.to ? [429, { error: "too_soon", changed: true, email: "nieuw@example.test" }] : goed(b)); await h.klik("[data-staff-login-mail=row]"); await wacht(500); t.goed("adres verzet maar nog geen mail: zegt allebei", new RegExp(w("logt nu in met nieuw@example\\.test\\. De link kon nog niet weg", "now signs in with nieuw@example\\.test\\. The link couldn't be sent yet")).test(await h.melding()), await h.melding());
  S.antwoord[FN] = goed; await h.klik("[data-staff-login-mail]"); await wacht(500); await h.klik("[data-staff-login-mail=row]"); await wacht(500); t.goed("naar het adres hierboven: daar logt ze voortaan mee in", vragen().at(-1).to === "row" && new RegExp(w("logt nu in met nieuw@example\\.test\\. We hebben haar een link gemaild", "now signs in with nieuw@example\\.test\\. We've e-mailed her a link")).test(await h.melding()) && (await p.$$("[data-staff-login-mail]")).length === 1, await h.melding());
  await h.klik("[data-staff-login-mail]"); await wacht(500); await h.klik("[data-staff-login-mail=login]"); await wacht(500); t.goed("of naar haar eigen login-adres", vragen().at(-1).to === "login" && /(naar|to) eigen\.adres\.van\.mira@example\.test/.test(await h.melding()), await h.melding());
  // Nog nooit gebruikt: een uitnodiging in plaats van de login.
  S.antwoord[FN] = (b) => [200, b.action === "invite" ? { success: true } : { success: true, kind: "unlinked", email: "nieuw@example.test" }]; const voor = vragen().length;
  await h.klik("[data-staff-login-mail]"); await wacht(700); t.goed("nooit gebruikt: gewone uitnodiging", vragen().length === voor + 2 && vragen().at(-1).action === "invite" && new RegExp(w("Uitnodiging verstuurd naar nieuw@example\\.test", "Invitation sent to nieuw@example\\.test")).test(await h.melding()), await h.melding());
  await h.klik("[data-staff-cancel]"); await wacht(400); t.goed("ze staat nu op uitgenodigd, en opnieuw mailen kan", new RegExp(w("Uitgenodigd.*Opnieuw mailen", "Invited.*Send again"), "i").test(await rij()), await rij()); await h.dicht();
};
// Een wachtwoord kiezen: de regel staat er vóór de eerste poging.
const regel = (p) => p.evaluate(() => document.querySelector("[data-password-rule]")?.innerText || "");

export const delen = {
  "teamlogin op de server: nooit gebruikt": { chrome: false, doe: async (t) => {
    let W = maak(), r = await vraag(naar(" Nieuw@Example.test "));
    t.goed("ander adres: login weg, rij los met het nieuwe adres", r.st === 200 && r.kind === "unlinked" && r.email === "nieuw@example.test" && klopt(W, { user_id: null, email: "nieuw@example.test" }) && !W.users.u1 && W.mails.length + W.links.length === 0, JSON.stringify(r));
    r = await vraag({ action: "invite" }); t.goed("daarna de gewone uitnodiging, naar het nieuwe adres", r.success && W.mails[0].type === "staff_invite" && W.mails[0].booking.client_email === "nieuw@example.test" && /^[0-9a-f]{64}$/.test(W.rij.invite_token_hash) && !W.mails[0].booking.invite_url.includes(W.rij.invite_token_hash));
    W = maak(); r = await vraag(opnieuw); t.goed("zelfde adres opnieuw: ook", r.kind === "unlinked" && r.email === "oud@example.test" && !W.users.u1);
    W = maak({ rij: { email: "nieuw@example.test" } }); r = await vraag(opnieuw); t.goed("adres al eerder aangepast: naar het nieuwe", r.kind === "unlinked" && r.email === "nieuw@example.test");
    W = maak({ rij: { email: null } }); r = await vraag(opnieuw); t.goed("geen adres in het team: haar login-adres", r.kind === "unlinked" && W.rij.email === "oud@example.test");
    for (const [n, o] of [["verwijderen lukt niet", { stuk: "wissen" }], ["ze logt net op dat moment in", { netIngelogd: true }]]) { W = maak(o); r = await vraag(naar("nieuw@example.test")); t.goed(n + ": alles weer zoals het was", r.st === 500 && klopt(W, { user_id: "u1", email: "oud@example.test" }) && !!W.users.u1, JSON.stringify(r)); }
    W = maak({ login: null }); r = await vraag(opnieuw); t.goed("login bestaat niet meer: losgekoppeld", r.error === "not_linked" && W.rij.user_id === null);
    W = maak(); r = await vraag(naar("eigenaar@example.test")); t.goed("adres van de eigenaar kan niet", r.error === "email_taken" && klopt(W, { user_id: "u1", email: "oud@example.test" }) && !!W.users.u1);
    W = maak({ bezet: "nieuw@example.test", bezetTeam: true }); r = await vraag(naar("nieuw@example.test")); t.goed("adres van een collega: ze houdt haar login", r.error === "email_taken" && klopt(W, { user_id: "u1", email: "oud@example.test" }) && !!W.users.u1, JSON.stringify(r));
    W = maak({ bezet: "nieuw@example.test" }); t.goed("adres met een los account: daar kan ze de uitnodiging mee openen", (await vraag(naar("nieuw@example.test"))).kind === "unlinked");
    W = maak({ teller: 20 }); t.goed("vandaag al te veel uitnodigingen: ze houdt haar login", (await vraag(opnieuw)).error === "too_many_invites" && klopt(W, { user_id: "u1" }) && !!W.users.u1);
    // Kan de app haar daarna niet uitnodigen, of is het account niet voor een team
    // gemaakt, dan houdt ze haar login.
    for (const [n, o] of [["Starter", { salon: { plan: "starter" } }], ["geen teamsalon", { salon: { account_type: "joint" } }], ["inactief", { rij: { active: false } }], ["gewoon account", { login: { user_metadata: {} } }], ["met een leeg eigen profiel", { profiel: {} }]]) { W = maak(o); r = await vraag(naar("nieuw@example.test")); t.goed(n + ": alleen het adres, ze houdt haar login", r.kind === "changed" && W.users.u1?.email === "nieuw@example.test" && klopt(W, { user_id: "u1", email: "nieuw@example.test" }) && W.mails.length === 0, JSON.stringify(r)); }
    W = maak({ salon: { plan: "starter" } }); r = await vraag(opnieuw); t.goed("Starter: link voor de login die ze heeft", r.kind === "link_sent" && W.links[0][0] === "oud@example.test" && W.rij.user_id === "u1");
  } },

  "teamlogin op de server: al in gebruik": { chrome: false, doe: async (t) => {
    let W = maak({ login: gebruikt }), r = await vraag(naar("nieuw@example.test"));
    t.goed("ander adres: zelfde account, geen mail", r.kind === "changed" && W.users.u1.email === "nieuw@example.test" && klopt(W, { user_id: "u1", email: "nieuw@example.test" }) && W.mails.length + W.links.length === 0, JSON.stringify(r));
    W = maak({ login: gebruikt }); r = await vraag(opnieuw); t.goed("nieuwe link naar haar login-adres", r.kind === "link_sent" && r.changed === false && W.links.length === 1 && W.links[0][0] === "oud@example.test" && W.links[0][1] === "https://www.vellu.cc/owner" && W.rij.user_id === "u1");
    const uitDePas = { login: gebruikt, rij: { email: "nieuw@example.test" } }; W = maak(uitDePas); r = await vraag(opnieuw); t.goed("ander adres in het team: eerst vragen, niets doen", r.st === 409 && r.error === "other_address" && r.login === "oud@example.test" && W.links.length === 0 && W.users.u1.email === "oud@example.test" && W.teller === 0);
    W = maak(uitDePas); r = await vraag({ ...opnieuw, to: "login" }); t.goed("naar haar login-adres: niets verandert", r.email === "oud@example.test" && W.links[0][0] === "oud@example.test" && W.rij.email === "nieuw@example.test" && W.users.u1.email === "oud@example.test");
    W = maak(uitDePas); r = await vraag({ ...opnieuw, to: "row" }); t.goed("naar het adres in het team: dat wordt haar login", r.changed === true && W.links[0][0] === "nieuw@example.test" && W.users.u1.email === "nieuw@example.test"); W = maak({ ...uitDePas, bezet: "nieuw@example.test" }); t.goed("is dat bezet: zeggen, niets doen", (await vraag({ ...opnieuw, to: "row" })).error === "email_taken" && W.links.length === 0);
    W = maak({ login: gebruikt, rij: { email: null } }); r = await vraag(opnieuw); t.goed("geen adres in het team: naar haar login-adres", r.kind === "link_sent" && r.email === "oud@example.test" && W.rij.email === null);
    W = maak({ login: gebruikt, rij: { email: "typfout@example.test" } }); r = await vraag(naar("oud@example.test")); t.goed("terug naar haar eigen login-adres: niets aan de login", r.kind === "same" && W.rij.email === "oud@example.test" && W.teller === 0);
    W = maak({ login: gebruikt, bezet: "nieuw@example.test" }); r = await vraag(naar("nieuw@example.test")); t.goed("adres van een ander: geweigerd, niets veranderd", r.st === 409 && r.error === "email_taken" && klopt(W, { email: "oud@example.test", user_id: "u1" }) && W.users.u1.email === "oud@example.test");
    W = maak({ login: gebruikt, stuk: "rij" }); r = await vraag(naar("nieuw@example.test")); t.goed("rij lukt niet: login weer terug", r.st === 500 && W.users.u1.email === "oud@example.test", JSON.stringify(r));
    for (const [status, fout] of [[429, "too_soon"], [500, "mail_failed"]]) { W = maak({ ...uitDePas, linkFout: { status } }); r = await vraag({ ...opnieuw, to: "row" }); t.goed("adres verzet maar geen mail (" + status + "): dat staat erbij", r.error === fout && r.changed === true && r.email === "nieuw@example.test" && W.users.u1.email === "nieuw@example.test", JSON.stringify(r)); }
    W = maak({ login: gebruikt }); r = await vraag(naar("mira@example.test;")); t.goed("Auth keurt het adres af: zegt dat het adres niet klopt", r.error === "invalid_email" && klopt(W, { email: "oud@example.test" }), JSON.stringify(r));
    W = maak({ login: gebruikt, linkFout: { status: 429 } }); t.goed("te snel achter elkaar", (await vraag(opnieuw)).error === "too_soon");
  } },

  "teamlogin op de server: wie mag wat": { chrome: false, doe: async (t) => {
    const gelijk = (W) => klopt(W, { user_id: "u1", email: "oud@example.test" }) && W.users.u1?.email === "oud@example.test" && W.mails.length + W.links.length === 0;
    for (const actie of [naar("nieuw@example.test"), opnieuw]) {
      for (const login of [{}, gebruikt]) { let W = maak({ login }); t.goed("een andere salon niet", (await vraag(actie, "o2")).st === 403 && gelijk(W)); W = maak({ login }); t.goed("het teamlid zelf niet", (await vraag(actie, "u1")).st === 403 && gelijk(W)); W = maak({ login }); t.goed("zonder inlog niet", (await vraag(actie, null)).st === 401 && gelijk(W)); }
      const W = maak({ login: gebruikt, teller: 20 }); t.goed("niet eindeloos", (await vraag(actie)).error === "too_many_invites" && gelijk(W));
      // Weten we niet zeker van wie het account is, dan niets doen.
      for (const stuk of ["app_admins", "services", "appointments", "profiles", "auth"]) for (const login of [{}, gebruikt]) { const X = maak({ login, stuk }); t.goed("opzoeken mislukt (" + stuk + "): niets doen", (await vraag(actie)).error === "lookup_failed" && gelijk(X)); }
    }
    // Het account is (ook) van iemand anders: haar login-adres blijft van haar.
    for (const [n, o] of [["eigen salon", { profiel: {}, eigenSalon: true }], ["eigen salon met afspraken", { profiel: {}, eigenAfspraak: true }], ["net begonnen salon in proef, nog zonder diensten", { profiel: { trial_used: true } }], ["salon met een abonnement", { profiel: { plan: "starter" } }], ["salon bij Mollie", { profiel: { mollie_customer_id: "cst_1" } }], ["beheerder van Vellu", { beheer: true }], ["ook bij een andere salon", { elders: true }]]) for (const login of [{}, gebruikt]) {
      let W = maak({ ...o, login }), r = await vraag(naar("nieuw@example.test")); t.goed(n + ": alleen het adres in het team", r.kind === "contact" && W.users.u1?.email === "oud@example.test" && klopt(W, { user_id: "u1", email: "nieuw@example.test" }), JSON.stringify(r));
      for (const to of [undefined, "row", "login"]) { r = await vraag({ ...opnieuw, to }); t.goed(n + ": link alleen naar haar eigen adres, zonder te zeggen welk", r.kind === "link_sent" && r.email === null && !JSON.stringify(r).includes("oud@") && W.links.at(-1)[0] === "oud@example.test" && W.users.u1?.email === "oud@example.test" && W.rij.user_id === "u1", JSON.stringify(r)); }
    }
    let W = maak({ login: gebruikt, profiel: {} }); t.goed("een leeg eigen profiel is geen salon", (await vraag(naar("nieuw@example.test"))).kind === "changed" && W.users.u1.email === "nieuw@example.test");
    W = maak({ rij: { user_id: "o1" } }); t.goed("eigen rij van de eigenaar niet", (await vraag(naar("nieuw@example.test"))).error === "own_row"); W = maak({ rij: { user_id: null } }); t.goed("zonder login: gewone uitnodiging", (await vraag(opnieuw)).error === "not_linked");
    W = maak({ login: gebruikt, rij: { active: false } }); t.goed("inactief: geen link", (await vraag(opnieuw)).error === "not_invitable" && gelijk(W)); W = maak(); t.goed("ongeldig adres", (await vraag(naar("nee"))).error === "invalid_email" && gelijk(W));
    t.goed("gewone uitnodiging niet bij een login", (await vraag({ action: "invite" })).error === "not_invitable" && gelijk(W));
  } },

  "wachtwoordregel": { doe: async (t) => {
    t.goed("letter en cijfer, minstens 6", passwordOk("salon1") && passwordOk("SALON1") && passwordOk("1a!?-_") && !passwordOk("salon") && !passwordOk("salonsalon") && !passwordOk("123456") && !passwordOk("a1") && !passwordOk("") && !passwordOk(undefined));
    const zwak = (x) => /te makkelijk te raden/.test(passwordRefused(x, "nl") || ""); t.goed("weigering van Auth herkend", zwak({ message: "Password should contain at least one character of each: abc" }) && zwak({ code: "weak_password" }) && zwak("Password should be at least 6 characters.") && !passwordRefused({ message: "Invalid login credentials" }, "nl") && !passwordRefused(null, "nl"));
    t.goed("zelfde wachtwoord is niet zwak", /al je wachtwoord/.test(passwordRefused({ code: "same_password", message: "New password should be different from the old password." }, "nl")) && /already your password/.test(passwordRefused("New password should be different from the old password.", "en")));
    for (const [apparaat, taal, zin] of [["laptop", "nl", /Minimaal 6 tekens, met een letter en een cijfer/], ["iphone", "es", /Mínimo 6 caracteres, con una letra y un número/]]) {
      const h = await open(t, { scherm: "los", apparaat, taal, adres: "/owner?invite=" + "a".repeat(64), ingelogd: false }), p = h.p; await totdat(() => p.$("input[name=password]"), 8000);
      t.goed(`aanmelden via de uitnodiging, ${taal}: de regel staat er meteen`, zin.test(await regel(p)), await regel(p)); await h.dicht();
      const n = await open(t, { scherm: "herstel", apparaat, taal, adres: "/owner?x=1#type=recovery" }); await totdat(() => n.p.$("input[name=new-password]"), 8000);
      t.goed(`nieuw wachtwoord instellen, ${taal}: de regel staat er meteen`, zin.test(await regel(n.p)), await regel(n.p));
      const kies = async (s) => { for (const v of ["new-password", "new-password-repeat"]) { await n.p.$eval(`input[name=${v}]`, (e) => e.select()); await n.p.type(`input[name=${v}]`, s); } await n.p.keyboard.press("Enter"); await wacht(500); return n.p.evaluate(() => document.querySelector("form").innerText); };
      const een = await kies("mirasalon"); t.goed(`zonder cijfer, ${taal}: gezegd, en maar één keer`, een.split(taal === "nl" ? "met een letter en een cijfer" : "con una letra y un número").length === 2, een); await n.dicht();
    }
  } },

  "teamlogin aanpassen op de laptop": { doe: taal({ apparaat: "laptop" }) },
  "teamlogin aanpassen op de telefoon": { doe: taal({ apparaat: "iphone", taal: "en" }) },

  "teamlogin: als het niet lukt": { doe: async (t) => {
    const h = await begin(t), p = h.p, S = h.S, keer = (a) => (S.functies || []).filter((x) => x.naam === FN && x.wat.action === a).length; let geef = [409, { error: "email_taken" }]; S.antwoord = { [FN]: (b) => (b.action === "invite" ? [200, { success: true }] : geef) };
    await h.bewerk(); await h.vul("een0@example.test", "bezet@example.test"); await h.opslaan(); t.goed("adres bezet: melding, niets opgeslagen", /al in gebruik/.test(await h.melding()) && h.leden().length === 0 && (await h.formulier()) && /Niet opgeslagen/.test(await h.balk()), await h.melding());
    geef = [500, {}]; await h.opslaan(); t.goed("onbekende fout: zegt dat er niets is opgeslagen", /Niet opgeslagen: haar login kon niet worden aangepast/.test(await h.melding()) && h.leden().length === 0, await h.melding());
    // Login lukt, daarna de diensten niet: bij opnieuw opslaan niet nog een keer.
    geef = [200, { success: true, kind: "changed", email: "nieuw@example.test" }]; await h.vul("bezet@example.test", "nieuw@example.test"); await h.vul("Nagels", "Wimpers"); S.weiger = "staff_services"; const voor = keer("change_login"); await h.opslaan(); t.goed("diensten mislukt: formulier blijft open, en ze weet van het adres", (await h.formulier()) && keer("change_login") === voor + 1 && /logt nu in met nieuw@example\.test/.test(await h.melding()), await h.melding());
    S.weiger = null; await h.opslaan(); t.goed("opnieuw opslaan: login niet nog een keer", !(await h.formulier()) && keer("change_login") === voor + 1 && keer("invite") === 0);
    // Op een ander apparaat al losgekoppeld: dan de gewone uitnodiging.
    geef = [409, { error: "not_linked" }]; await h.bewerk(1); await h.vul("een1@example.test", "twee@example.test"); await h.opslaan(); await wacht(400);
    t.goed("intussen losgekoppeld: opgeslagen en uitgenodigd", keer("invite") === 1 && h.leden().at(-1).wat.email === "twee@example.test" && /Uitnodiging verstuurd naar twee@example\.test/.test(await h.melding()), await h.melding());
    t.goed("en ze staat op uitgenodigd", await totdat(() => p.evaluate(() => /Uitgenodigd/i.test(document.querySelector("[data-staff-row=m2]").innerText)), 3000));
    // Ze heeft intussen zelf haar login gemaakt; dit scherm weet dat nog niet.
    S.team[1].user_id = "u9"; geef = [200, { success: true, kind: "changed", email: "drie@example.test" }]; const c = keer("change_login"); await h.bewerk(1); await h.vul("twee@example.test", "drie@example.test"); await h.opslaan(); await wacht(400);
    t.goed("intussen zelf ingelogd: ook haar login verandert", keer("change_login") === c + 1 && keer("invite") === 1 && /logt nu in met drie@example\.test/.test(await h.melding()), await h.melding());
    t.goed("en ze staat op gekoppeld", await p.evaluate(() => /Gekoppeld/i.test(document.querySelector("[data-staff-row=m2]").innerText)));
    // Weggaan terwijl Opslaan nog wacht op de server.
    S.traag = 2500; S.traagBij = FN; geef = [200, { success: true, kind: "changed", email: "vier@example.test" }]; await h.bewerk(1); await h.vul("drie@example.test", "vier@example.test"); const n = h.leden().length; await h.klik("[data-settings-save]"); await wacht(300); await h.nav("agenda"); await wacht(300);
    t.goed("weggaan tijdens opslaan: niet meer weg te gooien", await p.evaluate(() => { const k = document.querySelector("[data-unsaved-discard]"); return !!k && k.disabled; }), await h.vraag()); t.goed("en daarna gaat hij vanzelf door", (await totdat(async () => !(await h.vraag()) && !(await p.$("[data-tour=settings-tabs]")), 6000)) && h.leden().length === n + 1); S.traag = null; await h.naarTeam();
    // Tikfout bij "maak een login aan": daar begon het mee.
    S.team[0].user_id = null; geef = [409, { error: "not_linked" }]; await h.bewerk(); await h.vul("nieuw@example.test", "vijf@example.test"); await h.opslaan(); await wacht(400); await h.bewerk(); await p.evaluate(() => { const e = [...document.querySelectorAll("input[type=email]")].filter((x) => x.offsetParent).at(-1); e.focus(); e.select(); }); await p.keyboard.type("mira@gmial.com"); await wacht(1000);
    t.goed("login aanmaken met een tikfout: bedoelde je?", await p.evaluate(() => /mira@gmail\.com/.test(document.querySelector("[data-email-typo]")?.innerText || ""))); await h.klik("[data-staff-cancel]"); await wacht(400);
    // Alleen iets anders veranderd: niets met de login.
    const tel = (S.functies || []).filter((x) => x.naam === FN).length; await h.bewerk(1); await h.vul("Stylist Twee", "Stylist Drie"); await h.opslaan(); t.goed("alleen de naam: login en adres niet aangeraakt", (S.functies || []).filter((x) => x.naam === FN).length === tel && h.leden().at(-1).wat.name === "Stylist Drie" && !("email" in h.leden().at(-1).wat));
    await h.dicht();
  } },

  "teamlogin: weggaan terwijl er nog wordt opgeslagen": { doe: async (t) => {
    const h = await begin(t), p = h.p, S = h.S, instellingen = () => p.$("[data-tour=settings-tabs]").then(Boolean), knop = (s) => p.evaluate((s) => { const k = document.querySelector(s); return k ? !k.disabled : null; }, s), keer = (a) => (S.functies || []).filter((x) => x.naam === FN && x.wat.action === a).length;
    S.antwoord = { [FN]: (b) => [200, { success: true, kind: "changed", email: b.email }] }; S.traag = 2500; S.traagBij = FN;
    // Tijdens Opslaan nog iets anders aangepast: dan niet stil doorgaan.
    await h.bewerk(); await h.vul("een0@example.test", "nieuw@example.test"); await h.klik("[data-settings-save]"); await wacht(200); t.goed("haar formulier is even niet aan te passen", await p.evaluate(() => !!document.querySelector("[data-staff-login]").closest("[inert]")));
    await h.tab("Salon"); await h.vul("Voorbeeldsalon", "Voorbeeldsalon 2"); await h.nav("agenda"); t.goed("de vraag staat er, nog bezig", (await knop("[data-unsaved-save]")) === false, await h.vraag());
    t.goed("daarna blijft de vraag staan, met werkende knoppen", (await totdat(async () => (await knop("[data-unsaved-save]")) === true, 6000)) && h.leden().length === 1 && h.salon().length === 0 && (await instellingen()), await h.vraag());
    await h.klik("[data-unsaved-save]"); await wacht(900); t.goed("opslaan: ook dat is bewaard, en hij gaat door", h.salon().length === 1 && h.salon()[0].wat.business_name === "Voorbeeldsalon 2" && !(await instellingen()));
    // Via "Eerst opslaan?" bij een ander teamlid.
    await h.naarTeam(); await h.bewerk(); await h.vul("nieuw@example.test", "weer@example.test"); await h.bewerk(); await h.dialoog("Opslaan"); await h.nav("agenda"); t.goed("via een ander teamlid: gaat ook vanzelf door", (await totdat(async () => !(await instellingen()) && !(await h.vraag()), 6000)) && h.leden().length === 2, await h.vraag());
    // Mislukt het opslaan, dan blijven.
    S.antwoord[FN] = () => [409, { error: "email_taken" }]; await h.naarTeam(); await h.bewerk(); await h.vul("weer@example.test", "bezet@example.test"); await h.klik("[data-settings-save]"); await wacht(200); await h.nav("agenda"); t.goed("mislukt: blijven, met de melding en haar formulier", (await totdat(async () => !(await h.vraag()), 6000)) && (await instellingen()) && (await h.formulier()) && /al in gebruik/.test(await h.melding()) && h.leden().length === 2, await h.melding());
    // Formulier al dicht als het antwoord komt: dan een melding.
    S.antwoord[FN] = () => [409, { error: "other_address", login: "anders@example.test" }]; await h.vul("bezet@example.test", "weer@example.test"); await h.klik("[data-staff-login-mail]"); await h.klik("[data-staff-cancel]"); t.goed("formulier dicht voor het antwoord: zegt dat er niets is verstuurd", await totdat(async () => /Nog niet verstuurd: Stylist Een logt in met een ander adres/.test(await h.melding()), 5000), await h.melding());
    // Uitloggen vlak na Opslaan: eerst de uitnodiging de deur uit.
    S.antwoord[FN] = (b) => [200, b.action === "invite" ? { success: true } : { success: true, kind: "unlinked", email: b.email }]; await h.bewerk(); await h.vul("weer@example.test", "laatste@example.test"); await h.klik("[data-settings-save]"); await wacht(200); await h.druk("Uitloggen");
    t.goed("uitnodiging gaat weg", await totdat(() => keer("invite") === 1, 6000)); await wacht(900); t.goed("en zolang blijft ze ingelogd", !!(await p.$("[data-tour=nav-agenda]"))); t.goed("daarna uitgelogd", await totdat(async () => !(await p.$("[data-tour=nav-agenda]")), 6000)); await h.dicht();
  } },
};
