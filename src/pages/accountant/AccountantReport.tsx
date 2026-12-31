import { Lettura } from "@/components/portali/Lettura";
import { studio } from "@/lib/portali/lettura";
/**
 * /commercialista/report — il report del periodo per il titolare dell'impresa, una pagina da stampare.
 * Numeri del periodo con il confronto sull'anno prima, copertura dei dati, scaduti per fascia, tre criticità
 * scelte dallo studio con azione, responsabile e scadenza, e un commento. I numeri non si salvano: si rileggono
 * ogni volta. La logica sta in lib/commercialista/reportTitolare.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Download, FileText, Printer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { collegamento, riquadro, Scelta, StatoLettura } from "@/components/accountant/area/comuni";
import { useSEO } from "@/hooks/useSEO";
import { useAccountantFirm } from "@/hooks/accountant/useAccountantPortalData";
import {
  useAndamentoCliente, useAzioneStudio, useChiusure, useMovimentiDaRiconciliare, usePerimetroClienti, useReportCliente, useRevisione,
  useScadutiCliente, useScadutiFasce, useStudioClienti, useStudioColleghi,
} from "@/hooks/accountant/useAreaStudio";
import { useFiltriIndirizzo } from "@/hooks/accountant/useFiltriIndirizzo";
import { buildCommercialistaCompanyUrl } from "@/lib/commercialistaImpersonation";
import { codiceUltimoMese, periodiChiusura, periodoDaCodice, type PeriodoChiusura } from "@/lib/commercialista/chiusuraPeriodo";
import type { CollegaStudio } from "@/lib/commercialista/clientiStudio";
import { controlliRevisione } from "@/lib/commercialista/revisioneMese";
import {
  coperturaDati, criticitaIniziali, criticitaProposte, erroriCriticita, fasceVerso, numeriPeriodo, testoVariazione,
  type CriticitaProposta, type CriticitaReport, type NumeriPeriodo, type ReportSalvato, type RigaFascia,
} from "@/lib/commercialista/reportTitolare";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { creaCsv, dataBreve } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const MESI = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];
const ora = (ms: number) => new Date(ms).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const vuota = (): CriticitaReport => ({ chiave: "a_mano", titolo: "", motivo: "", azione: "", responsabile: "impresa", scadenza: null });

function chiFa(r: string, colleghi: CollegaStudio[]) {
  return r === "impresa" ? "L’impresa" : r === "studio" ? "Lo studio" : colleghi.find((c) => c.user_id === r)?.nome ?? "Lo studio";
}

/** Una riga «Fatturato» o «Acquisti»: periodo, anno prima, variazione, IVA e totale documenti a parte. */
function RigaNumeri({ titolo, ora: adesso, prima, v, fonte }: { titolo: string; ora: NumeriPeriodo["emesse"]; prima: NumeriPeriodo["emesse"] | null; v: number | null; fonte: string }) {
  return (
    <tr className="border-t align-top">
      <th scope="row" className="py-2 pr-3 text-left font-medium">{titolo}<span className="block text-xs font-normal text-muted-foreground">{formatCount(adesso.documenti)} documenti</span></th>
      <td data-voce="Imponibile" className="py-2 pr-3 text-right tabular-nums font-semibold">{formatCurrency(adesso.imponibile)}</td>
      <td data-voce="Anno prima" className="py-2 pr-3 text-right tabular-nums text-muted-foreground">{prima ? formatCurrency(prima.imponibile) : "—"}</td>
      <td data-voce="Variazione" className={cn("py-2 pr-3 text-right tabular-nums", v !== null && v < 0 && "text-red-700 dark:text-red-300")}>{testoVariazione(v)}</td>
      <td data-voce="IVA fatture" className="py-2 pr-3 text-right tabular-nums">{formatCurrency(adesso.iva)}</td>
      <td data-voce="Totale documenti" className="py-2 pr-3 text-right tabular-nums">{formatCurrency(adesso.imponibile + adesso.iva)}</td>
      <td className="py-2 text-right print:hidden"><Link className={cn(collegamento, "text-xs")} to={fonte}>Fonte</Link></td>
    </tr>
  );
}

