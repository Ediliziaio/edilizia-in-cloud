import { Fascicolo } from "@/components/portali/Condivisione";
import { Cassa } from "@/components/portali/Scenari";
/** /commercialista/clienti/:companyId — tutto quello che serve allo studio su un cliente, in una pagina. */
import { FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { MessaggiImpresa } from "@/components/accountant/area/MessaggiImpresa";
import { Building2, LogIn, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { AndamentoMesi } from "@/components/accountant/area/AndamentoMesi";
import { ElencoScadenze } from "@/components/accountant/area/ElencoScadenze";
import { PerimetroIncarico } from "@/components/accountant/area/PerimetroIncarico";
import { collegamento, riquadro, Scelta, StatoLettura } from "@/components/accountant/area/comuni";
import { Numero } from "@/components/piu-aziende/Numero";
import { useSEO } from "@/hooks/useSEO";
import { useMyChangeRequests } from "@/hooks/accountant/useAccountantChangeRequests";
import { useAccountantFirm } from "@/hooks/accountant/useAccountantPortalData";
import { useAndamentoCliente, useAzioneStudio, useScadenzarioStudio, useScadutiCliente, useStudioColleghi } from "@/hooks/accountant/useAreaStudio";
import { useFiltriIndirizzo } from "@/hooks/accountant/useFiltriIndirizzo";
import { useQuadroStudio } from "@/hooks/accountant/useQuadroStudio";
import { buildCommercialistaCompanyUrl } from "@/lib/commercialistaImpersonation";
import type { ClienteStudio } from "@/lib/commercialista/clientiStudio";
import { segnaliStudio } from "@/lib/commercialista/quadroStudio";
import { eAperta, GIORNI_INDIETRO, giorniDa } from "@/lib/commercialista/scadenzarioStudio";
import { annoCliente, PAGINE_CLIENTE } from "@/lib/commercialista/schedaCliente";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { dataBreve, giornoIso } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

function NotaCliente({ cliente, puoScrivere }: { cliente: ClienteStudio; puoScrivere: boolean }) {
  const salva = useAzioneStudio("studio_nota_cliente");
  const [testo, setTesto] = useState(cliente.nota ?? "");
  if (!puoScrivere) return <p className="whitespace-pre-wrap break-words text-sm">{cliente.nota || "Nessuna nota."}</p>;
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); salva.mutate({ p_azienda: cliente.company_id, p_nota: testo }); }}>
      <Textarea aria-label="Nota interna dello studio" rows={3} maxLength={2000} value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="Referente, orari, accordi: la vede solo lo studio" />
      {testo.trim() !== (cliente.nota ?? "") && <Button size="sm" disabled={salva.isPending}>Salva nota</Button>}
    </form>
  );
}

