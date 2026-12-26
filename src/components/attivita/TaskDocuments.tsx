import { CalendarDays, CalendarOff, Clock, FileText, ListChecks, Repeat, Timer } from "lucide-react";
import { useTaskRecord } from "./taskRecord";
import { useSecondaryTasks, type TaskRef } from "./TaskLinks";
import {useT} from "@/lib/campo/lingua/LinguaCampo";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { getTaskStatusLabel } from "@/lib/taskStatuses";

const routes = [
  ["quotes", "Preventivo", "marketing/preventivi", "canViewPreventivi"],
  ["tickets", "Ticket", "assistenza", "canViewTickets"],
  ["purchase_orders", "Ordine di acquisto", "ordini-acquisto", "canViewOrders"],
  ["ddt_ricezione", "Bolla", "ddt", "canViewOrders"],
  ["invoices", "Fattura", "fatturazione", "canManagePayments"],
  ["campo_rapportini", "Rapportino", "ordini", "canViewOrders"],
] as const;
function useRoutes() {
  const p = usePermissions();
  const { effectiveCompany } = useAuth();
  if (effectiveCompany?.id === PLATFORM_ADMIN_COMPANY_ID) return [];
  return routes.filter((r) => !p.isLoading && (p.isAdmin || p[r[3]]));
}
const docs = z.array(
  z.object({
    id: z.string(),
    label: z.string(),
    parent: z.string().nullable(),
  }),
);
function useDocs(company: string, kind: string, id?: string, search = "") {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["task-docs", company, user?.id, kind, id, search],
    enabled: !!kind,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "attivita_fonti" as never,
        {
          p_company: company,
          p_kind: kind,
          p_id: id || null,
          p_search: search,
        } as never,
      );
      if (error) throw error;
      return docs.parse(data);
    },
  });
}
export type Extra = {
  linked_documents?: TaskRef[];
  is_recurring?: boolean;
  recurrence_rule?: string | null;
  recurrence_end_date?: string | null;
  source_kind?: string | null;
  source_id?: string | null;
  planned_start?: string | null;
  estimated_hours?: number | null;
  actual_hours?: number | null;
};
export function TaskContext({
  company,
  taskId,
  patch = {},
  change,
  due,
  hideStart,
}: {
  /** La scheda mostra già l'inizio accanto alla scadenza. */
  hideStart?: boolean;
  company: string;
  taskId?: string;
  patch?: Extra;
  change?: (x: Extra) => void;
  due?: string;
}) {
  const t = useT();
  const allowed = useRoutes();
  const [search, setSearch] = useState("");
  const [choice, choose] = useState<string>();
  const current = useTaskRecord(company, taskId);
  const values = { ...current.data, ...patch };
  const route = allowed.find((r) => r[0] === values.source_kind);
  const kind = choice ?? route?.[0] ?? "";
  const existing = useDocs(
    company,
    values.source_id ? route?.[0] || "" : "",
    values.source_id || undefined,
  );
  const options = useDocs(company, change ? kind : "", undefined, search);
  const doc = existing.data?.[0];
  if (taskId && current.isLoading) return <small>{t("Caricamento…")}</small>;
  if (current.isError)
    return <small>{t("Dati di pianificazione non disponibili")}</small>;
  return (
    <div className={change ? "task-lines" : "space-y-3 text-sm"}>
      {change && <>
        <label className="task-line"><span><Repeat size={15} aria-hidden className="task-line-icon" />{t("Ripetizione")}</span>
          <select value={values.is_recurring ? values.recurrence_rule ?? "none" : "none"}
            onChange={e => change({...patch,is_recurring:e.target.value!=="none",recurrence_rule:e.target.value==="none"?null:e.target.value,
              recurrence_end_date:e.target.value==="none"?null:values.recurrence_end_date??null})}>
            <option value="none">{t("Nessuna ripetizione")}</option>
            <option value="daily">{t("Ogni giorno")}</option><option value="weekly">{t("Ogni settimana")}</option>
            <option value="biweekly">{t("Ogni 2 settimane")}</option><option value="monthly">{t("Ogni mese")}</option>
          </select>
        </label>
        {values.is_recurring && <label className="task-line"><span><CalendarOff size={15} aria-hidden className="task-line-icon" />{t("Fine ripetizione")}</span><input type="date" min={due || undefined}
          value={values.recurrence_end_date??""} onChange={e=>change({...patch,recurrence_end_date:e.target.value||null})}/></label>}
      </>}
      {!change && values.source_id &&
        (doc && route ? (
          <DocumentLink
            kind={route[0]}
            id={doc.id}
            parent={doc.parent}
            label={t(route[1]) + " · " + doc.label}
          />
        ) : (
          <span>{t("Documento non disponibile")}</span>
        ))}
      {change && (
        <>
            {!hideStart && <label className="task-line">
              <span><CalendarDays size={15} aria-hidden className="task-line-icon" />{t("Inizio previsto")}</span>
              <input
                type="date"
                max={due || undefined}
                value={values.planned_start?.slice(0, 10) ?? ""}
                onChange={(e) =>
                  change({ ...patch, planned_start: e.target.value || null })
                }
              />
            </label>}
            {(["estimated_hours", "actual_hours"] as const).map((key) => (
              <label key={key} className="task-line">
                <span>{key === "estimated_hours" ? <><Clock size={15} aria-hidden className="task-line-icon" />{t("Ore previste")}</> : <><Timer size={15} aria-hidden className="task-line-icon" />{t("Ore effettive")}</>}</span>
                <input
                  type="number"
                  placeholder="—"
                  step=".01"
                  min="0"
                  value={values[key] ?? ""}
                  onChange={(e) =>
                    change({
                      ...patch,
                      [key]:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                />
              </label>
            ))}
          {allowed.length > 0 && (
            <label className="task-line">
              <span><FileText size={15} aria-hidden className="task-line-icon" />{t("Documento di origine")}</span>
              <select
                value={kind}
                onChange={(e) => {
                  choose(e.target.value);
                  setSearch("");
                  change({ ...patch, source_kind: null, source_id: null });
                }}
              >
                <option value="">{t("Nessun documento")}</option>
                {allowed.map(([k, l]) => (
                  <option key={k} value={k}>
                    {t(l)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {kind && (
            <div className="task-line">
              <span>{t((route && doc ? route[1] : allowed.find((r) => r[0] === kind)?.[1]) ?? "Documento")}</span>
              <div className="min-w-0">
              <input
                aria-label={t("Cerca documento")}
                placeholder={t("Cerca per numero o descrizione")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                aria-label={t("Scegli documento")}
                value={values.source_id || ""}
                onChange={(e) =>
                  change({
                    ...patch,
                    source_kind: e.target.value ? kind : null,
                    source_id: e.target.value || null,
                  })
                }
              >
                <option value="">
                  {t(options.isError
                    ? "Errore nel caricamento"
                    : options.isLoading
                      ? "Caricamento…"
                      : options.data?.length
                        ? "Seleziona documento"
                        : "Nessun risultato")}
                </option>
                {doc && !options.data?.some((d) => d.id === doc.id) && (
                  <option value={doc.id}>{doc.label}</option>
                )}
                {options.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
              {values.source_id && <p className="px-2.5 pb-2 text-xs">{doc && route
                ? <DocumentLink kind={route[0]} id={doc.id} parent={doc.parent} label={t(route[1]) + " · " + doc.label} />
                : t("Documento non disponibile")}</p>}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
function DocumentLink({
  kind,
  id,
  parent,
  label,
}: {
  kind: string;
  id: string;
  parent?: string | null;
  label: string;
}) {
  const route = useRoutes().find((r) => r[0] === kind);
  const target = kind === "campo_rapportini" ? parent : id;
  return route && target ? (
    <Link
      className="text-primary underline"
      to={"/azienda/" + route[2] + "/" + target}
    >
      {label}
    </Link>
  ) : (
    <>{label}</>
  );
}
/** Gli stati dell'azienda si leggono solo quando c'è davvero qualcosa da elencare. */
function VociCollegate({ company, righe }: { company: string; righe: { id: string; title: string; status: string }[] }) {
  const t = useT();
  const { statuses } = useTaskStatuses(company, righe.map((r) => r.status));
  return <>{righe.map((r) => (
    <Link
      className="block rounded p-2 hover:bg-muted"
      key={r.id}
      to={(company === PLATFORM_ADMIN_COMPANY_ID ? "/admin/attivita" : "/azienda/attivita") + "?tab=posta&scheda=" + encodeURIComponent(r.id)}
    >
      <span className="block [overflow-wrap:anywhere]">{r.title}</span>
      <span className="block text-xs text-muted-foreground">{t(getTaskStatusLabel(r.status, statuses))}</span>
    </Link>
  ))}</>;
}
export function RelatedTasks({
  company,
  path,
  search = "",
  inScheda = false,
}: {
  company: string;
  path: string;
  search?: string;
  /** Accanto al bottone della scheda, invece che nella barra in alto. */
  inScheda?: boolean;
}) {
  const t = useT();
  const { user } = useAuth();
  const route = useRoutes().find(
    (r) =>
      path.startsWith("/azienda/" + r[2] + "/") ||
      (r[0] === "invoices" && path.startsWith("/azienda/documenti/importata/")),
  );
  const access = usePermissions();
  const params = new URLSearchParams(search);
  const direct = path === "/azienda/costi" && (access.isAdmin || access.canViewCosts) ? "cost_id"
    : path === "/azienda/magazzino" && (access.isAdmin || access.canViewWarehouse) ? "stock_item_id" : null;
  const id = direct ? params.get(direct === "cost_id" ? "costo" : "articolo") : path.split("/").filter(Boolean).pop();
  const kind = direct ?? route?.[0];
  const secondary = useSecondaryTasks(company,path,params);
  const { data: base } = useQuery({
    queryKey: ["tasks", "related", company, user?.id, kind, id],
    enabled: !access.isLoading && !!kind && z.string().uuid().safeParse(id).success,
    queryFn: async () => {
      let q = supabase
        .from("tasks")
        .select("id,title,status")
        .eq("company_id", company);
      if (direct) q = q.eq(direct, id!);
      else if (kind === "tickets") {
        q = q.or("ticket_id.eq." + id + ",and(source_kind.eq.tickets,source_id.eq." + id + ")");
      } else if (kind === "campo_rapportini") {
        const parents = await supabase
          .from("campo_rapportini")
          .select("id")
          .eq("company_id", company)
          .eq("order_id", id!);
        if (parents.error) throw parents.error;
        const ids = parents.data
          .map((r) => r.id)
          .filter((k) => z.string().uuid().safeParse(k).success);
        q = ids.length
          ? q.or(
              "order_id.eq." +
                id +
                ",and(source_kind.eq.campo_rapportini,source_id.in.(" +
                ids.join(",") +
                "))",
            )
          : q.eq("order_id", id!);
      } else
        q = q.eq("source_kind" as never, kind!).eq("source_id" as never, id!);
      const res = await q.order("updated_at", { ascending: false }).limit(50);
      if (res.error) throw res.error;
      return res.data;
    },
  });
  const data = [...new Map([...(base??[]), ...secondary].map(row=>[row.id,row])).values()].slice(0,50);
  if (!data.length) return null;
  const quante = data.length === 50 ? "50+" : String(data.length);
  return (
    <details className={"relative text-sm" + (inScheda ? "" : " max-sm:static")}>
      <summary className="flex min-h-8 cursor-pointer list-none items-center whitespace-nowrap rounded-md px-2 text-muted-foreground hover:bg-muted hover:text-foreground [&::-webkit-details-marker]:hidden">
        {inScheda ? <>{t("Attività")} ({quante})</> : <>
          {/* Sul telefono la parola schiacciava il logo: icona e numero, il nome resta a chi ascolta. */}
          <ListChecks className="mr-1 size-4 md:hidden" aria-hidden="true" />
          <span className="max-md:sr-only">{t("Attività")}&nbsp;</span>
          <span className="tabular-nums max-md:font-semibold">({quante})</span>
        </>}
      </summary>
      <div className={"absolute right-0 z-50 max-h-80 w-64 overflow-auto rounded-xl border bg-background p-2 shadow-lg "
        + (inScheda ? "max-sm:w-52" : "max-sm:inset-x-3 max-sm:w-auto")}>
        <VociCollegate company={company} righe={data} />
      </div>
    </details>
  );
}
