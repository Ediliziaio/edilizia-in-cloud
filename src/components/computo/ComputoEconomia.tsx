import { TabellaASchede } from "@/components/common/TabellaASchede";
import { NomeRata } from "./NomeRata";
/**
 * Passo «Economia» del preventivo con computo (29/10/2026): quanto pesa ogni
 * capitolo, lo sconto, l'IVA e il totale, con le modalità di pagamento. Prima
 * l'IVA stava in fondo al passo Documento, mescolata con le scelte di stampa,
 * e lo sconto non c'era: lo si faceva abbassando i prezzi delle voci.
 */
import { useAnalisiCostiPreventivo } from "@/hooks/useAnalisiCostiPreventivo";
import { voceProgressivaInclusa } from "@/lib/preventivi/progressioneVoce";
import type { AnalisiCosti } from "@/lib/preventivi/analisiCosti";
import { calcolaIvaComputo } from "@/lib/computo/ivaComputo";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle, Plus, Ruler, Search, Trash2, TrendingUp } from "lucide-react";
import { lazy, Suspense, useState, type ReactNode } from "react";
import { codiciSenzaCosto } from "@/lib/computo/costiDalListino";
import { Button } from "@/components/ui/button";
import ComputoIva from "./ComputoIva";
import { BarraRate, CambiaPiano, SceltaPiano, coloreRata, type PianoPagamento } from "./PianiPagamento";
import { MOMENTI_RATA, MOMENTI_SAL, TERMINI_RATA, analizzaEconomia, pianiPredefiniti, pianoConAcconto, numeroSal, rataVuota, testoTermine, type MomentoRata, type Rata, type RitenutaGaranzia } from "@/lib/computo/economiaComputo";
import { durataTotale } from "@/lib/computo/cronoprogramma";
import { calcolaVoce, type BozzaComputo } from "@/lib/computo/editorNativo";
import { calcolaSconto } from "@/lib/computo/scontoComputo";
import { formatEuro } from "@/lib/computo/computoStrutturato";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

// Legge l'azienda dal contesto: si carica solo dove il preventivo è agganciato a un'azienda vera.
const ModelliPagamentoAzienda = lazy(() => import("./ComputoModelliPagamento"));

// Tutto quello che l'utente può aver cambiato in una rata: se una sola cosa è diversa, il piano è suo e si chiede prima di toglierlo.
const CAMPI_RATA = ["descrizione", "percentuale", "importo", "condizione", "base", "evento", "numero", "soglia", "fasi", "termineGiorni", "termineFineMese"] as const;

type Props = {
  bozza: BozzaComputo; totale: number; onChange: (patch: Partial<BozzaComputo>) => void;
  vediMargini?: boolean;
  onCronoprogramma?: () => void;
  onCompletaPrezzi?: () => void;
  onApriAnalisi?: () => void;
  /** Mostra o nasconde costi e margini: c'è solo per chi ha il permesso di vederli. */
  onMostraMargini?: (mostra: boolean) => void;
  onCostiDalListino?: () => Promise<number>;
  conModelliAzienda?: boolean;
  ambitoAnalisi?: { companyId: string; draftId: string };
};

export default function ComputoEconomia(props: Props) {
  // Il ramo senza permesso non monta il caricatore dei dati privati.
  return props.vediMargini && props.ambitoAnalisi
    ? <EconomiaConAnalisi key={`${props.ambitoAnalisi.companyId}:${props.ambitoAnalisi.draftId}`} {...props} ambitoAnalisi={props.ambitoAnalisi} />
    : <ComputoEconomiaVista {...props} />;
}

function EconomiaConAnalisi(props: Props & { ambitoAnalisi: NonNullable<Props["ambitoAnalisi"]> }) {
  const { companyId, draftId } = props.ambitoAnalisi;
  const dati = useAnalisiCostiPreventivo({ companyId, tipo: "computo", id: draftId });
  return <ComputoEconomiaVista {...props} analisiCosti={dati.analisi} attesaCosti={dati.attesa} erroreCosti={dati.errore} />;
}

