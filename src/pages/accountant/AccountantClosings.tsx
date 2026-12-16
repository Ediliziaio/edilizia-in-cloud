/** /commercialista/chiusure — per ogni cliente cosa manca per chiudere il mese o il trimestre. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { Barra, CercaStudio, FiltroPersona, riquadro, Scelta, StatoLettura, rigaFiltri } from "@/components/accountant/area/comuni";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useSEO } from "@/hooks/useSEO";
import { useAzioneStudio, useChiusure, useStudioClienti, useStudioColleghi } from "@/hooks/accountant/useAreaStudio";
import { useFiltriIndirizzo } from "@/hooks/accountant/useFiltriIndirizzo";
import { buildCommercialistaCompanyUrl } from "@/lib/commercialistaImpersonation";
import { avanzamento, cambiatoDopo, codiceUltimoMese, controlliDocumenti, CONTROLLI_MANUALI, coseAperte, periodiChiusura, periodoDaCodice, situazione, statoLipe, type PeriodoChiusura, type RigaChiusura, type SituazioneChiusura } from "@/lib/commercialista/chiusuraPeriodo";
import { contieneParole, seguitoDa, type ClienteStudio } from "@/lib/commercialista/clientiStudio";
import { creaCsv, dataBreve } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const SITUAZIONI: { value: SituazioneChiusura; label: string; gruppo: string; tono: string }[] = [
  { value: "da_lavorare", label: "Da lavorare", gruppo: "Da lavorare", tono: "text-amber-800 dark:text-amber-300" },
  { value: "pronta", label: "Pronta", gruppo: "Pronte", tono: "text-blue-700 dark:text-blue-300" },
  { value: "cambiata", label: "Cambiata dopo la chiusura", gruppo: "Cambiate", tono: "text-red-700 dark:text-red-300" },
  { value: "chiusa", label: "Chiusa", gruppo: "Chiuse", tono: "text-emerald-700 dark:text-emerald-300" },
];
/** Una riga per cliente: da 1280 px le spunte stanno in colonna, sotto si aprono col dettaglio. */
const colonne = "xl:grid xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1.25fr)_repeat(5,4.5rem)_9.5rem] xl:items-center xl:gap-x-3";

