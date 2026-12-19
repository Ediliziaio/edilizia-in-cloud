/**
 * «Da assegnare a una commessa» (01/11/2026, lotto 6 di docs/piano-costi-commessa.md, G1).
 *
 * Le fatture già registrate come costo ma senza commessa: il margine dei cantieri non le vede. Il
 * 01/11/2026 erano 931 su 1.298, e 93 avevano già la commessa proposta dall'AI (ai-fattura-classify)
 * che nessuno aveva confermato. Qui la proposta si conferma in un clic; le fatture dei fornitori di
 * spese generali (tipo «generali», «banche ed enti») non si chiedono.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/personale/readAllPages";

// Le letture con i join (costo, fornitore, commessa proposta) superano la profondità dei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { INFO_TIPO_FORNITORE, isTipoFornitore } from "@/lib/fornitori/tipiFornitore";
import { quotaMagazzinoDelCosto, quoteDelCosto } from "@/lib/fatturazione/ripartizioneFattura";
import type { FatturaDaCollegare } from "./CollegaFatturaCommesseDialog";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { ChevronDown, FolderInput } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Riga {
  id: string;
  numero_fattura: string | null;
  data_fattura: string | null;
  cedente_ragione_sociale: string | null;
  imponibile_totale: number | null;
  protocollo_spese_generali: boolean | null;
  purchase_order_id: string | null;
  totale_documento: number | null;
  order_match_confidenza: number | null;
  /** «CUP …», «CIG …», «codice commessa …» se la proposta viene dalle regole; null se dall'AI. */
  order_suggerito_motivo: string | null;
  costo: { id: string; updated_at: string; amount: number; quota_magazzino: number | null; allocations?: unknown; order_id: string | null; purchase_order_id: string | null; supplier: { tipo: string | null } | null } | null;
  quote?: { purchase_order_id: string }[] | null;
  suggerito: { id: string; order_code: string | null; client_name: string | null; deleted_at: string | null } | null;
}

/** Il fornitore è di quelli il cui costo non va mai su una commessa? */
export function eSpesaGenerale(tipo: string | null | undefined): boolean {
  return isTipoFornitore(tipo) && INFO_TIPO_FORNITORE[tipo].commessa === "no";
}

/**
 * `variante="pillola"` (16/11/2026): un pulsante compatto con il conteggio, accanto ai filtri, che
 * apre l'elenco in una finestra. La fascia gialla sopra l'elenco spingeva giù la tabella.
 */
