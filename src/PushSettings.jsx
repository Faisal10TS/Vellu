// PushSettings — de inhoud van de regel "Meldingen op je telefoon" in
// Instellingen → Meldingen & agenda. Geen eigen kaart, titel of uitleg: de
// SetRow eromheen (OwnerApp.jsx) toont label en hint; dit is alleen de status
// en de knoppen. De prop SL wordt niet meer gebruikt (mag nog meegegeven worden).
//
// Web push via de service worker (public/sw.js) en de VAPID-sleutel uit
// shared.jsx. Eén abonnement per apparaat/browser; de rij staat in
// push_subscriptions (RLS: alleen eigen rijen) en wordt gebruikt door de edge
// function send-push-notification, die book-appointment/cancel-appointment
// aanroepen.
//
// Platformregels die hier het verschil maken:
//  - iPhone/iPad: push bestaat alleen in een PWA die op het beginscherm staat
//    (iOS 16.4+). In Safari-zelf ontbreekt PushManager → we tonen de
//    installatie-uitleg in plaats van een knop die niets doet.
//  - Android/desktop Chrome, Firefox, Edge: werkt direct in de browser.
//  - Abonnementen verlopen (OS-herinstallatie, browserdata gewist): de edge
//    function ruimt 404/410 zelf op; deze kaart toont de browser-status en
//    zet de DB-rij desnoods opnieuw (upsert op endpoint).
import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase.js";
import { VAPID_PUBLIC_KEY, onAccentInk, selRing } from "./shared.jsx";

