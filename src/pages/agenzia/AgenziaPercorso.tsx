import { Rendimento } from "@/components/portali/Scenari";
/**
 * /agenzia/percorso — dal lead all'ordine per un cliente, campagna per campagna.
 * Due letture sempre dichiarate: «Esito dei lead acquisiti» (coorte con finestra) e «Attività del periodo».
 */
import { useMemo, useState } from "react";
import { Route as IconaPercorso } from "lucide-react";
import { Attesa, Errore, Esporta, FILTRO, Fascia, NessunCliente, Periodo, Pillole, Riquadro, Testata, Vuoto } from "@/components/agenzia/comuni";
import { Elenco, type Colonna } from "@/components/agenzia/Elenco";
import { SpiegaKpi } from "@/components/agenzia/SpiegaKpi";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { comeSiArriva } from "@/lib/agenzia/comeSiArriva";
import { OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useClienteScelto } from "@/hooks/agenzia/useClienteScelto";
import { useFiltriUrl } from "@/hooks/agenzia/useFiltriUrl";
import { usePercorso } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import {
  FINESTRE, conversioneClienti, euroKpi, indiciPercorso, passi, percentuale, percorsoDaRiga, rapporto, sommaPercorsi, conQualita, sommaNota, testoPercentuale, volte,
  type ModoPercorso, type Rapporto, type RigaPercorso, perCanale } from "@/lib/agenzia/kpi";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { creaCsv, intervalloPeriodo, leggiPeriodo } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const CANALE: Record<string, string> = { meta: "Meta", google: "Google", sito: "Sito", altro: "Altro" };
const euro = (v: number) => (v > 0 ? formatCurrency(v) : "—");

/** Una percentuale con la sua base sotto: «30%» e «12 su 40». */
function Quota({ r }: { r: Rapporto }) {
  return <span title={testoPercentuale(r)} className="inline-flex flex-col items-start leading-tight lg:items-end">
    <span>{percentuale(r)}</span>
    <span className="text-[11px] font-normal text-muted-foreground">{r.valore === null ? testoPercentuale(r).replace("n.d. · ", "") : `${formatCount(r.numeratore ?? 0)} su ${formatCount(r.denominatore ?? 0)}`}</span>
  </span>;
}

type Riga = RigaPercorso & { id: string };

const LINK = "text-xs font-medium text-primary underline-offset-2 hover:underline max-lg:inline-flex max-lg:min-h-10 max-lg:items-center";

