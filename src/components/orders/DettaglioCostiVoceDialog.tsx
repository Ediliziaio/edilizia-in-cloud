import { raggruppaCosti, type VistaCosti } from "@/lib/orders/analisiPrevisione";
import { costiDellaVoce, type CostoDellaVoce, type FiltroCostiVoce } from "@/lib/orders/filtroDettaglioConto";
import { costiPerDestinazione } from "@/lib/orders/quoteCostoCommessa";
/**
 * Conto economico della commessa → «cosa c'è dentro questo numero» (18/12/2026).
 *
 * Dal conto si apre qui sopra, in finestra, l'elenco di fatture e costi che fanno una voce
 * (materiali, subappalti…), un tipo di fornitore o una fase di lavoro: non si lascia la
 * commessa per andare a cercarli. Da ogni riga con fattura si apre la fattura, sempre in
 * finestra, dove il conto di costo si corregge riga per riga.
 *
 * Le righe sono gli stessi costi di useCostiDirettiPerTipo (company_costs della commessa,
 * diretti e ripartiti, per la quota della commessa): la somma chiude sul numero del conto.
 * Dal 18/12/2026 una voce prende le PARTI dei costi il cui conto appartiene a quella voce
 * (vociCantierePerConto, con le scelte dell'azienda): una fattura con materiali e trasporto
 * compare sotto i materiali per la parte dei materiali, sotto i noleggi per il resto.
 */
import { lazy, Suspense, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { costiPersonale } from "@/lib/authorization/consultazioniAccess";
import { useAuth } from "@/contexts/AuthContext";
import { allPaymentRows } from "@/hooks/useSupplierPayments";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency } from "@/lib/formatters";
import { contiDelDettaglio } from "@/lib/orders/filtroDettaglioConto";
import { etichettaCategoria } from "@/lib/fatturazione/contoPerRiga";
import { useVociCantiereAzienda } from "@/hooks/useVociCantiereAzienda";
import { VoceCantiereDelCosto } from "@/components/costi/VoceCantiereDelCosto";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const RiepilogoFatturaRicevuta = lazy(() => import("@/components/fatturazione/RiepilogoFatturaRicevuta").then((m) => ({ default: m.RiepilogoFatturaRicevuta })));

// suppliers.tipo e order_work_phase_id non sono ancora nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const dataIt = (iso?: string | null) => (iso && !iso.startsWith("9999") ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

