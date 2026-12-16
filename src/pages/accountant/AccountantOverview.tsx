/** /commercialista/quadro — i numeri fiscali di tutti i clienti in delega, le scadenze e cosa sistemare. */
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarClock, ChartNoAxesColumn, Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSEO } from "@/hooks/useSEO";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { BarraPeriodo } from "@/components/piu-aziende/BarraPeriodo";
import { Numero } from "@/components/piu-aziende/Numero";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useAccountantCompanies, useAccountantFirm } from "@/hooks/accountant/useAccountantPortalData";
import { useQuadroStudio } from "@/hooks/accountant/useQuadroStudio";
import { buildCommercialistaCompanyUrl } from "@/lib/commercialistaImpersonation";
import { scadenzeFiscali, segnaliStudio } from "@/lib/commercialista/quadroStudio";
import { erroreRiepilogo } from "@/lib/erroreRiepilogo";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { creaCsv, dataBreve, intervalloPeriodo, leggiPeriodo } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

export default function AccountantOverview() {
  useSEO({ title: "Quadro clienti", noindex: true });
  const [params, setParams] = useSearchParams();
  const periodo = leggiPeriodo(params.get("periodo"));
  const { dal, al } = intervalloPeriodo(periodo);
  const { data: firm } = useAccountantFirm();
  const aziende = useAccountantCompanies();
  const quadro = useQuadroStudio(firm?.id, dal, al);
  const returnTo = `/commercialista/quadro${params.size ? `?${params}` : ""}`;

  const righe = useMemo(() => {
    const nomi = new Map((aziende.data ?? []).map((a) => [a.company_id, a.company?.name ?? "Azienda"]));
    return (quadro.data ?? []).map((r) => ({ ...r, nome: nomi.get(r.company_id) ?? "Azienda", segnali: segnaliStudio(r), scadenze: scadenzeFiscali(r.iva_periodicita, r.iva_regime) }))
      .sort((a, b) => Number(b.segnali.some((s) => s.grave)) - Number(a.segnali.some((s) => s.grave)) || a.nome.localeCompare(b.nome, "it"));
  }, [aziende.data, quadro.data]);

  // Una riga per scadenza, con dentro i clienti che la condividono.
  const calendario = useMemo(() => {
    const gruppi = new Map<string, { data: string; titolo: string; clienti: string[] }>();
    for (const r of righe) for (const s of r.scadenze) {
      const k = `${s.data}|${s.titolo}`;
      const g = gruppi.get(k) ?? { data: s.data, titolo: s.titolo, clienti: [] };
      g.clienti.push(r.nome);
      gruppi.set(k, g);
    }
    return [...gruppi.values()].sort((a, b) => a.data.localeCompare(b.data)).slice(0, 8);
  }, [righe]);

  const somma = (k: "emesse" | "emesse_imponibile" | "emesse_imponibile_prec" | "emesse_iva" | "ricevute" | "ricevute_imponibile" | "ricevute_iva" | "da_contabilizzare" | "scartate") => righe.reduce((t, r) => t + r[k], 0);
  const apri = (companyId: string, companyName: string, targetUrl?: string) => buildCommercialistaCompanyUrl({ companyId, companyName, returnTo, targetUrl });

  function esporta() {
    scaricaCsv(`quadro-clienti-${dal}-${al}.csv`, creaCsv(
      ["Azienda", "Fatture emesse", "Imponibile emesso", "IVA vendite", "Fatture ricevute", "Imponibile ricevuto", "IVA acquisti", "Da contabilizzare", "Bozze", "Scartate SdI", "Possibili doppioni", "Incassi scaduti", "Pagamenti scaduti", "Periodicità IVA", "Prossima scadenza"],
      righe.map((r) => [r.nome, r.emesse, r.emesse_imponibile, r.emesse_iva, r.ricevute, r.ricevute_imponibile, r.ricevute_iva, r.da_contabilizzare, r.bozze, r.scartate, r.possibili_doppioni, r.incassi_scaduti, r.pagamenti_scaduti, r.iva_periodicita?.replaceAll("_", " ") ?? "da impostare", r.scadenze[0] ? `${dataBreve(r.scadenze[0].data)} ${r.scadenze[0].titolo}` : ""]),
    ));
  }

  return (
    <div className="space-y-5">
      <StudioPageHeader title="Quadro clienti" icon={ChartNoAxesColumn} description="Fatture, IVA e scadenze di tutte le aziende in delega" action={
        <Button variant="outline" className="gap-1.5" disabled={righe.length === 0} onClick={esporta}><Download aria-hidden="true" className="size-4" /> Esporta per Excel</Button>
      } />
      <BarraPeriodo periodo={periodo} dal={dal} al={al} onChange={(p) => setParams({ periodo: p }, { replace: true })} />

      {quadro.isError || aziende.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-4 text-sm">
          {erroreRiepilogo(quadro.error ?? aziende.error)}
          <Button size="sm" variant="outline" onClick={() => { void quadro.refetch(); void aziende.refetch(); }}>Riprova</Button>
        </div>
      ) : quadro.isPending || aziende.isPending ? (
        <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin" /> Caricamento dei numeri…</p>
      ) : righe.length === 0 ? (
        <p className="rounded-xl border bg-card p-5 text-sm">Nessuna delega attiva. Gli inviti da accettare sono nella <Link className="font-medium text-blue-700 underline dark:text-blue-300" to="/commercialista/inbox">Inbox</Link>.</p>
      ) : <>
        <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
          <Numero titolo="Imponibile emesso" valore={formatCurrency(somma("emesse_imponibile"))} adesso={somma("emesse_imponibile")} prima={somma("emesse_imponibile_prec")} nota={`${formatCount(somma("emesse"))} documenti`} />
          <Numero titolo="Imponibile ricevuto" valore={formatCurrency(somma("ricevute_imponibile"))} nota={`${formatCount(somma("ricevute"))} documenti`} />
          <Numero titolo="Ricevute da contabilizzare" valore={formatCount(somma("da_contabilizzare"))} nota="Nel periodo scelto" />
          <Numero titolo="Scartate dallo SdI" valore={formatCount(somma("scartate"))} nota="Da correggere e reinviare" />
        </div>

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
          <section aria-labelledby="quadro-clienti" className="min-w-0 rounded-xl border bg-card">
            <h2 id="quadro-clienti" className="border-b p-3 text-base font-semibold sm:p-4">Clienti <span className="text-xs font-normal text-muted-foreground">({righe.length})</span></h2>
            <ul className="divide-y">
              {righe.map((r) => (
                <li key={r.company_id} className="space-y-2.5 p-3 sm:p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="min-w-0 break-words text-sm font-semibold">{r.nome}</h3>
                    <Button asChild size="sm" variant="outline"><Link aria-label={`Apri ${r.nome}`} to={apri(r.company_id, r.nome)}>Apri azienda</Link></Button>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
                    {([["Emesse", r.emesse_imponibile, `${r.emesse} doc. · IVA ${formatCurrency(r.emesse_iva)}`], ["Ricevute", r.ricevute_imponibile, `${r.ricevute} doc. · IVA ${formatCurrency(r.ricevute_iva)}`],
                      ["Incassi scaduti", r.incassi_scaduti, "a oggi"], ["Pagamenti scaduti", r.pagamenti_scaduti, "a oggi"]] as const).map(([titolo, valore, nota]) => (
                      <div key={titolo} className="min-w-0">
                        <dt className="text-xs text-muted-foreground">{titolo}</dt>
                        <dd className="break-words font-medium tabular-nums">{formatCurrency(valore)}</dd>
                        <dd className="break-words text-xs text-muted-foreground">{nota}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {r.scadenze[0] && <span className="text-muted-foreground">Prossima: {r.scadenze[0].titolo}, {dataBreve(r.scadenze[0].data)}</span>}
                    {r.segnali.map((s) => (
                      <Link key={s.testo} to={apri(r.company_id, r.nome, s.pagina)} className={cn("font-medium hover:underline", s.grave ? "text-red-700 dark:text-red-300" : "text-amber-800 dark:text-amber-300")}>{s.grave ? "Urgente: " : ""}{s.testo}</Link>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </section>
          <aside aria-labelledby="quadro-scadenze" className="min-w-0 rounded-xl border bg-card p-3 sm:p-4">
            <h2 id="quadro-scadenze" className="flex items-center gap-2 text-sm font-semibold"><CalendarClock aria-hidden="true" className="size-4" /> Prossime scadenze</h2>
            {calendario.length === 0 ? <p className="mt-2 text-xs text-muted-foreground">Compaiono quando la periodicità IVA è impostata nell’azienda.</p> : (
              <ul className="mt-2 space-y-2.5">
                {calendario.map((s) => (
                  <li key={s.data + s.titolo} className="text-sm">
                    <p className="font-medium"><span className="tabular-nums">{dataBreve(s.data)}</span> · {s.titolo}</p>
                    <p className="break-words text-xs text-muted-foreground">{s.clienti.length <= 3 ? s.clienti.join(", ") : `${s.clienti.slice(0, 2).join(", ")} e altri ${s.clienti.length - 2}`}</p>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 border-t pt-2 text-xs text-muted-foreground">Date ordinarie, senza eventuali proroghe.</p>
          </aside>
        </div>
        <p className="text-xs text-muted-foreground">L’IVA è quella dei documenti per data fattura. L’importo da versare si calcola nella liquidazione della singola azienda.</p>
      </>}
    </div>
  );
}
