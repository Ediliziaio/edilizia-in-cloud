/** /commercialista/quadro — «Numeri e IVA»: una riga per cliente, per confrontarli. Le scadenze stanno nello scadenzario, le assegnazioni nell'elenco clienti. */
import { FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, ChartNoAxesColumn, Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSEO } from "@/hooks/useSEO";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { CercaStudio, FiltroPersona, Scelta, rigaFiltri } from "@/components/accountant/area/comuni";
import { BarraPeriodo } from "@/components/piu-aziende/BarraPeriodo";
import { Numero } from "@/components/piu-aziende/Numero";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useAccountantCompanies, useAccountantFirm } from "@/hooks/accountant/useAccountantPortalData";
import { useStudioClienti, useStudioColleghi } from "@/hooks/accountant/useAreaStudio";
import { useFiltriIndirizzo } from "@/hooks/accountant/useFiltriIndirizzo";
import { useQuadroStudio } from "@/hooks/accountant/useQuadroStudio";
import { buildCommercialistaCompanyUrl } from "@/lib/commercialistaImpersonation";
import { contieneParole, seguitoDa } from "@/lib/commercialista/clientiStudio";
import { scadenzeFiscali, segnaliStudio } from "@/lib/commercialista/quadroStudio";
import { erroreRiepilogo } from "@/lib/erroreRiepilogo";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { creaCsv, dataBreve, intervalloPeriodo, leggiPeriodo } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const COLONNE = [
  { k: "emesse_imponibile", t: "Emesso", nota: "emesse" }, { k: "emesse_iva", t: "IVA vendite" },
  { k: "ricevute_imponibile", t: "Ricevuto", nota: "ricevute" }, { k: "ricevute_iva", t: "IVA acquisti" },
  { k: "incassi_scaduti", t: "Incassi scaduti" }, { k: "pagamenti_scaduti", t: "Pagamenti scaduti" },
] as const;

