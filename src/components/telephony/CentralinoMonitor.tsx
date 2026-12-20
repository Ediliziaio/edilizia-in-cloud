import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Activity, PhoneCall, Headset, RefreshCw } from "lucide-react";
import { useOperatorePresenza } from "@/hooks/useOperatorePresenza";
import { useUnifiedAgents } from "@/hooks/useUnifiedAgents";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useCentralinoCalls } from "@/hooks/useCentralinoCalls";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { useVoiceLines } from "@/lib/centralinoLines";
import { CallCompanion } from "./CallCompanion";

const card = "min-w-0 space-y-3 rounded-xl border bg-card p-4";
const money = (n: number) =>
  n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
type Day = {
  d: string;
  total: number;
  ai: number;
  missed: number;
  completed: number;
  ai_seconds: number;
  cost: number;
  unpriced: number;
};
export function CentralinoStats() {
  const t = useT(),
    company = useEffectiveCompanyId();
  const { isAdmin, canViewTickets, canViewOrders } = usePermissions();
  const [days, setDays] = useState(7);
  const metrics = useQuery({
    queryKey: [
      "centralino-metrics",
      company,
      days,
      canViewOrders,
      canViewTickets,
    ],
    enabled: !!company,
    queryFn: async () => {
      const first = new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Europe/Rome",
      }).format(new Date());
      const date = new Date(first + "T12:00:00Z");
      date.setUTCDate(date.getUTCDate() - days + 1);
      const since = date.toISOString().slice(0, 10);
      const [series, appointments, callbacks] = await Promise.all([
        supabase.rpc(
          "centralino_metrics" as never,
          { p_company: company, p_days: days } as never,
        ),
        canViewTickets
          ? supabase
              .from("ai_fish_assistance")
              .select("id", { count: "exact", head: true })
              .eq("company_id", company!)
              .not("appointment_id", "is", null)
              .gte("created_at", since)
          : null,
        canViewOrders
          ? supabase
              .from("tasks")
              .select("id", { count: "exact", head: true })
              .eq("company_id", company!)
              .not("fish_call_id", "is", null)
              .gte("created_at", since)
          : null,
      ]);
      if (series.error) throw series.error;
      return {
        rows: series.data as unknown as Day[],
        appointments: appointments?.count,
        callbacks: callbacks?.count,
      };
    },
  });
  const balance = useQuery({
    queryKey: ["centralino-credit", company],
    enabled: isAdmin && !!company,
    queryFn: async () => {
      const { error, data } = await supabase
        .from("ai_credits")
        .select(
          "balance_eur,free_balance_eur,hard_cap_eur_monthly,mtd_spent_eur,calls_blocked",
        )
        .eq("company_id", company!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const rows = metrics.data?.rows || [];
  const sum = (field: Exclude<keyof Day, "d">) =>
    rows.reduce((n, r) => n + Number(r[field]), 0);
  const max = Math.max(1, ...rows.map((r) => r.total));
  const items = [
    ["Chiamate", sum("total")],
    ["Senza risposta", sum("missed")],
    ["Completate", sum("completed")],
    ["Chiamate AI", sum("ai")],
    ["Minuti AI", Math.ceil(sum("ai_seconds") / 60)],
    ["Costo AI registrato", money(sum("cost"))],
    ...(canViewTickets
      ? [["Appuntamenti assistenza", metrics.data?.appointments ?? "—"]]
      : []),
    ...(canViewOrders
      ? [["Richiami Fish", metrics.data?.callbacks ?? "—"]]
      : []),
  ];
  const credit = balance.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">{t("Statistiche")}</h2>
        <div className="flex gap-2">
          {[7, 30, 90].map((d) => (
            <Button
              variant={d === days ? "default" : "outline"}
              aria-pressed={days === d}
              key={d}
              onClick={() => setDays(d)}
            >
              {d} {t("giorni")}
            </Button>
          ))}
        </div>
      </div>
      {metrics.isError ? (
        <Button onClick={() => void metrics.refetch()}>{t("Riprova")}</Button>
      ) : metrics.isPending ? (
        <p>{t("Caricamento…")}</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {items.map(([label, value]) => (
              <div key={label} className={card}>
                <dt className="text-sm text-muted-foreground">
                  {t(String(label))}
                </dt>
                <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <section className={card}>
            <h3 className="font-medium">{t("Chiamate per giorno")}</h3>
            <p className="text-sm text-muted-foreground">
              <span className="text-blue-600">●</span> {t("Operatore")}{" "}
              <span className="text-teal-600">●</span> {t("Assistente vocale")}
            </p>
            <div
              className="flex h-40 items-end gap-1 border-b bg-muted/20 px-1"
              aria-hidden="true"
            >
              {rows.map((r) => (
                <div
                  key={r.d}
                  className="flex h-full flex-1 flex-col justify-end"
                  title={r.d + " · " + r.total}
                >
                  <div
                    className="rounded-t bg-teal-600"
                    style={{ height: (r.ai * 100) / max + "%" }}
                  />
                  <div
                    className="bg-blue-600"
                    style={{ height: ((r.total - r.ai) * 100) / max + "%" }}
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-between text-xs">
              {[rows[0], rows.at(-1)].map((r, i) => (
                <span key={i}>{r?.d.split("-").reverse().join("/")}</span>
              ))}
            </div>
            <details>
              <summary className="cursor-pointer text-sm">
                {t("Dettaglio giornaliero")}
              </summary>
              <div className="overflow-auto">
                <table className="w-full text-right text-sm">
                  <thead>
                    <tr>
                      {[
                        "Data",
                        "Totale",
                        "AI",
                        "Senza risposta",
                        "Costo AI",
                      ].map((v) => (
                        <th className="p-2" key={v}>
                          {t(v)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...rows].reverse().map((r) => (
                      <tr key={r.d} className="border-t">
                        <td>{r.d}</td>
                        <td>{r.total}</td>
                        <td>{r.ai}</td>
                        <td>{r.missed}</td>
                        <td>{money(r.cost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <p className="text-xs text-muted-foreground">
              {t("Sono esclusi i costi del gestore. Chiamate AI senza importo")}{" "}
              · {sum("unpriced")}
            </p>
          </section>
        </>
      )}
      {isAdmin && (
        <section className={card}>
          <h3 className="font-medium">{t("Crediti AI")}</h3>
          {credit ? (
            <div className="flex flex-wrap gap-4 text-sm">
              <span>
                {t("Disponibile")}{" "}
                <b>
                  {money(
                    Number(credit.balance_eur) +
                      Number(credit.free_balance_eur),
                  )}
                </b>
              </span>
              <span>
                {t("Spesa mensile")}{" "}
                <b>{money(Number(credit.mtd_spent_eur))}</b>
              </span>
              <span>
                {t("Limite mensile")}{" "}
                <b>
                  {credit.hard_cap_eur_monthly == null
                    ? "—"
                    : money(credit.hard_cap_eur_monthly)}
                </b>
              </span>
              {credit.calls_blocked && <b>{t("Chiamate bloccate")}</b>}
            </div>
          ) : (
            <p>—</p>
          )}
          <Link
            className="inline-block text-sm underline"
            to="/azienda/agenti-ai?tab=crediti"
          >
            {t("Gestisci crediti")}
          </Link>
        </section>
      )}
    </div>
  );
}

export function CentralinoLive() {
  const t = useT();
  const live = useCentralinoCalls({ outcome: "In corso" }, 100, 5000);
  const agents = useUnifiedAgents(),
    lines = useVoiceLines();
  const team = useOperatorePresenza();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
      <div className="min-w-0 space-y-4">
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold">
              <Activity className="size-5 text-emerald-600" />
              {t("In diretta")}
            </h2>
            <Button
              variant="ghost"
              onClick={() => {
                void live.refetch();
                void team.aggiorna();
              }}
            >
              <RefreshCw className="size-4" />
              {t("Aggiorna")}
            </Button>
          </div>
          {live.isError ? (
            <p role="alert">
              {t("Storico chiamate non disponibile. Riprova.")}
            </p>
          ) : live.isPending ? (
            t("Caricamento…")
          ) : !live.data.length ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {t("Nessuna chiamata in corso")}
            </p>
          ) : (
            live.data.map((c) => {
              const duration = Math.max(
                0,
                Math.floor((now - Date.parse(c.date)) / 1000),
              );
              return (
                <div
                  key={c.kind + c.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm"
                >
                  <div>
                    <strong>{c.name || c.number || t("Numero privato")}</strong>
                    <p>
                      {agents.data?.find((a) => a.id === c.agentId)?.nome ||
                        c.who}
                    </p>
                  </div>
                  <b className="tabular-nums">
                    {Math.floor(duration / 60)}:
                    {String(duration % 60).padStart(2, "0")}
                  </b>
                </div>
              );
            })
          )}
          <p className="text-xs text-muted-foreground">
            {t(
              "Aggiornamento ogni 5 secondi. Le chiamate AI compaiono quando il fornitore invia lo stato.",
            )}
          </p>
        </section>
        <CallCompanion />
      </div>
      <div className="min-w-0 space-y-4">
        <section className={card}>
          <h2 className="flex items-center gap-2 font-semibold">
            <Headset className="size-5 text-primary" />
            {t("Operatori")}
          </h2>
          {team.errore ? (
            <p role="alert">{t("Dati non disponibili")}</p>
          ) : team.inAttesa ? (
            t("Caricamento…")
          ) : !team.team?.length ? (
            t("Nessun operatore disponibile")
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {team.team.filter((c) => c.libero).length} liberi ·{" "}
                {team.team.filter((c) => c.inAttesa).length} passaggi in attesa
                · {team.team.filter((c) => c.inChiamata).length} in
                conversazione
              </p>
              {team.team
                .filter((c) => c.disponibile || c.occupato)
                .map((c) => (
                  <div
                    key={c.user_id}
                    className="flex flex-wrap justify-between gap-2 border-t pt-2 text-sm"
                  >
                    <span>{c.nome}</span>
                    <b className={c.libero ? "text-emerald-700" : ""}>
                      {c.stato ??
                        t(
                          c.occupato
                            ? "Occupato"
                            : c.libero
                              ? "Disponibile"
                              : "Non disponibile",
                        )}
                    </b>
                  </div>
                ))}
            </>
          )}
          <Link className="block text-sm underline" to="?tab=interni">
            {t("Gestisci disponibilità")}
          </Link>
        </section>
        <section className={card}>
          <h2 className="flex items-center gap-2 font-semibold">
            <PhoneCall className="size-5 text-primary" />
            {t("Linee e AI")}
          </h2>
          {lines.isError || agents.isError ? (
            <p>{t("Dati non disponibili")}</p>
          ) : lines.isPending ? (
            t("Caricamento…")
          ) : !lines.data.length ? (
            t("Nessuna linea attiva.")
          ) : (
            lines.data.map((l) => {
              const a = agents.data?.find((agent) => agent.id === l.agent_id);
              return (
                <div key={l.line_id} className="border-t pt-2 text-sm">
                  <strong>{l.numero}</strong>
                  <div>
                    {a ? a.nome + " · " + t(a.stato) : t("Linea aziendale")}
                  </div>
                </div>
              );
            })
          )}
          <Link className="block text-sm underline" to="?tab=regole">
            {t("Regole di risposta")}
          </Link>
        </section>
      </div>
    </div>
  );
}