function Scaduti({ titolo, verso, fasce, scaduti, fonte }: { titolo: string; verso: "entrata" | "uscita"; fasce: RigaFascia[] | null; scaduti: { totale: number } | null; fonte: string }) {
  const f = fasce ? fasceVerso(fasce, verso) : null;
  return (
    <div className="min-w-0">
      <h3 className="flex items-baseline justify-between gap-2 text-sm font-medium">{titolo}
        <span className="tabular-nums">{f ? formatCurrency(f.totale) : scaduti ? formatCurrency(scaduti.totale) : "—"}</span></h3>
      {f ? (
        <ul className="mt-1 space-y-0.5 text-xs">{f.fasce.map((x) => <li key={x.value} className="flex justify-between gap-2"><span className="text-muted-foreground">{x.label}{x.quante ? ` · ${x.quante}` : ""}</span><span className="tabular-nums">{formatCurrency(x.residuo)}</span></li>)}</ul>
      ) : <p className="mt-1 text-xs text-muted-foreground">{scaduti ? "Totale senza fasce di ritardo: la lettura per fascia non è ancora attiva." : "Non letto."}</p>}
      <Link className={cn(collegamento, "mt-1 inline-block text-xs print:hidden")} to={fonte}>Fonte</Link>
    </div>
  );
}

/** Le criticità come le legge il titolare: anche quello che si stampa. */
function CriticitaTesto({ c, colleghi }: { c: CriticitaReport[]; colleghi: CollegaStudio[] }) {
  if (!c.length) return <p className="text-sm text-muted-foreground">Nessuna criticità segnalata per il periodo.</p>;
  return (
    <ol className="space-y-3 text-sm">{c.map((x, i) => (
      <li key={i} className="break-inside-avoid">
        <p className="font-semibold">{i + 1}. {x.titolo}</p>
        <p>{x.motivo}</p>
        {(x.azione || x.scadenza) && <p className="text-muted-foreground"><b className="font-medium text-foreground">Cosa fare:</b> {x.azione || "da decidere"} · {chiFa(x.responsabile, colleghi)}{x.scadenza ? ` entro il ${dataBreve(x.scadenza)}` : ""}</p>}
      </li>))}
    </ol>
  );
}

