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
import { caricaProfiliPerId } from "@/lib/profilesLookup";
import { useInternalProjects } from "./ProgettiInterni";

const routes = [
  ["quotes", "Preventivo", "marketing/preventivi", "canViewPreventivi"],
  ["tickets", "Ticket", "assistenza", "canViewTickets"],
  ["purchase_orders", "Ordine di acquisto", "ordini-acquisto", "canViewOrders"],
  ["ddt_ricezione", "DDT", "ddt", "canViewOrders"],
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
}: {
  company: string;
  taskId?: string;
  patch?: Extra;
  change?: (x: Extra) => void;
  due?: string;
}) {
  const { user } = useAuth();
  const allowed = useRoutes();
  const [search, setSearch] = useState("");
  const [choice, choose] = useState<string>();
  const current = useQuery({
    queryKey: ["tasks", "extra", company, user?.id, taskId],
    enabled: !!taskId,
    staleTime: 0,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select(
          "id,source_kind,source_id,planned_start,estimated_hours,actual_hours,is_recurring,recurrence_rule,recurrence_end_date",
        )
        .eq("company_id", company)
        .eq("id", taskId!)
        .single();
      if (error) throw error;
      return data as unknown as Extra;
    },
  });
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
  if (taskId && current.isLoading) return <small>Caricamento…</small>;
  if (current.isError)
    return <small>Dati di pianificazione non disponibili</small>;
  const css =
    "block w-full min-w-0 rounded-md border bg-background p-2 text-sm";
  return (
    <div className="space-y-2 py-2 text-xs">
      {change && <div className="grid gap-2 sm:grid-cols-2">
        <label>Ripetizione
          <select className={css} value={values.is_recurring ? values.recurrence_rule ?? "none" : "none"}
            onChange={e => change({...patch,is_recurring:e.target.value!=="none",recurrence_rule:e.target.value==="none"?null:e.target.value,
              recurrence_end_date:e.target.value==="none"?null:values.recurrence_end_date??null})}>
            <option value="none">Nessuna ripetizione</option>
            <option value="daily">Ogni giorno</option><option value="weekly">Ogni settimana</option>
            <option value="biweekly">Ogni 2 settimane</option><option value="monthly">Ogni mese</option>
          </select>
        </label>
        {values.is_recurring && <label>Fine ripetizione<input className={css} type="date" min={due || undefined}
          value={values.recurrence_end_date??""} onChange={e=>change({...patch,recurrence_end_date:e.target.value||null})}/></label>}
      </div>}
      {values.source_id &&
        (doc && route ? (
          <DocumentLink
            kind={route[0]}
            id={doc.id}
            parent={doc.parent}
            label={route[1] + " · " + doc.label}
          />
        ) : (
          <span>Documento non disponibile</span>
        ))}
      {change && (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            <label>
              Inizio previsto
              <input
                className={css}
                type="date"
                max={due || undefined}
                value={values.planned_start?.slice(0, 10) ?? ""}
                onChange={(e) =>
                  change({ ...patch, planned_start: e.target.value || null })
                }
              />
            </label>
            {(["estimated_hours", "actual_hours"] as const).map((key) => (
              <label key={key}>
                {key === "estimated_hours" ? "Ore previste" : "Ore effettive"}
                <input
                  className={css}
                  type="number"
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
          </div>
          {allowed.length > 0 && (
            <label className="block">
              Documento di origine
              <select
                className={css}
                value={kind}
                onChange={(e) => {
                  choose(e.target.value);
                  setSearch("");
                  change({ ...patch, source_kind: null, source_id: null });
                }}
              >
                <option value="">Nessun documento</option>
                {allowed.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          )}
          {kind && (
            <>
              <input
                aria-label="Cerca documento"
                className={css}
                placeholder="Cerca per numero o descrizione"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                aria-label="Scegli documento"
                className={css}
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
                  {options.isError
                    ? "Errore nel caricamento"
                    : options.isLoading
                      ? "Caricamento…"
                      : options.data?.length
                        ? "Seleziona documento"
                        : "Nessun risultato"}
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
            </>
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
export function RegistryDocument({
  company,
  kind,
  id,
  label,
}: {
  company: string;
  kind: string;
  id: string;
  label: string;
}) {
  const allowed = useRoutes().some((r) => r[0] === kind);
  const doc = useDocs(company, allowed ? kind : "", id).data?.[0];
  return allowed && doc ? (
    <DocumentLink kind={kind} id={id} parent={doc.parent} label={label} />
  ) : (
    <>{label}</>
  );
}
export function RelatedTasks({
  company,
  path,
  search = "",
}: {
  company: string;
  path: string;
  search?: string;
}) {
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
  const data = [...new Map([...(base??[]), ...secondary].map(t=>[t.id,t])).values()].slice(0,50);
  if (!data.length) return null;
  return (
    <details className="relative text-sm">
      <summary className="cursor-pointer">
        Attività ({data.length}
        {data.length === 50 ? "+" : ""})
      </summary>
      <div className="absolute right-0 z-50 max-h-80 w-64 overflow-auto rounded-xl border bg-background p-2 shadow-lg">
        {data.map((t) => (
          <Link
            className="block rounded p-2 hover:bg-muted"
            key={t.id}
            to={(company === PLATFORM_ADMIN_COMPANY_ID ? "/admin/attivita" : "/azienda/attivita") + "?tab=posta&scheda=" + encodeURIComponent(t.id)}
          >
            {t.title} · {t.status.replaceAll("_", " ")}
          </Link>
        ))}
      </div>
    </details>
  );
}
type Event = {
  id: number;
  actor: string;
  assigned_to: string | null;
  previous_status: string;
  next_status: string;
  previous_project: string | null;
  next_project: string | null;
  created_at: string;
};
export function TaskHistory({ company, id, showEmpty=false }: { company: string; id: string; showEmpty?:boolean }) {
  const t=useT();
  const { user } = useAuth();
  const catalog = useInternalProjects(company, user!.id);
  const project = (key: string | null) =>
    catalog.data?.list.find((x) => x.id === key)?.name ??
    (key ? "Progetto " + key.slice(0, 8) : "—");
  const current = catalog.data?.byTask.get(id);
  const { data, isError } = useQuery({
    queryKey: ["tasks", "history", company, id, user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_transitions" as never)
        .select("*")
        .eq("company_id", company)
        .eq("task_id", id)
        .order("id", { ascending: false })
        .limit(25);
      if (error) throw error;
      const rows = data as unknown as Event[];
      const people = await caricaProfiliPerId(
        rows.flatMap((r) =>
          r.assigned_to ? [r.actor, r.assigned_to] : [r.actor],
        ),
      );
      const name = (key: string | null) =>
        key
          ? [people.get(key)?.first_name, people.get(key)?.last_name]
              .filter(Boolean)
              .join(" ") || "Utente"
          : "—";
      return rows.map((r) => ({
        ...r,
        who: name(r.actor),
        owner: name(r.assigned_to),
      }));
    },
  });
  return (
    <div className="space-y-2 text-xs">
      {current && (
        <Link
          className="font-medium text-primary underline"
          to={(company === PLATFORM_ADMIN_COMPANY_ID ? "/admin/attivita" : "/azienda/attivita") + "?vista=progetti&progetto=internal:" + current}
        >
          {project(current)}
        </Link>
      )}
      {isError ? (
        <span>{t("Storico non disponibile")}</span>
      ) : (
        showEmpty && data?.length===0 ? <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">{t("Nessun aggiornamento registrato.")}</p> : !!data?.length && (
          <details>
            <summary className="cursor-pointer rounded-lg bg-muted px-3 py-2 font-medium">
              {t("Modifiche")} ({data.length})
            </summary>
            {data.map((r) => (
              <div key={r.id} className="border-b py-2">
                {new Date(r.created_at).toLocaleString(document.documentElement.lang || "it-IT", {
                  timeZone: "Europe/Rome",
                })}{" "}
                · {r.who} · {t("Assegnato a")} {r.owner}
                <br />
                {r.previous_status !== r.next_status &&
                  [r.previous_status, r.next_status]
                    .join(" → ")
                    .replaceAll("_", " ")}{" "}
                {r.previous_project !== r.next_project &&
                  project(r.previous_project) + " → " + project(r.next_project)}
              </div>
            ))}
          </details>
        )
      )}
    </div>
  );
}
