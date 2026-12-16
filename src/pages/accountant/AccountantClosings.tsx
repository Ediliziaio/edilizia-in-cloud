/** /commercialista/chiusure — per ogni cliente cosa manca per chiudere il mese o il trimestre. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, Circle, ClipboardCheck, Download, Printer, TriangleAlert } from "lucide-react";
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

const SITUAZIONI: { value: SituazioneChiusura; label: string; tono: string }[] = [
  { value: "da_lavorare", label: "Da lavorare", tono: "text-amber-800 dark:text-amber-300" },
  { value: "pronta", label: "Pronta da chiudere", tono: "text-blue-700 dark:text-blue-300" },
  { value: "cambiata", label: "Cambiata dopo la chiusura", tono: "text-red-700 dark:text-red-300" },
  { value: "chiusa", label: "Chiusa", tono: "text-emerald-700 dark:text-emerald-300" },
];

function Cliente({ r, cliente, responsabile, periodo, puoScrivere, returnTo }: { r: RigaChiusura; cliente: ClienteStudio; responsabile?: string; periodo: PeriodoChiusura; puoScrivere: boolean; returnTo: string }) {
  const salva = useAzioneStudio("studio_salva_chiusura");
  const [nota, setNota] = useState(r.nota ?? "");
  const a = avanzamento(r, periodo), stato = SITUAZIONI.find((s) => s.value === situazione(r, periodo))!, lipe = statoLipe(r, periodo), chiusa = r.stato === "chiusa", cambi = cambiatoDopo(r);
  const aperte = coseAperte(r), servaNota = !chiusa && aperte > 0 && nota.trim().length < 5, fermo = !puoScrivere || salva.isPending;
  const apri = (targetUrl: string) => buildCommercialistaCompanyUrl({ companyId: r.company_id, companyName: cliente.nome, returnTo, targetUrl });
  const manda = (c: { controlli?: string[]; stato?: string }, fatto?: string) => salva.mutate(
    { p_azienda: r.company_id, p_dal: periodo.dal, p_al: periodo.al, p_controlli: c.controlli ?? r.controlli, p_nota: nota, p_stato: c.stato ?? r.stato, p_revisione: r.revisione },
    { onSuccess: () => { if (fatto) toast.success(fatto); } });
  return (
    <li className="break-inside-avoid space-y-2.5 p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <div className="min-w-0 flex-[1_1_14rem]">
          <h3 className="break-words text-sm font-semibold"><Link className="hover:underline" to={`/commercialista/clienti/${r.company_id}`}>{cliente.nome}</Link></h3>
          <p className="text-xs text-muted-foreground">{[`${r.emesse} emesse, ${r.ricevute} ricevute`, responsabile && `segue ${responsabile}`].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="flex items-center gap-2 text-xs"><Barra etichetta={`Avanzamento di ${cliente.nome}`} fatti={a.fatti} totale={a.totale} className="w-24" /><span className="tabular-nums">{a.fatti} di {a.totale}</span></div>
        <span className={cn("text-sm font-medium", stato.tono)}>{stato.label}</span>
      </div>
      {cambi.length > 0 && <p className="text-sm text-red-700 dark:text-red-300">Da quando è stata chiusa: {cambi.join(", ")}.</p>}
      <div className="grid gap-x-6 gap-y-2 md:grid-cols-2 print:grid-cols-2">
        <ul aria-label="Controlli sui documenti" className="grid content-start gap-1 text-sm">
          {controlliDocumenti(r).map((c) => (
            <li key={c.chiave} className="flex items-start gap-2">{c.quanti === 0
              ? <><Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-300" /><span className="text-muted-foreground">{c.testo}</span></>
              : <><TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" /><Link className="font-medium hover:underline" to={apri(c.pagina)}>{c.testo}</Link></>}</li>
          ))}
          {lipe && <li className="flex items-start gap-2">{lipe === "manca" ? <Circle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" /> : <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-300" />}<Link className="hover:underline" to={apri("/azienda/documenti?tab=fiscalita")}>{{ manca: "LIPE del trimestre da confermare", confermata: "LIPE confermata, da inviare", inviata: "LIPE inviata" }[lipe]}</Link></li>}
        </ul>
        <fieldset className="grid content-start gap-1 text-sm" disabled={fermo || chiusa}>
          <legend className="sr-only">Controlli dello studio per {cliente.nome}</legend>
          {CONTROLLI_MANUALI.map((c) => <label key={c.value} className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={r.controlli.includes(c.value)} onChange={(e) => manda({ controlli: e.target.checked ? [...r.controlli, c.value] : r.controlli.filter((x) => x !== c.value) })} />{c.label}</label>)}
        </fieldset>
      </div>
      {r.emesse + r.ricevute === 0 && <p className="text-xs text-muted-foreground">Nessun documento nel periodo: prima di chiudere verifica che le fatture siano arrivate.</p>}
      <div className="flex flex-wrap items-center gap-2">
        {puoScrivere ? <>
          <Input aria-label={`Nota della chiusura di ${cliente.nome}`} maxLength={2000} value={nota} onChange={(e) => setNota(e.target.value)} placeholder={aperte > 0 && !chiusa ? "Per chiudere con cose aperte, scrivi il motivo" : "Nota della chiusura"} className={cn("h-9 min-w-0 flex-[1_1_14rem]", !nota && "print:hidden")} />
          {nota.trim() !== (r.nota ?? "") && <Button size="sm" variant="outline" className="h-9" disabled={salva.isPending} onClick={() => manda({}, "Nota salvata")}>Salva nota</Button>}
          {chiusa ? <Button size="sm" variant="outline" className="h-9 print:hidden" disabled={salva.isPending} onClick={() => manda({ stato: "aperta" }, "Periodo riaperto")}>Riapri</Button>
            : <Button size="sm" className="h-9 print:hidden" disabled={salva.isPending || !periodo.finito || servaNota} onClick={() => manda({ stato: "chiusa" }, `${periodo.label} chiuso per ${cliente.nome}`)}>Chiudi periodo</Button>}
        </> : r.nota && <p className="text-sm">{r.nota}</p>}
        {chiusa && r.chiusa_il && <span className="text-xs text-muted-foreground">{r.chiusa_da ? `Da ${r.chiusa_da}, ` : ""}il {dataBreve(r.chiusa_il)}</span>}
      </div>
    </li>
  );
}

export default function AccountantClosings() {
  useSEO({ title: "Chiusura del periodo", noindex: true });
  const { params, valore, cambia } = useFiltriIndirizzo();
  const scelto = periodoDaCodice(valore("periodo"));
  const periodo = scelto && scelto.tipo !== "anno" ? scelto : periodoDaCodice(codiceUltimoMese())!;
  const { mesi, trimestri } = periodiChiusura();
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
        <Scelta aria-label="Periodo da chiudere" value={periodo.codice} onChange={(e) => cambia({ periodo: e.target.value })}>
          {![...mesi, ...trimestri].some((p) => p.codice === periodo.codice) && <option value={periodo.codice}>{periodo.label}</option>}
          <optgroup label="Mesi">{mesi.map((p) => <option key={p.codice} value={p.codice}>{p.label}</option>)}</optgroup>
          <optgroup label="Trimestri">{trimestri.map((p) => <option key={p.codice} value={p.codice}>{p.label}</option>)}</optgroup>
        </Scelta>
        <CercaStudio etichetta="Cerca cliente" valore={valore("q")} onChange={(v) => cambia({ q: v })} />
        <FiltroPersona valore={valore("chi")} onChange={(v) => cambia({ chi: v })} colleghi={colleghi.colleghi} />
        <Scelta aria-label="Situazione" value={valore("stato")} onChange={(e) => cambia({ stato: e.target.value })}><option value="">Tutte le situazioni</option>{SITUAZIONI.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</Scelta>
        {attivi && <Button size="sm" variant="ghost" onClick={() => cambia({ q: "", cliente: "", chi: "", stato: "" })}>Azzera filtri</Button>}
      </div>
      <StatoLettura q={q}>
        {!periodo.finito && <p className="text-sm text-amber-800 dark:text-amber-300">Il periodo è ancora in corso: puoi preparare i controlli, la chiusura si fa dopo il {dataBreve(periodo.al)}.</p>}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border bg-card px-3 py-2.5 text-sm sm:px-4">
          <span className="flex items-center gap-2"><Barra etichetta="Clienti chiusi" fatti={chiuse} totale={base.length} className="w-28 sm:w-40" /><b className="font-semibold tabular-nums">{chiuse} di {base.length} chiusi</b></span>
          {SITUAZIONI.filter((s) => s.value !== "chiusa").map((s) => <span key={s.value} className="text-muted-foreground">{s.label}: <b className="font-medium tabular-nums text-foreground">{base.filter((x) => x.s === s.value).length}</b></span>)}
        </div>
        {righe.length === 0 ? <p className="rounded-xl border bg-card p-5 text-sm">{attivi ? "Nessun cliente con questi filtri." : "Nessuna delega attiva."}</p> : (
          <ul aria-label="Clienti" className={cn(riquadro, "divide-y")}>{righe.map(({ r, cliente }) => <Cliente key={`${r.company_id}|${periodo.codice}`} r={r} cliente={cliente} responsabile={nomi.get(cliente.responsabile ?? "")} periodo={periodo} puoScrivere={colleghi.puoScrivere} returnTo={returnTo} />)}</ul>
        )}
        <p className="text-xs text-muted-foreground">La chiusura è un appunto dello studio: non blocca le registrazioni nel gestionale del cliente. I possibili doppioni sono quelli ancora da risolvere, di qualsiasi periodo.</p>
      </StatoLettura>
    </div>
  );
}