function Editor({ numeri, azienda, periodo, salvato, proposte, colleghi, puoScrivere, salvabile, apri }: {
  numeri: NumeriPeriodo; azienda: string; periodo: PeriodoChiusura; salvato: ReportSalvato | null; proposte: CriticitaProposta[]; colleghi: CollegaStudio[];
  puoScrivere: boolean; salvabile: boolean; apri: (pagina: string) => string;
}) {
  const salva = useAzioneStudio("studio_report_salva"), consegna = useAzioneStudio("studio_report_consegnato");
  const [critiche, setCritiche] = useState<CriticitaReport[]>(() => criticitaIniziali(salvato, proposte));
  const [commento, setCommento] = useState(salvato?.commento ?? "");
  const cambiato = JSON.stringify(critiche) !== JSON.stringify(salvato?.criticita ?? null) || commento.trim() !== (salvato?.commento ?? "");
  const errori = erroriCriticita(critiche);
  const scelte = new Set(critiche.map((c) => c.chiave));
  const libere = proposte.filter((p) => !scelte.has(p.chiave));
  const metti = (i: number, campi: Partial<CriticitaReport>) => setCritiche((v) => v.map((x, j) => (j === i ? { ...x, ...campi } : x)));
  const aggiungi = (chiave: string) => {
    const p = proposte.find((x) => x.chiave === chiave);
    setCritiche((v) => [...v, p ? (({ peso: _p, pagina: _g, ...c }) => c)(p) : vuota()]);
  };
  const base = { p_azienda: azienda, p_dal: periodo.dal, p_al: periodo.al };
  const persone = [{ id: "impresa", nome: "L’impresa" }, { id: "studio", nome: "Lo studio" }, ...colleghi.filter((c) => c.ruolo !== "viewer").map((c) => ({ id: c.user_id, nome: c.nome }))];

  return (
    <>
      <section aria-labelledby="criticita" className="space-y-3">
        <h2 id="criticita" className="text-base font-semibold">Le tre cose da guardare</h2>
        {puoScrivere && <div className="hidden print:block"><CriticitaTesto c={critiche} colleghi={colleghi} /></div>}
        {!puoScrivere ? <CriticitaTesto c={critiche} colleghi={colleghi} /> : (
          <div className="space-y-3 print:hidden">
            {critiche.map((c, i) => {
              const p = proposte.find((x) => x.chiave === c.chiave);
              return (
                <fieldset key={i} className="space-y-2 rounded-lg border p-3">
                  <legend className="px-1 text-xs text-muted-foreground">Criticità {i + 1}{p?.pagina && <> · <Link className={collegamento} to={apri(p.pagina)}>vedi nell’azienda</Link></>}</legend>
                  <div className="flex gap-2">
                    <Input aria-label={`Titolo della criticità ${i + 1}`} maxLength={200} value={c.titolo} onChange={(e) => metti(i, { titolo: e.target.value })} className="h-9 font-medium" />
                    <Button type="button" size="icon" variant="ghost" className="size-9 shrink-0" aria-label={`Togli la criticità ${i + 1}`} onClick={() => setCritiche((v) => v.filter((_, j) => j !== i))}><Trash2 aria-hidden="true" className="size-4" /></Button>
                  </div>
                  <Textarea aria-label={`Motivo della criticità ${i + 1}`} rows={2} maxLength={1000} value={c.motivo} onChange={(e) => metti(i, { motivo: e.target.value })} placeholder="Perché conta, con i numeri" />
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_11rem_10rem]">
                    <Input aria-label={`Azione della criticità ${i + 1}`} maxLength={1000} value={c.azione} onChange={(e) => metti(i, { azione: e.target.value })} placeholder="Cosa fare" className="h-9" />
                    <Scelta aria-label={`Chi se ne occupa, criticità ${i + 1}`} value={c.responsabile} onChange={(e) => metti(i, { responsabile: e.target.value })}>
                      {persone.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
                    </Scelta>
                    <Input type="date" aria-label={`Entro quando, criticità ${i + 1}`} value={c.scadenza ?? ""} onChange={(e) => metti(i, { scadenza: e.target.value || null })} className="h-9" />
                  </div>
                </fieldset>
              );
            })}
            {critiche.length < 3 && (
              <Scelta aria-label="Aggiungi una criticità" value="" onChange={(e) => e.target.value && aggiungi(e.target.value)} className="max-w-full">
                <option value="">{critiche.length ? "Aggiungi una criticità…" : "Scegli una criticità…"}</option>
                {libere.map((p) => <option key={p.chiave} value={p.chiave}>{p.titolo}</option>)}
                <option value="a_mano">Scritta a mano</option>
              </Scelta>
            )}
            {proposte.length === 0 && <p className="text-xs text-muted-foreground">I numeri letti non suggeriscono criticità: se ce n’è una, scrivila a mano.</p>}
          </div>
        )}
      </section>

      <section aria-labelledby="commento" className="space-y-2">
        <h2 id="commento" className="text-base font-semibold">Commento dello studio</h2>
        <Lettura righe={studio(numeri)} spazio={3999-commento.length} aggiungi={puoScrivere ? testo=>setCommento(c=>[c,testo].filter(Boolean).join("\n")) : undefined} />
        {puoScrivere && <Textarea aria-label="Commento dello studio" rows={4} maxLength={4000} value={commento} onChange={(e) => setCommento(e.target.value)} className="print:hidden" placeholder="Cosa dire al titolare, in poche righe" />}
        <p className={cn("whitespace-pre-wrap text-sm", puoScrivere && "hidden print:block")}>{commento.trim() || "Nessun commento."}</p>
      </section>

      {puoScrivere && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-3 print:hidden">
          {salvabile ? <>
            <Button disabled={!cambiato || errori.length > 0 || salva.isPending} onClick={() => salva.mutate({ ...base, p_commento: commento, p_criticita: critiche, p_revisione: salvato?.revisione ?? 0 })}>Salva bozza</Button>
            {salvato && !cambiato && salvato.stato === "bozza" && <Button variant="outline" disabled={consegna.isPending} onClick={() => consegna.mutate({ ...base, p_revisione: salvato.revisione })}>Segna come consegnato</Button>}
          </> : <p className="text-sm text-muted-foreground">Il salvataggio del report non è ancora attivo su questo server: si può preparare e stampare.</p>}
          {cambiato && errori.length > 0 && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{errori.join(" ")}</p>}
          {salvato && <p className="text-xs text-muted-foreground">
            {salvato.stato === "consegnato" && salvato.consegnato_il ? `Consegnato il ${dataBreve(salvato.consegnato_il)}${salvato.consegnato_da ? ` da ${salvato.consegnato_da}` : ""}.` : "Bozza."}
            {salvato.aggiornato_il && ` Salvato il ${dataBreve(salvato.aggiornato_il)}${salvato.aggiornato_da ? ` da ${salvato.aggiornato_da}` : ""}.`}
            {cambiato && " Ci sono modifiche non salvate."}
          </p>}
        </div>
      )}
    </>
  );
}