function ComputoEconomiaVista({ bozza, totale, onChange, vediMargini = false, onCronoprogramma, onCompletaPrezzi, onApriAnalisi, onMostraMargini, onCostiDalListino, conModelliAzienda = false,
  analisiCosti, attesaCosti = false, erroreCosti }: Props & { analisiCosti?: AnalisiCosti; attesaCosti?: boolean; erroreCosti?: string }) {
  const tTesto = useT();
  const costiDisponibili = !attesaCosti && !erroreCosti;
  const vociSenzaComposizione = bozza.voci.filter(v => !analisiCosti?.voci[v.id]?.length);
  const daCercare = codiciSenzaCosto(vociSenzaComposizione).length;
  const senzaCostoNeCodice = vociSenzaComposizione.filter(v => !v.opzionale && (!v.costo.trim() || Number(v.costo.replace(",", ".")) <= 0) && !v.tariffa.trim()).length;
  const [cerca, setCerca] = useState<{ stato: "fermo" | "cerca" | "fatto"; trovate?: number; errore?: string }>({ stato: "fermo" });
  const cercaCosti = async () => {
    if (!onCostiDalListino) return;
    setCerca({ stato: "cerca" });
    try { setCerca({ stato: "fatto", trovate: await onCostiDalListino() }); }
    catch (e) { setCerca({ stato: "fatto", errore: e instanceof Error ? e.message : "Listino non raggiungibile: riprova." }); }
  };
  const analisi = analizzaEconomia(bozza, analisiCosti);
  const rate = bozza.pianoPagamenti.rate;
  const [presetDaConfermare, setPresetDaConfermare] = useState<{ nome: string; rate: Rata[] } | null>(null);
  // L'aliquota IVA del preventivo, se è applicata e valida: le rate si mostrano anche con l'IVA.
  const ivaRate = (() => { const f = calcolaIvaComputo(100, bozza); return f.modalita === "applicata" && !f.errore && f.aliquota != null ? f.aliquota : null; })();
  const durata = durataTotale(bozza.cronoprogramma);
  const cambiaRate = (r: Rata[]) => onChange({ pianoPagamenti: { rate: r, ritenuta: bozza.pianoPagamenti.ritenuta } });
  const cambiaRata = (id: string, patch: Partial<Rata>) => cambiaRate(rate.map(r => r.id === id ? { ...r, ...patch } : r));
  const ritenuta = bozza.pianoPagamenti.ritenuta;
  const conRitenuta = !!analisi.ritenuta;
  const cambiaRitenuta = (patch: Partial<RitenutaGaranzia>) => onChange({ pianoPagamenti: { rate, ritenuta: { ...ritenuta, ...patch } } });
  // Le fasi a cui una rata si può agganciare: quelle del cronoprogramma, se c'è; altrimenti i capitoli del computo.
  const nomiFase = (bozza.cronoprogramma.fasi.map(f => f.nome.trim()).filter(Boolean).length
    ? bozza.cronoprogramma.fasi.map(f => f.nome.trim()).filter(Boolean)
    : [...new Set(bozza.voci.filter(v => !v.opzionale).map(v => v.capitolo.trim() || "Opere edili"))]).slice(0, 60);
  const pronti: PianoPagamento[] = pianiPredefiniti(durata).map(p => ({ ...p, chiave: p.nome }));
  // Un piano uguale a un piano di partenza si sostituisce senza chiedere; uno scritto a mano no (11/11/2026).
  const comeUnPreset = pronti.some(p => {
    const r = p.rate();
    return r.length === rate.length && r.every((x, i) => CAMPI_RATA.every(c => String(x[c] ?? "") === String(rate[i][c] ?? "")));
  });
  const applicaPiano = (piano: { nome: string; rate: () => Rata[] }) => {
    const nuove = piano.rate();
    // Un piano scritto a mano non si butta via senza chiedere; uno uguale a un piano di partenza sì.
    if (rate.length && !comeUnPreset) { setPresetDaConfermare({ nome: piano.nome, rate: nuove }); return; }
    setPresetDaConfermare(null);
    cambiaRate(nuove);
  };
  const togliRate = () => { if (comeUnPreset) { setPresetDaConfermare(null); cambiaRate([]); } else setPresetDaConfermare({ nome: "", rate: [] }); };
  // I piani dell'azienda arrivano da un pezzo caricato a parte: finché caricano (null) non si sceglie, così un tocco non prende il piano sbagliato.
  const conPiani = (vista: (miei: PianoPagamento[] | null) => ReactNode) => conModelliAzienda
    ? <Suspense fallback={vista(null)}><ModelliPagamentoAzienda totaleCliente={analisi.totaleCliente}>{vista}</ModelliPagamentoAzienda></Suspense> : vista([]);
  /** Le percentuali riportate a 100 in proporzione: l'ultima prende il resto, come fa il calcolo degli importi. */
  const riportaA100 = () => {
    const numero = (r: Rata) => Number(r.percentuale.replace(",", ".")) || 0;
    const somma = rate.reduce((t, r) => t + numero(r), 0);
    const scrivi = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
    const quote = rate.map(r => somma > 0 ? Math.round(numero(r) * 100 / somma * 100) / 100 : Math.round(100 / rate.length * 100) / 100);
    const resto = Math.round((100 - quote.slice(0, -1).reduce((t, n) => t + n, 0)) * 100) / 100;
    cambiaRate(rate.map((r, k) => ({ ...r, percentuale: scrivi(k === rate.length - 1 ? resto : quote[k]) })));
  };
  const percentualiLeggibili = !!rate.length && rate.every(r => r.base === "percentuale") && analisi.rate.every(r => r.percentuale != null);
  const capitoli = new Map<string, { voci: number; importo: number; daCompletare: number }>();
  let sicurezza = 0;
  for (const v of bozza.voci) {
    if (v.opzionale || !voceProgressivaInclusa(v.progressione_dati)) continue;
    const nome = v.capitolo.trim() || "Opere edili";
    const c = capitoli.get(nome) ?? { voci: 0, importo: 0, daCompletare: 0 };
    const r = calcolaVoce(v);
    c.voci++; if (r.importo == null || r.errori.length) c.daCompletare++; else c.importo += r.importo;
    if (v.sicurezza && r.importo != null) sicurezza += r.importo;
    capitoli.set(nome, c);
  }
  // Gli oneri della sicurezza non si scontano: lo sconto vale sul resto (calcolaSconto).
  const sconto = calcolaSconto(totale, bozza.sconto, sicurezza);
  const netto = totale - sconto.importo;
  const s = bozza.sconto;
  const cambiaSconto = (patch: Partial<BozzaComputo["sconto"]>) => onChange({ sconto: { ...s, ...patch } });

  const fiscale = calcolaIvaComputo(analisi.netto, bozza);
  const aperte = analisi.progressivo.vociEconomicheAperte;
  const indicative = analisi.progressivo.indicativeIncluse;
  const valorizzate = [...capitoli.values()].reduce((n, c) => n + c.voci - c.daCompletare, 0);
  const mostraImporti = valorizzate > 0;
  const completo = analisi.progressivo.totaleCompleto;
  const erroreSconto = sconto.errore;
  const tonoMargine = analisi.marginePerc == null ? "" : analisi.marginePerc < 10 ? "text-red-700" : analisi.marginePerc < 20 ? "text-orange-800 dark:text-orange-300" : "text-emerald-700";
  // Quanto si può ancora togliere prima di scendere sotto il 20% (la soglia sotto cui il passo avvisa), per difetto all'euro.
  const spazioSconto = analisi.marginePerc != null && analisi.marginePerc > 20 && analisi.costo > 0 ? Math.floor(analisi.netto - analisi.costo / 0.8) : 0;
  const importo = (n: number | null) => mostraImporti && n != null ? `${formatEuro(n)} €` : "—";

  return <div className="space-y-3">
    <h2 className="sr-only">{tTesto("Economia del preventivo")}</h2>
    {!!bozza.capitoliEsclusiPdf.length && <p className="text-xs text-muted-foreground">{tTesto("L’economia riepiloga il computo completo. In testata trovi gli importi dei capitoli inclusi nel PDF.")}</p>}
    <div className="overflow-hidden rounded-lg border bg-white">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_19rem]">
        <section aria-label={tTesto("Sconto e IVA")} className="grid min-w-0 content-start gap-x-6 gap-y-4 p-4 xl:grid-cols-2">
    <section aria-label={tTesto("Sconto")} className="min-w-0 space-y-2">
      <h3 className="text-sm font-semibold">{tTesto("Sconto")}</h3>
      <div className="flex flex-wrap gap-2">
        <div className="w-full space-y-1 sm:w-40"><Label htmlFor="sconto-tipo" className="text-xs">{tTesto("Tipo di sconto")}</Label>
          <Select value={s.tipo} onValueChange={tipo => cambiaSconto({ tipo: tipo as BozzaComputo["sconto"]["tipo"], valore: "" /* 60 € non diventano 60% */ })}>
            <SelectTrigger id="sconto-tipo" className="h-9"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="nessuno">{tTesto("Nessuno sconto")}</SelectItem><SelectItem value="percentuale">{tTesto("In percentuale")}</SelectItem><SelectItem value="importo">{tTesto("In euro")}</SelectItem></SelectContent>
          </Select></div>
        {s.tipo !== "nessuno" && <>
          <div className="w-28 space-y-1"><Label htmlFor="sconto-valore" className="text-xs">{s.tipo === "percentuale" ? tTesto("Percentuale") : tTesto("Importo in euro")}</Label>
            <Input id="sconto-valore" className="h-9 tabular-nums" inputMode="decimal" maxLength={40} placeholder={s.tipo === "percentuale" ? tTesto("Es. 5") : tTesto("Es. 1.500")} value={s.valore} aria-invalid={!!sconto.errore} onChange={e => cambiaSconto({ valore: e.target.value })} /></div>
          <div className="min-w-[9rem] flex-1 space-y-1"><Label htmlFor="sconto-descrizione" className="text-xs">{tTesto("Come si legge nel PDF")}</Label>
            <Input id="sconto-descrizione" className="h-9" maxLength={120} placeholder={tTesto("Sconto")} value={s.descrizione} onChange={e => cambiaSconto({ descrizione: e.target.value })} /></div>
        </>}
      </div>
      {sconto.errore && <p role="alert" className="text-sm text-orange-800 dark:text-orange-300">{sconto.errore}</p>}
      {sconto.importo > 0 && (sicurezza > 0 || (s.tipo === "importo" && sconto.percentuale != null)) && <p className="text-xs text-muted-foreground">{sicurezza > 0 && <>{tTesto("Calcolato su {valore} €: gli oneri della sicurezza ({sicurezza} €) non sono soggetti a ribasso.", { valore: formatEuro(totale - sicurezza), sicurezza: formatEuro(sicurezza) })}{" "}</>}{sconto.etichetta}: -{formatEuro(sconto.importo)} €{sconto.percentuale != null && s.tipo === "importo" ? tTesto(", pari al {percentuale}% dei lavori", { percentuale: sconto.percentuale.toLocaleString(intlCampo()) }) : ""}.</p>}
    </section>
        <ComputoIva compatto mostraTotali={false} value={bozza} imponibile={netto} onChange={patch => onChange(patch)} />
        </section>
        {/* Il conto si legge dall'alto in basso, come in fondo a un preventivo: è l'unico posto coi totali in questo passo. */}
        <section aria-label={tTesto("Importi del preventivo")} className="border-t bg-slate-50/70 p-4 lg:border-l lg:border-t-0">
          <dl className="space-y-1.5 text-sm tabular-nums">
            {sconto.importo > 0 && !erroreSconto && <>
              <div className="flex justify-between gap-4 text-muted-foreground"><dt>{tTesto("Totale dei lavori")}</dt><dd>{importo(totale)}</dd></div>
              <div className="flex justify-between gap-4 text-emerald-700"><dt className="min-w-0 truncate" title={sconto.etichetta}>{sconto.etichetta}{s.tipo === "percentuale" ? ` ${s.valore.trim()}%` : ""}</dt><dd className="shrink-0">-{formatEuro(sconto.importo)} €</dd></div>
            </>}
            <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{tTesto(completo ? "Imponibile" : "Imponibile parziale")}</dt><dd className="font-medium">{importo(erroreSconto ? null : analisi.netto)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted-foreground">IVA{ivaRate != null && fiscale.righeIva.length <= 1 ? ` ${ivaRate.toLocaleString(intlCampo())}%` : ""}</dt><dd className="font-medium">{importo(erroreSconto || fiscale.errore ? null : fiscale.iva)}</dd></div>
            <div className="flex items-baseline justify-between gap-4 border-t border-slate-200 pt-2"><dt className="font-medium">{tTesto(completo ? "Totale cliente" : "Totale parziale")}</dt><dd className="text-xl font-semibold text-blue-900">{importo(erroreSconto || fiscale.errore ? null : fiscale.totale)}</dd></div>
          </dl>
          {(!completo || fiscale.errore || erroreSconto) && <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-orange-200 bg-orange-50 px-2.5 py-2 text-xs text-orange-900">
            <span>{aperte > 0 ? tTesto("Importo da completare · {n} lavorazioni con prezzo o quantità da completare", { n: aperte }) : indicative > 0 ? tTesto("Importi indicativi · {n} lavorazioni da confermare", { n: indicative }) : fiscale.errore}
              {mostraImporti && !completo && <> · {tTesto("Sono mostrati solo gli importi disponibili.")}</>}
              {fiscale.errore && (aperte > 0 || indicative > 0) && <> · {fiscale.errore}</>}
              {erroreSconto && <>{(aperte > 0 || indicative > 0 || fiscale.errore) && " · "}{erroreSconto}</>}
            </span>
            {!completo && onCompletaPrezzi && <Button type="button" size="sm" variant="outline" className="h-7 bg-white text-xs" onClick={onCompletaPrezzi}>{tTesto("Completa i prezzi")}</Button>}
          </div>}
          {analisi.progressivo.errors.map(errore => <p role="alert" key={errore} className="mt-2 text-xs text-orange-800 dark:text-orange-300">{errore}</p>)}
        </section>
      </div>
    <div className="relative border-t">
    {onApriAnalisi && !vediMargini && <Button type="button" size="sm" variant="ghost" className="absolute right-2 top-0.5 z-10 h-9 text-xs" onClick={onApriAnalisi}>{tTesto("Apri analisi costi")}</Button>}
    <details open={(capitoli.size > 1 && capitoli.size <= 5) || undefined} className="min-w-0">
      <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium">{tTesto("Riepilogo per capitolo")} <span className="ml-1 text-xs font-normal text-muted-foreground">{capitoli.size === 1 ? tTesto("1 capitolo") : tTesto("{size} capitoli", { size: String(capitoli.size) })}</span></summary>
    <section aria-label={tTesto("Riepilogo per capitolo")} className="border-t">
      <div className="max-h-[420px] overflow-auto">
      <table className="tabella-libera w-full min-w-[440px] table-fixed text-xs">
        <thead className="sticky top-0 z-10"><tr className="border-b bg-slate-50 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
          <th className="px-3 py-2 font-medium">{tTesto("Capitolo")}</th><th className="w-10 px-1 py-2 text-right font-medium">{tTesto("Voci")}</th><th className="w-16 px-1 py-2 text-right font-medium">{tTesto("Incidenza")}</th><th className="w-32 px-2 py-2 text-right font-medium">{tTesto("Importo")}</th>{vediMargini && <th className="w-16 px-2 py-2 text-right font-medium">{tTesto("Margine")}</th>}
        </tr></thead>
        <tbody>{[...capitoli].map(([nome, c]) => {
          const perc = totale > 0 ? c.importo / totale * 100 : 0;
          return <tr key={nome} className="border-b last:border-0">
            <td className="px-3 py-2"><span className="line-clamp-2" title={nome}>{nome}</span>{!!c.daCompletare && <span className="text-[11px] text-orange-800 dark:text-orange-300">{tTesto("{daCompletare} da completare", { daCompletare: String(c.daCompletare ?? "") })}</span>}</td>
            <td className="px-2 py-2 text-right tabular-nums">{c.voci}</td>
            <td className="px-1 py-2 text-right tabular-nums text-muted-foreground">{perc.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%</td>
            <td className="px-3 py-2 text-right font-medium tabular-nums">{c.daCompletare === c.voci ? "—" : `${formatEuro(c.importo)} €`}</td>
            {vediMargini && (() => { const m = analisi.perCapitolo.get(nome); const p = costiDisponibili && m?.completo && m.ricavo > 0 ? (m.ricavo - m.costo) / m.ricavo * 100 : null;
              return <td className={`px-3 py-2 text-right text-xs tabular-nums ${p == null ? "text-muted-foreground" : p < 10 ? "text-red-700" : p < 20 ? "text-orange-800 dark:text-orange-300" : "text-emerald-700"}`}>{p == null ? "—" : `${p.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`}</td>; })()}
          </tr>;
        })}</tbody>
        <tfoot><tr className="border-t bg-slate-50 font-semibold"><td className="px-3 py-2" colSpan={3}>{tTesto("Totale dei lavori")}{sicurezza > 0 && <span className="ml-2 text-xs font-normal text-muted-foreground">{tTesto("di cui oneri della sicurezza {sicurezza} €", { sicurezza: formatEuro(sicurezza) })}</span>}</td><td className="px-3 py-2 text-right tabular-nums">{importo(totale)}</td>{vediMargini && <td />}</tr></tfoot>
      </table>
      </div>
    </section>
    </details>
    </div>
    </div>

    <section aria-label={tTesto("Piano dei pagamenti")} className="space-y-2.5 rounded-lg border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2"><h3 className="text-sm font-semibold">{tTesto("Piano dei pagamenti")}</h3>
          <p className="text-xs text-muted-foreground">{!rate.length && !erroreSconto
            ? tTesto("Facoltativo: parti da un piano, scrivi le rate a mano o indica solo le condizioni.")
            : analisi.totaleCliente == null
            ? tTesto(erroreSconto ? "Correggi lo sconto per calcolare gli importi delle rate." : completo ? "Definisci l’IVA per calcolare gli importi delle rate." : "Gli importi delle rate saranno disponibili quando il preventivo sarà completo.")
            : `Rate concordate sul totale che paga il cliente${ivaRate != null ? `, IVA al ${ivaRate.toLocaleString(intlCampo())}% inclusa` : ""}. Esce nel PDF con gli importi.`}</p></div>
        {!!rate.length && conPiani(miei => <CambiaPiano miei={miei} pronti={pronti} onScegli={applicaPiano} onTogli={togliRate} />)}
      </div>
      {!rate.length && conPiani(miei => <SceltaPiano miei={miei} pronti={pronti} onScegli={applicaPiano} onAMano={() => cambiaRate([rataVuota("Rata 1")])} />)}
      {!!rate.length && <BarraRate rate={rate} percentuali={analisi.rate.map(r => r.percentuale)} />}
      {presetDaConfermare && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-orange-300 bg-orange-50 px-2 py-1.5 text-xs text-orange-950">
        <span>{!presetDaConfermare.rate.length ? tTesto("Vuoi togliere tutte le rate che hai scritto?") : <>«{presetDaConfermare.nome}{tTesto("» sostituisce")} {rate.length === 1 ? tTesto("la rata che hai scritto") : tTesto("le {n} rate che hai scritto", { n: rate.length })}.</>}</span>
        <span className="flex gap-2">
          <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => setPresetDaConfermare(null)}>{tTesto("Annulla")}</Button>
          <Button type="button" size="sm" className="h-7" onClick={() => { const nuove = presetDaConfermare.rate; setPresetDaConfermare(null); cambiaRate(nuove); }}>{presetDaConfermare.rate.length ? tTesto("Sostituisci") : tTesto("Togli")}</Button>
        </span>
      </div>}
      {!!rate.length && <div className="lg:overflow-x-auto"><TabellaASchede role="table" className="w-full text-sm max-lg:block lg:min-w-[760px]">
        <thead className="max-lg:hidden"><tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground"><th className="min-w-[11rem] py-1 pr-2 font-medium">{tTesto("Rata")}</th><th className="w-40 py-1 pr-2 font-medium">{tTesto("Quota concordata")}</th><th className="w-64 py-1 pr-2 font-medium">{tTesto("Quando")}</th><th className="w-36 py-1 pr-2 font-medium">{tTesto("Pagata entro")}</th><th className="w-28 py-1 text-right font-medium">{tTesto("Importo")}</th>{conRitenuta && <th className="w-32 py-1 pl-3 text-right font-medium">{tTesto("Netto incassato")}</th>}<th className="w-8" /></tr></thead>
        <tbody className="max-lg:block max-lg:space-y-2">{analisi.rate.map(({ rata: r, importo, trattenuta, percentuale }, k) => { const aMisura = r.base === "avanzamento"; return <tr key={r.id} className="align-top max-lg:relative max-lg:grid max-lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] max-lg:gap-1.5 max-lg:rounded-lg max-lg:border max-lg:bg-slate-50/70 max-lg:p-2.5 lg:border-t">
          <td className="min-w-0 max-lg:col-span-full max-lg:pr-11 lg:py-1 lg:pr-2">
            <div className="flex items-center gap-2"><span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: coloreRata(k) }} />
              <div className="min-w-0 flex-1"><NomeRata key={r.id} numero={k + 1} value={r.descrizione} onChange={descrizione => cambiaRata(r.id, { descrizione })} /></div></div>
          </td>
          <td className="min-w-0 max-lg:row-start-3 lg:py-1 lg:pr-2"><div className="flex min-h-10 items-center gap-1 lg:min-h-8">
            {aMisura
              ? <span className="rounded bg-slate-100 px-1.5 py-1 text-[11px] text-slate-700">{tTesto("a misura")}</span>
              : <><Select value={r.base} onValueChange={base => cambiaRata(r.id, base === "importo" ? { base: "importo", importo: importo == null ? r.importo ?? "" : String(importo).replace(".", ",") } : { base: "percentuale", percentuale: percentuale == null ? r.percentuale : String(Math.round(percentuale * 1e6) / 1e6).replace(".", ",") })}>
                <SelectTrigger aria-label={tTesto("Tipo quota della rata {k}", { k: k + 1 })} className="h-10 w-[3.75rem] shrink-0 px-2.5 text-xs lg:h-8 lg:w-16"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="percentuale">%</SelectItem><SelectItem value="importo">€</SelectItem></SelectContent>
              </Select><Input aria-label={tTesto(r.base === "importo" ? "Importo concordato della rata {k}" : "Percentuale della rata {k}", { k: k + 1 })} className="h-10 min-w-0 text-base tabular-nums lg:h-8 lg:text-sm" inputMode="decimal" maxLength={40} value={r.base === "importo" ? r.importo ?? "" : r.percentuale} onChange={e => cambiaRata(r.id, r.base === "importo" ? { importo: e.target.value } : { percentuale: e.target.value })} /></>}
            {MOMENTI_SAL.includes(r.evento) && <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0"
              title={aMisura ? tTesto("Dai a questa rata una percentuale fissa") : tTesto("L'importo lo dirà il SAL: si paga quello che è stato fatto")}
              aria-label={aMisura ? tTesto("Dai una percentuale fissa alla rata {k}", { k: k + 1 }) : tTesto("Paga a misura la rata {k}", { k: k + 1 })}
              onClick={() => cambiaRata(r.id, aMisura ? { base: "percentuale" } : { base: "avanzamento", percentuale: "" })}><Ruler className={`h-3.5 w-3.5 ${aMisura ? "text-orange-600" : "text-slate-400"}`} /></Button>}
          </div></td>
          <td className="min-w-0 max-lg:col-span-full max-lg:row-start-2 lg:py-1 lg:pr-2"><div className="flex flex-wrap gap-1.5">
            <Select value={r.evento} onValueChange={evento => cambiaRata(r.id, { evento: evento as MomentoRata })}>
              <SelectTrigger aria-label={tTesto("Quando si paga la rata {k}", { k: k + 1 })} className="h-10 min-w-0 flex-1 text-sm lg:h-8 lg:text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(MOMENTI_RATA) as MomentoRata[]).map(m => <SelectItem key={m} value={m}>{tTesto(MOMENTI_RATA[m])}</SelectItem>)}</SelectContent>
            </Select>
            {r.evento === "accordo" && <Input aria-label={tTesto("Condizione della rata {k}", { k: k + 1 })} className="h-10 w-full text-xs lg:h-8" maxLength={500} placeholder={tTesto("Es. entro 15 giorni dalla consegna")} value={r.condizione ?? ""} onChange={e => cambiaRata(r.id, { condizione: e.target.value })} />}
            {r.evento === "sal_numero" && <Input aria-label={tTesto("Numero del SAL della rata {k}", { k: k + 1 })} title={tTesto("Quale stato avanzamento lavori")} className="h-10 w-14 tabular-nums lg:h-8" inputMode="numeric" placeholder={String(numeroSal(rate, r))}
              value={r.numero == null ? "" : String(r.numero)} onChange={e => { const n = Number.parseInt(e.target.value, 10); cambiaRata(r.id, { numero: Number.isFinite(n) && n > 0 ? Math.min(60, n) : null }); }} />}
            {r.evento === "sal_percentuale" && <Input aria-label={tTesto("Percentuale di avanzamento della rata {k}", { k: k + 1 })} title={tTesto("A che punto dei lavori")} className="h-10 w-16 tabular-nums lg:h-8" inputMode="decimal" placeholder="%"
              value={r.soglia == null ? "" : String(r.soglia).replace(".", ",")} onChange={e => { const n = Number(e.target.value.replace(",", ".")); cambiaRata(r.id, { soglia: Number.isFinite(n) && n > 0 ? Math.min(100, n) : null }); }} />}
            {r.evento === "fase_completata" && <Select value={r.fasi[0] ?? ""} onValueChange={nome => cambiaRata(r.id, { fasi: nome ? [nome] : [] })}>
              <SelectTrigger aria-label={tTesto("Fase della rata {k}", { k: k + 1 })} className="h-10 w-full text-sm lg:h-8 lg:w-40 lg:text-xs"><SelectValue placeholder={tTesto("Quale fase")} /></SelectTrigger>
              <SelectContent>{nomiFase.map(n => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent>
            </Select>}
          </div></td>
          <td className="min-w-0 max-lg:col-start-2 max-lg:row-start-3 lg:py-1 lg:pr-2"><Select value={`${r.termineGiorni}|${r.termineFineMese}`} onValueChange={v => { const [g, fm] = v.split("|"); cambiaRata(r.id, { termineGiorni: Number(g), termineFineMese: fm === "true" }); }}>
            <SelectTrigger aria-label={tTesto("Termine di pagamento della rata {k}", { k: k + 1 })} className="h-10 text-sm lg:h-8 lg:text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>{TERMINI_RATA.map(t => <SelectItem key={`${t.giorni}|${t.fineMese}`} value={`${t.giorni}|${t.fineMese}`}>{testoTermine(t.giorni, t.fineMese)}</SelectItem>)}</SelectContent>
          </Select></td>
          <td className="self-center font-medium tabular-nums lg:pb-1 lg:pt-2.5 lg:text-right"><span className="mr-1.5 text-xs font-normal text-muted-foreground lg:hidden">{tTesto("Importo")}</span>{importo == null ? <span className="text-xs font-normal text-muted-foreground">{aMisura ? tTesto("dal SAL") : tTesto("da definire")}</span> : `${formatEuro(importo)} €`}</td>
          {conRitenuta && <td className="self-center tabular-nums lg:pb-1 lg:pt-2.5 lg:text-right"><span className="mr-1.5 text-xs text-muted-foreground lg:hidden">{tTesto("Netto")}</span>{importo == null ? "—" : `${formatEuro(importo - trattenuta)} €`}</td>}
          <td className="max-lg:absolute max-lg:right-1.5 max-lg:top-2.5 lg:py-1 lg:pl-1"><Button variant="ghost" size="icon" className="h-10 w-10 lg:h-8 lg:w-8" aria-label={tTesto("Togli la rata {k}", { k: k + 1 })} onClick={() => cambiaRate(rate.filter(x => x.id !== r.id))}><Trash2 className="h-4 w-4" /></Button></td>
        </tr>; })}</tbody>
        <tfoot className="max-lg:mt-2 max-lg:block"><tr className="border-t text-sm lg:[&>td]:align-middle max-lg:grid max-lg:grid-cols-2 max-lg:gap-x-2"><td className="py-1.5 font-medium max-lg:col-span-full"><span className="flex items-center justify-between gap-2"><Button type="button" size="sm" variant="outline" className="h-9 lg:h-8" disabled={rate.length >= 24} onClick={() => cambiaRate([...rate, rataVuota(`Rata ${rate.length + 1}`)])}><Plus className="mr-1 h-4 w-4" />{tTesto("Aggiungi rata")}</Button><span className="pr-2 max-lg:hidden">{tTesto("Totale")}</span></span></td><td className={`py-1.5 tabular-nums ${analisi.errorePiano ? "text-orange-800 dark:text-orange-300" : ""}`}><span className="lg:hidden">{tTesto("Totale")} </span>{analisi.sommaPercentuali.toLocaleString(intlCampo())}%</td><td colSpan={2} className="py-1.5 text-xs text-muted-foreground empty:max-lg:hidden max-lg:order-last max-lg:col-span-full">{analisi.quotaAMisura > 0 && analisi.rate.some(r => r.rata.base === "avanzamento") ? tTesto("più il {quotaAMisura}% che si paga a misura, sull'avanzamento", { quotaAMisura: analisi.quotaAMisura.toLocaleString(intlCampo()) }) : ""}
          {rate.some(r => MOMENTI_SAL.includes(r.evento)) && !durata && <span className="block">{tTesto("I SAL si collocano nel tempo col cronoprogramma")}{onCronoprogramma && <> · <button type="button" className="underline" onClick={onCronoprogramma}>{tTesto("crealo")}</button></>}.</span>}</td><td className="py-1.5 text-right font-semibold tabular-nums">{analisi.totaleCliente == null ? "—" : `${formatEuro(analisi.rate.reduce((t, r) => t + (r.importo ?? 0), 0))} €`}</td>{conRitenuta && <td className="py-1.5 text-right font-semibold tabular-nums max-lg:col-span-full"><span className="text-xs font-normal text-muted-foreground lg:hidden">{tTesto("Netto")} </span>{analisi.totaleCliente == null ? "—" : `${formatEuro(analisi.rate.reduce((t, r) => t + ((r.importo ?? 0) - r.trattenuta), 0))} €`}</td>}<td className="max-lg:hidden" /></tr></tfoot>
      </TabellaASchede></div>}
      {analisi.errorePiano && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-orange-800 dark:text-orange-300">
        <span>{analisi.errorePiano}</span>
        {percentualiLeggibili && <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={riportaA100}>{tTesto("Riporta le rate a 100%")}</Button>}
      </div>}
      {!!rate.length && <div className="flex flex-wrap items-center gap-2 empty:hidden">
        {percentualiLeggibili && analisi.sommaPercentuali < 100 && !analisi.rate.some(r => r.rata.base === "avanzamento") && <span className="text-xs text-muted-foreground">{tTesto("Da distribuire: {n}%", { n: (100 - analisi.sommaPercentuali).toLocaleString(intlCampo(), { maximumFractionDigits: 2 }) })}</span>}
      </div>}

      <div className="flex gap-x-5 gap-y-2.5 border-t pt-2.5 max-lg:flex-col">
        <div className="flex min-w-0 flex-1 gap-x-2 gap-y-1 max-lg:flex-col"><Label htmlFor="native-pagamenti" className="shrink-0 text-xs lg:pt-2.5">{tTesto("Condizioni di pagamento concordate")}</Label>
          <Textarea id="native-pagamenti" rows={1} className="min-h-9 py-1.5 [field-sizing:content] max-h-60" maxLength={3000} placeholder={tTesto("Es. nessun acconto alla firma; importi e scadenze come concordati con il cliente")} value={bozza.pagamenti} onChange={e => onChange({ pagamenti: e.target.value })} /></div>
        {/* La ritenuta a garanzia non è una rata: è una trattenuta su ogni pagamento, che torna allo svincolo (11/11/2026). */}
        <div className="flex shrink-0 items-center gap-2 max-lg:justify-between lg:self-start"><Label htmlFor="ritenuta-perc" className="shrink-0 text-xs">{tTesto("Ritenuta a garanzia")}</Label>
          <div className="relative w-28"><Input id="ritenuta-perc" className="h-10 pr-8 tabular-nums lg:h-9" inputMode="decimal" maxLength={10} placeholder={tTesto("nessuna")} value={ritenuta.percentuale}
            title={tTesto("In percentuale (di solito il 5%): si trattiene su ogni pagamento e torna allo svincolo. Vuoto = nessuna ritenuta.")}
            onChange={e => cambiaRitenuta({ percentuale: e.target.value })} /><span aria-hidden="true" className="pointer-events-none absolute right-3 top-2.5 text-sm lg:top-2 text-muted-foreground">%</span></div></div>
      </div>
      {conRitenuta && <div className="flex flex-wrap items-end gap-2 rounded-md bg-slate-50 p-2.5">
        <div className="w-40 space-y-1"><Label htmlFor="ritenuta-su" className="text-xs">{tTesto("Su quali pagamenti")}</Label>
          <Select value={ritenuta.su} onValueChange={su => cambiaRitenuta({ su: su as typeof ritenuta.su })}>
            <SelectTrigger id="ritenuta-su" className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="sal">{tTesto("Solo sui SAL")}</SelectItem><SelectItem value="tutte">{tTesto("Su tutte le rate")}</SelectItem></SelectContent>
          </Select></div>
        <div className="w-44 space-y-1"><Label htmlFor="ritenuta-svincolo" className="text-xs">{tTesto("Si svincola")}</Label>
          <Select value={ritenuta.svincolo} onValueChange={sv => cambiaRitenuta({ svincolo: sv as typeof ritenuta.svincolo })}>
            <SelectTrigger id="ritenuta-svincolo" className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="collaudo">{tTesto("Al collaudo")}</SelectItem><SelectItem value="mesi">{tTesto("Dopo la fine lavori")}</SelectItem></SelectContent>
          </Select></div>
        {ritenuta.svincolo === "mesi" && <div className="w-24 space-y-1"><Label htmlFor="ritenuta-mesi" className="text-xs">{tTesto("Dopo (mesi)")}</Label>
          <Input id="ritenuta-mesi" className="h-8 tabular-nums" inputMode="numeric" value={String(ritenuta.mesi)}
            onChange={e => { const n = Number.parseInt(e.target.value, 10); cambiaRitenuta({ mesi: Number.isFinite(n) && n >= 0 ? Math.min(60, n) : 0 }); }} /></div>}
        {!!analisi.ritenuta?.totale && <p className="min-w-[14rem] flex-1 text-xs text-muted-foreground">{`Restano fermi ${formatEuro(analisi.ritenuta.totale)} €, che tornano ${ritenuta.svincolo === "collaudo" ? "al collaudo" : `${ritenuta.mesi} mesi dopo la fine dei lavori`}. Si calcola sull'imponibile, non sull'IVA.`}</p>}
      </div>}
    </section>

    {!vediMargini && onMostraMargini && <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border bg-white py-1.5 pl-4 pr-2">
      <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm"><TrendingUp className="h-4 w-4 text-slate-500" aria-hidden="true" /><span className="font-medium">{tTesto("Margini e cassa")}</span>
        <span className="text-xs text-muted-foreground">{tTesto("Solo per chi vede costi e margini · mai nel PDF")}</span></p>
      <Button type="button" size="sm" variant="ghost" className="h-9 text-xs" onClick={() => onMostraMargini(true)}>{tTesto("Mostra i margini")}</Button>
    </div>}
    {vediMargini && <section aria-label={tTesto("Margini e cassa")} className="space-y-2.5 rounded-lg border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2"><h3 className="text-sm font-semibold">{tTesto("Margini e cassa")}</h3>
          <span className="text-xs text-muted-foreground">{tTesto("Solo per chi vede costi e margini · mai nel PDF")}</span></div>
        <div className="flex items-center gap-1">
          {onMostraMargini && <Button type="button" size="sm" variant="ghost" className="h-9 text-xs lg:h-8" onClick={() => onMostraMargini(false)}>{tTesto("Nascondi")}</Button>}
          {onApriAnalisi && <Button type="button" size="sm" variant="outline" className="h-9 text-xs lg:h-8" onClick={onApriAnalisi}>{tTesto("Apri analisi costi")}</Button>}
        </div></div>
      {costiDisponibili && onCostiDalListino && (daCercare > 0 || cerca.stato === "fatto") && <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-white px-2 py-1.5 text-xs">
        <span className="text-muted-foreground">
          {cerca.stato === "fatto"
            ? cerca.errore ?? (cerca.trovate ? `${cerca.trovate === 1 ? "1 voce ha preso" : `${cerca.trovate} voci hanno preso`} il costo dal listino.` : tTesto("Nessun codice delle voci senza costo è nel listino aziendale."))
            : `${daCercare === 1 ? "1 codice" : `${daCercare} codici`} senza costo: il listino aziendale può averlo.`}
          {senzaCostoNeCodice > 0 && ` ${senzaCostoNeCodice === 1 ? "1 voce" : `${senzaCostoNeCodice} voci`} senza costo né codice: il costo va scritto a mano.`}
        </span>
        {daCercare > 0 && <Button type="button" size="sm" variant="outline" className="h-7" disabled={cerca.stato === "cerca"} onClick={cercaCosti}>
          <Search className="mr-1 h-3.5 w-3.5" />{cerca.stato === "cerca" ? tTesto("Cerco…") : tTesto("Prendi i costi dal listino")}
        </Button>}
      </div>}
      {attesaCosti ? <p role="status" className="text-sm text-muted-foreground">{tTesto("Carico i costi dell’analisi…")}</p>
        : erroreCosti ? <p role="alert" className="text-sm text-orange-800 dark:text-orange-300">{erroreCosti}</p>
        : analisi.costo <= 0 && !analisi.progressivo.margineCompleto
        ? <p className="text-sm text-muted-foreground">{tTesto("Completa i costi nell’analisi o nelle voci del computo per vedere margini, cassa e rischi.")}</p>
        : <>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-md bg-slate-50 px-3 py-2.5 sm:grid-cols-3">
            <div><dt className="text-xs text-muted-foreground">{tTesto("Costo stimato")}</dt><dd className="font-semibold tabular-nums">{`${formatEuro(analisi.costo)} €`}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{tTesto("Margine")}</dt><dd className={`flex flex-wrap items-baseline gap-x-1.5 font-semibold tabular-nums ${tonoMargine}`}>
              <span>{analisi.margine === null ? tTesto("Parziale") : `${formatEuro(analisi.margine)} €`}</span>
              {analisi.marginePerc != null && <span className="text-xs">{`${analisi.marginePerc.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`}</span>}</dd></div>
            <div className="max-sm:col-span-2"><dt className="text-xs text-muted-foreground">{tTesto("Da anticipare di tasca tua")}</dt>
              <dd className="flex flex-wrap items-baseline gap-x-1.5 font-semibold tabular-nums"><span>{analisi.cassa ? (analisi.esposizioneMassima < 0 ? `${formatEuro(-analisi.esposizioneMassima)} €` : tTesto("Niente")) : "—"}</span>
                {analisi.cassa && analisi.giornoEsposizione != null && <span className="text-xs font-normal text-muted-foreground">{tTesto("al giorno {n} di lavoro", { n: analisi.giornoEsposizione })}</span>}</dd></div>
          </dl>
          {spazioSconto > 0 && <p className="text-xs text-muted-foreground">{tTesto("Se il cliente tratta, puoi togliere ancora {importo} € e restare al 20% di margine.", { importo: formatEuro(spazioSconto) })}</p>}
          {!!analisi.rischi.length && <ul className="space-y-1">{analisi.rischi.map(r => <li key={r.testo} className={`flex items-start gap-1.5 text-sm ${r.livello === "alto" ? "text-red-800" : "text-orange-800 dark:text-orange-300"}`}><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{r.testo}</li>)}</ul>}
          {analisi.accontoConsigliato != null && <Button type="button" size="sm" variant="outline" className="h-auto min-h-9 whitespace-normal py-1.5 text-left text-xs"
            onClick={() => cambiaRate(pianoConAcconto(rate, analisi.accontoConsigliato!, analisi.quotaAMisura))}>{tTesto("Porta l'acconto al {accontoConsigliato}% e riproporziona le altre rate", { accontoConsigliato: String(analisi.accontoConsigliato) })}</Button>}
          <details className="rounded-md border bg-white">
            <summary className="cursor-pointer px-3 py-2.5 text-xs font-medium">{tTesto("Flusso di cassa")}</summary>
            <div className="space-y-3 border-t p-3">
          {analisi.cassa && <GraficoCassa punti={analisi.cassa} />}
          {!analisi.cassa && <p className="text-xs text-muted-foreground">{tTesto("Per il flusso di cassa servono il cronoprogramma")}{onCronoprogramma && <> (<button type="button" className="underline" onClick={onCronoprogramma}>{tTesto("passo Documento")}</button>)</>} {tTesto("e un piano dei pagamenti che fa 100%.")}</p>}
            </div>
          </details>
        </>}
    </section>}
  </div>;
}

