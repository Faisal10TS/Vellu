// Instellingen, Team, kaart Saloncomputer: op welke andere apparaten staat hij
// aan? De gegevens komen uit salonComputers.js.
import { useState } from "react";
import { deviceName, deviceWhen, maybeThisDevice } from "./salonComputers.js";
import { NavIcon } from "./shared.jsx";
import { SetRow, useSetUI } from "./settingsUI.jsx";

const PHONES = new Set(["iphone", "android"]), TABLETS = new Set(["ipad", "android_tablet"]);
function DeviceIcon({ os, size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      {PHONES.has(os) ? <><rect x="7" y="2.5" width="10" height="19" rx="2" /><path d="M11 18.5h2" /></>
        : TABLETS.has(os) ? <><rect x="4.5" y="2.5" width="15" height="19" rx="2" /><path d="M11 18.5h2" /></>
        : <><rect x="2.5" y="4" width="19" height="12.5" rx="2" /><path d="M8.5 20.5h7M12 16.5v4" /></>}
    </svg>
  );
}

// here: staat hij ook op dit apparaat aan? others en onTakeOff: zie
// useOtherSalonComputers. onDone(gelukt): de melding na het weghalen.
export default function OtherSalonComputers({ others, here, salon, onTakeOff, onDone }) {
  const { c, accent, lang } = useSetUI();
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const n = others.length;
  const [busy, setBusy] = useState("");
  const takeOff = async (id) => {
    if (busy) return;
    setBusy(id);
    const ok = await onTakeOff(id);
    setBusy("");
    onDone(ok);
  };
  return (
    <SetRow data-salon-pc-others={n} label={n === 1
      ? (here ? L("Staat ook aan op een ander apparaat", "Also on for another device", "También activo en otro dispositivo")
        : L("Staat al aan op een ander apparaat", "Already on for another device", "Ya activo en otro dispositivo"))
      : (here ? L(`Staat ook aan op ${n} andere apparaten`, `Also on for ${n} other devices`, `También activo en otros ${n} dispositivos`)
        : L(`Staat al aan op ${n} andere apparaten`, `Already on for ${n} other devices`, `Ya activo en otros ${n} dispositivos`))}
      hint={others.some(maybeThisDevice) ? others.some((d) => d.os === "ipad" || d.os === "iphone")
        ? L("Kan ook dit apparaat zijn, in een andere browser of via het Vellu-icoon.", "Could also be this device, in another browser or through the Vellu icon.", "También puede ser este dispositivo, en otro navegador o con el icono de Vellu.")
        : L("Kan ook dit apparaat zijn, in een andere browser.", "Could also be this device, in another browser.", "También puede ser este dispositivo, en otro navegador.") : null}>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
        {others.map((d) => (
          <li key={d.device_id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 8, background: `${accent}12`, border: `1px solid ${accent}3a` }}>
            <span style={{ color: accent, display: "inline-flex" }}><DeviceIcon os={d.os} size={18} /></span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: c.text, lineHeight: 1.35 }}>{deviceName(d, lang)}</div>
              <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.45, marginTop: 1 }}>
                {/* Past het niet op één regel, dan elke zin op zijn eigen regel. */}
                {deviceWhen(d, lang, salon).map((s, i) => <span key={i} style={{ display: "inline-block", marginRight: 4 }}>{s} </span>)}
              </div>
            </div>
            <button type="button" data-salon-pc-take-off disabled={!!busy} onClick={() => takeOff(d.device_id)}
              aria-label={L(`${deviceName(d, lang)} uit de lijst halen`, `Take ${deviceName(d, lang)} off the list`, `Quitar ${deviceName(d, lang)} de la lista`)}
              title={L("Uit de lijst halen", "Take off the list", "Quitar de la lista")}
              style={{ width: 32, height: 32, margin: "0 -6px 0 0", borderRadius: 8, border: "none", background: "none", color: c.textMuted, cursor: busy ? "default" : "pointer", opacity: busy === d.device_id ? 0.4 : 1, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <NavIcon name="xmark" size={14} color="currentColor" />
            </button>
          </li>
        ))}
      </ul>
    </SetRow>
  );
}
