import { CodiciFornitori } from "./CodiciFornitori";
import { ConsumiScorta } from "./ConsumiScorta";
import { formattaQuantitaMovimento } from "@/lib/magazzino/quantitaMovimento";
/**
 * Storico di un articolo di magazzino: i movimenti, e — per chi può vedere i costi —
 * com'è andato il prezzo d'acquisto nel tempo.
 *
 * L'andamento viene da `magazzino_andamento_prezzo`, che per ogni carico dà il prezzo
 * pagato, il costo medio della giacenza di allora e se quel carico fu segnalato come
 * rincaro. Serve a vedere il rincaro, non solo a esserne avvisati: l'avviso è un
 * riepilogo mensile, qui c'è la storia riga per riga.
 *
 * Se la funzione non c'è ancora (migrazione non applicata) o l'utente non può vedere i
 * costi, la sezione semplicemente non compare: niente errori a schermo.
 */
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { DatiArticolo, StockItemOverview } from "./StockItemOverview";
import { doveFinito, impegnoRiga, eDivisione, giacenzaDopo } from "@/lib/magazzino/schedaArticolo";
import { cn } from "@/lib/utils";
import { ArticoliDoppiCard } from "./ArticoliDoppiCard";
import type { InArrivoArticolo } from "@/hooks/useMagazzinoRiepilogo";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/formatters";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { StockItem } from "@/types/warehouse";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Stati delle matricole (stock_units.status) come li legge chi lavora in magazzino. */
const ETICHETTE_MATRICOLA: Record<string, string> = {
  in_stock: "In magazzino", available: "Disponibile", reserved: "Impegnato", delivered: "Consegnato",
  installed: "Installato", returned: "Reso", defective: "Difettoso", scrapped: "Scartato",
  shipped: "Spedito", inventory_missing: "Non trovato in inventario",
};

/** Un blocco della scheda: titolo e contenuto, senza riquadro (la finestra lo è già). */
function Blocco({ titolo, etichetta, conta, destra, children, className }: { titolo: string; etichetta?: string; conta?: number; destra?: ReactNode; children: ReactNode; className?: string }) {
  return <section aria-label={etichetta ?? titolo} className={cn("min-w-0 space-y-1.5 border-t pt-3", className)}>
    <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-sm font-semibold">{titolo}{conta != null && <span className="ml-1.5 font-normal tabular-nums text-muted-foreground">{conta}</span>}</h3>{destra}</div>
    {children}
  </section>;
}

interface RigaAndamento {
  movement_id: string;
  quando: string;
  quantita: number;
  prezzo_pagato: number;
  medio_prima: number | null;
  scostamento_perc: number | null;
  spesa_in_piu: number | null;
  e_rincaro: boolean;
  note: string | null;
}

interface StockMovementHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: StockItem | null;
  supplierName?: string;
  sectionName?: string;
  warehouseName?: string;
  inArrivo?: InArrivoArticolo;
  arriviUnavailable?: boolean;
  /** Comandi sull'articolo (carica, preleva, prenota, modifica) sotto il titolo. */
  azioni?: ReactNode;
}

/** Una lettura in più della finestra: se manca la tabella o il permesso, la sezione non compare. */
async function leggiSenzaErrori<T>(lettura: () => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  try {
    const { data, error } = await lettura();
    if (error) return [];
    return Array.isArray(data) ? (data as T[]) : [];
  } catch {
    return [];
  }
}

