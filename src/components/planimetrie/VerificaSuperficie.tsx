import { UniformSelect } from "@/components/ui/uniform-select";
import { useMemo, useState } from "react";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import type { VerificaLettura } from "../../../shared/planimetrie/letturaTipi";
import { areaPoligono } from "../../../shared/planimetrie/geometria";
import { calibraDaMisuraLocale } from "@/lib/planimetrie/calibrazioneTavola";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const numero = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });

export function VerificaSuperficie({ documento, verifica, solaLettura, onAggiorna, onEvidenzia }: {
  documento: Planimetria; verifica: VerificaLettura; solaLettura?: boolean;
  onAggiorna: (d: Planimetria) => void; onEvidenzia: () => void;
}) {
  const t = useT();
  const [aperta, setAperta] = useState(false);
  const [asse, setAsse] = useState<"x" | "y">("x");
  const [misura, setMisura] = useState("");
  const rif = verifica.riferimento;
  const piano = documento.livelli.find(l => l.id === rif?.livelloId);
  const locale = piano?.fatto.locali.find(l => l.id === rif?.oggettoId);
  const anteprima = useMemo(() => {
    if (!aperta || !piano || !locale || !misura.trim()) return null;
    try { return calibraDaMisuraLocale(documento, piano.id, locale.id, asse, Number(misura.replace(",", "."))); }
    catch (e) { return { errore: e instanceof Error ? e.message : t("Misura non valida.") }; }
  }, [aperta, asse, documento, locale, misura, piano, t]);
  if (!locale || !piano) return null;
  const mq = areaPoligono(locale.contorno) / 10000;
  const letta = verifica.superficieLegenda?.mq ?? documento.letturaDocumento?.superficiScritteMq[locale.id];
  const incerta = verifica.superficieLegenda?.unitaIncerta;
  const scarto = letta !== undefined ? mq - letta : null;
  return <div className="space-y-2 border-y py-2 text-xs">
    <dl className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 tabular-nums">
      <dt>{t("Contorno disegnato")}</dt><dd>{numero(mq)} m²</dd>
      {letta !== undefined && <><dt>{incerta ? t("Legenda · unità da verificare") : t("Superficie in legenda")}</dt><dd>{numero(letta)} {incerta ? "m²?" : "m²"}</dd></>}
      {scarto !== null && <><dt>{incerta ? t("Scarto se espresso in m²") : t("Scarto dal documento")}</dt><dd>{scarto > 0 ? "+" : ""}{numero(scarto)} m²</dd></>}
    </dl>
    {!solaLettura && !piano.tavolaDwg && !piano.ricalco?.bloccata && <Button type="button" variant="outline" size="sm" className="h-7 text-xs" aria-expanded={aperta} onClick={() => { setAperta(!aperta); if (!aperta) onEvidenzia(); }}>{t("Calibra da una misura nota")}</Button>}
    {aperta && !solaLettura && <div className="space-y-2">
      <label className="block">{t("Misura interna del locale")}<UniformSelect className="mt-1 block w-full rounded border p-1.5" value={asse} onChange={e => setAsse(e.target.value as "x" | "y")}><option value="x">{t("Larghezza totale")}</option><option value="y">{t("Profondità totale")}</option></UniformSelect></label>
      <label className="block">{t("Distanza verificata (cm)")}<Input inputMode="decimal" value={misura} onChange={e => setMisura(e.target.value)} className="mt-1 h-8" /></label>
      {anteprima && ("errore" in anteprima ? <p role="alert">{anteprima.errore}</p> : <div className="space-y-1 rounded bg-slate-50 p-2" aria-live="polite">
        <p className="font-medium">{t("Anteprima della scala")}</p>
        <p>{numero(anteprima.primaCm)} → {numero(Number(misura.replace(",", ".")))} cm</p>
        <p>{locale.nome} · {numero(mq)} → {numero(mq * anteprima.fattore ** 2)} m²</p>
        {letta !== undefined && <p>{incerta ? t("Scarto previsto se espresso in m²") : t("Scarto previsto dalla legenda")} · {numero(mq * anteprima.fattore ** 2 - letta)} m²</p>}
        <p>{t("Si ridimensionano tutti i locali del piano e le relative varianti.")} {piano.fatto.locali.length} {t("locali")} · {piano.proposte.length} {t("varianti")}</p>
        <Button type="button" size="sm" className="h-7 text-xs" onClick={() => { onAggiorna(anteprima.documento); setAperta(false); setMisura(""); }}>{t("Conferma scala del piano")}</Button>
      </div>)}
    </div>}
  </div>;
}
