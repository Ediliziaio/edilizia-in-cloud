import { memo } from "react";
import { useDialogFocusReturn } from "@/hooks/useDialogFocusReturn";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { haManutenzioniNelleCommesse, senzaManutenzioni } from "@/hooks/useCommesseGenerali";
import { useAuth } from "@/contexts/AuthContext";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { fmtCur } from "@/components/marketing/dashboard/utils";
import { safeNumber } from "@/hooks/useCruscottoData";
import { agreedContractValue } from "@/lib/orders/contractValue";
import { leggiEconomiaCommesse, COLONNE_MARGINI_COMMESSE } from "@/lib/economiaCommesse";
import type { OrderMarginRow } from "@/lib/orders/listScope";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { tonoMargine } from "@/lib/cruscottoMargine";
import { giornoLocale } from "@/lib/kpi/definizioniComuni";

/** Quante righe mostra un dettaglio. Se ce ne sono di più lo dice `ElencoParziale`. */
const RIGHE_DETTAGLIO = 50;

/** Le righe lette e quante ce ne sono in tutto (dal conteggio della stessa richiesta). */
interface Dettaglio<T> { righe: T[]; totale: number | null }

export type DrilldownType = "revenue" | "margin" | "late-orders" | "tickets" | null;

interface Props {
  type: DrilldownType;
  onClose: () => void;
  dateFrom: Date;
  dateTo: Date;
}

export const DrilldownDrawer = memo(function DrilldownDrawer({ type, onClose, dateFrom, dateTo }: Props) {
  const t = useT();
  const focusReturn = useDialogFocusReturn();
  if (!type) return null;

  return (
    <Sheet open={!!type} onOpenChange={() => onClose()}>
      <SheetContent {...focusReturn} side="right" className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{t(TITLES[type])}</SheetTitle>
          <SheetDescription>{t("Il dettaglio mostra fino a {n} righe: se ce ne sono di più è scritto in fondo all'elenco.", { n: RIGHE_DETTAGLIO })}</SheetDescription>
        </SheetHeader>
        <div className="mt-4">
          {type === "revenue" && <RevenueDrill dateFrom={dateFrom} dateTo={dateTo} />}
          {type === "margin" && <MarginDrill dateFrom={dateFrom} dateTo={dateTo} />}
          {type === "late-orders" && <LateOrdersDrill />}
          {type === "tickets" && <TicketsDrill />}
        </div>
      </SheetContent>
    </Sheet>
  );
});

const TITLES: Record<string, string> = {
  revenue: "Dettaglio venduto",
  margin: "Dettaglio Margini per Ordine",
  "late-orders": "Ordini in Ritardo",
  tickets: "Ticket Aperti",
};