export function DettaglioCostiVoceDialog({ orderId, titolo, filtro, manodopera, nelConto, onClose }: {
  orderId: string;
  titolo: string;
  filtro: FiltroCostiVoce;
  /** Solo per una fase: la manodopera interna già calcolata dal conto, mostrata accanto ai costi. */
  manodopera?: number;
  /** Il numero che il conto mostra per questa riga: se le fatture non lo coprono, si dice quanto manca. */
  nelConto?: number;
  onClose: () => void;
}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = costiPersonale(usePermissions());
  const attivo = !!orderId && !!companyId && permissions.canViewCosts && !permissions.isLoading && !permissions.actionPolicyInvalid && !permissions.loadError;
  const [fatturaAperta, setFatturaAperta] = useState<string | null>(null);
  const [vista, scegli] = useState<VistaCosti>("documenti");
  const fasi = useQuery({
    queryKey: ["commessa-fasi-costi", companyId, orderId, permissions.actionPermissionsRevision],
    enabled: attivo && vista === "fase",
    staleTime: 60_000,
    queryFn: async () => {
      if (!attivo) throw new Error("Accesso negato");
      const elenco = await allPaymentRows<{id: string; name: string}>((da,a) =>
        db.from("order_work_phases_visibili").select("id,name").eq("company_id", companyId).eq("order_id",orderId).order("id").range(da,a));
      return new Map(elenco.map(f => [f.id, f.name]));
    },
  });
  const vociAzienda = useVociCantiereAzienda();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["company-costs", "commessa-dettaglio-voce", orderId, companyId, permissions.actionPermissionsRevision],
    enabled: attivo,
    staleTime: 60_000,
    queryFn: async () => {
      if (!attivo) throw new Error("Accesso negato");
      const campi = "id, name, amount, category, order_id, allocations, purchase_order_id, order_external_team_id, order_work_phase_id, documento_riferimento, documento_data, ripartizione_categorie, conto_generale_id, supplier_id, suppliers(name, tipo)";
      const [diretti, ripartiti] = await Promise.all([
        allPaymentRows<CostoDellaVoce>((da, a) => db.from("company_costs").select(campi).eq("company_id", companyId).eq("order_id", orderId).is("annullato_il", null).order("id").range(da, a)),
        allPaymentRows<CostoDellaVoce>((da, a) => db.from("company_costs").select(campi).eq("company_id", companyId)
          .contains("allocations", JSON.stringify([{ order_id: orderId }])).is("annullato_il", null).order("id").range(da, a)),
      ]);
      const costi = await costiPerDestinazione(db, [...new Map([...diretti, ...ripartiti].map((c) => [c.id, c])).values()], orderId);
      const fatture = new Map<string, { id: string; numero: string | null; data: string | null }>();
      for (let i = 0; i < costi.length; i += 100) {
        const blocco = costi.slice(i, i + 100).map((c) => c.id);
        const { data: righe, error } = await db.from("fatture_ricevute").select("id, company_cost_id, numero_fattura, data_fattura").eq("company_id", companyId).in("company_cost_id", blocco);
        if (error) throw error;
        for (const f of (righe ?? []) as Array<{ id: string; company_cost_id: string; numero_fattura: string | null; data_fattura: string | null }>) {
          fatture.set(f.company_cost_id, { id: f.id, numero: f.numero_fattura, data: f.data_fattura });
        }
      }
      return { costi, fatture };
    },
  });
  const righe = useMemo(() => costiDellaVoce(data?.costi ?? [], filtro, orderId, vociAzienda.mappa), [data, filtro, orderId, vociAzienda.mappa]);
  if (!attivo) return null;
  const sub = filtro.per === "voce" && filtro.voce === "subappalti";
  const totaleCosti = righe.reduce((s, r) => s + Math.round(r.quota * 100), 0) / 100;
  const gruppi = vista === "documenti" ? null : raggruppaCosti(righe, vista, fasi.data ?? new Map(), data?.fatture ?? new Map());
  const conto = (c: CostoDellaVoce) => {
    const parti = contiDelDettaglio(c, filtro, orderId, vociAzienda.mappa);
    const primo = parti[0]?.categoria;
    return {
      testo: `${primo ? t(etichettaCategoria(primo)) : t("Da classificare")}${parti.length > 1 ? ` +${parti.length - 1}` : ""}`,
      titolo: parti.map((p) => `${p.categoria ? t(etichettaCategoria(p.categoria)) : t("Da classificare")} ${formatCurrency(p.importo)}`).join(" · "),
      mancante: !primo,
    };
  };

  return (
    <>
      <Dialog open onOpenChange={(aperto) => { if (!aperto && !fatturaAperta) onClose(); }}>
        <DialogContent className={sub ? "w-[94vw] max-w-[1280px] max-h-[92dvh]" : "max-w-4xl"} onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{titolo}</DialogTitle>
            <DialogDescription>
              {sub ? t("Importi senza IVA. I documenti delle squadre sono già considerati nel confronto con i SAL e non vanno sommati al consuntivo.")
                : filtro.per === "fase"
                ? t("Manodopera interna e fatture o costi assegnati a questa fase. Importi senza IVA, per la quota della commessa.")
                : filtro.per === "ordini"
                  ? t("Fatture e costi arrivati dagli ordini d'acquisto della commessa. Importi senza IVA, per la quota della commessa.")
                  : t("Fatture e costi della commessa che fanno questo numero. Importi senza IVA, per la quota della commessa.")}
            </DialogDescription>
          </DialogHeader>
          {isError || vociAzienda.isError ? (
            <p role="alert" className="rounded-md border border-amber-300 p-3 text-sm">{t("Non riesco a leggere i costi della commessa.")} <button type="button" className="underline" onClick={() => void refetch()}>{t("Riprova")}</button></p>
          ) : isLoading ? <Skeleton className="h-40 w-full" /> : (
            <div className="space-y-3">
              <dl className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
                {manodopera != null && <div><dt className="text-xs text-muted-foreground">{t("Manodopera interna")}</dt><dd className="font-semibold tabular-nums">{formatCurrency(manodopera)}</dd></div>}
                <div><dt className="text-xs text-muted-foreground">{sub ? t("Totale documenti e costi collegati") : t("Fatture e costi")}</dt><dd className="font-semibold tabular-nums">{formatCurrency(totaleCosti)}</dd></div>
                {manodopera != null && <div><dt className="text-xs text-muted-foreground">{t("Totale della fase")}</dt><dd className="font-semibold tabular-nums">{formatCurrency(manodopera + totaleCosti)}</dd></div>}
                {nelConto != null && <div><dt className="text-xs text-muted-foreground">{t("Nel conto")}</dt><dd className="font-semibold tabular-nums">{formatCurrency(nelConto)}</dd></div>}
                {sub && nelConto != null && Math.abs(Math.round((nelConto - totaleCosti) * 100)) > 0 && (
                  <div><dt className="text-xs text-muted-foreground">{t("Consuntivo meno documenti e costi collegati")}</dt>
                    <dd className="font-semibold tabular-nums text-amber-700">{formatCurrency(nelConto - totaleCosti)}</dd></div>
                )}
                {!sub && nelConto != null && nelConto - totaleCosti >= 0.01 && <div><dt className="text-xs text-muted-foreground">{t("Ordinato, senza fattura")}</dt><dd className="font-semibold tabular-nums text-amber-700">{formatCurrency(nelConto - totaleCosti)}</dd></div>}
              </dl>
              {righe.length > 0 && <div role="group" aria-label="Raggruppa documenti" className="flex flex-wrap gap-1">
                {(["documenti","fornitore","fase","mese"] as const).map((v,i) =>
                  <button type="button" key={v} aria-pressed={vista === v} onClick={() => scegli(v)}
                    className="rounded-md border px-3 py-1.5 text-xs font-medium aria-pressed:bg-primary aria-pressed:text-primary-foreground">
                    {["Documenti","Fornitore","Fase","Mese documento"][i]}
                  </button>)}
              </div>}
              {gruppi ? vista === "fase" && fasi.isLoading ? <Skeleton className="h-24" /> :
                vista === "fase" && fasi.isError ? <button type="button" onClick={()=>void fasi.refetch()}>Fasi non disponibili · Riprova</button> :
                <div className="max-h-[50vh] overflow-auto">
                  <table className="w-full text-sm" aria-label="Ripartizione documenti">
                    <thead><tr className="text-right text-muted-foreground"><th className="text-left">Gruppo</th><th>Righe</th><th>Quota documenti</th></tr></thead>
                    <tbody>{gruppi.map(g => <tr key={g.id} className="border-t text-right tabular-nums">
                      <th scope="row" className="py-2 text-left font-medium">{g.nome}</th><td>{g.n}</td><td>{formatCurrency(g.cent/100)}</td>
                    </tr>)}</tbody>
                  </table>
                </div> : righe.length === 0 ? (
                <p className="rounded-md bg-muted/40 p-3 text-sm text-muted-foreground">
                  {filtro.per === "fase"
                    ? t("Nessuna fattura o costo è assegnato a questa fase: per ora c'è solo la manodopera. La fase di un costo si sceglie quando lo si registra.")
                    : filtro.per === "ordini"
                      ? t("Nessuna fattura è ancora collegata agli ordini d'acquisto di questa commessa.")
                      : filtro.per === "voce" || filtro.per === "conto"
                        ? t("Nessuna fattura o costo registrato per questa voce.")
                        : t("Nessuna fattura o costo registrato qui.")}
                </p>
              ) : (
                <div className="max-h-[55vh] overflow-auto">
                  <table className="w-full table-fixed text-sm" aria-label={t("Fatture e costi")}>
                    <thead className="sticky top-0 bg-background">
                      <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                        <th scope="col" className="w-[22%] pb-1 pr-2 font-medium max-sm:w-[38%]">{t("Fornitore")}</th>
                        <th scope="col" className="pb-1 pr-2 font-medium max-sm:hidden">{t("Descrizione")}</th>
                        <th scope="col" className="w-[27%] pb-1 pr-2 font-medium max-sm:w-[34%]">{t("Documento")}</th>
                        <th scope="col" className="w-[14%] pb-1 pr-2 font-medium max-sm:hidden">{t("Conto di costo")}</th>
                        <th scope="col" className="w-[14%] pb-1 text-right font-medium max-sm:w-[28%]">{t("Importo")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {righe.map(({ costo: c, quota }) => {
                        const f = data?.fatture.get(c.id);
                        const cc = conto(c);
                        const documento = f ? `${f.numero ?? t("Fattura")} · ${dataIt(f.data)}` : c.documento_riferimento ? `${c.documento_riferimento} · ${dataIt(c.documento_data)}` : t("Senza fattura");
                        return (
                          <tr key={c.id} className={`border-t ${f ? "cursor-pointer hover:bg-muted/40" : ""}`} onClick={f ? () => setFatturaAperta(f.id) : undefined}>
                            <td className="truncate py-1.5 pr-2 font-medium" title={c.suppliers?.name ?? undefined}>{c.suppliers?.name ?? t("Senza fornitore")}</td>
                            <td className="truncate py-1.5 pr-2 text-xs text-muted-foreground max-sm:hidden" title={c.name ?? undefined}>{c.name ?? "—"}</td>
                            <td className="break-words py-1.5 pr-2 text-xs" title={documento}>
                              <span className="block truncate text-xs text-muted-foreground sm:hidden" title={cc.titolo}>{cc.testo}</span>
                              {sub && c.order_external_team_id && <span className="mr-1 rounded bg-muted px-1 text-[11px]">{t("Squadra")}</span>}
                              {f ? <button type="button" className="max-w-full break-words text-left text-primary underline underline-offset-2" onClick={(e) => { e.stopPropagation(); setFatturaAperta(f.id); }}>{documento}</button> : documento}
                            </td>
                            <td className="py-1.5 pr-2 max-sm:hidden">
                              <span title={cc.titolo} className={`inline-block max-w-full truncate rounded px-1.5 py-0.5 align-middle text-xs ${cc.mancante ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}>{cc.testo}</span>
                              {/* Aprendo una fase, gli ordini o un fornitore si vede anche dove va il costo nel conto. */}
                              {filtro.per !== "voce" && filtro.per !== "conto" && (
                                <VoceCantiereDelCosto className="mt-0.5 block w-fit" costo={c} tipoFornitore={c.suppliers?.tipo} importo={quota} mappa={vociAzienda.mappa} />
                              )}
                            </td>
                            <td className="whitespace-nowrap py-1.5 text-right tabular-nums">{formatCurrency(quota)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      {fatturaAperta && (
        <Suspense fallback={null}>
          <RiepilogoFatturaRicevuta fatturaId={fatturaAperta} companyId={effectiveCompany?.id} onClose={() => { setFatturaAperta(null); void refetch(); }} />
        </Suspense>
      )}
    </>
  );
}
