import { useMemo, useState } from "react";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { areaPoligono } from "../../../shared/planimetrie/geometria";
import { calibraDaMisuraLocale } from "@/lib/planimetrie/calibrazioneTavola";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const numero = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 1 });

/** La scala viene prima delle altre misure: basta una lunghezza conosciuta, da muro a muro. */
export function ScalaPrimoPasso({ documento, livelloId, solaLettura, onAggiorna, onVerificaScala }: {
  documento: Planimetria; livelloId: string; solaLettura?: boolean;
  onAggiorna: (d: Planimetria) => void; onVerificaScala?: () => void;
}) {
  const t = useT();
  const piano = documento.livelli.find(l => l.id === livelloId);
  const locali = useMemo(() => [...(piano?.fatto.locali ?? [])].filter(l => l.contorno.length).sort((a, b) => areaPoligono(b.contorno) - areaPoligono(a.contorno)), [piano]);
  const [localeId, setLocaleId] = useState("");
  const [asse, setAsse] = useState<"x" | "y">("x");
  const [misura, setMisura] = useState("");
  const [errore, setErrore] = useState<string | null>(null);
  const locale = locali.find(l => l.id === localeId) ?? locali[0];
  const sulPosto = !!piano && !!locale && !piano.tavolaDwg && !piano.ricalco?.bloccata;
  const coordinate = locale?.contorno.map(p => p[asse]) ?? [];
  const attuale = coordinate.length ? Math.max(...coordinate) - Math.min(...coordinate) : 0;
  const cm = Number(misura.trim().replace(",", "."));
  const valida = !!misura.trim() && Number.isFinite(cm) && cm > 0;
  const uguale = valida && Math.abs(cm - attuale) <= 1;
  const conferma = () => {
    if (!piano || !locale) return;
    try {
      setErrore(null);
      // La misura torna già: si registra il riscontro senza toccare né il disegno né la provenienza delle quote.
      onAggiorna(uguale ? { ...documento, livelli: documento.livelli.map(l => l.id !== piano.id ? l : {
        ...l, ...(l.ricalco ? { ricalco: { ...l.ricalco, calibrata: true } } : {}),
        riscontroScala: { stato: "confermata_su_locale", localeId: locale.id, asse, distanzaCm: cm, verificataIl: new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" }) },
      }) } : calibraDaMisuraLocale(documento, piano.id, locale.id, asse, cm).documento);
    } catch (e) { setErrore(e instanceof Error ? e.message : t("Misura non valida.")); }
  };
  return <section aria-label={t("Prima cosa: la scala")} className="space-y-2 rounded-lg border border-orange-300 bg-white p-3 text-xs">
    <p className="text-sm font-semibold">{t("Prima cosa: la scala")}{documento.livelli.length > 1 && piano ? ` · ${piano.nome}` : ""}</p>
    {/* Scritta la misura, qui si legge cosa cambia: sotto il pulsante finirebbe fuori dallo schermo. */}
    <p aria-live="polite" className={!valida ? "text-muted-foreground" : uguale ? "font-medium text-emerald-800" : "font-medium text-orange-900"}>{!valida || !locale ? t("Scrivi una misura che conosci: da quella dipendono tutte le altre.") : uguale ? t("Torna: il disegno resta com’è.")
      : t("Tutto il piano si ridimensiona: {nome} passa da {prima} a {dopo} mq.", { nome: locale.nome, prima: numero(areaPoligono(locale.contorno) / 10000), dopo: numero(areaPoligono(locale.contorno) / 10000 * (cm / attuale) ** 2) })}</p>
    {!sulPosto ? onVerificaScala && <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={onVerificaScala}>{t("Verifica scala del modello")}</Button> : !solaLettura && <form className="space-y-2" onSubmit={e => { e.preventDefault(); if (valida) conferma(); }}>
      {locali.length > 1 && <label className="block">{t("Stanza")}<select className="mt-1 block h-8 w-full rounded border bg-white px-1.5" value={locale.id} onChange={e => { setLocaleId(e.target.value); setErrore(null); }}>{locali.map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}</select></label>}
      <div role="group" aria-label={t("Quale misura conosci?")} className="grid grid-cols-2 gap-1">
        {(["x", "y"] as const).map(a => <Button key={a} type="button" size="sm" aria-pressed={asse === a} variant={asse === a ? "secondary" : "outline"} className="h-8 px-1 text-xs" onClick={() => { setAsse(a); setErrore(null); }}>{a === "x" ? t("Da sinistra a destra") : t("Dall’alto in basso")}</Button>)}
      </div>
      <p>{t("{nome}, tutto l’ingombro da un estremo all’altro, rientri compresi. Sul disegno ora: {cm} cm", { nome: locale.nome, cm: numero(attuale) })}</p>
      <div data-risposta className="flex flex-wrap gap-1">
        <Input aria-label={t("Misura vera (cm)")} placeholder={t("Misura vera (cm)")} inputMode="decimal" value={misura} onChange={e => { setMisura(e.target.value); setErrore(null); }} className="h-8 w-0 min-w-28 flex-1 px-2 text-xs" />
        <Button type="submit" size="sm" className="h-8 text-xs" disabled={!valida}>{t("Conferma la scala")}</Button>
      </div>
      {errore && <p role="alert" className="text-red-700">{errore}</p>}
    </form>}
  </section>;
}