export default function AccountantClient() {
  const { companyId = "" } = useParams();
  const vai = useNavigate();
  const { params, valore, cambia } = useFiltriIndirizzo();
  const oggi = new Date(), oggiIso = giornoIso(oggi), annoOra = oggi.getFullYear();
  const anno = /^20\d{2}$/.test(valore("anno")) && Number(valore("anno")) <= annoOra ? Number(valore("anno")) : annoOra;
  const { data: firm } = useAccountantFirm();
  const colleghi = useStudioColleghi();
  const scadenzario = useScadenzarioStudio(giorniDa(oggiIso, -GIORNI_INDIETRO), giorniDa(oggiIso, 90));
  const cliente = scadenzario.clienti.find((c) => c.company_id === companyId);
  const andamento = useAndamentoCliente(cliente?.company_id, anno);
  const scaduti = useScadutiCliente(cliente?.company_id);
  const quadro = useQuadroStudio(cliente ? firm?.id : undefined, `${annoOra}-01-01`, oggiIso);
  const richieste = useMyChangeRequests(firm?.id);
  const assegna = useAzioneStudio("studio_assegna_clienti");
  useSEO({ title: cliente?.nome ?? "Scheda cliente", noindex: true });

  const returnTo = `/commercialista/clienti/${companyId}${params.size ? `?${params}` : ""}`;
  const apri = (targetUrl?: string) => buildCommercialistaCompanyUrl({ companyId, companyName: cliente?.nome ?? "Azienda", returnTo, targetUrl });
  const a = annoCliente(andamento.data ?? [], anno, oggi);
  const aperte = scadenzario.voci.filter((v) => v.company_id === companyId && eAperta(v));
  const riga = quadro.data?.find((r) => r.company_id === companyId), segnali = riga ? segnaliStudio(riga) : [];
  const inAttesa = (richieste.data ?? []).filter((r) => r.company_id === companyId && r.status === "pending");
  const responsabile = colleghi.colleghi.find((c) => c.user_id === cliente?.responsabile);
  // Da «Oggi» si arriva qui con #messaggi. Le tabelle sopra crescono mentre si disegnano: per un secondo e mezzo
  // il salto si ripete a ogni crescita della pagina, e si ferma appena chi legge scorre da sé.
  const { hash } = useLocation(), pronta = !!cliente && !andamento.isPending && !quadro.isPending && !scaduti.isPending;
  useEffect(() => {
    if (!pronta || hash !== "#messaggi") return;
    const vai = () => document.getElementById("messaggi")?.scrollIntoView({ block: "start" });
    const osserva = new ResizeObserver(vai), basta = () => { osserva.disconnect(); clearTimeout(fine); };
    const fine = setTimeout(basta, 1500);
    osserva.observe(document.body);
    window.addEventListener("wheel", basta, { once: true, passive: true });
    window.addEventListener("touchstart", basta, { once: true, passive: true });
    vai();
    return () => { basta(); window.removeEventListener("wheel", basta); window.removeEventListener("touchstart", basta); };
  }, [pronta, hash]);

  return (
    <div className="space-y-4">
      <StudioPageHeader title={cliente?.nome ?? "Scheda cliente"} icon={Building2}
        description={cliente ? [cliente.citta, cliente.piva && `P.IVA ${cliente.piva}`, cliente.iva_periodicita ? `IVA ${cliente.iva_periodicita.replaceAll("_", " ")}` : "Periodicità IVA da impostare", cliente.iva_regime && `regime ${cliente.iva_regime}`].filter(Boolean).join(" · ") : undefined}
        action={cliente && <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="outline" className="gap-1.5" onClick={() => window.print()}><Printer aria-hidden="true" className="size-4" /> Stampa</Button>
          <Button asChild className="gap-1.5"><Link to={apri()}><LogIn aria-hidden="true" className="size-4" /> Apri azienda</Link></Button>
        </div>} />
      <StatoLettura q={scadenzario}>
        {!cliente ? <p className="rounded-xl border bg-card p-5 text-sm">Questo cliente non ha una delega attiva con lo studio. Torna all’<Link className={collegamento} to="/commercialista/clienti">elenco clienti</Link>.</p> : <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Scelta aria-label="Cambia cliente" value={companyId} onChange={(e) => vai(`/commercialista/clienti/${e.target.value}${params.size ? `?${params}` : ""}`)} className="flex-[0_1_16rem] print:hidden">
              {scadenzario.clienti.map((c) => <option key={c.company_id} value={c.company_id}>{c.nome}</option>)}
            </Scelta>
            <Scelta aria-label="Anno" value={anno} onChange={(e) => cambia({ anno: e.target.value === String(annoOra) ? "" : e.target.value })} className="print:hidden">
              {Array.from({ length: 6 }, (_, i) => annoOra - i).map((y) => <option key={y} value={y}>{y}</option>)}
            </Scelta>
            <label className="flex min-w-0 items-center gap-2">Lo segue
              {colleghi.puoAssegnare ? (
                <Scelta disabled={assegna.isPending} value={cliente.responsabile ?? ""} onChange={(e) => assegna.mutate({ p_aziende: [companyId], p_responsabile: e.target.value || null })}>
                  <option value="">Nessuno</option>{colleghi.incaricabili.map((c) => <option key={c.user_id} value={c.user_id}>{c.nome}</option>)}
                </Scelta>
              ) : <b className="font-medium">{responsabile?.nome ?? "nessuno"}</b>}
            </label>
          </div>

          <nav aria-label="Azioni rapide del cliente" className="flex flex-wrap gap-2 print:hidden">
            <Button asChild variant="outline"><Link to={`/commercialista/scadenzario?cliente=${companyId}&giorni=90`}>Scadenze aperte ({aperte.length})</Link></Button>
            <Button asChild variant="outline"><Link to={`/commercialista/chiusure?cliente=${companyId}`}>Revisione</Link></Button>
            <Button asChild variant="outline"><Link to={`/commercialista/report?cliente=${companyId}`}>Report al titolare</Link></Button>
            <Button asChild variant="outline"><Link to={`/commercialista/esportazioni?cliente=${companyId}`}>Esporta documenti</Link></Button>
            <Button asChild variant="outline"><Link to={`${returnTo}#messaggi`}>Messaggi</Link></Button>
          </nav>

          <StatoLettura q={andamento}>
            <FasciaNumeri>
              <Numero titolo={`Imponibile emesso ${anno}`} valore={formatCurrency(a.totale("emesse_imponibile"))} nota={a.confronto("emesse_imponibile") ?? `${formatCount(a.totale("emesse"))} documenti`} />
              <Numero titolo={`Imponibile ricevuto ${anno}`} valore={formatCurrency(a.totale("ricevute_imponibile"))} nota={a.confronto("ricevute_imponibile") ?? `${formatCount(a.totale("ricevute"))} documenti`} />
              <Numero titolo="IVA delle fatture emesse" valore={formatCurrency(a.totale("emesse_iva"))} nota="Per data fattura" />
              <Numero titolo="IVA delle fatture ricevute" valore={formatCurrency(a.totale("ricevute_iva"))} nota="Per data fattura" />
            </FasciaNumeri>
          </StatoLettura>

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <div className="min-w-0 space-y-4">
              {andamento.data && <AndamentoMesi mesi={a.mesi} prima={a.prima} anno={anno} finoA={anno === annoOra ? oggi.getMonth() + 1 : 12} />}

              <section aria-labelledby="avvisi" className={riquadro}>
                <h2 id="avvisi" className="border-b p-3 text-base font-semibold sm:px-4">Da sistemare nel {annoOra}</h2>
                <div className="p-3 text-sm sm:px-4">
                  <StatoLettura q={quadro}>
                    {segnali.length === 0 ? <p className="text-muted-foreground">{riga ? "Niente da sistemare sui documenti dell’anno." : "Nessun dato per questo cliente."}</p> : (
                      <ul className="space-y-1.5">{segnali.map((s) => <li key={s.testo}><Link to={apri(s.pagina)} className={cn("font-medium hover:underline", s.grave ? "text-red-700 dark:text-red-300" : "text-amber-800 dark:text-amber-300")}>{s.grave ? "Urgente: " : ""}{s.testo}</Link></li>)}</ul>
                    )}
                  </StatoLettura>
                </div>
              </section>

              <section aria-labelledby="scadenze-cliente" className={cn(riquadro, "overflow-hidden")}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3 sm:px-4">
                  <h2 id="scadenze-cliente" className="text-base font-semibold">Scadenze aperte e arretrati fino al {dataBreve(giorniDa(oggiIso, 90))}</h2>
                  <Link className={cn(collegamento, "text-xs print:hidden")} to={`/commercialista/scadenzario?cliente=${companyId}&giorni=90`}>Apri nello scadenzario</Link>
                </div>
                {aperte.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nessuna scadenza aperta.{!cliente.iva_periodicita && " Le date IVA compaiono quando l’azienda imposta la periodicità."}</p>
                  : <ElencoScadenze voci={aperte} colleghi={colleghi} oggi={oggiIso} mostraCliente={false} />}
              </section>

              {firm?.id && <Fascicolo key={firm.id+companyId} studio={firm.id} azienda={companyId} scrivi={colleghi.puoScrivere} />}
              <Cassa key={companyId} />
              <section aria-labelledby="scaduti" className={riquadro}>
                <h2 id="scaduti" className="border-b p-3 text-base font-semibold sm:px-4">Incassi e pagamenti scaduti</h2>
                <StatoLettura q={scaduti}>
                  <div className="grid divide-y md:grid-cols-2 md:divide-x md:divide-y-0">
                    {([["entrata", "Da incassare"], ["uscita", "Da pagare"]] as const).map(([verso, titolo]) => {
                      const righe = (scaduti.data ?? []).filter((r) => r.verso === verso);
                      return (
                        <div key={verso} className="min-w-0 p-3 sm:px-4">
                          <h3 className="flex flex-wrap items-baseline justify-between gap-2 text-sm font-medium">{titolo}<span className="tabular-nums">{formatCurrency(righe[0]?.totale ?? 0)}</span></h3>
                          {righe.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">Niente di scaduto.</p> : <>
                            <ul className="mt-2 space-y-1.5 text-sm">{righe.map((r) => <li key={r.id} className="flex items-baseline justify-between gap-3"><span className="min-w-0 break-words"><span className="tabular-nums text-muted-foreground">{dataBreve(r.scadenza)}</span> {r.descrizione || "Senza descrizione"}</span><span className="shrink-0 tabular-nums">{formatCurrency(r.residuo)}</span></li>)}</ul>
                            {Number(righe[0].quante) > righe.length && <p className="mt-2 text-xs text-muted-foreground">Le {righe.length} più vecchie su {righe[0].quante}. Il totale le comprende tutte.</p>}
                          </>}
                        </div>
                      );
                    })}
                  </div>
                  <p className="border-t p-3 text-sm sm:px-4 print:hidden"><Link className={collegamento} to={apri("/azienda/scadenzario")}>Apri lo scadenzario dell’azienda</Link></p>
                </StatoLettura>
              </section>
            </div>

            <aside className="min-w-0 space-y-4 print:!block">
              <nav aria-labelledby="vai-a" className={cn(riquadro, "p-3 sm:p-4 print:hidden")}>
                <h2 id="vai-a" className="text-sm font-semibold">Vai nell’azienda</h2>
                <ul className="mt-2 grid grid-cols-2 gap-x-3 text-sm lg:grid-cols-1">{PAGINE_CLIENTE.map((p) => <li key={p.pagina}><Link className={cn(collegamento, "block py-1")} to={apri(p.pagina)}>{p.label}</Link></li>)}</ul>
              </nav>
              <section aria-labelledby="richieste-cliente" className={cn(riquadro, "p-3 text-sm sm:p-4")}>
                <h2 id="richieste-cliente" className="font-semibold">Le mie richieste aperte</h2>
                {richieste.isError ? <p className="mt-2 text-muted-foreground">Non è stato possibile leggerle.</p> : richieste.isPending ? <p className="mt-2 text-muted-foreground">Caricamento…</p>
                  : inAttesa.length === 0 ? <p className="mt-2 text-muted-foreground">Nessuna richiesta in attesa di risposta.</p>
                  : <p className="mt-2"><Link className={collegamento} to={`/commercialista/richieste?stato=pending&filtroAzienda=${companyId}`}>{inAttesa.length} in attesa, la prima del {dataBreve(inAttesa[inAttesa.length - 1].created_at)}</Link></p>}
                <p className="mt-2 print:hidden"><Link className={collegamento} to={`/commercialista/richieste?azienda=${companyId}`}>Nuova richiesta</Link></p>
              </section>
              <section id="messaggi" aria-labelledby="messaggi-titolo" className={cn(riquadro, "scroll-mt-20 p-3 sm:p-4")}>
                <h2 id="messaggi-titolo" className="text-sm font-semibold">Messaggi con l’impresa</h2>
                <p className="mb-2 text-xs text-muted-foreground">Li leggono il titolare e gli amministratori dell’azienda.</p>
                <MessaggiImpresa azienda={companyId} nomeAzienda={cliente.nome} puoScrivere={colleghi.puoScrivere} />
              </section>
              <section aria-labelledby="nota-cliente" className={cn(riquadro, "p-3 sm:p-4")}>
                <h2 id="nota-cliente" className="text-sm font-semibold">Nota interna</h2>
                <p className="mb-2 text-xs text-muted-foreground">Solo per lo studio: l’impresa non la vede.</p>
                <NotaCliente key={companyId} cliente={cliente} puoScrivere={colleghi.puoScrivere} />
              </section>
              <section id="incarico" aria-labelledby="incarico-titolo" className={cn(riquadro, "scroll-mt-20 p-3 sm:p-4")}>
                <h2 id="incarico-titolo" className="text-sm font-semibold">Controlli dell’incarico</h2>
                <PerimetroIncarico azienda={companyId} puoDecidere={colleghi.puoAssegnare} />
              </section>
            </aside>
          </div>
          <p className="text-xs text-muted-foreground">L’IVA è quella delle fatture, per data documento: l’importo ufficiale è nella liquidazione dell’azienda. Le date IVA e LIPE sono quelle ordinarie, senza proroghe.</p>
        </>}
      </StatoLettura>
    </div>
  );
}