function Cliente({ r, cliente, responsabile, periodo, puoScrivere, returnTo, apertoSubito }: { r: RigaChiusura; cliente: ClienteStudio; responsabile?: string; periodo: PeriodoChiusura; puoScrivere: boolean; returnTo: string; apertoSubito: boolean }) {
  const salva = useAzioneStudio("studio_salva_chiusura");
  const [nota, setNota] = useState(r.nota ?? "");
  const [aperto, setAperto] = useState(apertoSubito);
  const chi = situazione(r, periodo), stato = SITUAZIONI.find((s) => s.value === chi)!, lipe = statoLipe(r, periodo), chiusa = r.stato === "chiusa", cambi = cambiatoDopo(r);
  const controlli = controlliDocumenti(r), problemi = controlli.filter((c) => c.quanti > 0), aPosto = controlli.filter((c) => c.quanti === 0);
  const aperte = coseAperte(r), servaNota = !chiusa && aperte > 0 && nota.trim().length < 5, vuoto = r.emesse + r.ricevute === 0;
  const daFare = CONTROLLI_MANUALI.filter((c) => !r.controlli.includes(c.value)), idDettaglio = `chiusura-${r.company_id}`;
  const apri = (targetUrl: string) => buildCommercialistaCompanyUrl({ companyId: r.company_id, companyName: cliente.nome, returnTo, targetUrl });
  const manda = (c: { controlli?: string[]; stato?: string }, fatto?: string) => salva.mutate(
    { p_azienda: r.company_id, p_dal: periodo.dal, p_al: periodo.al, p_controlli: c.controlli ?? r.controlli, p_nota: nota, p_stato: c.stato ?? r.stato, p_revisione: r.revisione },
    { onSuccess: () => { if (fatto) toast.success(fatto); } });
  const chiudi = () => manda({ stato: "chiusa" }, `${periodo.label} chiuso per ${cliente.nome}`);
  const paginaIva = apri("/azienda/documenti?tab=fiscalita");
  return (
    <li className="break-inside-avoid">
      <div className={cn(colonne, "relative space-y-2 px-3 py-2.5 sm:px-4 xl:space-y-0")}>
        <div className="min-w-0 pr-28 xl:pr-0">
          <h3 className="break-words text-sm font-semibold"><Link className="hover:underline" to={`/commercialista/clienti/${r.company_id}`}>{cliente.nome}</Link></h3>
          <p className="text-xs text-muted-foreground">{[`${r.emesse} emesse, ${r.ricevute} ricevute`, responsabile && `segue ${responsabile}`].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="min-w-0 space-y-0.5 text-sm">
          {cambi.length > 0 && <p className="text-red-700 dark:text-red-300">Cambiato: {cambi.join(", ")}</p>}
          {(problemi.length > 0 || lipe === "manca") && <ul aria-label="Da sistemare" className="flex flex-wrap gap-x-3 gap-y-0.5 xl:block">
            {problemi.map((c) => <li key={c.chiave}><Link className={cn("hover:underline", chiusa ? "text-muted-foreground" : "font-medium text-amber-800 dark:text-amber-300")} to={apri(c.pagina)}>{c.testo}</Link></li>)}
            {lipe === "manca" && <li><Link className={cn("hover:underline", chiusa ? "text-muted-foreground" : "font-medium text-amber-800 dark:text-amber-300")} to={paginaIva}>LIPE da confermare</Link></li>}
          </ul>}
          {vuoto ? <p className="text-muted-foreground">Nessun documento nel periodo</p>
            : !problemi.length && lipe !== "manca" && !cambi.length && <p className="flex items-center gap-1.5 text-muted-foreground"><Check aria-hidden="true" className="size-4 shrink-0 text-emerald-700 dark:text-emerald-300" />Niente da sistemare</p>}
        </div>
        <p className={cn("text-xs text-muted-foreground xl:hidden print:hidden", aperto && "hidden")}>{daFare.length ? `Da spuntare: ${daFare.map((c) => c.breve).join(", ")}` : "Controlli dello studio tutti fatti"}</p>
        <fieldset disabled={!puoScrivere || salva.isPending || chiusa} className={cn("min-w-0 grid-cols-1 gap-x-4 text-sm sm:grid-cols-2 xl:contents print:grid print:grid-cols-3", aperto ? "grid" : "hidden")}>
          <legend className="sr-only">Controlli dello studio per {cliente.nome}</legend>
          {CONTROLLI_MANUALI.map((c) => (
            <label key={c.value} title={c.label} className="flex min-h-9 cursor-pointer items-center gap-2 has-[:disabled]:cursor-default xl:justify-center print:min-h-0">
              <input type="checkbox" className="size-4 shrink-0 cursor-[inherit] accent-blue-600" checked={r.controlli.includes(c.value)} onChange={(e) => manda({ controlli: e.target.checked ? [...r.controlli, c.value] : r.controlli.filter((x) => x !== c.value) })} />
              <span className="xl:sr-only">{c.label}</span>
            </label>
          ))}
        </fieldset>
        <div className="absolute right-2 top-1.5 flex items-center justify-end gap-1 !m-0 xl:static">
          {chi === "pronta" && puoScrivere && periodo.finito && !aperto
            ? <><Button size="sm" className="h-8 print:hidden" disabled={salva.isPending} aria-label={`Chiudi ${cliente.nome}`} onClick={chiudi}>Chiudi</Button><span className={cn("hidden text-xs font-medium print:inline", stato.tono)}>{stato.label}</span></>
            : <span className={cn("max-w-24 text-right text-xs font-medium leading-tight xl:max-w-none", stato.tono)}>{stato.label}</span>}
          <Button size="icon" variant="ghost" className="size-9 shrink-0 print:hidden" aria-expanded={aperto} aria-controls={idDettaglio} aria-label={`Dettaglio di ${cliente.nome}`} onClick={() => setAperto(!aperto)}>
            <ChevronDown aria-hidden="true" className={cn("size-4 transition-transform motion-reduce:transition-none", aperto && "rotate-180")} />
          </Button>
        </div>
        {!aperto && r.nota && <p className="break-words text-xs text-muted-foreground xl:col-span-full xl:pt-1">Nota: {r.nota}</p>}
      </div>
      {aperto && (
        <div id={idDettaglio} className="space-y-3 border-t bg-muted/30 px-3 py-3 text-sm sm:px-4">
          <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <dt className="text-muted-foreground">Già a posto</dt><dd>{aPosto.length ? aPosto.map((c) => c.testo).join(", ") : "Ancora niente"}</dd>
            {lipe && lipe !== "manca" && <><dt className="text-muted-foreground">LIPE</dt><dd><Link className="hover:underline" to={paginaIva}>{lipe === "inviata" ? "Inviata" : "Confermata, da inviare"}</Link></dd></>}
            {r.mesi_chiusi_azienda > 0 && <><dt className="text-muted-foreground">Nel gestionale</dt><dd>{periodo.tipo === "mese" ? "L'azienda ha già chiuso questo mese IVA" : `L'azienda ha chiuso ${r.mesi_chiusi_azienda} mesi IVA su 3`}</dd></>}
            {chiusa && r.chiusa_il && <><dt className="text-muted-foreground">Chiusa</dt><dd>{r.chiusa_da ? `Da ${r.chiusa_da}, ` : ""}il {dataBreve(r.chiusa_il)}</dd></>}
          </dl>
          {vuoto && !chiusa && <p>Prima di chiudere verifica che le fatture siano arrivate.</p>}
          {puoScrivere ? (
            <div className="flex flex-wrap items-center gap-2">
              <Input aria-label={`Nota della chiusura di ${cliente.nome}`} maxLength={2000} value={nota} onChange={(e) => setNota(e.target.value)} placeholder={aperte > 0 && !chiusa ? "Per chiudere con cose da sistemare, scrivi il motivo" : "Nota della chiusura"} className="h-9 min-w-0 flex-[1_1_14rem] bg-background" />
              {nota.trim() !== (r.nota ?? "") && <Button size="sm" variant="outline" className="h-9" disabled={salva.isPending} onClick={() => manda({}, "Nota salvata")}>Salva nota</Button>}
              {chiusa ? <Button size="sm" variant="outline" className="h-9 print:hidden" disabled={salva.isPending} onClick={() => manda({ stato: "aperta" }, "Periodo riaperto")}>Riapri</Button>
                : <Button size="sm" className="h-9 print:hidden" disabled={salva.isPending || !periodo.finito || servaNota} onClick={chiudi}>Chiudi periodo</Button>}
            </div>
          ) : r.nota && <p className="break-words">Nota: {r.nota}</p>}
          {puoScrivere && !chiusa && daFare.length > 0 && <p className="text-xs text-muted-foreground">Non ancora spuntati: {daFare.map((c) => c.label.toLowerCase().replace("iva", "IVA").replace("f24", "F24")).join(", ")}. Puoi chiudere lo stesso.</p>}
        </div>
      )}
    </li>
  );
}

export default function AccountantClosings() {
  useSEO({ title: "Chiusura del periodo", noindex: true });
  const { params, valore, cambia } = useFiltriIndirizzo();
  const scelto = periodoDaCodice(valore("periodo"));
  const periodo = scelto && scelto.tipo !== "anno" ? scelto : periodoDaCodice(codiceUltimoMese())!;
  const { mesi, trimestri } = periodiChiusura();
  const vicini = periodo.tipo === "mese" ? mesi : trimestri, posto = vicini.findIndex((p) => p.codice === periodo.codice);
  const prima = posto >= 0 ? vicini[posto + 1] : undefined, dopo = posto > 0 ? vicini[posto - 1] : undefined;
  const elenco = useStudioClienti(), chiusure = useChiusure(periodo.dal, periodo.al), colleghi = useStudioColleghi();
  const returnTo = `/commercialista/chiusure${params.size ? `?${params}` : ""}`;
  const nomi = new Map(colleghi.colleghi.map((c) => [c.user_id, c.nome])), perId = new Map((chiusure.data ?? []).map((r) => [r.company_id, r]));
  const base = elenco.clienti.flatMap((cliente) => {
    const r = perId.get(cliente.company_id);
    return r && (!valore("cliente") || cliente.company_id === valore("cliente")) && seguitoDa(cliente.responsabile, valore("chi"), colleghi.io?.user_id) && contieneParole(valore("q"), cliente.nome, cliente.piva, cliente.citta)
      ? [{ r, cliente, s: situazione(r, periodo) }] : [];
  });
  const righe = base.filter((x) => !valore("stato") || x.s === valore("stato"));
  const chiuse = base.filter((x) => x.r.stato === "chiusa").length;
  const attivi = ["q", "cliente", "chi", "stato"].some((k) => valore(k));
  const q = { isPending: elenco.isPending || chiusure.isPending, isError: elenco.isError || chiusure.isError, error: elenco.error ?? chiusure.error, refetch: () => { elenco.refetch(); void chiusure.refetch(); } };
  const esporta = () => scaricaCsv(`chiusure-${periodo.codice}.csv`, creaCsv(
    ["Cliente", "Segue", "Situazione", "Passi fatti", "Passi totali", "Emesse", "Ricevute", "Scartate SdI", "Bozze", "Da contabilizzare", "Senza importi", "Possibili doppioni", ...CONTROLLI_MANUALI.map((c) => c.label), "Nota", "Chiusa da", "Chiusa il"],
    righe.map(({ r, cliente, s }) => { const a = avanzamento(r, periodo); return [cliente.nome, nomi.get(cliente.responsabile ?? "") ?? "", SITUAZIONI.find((x) => x.value === s)!.label, a.fatti, a.totale, r.emesse, r.ricevute, r.scartate, r.bozze, r.da_contabilizzare, r.senza_importi, r.possibili_doppioni,
      ...CONTROLLI_MANUALI.map((c) => (r.controlli.includes(c.value) ? "Sì" : "No")), r.nota, r.chiusa_da, r.chiusa_il ? dataBreve(r.chiusa_il) : ""]; })));
  return (
    <div className="space-y-4">
      <StudioPageHeader title="Chiusura del periodo" icon={ClipboardCheck} description={`${periodo.label}, dal ${dataBreve(periodo.dal)} al ${dataBreve(periodo.al)}`} action={
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="outline" className="gap-1.5" disabled={!righe.length} onClick={esporta}><Download aria-hidden="true" className="size-4" /> Excel</Button>
          <Button variant="outline" className="gap-1.5" disabled={!righe.length} onClick={() => window.print()}><Printer aria-hidden="true" className="size-4" /> Stampa</Button>
        </div>} />
      <div className={rigaFiltri}>
        <div className="flex items-center gap-1">
          <Button size="icon" variant="outline" className="size-9 shrink-0" disabled={!prima} aria-label={prima ? `Vai a ${prima.label}` : "Nessun periodo precedente"} onClick={() => prima && cambia({ periodo: prima.codice })}><ChevronLeft aria-hidden="true" className="size-4" /></Button>
          <Scelta className="flex-1 font-medium sm:flex-none" aria-label="Periodo da chiudere" value={periodo.codice} onChange={(e) => cambia({ periodo: e.target.value })}>
            {![...mesi, ...trimestri].some((p) => p.codice === periodo.codice) && <option value={periodo.codice}>{periodo.label}</option>}
            <optgroup label="Mesi">{mesi.map((p) => <option key={p.codice} value={p.codice}>{p.label}</option>)}</optgroup>
            <optgroup label="Trimestri">{trimestri.map((p) => <option key={p.codice} value={p.codice}>{p.label}</option>)}</optgroup>
          </Scelta>
          <Button size="icon" variant="outline" className="size-9 shrink-0" disabled={!dopo} aria-label={dopo ? `Vai a ${dopo.label}` : "Nessun periodo successivo"} onClick={() => dopo && cambia({ periodo: dopo.codice })}><ChevronRight aria-hidden="true" className="size-4" /></Button>
        </div>
        <CercaStudio etichetta="Cerca cliente" valore={valore("q")} onChange={(v) => cambia({ q: v })} />
        <FiltroPersona valore={valore("chi")} onChange={(v) => cambia({ chi: v })} colleghi={colleghi.colleghi} />
        {attivi && <Button size="sm" variant="ghost" onClick={() => cambia({ q: "", cliente: "", chi: "", stato: "" })}>Azzera filtri</Button>}
      </div>
      <StatoLettura q={q}>
        {!periodo.finito && <p className="text-sm text-amber-800 dark:text-amber-300">Il periodo è ancora in corso: puoi preparare i controlli, la chiusura si fa dopo il {dataBreve(periodo.al)}.</p>}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div role="group" aria-label="Situazione" className="flex flex-wrap gap-1">
            {[{ value: "", gruppo: "Tutti i clienti", n: base.length }, ...SITUAZIONI.map((x) => ({ value: x.value as string, gruppo: x.gruppo, n: base.filter((b) => b.s === x.value).length }))].map((g) => {
              const scelta = valore("stato") === g.value;
              return <button key={g.value} type="button" aria-pressed={scelta} onClick={() => cambia({ stato: g.value })} className={cn("h-9 shrink-0 whitespace-nowrap rounded-md px-2.5 text-sm sm:px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", scelta ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted")}>{g.gruppo} <span className="tabular-nums">{g.n}</span></button>;
            })}
          </div>
          <span className="flex items-center gap-2 text-sm"><Barra etichetta="Clienti chiusi" fatti={chiuse} totale={base.length} className="w-28" /><span className="tabular-nums">{chiuse} di {base.length} chiusi</span></span>
        </div>
        {righe.length === 0 ? <p className="rounded-xl border bg-card p-5 text-sm">{attivi ? "Nessun cliente con questi filtri." : "Nessuna delega attiva."}</p> : (
          <div className={cn(riquadro, "overflow-hidden")}>
          <div aria-hidden="true" className={cn(colonne, "hidden border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground")}>
            <span>Cliente</span><span>Da sistemare</span>{CONTROLLI_MANUALI.map((c) => <span key={c.value} className="text-center">{c.breve}</span>)}<span className="pr-10 text-right">Situazione</span>
          </div>
          <ul aria-label="Clienti" className="divide-y">{righe.map(({ r, cliente }) => <Cliente key={`${r.company_id}|${periodo.codice}`} r={r} cliente={cliente} responsabile={nomi.get(cliente.responsabile ?? "")} periodo={periodo} puoScrivere={colleghi.puoScrivere} returnTo={returnTo} apertoSubito={valore("cliente") === r.company_id} />)}</ul>
          </div>
        )}
        <p className="text-xs text-muted-foreground">La chiusura è un appunto dello studio: non blocca le registrazioni nel gestionale del cliente. I possibili doppioni sono quelli ancora da risolvere, di qualsiasi periodo.</p>
      </StatoLettura>
    </div>
  );
}
