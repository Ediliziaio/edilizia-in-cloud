/**
 * Commesse → Rapportini → Rendiconti → Da fatturare: il rendiconto di periodo (quello che somma i
 * giornalieri e diventa la fattura) senza entrare in una commessa.
 *
 * 19/12/2026: una tabella sola, committente → commesse, pensata per centinaia di righe. Si cerca per
 * committente o commessa, si ordina, si apre a pagine. «Prepara» su una commessa fa il rendiconto di
 * quella commessa (Impresa Vulcano: uno per commessa Techbau); «Per contratto» sul committente li prende
 * tutte. Le giornate e la composizione stanno nel pannello laterale, non più accodate sotto.
 */
import { ControlliPeriodo } from "./ControlliPeriodo";
import { bloccoBozza } from "@/lib/rendiconti/controlliBozza";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Fragment, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Search, X } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { NumeriBarra, BARRA_VISTA, CERCA_VISTA } from "@/components/orders/NumeriBarra";
import { PannelloRendicontoPeriodo, type BersaglioPannello } from "@/components/orders/PannelloRendicontoPeriodo";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { cn } from "@/lib/utils";
import { elencoRendicontiAzienda, righeSciolteAzienda, type RendicontoAzienda } from "@/lib/rendiconti/rendicontiAzienda";
import { cercaCommittenti, committentiDaFatturare, type RigaPeriodoCommittente } from "@/lib/rendiconti/periodoAzienda";

const giornoIT = (iso: string | null) => {
  if (!iso) return "";
  const [a, m, g] = iso.split("-");
  return g && m && a ? `${g}/${m}/${a.slice(2)}` : iso;
};
const periodo = (dal: string | null, al: string | null) => (dal ? (dal === al ? giornoIT(dal) : `${giornoIT(dal)} – ${giornoIT(al)}`) : "—");

type Ordine = "importo" | "nome" | "vecchie";
const PAGINA = 25;