export default function AccountantReport() {
  useSEO({ title: "Report per il titolare", noindex: true });
  const { params, valore, cambia } = useFiltriIndirizzo();
  const scelto = periodoDaCodice(valore("periodo"));
  const periodo = scelto && scelto.tipo !== "anno" ? scelto : periodoDaCodice(codiceUltimoMese())!;
  const { mesi, trimestri } = periodiChiusura();
  const { data: firm } = useAccountantFirm();
  const elenco = useStudioClienti(), colleghi = useStudioColleghi();
  const cliente = elenco.clienti.find((c) => c.company_id === valore("cliente"));
  const id = cliente?.company_id;
  const anno = Number(periodo.dal.slice(0, 4));
  const andamento = useAndamentoCliente(id, anno), fasce = useScadutiFasce(id), scaduti = useScadutiCliente(id), report = useReportCliente(id, periodo.dal, periodo.al);
  const chiusure = useChiusure(periodo.dal, periodo.al), revisione = useRevisione(periodo.dal, periodo.al), perimetro = usePerimetroClienti(), banca = useMovimentiDaRiconciliare(periodo.al);

  const returnTo = `/commercialista/report${params.size ? `?${params}` : ""}`;
  const apri = (pagina: string) => buildCommercialistaCompanyUrl({ companyId: id ?? "", companyName: cliente?.nome ?? "Azienda", returnTo, targetUrl: pagina });
  const numeri = andamento.data ? numeriPeriodo(andamento.data, periodo) : null;
  const riga = chiusure.data?.find((r) => r.company_id === id);
  const bancaCliente = banca.isSuccess ? (banca.data ?? []).find((b) => b.company_id === id) ?? { da_lavorare: 0, con_proposta: 0 } : null;
  const controlli = riga && (revisione.isSuccess || revisione.assente)
    ? controlliRevisione(riga, (revisione.data ?? []).filter((x) => x.company_id === id), { banca: bancaCliente ?? undefined }, periodo, (perimetro.data ?? []).filter((x) => x.company_id === id))
    : null;
  const copertura = coperturaDati(controlli, numeri, riga?.stato === "chiusa");
  const righeFasce = fasce.isSuccess ? fasce.data ?? [] : null;
  const totScaduti = (v: "entrata" | "uscita") => (scaduti.isSuccess ? { totale: Number((scaduti.data ?? []).find((r) => r.verso === v)?.totale ?? 0) } : null);
  const proposte = criticitaProposte({ numeri, fasce: righeFasce, scaduti: scaduti.isSuccess ? scaduti.data ?? [] : null, controlli, banca: bancaCliente });
  const salvato = report.isSuccess ? (report.data ?? [])[0] ?? null : null;
  const letto = Math.max(andamento.dataUpdatedAt, chiusure.dataUpdatedAt, scaduti.dataUpdatedAt, fasce.dataUpdatedAt);
  const marchio = firm?.brand_logo_url;
  const pronto = !!numeri && (report.isSuccess || report.assente) && !scaduti.isPending && !fasce.isPending && !chiusure.isPending && !revisione.isPending && !banca.isPending && !perimetro.isPending;
  function esportaNumeri() {
    if (!cliente || !numeri) return;
    const righe = [
      { voce: "Fatturato", ora: numeri.emesse, prima: numeri.emessePrima, delta: numeri.varEmesse },
      { voce: "Acquisti", ora: numeri.ricevute, prima: numeri.ricevutePrima, delta: numeri.varRicevute },
    ];
    const nome = cliente.nome.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    scaricaCsv(`numeri-${nome}-${periodo.dal}-${periodo.al}.csv`, creaCsv(
      ["Cliente", "Dal", "Al", "Voce", "Documenti", "Imponibile", "IVA fatture", "Totale documenti", "Imponibile anno prima", "Variazione %"],
      righe.map(({ voce, ora, prima, delta }) => [cliente.nome, periodo.dal, periodo.al, voce, ora.documenti, ora.imponibile, ora.iva,
        Math.round((ora.imponibile + ora.iva) * 100) / 100, prima?.imponibile ?? null, delta]),
    ));
  }
  const nonLetti = [perimetro.isError && !perimetro.assente && "incarico",chiusure.isError && "revisione del periodo", revisione.isError && !revisione.assente && "controlli", banca.isError && !banca.assente && "movimenti bancari",
    scaduti.isError && fasce.isError && "scaduti", report.isError && !report.assente && "report salvato"].filter(Boolean);

  return (
    <div className="space-y-4">
      <div className="print:hidden"><StudioPageHeader title="Report per il titolare" icon={FileText} description="Una pagina per l’imprenditore: numeri del periodo, cosa manca, tre cose da guardare." action={
        cliente && <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="gap-1.5" disabled={!numeri || andamento.isError} onClick={esportaNumeri}><Download aria-hidden="true" className="size-4" /> Numeri in CSV</Button>
          <Button className="gap-1.5" disabled={!pronto || andamento.isError} onClick={() => window.print()}><Printer aria-hidden="true" className="size-4" /> Stampa o PDF</Button></div>} /></div>
      <div className="grid grid-cols-1 gap-2 print:hidden sm:flex sm:flex-wrap">
        <Scelta aria-label="Cliente" value={id ?? ""} onChange={(e) => cambia({ cliente: e.target.value })} className="sm:max-w-xs">
          <option value="">Scegli il cliente…</option>
          {elenco.clienti.map((c) => <option key={c.company_id} value={c.company_id}>{c.nome}</option>)}
        </Scelta>
        <Scelta aria-label="Periodo del report" value={periodo.codice} onChange={(e) => cambia({ periodo: e.target.value })}>
          {![...mesi, ...trimestri].some((p) => p.codice === periodo.codice) && <option value={periodo.codice}>{periodo.label}</option>}
          <optgroup label="Mesi">{mesi.map((p) => <option key={p.codice} value={p.codice}>{p.label}</option>)}</optgroup>
          <optgroup label="Trimestri">{trimestri.map((p) => <option key={p.codice} value={p.codice}>{p.label}</option>)}</optgroup>
        </Scelta>
      </div>

      <StatoLettura q={elenco}>
        {!cliente ? <p className={cn(riquadro, "p-5 text-sm")}>{valore("cliente") ? "Questo cliente non ha una delega attiva con lo studio." : "Scegli il cliente per preparare il report del periodo."}</p> : (
          <StatoLettura q={andamento}>
            {nonLetti.length > 0 && <p role="alert" className="text-sm text-amber-800 dark:text-amber-300 print:hidden">Non letti: {nonLetti.join(", ")}. Il report li mostra come mancanti, non come zero.</p>}
            <article aria-label={`Report di ${periodo.label} per ${cliente.nome}`} className={cn(riquadro, "report-portale space-y-5 p-4 sm:p-6 print:border-0 print:p-0")}>
              <header className="print:!flex flex flex-wrap items-start justify-between gap-3 border-b pb-3">
                <div className="min-w-0">
                  <p className="text-xs uppercase text-muted-foreground">{firm?.brand_name || firm?.name}</p>
                  <h2 className="break-words text-xl font-semibold">{cliente.nome}</h2>
                  <p className="text-sm">{periodo.label}, dal {dataBreve(periodo.dal)} al {dataBreve(periodo.al)}</p>
                  <p className="text-xs text-muted-foreground">Dati letti il {letto ? ora(letto) : "—"}{!periodo.finito && " · periodo ancora in corso"}{salvato?.stato === "consegnato" && " · consegnato"}</p>
                </div>
                {marchio && <img src={marchio} alt={firm?.brand_name || firm?.name || "Studio"} className="h-12 max-w-[10rem] object-contain" />}
              </header>

              <section aria-labelledby="copertura">
                <h2 id="copertura" className="text-base font-semibold">Quanto sono completi i dati <span className={cn("ml-1 text-sm font-medium", copertura.completa ? "text-emerald-700 dark:text-emerald-300" : "text-amber-800 dark:text-amber-300")}>{copertura.completa ? "Completi" : "Da completare"}</span></h2>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">{copertura.righe.map((r) => <li key={r}>{r}</li>)}</ul>
              </section>

              {numeri && (
                <section aria-labelledby="numeri">
                  <h2 id="numeri" className="text-base font-semibold">Numeri del periodo</h2>
                  <div className="overflow-x-auto">
                    <table className="numeri-studio mt-1 w-full text-sm">
                      <thead className="text-xs text-muted-foreground">
                        <tr><th className="py-1 pr-3 text-left font-normal">Imponibile, note di credito sottratte</th><th className="py-1 pr-3 text-right font-normal">{periodo.label}</th><th className="py-1 pr-3 text-right font-normal">Anno prima</th><th className="py-1 pr-3 text-right font-normal">Variazione</th><th className="py-1 pr-3 text-right font-normal">IVA</th><th className="py-1 pr-3 text-right font-normal">Totale documenti</th><th className="print:hidden" /></tr>
                      </thead>
                      <tbody>
                        <RigaNumeri titolo="Fatturato" ora={numeri.emesse} prima={numeri.emessePrima} v={numeri.varEmesse} fonte={apri("/azienda/documenti")} />
                        <RigaNumeri titolo="Acquisti" ora={numeri.ricevute} prima={numeri.ricevutePrima} v={numeri.varRicevute} fonte={apri("/azienda/documenti/fatture-ricevute")} />
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <Scaduti titolo="Crediti scaduti da incassare" verso="entrata" fasce={righeFasce} scaduti={totScaduti("entrata")} fonte={apri("/azienda/scadenzario")} />
                    <Scaduti titolo="Debiti scaduti da pagare" verso="uscita" fasce={righeFasce} scaduti={totScaduti("uscita")} fonte={apri("/azienda/scadenzario")} />
                  </div>
                  <p className="mt-3 text-xs text-muted-foreground">
                    Non in questo report, perché lo studio non li legge da qui: incassi e pagamenti del periodo, liquidità e previsione, margini delle commesse.
                    <span className="print:hidden"> Si vedono nell’azienda: <Link className={collegamento} to={apri("/azienda/tesoreria")}>Tesoreria</Link> · <Link className={collegamento} to={apri("/azienda/controllo-gestione")}>Controllo di gestione</Link>.</span>
                  </p>
                  <details className="mt-3 print:hidden">
                    <summary className="cursor-pointer text-sm font-medium">Dettaglio per mese</summary>
                    <div className="overflow-x-auto"><table className="mt-2 w-full text-xs">
                      <thead className="text-muted-foreground"><tr><th className="py-1 pr-2 text-left font-normal">Mese</th><th className="py-1 pr-2 text-right font-normal">Emesse</th><th className="py-1 pr-2 text-right font-normal">Imponibile emesso</th><th className="py-1 pr-2 text-right font-normal">Ricevute</th><th className="py-1 pr-2 text-right font-normal">Imponibile ricevuto</th><th className="py-1 text-right font-normal">Da contabilizzare</th></tr></thead>
                      <tbody>{numeri.mesi.map((m) => (
                        <tr key={m.mese} className="border-t"><td className="py-1 pr-2">{MESI[Number(m.mese.slice(5, 7)) - 1]}</td><td className="py-1 pr-2 text-right tabular-nums">{m.emesse}</td><td className="py-1 pr-2 text-right tabular-nums">{formatCurrency(Number(m.emesse_imponibile))}</td><td className="py-1 pr-2 text-right tabular-nums">{m.ricevute}</td><td className="py-1 pr-2 text-right tabular-nums">{formatCurrency(Number(m.ricevute_imponibile))}</td><td className="py-1 text-right tabular-nums">{m.da_contabilizzare}</td></tr>))}
                      </tbody>
                    </table></div>
                  </details>
                </section>
              )}

              {pronto && numeri ? (
                <Editor numeri={numeri} key={`${id}|${periodo.codice}|${salvato?.revisione ?? 0}`} azienda={id!} periodo={periodo} salvato={salvato} proposte={proposte}
                  colleghi={colleghi.colleghi} puoScrivere={colleghi.puoScrivere} salvabile={!report.assente} apri={apri} />
              ) : report.isError && !report.assente ? <Button variant="outline" onClick={() => void report.refetch()}>Riprova a leggere il report</Button> : <p className="text-sm text-muted-foreground">Caricamento delle criticità…</p>}

              <p className="border-t pt-2 text-xs text-muted-foreground">
                Fatturato e acquisti per data del documento, esclusi bozze, scarti e annullate; l’IVA è quella delle fatture, non l’importo da versare, che sta nella liquidazione.
                Gli scaduti sono il residuo ancora aperto alla data di oggi. Una variazione su un periodo a zero non è calcolabile.
              </p>
            </article>
          </StatoLettura>
        )}
      </StatoLettura>
    </div>
  );
}
