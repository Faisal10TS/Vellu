import { useRef, useState } from "react";
import { splitDur, joinDur, cleanDur } from "./duration.js";

// Eén veld met twee vakjes: "1 uur | 30 min". `value` en `onChange` zijn
// minuten (tekst), precies zoals het oude minutenveld. Bij het verlaten wordt
// opgeruimd wat er staat: 90 bij de minuten wordt 1 uur 30.
// `placeholder` (minuten) = wat er bewaard wordt als het veld leeg blijft.
export default function DurationInput({ value, onChange, lang, style, disabled, label, placeholder, ...rest }) {
  const cur = value == null ? "" : String(value);
  const [txt, setTxt] = useState(() => ({ ...splitDur(cur), of: cur }));
  // Van buitenaf gewijzigd (formulier geleegd, andere dienst): opnieuw verdelen.
  if (txt.of !== cur) setTxt({ ...splitDur(cur), of: cur });

  const edit = (key, v) => {
    const next = { ...txt, [key]: cleanDur(v) };
    const total = joinDur(next.h, next.m, key);
    setTxt({ ...next, of: total });
    if (total !== cur) onChange(total);
  };
  // Even naar een ander tabblad of andere app: het vakje blijft dan het actieve
  // element. Niet opruimen en bij terugkomst niet alles selecteren, anders
  // wist het volgende cijfer wat er al stond.
  const away = useRef(false);
  const onBlur = (e) => {
    away.current = document.activeElement === e.target;
    if (!away.current) setTxt(x => ({ ...splitDur(x.of), of: x.of }));
  };
  const onFocus = (e) => { if (!away.current) e.target.select(); away.current = false; };
  const T = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const ph = txt.h || txt.m ? {} : splitDur(placeholder);
  // Breedte = wat er staat, zodat "uur" en "min" tegen het getal aan staan.
  const width = (s) => `${Math.max(1, s.replace(/\D/g, "").length + (/\D/.test(s) ? 0.4 : 0)) + 0.4}ch`;
  const part = (key, unit, aria, mode) => (
    <div className="dur-part">
      <input type="text" inputMode={mode} autoComplete="off" data-dur={key} aria-label={aria} placeholder={ph[key] || "0"} disabled={disabled}
        style={{ width: width(txt[key]) }} value={txt[key]} onChange={e => edit(key, e.target.value)} onFocus={onFocus} onBlur={onBlur} />
      <span aria-hidden="true">{unit}</span>
    </div>
  );
  // Het hele veld is aantikbaar, niet alleen de cijfers.
  const focusNearest = (e) => {
    if (disabled || e.target.tagName === "INPUT") return;
    const right = e.clientX >= e.currentTarget.lastElementChild.getBoundingClientRect().left;
    e.currentTarget.querySelectorAll("input")[right ? 1 : 0].focus();
  };
  return (
    <div {...rest} className="input-field dur-field" role="group" aria-label={label || T("Duur", "Duration", "Duración")} style={style}
      onMouseDown={e => { if (e.target.tagName !== "INPUT") e.preventDefault(); }} onClick={focusNearest}>
      {part("h", lang === "nl" ? <>u<i>ur</i></> : "h", T("Uren", "Hours", "Horas"), "decimal")}
      {part("m", "min", T("Minuten", "Minutes", "Minutos"), "numeric")}
    </div>
  );
}