// `orders.customer_id` → profiles (FK orders_customer_id_fkey). profiles non ha
// una colonna `name`: il nome si compone da first_name + last_name.
function custName(c: unknown): string {
  const p = c as { first_name?: string | null; last_name?: string | null } | null;
  if (!p) return "—";
  return `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || "—";
}

function RevenueDrill({ dateFrom, dateTo }: { dateFrom: Date; dateTo: Date }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["drill-revenue", effectiveCompany?.id, dateFrom.toISOString(), dateTo.toISOString()],
    queryFn: async () => {
      // Come il KPI: commesse non nel cestino, contratto più varianti approvate (IVA esclusa).
      const manutenzioni = await haManutenzioniNelleCommesse(effectiveCompany!.id);
      const { data, error, count } = await senzaManutenzioni(supabase.from("orders")
        .select("id, order_code, description, total_amount, created_at, customer:profiles!orders_customer_id_fkey(first_name, last_name), variazioni:ordini_variazione(status, impatto_economico)", { count: "exact" })
        .eq("company_id", effectiveCompany!.id)
        .neq("order_type", "interna")
        .or("workflow_kind.neq.generale"), manutenzioni) // le commesse generali sono contenitori, non lavori
        .is("deleted_at", null)
        .gte("created_at", dateFrom.toISOString())
        .lte("created_at", dateTo.toISOString())
        .order("created_at", { ascending: false })
        .limit(RIGHE_DETTAGLIO);
      if (error) throw error;
      return { righe: data ?? [], totale: count ?? null } as Dettaglio<any>;
    },
    enabled: !!effectiveCompany?.id,
  });

  if (isLoading) return <DrillSkeleton />;
  if (isError) return <DrillError onRetry={() => { void refetch(); }} />;
  if (!data?.righe.length) return <EmptyDrill />;

  return (
    <div className="space-y-2">
      {data.righe.map((o: any) => (
        <div key={o.id} className="flex items-center justify-between p-3 rounded-lg border text-sm">
          <div className="min-w-0">
            <div className="font-medium truncate">{o.order_code || o.description || t("Ordine")}</div>
            <div className="text-xs text-muted-foreground">{custName(o.customer)}</div>
          </div>
          <div className="font-semibold tabular-nums shrink-0 ml-4">{fmtCur(agreedContractValue(safeNumber(o.total_amount), o.variazioni ?? []))}</div>
        </div>
      ))}
      <ElencoParziale mostrate={data.righe.length} totale={data.totale} ordine={t("le più recenti")} />
      <p className="text-xs text-muted-foreground">{t("Contratto più varianti approvate, IVA esclusa.")}</p>
    </div>
  );
}

function MarginDrill({ dateFrom, dateTo }: { dateFrom: Date; dateTo: Date }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["drill-margin", effectiveCompany?.id, dateFrom.toISOString(), dateTo.toISOString()],
    queryFn: async ({ signal }) => {
      // Le commesse come nel dettaglio del venduto; gli stessi numeri della scheda commessa.
      const manutenzioni = await haManutenzioniNelleCommesse(effectiveCompany!.id);
      const { data: orders, error, count } = await senzaManutenzioni(supabase.from("orders")
        .select("id, order_code, description", { count: "exact" })
        .eq("company_id", effectiveCompany!.id)
        .neq("order_type", "interna")
        .or("workflow_kind.neq.generale"), manutenzioni) // le commesse generali sono contenitori, non lavori
        .is("deleted_at", null)
        .gte("created_at", dateFrom.toISOString())
        .lte("created_at", dateTo.toISOString())
        .order("total_amount", { ascending: false })
        .limit(RIGHE_DETTAGLIO)
        .abortSignal(signal);
      if (error) throw error;
      type RigaMargine = NonNullable<typeof orders>[number] & { economia?: OrderMarginRow };
      if (!orders?.length) return { righe: [] as RigaMargine[], totale: count ?? null };
      const margini = await leggiEconomiaCommesse<OrderMarginRow>(orders.map(o => o.id), {
        companyId: effectiveCompany!.id,
        colonne: COLONNE_MARGINI_COMMESSE,
        signal,
      });
      const perId = new Map(margini.map(m => [m.id, m]));
      return { righe: orders.map((o): RigaMargine => ({ ...o, economia: perId.get(o.id) })), totale: count ?? null };
    },
    enabled: !!effectiveCompany?.id,
  });

  if (isLoading) return <DrillSkeleton />;
  if (isError) return <DrillError onRetry={() => { void refetch(); }} />;
  if (!data?.righe.length) return <EmptyDrill />;

  return (
    <div className="space-y-2">
      {data.righe.map((o) => {
        const revenue = safeNumber(o.economia?.preventivo_totale);
        const cost = safeNumber(o.economia?.consuntivo);
        const margin = safeNumber(o.economia?.margine);
        // La percentuale è quella della vista (scheda commessa); il colore dalle fasce uniche
        // del margine (0, 10, 25): prima qui era verde da 20 in su e rosso sotto.
        const marginPct = safeNumber(o.economia?.margine_perc);
        // Senza costi registrati il margine non è il 100%: è da completare, come nella scheda.
        const senzaCosti = cost <= 0;

        return (
          <div key={o.id} className="p-3 rounded-lg border text-sm">
            <div className="flex justify-between mb-1">
              <span className="font-medium truncate">{o.order_code || o.description || t("Ordine")}</span>
              {senzaCosti ? (
                <span className="text-xs text-muted-foreground">{t("Costi da registrare")}</span>
              ) : (
                <span className={cn("font-bold tabular-nums", tonoMargine(marginPct).testo)}>
                  {marginPct.toFixed(1)}%
                </span>
              )}
            </div>
            <div className="flex gap-4 text-xs text-muted-foreground">
              <span>{t("Ricavo: {revenue}", { revenue: fmtCur(revenue) })}</span>
              <span>{t("Costo: {cost}", { cost: fmtCur(cost) })}</span>
              {!senzaCosti && <span>{t("Contratto − costi: {margin}", { margin: fmtCur(margin) })}</span>}
            </div>
          </div>
        );
      })}
      <ElencoParziale mostrate={data.righe.length} totale={data.totale} ordine={t("quelle di importo più alto")} />
    </div>
  );
}

function LateOrdersDrill() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["drill-late", effectiveCompany?.id],
    queryFn: async () => {
      // il giorno di calendario di chi guarda: in UTC, dopo mezzanotte, era ancora ieri
      const todayStr = giornoLocale();
      const { data, error, count } = await supabase.from("orders")
        .select("id, order_code, description, expected_date, customer:profiles!orders_customer_id_fkey(first_name, last_name)", { count: "exact" })
        .eq("company_id", effectiveCompany!.id)
        .neq("order_type", "interna")
        .or("workflow_kind.neq.generale") // le commesse generali sono contenitori, non lavori
        .lt("expected_date", todayStr)
        .is("work_end_date", null)
        .order("expected_date", { ascending: true })
        .limit(RIGHE_DETTAGLIO);
      if (error) throw error;
      return { righe: data ?? [], totale: count ?? null } as Dettaglio<any>;
    },
    enabled: !!effectiveCompany?.id,
  });

  if (isLoading) return <DrillSkeleton />;
  if (isError) return <DrillError onRetry={() => { void refetch(); }} />;
  if (!data?.righe.length) return <EmptyDrill />;

  const today = new Date();
  return (
    <div className="space-y-2">
      {data.righe.map((o: any) => {
        const daysLate = o.expected_date ? Math.ceil((today.getTime() - new Date(o.expected_date).getTime()) / 86400000) : 0;
        return (
          <div key={o.id} className="flex items-center justify-between p-3 rounded-lg border text-sm">
            <div className="min-w-0">
              <div className="font-medium truncate">{o.order_code || o.description || t("Ordine")}</div>
              <div className="text-xs text-muted-foreground">{custName(o.customer)}</div>
            </div>
            <div className="text-right shrink-0 ml-4">
              <div className="font-semibold text-destructive">{t("{daysLate}gg in ritardo", { daysLate: String(daysLate ?? "") })}</div>
              <div className="text-xs text-muted-foreground">{o.expected_date}</div>
            </div>
          </div>
        );
      })}
      <ElencoParziale mostrate={data.righe.length} totale={data.totale} ordine={t("quelle in ritardo da più tempo")} />
    </div>
  );
}

function TicketsDrill() {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["drill-tickets", effectiveCompany?.id],
    queryFn: async () => {
      const { data, error, count } = await supabase.from("tickets")
        .select("id, subject, priority, created_at", { count: "exact" })
        .eq("company_id", effectiveCompany!.id)
        .eq("status", "aperto")
        .order("created_at", { ascending: false })
        .limit(RIGHE_DETTAGLIO);
      if (error) throw error;
      return { righe: data ?? [], totale: count ?? null } as Dettaglio<any>;
    },
    enabled: !!effectiveCompany?.id,
  });

  if (isLoading) return <DrillSkeleton />;
  if (isError) return <DrillError onRetry={() => { void refetch(); }} />;
  if (!data?.righe.length) return <EmptyDrill />;

  return (
    <div className="space-y-2">
      {data.righe.map((t: any) => (
        <div key={t.id} className="flex items-center justify-between p-3 rounded-lg border text-sm">
          <div className="min-w-0">
            <div className="font-medium truncate">{t.subject || tr("Ticket")}</div>
            <div className="text-xs text-muted-foreground">{new Date(t.created_at).toLocaleDateString(intlCampo())}</div>
          </div>
          <span className={cn(
            "text-xs px-2 py-0.5 rounded-full shrink-0",
            t.priority === "alta" || t.priority === "urgente" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground"
          )}>
            {t.priority || tr("normale")}
          </span>
        </div>
      ))}
      <ElencoParziale mostrate={data.righe.length} totale={data.totale} ordine={tr("i più recenti")} />
    </div>
  );
}

/**
 * Dice quando l'elenco è tagliato: «Prime 50 di 137». Prima il taglio a 50 era
 * scritto solo nell'intestazione, senza dire se l'elenco davanti era intero o no.
 * Senza conteggio (totale sconosciuto) e con l'elenco pieno lo dice lo stesso.
 */
function ElencoParziale({ mostrate, totale, ordine }: { mostrate: number; totale: number | null; ordine: string }) {
  const t = useT();
  if (totale !== null && totale <= mostrate) return null;
  if (totale === null && mostrate < RIGHE_DETTAGLIO) return null;
  return (
    <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
      {totale === null
        ? t("Elenco parziale: solo le prime {n} righe ({ordine}). Potrebbero essercene altre.", { n: mostrate, ordine })
        : t("Elenco parziale: {n} righe su {totale} ({ordine}).", { n: mostrate, totale, ordine })}
    </p>
  );
}

function DrillSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 5 }).map((_, i) => (
        <Skeleton key={i} className="h-16 w-full rounded-lg" />
      ))}
    </div>
  );
}

function EmptyDrill() {
  const t = useT();
  return (
    <p className="text-sm text-muted-foreground text-center py-8">{t("Nessun dato da mostrare")}</p>
  );
}

function DrillError({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <div role="alert" className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <p>{t("Impossibile caricare il dettaglio.")}</p>
      <Button variant="outline" onClick={onRetry} aria-label={t("Riprova caricamento dettaglio")}>{t("Riprova")}</Button>
    </div>
  );
}
