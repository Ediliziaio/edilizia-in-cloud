/**
 * Collegamenti dei pannelli all'inverter: quante stringhe servono per ogni falda e se la
 * loro tensione resta nei limiti dell'inverter, col gelo e col caldo. I dati tipici si
 * vedono scritti e si correggono dalla scheda; restano nel disegno del tetto.
 */
import { AlertTriangle, Cable, CheckCircle2, ClipboardCheck } from "lucide-react";
import { inverterTipico, progettaStringhe, type GruppoPannelli, type ProblemaStringhe } from "@/lib/fotovoltaico/stringhe";
import { specModuloTipico, vocPossibile } from "@/lib/fotovoltaico/catalogoProdotti";
import type { ElettricoFv } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { CampoNumero } from "./tetto/CampoNumero";
import { cn } from "@/lib/utils";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

type Campo = Exclude<keyof ElettricoFv, "inverterId" | "pannelloId">;
const CAMPI_INVERTER = ["vMaxDc", "vMpptMin", "nMppt", "stringhe", "iMax", "iscMax"] as const, CAMPI_PANNELLO = ["voc", "vmp", "isc"] as const;
const scegli = (e: ElettricoFv | undefined, campi: readonly Campo[]) => Object.fromEntries(campi.flatMap((c) => e?.[c] === undefined ? [] : [[c, e[c]]])) as Partial<Record<Campo, number>>;