export default function AccountantOverview() {
  useSEO({ title: "Numeri e IVA", noindex: true });
  const { params, valore, cambia } = useFiltriIndirizzo();
  const periodo = leggiPeriodo(params.get("periodo"));
  const { dal, al } = intervalloPeriodo(periodo);
  const { data: firm } = useAccountantFirm();
  const aziende = useAccountantCompanies();
  const quadro = useQuadroStudio(firm?.id, dal, al);
  // Chi segue il cliente è un di più: se non rispondono, i numeri restano leggibili.
  const studio = useStudioClienti(), colleghi = useStudioColleghi();
  const conAssegnazioni = !studio.isError && !studio.isPending && !!colleghi.data;
  const returnTo = `/commercialista/quadro${params.size ? `?${params}` : ""}`;

  const tutte = useMemo(() => {
    const nomi = new Map((aziende.data ?? []).map((a) => [a.company_id, a.company]));
    const seguiti = new Map(studio.clienti.map((c) => [c.company_id, c.responsabile]));
    return (quadro.data ?? []).map((r) => ({ ...r, nome: nomi.get(r.company_id)?.name ?? "Azienda", piva: nomi.get(r.company_id)?.vat_number, citta: nomi.get(r.company_id)?.legal_city, responsabile: seguiti.get(r.company_id) ?? null, segnali: segnaliStudio(r), scadenze: scadenzeFiscali(r.iva_periodicita, r.iva_regime) }))
      .sort((a, b) => Number(b.segnali.some((s) => s.grave)) - Number(a.segnali.some((s) => s.grave)) || a.nome.localeCompare(b.nome, "it"));
  }, [aziende.data, quadro.data, studio.clienti]);
  const chi = conAssegnazioni ? valore("chi") : "", cerca = valore("q"), solo = valore("solo"), io = colleghi.miei;
  const ordine = COLONNE.find((c) => c.k === valore("ordina"))?.k, crescente = valore("verso") === "su";
  const righe = useMemo(() => {
    const visti = tutte.filter((r) => contieneParole(cerca, r.nome, r.piva, r.citta) && seguitoDa(r.responsabile, chi, io)
    && (solo !== "urgenti" || r.segnali.some((s) => s.grave)) && (solo !== "sistemare" || r.segnali.length > 0));
    return ordine ? visti.sort((a, b) => (crescente ? 1 : -1) * (a[ordine] - b[ordine])) : visti;
  }, [tutte, cerca, chi, solo, io, ordine, crescente]);
  const nomiColleghi = new Map(colleghi.colleghi.map((c) => [c.user_id, c.nome]));
  // Primo clic dal più alto, secondo dal più basso, terzo torna alle urgenze in cima.
  const ordina = (k: string) => cambia(ordine !== k ? { ordina: k, verso: "" } : crescente ? { ordina: "", verso: "" } : { verso: "su" });

  const somma = (k: "emesse" | "emesse_imponibile_prec" | "ricevute" | "da_contabilizzare" | "scartate" | (typeof COLONNE)[number]["k"]) => righe.reduce((t, r) => t + r[k], 0);
  const apri = (companyId: string, companyName: string, targetUrl?: string) => buildCommercialistaCompanyUrl({ companyId, companyName, returnTo, targetUrl });

  function esporta() {
    scaricaCsv(`numeri-clienti-${dal}-${al}.csv`, creaCsv(
      ["Azienda", "Segue", "Fatture emesse", "Imponibile emesso", "IVA vendite", "Fatture ricevute", "Imponibile ricevuto", "IVA acquisti", "Da contabilizzare", "Bozze", "Scartate SdI", "Possibili doppioni", "Incassi scaduti", "Pagamenti scaduti", "Periodicità IVA", "Prossima scadenza"],
      righe.map((r) => [r.nome, nomiColleghi.get(r.responsabile ?? "") ?? "", r.emesse, r.emesse_imponibile, r.emesse_iva, r.ricevute, r.ricevute_imponibile, r.ricevute_iva, r.da_contabilizzare, r.bozze, r.scartate, r.possibili_doppioni, r.incassi_scaduti, r.pagamenti_scaduti, r.iva_periodicita?.replaceAll("_", " ") ?? "da impostare", r.scadenze[0] ? `${dataBreve(r.scadenze[0].data)} ${r.scadenze[0].titolo}` : ""]),
    ));
  }

  return (
    <div className="space-y-4">
      <StudioPageHeader title="Numeri e IVA" icon={ChartNoAxesColumn} description="Fatturato, acquisti, IVA dei documenti e scaduti, cliente per cliente" action={
        <Button variant="outline" className="gap-1.5 print:hidden" disabled={righe.length === 0} onClick={esporta}><Download aria-hidden="true" className="size-4" /> Esporta per Excel</Button>
      } />
      <BarraPeriodo periodo={periodo} dal={dal} al={al} onChange={(p) => cambia({ periodo: p })} />

      {quadro.isError || aziende.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-4 text-sm">
          {erroreRiepilogo(quadro.error ?? aziende.error)}
          <Button size="sm" variant="outline" onClick={() => { void quadro.refetch(); void aziende.refetch(); }}>Riprova</Button>
        </div>
      ) : quadro.isPending || aziende.isPending ? (
        <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin" /> Caricamento dei numeri…</p>
      ) : tutte.length === 0 ? (
        <p className="rounded-xl border bg-card p-5 text-sm">Nessuna delega attiva. Gli inviti da accettare sono nella <Link className="font-medium text-blue-700 underline dark:text-blue-300" to="/commercialista/inbox">Inbox</Link>.</p>
      ) : <>
        <div className={rigaFiltri}>
          <CercaStudio etichetta="Cerca azienda, P.IVA o città" valore={cerca} onChange={(v) => cambia({ q: v })} />
          {conAssegnazioni && <FiltroPersona valore={chi} onChange={(v) => cambia({ chi: v })} colleghi={colleghi.colleghi} />}
          <Scelta aria-label="Quali clienti" value={solo} onChange={(e) => cambia({ solo: e.target.value })}><option value="">Tutti i clienti</option><option value="urgenti">Solo urgenti</option><option value="sistemare">Con qualcosa da sistemare</option></Scelta>
          {(cerca || chi || solo) && <Button size="sm" variant="ghost" onClick={() => cambia({ q: "", chi: "", solo: "" })}>Azzera filtri</Button>}
        </div>
        <FasciaNumeri>
          <Numero titolo="Imponibile emesso" valore={formatCurrency(somma("emesse_imponibile"))} adesso={somma("emesse_imponibile")} prima={somma("emesse_imponibile_prec")} nota={`${formatCount(somma("emesse"))} documenti`} />
          <Numero titolo="Imponibile ricevuto" valore={formatCurrency(somma("ricevute_imponibile"))} nota={`${formatCount(somma("ricevute"))} documenti`} />
          <Numero titolo="Ricevute da contabilizzare" valore={formatCount(somma("da_contabilizzare"))} nota="Nel periodo scelto" />
          <Numero titolo="Scartate dallo SdI" valore={formatCount(somma("scartate"))} nota="Da correggere e reinviare" />
        </FasciaNumeri>

        {righe.length === 0 ? <p className="rounded-xl border bg-card p-4 text-sm">Nessun cliente con questi filtri.</p> : (
          // Tabella da computer, schede sul telefono: stessi dati, stesso markup.
          <div className="min-w-0 rounded-xl border bg-card md:overflow-x-auto print:overflow-visible">
            <table className="w-full text-sm max-md:block max-md:[&_td]:whitespace-normal max-md:[&_th]:whitespace-normal max-md:[&_tr]:break-words">
              <caption className="sr-only">Numeri dei clienti dal {dataBreve(dal)} al {dataBreve(al)}</caption>
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground max-md:hidden"><tr>
                <th scope="col" className="px-3 py-2 text-left font-medium">Cliente ({righe.length === tutte.length ? righe.length : `${righe.length} di ${tutte.length}`})</th>
                {COLONNE.map((c) => <th key={c.k} scope="col" aria-sort={ordine === c.k ? (crescente ? "ascending" : "descending") : undefined} className="px-2.5 py-2 text-right font-medium">
                  <button type="button" onClick={() => ordina(c.k)} className="inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground">{ordine === c.k && (crescente ? <ArrowUp aria-hidden="true" className="size-3" /> : <ArrowDown aria-hidden="true" className="size-3" />)}{c.t}</button></th>)}
                <th scope="col" className="px-3 py-2 text-left font-medium">Da sistemare</th>
                <td className="print:hidden" />
              </tr></thead>
              <tbody className="divide-y max-md:block">
                {righe.map((r) => (
                  <tr key={r.company_id} className="break-inside-avoid align-top hover:bg-muted/30 max-md:grid max-md:grid-cols-2 max-md:gap-x-4 max-md:gap-y-1.5 max-md:p-3">
                    <th scope="row" className="md:min-w-[10rem] text-left font-normal max-md:col-span-2 md:px-2.5 md:py-2.5">
                      <Link className="break-words font-semibold hover:underline" to={`/commercialista/clienti/${r.company_id}`}>{r.nome}</Link>
                      <span className="block text-xs text-muted-foreground">{[r.iva_periodicita ? `IVA ${r.iva_periodicita.replaceAll("_", " ")}` : "", conAssegnazioni ? (r.responsabile ? `segue ${nomiColleghi.get(r.responsabile) ?? "un collega"}` : "senza responsabile") : ""].filter(Boolean).join(" · ")}</span>
                    </th>
                    {COLONNE.map((c) => (
                      <td key={c.k} className="whitespace-nowrap tabular-nums md:px-2.5 md:py-2.5 md:text-right">
                        <span className="block text-xs text-muted-foreground md:hidden">{c.t}</span>
                        <span className={cn(r[c.k] === 0 && "text-muted-foreground")}>{formatCurrency(r[c.k])}</span>
                        {"nota" in c && <span className="block text-xs text-muted-foreground">{r[c.nota]} doc.</span>}
                      </td>
                    ))}
                    <td className="text-xs max-md:col-span-2 md:min-w-[11rem] md:px-2.5 md:py-2.5">
                      {r.segnali.map((s) => <Link key={s.testo} to={apri(r.company_id, r.nome, s.pagina)} className={cn("block hover:underline", s.grave ? "font-medium text-red-700 dark:text-red-300" : "text-amber-800 dark:text-amber-300")}>{s.grave ? "Urgente: " : ""}{s.testo}</Link>)}
                      {r.segnali.length === 0 && <span className="text-muted-foreground max-md:hidden">Niente</span>}
                    </td>
                    <td className="max-md:col-span-2 md:px-3 md:py-2 print:hidden"><Button asChild size="sm" variant="outline" className="h-8"><Link aria-label={`Apri ${r.nome}`} to={apri(r.company_id, r.nome)}>Apri</Link></Button></td>
                  </tr>
                ))}
              </tbody>
              {righe.length > 1 && <tfoot className="border-t-2 bg-muted/40 font-semibold max-md:hidden md:print:[display:table-row-group]"><tr><th scope="row" className="px-3 py-2.5 text-left">Totale</th>{COLONNE.map((c) => <td key={c.k} className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums">{formatCurrency(somma(c.k))}</td>)}<td colSpan={2} /></tr></tfoot>}
            </table>
          </div>
        )}
        <p className="text-xs text-muted-foreground">L’IVA è quella dei documenti per data fattura. L’importo da versare si calcola nella liquidazione della singola azienda.</p>
      </>}
    </div>
  );
}
