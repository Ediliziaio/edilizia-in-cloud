// src/components/orders/generali/condominio/CondominioDettaglio.tsx
// La pagina di un palazzo: i lavori sulle parti comuni, quelli nei singoli appartamenti e, per chi vede gli
// importi, quanto tocca a ogni proprietario. Non è un programma per amministratori: niente bilanci né solleciti.
import { lazy, Suspense, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { ArrowLeft, Building, DoorOpen, FileDown, FolderInput, Loader2, MoreHorizontal, Pencil, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { useIsMobile } from "@/hooks/use-mobile";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { CollegaCommesseDialog } from "@/components/orders/generali/CollegaCommesseDialog";
import { ModificaGeneraleDialog } from "@/components/orders/generali/ModificaGeneraleDialog";
import { useAuth } from "@/contexts/AuthContext";
import { messaggioGenerale, useCommesseCollegabili } from "@/hooks/useCommesseGenerali";
import { useCondominio, useQuoteAttive, useTabellaDelLavoro } from "@/hooks/useCondominio";
import { caricaAziendaDocumento } from "@/hooks/useGeneraleRendiconto";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import type { FigliaGenerale, RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { lavoroPrivato, ripartoCondominio, totaleMillesimi, type LavoroCondominio } from "@/lib/orders/generali/condominio";
import { datiRipartoPdf, millesimiIt, nomeFileRiparto } from "@/lib/orders/generali/condominioDocumento";
import { cn } from "@/lib/utils";

const AmministratoreDialog = lazy(() => import("@/components/orders/generali/condominio/AmministratoreDialog").then((m) => ({ default: m.AmministratoreDialog })));
const ProprietariDialog = lazy(() => import("@/components/orders/generali/condominio/ProprietariDialog").then((m) => ({ default: m.ProprietariDialog })));
const VersamentiDialog = lazy(() => import("@/components/orders/generali/condominio/VersamentiDialog").then((m) => ({ default: m.VersamentiDialog })));

const SCHEDA = "overflow-hidden rounded-2xl border bg-card shadow-sm max-sm:rounded-xl";
const RIGHE = 30;

export function CondominioDettaglio({ riepilogo: r }: { riepilogo: RiepilogoGenerale }) {
  const t = useT();
  const navigate = useNavigate();
  const { effectiveCompany } = useAuth();
  const permissions = usePermissions();
  const telefono = useIsMobile();
  const g = r.generale;
  const { data: c, isError, refetch } = useCondominio(g.id);
  const quote = useQuoteAttive(g.id);
  const tabellaDelLavoro = useTabellaDelLavoro(g.id);
  const puo = !permissions.solaLettura && !!permissions.canEditOrders;
  const { data: collegabili = [] } = useCommesseCollegabili(g.id, puo && !!g.clienteId);
  const fuori = collegabili.filter((x) => x.customer_id === g.clienteId && !x.commessa_generale_id).length;
  const [finestra, setFinestra] = useState<"collega" | "modifica" | "amministratore" | "proprietari" | null>(null);
  const [versamentiDi, setVersamentiDi] = useState<string | null>(null);
  const [tutti, setTutti] = useState(false);
  const [preparo, setPreparo] = useState(false);
  const chiudi = () => setFinestra(null);

  const lavori = new Map((c?.lavori ?? []).map((l) => [l.id, l]));
  const privato = (f: FigliaGenerale) => lavoroPrivato(lavori.get(f.id)?.clienteId, g.clienteId);
  const comuni = r.figlie.filter((f) => !privato(f));
  const privati = r.figlie.filter(privato);
  const importi = !!c?.importiVisibili;
  const riparto = c && importi ? ripartoCondominio(c, g.clienteId) : null;
  const totali = c?.tabelle.map((x) => ({ ...x, totale: totaleMillesimi(c.proprieta.map((p) => x.valori[p.id])) })) ?? [];
  const storti = totali.filter((x) => x.totale !== 1000);
  const totaleComuni = comuni.reduce((s, f) => s + (lavori.get(f.id)?.conIva ?? 0), 0);
  const conQuote = !!c?.quoteAttive;
  const aperta = versamentiDi ? riparto?.righe.find((x) => x.proprieta.id === versamentiDi) : undefined;
  const a = c?.amministratore;

  const scarica = async () => {
    if (!c || !riparto || !effectiveCompany?.id) return;
    setPreparo(true);
    try {
      const [{ pdf }, { RipartoPDF }, azienda] = await Promise.all([
        import("@react-pdf/renderer"), import("@/components/orders/generali/condominio/RipartoPDF"), caricaAziendaDocumento(effectiveCompany.id, effectiveCompany.name),
      ]);
      const d = datiRipartoPdf({
        azienda, condominio: g.nome, amministratore: a?.nome ?? null, data: format(new Date(), "yyyy-MM-dd"), riparto,
        tabelle: totali.map((x) => x.nome), totaliMillesimi: totali.map((x) => x.totale), nomi: new Map(r.figlie.map((f) => [f.id, f.nome])),
      });
      const url = URL.createObjectURL(await pdf(<RipartoPDF d={d} />).toBlob());
      Object.assign(document.createElement("a"), { href: url, download: nomeFileRiparto(g.nome) }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      toast.error(messaggioGenerale(e, "il PDF"));
    } finally {
      setPreparo(false);
    }
  };

  const riga = (f: FigliaGenerale, l: LavoroCondominio | undefined, suo: boolean) => (
    <li key={f.id} className="flex items-center gap-2 pr-3 hover:bg-muted/50 max-sm:pr-2">
      <Link to={`/azienda/ordini/${f.id}`} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-sm focus-visible:bg-muted/50 focus-visible:outline-none max-sm:pl-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{f.nome}</span>
          <span className="block truncate text-xs text-muted-foreground">{[suo && l?.cliente, f.codice, f.statoNome, f.avanzamento > 0 && t("{n}% fatto", { n: Math.round(f.avanzamento) })].filter(Boolean).join(" · ")}{!suo && c && c.tabelle.length > 1 && <span className="sm:hidden"> · {(c.tabelle.find((x) => x.id === l?.tabellaId) ?? c.tabelle[0]).nome}</span>}</span>
        </span>
        {importi && l && l.conIva > 0 && <span className="shrink-0 tabular-nums">{formatCurrency(l.conIva)}</span>}
      </Link>
      {!suo && c && c.tabelle.length > 1 && (
        <Select value={c.tabelle.some((x) => x.id === l?.tabellaId) ? l!.tabellaId! : c.tabelle[0].id} disabled={!puo || tabellaDelLavoro.isPending}
          onValueChange={(v) => tabellaDelLavoro.mutate({ commessa: f.id, tabella: v }, { onError: (e) => toast.error(messaggioGenerale(e, "la tabella")) })}>
          <SelectTrigger className="h-7 w-28 shrink-0 text-xs max-sm:hidden" aria-label={t("Tabella per dividere {nome}", { nome: f.nome })}><SelectValue /></SelectTrigger>
          <SelectContent>{c.tabelle.map((x) => <SelectItem key={x.id} value={x.id}>{x.nome}</SelectItem>)}</SelectContent>
        </Select>
      )}
    </li>
  );

  const aggiungi = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="shrink-0" aria-label={t("Aggiungi")}><Plus className="h-4 w-4 sm:mr-1.5" aria-hidden="true" /><span className="max-md:hidden">{t("Aggiungi")}</span></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => navigate(`/azienda/ordini/nuovo?generale=${g.id}${g.clienteId ? `&customer_id=${g.clienteId}` : ""}`)}><Building className="mr-2 h-4 w-4" aria-hidden="true" />{t("Un lavoro sulle parti comuni")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate(`/azienda/ordini/nuovo?generale=${g.id}`)}><DoorOpen className="mr-2 h-4 w-4" aria-hidden="true" />{t("Un lavoro in un appartamento")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setFinestra("collega")}><FolderInput className="mr-2 h-4 w-4" aria-hidden="true" />{t("Una commessa che c'è già")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const datiInRiga = (
    <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums max-md:text-xs md:border-t md:pt-2">
      <span>{comuni.length === 1 ? t("1 lavoro comune") : t("{n} lavori comuni", { n: comuni.length })}{importi && totaleComuni > 0 && <>: <b className="font-semibold">{formatCurrency(totaleComuni)}</b> {t("con IVA")}</>}</span>
      {privati.length > 0 && <span>{privati.length === 1 ? t("1 in un appartamento") : t("{n} negli appartamenti", { n: privati.length })}</span>}
      {a && (
        <span className="min-w-0 text-muted-foreground">
          {t("lo amministra {nome}", { nome: a.nome })}
          {a.telefono && <> · <a className="hover:underline" href={`tel:${a.telefono.replace(/[^+\d]/g, "")}`}>{a.telefono}</a></>}
          {a.email && <span className="max-sm:hidden"> · <a className="hover:underline" href={`mailto:${a.email}`}>{a.email}</a></span>}
        </span>
      )}
    </p>
  );

  return (
    <div className="space-y-4 max-md:space-y-3">
      {telefono ? <div>
        <TestataScheda titolo={g.nome} icona={Building} nuovo={puo ? aggiungi : undefined}
          sotto={[g.codice, g.cliente !== g.nome && g.cliente].filter(Boolean).join(" · ") || undefined}
          altre={puo ? [
            { etichetta: t("Modifica nome e codice"), icona: Pencil, onSelect: () => setFinestra("modifica") },
            { etichetta: a ? t("Cambia amministratore") : t("Aggiungi l'amministratore"), icona: Users, disabled: !c, onSelect: () => setFinestra("amministratore") },
          ] : undefined} />
        {datiInRiga}
      </div> : <header className="rounded-2xl border bg-card px-4 py-3 shadow-sm max-sm:rounded-xl max-sm:px-3">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" className="-ml-2 h-8 w-8 shrink-0" aria-label={t("Torna alle commesse")} onClick={() => navigate("/azienda/ordini")}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-bold max-sm:text-base" title={g.nome}>{g.nome}</h1>
            <p className="truncate text-xs text-muted-foreground">{[g.codice, g.cliente !== g.nome && g.cliente].filter(Boolean).join(" · ")}</p>
          </div>
          {puo && (
            <>
              {aggiungi}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={t("Altre azioni")}><MoreHorizontal className="h-4 w-4" aria-hidden="true" /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setFinestra("modifica")}>{t("Modifica nome e codice")}</DropdownMenuItem>
                  <DropdownMenuItem disabled={!c} onSelect={() => setFinestra("amministratore")}>{a ? t("Cambia amministratore") : t("Aggiungi l'amministratore")}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
        {datiInRiga}
      </header>}

      {isError && !c ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm">
          {t("Non riesco a leggere questo condominio.")}
          <Button size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>
        </div>
      ) : !c ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : (
        <>
          <section aria-labelledby="parti-comuni" className={SCHEDA}>
            <h2 id="parti-comuni" className="border-b px-4 py-2 text-sm font-semibold max-sm:px-3">{t("Parti comuni")}</h2>
            {comuni.length > 0 ? <ul className="divide-y">{comuni.map((f) => riga(f, lavori.get(f.id), false))}</ul>
              : <p className="px-4 py-5 text-center text-sm text-muted-foreground">{t("Qui non c'è ancora nessun lavoro.")}</p>}
            {fuori > 0 && (
              <p className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-4 py-1.5 text-xs max-sm:px-3">
                {fuori === 1 ? t("C'è un'altra commessa di questo cliente.") : t("Ci sono altre {n} commesse di questo cliente.", { n: fuori })}
                <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setFinestra("collega")}>{t("Scegli quali mettere qui")}</Button>
              </p>
            )}
          </section>

          {privati.length > 0 && (
            <section aria-labelledby="appartamenti" className={SCHEDA}>
              <h2 id="appartamenti" className="border-b px-4 py-2 text-sm font-semibold max-sm:px-3">{t("Negli appartamenti")} <span className="font-normal text-muted-foreground">{t("li paga il singolo proprietario")}</span></h2>
              <ul className="divide-y">{privati.map((f) => riga(f, lavori.get(f.id), true))}</ul>
            </section>
          )}

          {riparto && (c.proprieta.length > 0 || puo) && (
            <section aria-labelledby="proprietari" className={SCHEDA}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-4 py-1.5 max-sm:px-3">
                <h2 id="proprietari" className="min-w-0 flex-1 text-sm font-semibold">{t("Proprietari")}{c.proprieta.length > 0 && <span className="font-normal text-muted-foreground max-sm:hidden"> ({c.proprieta.length})</span>}</h2>
                {c.proprieta.length > 0 && (
                  <>
                    {puo && (
                      <label className="flex items-center gap-1.5 text-xs">
                        <Switch className="scale-75" checked={conQuote} disabled={quote.isPending} onCheckedChange={(v) => quote.mutate(v, { onError: (e) => toast.error(messaggioGenerale(e, "questa scelta")) })} />
                        {t("Segna chi ha versato")}
                      </label>
                    )}
                    {riparto.totale > 0 && (
                      <Button size="sm" variant="ghost" className="h-8 max-sm:w-8 max-sm:p-0" disabled={preparo} aria-label={t("PDF per l'amministratore")} title={t("PDF per l'amministratore")} onClick={() => void scarica()}>
                        {preparo ? <Loader2 className="h-4 w-4 animate-spin sm:mr-1.5" aria-hidden="true" /> : <FileDown className="h-4 w-4 sm:mr-1.5" aria-hidden="true" />}<span className="max-sm:hidden">PDF</span>
                      </Button>
                    )}
                    {puo && <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={t("Modifica proprietari e millesimi")} onClick={() => setFinestra("proprietari")}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>}
                  </>
                )}
              </div>
              {c.proprieta.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm max-sm:px-3">
                  <span className="text-muted-foreground">{t("Con l'elenco dei proprietari l'app divide la spesa per millesimi.")}</span>
                  <Button size="sm" variant="outline" className="h-8" onClick={() => setFinestra("proprietari")}><Users className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />{t("Aggiungi i proprietari")}</Button>
                </div>
              ) : (
                <>
                  {(storti.length > 0 || riparto.nonDivisi.length > 0) && (
                    <div className="border-b bg-amber-50 px-4 py-1.5 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200 max-sm:px-3">
                      {storti.map((x) => <p key={x.id}>{t("«{tabella}» fa {totale} millesimi e non 1.000: controlla con l'amministratore prima di mandare le quote.", { tabella: x.nome, totale: millesimiIt(x.totale) })}</p>)}
                      {riparto.nonDivisi.length > 0 && <p>{t("Non divisi, perché mancano i millesimi: {lavori}.", { lavori: riparto.nonDivisi.map((l) => r.figlie.find((f) => f.id === l.id)?.nome ?? "—").join(", ") })}</p>}
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="text-xs text-muted-foreground">
                        <tr className="border-b">
                          <th scope="col" className="px-4 py-1.5 text-left font-medium max-sm:px-3">{t("Proprietario")}</th>
                          {totali.map((x) => <th key={x.id} scope="col" className="px-2 py-1.5 text-right font-medium max-md:hidden">{totali.length === 1 ? t("Millesimi") : x.nome}</th>)}
                          <th scope="col" className={cn("px-4 py-1.5 text-right font-medium max-sm:px-3", conQuote && "max-sm:hidden")}>{t("Quota")}</th>
                          {conQuote && <th scope="col" className="px-2 py-1.5 text-right font-medium max-sm:hidden">{t("Versato")}</th>}
                          {conQuote && <th scope="col" className="px-4 py-1.5 text-right font-medium max-sm:px-3">{t("Manca")}</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y tabular-nums">
                        {(tutti ? riparto.righe : riparto.righe.slice(0, RIGHE)).map((x) => (
                          <tr key={x.proprieta.id} className={conQuote ? "hover:bg-muted/50" : undefined}>
                            <td className="max-w-0 px-4 py-1.5 max-sm:px-3 w-full">
                              {conQuote ? <button type="button" className="block max-w-full truncate text-left font-medium hover:underline" onClick={() => setVersamentiDi(x.proprieta.id)}>{x.proprieta.nome}</button>
                                : <span className="block truncate font-medium">{x.proprieta.nome}</span>}
                              {(x.proprieta.unita || conQuote) && <span className={cn("block truncate text-xs text-muted-foreground", !x.proprieta.unita && "sm:hidden")}>{x.proprieta.unita}{conQuote && <span className="sm:hidden">{x.proprieta.unita && " · "}{t("quota {importo}", { importo: formatCurrency(x.quota) })}</span>}</span>}
                            </td>
                            {x.millesimi.map((m, i) => <td key={totali[i].id} className="px-2 py-1.5 text-right text-muted-foreground max-md:hidden">{millesimiIt(m)}</td>)}
                            <td className={cn("whitespace-nowrap px-4 py-1.5 text-right max-sm:px-3", conQuote && "max-sm:hidden")}>{formatCurrency(x.quota)}</td>
                            {conQuote && <td className="whitespace-nowrap px-2 py-1.5 text-right text-muted-foreground max-sm:hidden">{x.versato > 0 ? formatCurrency(x.versato) : "—"}</td>}
                            {conQuote && <td className={cn("whitespace-nowrap px-4 py-1.5 text-right max-sm:px-3", x.manca > 0 ? "font-medium text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400")}>
                              {x.manca > 0 ? formatCurrency(x.manca) : x.manca < 0 ? t("{importo} in più", { importo: formatCurrency(-x.manca) }) : t("a posto")}
                            </td>}
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="border-t bg-muted/30 font-semibold tabular-nums">
                        <tr>
                          <th scope="row" className="px-4 py-1.5 text-left max-sm:px-3">{t("Totale")}</th>
                          {totali.map((x) => <td key={x.id} className="px-2 py-1.5 text-right max-md:hidden">{millesimiIt(x.totale)}</td>)}
                          <td className={cn("whitespace-nowrap px-4 py-1.5 text-right max-sm:px-3", conQuote && "max-sm:hidden")}>{formatCurrency(riparto.totale)}</td>
                          {conQuote && <td className="whitespace-nowrap px-2 py-1.5 text-right max-sm:hidden">{formatCurrency(riparto.versato)}</td>}
                          {conQuote && <td className="whitespace-nowrap px-4 py-1.5 text-right max-sm:px-3">{formatCurrency(riparto.righe.reduce((s, x) => s + Math.max(0, x.manca), 0))}</td>}
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-1.5 text-xs text-muted-foreground max-sm:px-3">
                    <span>{conQuote ? t("I versamenti li dice l'amministratore. I tuoi incassi restano le fatture pagate.") : t("Proposta con IVA compresa: la divisione definitiva la decide il condominio.")}</span>
                    {riparto.righe.length > RIGHE && <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setTutti(!tutti)}>{tutti ? t("Mostra meno") : t("Mostra tutti ({n})", { n: riparto.righe.length })}</Button>}
                  </div>
                </>
              )}
            </section>
          )}
        </>
      )}

      {finestra === "collega" && <CollegaCommesseDialog open onOpenChange={(o) => !o && chiudi()} riepilogo={r} />}
      {finestra === "modifica" && <ModificaGeneraleDialog open onOpenChange={(o) => !o && chiudi()} riepilogo={r} />}
      <Suspense fallback={null}>
        {finestra === "amministratore" && c && <AmministratoreDialog generaleId={g.id} attuale={c.amministratore} onClose={chiudi} />}
        {finestra === "proprietari" && c && <ProprietariDialog generaleId={g.id} condominio={c} onClose={chiudi} />}
        {aperta && c && <VersamentiDialog generaleId={g.id} riga={aperta} versamenti={c.versamenti.filter((v) => v.proprietaId === aperta.proprieta.id)} puoModificare={puo} onClose={() => setVersamentiDi(null)} />}
      </Suspense>
    </div>
  );
}