export function FattureDaAssegnare({ companyId, puoModificare, onApri, onCollega, variante = "fascia" }: { onCollega?: (f: FatturaDaCollegare) => void; onApri?: (id: string) => void; companyId: string; puoModificare: boolean; variante?: "fascia" | "pillola" }) {
  const tr = useT();
  const qc = useQueryClient();
  const [cerca, setCerca] = useState("");
  const [aperto, setAperto] = useState(false);
  const q = useQuery({
    queryKey: ["fatture-da-assegnare", companyId],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const data = await readAllPages<Riga>((from, to) => db
        .from("fatture_ricevute")
        .select(
          "id,numero_fattura,data_fattura,cedente_ragione_sociale,imponibile_totale,protocollo_spese_generali,purchase_order_id,totale_documento,order_match_confidenza,order_suggerito_motivo,costo:company_costs!inner(id,order_id,updated_at,amount,quota_magazzino,allocations,purchase_order_id,supplier:suppliers(tipo)),quote:fattura_ricevuta_ordini(purchase_order_id),suggerito:orders!fatture_ricevute_order_id_suggerito_fkey(id,order_code,client_name,deleted_at)",
        )
        .eq("company_id", companyId)
        .eq("stato", "contabilizzata")
        .is("costo.order_id", null)
        .order("data_fattura", { ascending: false })
        .order("id")
        .range(from, to));
      // Fuori anche le fatture d'ordine: il costo di un ordine (o diviso tra più ordini) è senza commessa
      // apposta, il margine lo prende l'ordine. Assegnarlo lo conterebbe due volte.
      return data.filter(
        (r) => r.costo && !r.protocollo_spese_generali && !r.purchase_order_id
          && !quoteDelCosto(r.costo).length && !eSpesaGenerale(r.costo.supplier?.tipo)
          && !r.costo.purchase_order_id && !r.quote?.length
          && (!quotaMagazzinoDelCosto(r.costo) || quotaMagazzinoDelCosto(r.costo) < Math.abs(r.costo.amount) - 0.005),
      );
    },
  });

  const assegna = useMutation({
    mutationFn: async ({ costoId, orderId, versione }: { costoId: string; orderId: string; versione: string }) => {
      const { data, error } = await db
        .from("company_costs")
        .update({ order_id: orderId })
        .eq("id", costoId)
        .eq("company_id", companyId)
        .eq("updated_at", versione)
        .is("purchase_order_id", null)
        .is("order_id", null)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error(tr("Il costo è cambiato o non hai il permesso di modificarlo. Ricontrolla la fattura."));
    },
    onSuccess: () => {
      toast.success(tr("Fattura assegnata alla commessa"));
      qc.invalidateQueries({ queryKey: ["fatture-da-assegnare", companyId] });
      qc.invalidateQueries({ queryKey: queryKeys.costs.all });
      qc.invalidateQueries({ queryKey: ["fatture-costi-commesse", companyId] });
    },
    onError: (e: Error) => {
      void q.refetch();
      toast.error(e.message);
    },
  });

  // Prima le regole, poi l'AI: la commessa dai codici che la fattura porta (CUP, CIG, codice commessa).
  const daCodici = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("fatture_proponi_commessa_da_codici", { p_company_id: companyId });
      if (error) throw error;
      return Number(data ?? 0);
    },
    onSuccess: (n: number) => {
      toast.success(n ? tr(n === 1 ? "{n} fattura con la commessa riconosciuta da CUP, CIG o codice" : "{n} fatture con la commessa riconosciuta da CUP, CIG o codice", { n }) : tr("Nessuna commessa riconosciuta da CUP, CIG o codice"));
      qc.invalidateQueries({ queryKey: ["fatture-da-assegnare", companyId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const righe = q.data ?? [];
  const conProposta = righe.filter((r) => r.suggerito && !r.suggerito.deleted_at && !quotaMagazzinoDelCosto(r.costo));
  if (q.isError) return <Button variant="outline" size="sm" onClick={() => void q.refetch()}>{tr("Senza commessa")} · {tr("Riprova")}</Button>;
  if (!righe.length) return null;
  const totale = righe.reduce((t, r) => t + (Number(r.totale_documento) || 0), 0);
  const filtro = cerca.trim().toLowerCase();
  const visibili = righe.filter(r => !filtro || [r.cedente_ragione_sociale, r.numero_fattura, r.suggerito?.order_code]
    .some(valore => valore?.toLowerCase().includes(filtro)));

  const contenuto = (
    <>
      <input type="search" className="h-9 w-full rounded-md border bg-background px-3 text-sm" aria-label={tr("Cerca fattura senza commessa")}
        placeholder={tr("Cerca fornitore, numero o codice commessa")} value={cerca} onChange={e => setCerca(e.target.value)} />
      {visibili.length === 0 && <p role="status">{tr("Nessuna fattura trovata")}</p>}
      {visibili.length > 0 ? (
        <>
          <ul className="max-h-[52vh] overflow-y-auto divide-y rounded-lg border bg-background text-sm">
            {visibili.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                {/* Due righe: il nome può accorciarsi, il numero della fattura e il motivo no. */}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{r.cedente_ragione_sociale ?? tr("Fornitore")}</span>
                  <span className="block text-xs text-muted-foreground">
                    <span className="whitespace-nowrap">{r.numero_fattura ?? ""}{r.data_fattura ? ` · ${formatDateIt(r.data_fattura)}` : ""}</span>
                    {" · "}
                    {quotaMagazzinoDelCosto(r.costo) ? tr("Quota a magazzino. Verifica la ripartizione.") : !r.suggerito || r.suggerito.deleted_at ? tr("Nessuna proposta") : <span title={r.order_suggerito_motivo ? tr("Riconosciuta dai codici della fattura, senza AI") : tr("Proposta dall'AI")}>
                      {r.order_suggerito_motivo ? tr("da {order_suggerito_motivo}", { order_suggerito_motivo: r.order_suggerito_motivo }) : tr("proposta AI")}
                    </span>}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">{formatCurrency(Number(r.totale_documento) || 0)}</span>
                {onApri && <Button size="sm" variant="outline" onClick={() => { setAperto(false); setCerca(""); onApri(r.id); }}>{tr("Apri fattura")}</Button>}
                {puoModificare && onCollega && r.costo && (
                  <Button size="sm" variant="outline" onClick={() => {
                    setAperto(false);
                    setCerca("");
                    onCollega({ id: r.id, numero: r.numero_fattura, fornitore: r.cedente_ragione_sociale,
                      imponibile: r.imponibile_totale, totale: r.totale_documento, companyCostId: r.costo!.id });
                  }}>{tr("Scegli commessa")}</Button>
                )}
                {puoModificare && r.costo && !quotaMagazzinoDelCosto(r.costo) && r.suggerito && !r.suggerito.deleted_at && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={assegna.isPending}
                    onClick={() => assegna.mutate({ costoId: r.costo!.id, versione: r.costo!.updated_at, orderId: r.suggerito!.id })}
                  >
                    {tr("Assegna a {commessa}", { commessa: r.suggerito.order_code ?? tr("commessa") })}
                    {r.suggerito.client_name ? ` · ${r.suggerito.client_name}` : ""}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {righe.length > conProposta.length && (
        <p className="text-xs text-muted-foreground">
          {tr("{n} senza proposta: apri la fattura e scegli la commessa, oppure segna il fornitore come «Spese generali» nei tipi dei fornitori.", { n: righe.length - conProposta.length })}
          {puoModificare && (
            <Button size="sm" variant="link" className="ml-1 h-auto p-0 text-xs" disabled={daCodici.isPending} onClick={() => daCodici.mutate()}>
              {tr("Cerca da CUP, CIG e codici commessa")}
            </Button>
          )}
        </p>
      )}
    </>
  );
  const descrizione = conProposta.length > 0
    ? tr("In tutti gli anni. {n} con la commessa proposta. Il margine non le conta finché non hanno la commessa.", { n: conProposta.length })
    : tr("In tutti gli anni. Il margine non le conta finché non hanno la commessa.");

  if (variante === "pillola") {
    return (
      <>
        <button
          type="button"
          onClick={() => setAperto(true)}
          title={tr("{n} fatture senza commessa · {totale}", { n: righe.length, totale: formatCurrency(totale) })}
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 text-xs font-medium text-amber-900 hover:bg-amber-100 max-md:hidden dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <FolderInput className="h-3.5 w-3.5" aria-hidden="true" />
          {tr("Senza commessa")}
          <span className="tabular-nums">{righe.length}</span>
        </button>
        <Dialog open={aperto} onOpenChange={open => { setAperto(open); if (!open) setCerca(""); }}>
          <DialogContent className="max-h-[85vh] overflow-auto sm:max-w-6xl">
            <DialogHeader>
              <DialogTitle>
                {tr(righe.length === 1 ? "{n} fattura registrata senza commessa · {totale}" : "{n} fatture registrate senza commessa · {totale}", { n: righe.length, totale: formatCurrency(totale) })}
              </DialogTitle>
              <DialogDescription>{descrizione}</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">{contenuto}</div>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  // Di norma chiuso: è un promemoria, non deve spingere la tabella fuori dallo schermo.
  return (
    <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/50 px-3 py-2 max-md:hidden dark:border-amber-900/50 dark:bg-amber-950/20">
      <button type="button" aria-expanded={aperto} onClick={() => setAperto((v) => !v)} className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 text-left">
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${aperto ? "" : "-rotate-90"}`} aria-hidden="true" />
        <span className="text-sm font-semibold">
          {tr(righe.length === 1 ? "{n} fattura registrata senza commessa · {totale}" : "{n} fatture registrate senza commessa · {totale}", { n: righe.length, totale: formatCurrency(totale) })}
        </span>
        <span className="text-xs text-muted-foreground">{descrizione}</span>
      </button>
      {aperto && contenuto}
    </section>
  );
}