export default function RendicontiPeriodoAzienda() {
  const tr = useT();
  const qc = useQueryClient();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permessi = usePermissions();
  const { canViewOrderAmounts, canViewOrders } = permessi;
  const blocco = bloccoBozza(permessi);
  const [cerca, setCerca] = useState("");
  const [ordine, setOrdine] = useState<Ordine>("importo");
  // Raggruppate per committente (di serie) o una riga per commessa, senza gruppi (19/12/2026).
  const [raggruppa, setRaggruppa] = useState<"committente" | "commessa">("committente");
  const [pagina, setPagina] = useState<{ chiave: string; n: number }>({ chiave: "", n: PAGINA });
  const [aperti, setAperti] = useState<Set<string>>(new Set());
  const [daEstendere, setDaEstendere] = useState<string | null>(null);
  const [pannello, setPannello] = useState<BersaglioPannello | null>(null);

  // La chiave comincia con «appalto-rendiconto»: quando SalAppalto compone o collega, si ricarica da sola.
  const lettura = useQuery({
    queryKey: ["appalto-rendiconto", "azienda-giornalieri", companyId],
    enabled: !!companyId && canViewOrders && canViewOrderAmounts,
    // Le giornate (rendiconti del giorno) e le righe scritte direttamente sulla commessa: il rendiconto di
    // periodo le prende tutte e due, e «Da fatturare» deve dire quanto ci finirà dentro davvero.
    queryFn: async () => {
      const [giornate, sciolte] = await Promise.all([elencoRendicontiAzienda(companyId!, null, null), righeSciolteAzienda(companyId!)]);
      return [...giornate, ...sciolte];
    },
    staleTime: 0,
    refetchOnMount: "always",
  });
  const salAperti = useQuery({
    queryKey: ["appalto-sal", "aperti-azienda", companyId],
    enabled: !!companyId && canViewOrders && canViewOrderAmounts,
    queryFn: async () => {
      const db = supabase as unknown as { from: (t: string) => any };
      const { data, error } = await db.from("appalto_sal").select("committente_id, order_id")
        .eq("company_id", companyId!).neq("stato", "fatturato");
      if (error) throw error;
      const perCommittente = new Map<string, number>();
      const perCommessa = new Map<string, number>();
      for (const s of (data ?? []) as Array<{ committente_id: string | null; order_id: string | null }>) {
        if (s.committente_id) perCommittente.set(s.committente_id, (perCommittente.get(s.committente_id) ?? 0) + 1);
        if (s.order_id) perCommessa.set(s.order_id, (perCommessa.get(s.order_id) ?? 0) + 1);
      }
      return { perCommittente, perCommessa };
    },
    staleTime: 0,
    refetchOnMount: "always",
  });

  // Il riepilogo «per committente» degli altri elenchi vive sotto ["rendiconti-azienda"]: si tiene allineato.
  useEffect(() => { void qc.invalidateQueries({ queryKey: ["rendiconti-azienda"] }); }, [qc, lettura.dataUpdatedAt, salAperti.dataUpdatedAt]);

  const tutti = useMemo(
    () => committentiDaFatturare(lettura.data ?? [], salAperti.data?.perCommittente ?? new Map(), salAperti.data?.perCommessa ?? new Map()),
    [lettura.data, salAperti.data],
  );
  const righe = useMemo(() => {
    const trovati = cercaCommittenti(tutti, cerca);
    if (ordine === "nome") return [...trovati].sort((a, b) => a.nome.localeCompare(b.nome, "it"));
    if (ordine === "vecchie") return [...trovati].sort((a, b) => (a.primaData ?? "9999").localeCompare(b.primaData ?? "9999"));
    return trovati;
  }, [tutti, cerca, ordine]);

  // Cambiati i filtri si riparte dalla prima pagina.
  const chiavePagina = JSON.stringify([cerca, ordine, raggruppa]);
  const quanti = pagina.chiave === chiavePagina ? pagina.n : PAGINA;
  const setQuanti = (f: (q: number) => number) => setPagina({ chiave: chiavePagina, n: f(quanti) });

  if (!canViewOrders || permessi.isLoading || permessi.loadError) return <p role="status">{blocco && tr(blocco)}</p>;
  if (!canViewOrderAmounts) {
    return <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
      {tr("I rendiconti hanno i prezzi: per vederli serve il permesso «Venduto e importi». Chiedilo al titolare.")}
    </p>;
  }
  if (lettura.isLoading || salAperti.isLoading) return <Skeleton className="h-64 w-full rounded-xl" />;
  const errore = lettura.error ?? salAperti.error;
  if (errore) {
    return <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      {messaggioErrore(errore, tr("Elenco non caricato"))}
      <Button size="sm" variant="outline" onClick={() => { void lettura.refetch(); void salAperti.refetch(); }}>{tr("Riprova")}</Button>
    </div>;
  }

  const completi = new Map(tutti.map(g => [g.chiave, g]));
  const intero = daEstendere ? completi.get(daEstendere) : undefined;
  const filtrato = righe.find(g => g.chiave === daEstendere);
  const visibili = righe.slice(0, quanti);
  const cercando = cerca.trim().length > 0;
  const espanso = (g: RigaPeriodoCommittente<RendicontoAzienda>) => g.commesse.length > 1 && (cercando || aperti.has(g.chiave) || righe.length <= 3);
  const alterna = (k: string) => setAperti((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  type RigaCommessa = RigaPeriodoCommittente<RendicontoAzienda>["commesse"][number] & { g: RigaPeriodoCommittente<RendicontoAzienda> };
  const commessePiatte: RigaCommessa[] = raggruppa === "commessa"
    ? righe.flatMap((g) => g.commesse.map((c) => ({ ...c, g })))
        .sort((a, b) => ordine === "nome" ? `${a.codice ?? ""} ${a.nome}`.localeCompare(`${b.codice ?? ""} ${b.nome}`, "it")
          : ordine === "vecchie" ? (a.primaData ?? "9999").localeCompare(b.primaData ?? "9999")
          : b.importo - a.importo)
    : [];
  const somma = {
    committenti: righe.filter((g) => g.giornate > 0).length,
    commesse: righe.reduce((s, g) => s + g.commesse.filter((c) => c.giornate > 0).length, 0),
    giornate: righe.reduce((s, g) => s + g.giornate, 0),
    importo: righe.reduce((s, g) => s + g.importo, 0),
  };

  const apri = (g: RigaPeriodoCommittente<RendicontoAzienda>, c?: RigaPeriodoCommittente<RendicontoAzienda>["commesse"][number]) => {
    if (!g.committenteId) return;
    setPannello({
      committenteId: g.committenteId, committente: g.nome,
      orderId: c?.orderId ?? null, commessa: c ? [c.codice, c.nome].filter(Boolean).join(" · ") : null,
      inAttesa: c ? c.inAttesa : g.inAttesa,
    });
  };
  // Le giornate del popup si rileggono dai dati aggiornati: composto il rendiconto, spariscono da lì.
  const pannelloVivo: BersaglioPannello | null = pannello && (() => {
    const g = tutti.find((x) => x.committenteId === pannello.committenteId);
    const c = pannello.orderId ? g?.commesse.find((x) => x.orderId === pannello.orderId) : undefined;
    return { ...pannello, inAttesa: (pannello.orderId ? c?.inAttesa : g?.inAttesa) ?? [] };
  })();
  const celle = (x: { giornate: number; importo: number; senzaPrezzo: number; primaData: string | null; ultimaData: string | null; aperti: number }) => <>
    <td className="px-2 py-1.5 text-right tabular-nums">{x.giornate || <span className="text-slate-300">–</span>}</td>
    <td className="px-2 py-1.5 text-right font-semibold tabular-nums">
      {x.importo ? formatCurrency(x.importo) : <span className="font-normal text-slate-300">–</span>}
      {x.senzaPrezzo > 0 && <span className="ml-1 text-[10px] font-normal text-amber-700" >⚠ {x.senzaPrezzo} {tr("senza prezzo")}</span>}
    </td>
    <td className="whitespace-nowrap px-2 py-1.5 tabular-nums text-slate-600">{periodo(x.primaData, x.ultimaData)}</td>
    <td className={cn("px-2 py-1.5 text-right tabular-nums", x.aperti > 0 ? "font-semibold text-amber-700" : "text-slate-300")}>{x.aperti || "–"}</td>
  </>;

  return (
    <div className="space-y-2">
      {blocco && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{tr(blocco)}</p>}
      {companyId && <ControlliPeriodo key={companyId} companyId={companyId} dati={lettura.data ?? []} cerca={setCerca} />}
      <div className={BARRA_VISTA}>
        <div className={CERCA_VISTA}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={tr("Cerca committente o commessa")} aria-label={tr("Cerca committente o commessa")} className="h-8 pl-8 pr-7 text-xs" />
          {cercando && <button type="button" aria-label={tr("Cancella")} onClick={() => setCerca("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"><X className="h-3.5 w-3.5" /></button>}
        </div>
        <OfficeSelect label={tr("Ordina")} value={ordine} onValueChange={(v) => setOrdine(v as Ordine)} className="h-8 w-48 text-xs max-sm:flex-1"
          options={[{ value: "importo", label: tr("Prima chi vale di più") }, { value: "vecchie", label: tr("Prima le giornate più vecchie") }, { value: "nome", label: tr("Per nome") }]} />
        <div role="group" aria-label={tr("Raggruppa")} className="flex gap-0.5 rounded-lg bg-slate-100 p-0.5 text-xs">
          {([["committente", tr("Per committente")], ["commessa", tr("Per commessa")]] as const).map(([id, etichetta]) => (
            <button key={id} type="button" aria-pressed={raggruppa === id} onClick={() => setRaggruppa(id)}
              className={cn("rounded-md px-2.5 py-1", raggruppa === id ? "bg-white font-semibold text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-900")}>{etichetta}</button>
          ))}
        </div>
        <NumeriBarra numeri={[
          { etichetta: tr("Committenti"), valore: somma.committenti },
          { etichetta: tr("Commesse"), valore: somma.commesse },
          { etichetta: tr("Giornalieri e gruppi diretti"), valore: somma.giornate },
          { etichetta: tr("Da mettere nel rendiconto"), valore: formatCurrency(somma.importo), tono: "ambra" },
        ]} />
      </div>

      {tutti.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{tr("Niente da fatturare: nessuna giornata confermata in attesa e nessun rendiconto di periodo aperto.")}</p>
      ) : righe.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{tr("Nessun committente o commessa con questo nome.")}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-xs">
            <caption className="sr-only">{tr("Committenti e commesse con giornate da fatturare")}</caption>
            <thead className="sticky top-0 z-[1] bg-slate-50 text-left text-[11px] text-slate-500">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">{tr("Committente")} / {tr("Commessa")}</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">{tr("Giornalieri e gruppi diretti")}</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">{tr("Valgono")}</th>
                <th scope="col" className="px-2 py-2 font-medium" title={tr("Dal primo all'ultimo giorno")}>{tr("Periodo")}</th>
                <th scope="col" className="px-2 py-2 text-right font-medium" title={tr("Rendiconti di periodo già fatti e non ancora fatturati")}>{tr("Aperti")}</th>
                <th scope="col" className="px-3 py-2"><span className="sr-only">{tr("Azioni")}</span></th>
              </tr>
            </thead>
            <tbody>
              {raggruppa === "commessa" ? commessePiatte.slice(0, quanti).map((c) => (
                <tr key={c.orderId} className="border-t border-slate-100">
                  <td className="px-3 py-1.5">
                    <span className="font-medium text-slate-900">{c.codice && <span className="mr-1.5 tabular-nums text-slate-500">{c.codice}</span>}{c.nome}</span>
                    <span className="ml-1.5 text-slate-500">· {c.g.nome}</span>
                  </td>
                  {celle(c)}
                  <td className="whitespace-nowrap px-3 py-1 text-right">
                    {c.g.committenteId && <Button size="sm" variant={c.giornate > 0 ? "default" : "outline"} className="h-7 px-2.5 text-xs" onClick={() => apri(c.g, c)}>{!blocco && c.giornate > 0 ? tr("Prepara") : tr("Apri")}</Button>}
                  </td>
                </tr>
              )) : visibili.map((g) => {
                const una = g.commesse.length === 1 ? g.commesse[0] : null;
                const completo = completi.get(g.chiave)!;
                const amplia = completo.commesse.length > g.commesse.length;
                const aperto = espanso(g);
                const senzaScheda = !g.committenteId;
                return (
                  <Fragment key={g.chiave}>
                    <tr className={cn("border-t border-slate-200", aperto && "bg-slate-50/70")}>
                      <td className="px-3 py-1.5">
                        <div className="flex min-w-0 items-center gap-1.5">
                          {g.commesse.length > 1
                            ? <button type="button" aria-expanded={aperto} onClick={() => alterna(g.chiave)} className="flex min-w-0 items-center gap-1 text-left font-semibold text-slate-900">
                                {aperto ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
                                <span className="truncate">{g.nome}</span>
                                <span className="shrink-0 rounded bg-slate-100 px-1.5 text-[10px] font-medium text-slate-600">{g.commesse.length} {tr("commesse")}</span>
                              </button>
                            : <span className="min-w-0 pl-5">
                                <span className="font-semibold text-slate-900">{g.nome}</span>
                                {una && <span className="ml-1.5 text-slate-500">· {[una.codice, una.nome].filter(Boolean).join(" · ")}</span>}
                              </span>}
                          {senzaScheda && <span className="shrink-0 text-[10px] text-slate-400" title={tr("Senza scheda cliente: non si può comporre il rendiconto di periodo")}>{tr("Senza scheda")}</span>}
                        </div>
                      </td>
                      {celle(g)}
                      <td className="whitespace-nowrap px-3 py-1 text-right">
                        {!senzaScheda && (una
                          ? <Button size="sm" variant={una.giornate > 0 ? "default" : "outline"} className="h-7 px-2.5 text-xs" onClick={() => apri(g, una)}>{!blocco && una.giornate > 0 ? tr("Prepara") : tr("Apri")}</Button>
                          : <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" title={tr("Una bozza per contratto")} onClick={() => amplia ? setDaEstendere(g.chiave) : apri(g)}>
                            {amplia ? <>{tr("Tutte le commesse")} ({completo.commesse.length}) · {formatCurrency(completo.importo)}</>
                              : !blocco && g.giornate > 0 ? tr("Per contratto") : tr("Apri")}
                          </Button>)}
                      </td>
                    </tr>
                    {aperto && g.commesse.map((c) => (
                      <tr key={c.orderId} className="border-t border-slate-100 bg-white">
                        <td className="py-1 pl-9 pr-3 text-slate-700">
                          {c.codice && <span className="mr-1.5 tabular-nums text-slate-500">{c.codice}</span>}{c.nome}
                        </td>
                        {celle(c)}
                        <td className="whitespace-nowrap px-3 py-1 text-right">
                          {!senzaScheda && <Button size="sm" variant={c.giornate > 0 ? "secondary" : "ghost"} className="h-6 px-2.5 text-xs" onClick={() => apri(g, c)}>{!blocco && c.giornate > 0 ? tr("Prepara") : tr("Apri")}</Button>}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {(raggruppa === "commessa" ? commessePiatte.length : righe.length) > quanti && (
            <div className="flex items-center justify-center gap-3 border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
              <span>{tr("{n} di {tot}", { n: quanti, tot: raggruppa === "commessa" ? commessePiatte.length : righe.length })}</span>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setQuanti((q) => q + PAGINA)}>{tr("Mostra altri")}</Button>
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setQuanti(() => Math.max(righe.length, commessePiatte.length))}>{tr("Mostra tutti")}</Button>
            </div>
          )}
        </div>
      )}

      {intero && filtrato && (
        <Dialog open onOpenChange={open => { if (!open) setDaEstendere(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{tr("Tutte le commesse")} · {intero.nome}</DialogTitle>
              <DialogDescription>
                {tr("Ricerca")} · {formatCurrency(filtrato.importo)} → {tr("Totale")} · {formatCurrency(intero.importo)}
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-[45vh] overflow-y-auto">
              <strong>{tr("Fuori ricerca")}</strong>
              {intero.commesse.filter(c => !filtrato.commesse.some(x => x.orderId === c.orderId)).map(c =>
                <p key={c.orderId}>{c.codice} {c.nome} · {formatCurrency(c.importo)}</p>)}
            </div>
            <Button onClick={() => { setDaEstendere(null); apri(intero); }}>{tr("Includi tutte le commesse")}</Button>
            <Button variant="outline" onClick={() => setDaEstendere(null)}>{tr("Annulla")}</Button>
          </DialogContent>
        </Dialog>
      )}
      <PannelloRendicontoPeriodo bersaglio={pannelloVivo} onClose={() => setPannello(null)} />
    </div>
  );
}
