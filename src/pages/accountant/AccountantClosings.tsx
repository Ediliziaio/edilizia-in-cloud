/**
 * /commercialista/chiusure — la revisione del mese (o del trimestre) dello studio: per ogni cliente cinque
 * controlli, ognuno con stato, chi lo segue, chi l'ha verificato e su quali numeri. È organizzazione dello
 * studio: non chiude niente nel gestionale del cliente. La logica sta in lib/commercialista/revisioneMese.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Circle, CircleCheck, CircleDot, CircleSlash, ClipboardCheck, Copy, Download, Eye, Hourglass, Printer, RotateCcw, Send, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { Barra, CercaStudio, FiltroPersona, Gruppi, riquadro, Scelta, StatoLettura, rigaFiltri } from "@/components/accountant/area/comuni";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useSEO } from "@/hooks/useSEO";
import { useAzioneStudio, useChiusure, useMessaggiCliente, useMovimentiDaRiconciliare, usePerimetroClienti, useRevisione, useScadenzarioStudio, useStudioClienti, useStudioColleghi } from "@/hooks/accountant/useAreaStudio";
import { useFiltriIndirizzo } from "@/hooks/accountant/useFiltriIndirizzo";
import { buildCommercialistaCompanyUrl } from "@/lib/commercialistaImpersonation";
import { cambiatoDopo, codiceUltimoMese, periodiChiusura, periodoDaCodice, type PeriodoChiusura, type RigaChiusura, type SituazioneChiusura } from "@/lib/commercialista/chiusuraPeriodo";
import { contieneParole, seguitoDa, type ClienteStudio, type CollegaStudio } from "@/lib/commercialista/clientiStudio";
import {
  avanzamentoRevisione, CONTROLLI_REVISIONE, controlliRevisione, FILTRI_CONTROLLI, nelFiltro, puoVerificare, serveMotivo, situazioneRevisione,
  STATI_CONTROLLO, statoControllo, testoSollecito, type AltriNumeri, type ControlloRevisione, type RigaPerimetro, type RigaRevisione, type StatoControllo,
} from "@/lib/commercialista/revisioneMese";
import { eAperta, giorniDa, GIORNI_INDIETRO } from "@/lib/commercialista/scadenzarioStudio";
import { creaCsv, dataBreve, giornoIso } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const SITUAZIONI: { value: SituazioneChiusura; label: string; gruppo: string; tono: string }[] = [
  { value: "da_lavorare", label: "Da lavorare", gruppo: "Da lavorare", tono: "text-amber-800 dark:text-amber-300" },
  { value: "pronta", label: "Pronta da chiudere", gruppo: "Pronte", tono: "text-blue-700 dark:text-blue-300" },
  { value: "cambiata", label: "Cambiata dopo la chiusura", gruppo: "Cambiate", tono: "text-red-700 dark:text-red-300" },
  { value: "chiusa", label: "Chiusa", gruppo: "Chiuse", tono: "text-emerald-700 dark:text-emerald-300" },
];
const ICONE: Record<StatoControllo, LucideIcon> = {
  da_iniziare: Circle, in_lavorazione: CircleDot, attesa_impresa: Hourglass, da_verificare: Eye, verificato: CircleCheck, non_applicabile: CircleSlash,
};
/** Una riga per cliente: da 1280 px i cinque controlli stanno in colonna, sotto si leggono in una riga. */
const colonne = "xl:grid xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1.3fr)_repeat(5,5.5rem)_9.5rem] xl:items-center xl:gap-x-3";
const iniziali = (nome?: string) => (nome ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");

function IconaStato({ c, className }: { c: Pick<ControlloRevisione, "stato" | "riaperto">; className?: string }) {
  const Icona = c.riaperto.length ? RotateCcw : ICONE[c.stato];
  return <Icona aria-hidden="true" className={cn("size-4 shrink-0", c.riaperto.length ? "text-red-700 dark:text-red-300" : statoControllo(c.stato).tono, className)} />;
}

/** Chi verifica quando chi lavora non può: chi segue il cliente (o chi lo sostituisce oggi), altrimenti il primo amministratore. */
function verificatoreIdoneo(colleghi: CollegaStudio[], responsabile: string | null) {
  const segue = colleghi.find((c) => c.user_id === responsabile && c.ruolo !== "viewer");
  const sostituto = segue?.sostituito_da ? colleghi.find((c) => c.user_id === segue.sostituito_da) : undefined;
  return sostituto ?? segue ?? colleghi.find((c) => c.ruolo === "owner" || c.ruolo === "admin");
}

function Controllo({ c, r, periodo, cliente, chiusa, puoScrivere, verifica, colleghi, nomi, responsabile, apri }: {
  c: ControlloRevisione; r: RigaChiusura; periodo: PeriodoChiusura; cliente: ClienteStudio; chiusa: boolean; puoScrivere: boolean; verifica: boolean;
  colleghi: CollegaStudio[]; nomi: Map<string, string>; responsabile: string | null; apri: (url: string) => string;
}) {
  const salva = useAzioneStudio("studio_salva_controllo");
  const [stato, setStato] = useState<StatoControllo>(c.salvato);
  const [chi, setChi] = useState(c.riga?.assegnato_a ?? "");
  const [nota, setNota] = useState(c.riga?.motivo ?? "");
  const cambiato = stato !== c.salvato || chi !== (c.riga?.assegnato_a ?? "") || nota.trim() !== (c.riga?.motivo ?? "");
  // Un riaperto si riverifica: stesso stato salvato, ma va rifatta la fotografia.
  const riverifica = c.riaperto.length > 0 && stato === "verificato" && !cambiato;
  const manca = serveMotivo(stato, c) && nota.trim().length < 5;
  const idoneo = verificatoreIdoneo(colleghi, responsabile);
  const scegli = (s: StatoControllo) => {
    setStato(s);
    if (s === "da_verificare" && !verifica && !chi && idoneo) setChi(idoneo.user_id);
  };
  const manda = () => salva.mutate(
    { p_azienda: r.company_id, p_dal: periodo.dal, p_al: periodo.al, p_controllo: c.chiave, p_stato: stato, p_assegnato: chi || null, p_motivo: nota, p_revisione: c.riga?.revisione ?? 0 },
    { onSuccess: () => toast.success(`${c.label}: ${statoControllo(stato).label.toLowerCase()}`) });
  const id = `controllo-${r.company_id}-${c.chiave}`;
  return (
    <li className="grid gap-x-4 gap-y-2 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,21rem)]">
      <div className="min-w-0 space-y-1">
        <h4 id={id} className="flex flex-wrap items-center gap-x-2 font-medium">
          {c.label}
          <span className={cn("inline-flex items-center gap-1 text-xs font-medium", c.riaperto.length ? "text-red-700 dark:text-red-300" : statoControllo(c.stato).tono)}>
            <IconaStato c={c} className="size-3.5" />{c.riaperto.length ? "Riaperto" : statoControllo(c.stato).label}
          </span>
        </h4>
        {c.riaperto.length > 0 && <p className="text-red-700 dark:text-red-300">Cambiato dopo la verifica{c.riga?.verificato_il ? ` del ${dataBreve(c.riga.verificato_il)}` : ""}: {c.riaperto.join(", ")}</p>}
        {c.segnali.length > 0 && <ul aria-label={`Da sistemare in ${c.label}`} className="flex flex-wrap gap-x-3 gap-y-0.5">
          {c.segnali.map((s) => <li key={s.chiave}><Link className="font-medium text-amber-800 hover:underline dark:text-amber-300" to={s.studio ? s.pagina : apri(s.pagina)}>{s.testo}</Link></li>)}
        </ul>}
        {c.info.length > 0 && <p className="text-muted-foreground">{c.info.join(" · ")}</p>}
        {!c.segnali.length && !c.info.length && <p className="text-muted-foreground">Controlla: {c.cosa}.</p>}
        {c.salvato === "verificato" && c.riga?.verificato_il && <p className="text-xs text-muted-foreground">
          Verificato da {c.riga.verificato_da ?? "un collega"} il {dataBreve(c.riga.verificato_il)}
          {c.riga.fonti && Object.keys(c.riga.fonti).length > 0 && <> · numeri di allora: {Object.entries(c.riga.fonti).map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`).join(", ")}</>}
        </p>}
        {c.fuoriIncarico && <p className="text-xs text-muted-foreground">
          {c.riga ? "Fuori incarico per questo cliente, ma in questo periodo vale lo stato scelto qui" : `Fuori incarico: ${c.fuoriIncarico.motivo}`}
          {c.fuoriIncarico.deciso_il && ` · deciso${c.fuoriIncarico.deciso_da ? ` da ${c.fuoriIncarico.deciso_da}` : ""} il ${dataBreve(c.fuoriIncarico.deciso_il)}`}
          {" · "}<Link className="underline" to={`/commercialista/clienti/${encodeURIComponent(r.company_id)}#incarico`}>cambia nella scheda</Link>
        </p>}
        {c.spuntaVecchia && <p className="text-xs text-muted-foreground">Spuntato prima della revisione per controlli: non si sa chi l’ha verificato né su quali numeri.</p>}
        {c.riga?.motivo && <p className="break-words text-xs">{c.salvato === "non_applicabile" ? "Motivo" : "Nota"}: {c.riga.motivo}</p>}
        {c.salvato === "attesa_impresa" && c.riga?.sollecitato_il && <p className="text-xs text-muted-foreground">Sollecitato il {dataBreve(c.riga.sollecitato_il)}</p>}
        {!puoScrivere && c.riga?.assegnato_a && <p className="text-xs text-muted-foreground">Lo segue {nomi.get(c.riga.assegnato_a) ?? "un collega"}</p>}
      </div>
      {puoScrivere && (
        <fieldset disabled={chiusa || salva.isPending} aria-labelledby={id} className="grid min-w-0 grid-cols-[minmax(0,11.5rem)_minmax(0,1fr)] gap-2 self-start">
          <Scelta aria-label={`Stato di ${c.label} per ${cliente.nome}`} className="w-full" value={stato} onChange={(e) => scegli(e.target.value as StatoControllo)}>
            {STATI_CONTROLLO.map((s) => <option key={s.value} value={s.value} disabled={s.value === "verificato" && (!verifica || !periodo.finito)}>
              {s.label}{s.value === "verificato" && !verifica ? " (lo fa chi segue il cliente)" : s.value === "verificato" && !periodo.finito ? " (a periodo finito)" : ""}
            </option>)}
          </Scelta>
          <Scelta aria-label={`Chi segue ${c.label} per ${cliente.nome}`} className="w-full" value={chi} onChange={(e) => setChi(e.target.value)}>
            <option value="">Nessuno</option>
            {colleghi.filter((x) => x.ruolo !== "viewer").map((x) => <option key={x.user_id} value={x.user_id}>{x.sono_io ? `${x.nome} (io)` : x.nome}</option>)}
          </Scelta>
          {(cambiato || riverifica) && <>
            <Input aria-label={`Nota di ${c.label} per ${cliente.nome}`} maxLength={1000} value={nota} onChange={(e) => setNota(e.target.value)} className="col-span-2 h-9 bg-background"
              placeholder={stato === "non_applicabile" ? "Perché non si applica" : manca ? "Restano cose aperte: scrivi perché" : "Nota (facoltativa)"} />
            <Button size="sm" className="col-span-2 h-9" disabled={manca || (!cambiato && !riverifica)} onClick={manda}>{riverifica ? "Verifica di nuovo" : "Salva"}</Button>
          </>}
          {stato === "da_verificare" && !verifica && idoneo && <p className="col-span-2 text-xs text-muted-foreground">Lo verifica {idoneo.sono_io ? "tu" : idoneo.nome}.</p>}
        </fieldset>
      )}
    </li>
  );
}

function Cliente({ r, righe, esclusi, altri, cliente, responsabile, periodo, colleghi, io, puoScrivere, attiva, returnTo, apertoSubito }: {
  r: RigaChiusura; righe: RigaRevisione[]; esclusi: RigaPerimetro[]; altri: AltriNumeri; cliente: ClienteStudio; responsabile?: string; periodo: PeriodoChiusura;
  colleghi: CollegaStudio[]; io?: CollegaStudio; puoScrivere: boolean; attiva: boolean; returnTo: string; apertoSubito: boolean;
}) {
  const salva = useAzioneStudio("studio_salva_chiusura"), sollecita = useAzioneStudio("studio_revisione_sollecitata"), scrivi = useAzioneStudio("studio_scrivi_messaggio");
  const [nota, setNota] = useState(r.nota ?? "");
  const [aperto, setAperto] = useState(apertoSubito);
  const [vediSollecito, setVediSollecito] = useState(false);
  const controlli = controlliRevisione(r, righe, altri, periodo, esclusi), chi = situazioneRevisione(r, controlli), stato = SITUAZIONI.find((s) => s.value === chi)!;
  const a = avanzamentoRevisione(controlli), chiusa = r.stato === "chiusa", cambi = cambiatoDopo(r), segnali = controlli.flatMap((c) => c.segnali.map((s) => ({ ...s, c })));
  const daChiarire = a.fatti < a.totale || segnali.length > 0, servaNota = !chiusa && daChiarire && nota.trim().length < 5;
  const nomi = new Map(colleghi.map((c) => [c.user_id, c.nome])), verifica = puoVerificare(io, cliente.responsabile);
  const sollecito = testoSollecito(cliente.nome, periodo, controlli), ultimoSollecito = righe.map((x) => x.sollecitato_il).filter(Boolean).sort().at(-1);
  const idDettaglio = `chiusura-${r.company_id}`;
  const apri = (targetUrl: string) => buildCommercialistaCompanyUrl({ companyId: r.company_id, companyName: cliente.nome, returnTo, targetUrl });
  const manda = (c: { stato?: string }, fatto?: string) => salva.mutate(
    { p_azienda: r.company_id, p_dal: periodo.dal, p_al: periodo.al, p_controlli: r.controlli, p_nota: nota, p_stato: c.stato ?? r.stato, p_revisione: r.revisione },
    { onSuccess: () => { if (fatto) toast.success(fatto); } });
  const chiudi = () => manda({ stato: "chiusa" }, `Revisione di ${periodo.label.toLowerCase()} chiusa per ${cliente.nome}`);
  const copia = async () => {
    try { await navigator.clipboard.writeText(sollecito!); toast.success("Sollecito copiato: incollalo nel messaggio all’impresa"); }
    catch { toast.error("Non riesco a copiare: seleziona il testo e copialo a mano"); }
  };
  const inviato = () => sollecita.mutate({ p_azienda: r.company_id, p_dal: periodo.dal, p_al: periodo.al }, { onSuccess: () => { toast.success("Sollecito segnato"); setVediSollecito(false); } });
  // Il sollecito parte anche come messaggio dentro l'app (proposta 20291218100000): l'impresa lo trova nelle impostazioni, e la
  // risposta torna nella scheda del cliente. Lo stesso testo già mandato e non ancora letto non si rimanda: sarebbe un doppione.
  const messaggi = useMessaggiCliente(vediSollecito ? r.company_id : undefined);
  const giaMandato = messaggi.data?.filter((m) => m.da_studio && m.testo === sollecito).sort((x, y) => y.creato_il.localeCompare(x.creato_il))[0];
  const nonLetto = !!giaMandato && !giaMandato.letto_il;
  const mandaAllImpresa = () => scrivi.mutate({ p_azienda: r.company_id, p_testo: sollecito }, {
    onSuccess: () => sollecita.mutate({ p_azienda: r.company_id, p_dal: periodo.dal, p_al: periodo.al }, {
      onSuccess: () => { toast.success(`Sollecito mandato a ${cliente.nome}: la risposta arriva nella scheda del cliente`); setVediSollecito(false); },
    }),
  });
  const riassunto = [`${a.fatti} di ${a.totale} conclusi`, ...STATI_CONTROLLO.filter((s) => s.value === "attesa_impresa" || s.value === "da_verificare").flatMap((s) => {
    const n = controlli.filter((c) => c.stato === s.value).length; return n ? [`${n} ${s.label.toLowerCase()}`] : [];
  }), ...(controlli.some((c) => c.riaperto.length) ? [`${controlli.filter((c) => c.riaperto.length).length} riaperti`] : [])].join(" · ");
  return (
    <li className="break-inside-avoid">
      <div className={cn(colonne, "relative space-y-2 px-3 py-2.5 sm:px-4 xl:space-y-0")}>
        <div className="min-w-0 pr-28 xl:pr-0">
          <h3 className="break-words text-sm font-semibold"><Link className="hover:underline" to={`/commercialista/clienti/${r.company_id}`}>{cliente.nome}</Link></h3>
          <p className="text-xs text-muted-foreground">{[`${r.emesse} emesse, ${r.ricevute} ricevute`, responsabile && `segue ${responsabile}`].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="min-w-0 space-y-0.5 text-sm">
          {cambi.length > 0 && <p className="text-red-700 dark:text-red-300">Cambiato dopo la chiusura: {cambi.join(", ")}</p>}
          {segnali.length > 0 && <ul aria-label="Da sistemare" className="flex flex-wrap gap-x-3 gap-y-0.5 xl:block">
            {segnali.map((s) => <li key={`${s.c.chiave}-${s.chiave}`}><Link className={cn("hover:underline", chiusa ? "text-muted-foreground" : "font-medium text-amber-800 dark:text-amber-300")} to={s.studio ? s.pagina : apri(s.pagina)}>{s.testo}</Link></li>)}
          </ul>}
          {!segnali.length && !cambi.length && <p className="flex items-center gap-1.5 text-muted-foreground"><Check aria-hidden="true" className="size-4 shrink-0 text-emerald-700 dark:text-emerald-300" />{r.emesse + r.ricevute === 0 ? "Nessun documento nel periodo" : "Niente da sistemare"}</p>}
        </div>
        <p className="text-xs text-muted-foreground xl:hidden">{riassunto}</p>
        <ul aria-label={`Controlli di ${cliente.nome}`} className="hidden xl:contents">
          {controlli.map((c) => {
            const persona = c.riga?.assegnato_a ? nomi.get(c.riga.assegnato_a) : undefined;
            const etichetta = `${c.label}: ${c.riaperto.length ? "riaperto" : statoControllo(c.stato).label.toLowerCase()}${persona ? `, lo segue ${persona}` : ""}`;
            return <li key={c.chiave} className="flex justify-center">
              <button type="button" title={etichetta} aria-label={etichetta} onClick={() => setAperto(true)}
                className="flex min-h-9 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-muted print:min-h-0">
                <IconaStato c={c} />{persona && <span aria-hidden="true">{iniziali(persona)}</span>}
              </button>
            </li>;
          })}
        </ul>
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
        <div id={idDettaglio} className="space-y-2 border-t bg-muted/30 px-3 py-2 text-sm sm:px-4">
          <ol aria-label={`Controlli di ${cliente.nome}`} className="divide-y">
            {controlli.map((c) => <Controllo key={`${c.chiave}|${c.riga?.revisione ?? 0}|${c.spuntaVecchia}`} c={c} r={r} periodo={periodo} cliente={cliente} chiusa={chiusa}
              puoScrivere={puoScrivere && attiva} verifica={verifica} colleghi={colleghi} nomi={nomi} responsabile={cliente.responsabile} apri={apri} />)}
          </ol>
          {!attiva && <p className="text-xs text-muted-foreground">Lo stato per controllo non è ancora attivo su questo server: valgono le spunte della chiusura.</p>}
          {sollecito && puoScrivere && attiva && !chiusa && (
            <div className="space-y-2 border-t pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" className="h-9" aria-expanded={vediSollecito} onClick={() => setVediSollecito(!vediSollecito)}>Sollecito all’impresa</Button>
                <span className="text-xs text-muted-foreground">Un solo messaggio con tutto ciò che aspetti da {cliente.nome}{ultimoSollecito ? `; l’ultimo il ${dataBreve(ultimoSollecito)}` : ""}.</span>
              </div>
              {vediSollecito && <>
                <Textarea readOnly aria-label={`Sollecito per ${cliente.nome}`} value={sollecito} rows={sollecito.split("\n").length} className="bg-background text-sm" onFocus={(e) => e.currentTarget.select()} />
                <div className="flex flex-wrap items-center gap-2">
                  {!messaggi.assente && messaggi.isSuccess && (
                    <Button size="sm" className="h-9 gap-1.5" disabled={nonLetto || scrivi.isPending || sollecita.isPending} onClick={mandaAllImpresa}>
                      <Send aria-hidden="true" className="size-4" />Manda all’impresa
                    </Button>
                  )}
                  <Button size="sm" variant="outline" className="h-9 gap-1.5" onClick={copia}><Copy aria-hidden="true" className="size-4" />Copia</Button>
                  <Button size="sm" variant="outline" className="h-9" disabled={sollecita.isPending} onClick={inviato}>Segna come inviato</Button>
                  {nonLetto && <span className="text-xs text-muted-foreground">Già mandato il {dataBreve(giaMandato!.creato_il)} e non ancora letto: non lo rimando.</span>}
                  {giaMandato?.letto_il && <span className="text-xs text-muted-foreground">Lo stesso testo è stato letto il {dataBreve(giaMandato.letto_il)}.</span>}
                </div>
                <p className="text-xs text-muted-foreground">«Segna come inviato» se l’hai mandato per email o al telefono.</p>
              </>}
            </div>
          )}
          <dl className="grid gap-x-4 gap-y-1 border-t pt-2 sm:grid-cols-[9rem_minmax(0,1fr)]">
            {r.mesi_chiusi_azienda > 0 && <><dt className="text-muted-foreground">Nel gestionale</dt><dd>{periodo.tipo === "mese" ? "L’azienda ha già chiuso questo mese IVA" : `L’azienda ha chiuso ${r.mesi_chiusi_azienda} mesi IVA su 3`}</dd></>}
            {chiusa && r.chiusa_il && <><dt className="text-muted-foreground">Revisione chiusa</dt><dd>{r.chiusa_da ? `Da ${r.chiusa_da}, ` : ""}il {dataBreve(r.chiusa_il)}</dd></>}
          </dl>
          {puoScrivere ? (
            <div className="flex flex-wrap items-center gap-2">
              <Input aria-label={`Nota della revisione di ${cliente.nome}`} maxLength={2000} value={nota} onChange={(e) => setNota(e.target.value)} placeholder={daChiarire && !chiusa ? "Per chiudere con cose aperte o controlli non conclusi, scrivi il motivo" : "Nota della revisione"} className="h-9 min-w-0 flex-[1_1_14rem] bg-background" />
              {nota.trim() !== (r.nota ?? "") && <Button size="sm" variant="outline" className="h-9" disabled={salva.isPending} onClick={() => manda({}, "Nota salvata")}>Salva nota</Button>}
              {chiusa ? <Button size="sm" variant="outline" className="h-9 print:hidden" disabled={salva.isPending} onClick={() => manda({ stato: "aperta" }, "Revisione riaperta")}>Riapri</Button>
                : <Button size="sm" className="h-9 print:hidden" disabled={salva.isPending || !periodo.finito || servaNota} onClick={chiudi}>Chiudi la revisione</Button>}
            </div>
          ) : r.nota && <p className="break-words">Nota: {r.nota}</p>}
        </div>
      )}
    </li>
  );
}

export default function AccountantClosings() {
  useSEO({ title: "Revisione del periodo", noindex: true });
  const { params, valore, cambia } = useFiltriIndirizzo();
  const scelto = periodoDaCodice(valore("periodo"));
  const periodo = scelto && scelto.tipo !== "anno" ? scelto : periodoDaCodice(codiceUltimoMese())!;
  const { mesi, trimestri } = periodiChiusura();
  const vicini = periodo.tipo === "mese" ? mesi : trimestri, posto = vicini.findIndex((p) => p.codice === periodo.codice);
  const prima = posto >= 0 ? vicini[posto + 1] : undefined, dopo = posto > 0 ? vicini[posto - 1] : undefined;
  const oggi = giornoIso(new Date());
  const elenco = useStudioClienti(), chiusure = useChiusure(periodo.dal, periodo.al), colleghi = useStudioColleghi(), revisione = useRevisione(periodo.dal, periodo.al), perimetro = usePerimetroClienti();
  const banca = useMovimentiDaRiconciliare(periodo.al), scadenze = useScadenzarioStudio(giorniDa(oggi, -GIORNI_INDIETRO), oggi);
  const returnTo = `/commercialista/chiusure${params.size ? `?${params}` : ""}`;
  const nomi = new Map(colleghi.colleghi.map((c) => [c.user_id, c.nome])), perId = new Map((chiusure.data ?? []).map((r) => [r.company_id, r]));
  const righeRevisione = revisione.data ?? [], perBanca = new Map((banca.data ?? []).map((b) => [b.company_id, b]));
  const altri = (id: string): AltriNumeri => ({
    banca: banca.isSuccess ? perBanca.get(id) ?? null : undefined,
    scadute: scadenze.isError || scadenze.isPending ? undefined : scadenze.voci.filter((v) => v.company_id === id && eAperta(v) && v.scadenza < oggi).length,
  });
  const base = elenco.clienti.flatMap((cliente) => {
    const r = perId.get(cliente.company_id);
    if (!r || (valore("cliente") && cliente.company_id !== valore("cliente")) || !seguitoDa(cliente.responsabile, valore("chi"), colleghi.miei) || !contieneParole(valore("q"), cliente.nome, cliente.piva, cliente.citta)) return [];
    const righe = righeRevisione.filter((x) => x.company_id === cliente.company_id), num = altri(cliente.company_id);
    const esclusi = (perimetro.data ?? []).filter((x) => x.company_id === cliente.company_id);
    const controlli = controlliRevisione(r, righe, num, periodo, esclusi);
    return [{ r, righe, esclusi, num, cliente, controlli, s: situazioneRevisione(r, controlli) }];
  });
  const filtrati = base.filter((x) => nelFiltro(valore("controlli"), x.controlli, colleghi.miei));
  const righe = filtrati.filter((x) => !valore("stato") || x.s === valore("stato"));
  const chiuse = base.filter((x) => x.r.stato === "chiusa").length;
  const attivi = ["q", "cliente", "chi", "stato", "controlli"].some((k) => valore(k));
  const revisioneFallita = revisione.isError && !revisione.assente;
  const q = { isPending: elenco.isPending || chiusure.isPending || revisione.isPending, isError: elenco.isError || chiusure.isError || revisioneFallita,
    error: elenco.error ?? chiusure.error ?? revisione.error, refetch: () => { elenco.refetch(); void chiusure.refetch(); void revisione.refetch(); } };
  const nonLetti = [banca.isError && !banca.assente && "movimenti bancari", scadenze.isError && "scadenze", perimetro.isError && !perimetro.assente && "controlli fuori incarico"].filter(Boolean);
  const esporta = () => scaricaCsv(`revisione-${periodo.codice}.csv`, creaCsv(
    ["Cliente", "Segue", "Situazione", "Controlli conclusi", ...CONTROLLI_REVISIONE.flatMap((c) => [c.label, `${c.label}: chi`, `${c.label}: verificato da`, `${c.label}: verificato il`, `${c.label}: nota`]),
      "Emesse", "Ricevute", "Scartate SdI", "Bozze", "Da contabilizzare", "Senza importi", "Possibili doppioni", "Nota della revisione", "Chiusa da", "Chiusa il"],
    righe.map(({ r, cliente, controlli, s }) => [cliente.nome, nomi.get(cliente.responsabile ?? "") ?? "", SITUAZIONI.find((x) => x.value === s)!.label, `${avanzamentoRevisione(controlli).fatti}/5`,
      ...controlli.flatMap((c) => [c.riaperto.length ? `Riaperto: ${c.riaperto.join(", ")}` : statoControllo(c.stato).label, nomi.get(c.riga?.assegnato_a ?? "") ?? "", c.riga?.verificato_da ?? "", c.riga?.verificato_il ? dataBreve(c.riga.verificato_il) : "", c.riga?.motivo ?? ""]),
      r.emesse, r.ricevute, r.scartate, r.bozze, r.da_contabilizzare, r.senza_importi, r.possibili_doppioni, r.nota, r.chiusa_da, r.chiusa_il ? dataBreve(r.chiusa_il) : ""])));
  return (
    <div className="space-y-4">
      <StudioPageHeader title="Revisione del periodo" icon={ClipboardCheck} description={`${periodo.label}, dal ${dataBreve(periodo.dal)} al ${dataBreve(periodo.al)}`} action={
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="outline" className="gap-1.5" disabled={!righe.length} onClick={esporta}><Download aria-hidden="true" className="size-4" /> Excel</Button>
          <Button variant="outline" className="gap-1.5" disabled={!righe.length} onClick={() => window.print()}><Printer aria-hidden="true" className="size-4" /> Stampa</Button>
        </div>} />
      <div className={rigaFiltri}>
        <div className="flex items-center gap-1">
          <Button size="icon" variant="outline" className="size-9 shrink-0" disabled={!prima} aria-label={prima ? `Vai a ${prima.label}` : "Nessun periodo precedente"} onClick={() => prima && cambia({ periodo: prima.codice })}><ChevronLeft aria-hidden="true" className="size-4" /></Button>
          <Scelta className="flex-1 font-medium sm:flex-none" aria-label="Periodo da rivedere" value={periodo.codice} onChange={(e) => cambia({ periodo: e.target.value })}>
            {![...mesi, ...trimestri].some((p) => p.codice === periodo.codice) && <option value={periodo.codice}>{periodo.label}</option>}
            <optgroup label="Mesi">{mesi.map((p) => <option key={p.codice} value={p.codice}>{p.label}</option>)}</optgroup>
            <optgroup label="Trimestri">{trimestri.map((p) => <option key={p.codice} value={p.codice}>{p.label}</option>)}</optgroup>
          </Scelta>
          <Button size="icon" variant="outline" className="size-9 shrink-0" disabled={!dopo} aria-label={dopo ? `Vai a ${dopo.label}` : "Nessun periodo successivo"} onClick={() => dopo && cambia({ periodo: dopo.codice })}><ChevronRight aria-hidden="true" className="size-4" /></Button>
        </div>
        <CercaStudio etichetta="Cerca cliente" valore={valore("q")} onChange={(v) => cambia({ q: v })} />
        <FiltroPersona valore={valore("chi")} onChange={(v) => cambia({ chi: v })} colleghi={colleghi.colleghi} />
        <Scelta aria-label="Controlli" value={valore("controlli")} onChange={(e) => cambia({ controlli: e.target.value })}>
          {FILTRI_CONTROLLI.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </Scelta>
        {attivi && <Button size="sm" variant="ghost" onClick={() => cambia({ q: "", cliente: "", chi: "", stato: "", controlli: "" })}>Azzera filtri</Button>}
      </div>
      <StatoLettura q={q}>
        {!periodo.finito && <p className="text-sm text-amber-800 dark:text-amber-300">Il periodo è ancora in corso: puoi lavorare i controlli, la verifica e la chiusura si fanno dopo il {dataBreve(periodo.al)}.</p>}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <Gruppi etichetta="Situazione" valore={valore("stato")} onChange={(v) => cambia({ stato: v })} gruppi={[{ value: "", label: "Tutti i clienti", n: filtrati.length }, ...SITUAZIONI.map((x) => ({ value: x.value, label: x.gruppo, n: filtrati.filter((b) => b.s === x.value).length, grave: x.value === "cambiata" }))]} />
          <span className="flex items-center gap-2 text-sm"><Barra etichetta="Revisioni chiuse" fatti={chiuse} totale={base.length} className="w-28" /><span className="tabular-nums">{chiuse} di {base.length} chiuse</span></span>
        </div>
        {nonLetti.length > 0 && <p role="alert" className="text-sm text-amber-800 dark:text-amber-300">Non letti: {nonLetti.join(" e ")}. I controlli che ne dipendono non mostrano cosa manca. <button type="button" className="font-medium underline" onClick={() => { void banca.refetch(); scadenze.refetch(); void perimetro.refetch(); }}>Riprova</button></p>}
        {righe.length === 0 ? <p className="rounded-xl border bg-card p-5 text-sm">{attivi ? "Nessun cliente con questi filtri." : "Nessuna delega attiva."}</p> : (
          <div className={cn(riquadro, "overflow-hidden")}>
          <div aria-hidden="true" className={cn(colonne, "hidden border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground")}>
            <span>Cliente</span><span>Da sistemare</span>{CONTROLLI_REVISIONE.map((c) => <span key={c.value} className="text-center">{c.breve}</span>)}<span className="pr-10 text-right">Situazione</span>
          </div>
          <ul aria-label="Clienti" className="divide-y">{righe.map(({ r, righe: rr, esclusi, num, cliente }) => <Cliente key={`${r.company_id}|${periodo.codice}`} r={r} righe={rr} esclusi={esclusi} altri={num} cliente={cliente}
            responsabile={nomi.get(cliente.responsabile ?? "")} periodo={periodo} colleghi={colleghi.colleghi} io={colleghi.io} puoScrivere={colleghi.puoScrivere} attiva={!revisione.assente}
            returnTo={returnTo} apertoSubito={valore("cliente") === r.company_id} />)}</ul>
          </div>
        )}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {STATI_CONTROLLO.map((s) => <span key={s.value} className="inline-flex items-center gap-1"><IconaStato c={{ stato: s.value, riaperto: [] }} className="size-3.5" />{s.label}</span>)}
          <span className="inline-flex items-center gap-1"><IconaStato c={{ stato: "da_verificare", riaperto: ["x"] }} className="size-3.5" />Riaperto dopo la verifica</span>
        </p>
        <p className="text-xs text-muted-foreground">La revisione è organizzazione dello studio: non blocca le registrazioni nel gestionale del cliente. Verifica chi segue il cliente o un amministratore dello studio. I possibili doppioni sono quelli ancora da risolvere, di qualsiasi periodo.</p>
      </StatoLettura>
    </div>
  );
}