/** Il saldo di cassa del cantiere giorno per giorno: sotto lo zero l'impresa anticipa di tasca sua. */
function GraficoCassa({ punti }: { punti: { giorno: number; saldo: number }[] }) {
  const t = useT();
  const W = 600, H = 120, pad = 6;
  const min = Math.min(0, ...punti.map(p => p.saldo)), max = Math.max(0, ...punti.map(p => p.saldo));
  const x = (g: number) => pad + (g / Math.max(1, punti.at(-1)!.giorno)) * (W - pad * 2);
  const y = (v: number) => pad + (max - v) / Math.max(1, max - min) * (H - pad * 2);
  const linea = punti.map((p, k) => `${k ? "L" : "M"}${x(p.giorno).toFixed(1)},${y(p.saldo).toFixed(1)}`).join(" ");
  return <figure>
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-28 w-full" role="img" aria-label={t("Saldo di cassa del cantiere giorno per giorno")}>
      <line x1={pad} x2={W - pad} y1={y(0)} y2={y(0)} stroke="#cbd5e1" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
      <path d={`${linea} L${x(punti.at(-1)!.giorno).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`} fill="#f97316" fillOpacity={0.08} />
      <path d={linea} fill="none" stroke="#ea580c" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
    <figcaption className="flex justify-between text-[11px] text-muted-foreground"><span>{t("Inizio")}</span><span>{t("Saldo di cassa (incassi meno costi), giorno per giorno")}</span><span>{t("Fine")}</span></figcaption>
  </figure>;
}