export function FvDimensionamentoStringhe({ gruppi, potenzaModuloW, modulo: misure, pannelloId = null, inverter, ottimizzatori = false, elettrico, onElettrico, className }: {
  /** I pannelli di ogni falda; senza disegno un gruppo solo, senza nome. */
  gruppi: GruppoPannelli[];
  potenzaModuloW: number;
  /** Misure del pannello: dicono che celle monta, quindi volt e ampere tipici. */
  modulo?: { corto: number; lungo: number; stimato?: boolean } | null;
  pannelloId?: string | null;
  /** L'inverter scelto; `kw` manca se il listino non lo dice o se non è ancora scelto. */
  inverter?: { id: string | null; nome?: string | null; kw?: number | null; quantita?: number; /** Compreso in un kit: il listino non dice quale. */ delKit?: boolean };
  ottimizzatori?: boolean;
  elettrico?: ElettricoFv;
  /** Presente quando c'è un disegno su cui salvare i dati delle schede. */
  onElettrico?: (e: ElettricoFv | undefined) => void;
  className?: string;
}) {
  const t = useT();
  const pannelli = gruppi.reduce((n, g) => n + g.pannelli, 0);
  if (pannelli < 1) return null;
  const n = (v: number, cifre = 0) => v.toLocaleString(intlCampo(), { maximumFractionDigits: cifre });
  const kwp = pannelli * potenzaModuloW / 1000, quantita = Math.max(1, inverter?.quantita ?? 1);
  // I dati di una scheda valgono solo per quel prodotto: cambiato l'inverter si riparte dai tipici.
  const mioInverter = elettrico && elettrico.inverterId === (inverter?.id ?? null) ? elettrico : undefined;
  const mioPannello = elettrico && elettrico.pannelloId === pannelloId ? elettrico : undefined;
  const tipico = inverterTipico(inverter?.kw ?? kwp / quantita), moduloTipico = specModuloTipico(potenzaModuloW, misure);
  const scritti = { ...scegli(mioInverter, CAMPI_INVERTER), ...scegli(mioPannello, CAMPI_PANNELLO) };
  const dati: Record<Campo, number> = {
    vMaxDc: tipico.vMaxDc, vMpptMin: tipico.vMpptMin, nMppt: tipico.nMppt, stringhe: tipico.maxStringhePerMppt ?? 2, iMax: tipico.iMax!, iscMax: tipico.iscMax!,
    voc: moduloTipico.voc, vmp: moduloTipico.vmp, isc: moduloTipico.isc!, ...scritti,
  };
  const spec = { vMaxDc: dati.vMaxDc, vMpptMin: dati.vMpptMin, nMppt: dati.nMppt, maxStringhePerMppt: dati.stringhe, iMax: dati.iMax, iscMax: dati.iscMax };
  const modulo = { ...moduloTipico, voc: dati.voc, vmp: dati.vmp, isc: dati.isc, imp: potenzaModuloW / dati.vmp };
  const r = progettaStringhe(gruppi, modulo, spec, { numeroInverter: quantita, kwInverter: inverter?.kw, kwp });
  const problemi = ottimizzatori ? r.problemi.filter((p) => p.tipo === "piccolo" || p.tipo === "grande") : r.problemi;
  const valido = problemi.length === 0;
  // «Torna» solo coi dati veri: su valori tipici, o se il conto lo fa la scheda degli ottimizzatori, resta da confermare.
  const confermati = !ottimizzatori && Object.keys(scritti).length === CAMPI_INVERTER.length + CAMPI_PANNELLO.length;

  // Volt del pannello non confermati: se il modello più alto di questa misura romperebbe l'inverter, si avvisa.
  const vocAlto = !ottimizzatori && scritti.voc === undefined ? vocPossibile(potenzaModuloW, misure) : null;
  const filaRischiosa = vocAlto ? r.stringhe.find((s) => s.vocFreddo <= spec.vMaxDc && s.vocFreddo * vocAlto / dati.voc > spec.vMaxDc) : undefined;

  const frase = (p: ProblemaStringhe) => {
    if (p.tipo === "finestra") return t("Questo inverter non è adatto a questi pannelli: i suoi limiti di tensione non lasciano nessuna combinazione possibile.");
    if (p.tipo === "pochi") return p.falda
      ? t("{falda}: la fila è corta ({n}), all’inverter servono almeno {minimo} pannelli. Spostane qualcuno su questa falda o usa gli ottimizzatori.", { falda: p.falda, n: p.pannelli, minimo: p.minimo })
      : t("La fila è corta ({n}), all’inverter servono almeno {minimo} pannelli.", { n: p.pannelli, minimo: p.minimo });
    if (p.tipo === "corto") return t("Il pannello può arrivare a {n} A e ogni ingresso ne regge {limite}: l’inverter si può guastare, scegline un altro.", { n: n(p.pannello, 1), limite: n(p.limite, 1) });
    if (p.tipo === "corrente") return t("Il pannello lavora a {n} A e ogni ingresso ne usa al massimo {limite}: d’estate una parte della produzione va persa.", { n: n(p.pannello, 1), limite: n(p.limite, 1) });
    if (p.tipo === "ingressi") return t("Servono {servono} ingressi separati e l’inverter ne ha {disponibili}: scegli un inverter con più ingressi o riduci le falde usate.", { servono: p.servono, disponibili: p.disponibili });
    return p.tipo === "piccolo"
      ? t("L’inverter è piccolo per questi pannelli: {n} volte la sua potenza, di solito non si supera 1,5. D’estate taglierebbe produzione.", { n: n(p.rapporto, 2) })
      : t("L’inverter è grande per questi pannelli: lavorerebbe a meno del {n}% della sua potenza.", { n: n(p.rapporto * 100) });
  };
  const salva = (nuovi: Partial<Record<Campo, number>>) => onElettrico?.({ ...scritti, ...nuovi, inverterId: inverter?.id ?? null, pannelloId });
  const campi: Array<[Campo, string, number, number, number, number]> = [
    ["vMaxDc", t("Tensione massima (V)"), dati.vMaxDc, 50, 1500, 10],
    ["vMpptMin", t("Tensione minima (V)"), dati.vMpptMin, 10, 1000, 10],
    ["nMppt", t("Ingressi separati"), dati.nMppt, 1, 24, 1],
    ["stringhe", t("File per ingresso"), dati.stringhe, 1, 8, 1],
    ["iMax", t("Corrente per ingresso (A)"), dati.iMax, 1, 200, .5],
    ["iscMax", t("Corrente di corto per ingresso (A)"), dati.iscMax, 1, 300, .5],
    ["voc", t("Pannello a vuoto (V)"), dati.voc, 5, 200, .1],
    ["vmp", t("Pannello al lavoro (V)"), dati.vmp, 5, 200, .1],
    ["isc", t("Pannello in corto (A)"), dati.isc, .5, 40, .1],
  ];
  const corretto = Object.keys(scritti).length > 0;

  return (
    <section className={cn("rounded-xl border bg-white p-4 max-md:p-3", !valido && "border-orange-300", className)} aria-label={t("Collegamento all’inverter")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Cable className="h-4 w-4 text-orange-500"/>{t("Collegamento all’inverter")}</h3>
        <span className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium", !valido ? "border-orange-200 bg-orange-50 text-orange-800" : confermati ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-700")}>
          {!valido ? <AlertTriangle className="h-3.5 w-3.5"/> : confermati ? <CheckCircle2 className="h-3.5 w-3.5"/> : <ClipboardCheck className="h-3.5 w-3.5"/>}{!valido ? t("Da rivedere") : confermati ? t("Torna") : t("Da confermare")}
        </span>
      </div>
      <p className="mt-1 text-xs text-slate-600">
        {inverter?.nome ? inverter.nome : inverter?.delKit ? t("Inverter compreso nel kit: uso i dati tipici per questa potenza") : t("Inverter non ancora scelto: uso i dati tipici per questa potenza")}
        {quantita > 1 ? ` × ${quantita}` : ""}{inverter?.kw ? ` · ${n(inverter.kw, 1)} kW` : ""} · {t("{n} pannelli", { n: pannelli })} · {n(kwp, 2)} kWp
      </p>
      {problemi.length > 0 && <ul className="mt-2 space-y-1">{problemi.map((p, i) => <li key={i} className="flex items-start gap-1.5 text-xs text-orange-800"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0"/>{frase(p)}</li>)}</ul>}
      {vocAlto && filaRischiosa && <p className="mt-2 flex items-start gap-1.5 text-xs text-orange-800"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0"/>{t("Alcuni pannelli di questa misura arrivano a {volt} V: con {n} in fila l’inverter si guasterebbe. Prima di ordinare scrivi i volt a vuoto dalla scheda del pannello.", { volt: n(vocAlto), n: filaRischiosa.pannelli })}</p>}
      {ottimizzatori ? <p className="mt-2 text-xs text-slate-600">{t("Con gli ottimizzatori la tensione la regola l’inverter: quanti pannelli mettere in ogni fila lo dice la sua scheda.")}</p>
        : <>
          {r.stringhe.length > 0 && <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[420px] text-left text-xs tabular-nums">
            <thead className="text-slate-500"><tr>
              <th className="py-1 pr-3 font-medium">{t("Fila")}</th><th className="py-1 pr-3 font-medium">{t("Falda")}</th><th className="py-1 pr-3 text-right font-medium">{t("Pannelli")}</th>
              <th className="py-1 pr-3 text-right font-medium">{t("Volt col gelo")}</th><th className="py-1 text-right font-medium">{t("Volt col caldo")}</th></tr></thead>
            <tbody>{r.stringhe.map((s, i) => <tr key={i} className="border-t border-slate-100">
              <td className="py-1.5 pr-3">{i + 1}</td><td className="py-1.5 pr-3">{s.falda || t("Tutte")}</td><td className="py-1.5 pr-3 text-right">{s.pannelli}</td>
              <td className={cn("py-1.5 pr-3 text-right", s.vocFreddo > spec.vMaxDc && "font-semibold text-orange-700")}>{n(s.vocFreddo)}</td>
              <td className={cn("py-1.5 text-right", s.vmpCaldo < spec.vMpptMin && "font-semibold text-orange-700")}>{n(s.vmpCaldo)}</td>
            </tr>)}</tbody></table></div>}
          <details className="mt-3 text-xs"><summary className="cursor-pointer font-medium text-slate-600">{t("Dati delle schede")} · {confermati ? t("confermati") : corretto ? t("corretti a mano") : t("valori tipici, da confermare")}</summary>
            <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 [&_input]:mt-1 [&_input]:h-9 [&_input]:w-full [&_input]:rounded-md [&_input]:border [&_input]:border-slate-300 [&_input]:px-2 [&_input]:text-sm [&_input:disabled]:bg-slate-50">
              {campi.map(([campo, nome, valore, min, max, passo]) => <label key={campo} className="text-slate-600">{nome}
                <CampoNumero etichetta={nome} valore={valore} min={min} max={max} passo={passo} disabled={!onElettrico} onCambia={(v) => salva({ [campo]: v })}/></label>)}
            </div>
            <p className="mt-2 text-slate-500">{onElettrico ? t("Copiali dalla scheda dell’inverter e del pannello: il controllo si aggiorna subito.") : t("Disegna il tetto per poterli correggere e salvare.")}
              {onElettrico && !confermati && <button type="button" className="ml-2 font-medium text-slate-900 underline" onClick={() => salva(dati)}>{t("Ho controllato, i dati sono giusti")}</button>}
              {onElettrico && corretto && <button type="button" className="ml-2 underline" onClick={() => onElettrico(undefined)}>{t("Torna ai valori tipici")}</button>}</p>
          </details>
        </>}
      <p className="mt-2 text-xs text-slate-500">{t("Controllo di massima fra −10 °C all’aperto e 70 °C sul pannello. Il progetto elettrico resta dell’installatore.")}</p>
    </section>
  );
}