export function StockMovementHistoryDialog({
  open,
  onOpenChange,
  item,
  supplierName,
  sectionName,
  warehouseName,
  inArrivo,
  arriviUnavailable,
  azioni,
}: StockMovementHistoryDialogProps) {
  const t = useT();
  const permissions = usePermissions();
  const canViewCosts = !permissions.isLoading && permissions.canViewCosts;
  // Le quantità si rileggono: chi apre la finestra passa l'articolo com'era in elenco, e dopo un'unione
  // («Unisci in questo») o un carico fatto altrove il riquadro in alto mostrerebbe ancora la giacenza vecchia.
  const { data: quantitaVive, isSuccess: saldoLetto, isFetching: saldoInLettura } = useQuery({
    queryKey: ["stock-articolo-quantita", item?.company_id, item?.id],
    enabled: !!item && open,
    queryFn: async () => {
      if (!item) return null;
      const { data, error } = await supabase.from("warehouse_stock")
        .select("quantity, quantity_available, quantity_reserved, updated_at").eq("company_id",item.company_id).eq("id", item.id).maybeSingle();
      if (error) throw error;
      return (data ?? null) as Pick<StockItem, "quantity" | "quantity_available" | "quantity_reserved" | "updated_at"> | null;
    },
  });
  const articolo = item && quantitaVive ? { ...item, ...quantitaVive } : item;

  const { data: movements = [], isLoading, isFetching: movimentiInLettura, isError, refetch } = useQuery({
    queryKey: ["stock-movements", item?.id, canViewCosts, item?.company_id],
    queryFn: async () => {
      if (!item) return [];
      const { data: raw, error } = await supabase
        .from("warehouse_movements")
        .select(`
          id, movement_type, quantity, notes, created_at, performed_by, rientro_commessa,
          order_item_id, order_id, lot_number${canViewCosts ? ", unit_cost" : ""}
        `)
        .eq("company_id", item.company_id).eq("stock_item_id", item.id)
        .order("created_at", { ascending: false });

      if (error) throw error;

      const data = (raw ?? []) as unknown as Array<{id:string;movement_type:string;quantity:number;notes:string|null;created_at:string;performed_by:string|null;order_item_id:string|null;order_id?:string|null;lot_number?:string|null;unit_cost?:number|null;rientro_commessa:boolean}>;
      // Fetch linked order info for movements with order_item_id
      const orderItemIds = data
        .filter((m) => m.order_item_id)
        .map((m) => m.order_item_id!);

      const orderMap: Record<string, string> = {};
      const clienti: Record<string, string | null> = {};
      const commessaDaRiga: Record<string, string> = {};
      if (orderItemIds.length > 0) {
        const { data: orderItems, error: orderError } = await supabase
          .from("order_items")
          .select("id, order_id, order:orders!inner(order_code, client_name)")
          .eq("order.company_id", item.company_id)
          .in("id", orderItemIds);

        if (orderError) throw orderError;
        if (orderItems) {
          for (const oi of orderItems) {
            const orderCode = oi.order?.order_code;
            orderMap[oi.id] = orderCode || oi.order_id.slice(0, 8);
            commessaDaRiga[oi.id] = oi.order_id;
            clienti[oi.order_id] = oi.order?.client_name ?? null;
          }
        }
      }
      // Commesse dei movimenti che la portano direttamente (uscite, resi) e non dalla riga.
      const senzaCodice = [...new Set(data.filter((m) => m.order_id && !m.order_item_id).map((m) => m.order_id!))];
      const codici: Record<string, string> = {};
      if (senzaCodice.length > 0) {
        const ordini = await leggiSenzaErrori<{ id: string; order_code: string | null; client_name: string | null }>(() => supabase.from("orders").select("id, order_code, client_name").in("id", senzaCodice));
        for (const o of ordini) { codici[o.id] = o.order_code || o.id.slice(0, 8); clienti[o.id] = o.client_name; }
      }

      const commessa = (m: (typeof data)[number]) => m.order_item_id ? commessaDaRiga[m.order_item_id] ?? m.order_id ?? null : m.order_id ?? null;
      return data.map((m) => ({
        ...m,
        orderId: commessa(m),
        cliente: clienti[commessa(m) ?? ""] ?? null,
        orderCode: m.order_item_id ? orderMap[m.order_item_id] || "—" : m.order_id ? codici[m.order_id] || "—" : null,
      }));
    },
    enabled: !!item && open,
  });

  // Andamento del prezzo d'acquisto. Fallimento silenzioso: la sezione non compare.
  const { data: andamento = [] } = useQuery({
    queryKey: ["stock-andamento-prezzo", item?.id],
    enabled: !!item && open && canViewCosts,
    queryFn: async (): Promise<RigaAndamento[]> => {
      if (!item) return [];
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data, error } = await (supabase as any).rpc("magazzino_andamento_prezzo", {
          p_stock_item_id: item.id,
          p_limite: 60,
        });
        if (error) throw error;
        return Array.isArray(data) ? (data as RigaAndamento[]) : [];
      } catch {
        return [];
      }
    },
  });

  // 26/11/2026: per quali commesse è impegnato, i lotti e le matricole. Ogni lettura che fallisce
  // nasconde solo la sua sezione.
  const { data: impegni = [] } = useQuery({
    queryKey: ["stock-impegni-commesse", item?.id],
    enabled: !!item && open,
    queryFn: async () => {
      if (!item) return [];
      const righe = await leggiSenzaErrori<{ id: string; order_id: string; name: string | null; quantity: number | null; fulfillment_status: string | null; warehouse_reserved_quantity: number | null }>(() =>
        supabase.from("order_items_senza_prezzi" as "order_items").select("id, order_id, name, quantity, fulfillment_status, warehouse_reserved_quantity").eq("stock_item_id", item.id));
      const conImpegno = righe.filter((r) => impegnoRiga(r) > 0);
      if (conImpegno.length === 0) return [];
      const ordini = await leggiSenzaErrori<{ id: string; order_code: string | null; client_name: string | null }>(() =>
        supabase.from("orders").select("id, order_code, client_name").in("id", [...new Set(conImpegno.map((r) => r.order_id))]));
      const perId = new Map(ordini.map((o) => [o.id, o]));
      return conImpegno.map((r) => ({ ...r, ordine: perId.get(r.order_id) }));
    },
  });
  const { data: lotti = [] } = useQuery({
    queryKey: ["stock-lotti-articolo", item?.id],
    enabled: !!item && open,
    queryFn: () => item ? leggiSenzaErrori<{ id: string; codice_lotto: string; quantita: number | null; data_scadenza: string | null; posizione: string | null }>(() =>
      supabase.from("stock_lotti").select("id, codice_lotto, quantita, data_scadenza, posizione").eq("stock_item_id", item.id)) : Promise.resolve([]),
  });
  const { data: matricole = [] } = useQuery({
    queryKey: ["stock-matricole-articolo", item?.id],
    enabled: !!item && open && item.tracking_mode === "serialized",
    queryFn: () => item ? leggiSenzaErrori<{ status: string | null }>(() =>
      supabase.from("stock_units").select("status").eq("stock_item_id", item.id)) : Promise.resolve([]),
  });
  const matricolePerStato = matricole.reduce<Record<string, number>>((acc, m) => { const k = m.status || "—"; acc[k] = (acc[k] ?? 0) + 1; return acc; }, {});

  // Riepilogo dei movimenti: l'ultimo carico, l'ultimo prelievo e quanto è uscito negli ultimi 90 giorni.
  const ultimoCarico = movements.find((m) => m.movement_type === "carico" && !m.rientro_commessa);
  const ultimoScarico = movements.find((m) => m.movement_type === "scarico" && !eDivisione(m));
  // Solo con i due dati letti insieme: a metà di una rilettura i conti a ritroso partirebbero dal numero sbagliato.
  const saldi = saldoLetto && !saldoInLettura && !movimentiInLettura && quantitaVive ? giacenzaDopo(movements, Number(quantitaVive.quantity)) : null;
  const destinazioni = doveFinito(movements);
  // L'istante si fissa all'apertura: Date.now() durante il disegno cambierebbe a ogni render.
  const [adesso] = useState(() => Date.now());
  const da90 = adesso - 90 * 86400000;
  const uscito90 = movements.filter((m) => m.movement_type === "scarico" && !eDivisione(m) && new Date(m.created_at).getTime() >= da90).reduce((t, m) => t + Number(m.quantity), 0);
  const entrato90 = movements.filter((m) => m.movement_type === "carico" && !eDivisione(m) && new Date(m.created_at).getTime() >= da90).reduce((t, m) => t + Number(m.quantity), 0);
  const um = item?.unita_misura || "";
  const giorno = (iso: string) => format(new Date(iso), "dd/MM/yyyy", { locale: dateFnsCampo() });

  // Dal più vecchio al più recente: il primo e l'ultimo prezzo dicono da sé come è andata.
  const andamentoCrescente = [...andamento].reverse();
  const primo = andamentoCrescente[0];
  const ultimo = andamentoCrescente[andamentoCrescente.length - 1];
  const variazione =
    andamentoCrescente.length > 1 && primo && ultimo && primo.prezzo_pagato > 0
      ? Math.round(((ultimo.prezzo_pagato - primo.prezzo_pagato) / primo.prezzo_pagato) * 1000) / 10
      : null;
  const rincari = andamento.filter((r) => r.e_rincaro).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{item?.name ?? t("Dettaglio articolo")}</DialogTitle>
          <DialogDescription className="sr-only">
            {t("Giacenze, impegni, ordini in arrivo e storico di carico e scarico.")}
          </DialogDescription>
          {azioni && <div className="flex flex-wrap gap-1.5 pt-1 max-sm:grid max-sm:grid-cols-2 max-sm:[&>button]:h-11 max-sm:[&>button]:justify-start max-sm:[&>button]:whitespace-normal max-sm:[&>button]:text-left max-sm:[&>button]:leading-tight">{azioni}</div>}
        </DialogHeader>

        {articolo && <StockItemOverview item={articolo} sectionName={sectionName} warehouseName={warehouseName} inArrivo={inArrivo} arriviUnavailable={arriviUnavailable} canViewCosts={canViewCosts} />}
        {item && (
        <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
          <Blocco titolo={t("Impegnato per commessa")}>
            {impegni.length === 0 ? <p className="text-sm text-muted-foreground">{t("Nessuna commessa ha impegnato questo articolo.")}</p> : (
              <ul className="divide-y text-sm">
                {impegni.map((r) => <li key={r.id} className="flex items-baseline justify-between gap-3 py-1 max-sm:items-center max-sm:py-0.5">
                  <Link to={`/azienda/ordini/${r.order_id}`} className="min-w-0 truncate max-sm:content-center text-primary hover:underline">{r.ordine?.order_code || t("Commessa")}{r.ordine?.client_name ? ` · ${r.ordine.client_name}` : ""}</Link>
                  <span className="shrink-0 font-medium tabular-nums">{formattaQuantitaMovimento(impegnoRiga(r))} {um}</span>
                </li>)}
              </ul>
            )}
          </Blocco>
          <Blocco titolo={t("Dove è finito")}>
            {isLoading ? <p className="text-sm text-muted-foreground">{t("Caricamento...")}</p> : isError ? <p className="text-sm text-muted-foreground">{t("Impossibile caricare i movimenti.")}</p>
              : destinazioni.length === 0 ? <p className="text-sm text-muted-foreground">{t("Non è ancora uscito niente.")}</p> : (
              <ul className="max-h-60 divide-y overflow-y-auto text-sm">
                {destinazioni.map((d) => <li key={d.chiave} className="flex items-baseline justify-between gap-3 py-1 max-sm:min-h-12 max-sm:items-center max-sm:py-0.5">
                  {d.orderId ? <Link to={`/azienda/ordini/${d.orderId}`} className="min-w-0 truncate max-sm:content-center text-primary hover:underline">{d.nome}{d.cliente ? ` · ${d.cliente}` : ""}</Link>
                    : <span className="min-w-0 truncate">{d.nome || t("Altre uscite, senza commessa")}</span>}
                  <span className="shrink-0 font-medium tabular-nums">{formattaQuantitaMovimento(d.quantita)} {um}</span>
                </li>)}
              </ul>
            )}
          </Blocco>
          {lotti.length > 0 && <Blocco titolo={t("Lotti")} conta={lotti.length}>
            <ul className="max-h-60 divide-y overflow-y-auto text-sm">
              {lotti.map((l) => <li key={l.id} className="flex items-baseline justify-between gap-3 py-1 max-sm:py-2.5">
                <span className="min-w-0 truncate font-mono text-xs">{l.codice_lotto}{l.posizione ? <span className="font-sans text-muted-foreground"> · {l.posizione}</span> : null}</span>
                <span className="shrink-0 tabular-nums">{l.data_scadenza ? <span className="mr-2 text-xs text-muted-foreground">{t("scade il {data}", { data: giorno(l.data_scadenza) })}</span> : null}<span className="font-medium">{formattaQuantitaMovimento(Number(l.quantita ?? 0))} {um}</span></span>
              </li>)}
            </ul>
          </Blocco>}
          {matricole.length > 0 && <Blocco titolo={t("Matricole")} conta={matricole.length}>
            <ul className="divide-y text-sm">
              {Object.entries(matricolePerStato).map(([stato, n]) => <li key={stato} className="flex items-baseline justify-between gap-3 py-1"><span>{t(ETICHETTE_MATRICOLA[stato] ?? stato)}</span><span className="font-medium tabular-nums">{n}</span></li>)}
            </ul>
          </Blocco>}
        </div>
        )}

        <Blocco titolo={t("Movimenti")} conta={movements.length || undefined} destra={movements.length > 0 &&
            <div className="text-xs tabular-nums text-muted-foreground">{t("Ultimi 90 giorni:")} +{formattaQuantitaMovimento(entrato90)} · −{formattaQuantitaMovimento(uscito90)} {um}
              {ultimoCarico && <> · {t("ultimo carico {data}", { data: giorno(ultimoCarico.created_at) })}</>}{ultimoScarico && <> · {t("ultimo prelievo {data}", { data: giorno(ultimoScarico.created_at) })}</>}</div>}>
        {isLoading ? (
          <div className="py-4 text-sm text-muted-foreground">{t("Caricamento...")}</div>
        ) : isError ? (
          <div role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm">{t("Impossibile caricare i movimenti.")} <Button variant="outline" size="sm" onClick={() => void refetch()}>{t("Riprova movimenti")}</Button></div>
        ) : movements.length === 0 ? (
          <div className="py-4 text-sm text-muted-foreground">
            {t("Nessun movimento registrato per questo articolo.")}
          </div>
        ) : (
          <Table className="w-max min-w-full sm:min-w-[640px] [&_:is(td,th)]:px-1.5 sm:[&_:is(td,th)]:px-2 [&_:is(td,th):first-child]:pl-0 [&_td]:py-1.5 [&_th]:h-9 [&_th]:whitespace-nowrap">
            <TableHeader>
              <TableRow>
                <TableHead>{t("Data")}</TableHead>
                <TableHead>{t("Tipo")}</TableHead>
                <TableHead className="text-right">{t("Qtà")}</TableHead>
                <TableHead className="text-right" title={t("Calcolata a ritroso dalla giacenza di oggi")}><span className="sm:hidden">{t("Dopo")}</span><span className="max-sm:hidden">{t("Giacenza dopo")}</span></TableHead>
                <TableHead>{t("Lotto")}</TableHead>
                {canViewCosts && <TableHead className="text-right">{t("Costo unitario")}</TableHead>}
                <TableHead>{t("Commessa")}</TableHead>
                <TableHead>{t("Note")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {movements.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="whitespace-nowrap text-sm">
                    {format(new Date(m.created_at), "dd/MM/yyyy", { locale: dateFnsCampo() })}<span className="max-sm:hidden"> {format(new Date(m.created_at), "HH:mm", { locale: dateFnsCampo() })}</span>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={cn("whitespace-nowrap font-medium", m.movement_type === "carico" && "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300")}>
                      {m.rientro_commessa ? t("Reso da cantiere") : m.movement_type === "carico" ? t("Carico") : m.movement_type === "scarico" ? t("Scarico") : t("Rettifica")}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                    {m.movement_type === "carico" ? "+" : m.movement_type === "scarico" ? "−" : ""}{formattaQuantitaMovimento(Number(m.quantity))}{um ? <span className="ml-1 text-xs font-normal text-muted-foreground">{um}</span> : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{saldi?.has(m.id) ? formattaQuantitaMovimento(saldi.get(m.id)!) : "—"}</TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">{m.lot_number || "—"}</TableCell>
                  {canViewCosts && <TableCell className="text-right text-sm tabular-nums">{m.unit_cost != null ? formatCurrency(Number(m.unit_cost)) : "—"}</TableCell>}
                  <TableCell className="max-w-[14rem] truncate whitespace-nowrap text-sm" title={[m.orderCode, m.cliente].filter(Boolean).join(" · ") || undefined}>
                    {m.orderId && m.orderCode ? <Link to={`/azienda/ordini/${m.orderId}`} className="text-primary hover:underline">{m.orderCode}{m.cliente ? ` · ${m.cliente}` : ""}</Link> : m.orderCode || "—"}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground max-w-[240px] truncate" title={m.notes ?? undefined}>
                    {m.rientro_commessa && /^Rientro dal cantiere · uscita [0-9a-f-]{36}$/.test(m.notes ?? "") ? t("Reso da cantiere collegato all’uscita originale") : m.notes || "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        </Blocco>

        {articolo && <DatiArticolo item={articolo} supplierName={supplierName} sectionName={sectionName} warehouseName={warehouseName} canViewCosts={canViewCosts} />}

        {canViewCosts && andamento.length > 0 && (
          <section className="space-y-2 border-t pt-3" aria-label={t("Andamento del prezzo d'acquisto")}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">{t("Andamento del prezzo d'acquisto")}</h3>
              <span className="text-sm tabular-nums text-muted-foreground">
                {andamento.length === 1
                  ? t("Un solo acquisto, a {prezzo_pagato}", { prezzo_pagato: formatCurrency(andamento[0].prezzo_pagato) })
                  : t("Dal primo ({primo}) all'ultimo ({ultimo})", { primo: formatCurrency(primo!.prezzo_pagato), ultimo: formatCurrency(ultimo!.prezzo_pagato) })}
                {variazione != null && variazione !== 0 && (
                  <span className={variazione > 0 ? "ml-1 font-medium text-orange-800 dark:text-orange-300" : "ml-1 font-medium text-emerald-700 dark:text-emerald-500"}>
                    {variazione > 0 ? "+" : "−"}{Math.abs(variazione).toFixed(1)}%
                  </span>
                )}
              </span>
            </div>
            {rincari > 0 && (
              <p className="text-xs text-orange-800 dark:text-orange-300">
                {rincari === 1
                  ? t("Un acquisto è costato più del solito.")
                  : t("{rincari} acquisti sono costati più del solito.", { rincari: String(rincari ?? "") })}{" "}
                {t("La soglia si cambia in Impostazioni → Approvazioni e avvisi.")}
              </p>
            )}
            <ul className="max-h-60 divide-y overflow-y-auto text-sm">
              {andamento.map((r) => (
                <li key={r.movement_id} className="grid grid-cols-[5.5rem_1fr_1fr_minmax(8.5rem,1.6fr)] items-baseline gap-x-3 py-1.5 [&>:nth-child(n+2)]:text-right [&>:last-child]:justify-end [&>:last-child]:whitespace-normal">
                  <span className="whitespace-nowrap text-muted-foreground">
                    {format(new Date(r.quando), "dd/MM/yyyy", { locale: dateFnsCampo() })}
                  </span>
                  <span className="tabular-nums text-muted-foreground">{formattaQuantitaMovimento(Number(r.quantita))} {item?.unita_misura || t("unità")}</span>
                  <span className="tabular-nums font-medium">{formatCurrency(r.prezzo_pagato)}</span>
                  {r.e_rincaro ? (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-orange-800 dark:text-orange-300">
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      {t("+{perc}% sul medio", { perc: Number(r.scostamento_perc ?? 0).toFixed(1) })}
                      {r.spesa_in_piu != null && " · " + t("{spesa_in_piu} in più", { spesa_in_piu: formatCurrency(r.spesa_in_piu) })}
                    </span>
                  ) : r.medio_prima != null ? (
                    <span className="whitespace-nowrap text-xs text-muted-foreground">{t("medio di allora {medio_prima}", { medio_prima: formatCurrency(r.medio_prima) })}</span>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {open && articolo?.company_id && articolo.tracking_mode === "fungible" && articolo.unita_misura?.trim()
          && permissions.canViewGiornaleLavori && permissions.canViewOrders && !permissions.isLoading &&
          <ConsumiScorta key={articolo.id} item={articolo}
            disponibile={saldoLetto && !saldoInLettura ? quantitaVive?.quantity_available : null} />}

        {articolo && open && <CodiciFornitori key={articolo.id} item={articolo} />}
        {articolo && <ArticoliDoppiCard key={articolo.id} item={articolo} />}
      </DialogContent>
    </Dialog>
  );
}