function urlBase64ToUint8Array(base64) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function deviceLabel() {
  const ua = navigator.userAgent || "";
  const os = /iphone|ipad|ipod/i.test(ua) ? "iPhone" : /android/i.test(ua) ? "Android" : /windows/i.test(ua) ? "Windows" : /mac os/i.test(ua) ? "Mac" : "Apparaat";
  const br = /edg\//i.test(ua) ? "Edge" : /chrome|crios/i.test(ua) ? "Chrome" : /firefox|fxios/i.test(ua) ? "Firefox" : /safari/i.test(ua) ? "Safari" : "Browser";
  return `${os} · ${br}`;
}

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent || "");
const isStandalone = () => (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
const pushSupported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

// onState: krijgt elke verandering van de stand te horen (startlijst, 01-01-2027).
export default function PushSettingsCard({ userId, t, accent, c, toast, onState }) {
  const [state, setState] = useState("loading"); // loading | unsupported | ios-install | denied | off | on
  const tell = useRef(onState);
  useEffect(() => { tell.current = onState; });
  useEffect(() => { tell.current?.(state); }, [state]);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(null);
  const [endpoint, setEndpoint] = useState(null);
  // Het abonnement in deze browser hoort (nog) bij een ánder account: dan
  // staat de kaart op "uit", en zegt "Aanzetten" dat oude abonnement eerst op.
  const [foreignSub, setForeignSub] = useState(false);

  const refreshCount = async () => {
    if (!userId) return;
    const { count: n } = await supabase.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", userId);
    setCount(typeof n === "number" ? n : null);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!pushSupported()) { setState(isIOS() && !isStandalone() ? "ios-install" : "unsupported"); return; }
      if (Notification.permission === "denied") { setState("denied"); return; }
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (cancelled) return;
        if (sub) {
          const j = sub.toJSON();
          // Rij zeker stellen (bijv. na een DB-opruiming) — onschuldig als hij al bestaat.
          await supabase.from("push_subscriptions").upsert(
            { user_id: userId, endpoint: j.endpoint, p256dh_key: j.keys?.p256dh, auth_key: j.keys?.auth, device_label: deviceLabel(), last_used_at: null },
            { onConflict: "endpoint", ignoreDuplicates: true },
          );
          // Is het endpoint ook echt van DIT account? Een eerdere gebruiker op
          // dit apparaat die niet netjes uitlogde, houdt de rij (de upsert
          // hierboven slaat een bestaande rij over); dan gaan de pushes nog
          // naar die ander en is "aan" voor deze gebruiker onwaar (O8-21).
          // RLS laat alleen eigen rijen zien, dus geen rij = niet van ons.
          // Lukt de controle zelf niet (netwerk), dan het oude gedrag: "aan".
          const { data: mine, error: mineErr } = await supabase.from("push_subscriptions").select("id").eq("endpoint", j.endpoint).eq("user_id", userId).limit(1);
          if (cancelled) return;
          if (mineErr || (mine && mine.length > 0)) {
            setEndpoint(j.endpoint);
            setForeignSub(false);
            setState("on");
          } else {
            setForeignSub(true);
            setState("off");
          }
        } else {
          setState("off");
        }
      } catch { setState("off"); }
      refreshCount();
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const enable = async () => {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "denied" : "off"); return; }
      const reg = await navigator.serviceWorker.ready;
      // Abonnement van een ander account op dit apparaat eerst opzeggen:
      // subscribe() gaf anders hetzelfde endpoint terug, en die rij kunnen we
      // niet overnemen (RLS), dus de pushes bleven naar de ander gaan.
      if (foreignSub) {
        const old = await reg.pushManager.getSubscription();
        if (old) await old.unsubscribe().catch(() => {});
        setForeignSub(false);
      }
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) });
      const j = sub.toJSON();
      const { error } = await supabase.from("push_subscriptions").upsert(
        { user_id: userId, endpoint: j.endpoint, p256dh_key: j.keys?.p256dh, auth_key: j.keys?.auth, device_label: deviceLabel() },
        { onConflict: "endpoint" },
      );
      if (error) throw error;
      setEndpoint(j.endpoint);
      setState("on");
      refreshCount();
    } catch (e) {
      console.error("push enable failed:", e);
      toast?.show?.(t.somethingWrong || "Er ging iets mis", "error");
    } finally { setBusy(false); }
  };

  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      const ep = sub?.endpoint || endpoint;
      if (sub) await sub.unsubscribe();
      if (ep) await supabase.from("push_subscriptions").delete().eq("endpoint", ep);
      setEndpoint(null);
      setState("off");
      refreshCount();
    } catch (e) {
      console.error("push disable failed:", e);
      toast?.show?.(t.somethingWrong || "Er ging iets mis", "error");
    } finally { setBusy(false); }
  };

  const sendTest = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-push-notification", {
        body: { user_id: userId, title: "Vellu", body: t.pushTestSent, url: "/owner", tag: "vellu-test" },
      });
      if (error || data?.error) throw (error || new Error(data.error));
      toast?.show?.(t.pushTestSent, "success");
    } catch (e) {
      console.error("push test failed:", e);
      toast?.show?.(t.somethingWrong || "Er ging iets mis", "error");
    } finally { setBusy(false); }
  };

  const btn = (primary) => ({
    padding: "9px 14px", borderRadius: 8, fontFamily: "inherit", fontSize: 12, fontWeight: 600, cursor: busy ? "wait" : "pointer",
    border: `1px solid ${primary ? accent : c.border}`, background: primary ? accent : "transparent",
    color: primary ? onAccentInk(accent, c.btnOnDark) : c.text, opacity: busy ? 0.6 : 1, boxShadow: primary ? selRing(accent, c.bg) : "none",
  });

  // Geen eigen kaart, titel of uitleg: die staan in de SetRow eromheen.
  return (
    <div>
      {state === "loading" && <div style={{ fontSize: 12, color: c.textSub }}>{t.pushBusy}</div>}
      {state === "unsupported" && <div style={{ fontSize: 12, color: c.textSub }}>{t.pushUnsupported}</div>}
      {state === "ios-install" && (
        <div style={{ fontSize: 12, color: c.text, lineHeight: 1.5, padding: "10px 12px", borderRadius: 12, background: `${accent}0d`, border: `1px solid ${accent}33` }}>
          {t.pushIosHint}
        </div>
      )}
      {state === "denied" && <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.5 }}>{t.pushDenied}</div>}

      {(state === "off" || state === "on") && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 500, marginRight: "auto" }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: state === "on" ? "#2e7d32" : c.inputBorder, display: "inline-block" }} />
            {state === "on" ? t.pushOn : t.pushOff}
            {typeof count === "number" && count > 0 && (
              <span style={{ color: c.textSub, fontWeight: 400 }}>· {count === 1 ? t.pushDevicesOne : t.pushDevices.replace("{n}", String(count))}</span>
            )}
          </div>
          {state === "off" && <button type="button" disabled={busy} onClick={enable} style={btn(true)}>{t.pushEnable}</button>}
          {state === "on" && <button type="button" disabled={busy} onClick={sendTest} style={btn(false)}>{t.pushTest}</button>}
          {state === "on" && <button type="button" disabled={busy} onClick={disable} style={btn(false)}>{t.pushDisable}</button>}
        </div>
      )}
    </div>
  );
}