/** «Come si arriva a questo numero?»: ogni passo con la regola, chi resta fuori e il conto fatto. */
function ComeSiArriva({ riga, titolo, modo, finestra, ordiniScollegati, totale, chiudi }: { riga: RigaPercorso | null; titolo: string; modo: ModoPercorso; finestra: number; ordiniScollegati?: number; totale: boolean; chiudi: () => void }) {
  return (
    <Dialog open={riga !== null} onOpenChange={(o) => { if (!o) chiudi(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Come si arriva a questi numeri</DialogTitle>
          <DialogDescription>{titolo} · {modo === "coorte" ? `esito dei lead acquisiti, seguiti per ${finestra} giorni` : "attività del periodo"}</DialogDescription></DialogHeader>
        {riga && <ol className="divide-y rounded-lg border text-[13px]">{comeSiArriva(riga, { modo, finestra, ordiniScollegati, totale }).map((p) => (
          <li key={p.nome} className="grid gap-x-3 gap-y-0.5 p-2.5 sm:grid-cols-[minmax(0,11rem)_5.5rem_minmax(0,1fr)]">
            <span className="font-medium">{p.nome}</span>
            <span className="font-semibold tabular-nums sm:text-right">{p.numero}</span>
            <span className="min-w-0 text-xs"><span className="block">{p.regola}.</span>{p.fuori && <span className="block text-muted-foreground">Fuori: {p.fuori}.</span>}</span>
          </li>))}</ol>}
        <p className="text-xs text-muted-foreground">Una persona conta una volta in ogni passo, anche con più appuntamenti o revisioni. Validi e qualificati non sono registrati in modo uniforme nel CRM e non vengono stimati.</p>
      </DialogContent>
    </Dialog>
  );
}

export default function AgenziaPercorso() {
  useSEO({ title: "Percorso dal lead all'ordine", noindex: true });
  const { leggi, cambia } = useFiltriUrl();
  const { aziende } = useClienteScelto();
  const periodo = leggiPeriodo(leggi("periodo"));
  const { dal, al } = intervalloPeriodo(periodo);
  const modo: ModoPercorso = leggi("lettura") === "periodo" ? "periodo" : "coorte";
  const finestra = FINESTRE.find((f) => String(f) === leggi("finestra")) ?? 90;
  const azienda = leggi("cliente") || aziende[0]?.id || "";
  const { data: risultato, isPlaceholderData, error, isPending: attesa, refetch } = usePercorso(azienda, dal, al, modo, finestra);
  const isPending = attesa || isPlaceholderData, data = isPlaceholderData ? undefined : risultato;

  const righe: Riga[] = useMemo(() => (data?.righe ?? []).map((r, i) => ({ ...r, id: r.chiave ?? `senza-${i}` })), [data]);
  const totale = useMemo(() => {
    const { totale: t } = sommaPercorsi(righe.map(percorsoDaRiga));
    return { ...t, clienti: righe.reduce((s, r) => s + r.clienti, 0), valoreRiservato: righe.some((r) => r.valore_ordini === null) };
  }, [righe]);
  const ix = indiciPercorso(totale);
  const canali: Riga[] = useMemo(() => perCanale(righe).map((r) => ({ ...r, id: `canale-${r.canale ?? "nd"}` })), [righe]);
  const senzaEsito = righe.reduce((s, r) => s + r.senza_esito, 0), qualita = conQualita(righe);
  const vinte = righe.reduce((s, r) => s + r.vinte, 0), valoreVinte = righe.reduce((s, r) => s + Number(r.valore_vinte), 0);
  const [spiega, setSpiega] = useState<{ riga: RigaPercorso; titolo: string; totale: boolean } | null>(null);
  // Il totale come una riga sola: somme delle campagne, mai medie.
  const rigaTotale: RigaPercorso = useMemo(() => {
    const t: RigaPercorso = { chiave: null, campagna: "Tutte le campagne", canale: null, spesa: null, lead: 0, contattati: 0, fissati: 0, svolti: 0, senza_esito: 0, preventivi: 0, ordini: 0, clienti: 0, valore_ordini: 0, vinte: 0, valore_vinte: 0 };
    for (const r of righe) {
      if (r.spesa !== null) t.spesa = Number(t.spesa ?? 0) + Number(r.spesa);
      for (const k of ["lead", "contattati", "fissati", "svolti", "senza_esito", "preventivi", "ordini", "clienti", "vinte"] as const) t[k] += r[k];
      for (const k of ["persi", "non_qualificati", "assenze"] as const) if (r[k] !== undefined) t[k] = (t[k] ?? 0) + Number(r[k]);
      t.valore_ordini = sommaNota(t.valore_ordini, r.valore_ordini); t.valore_vinte += Number(r.valore_vinte);
    }
    return t;
  }, [righe]);

  const colonne: Colonna<Riga>[] = [
    { titolo: "Campagna", posto: "testa", classe: "min-w-56", ordina: (r) => r.campagna, cella: (r) => <div className="min-w-0"><p className="break-words font-semibold">{r.campagna}</p>
      <p className="text-xs text-muted-foreground">{r.canale ? CANALE[r.canale] ?? r.canale : "Origine non nota"}{r.senza_esito > 0 && <> · {formatCount(r.senza_esito)} appuntamenti senza esito</>}</p>
      <button type="button" className={LINK} aria-label={`Come si arriva ai numeri di ${r.campagna}`} onClick={() => setSpiega({ riga: r, titolo: r.campagna, totale: false })}>Come si arriva</button></div> },
    { titolo: "Spesa", numero: true, ordina: (r) => Number(r.spesa ?? 0) || null, cella: (r) => euro(Number(r.spesa ?? 0)) },
    { titolo: "Lead", numero: true, ordina: (r) => r.lead, cella: (r) => formatCount(r.lead) },
    { titolo: "Contattati", numero: true, ordina: (r) => r.contattati, cella: (r) => <Quota r={rapporto(r.contattati, r.lead)} /> },
    { titolo: "Svolti", numero: true, ordina: (r) => r.svolti, cella: (r) => <Quota r={rapporto(r.svolti, r.fissati)} /> },
    { titolo: "Preventivi", numero: true, ordina: (r) => r.preventivi, cella: (r) => <Quota r={indiciPercorso(percorsoDaRiga(r)).preventivoDopoSvolto} /> },
    { titolo: "Ordini", numero: true, ordina: (r) => r.ordini, cella: (r) => formatCount(r.ordini) },
    { titolo: "Valore ordini", numero: true, ordina: (r) => Number(r.valore_ordini) || null, cella: (r) => (r.valore_ordini === null ? <span className="text-xs text-muted-foreground">n.d. · non condiviso</span> : euro(Number(r.valore_ordini))) },
    { titolo: "Costo per lead", numero: true, ordina: (r) => indiciPercorso(percorsoDaRiga(r)).cpl.valore, cella: (r) => euroKpi(indiciPercorso(percorsoDaRiga(r)).cpl).replace("n.d. · nessuna spesa registrata", "—") },
    { titolo: "Costo per svolto", numero: true, ordina: (r) => indiciPercorso(percorsoDaRiga(r)).costoSvolto.valore, cella: (r) => euroKpi(indiciPercorso(percorsoDaRiga(r)).costoSvolto).replace(/^n\.d\..*$/, "—") },
    { titolo: "Costo per ordine", numero: true, ordina: (r) => indiciPercorso(percorsoDaRiga(r)).costoOrdine.valore, cella: (r) => euroKpi(indiciPercorso(percorsoDaRiga(r)).costoOrdine).replace(/^n\.d\..*$/, "—") },
    { titolo: "Lead → cliente", numero: true, ordina: (r) => conversioneClienti(r).valore, cella: (r) => <Quota r={conversioneClienti(r)} /> },
    { titolo: "Ritorno", numero: true, ordina: (r) => indiciPercorso(percorsoDaRiga(r)).ritorno.valore, cella: (r) => volte(indiciPercorso(percorsoDaRiga(r)).ritorno).replace(/^n\.d\..*$/, "—") },
    // Qualità dei lead: quanti si sono persi, quanti non erano in target, quante volte non si sono presentati.
    ...(qualita ? [
      { titolo: "Persi", numero: true, ordina: (r: Riga) => r.persi ?? 0, cella: (r: Riga) => <Quota r={rapporto(r.persi ?? 0, r.lead)} /> },
      { titolo: "Non in target", numero: true, ordina: (r: Riga) => r.non_qualificati ?? 0, cella: (r: Riga) => formatCount(r.non_qualificati ?? 0) },
      { titolo: "Assenze", numero: true, ordina: (r: Riga) => r.assenze ?? 0, cella: (r: Riga) => formatCount(r.assenze ?? 0) },
    ] satisfies Colonna<Riga>[] : []),
  ];

  function esporta() {
    scaricaCsv(`percorso-${modo}-${dal}-${al}.csv`, creaCsv(
      ["Campagna", "Canale", "Spesa", "Lead", "Contattati", "Appuntamenti fissati", "Appuntamenti svolti", "Senza esito", "Preventivi", "Ordini", "Lead diventati clienti", "Valore ordini", "Opportunità vinte", "Valore vinte", "Costo per appuntamento svolto", "Costo per ordine",
        ...(qualita ? ["Persi", "Non in target", "Assenze"] : [])],
      righe.map((r) => [r.campagna, r.canale, r.spesa, r.lead, r.contattati, r.fissati, r.svolti, r.senza_esito, r.preventivi, r.ordini, r.clienti, r.valore_ordini, r.vinte, r.valore_vinte, indiciPercorso(percorsoDaRiga(r)).costoSvolto.valore, indiciPercorso(percorsoDaRiga(r)).costoOrdine.valore,
        ...(qualita ? [r.persi ?? 0, r.non_qualificati ?? 0, r.assenze ?? 0] : [])]),
    ));
  }

  const nomeCliente = aziende.find((a) => a.id === azienda)?.nome;
  return (
    <div className="space-y-3 lg:space-y-4">
      <Testata titolo="Dal lead all'ordine" azioni={<Esporta disabled={righe.length === 0} onClick={esporta} />} />
      <div className="flex flex-wrap items-center gap-2">
        {aziende.length > 0 && <select aria-label="Cliente" className={cn(FILTRO, "max-sm:w-full")} value={azienda} onChange={(e) => cambia({ cliente: e.target.value })}>{aziende.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}</select>}
        <Periodo periodo={periodo} dal={dal} al={al} onChange={(p) => cambia({ periodo: p })} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Pillole etichetta="Lettura" scelta={modo === "periodo" ? "periodo" : ""} onChange={(v) => cambia({ lettura: v })}
          voci={[{ value: "", label: "Esito dei lead acquisiti" }, { value: "periodo", label: "Attività del periodo" }]} />
        {modo === "coorte" && <select aria-label="Finestra di osservazione" className={FILTRO} value={finestra} onChange={(e) => cambia({ finestra: e.target.value === "90" ? "" : e.target.value })}>
          {FINESTRE.map((f) => <option key={f} value={f}>Seguiti per {f} giorni</option>)}</select>}
      </div>
      <p className="text-xs text-muted-foreground">
        {modo === "coorte"
          ? `I lead arrivati nel periodo, seguiti ognuno per ${finestra} giorni dal suo arrivo, anche oltre la fine del periodo. È la lettura giusta per confrontare le campagne.`
          : "Ogni passo contato nel giorno in cui è successo, anche per lead arrivati prima: dice cosa è successo nel periodo, non cosa hanno prodotto le campagne."}
      </p>

      {aziende.length === 0 ? <NessunCliente /> : error ? <Errore errore={error} riprova={refetch} /> : isPending ? <Attesa>Calcolo del percorso…</Attesa> : !data ? null : <>
        <Fascia label={nomeCliente ?? "Cliente"} title={modo === "coorte" ? `${formatCount(data.lead)} lead acquisiti` : "Attività del periodo"} icon={IconaPercorso}>
          <OperationalSummaryMetric label={<SpiegaKpi voce="spesa">Spesa</SpiegaKpi>} value={totale.spesa ? formatCurrency(totale.spesa) : "—"} />
          <OperationalSummaryMetric label={<SpiegaKpi voce="cpl">Costo per lead</SpiegaKpi>} value={euroKpi(ix.cpl)} hint="Spesa / lead del CRM, non il dato di Meta o Google" />
          <OperationalSummaryMetric label="Appuntamenti svolti" value={formatCount(totale.svolti ?? 0)} hint={`Costo per svolto ${euroKpi(ix.costoSvolto)}`} />
          <OperationalSummaryMetric label="Ordini" value={formatCount(totale.ordini ?? 0)} hint={`Costo per ordine ${euroKpi(ix.costoOrdine)}`} />
          <OperationalSummaryMetric label="Valore ordini" value={rigaTotale.valore_ordini === null ? "n.d. · dato non condiviso" : totale.valore ? formatCurrency(totale.valore) : "—"}
            hint={rigaTotale.valore_ordini === null ? "Il cliente non ti ha dato «Venduto e importi»" : `Ritorno ${volte(ix.ritorno)}`} />
          <OperationalSummaryMetric label={<SpiegaKpi voce="conversione">Lead → cliente</SpiegaKpi>} value={percentuale(conversioneClienti(totale))} hint={testoPercentuale(conversioneClienti(totale))} />
          <OperationalSummaryMetric label="Opportunità vinte" value={formatCount(vinte)} hint={valoreVinte ? formatCurrency(valoreVinte) : "Valore delle opportunità, non ordini"} />
        </Fascia>

        {righe.length > 0 && <Rendimento key={JSON.stringify([azienda,dal,al,modo,finestra,righe.map(r => r.id)])} righe={righe} totale={rigaTotale} periodo={`${dal} – ${al} · ${modo} ${modo === "coorte" ? finestra : ""}`} />}
        <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-4">
          <Riquadro titolo="Dove si perde" destra={righe.length > 0 && <button type="button" className={LINK} onClick={() => setSpiega({ riga: rigaTotale, titolo: `${nomeCliente ?? "Cliente"}, tutte le campagne`, totale: true })}>Come si arriva</button>} nota="Ogni passo è sui lead del passo prima: una persona conta una volta, anche con più appuntamenti o revisioni dello stesso preventivo.">
            <ol className="divide-y">{passi(totale).map((p) => {
              const q = p.sulPrima?.valore ?? null;
              return <li key={p.nome} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px] min-[420px]:flex sm:px-4">
                <span className="min-w-0 flex-1 break-words">{p.nome}</span>
                <span className="w-16 text-right font-semibold tabular-nums">{p.n === null ? "n.d." : formatCount(p.n)}</span>
                <span className={cn("col-span-2 text-right text-xs tabular-nums min-[420px]:w-32 max-[419px]:empty:hidden", q !== null && q < 0.3 ? "font-medium text-red-700 dark:text-red-300" : "text-muted-foreground")}>{p.sulPrima ? testoPercentuale(p.sulPrima) : ""}</span>
              </li>;
            })}</ol>
          </Riquadro>
          <Riquadro titolo="Affidabilità dei numeri">
            <ul className="space-y-1.5 p-3 text-xs sm:px-4">
              <li>Osservato il {new Date(data.osservato_il).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}, fuso Europe/Rome.</li>
              {modo === "coorte" && data.maturi !== null && <li className={data.maturi < data.lead ? "font-medium text-amber-800 dark:text-amber-300" : undefined}>
                {data.maturi === data.lead ? `Coorte matura: tutti i ${formatCount(data.lead)} lead hanno finito i ${finestra} giorni.` : `Coorte non ancora matura: ${formatCount(data.maturi)} lead su ${formatCount(data.lead)} hanno finito i ${finestra} giorni. Ordini e preventivi possono ancora salire: non spostare budget su questi numeri.`}</li>}
              {senzaEsito > 0 && <li>{formatCount(senzaEsito)} appuntamenti passati senza esito registrato: non sono assenze, ma abbassano gli «svolti».</li>}
              {data.ordini_scollegati > 0 && <li className="font-medium text-amber-800 dark:text-amber-300">{formatCount(data.ordini_scollegati)} ordini del periodo non sono collegati né a un'opportunità né a un preventivo: non si possono attribuire a nessuna campagna e qui non compaiono.</li>}
              <li>Validi e qualificati non sono registrati in modo uniforme nel CRM: non vengono stimati.</li>
              <li>Il valore è quello degli ordini confermati (non bozze), non fatturato né incassato. Le opportunità vinte sono contate a parte.</li>
            </ul>
          </Riquadro>
        </div>

        {canali.length > 1 && <Riquadro titolo="Per canale" conto={String(canali.length)} nota="Somme delle campagne di ogni canale: le percentuali sono ricalcolate sui totali, non mediate.">
          <Elenco etichetta="Percorso per canale" righe={canali} chiave={(r) => r.id} colonne={[
            { titolo: "Canale", posto: "testa", ordina: (r) => r.campagna, cella: (r) => <p className="font-semibold">{r.canale ? CANALE[r.canale] ?? r.canale : "Origine non nota"}</p> },
            ...colonne.filter((c) => c.titolo !== "Campagna"),
          ]} />
        </Riquadro>}
        <Riquadro titolo="Per campagna" conto={String(righe.length)}>
          {righe.length === 0 ? <Vuoto>Nessun lead e nessuna spesa nel periodo.</Vuoto> : <Elenco etichetta="Percorso per campagna" righe={righe} colonne={colonne} chiave={(r) => r.id} />}
        </Riquadro>
      </>}
      <ComeSiArriva riga={spiega?.riga ?? null} titolo={spiega?.titolo ?? ""} modo={modo} finestra={finestra} ordiniScollegati={spiega?.totale ? data?.ordini_scollegati : undefined} totale={spiega?.totale ?? false} chiudi={() => setSpiega(null)} />
    </div>
  );
}
