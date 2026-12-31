import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { loadDashboardRows } from "@/lib/attivita/dashboardTasks";
import { taskToday } from "@/lib/attivita/workspace";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { righeMagazzino } from "@/lib/magazzino/righeMagazzino";

type Materiale = {
  id: string;
  name: string;
  status: string;
  stock_item_id: string | null;
};
export function MaterialiInAttesa({
  company,
  order,
  stock,
  due,
  verifica,
}: {
  company: string;
  order: string;
  stock?: string | null;
  due?: string | null;
  verifica?: () => void;
}) {
  const t = useT(),
    { user } = useAuth(),
    p = usePermissions();
  const [tariffa, setTariffa] = useState("");
  const abilitato =
    !!user &&
    !p.isLoading &&
    (p.isAdmin || (p.canViewOrders && p.canViewWarehouse));
  const materiali = useQuery({
    queryKey: ["attivita-materiali", company, user?.id, order, abilitato],
    enabled: abilitato,
    gcTime: 0,
    retry: false,
    queryFn: () =>
      loadDashboardRows<Materiale>(
        (a, b) =>
          righeMagazzino(company, "id,name,status,stock_item_id")
            .eq("order_id", order)
            .in("status", ["da_ordinare", "ordinato", "in_arrivo"])
            .order("id")
            .range(a, b) as unknown as PromiseLike<{
            data: Materiale[] | null;
            error: { message: string } | null;
          }>,
      ),
  });
  if (!abilitato) return null;
  if (materiali.isError)
    return (
      <button
        type="button"
        className="min-h-11 text-primary"
        onClick={() => void materiali.refetch()}
      >
        {t("Materiali non disponibili · Riprova")}
      </button>
    );
  if (!materiali.data?.length) return null;
  const giorni = due
    ? Math.max(
        0,
        differenceInCalendarDays(
          parseISO(taskToday()),
          parseISO(due.slice(0, 10)),
        ),
      )
    : 0;
  const totale = giorni * Number(tariffa);
  return (
    <section className="space-y-2 border-b py-3">
      <h4 className="font-semibold">
        {t("Materiali in attesa sulla commessa")} · {materiali.data.length}
      </h4>
      <p className="text-xs text-muted-foreground">
        {t("Verifica quali forniture bloccano davvero questa lavorazione.")}
      </p>
      <ul className="max-h-40 overflow-auto">
        {materiali.data.map((m) => (
          <li key={m.id} className="flex justify-between gap-2 py-1">
            <span>
              {m.name} {stock && stock === m.stock_item_id && t("· collegato")}
            </span>
            <span className="shrink-0">
              {t(
                m.status === "da_ordinare"
                  ? "Da ordinare"
                  : m.status === "ordinato"
                    ? "Ordinato"
                    : "In arrivo",
              )}
            </span>
          </li>
        ))}
      </ul>
      {giorni > 0 && (
        <label className="block text-xs">
          {t("Giorni oltre scadenza")} · {giorni} —{" "}
          {t("Costo ipotetico al giorno (€)")}{" "}
          <input
            type="number"
            min="0"
            className="h-9 w-24 rounded border bg-background px-2"
            value={tariffa}
            onChange={(e) => setTariffa(e.target.value)}
          />
          {totale > 0 && Number.isFinite(totale) && (
            <output className="ms-2 font-semibold">
              {t("Simulazione")}{" "}
              {totale.toLocaleString(intlCampo(), {
                style: "currency",
                currency: "EUR",
              })}
            </output>
          )}
        </label>
      )}
      {verifica && (
        <button
          type="button"
          className="min-h-10 text-primary"
          onClick={verifica}
        >
          {t("Richiedi conferma di consegna")}
        </button>
      )}
    </section>
  );
}
