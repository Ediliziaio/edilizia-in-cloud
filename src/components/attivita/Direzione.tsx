import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { usePermissions } from "@/hooks/usePermissions";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { rules, type Rule } from "@/lib/attivita/operazioni";
import type { lavoroSquadra } from "@/lib/attivita/squadra";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";

function Regole({ company, user }: { company: string; user: string }) {
  const qc = useQueryClient(),
    key = ["automation", company, user];
  const staff = useCompanyStaffUsers(company);
  const config = useQuery({
    queryKey: key,
    queryFn: () => rules(company, "read"),
    refetchInterval: 30000,
    retry: false,
  });
  const [draft, set] = useState<Rule[] | null>(null);
  const current = draft ?? config.data?.steps ?? [];
  const save = useMutation({
    mutationFn: (action: string) =>
      rules(company, action, action === "save" ? current : undefined),
    onSuccess: (data) => {
      qc.setQueryData(key, data);
      set(null);
      invalidateOfficeWorkspace(qc);
      toast.success("Regole aggiornate · " + data.created + " attività create");
    },
    onError: () =>
      toast.error("Operazione non riuscita. Controlla assegnatari e permessi."),
  });
  const change = (i: number, patch: Partial<Rule>) =>
    set(current.map((s, j) => (i === j ? { ...s, ...patch } : s)));
  return (
    <details className="rounded-xl border bg-card p-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        Preventivo accettato ·{" "}
        {config.isError
          ? "regole non disponibili"
          : config.data
            ? config.data.steps.length +
              " passaggi attivi · " +
              config.data.pending +
              " in coda"
            : "caricamento…"}
      </summary>
      {config.data && (
        <fieldset
          disabled={save.isPending}
          className="mt-3 space-y-3 [&_button]:rounded-lg [&_button]:border [&_button]:p-2 [&_input]:min-w-0 [&_input]:rounded-lg [&_input]:border [&_input]:p-2"
        >
          <p>
            Per le nuove accettazioni scegli attività, incaricato e giorni dalla
            conferma. Le accettazioni esterne restano in coda fino
            all’elaborazione da parte di un amministratore.
          </p>
          {config.data.pending > 0 && (
            <button
              disabled={draft !== null}
              onClick={() => save.mutate("run")}
            >
              Elabora coda
            </button>
          )}
          {current.map((r, i) => (
            <div
              key={i}
              className="grid gap-2 sm:grid-cols-[2fr_1fr_5rem_auto]"
            >
              <input
                aria-label={"Attività " + (i + 1)}
                maxLength={150}
                value={r.title}
                onChange={(e) => change(i, { title: e.target.value })}
              />
              <UniformSelect
                className="min-w-0 rounded-lg border"
                aria-label={"Incaricato " + (i + 1)}
                value={r.owner}
                onChange={(e) => change(i, { owner: e.target.value })}
              >
                <option value={user}>Io</option>
                {staff.data
                  ?.filter(
                    (p) =>
                      p.id !== user &&
                      (!p.roles?.length ||
                        p.roles.some(
                          (x) => x === "company_admin" || x === "company_staff",
                        )),
                  )
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.first_name} {p.last_name}
                    </option>
                  ))}
              </UniformSelect>
              <input
                aria-label={"Giorni " + (i + 1)}
                type="number"
                min={0}
                max={365}
                value={r.days}
                onChange={(e) => change(i, { days: Number(e.target.value) })}
              />
              <button onClick={() => set(current.filter((_, j) => i !== j))}>
                Rimuovi
              </button>
            </div>
          ))}
          {!current.length && (
            <button
              onClick={() =>
                set(
                  [
                    "Commerciale · Confermare condizioni",
                    "Ufficio tecnico · Verificare misure",
                    "Acquisti · Richiedere materiali",
                    "Amministrazione · Verificare acconto",
                  ].map((title, days) => ({ title, owner: user, days })),
                )
              }
            >
              Usa modello per quattro reparti
            </button>
          )}
          {current.length < 12 && (
            <button
              onClick={() =>
                set([...current, { owner: user, title: "", days: 1 }])
              }
            >
              + Passaggio
            </button>
          )}
          {draft && (
            <>
              <button
                className="bg-blue-700 text-white"
                disabled={current.some(
                  (r) =>
                    !r.title.trim() ||
                    !Number.isInteger(r.days) ||
                    r.days < 0 ||
                    r.days > 365,
                )}
                onClick={() => save.mutate("save")}
              >
                {current.length ? "Salva regole" : "Disattiva regole"}
              </button>
              <button onClick={() => set(null)}>Annulla</button>
            </>
          )}
        </fieldset>
      )}
    </details>
  );
}
type Props = {
  groups: ReturnType<typeof lavoroSquadra>;
  project: (r: DashboardTask) => string;
  person: (r: DashboardTask) => string;
  open: (r: DashboardTask) => void;
  hours: Record<string, string>;
  today: string;
  until: string;
  admin: boolean;
  companyId: string;
  userId: string;
};
export function Direzione({
  groups,
  project,
  person,
  open,
  hours,
  today,
  until,
  admin,
  companyId,
  userId,
}: Props) {
  const p = usePermissions();
  const risks = new Map<string, DashboardTask[]>();
  const excess: string[] = [];
  let missing = 0;
  for (const g of groups) {
    for (const r of [...g.overdue, ...g.waiting]) {
      const name = project(r) || "Senza progetto";
      if (!risks.has(name)) risks.set(name, []);
      risks.get(name)!.push(r);
    }
    const week = g.open.filter(
      (r) =>
        r.due_date &&
        r.due_date.slice(0, 10) >= today &&
        r.due_date.slice(0, 10) <= until,
    );
    missing += week.filter((r) => r.estimated_hours == null).length;
    const need = week.reduce(
      (n, r) =>
        n + Math.max(0, (r.estimated_hours ?? 0) - (r.actual_hours ?? 0)),
      0,
    );
    if (hours[g.id]?.trim() && need > Number(hours[g.id]))
      excess.push(
        person(g.open[0]) +
          " +" +
          (need - Number(hours[g.id])).toFixed(1) +
          " h",
      );
  }
  const count = (key: "completed" | "due" | "overdue" | "waiting") =>
    groups.reduce((n, g) => n + g[key].length, 0);
  const recap =
    today +
    " · " +
    count("completed") +
    " completate, " +
    count("due") +
    " in scadenza, " +
    count("overdue") +
    " scadute e " +
    count("waiting") +
    " in attesa. " +
    risks.size +
    " progetti o gruppi da controllare. A 7 giorni: " +
    missing +
    " attività senza stima e " +
    excess.length +
    " sovraccarichi sulle disponibilità inserite.";
  return (
    <>
      <section className="rounded-xl border bg-card p-4 text-sm">
        <h3 className="font-semibold">
          Priorità della squadra · attività visibili
        </h3>
        <p className="my-2 text-muted-foreground">{recap}</p>
        {excess.length > 0 && (
          <p className="text-red-700">{excess.join(" · ")}</p>
        )}
        {[...risks]
          .sort((a, b) => b[1].length - a[1].length)
          .map(([name, list]) => (
            <details key={name} className="border-t py-2">
              <summary className="cursor-pointer font-medium">
                {name} · {list.length} criticità
              </summary>
              {list.map((r) => (
                <button
                  key={r.id}
                  className="block w-full py-1 text-left hover:underline"
                  onClick={() => open(r)}
                >
                  {r.due_date?.slice(0, 10) ?? "Senza data"} · {r.title} ·{" "}
                  {person(r)} · {r.status}
                </button>
              ))}
            </details>
          ))}
        <button
          className="mt-2 rounded-lg border px-3 py-2 font-semibold text-orange-700"
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent("silvio:open-chat", {
                detail: {
                  draft:
                    "Scrivi il riepilogo di oggi e proponi tre priorità usando solo questi dati aggregati, indicando le informazioni mancanti. " +
                    recap,
                },
              }),
            )
          }
        >
          Prepara riepilogo con Silvio
        </button>
      </section>
      {admin && !p.isLoading && !p.solaLettura && (
        <Regole key={companyId + userId} company={companyId} user={userId} />
      )}
    </>
  );
}
