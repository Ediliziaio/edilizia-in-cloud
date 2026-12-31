import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { Activity, PhoneCall, Headset, RefreshCw } from "lucide-react";
import { useOperatorePresenza } from "@/hooks/useOperatorePresenza";
import { useUnifiedAgents } from "@/hooks/useUnifiedAgents";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useCentralinoCalls } from "@/hooks/useCentralinoCalls";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { workDayStart } from "@/lib/campo/workDay";
import { dataRomaISO } from "@/lib/oraLocaleCalendario";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useVoiceLines } from "@/lib/centralinoLines";
import { CallCompanion } from "./CallCompanion";

const card = "min-w-0 space-y-2 rounded-xl border bg-card p-3 sm:p-4";
const link =
  "inline-block text-sm centralino-link underline underline-offset-2";
const toni = {
  azzurro:
    "border-slate-300 bg-card text-[color:var(--blu)] dark:border-slate-600 dark:text-slate-200",
  verde:
    "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100",
  ambra:
    "border-orange-200 bg-orange-50 text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-100",
  arancio:
    "border-orange-200 bg-orange-50 text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-100",
};
const money = (n: number) =>
  n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const conta = (n: number, uno: string, molti: string) =>
  `${n} ${n === 1 ? uno : molti}`;
const giornoMese = (d: string) => d.slice(5).split("-").reverse().join("/");
const settimana = ["Dom", "Lun", "Mar", "Mer", "Gio", "Ven", "Sab"];
const giornoSettimana = (d: string) =>
  settimana[new Date(d + "T12:00:00Z").getUTCDay()];
const PERIODI = [7, 30, 90];
/** Oltre questa durata lo stato è quasi certamente rimasto appeso. */
const DUE_ORE = 2 * 60 * 60;

/** Mezzanotte italiana del primo giorno del periodo, oggi compreso. */
// eslint-disable-next-line react-refresh/only-export-components
export function inizioPeriodoRoma(giorni: number, adesso = new Date()) {
  const primo = new Date(dataRomaISO(adesso.toISOString()) + "T12:00:00Z");
  primo.setUTCDate(primo.getUTCDate() - giorni + 1);
  return workDayStart(primo.toISOString().slice(0, 10)).toISOString();
}

function Errore({
  children,
  riprova,
}: {
  children: ReactNode;
  riprova: () => void;
}) {
  const t = useT();
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-sm text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-100"
    >
      <span className="min-w-0 flex-1">{children}</span>
      <Button size="sm" variant="outline" onClick={riprova}>
        {t("Riprova")}
      </Button>
    </div>
  );
}

function Attesa({ righe = 2 }: { righe?: number }) {
  const t = useT();
  return (
    <div role="status" className="space-y-2 py-1">
      <span className="sr-only">{t("Caricamento…")}</span>
      {Array.from({ length: righe }, (_, i) => (
        <Skeleton key={i} className="h-5 w-full" />
      ))}
    </div>
  );
}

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
  const [params, setParams] = useSearchParams();
  const richiesti = params.get("giorni");
  const days = PERIODI.find((d) => String(d) === richiesti) ?? 7;
  const setDays = (giorni: number) =>
    setParams(
      (prima) => {
        const dopo = new URLSearchParams(prima);
        if (giorni === 7) dopo.delete("giorni");
        else dopo.set("giorni", String(giorni));
        return dopo;
      },
      { replace: true },
    );
  const metrics = useQuery({
    queryKey: ["centralino-metrics", company, days],
    enabled: !!company,
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "centralino_metrics" as never,
        { p_company: company, p_days: days } as never,
      );
      if (error) throw error;
      return (data || []) as unknown as Day[];
    },
  });
  const appointments = useQuery({
    queryKey: ["centralino-metrics", company, days, "appuntamenti"],
    enabled: !!company && canViewTickets,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("ai_fish_assistance")
        .select("id", { count: "exact", head: true })
        .eq("company_id", company!)
        .not("appointment_id", "is", null)
        .gte("created_at", inizioPeriodoRoma(days));
      if (error) throw error;
      return count ?? 0;
    },
  });
  const callbacks = useQuery({
    queryKey: ["centralino-metrics", company, days, "richiami"],
    enabled: !!company && canViewOrders,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("tasks")
        .select("id", { count: "exact", head: true })
        .eq("company_id", company!)
        .not("fish_call_id", "is", null)
        .gte("created_at", inizioPeriodoRoma(days));
      if (error) throw error;
      return count ?? 0;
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
  const rows = metrics.data || [];
  const sum = (field: Exclude<keyof Day, "d">) =>
    rows.reduce((n, r) => n + Number(r[field]), 0);
  const max = Math.max(1, ...rows.map((r) => r.total));
  const totale = sum("total");
  const contatore = (q: { isError: boolean; data?: number }) =>
    q.isError ? "—" : (q.data ?? "…");
  const items: {
    label: string;
    value: ReactNode;
    tono: "azzurro" | "arancio";
  }[] = [
    { label: t("Chiamate"), value: totale, tono: "azzurro" },
    { label: t("Senza risposta"), value: sum("missed"), tono: "arancio" },
    { label: t("Completate"), value: sum("completed"), tono: "azzurro" },
    { label: t("Chiamate AI"), value: sum("ai"), tono: "azzurro" },
    {
      label: t("Minuti AI"),
      value: Math.ceil(sum("ai_seconds") / 60),
      tono: "azzurro",
    },
    {
      label: t("Costo AI registrato"),
      value: money(sum("cost")),
      tono: "arancio",
    },
  ];
  if (canViewTickets)
    items.push({
      label: t("Appuntamenti assistenza"),
      value: contatore(appointments),
      tono: "azzurro",
    });
  if (canViewOrders)
    items.push({
      label: "Richiami raccolti",
      value: contatore(callbacks),
      tono: "arancio",
    });
  const nonLetti = [
    canViewTickets && appointments.isError && "gli appuntamenti",
    canViewOrders && callbacks.isError && "i richiami",
  ].filter(Boolean);
  // Con 30 o 90 barre si scrivono solo quattro date, a distanza regolare.
  const tacche = [
    ...new Set([0, 1, 2, 3].map((i) => Math.round((i * (rows.length - 1)) / 3))),
  ].flatMap((i) => (rows[i] ? [rows[i]] : []));
  const credit = balance.data;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{t("Statistiche")}</h2>
        <div className="flex gap-1.5">
          {PERIODI.map((d) => (
            <Button
              size="sm"
              variant="outline"
              className={d === days ? "centralino-scelto" : ""}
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
        <Errore riprova={() => void metrics.refetch()}>
          Non riesco a leggere le statistiche delle chiamate.
        </Errore>
      ) : metrics.isPending ? (
        <Attesa righe={4} />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-1.5 sm:gap-2 lg:grid-cols-4">
            {items.map(({ label, value, tono }) => (
              <div
                key={label}
                data-colore={tono === "azzurro" ? "blu" : "arancio"}
                className="centralino-vetro flex min-w-0 flex-col-reverse justify-end rounded-xl px-3 py-2"
              >
                <dt className="min-w-0 text-xs leading-tight text-muted-foreground">
                  {label}
                </dt>
                <dd className="shrink-0 text-lg font-bold leading-tight tabular-nums">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {nonLetti.length > 0 && (
            <Errore
              riprova={() => {
                if (appointments.isError) void appointments.refetch();
                if (callbacks.isError) void callbacks.refetch();
              }}
            >
              Non riesco a leggere {nonLetti.join(" e ")} di questo periodo.
            </Errore>
          )}
          <section className={card}>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <h3 className="text-sm font-medium">{t("Chiamate per giorno")}</h3>
              {totale > 0 && (
                <p className="text-xs text-muted-foreground">
                  <span className="text-[color:var(--blu)]">●</span> {t("Operatore")}{" "}
                  <span className="ml-2 text-orange-500">●</span>{" "}
                  {t("Assistente vocale")}
                </p>
              )}
            </div>
            {totale === 0 ? (
              <p className="py-2 text-sm text-muted-foreground">
                Nessuna chiamata negli ultimi {days} giorni.
              </p>
            ) : (
              <>
                <div aria-hidden="true">
                  <div
                    className={
                      "flex h-32 items-end border-b " +
                      (days === 90 ? "gap-px" : "gap-1")
                    }
                  >
                    {rows.map((r) => (
                      <div
                        key={r.d}
                        className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                        title={giornoMese(r.d) + " · " + r.total}
                      >
                        {days === 7 && r.total > 0 && (
                          <span className="text-[11px] tabular-nums text-muted-foreground">
                            {r.total}
                          </span>
                        )}
                        <div
                          className="flex w-full max-w-9 flex-col overflow-hidden rounded-t"
                          style={{
                            height: (r.total * (days === 7 ? 85 : 100)) / max + "%",
                          }}
                        >
                          <div
                            className="bg-orange-500"
                            style={{ flexGrow: r.ai }}
                          />
                          <div
                            className="bg-[color:var(--blu)]"
                            style={{ flexGrow: r.total - r.ai }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div
                    className={
                      "flex pt-1 text-[11px] leading-tight text-muted-foreground " +
                      (days === 7 ? "gap-1" : "justify-between")
                    }
                  >
                    {(days === 7 ? rows : tacche).map((r) => (
                      <span
                        key={r.d}
                        className={
                          days === 7 ? "min-w-0 flex-1 text-center" : ""
                        }
                      >
                        {days === 7 && (
                          <span className="block">
                            {t(giornoSettimana(r.d))}
                          </span>
                        )}
                        {giornoMese(r.d)}
                      </span>
                    ))}
                  </div>
                </div>
                <details>
                  <summary className="cursor-pointer text-sm">
                    {t("Dettaglio giornaliero")}
                  </summary>
                  <div className="mt-1 max-h-80 overflow-auto">
                    <table className="w-full text-right text-xs tabular-nums sm:text-sm">
                      <thead>
                        <tr className="bg-muted/60">
                          {[
                            "Data",
                            "Totale",
                            "AI",
                            "Senza risposta",
                            "Costo AI",
                          ].map((v) => (
                            <th
                              className="px-2 py-1 font-medium first:text-left"
                              key={v}
                            >
                              {t(v)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {[...rows].reverse().map((r) => (
                          <tr key={r.d} className="border-t">
                            <td className="px-2 py-1 text-left">
                              {giornoMese(r.d)}
                            </td>
                            <td className="px-2 py-1">{r.total}</td>
                            <td className="px-2 py-1">{r.ai}</td>
                            <td className="px-2 py-1">{r.missed}</td>
                            <td className="px-2 py-1">
                              {money(Number(r.cost))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Sono esclusi i costi del gestore. Chiamate AI senza importo",
                  )}{" "}
                  · {sum("unpriced")}
                </p>
              </>
            )}
          </section>
        </>
      )}
      {isAdmin && (
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h3 className="text-sm font-medium">{t("Crediti AI")}</h3>
            <Link className={link} to="/azienda/agenti-ai?tab=crediti">
              {t("Gestisci crediti")}
            </Link>
          </div>
          {balance.isError ? (
            <Errore riprova={() => void balance.refetch()}>
              Non riesco a leggere il credito in questo momento.
            </Errore>
          ) : balance.isPending ? (
            <Attesa righe={1} />
          ) : credit ? (
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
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
                    ? "nessuno"
                    : money(Number(credit.hard_cap_eur_monthly))}
                </b>
              </span>
              {credit.calls_blocked && (
                <b className="text-orange-800 dark:text-orange-300">
                  {t("Chiamate bloccate")}
                </b>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Nessun credito ancora caricato per questa azienda.
            </p>
          )}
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
  const chiamate = (live.data || []).map((c) => {
    const durata = Math.max(0, Math.floor((now - Date.parse(c.date)) / 1000));
    // Vale anche per una data illeggibile: il confronto con NaN è falso.
    return { ...c, durata, certa: durata <= DUE_ORE };
  });
  const inCorso = chiamate.filter((c) => c.certa).length;
  const presenti = (team.team || []).filter((c) => c.disponibile || c.occupato);
  const liberi = presenti.filter((c) => c.libero).length;
  const attesa = presenti.filter((c) => c.inAttesa).length;
  const parlano = presenti.filter((c) => c.inChiamata).length;
  return (
    <div className="grid items-start gap-3 lg:grid-cols-[1.4fr_1fr]">
      <div className="min-w-0 space-y-3">
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold">
              <Activity aria-hidden="true" className="size-4 text-emerald-600" />
              {t("In diretta")}
              {live.data && !live.isError && (
                <span
                  className={
                    "rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums " +
                    toni[inCorso ? "verde" : "azzurro"]
                  }
                >
                  {inCorso} in corso
                </span>
              )}
            </h2>
            <Button
              variant="ghost"
              size="sm"
              disabled={live.isFetching && live.isPending}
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
            <Errore riprova={() => void live.refetch()}>
              Non riesco a leggere le chiamate in corso.
            </Errore>
          ) : live.isPending ? (
            <Attesa />
          ) : !chiamate.length ? (
            <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
              {t("Nessuna chiamata in corso")}
            </p>
          ) : (
            <ul className="divide-y border-t">
              {chiamate.map((c) => (
                <li
                  key={c.kind + c.id}
                  className="flex items-center justify-between gap-3 py-1.5 text-sm"
                >
                  <div className="flex min-w-0 flex-wrap gap-x-2">
                    <strong className="font-medium">
                      {c.name || c.number || t("Numero privato")}
                    </strong>
                    <span className="text-muted-foreground">
                      {agents.data?.find((a) => a.id === c.agentId)?.nome ||
                        c.who}
                    </span>
                  </div>
                  {c.certa ? (
                    <b className="shrink-0 tabular-nums text-emerald-700 dark:text-emerald-300">
                      {Math.floor(c.durata / 60)}:
                      {String(c.durata % 60).padStart(2, "0")}
                    </b>
                  ) : (
                    <span
                      className={
                        "shrink-0 rounded-full border px-2 py-0.5 text-xs " +
                        toni.ambra
                      }
                      title="Risulta aperta da più di due ore: probabilmente è già finita."
                    >
                      Stato da verificare
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground max-md:hidden">
            {t(
              "Aggiornamento ogni 5 secondi. Le chiamate AI compaiono quando il fornitore invia lo stato.",
            )}
          </p>
        </section>
        <CallCompanion />
      </div>
      <div className="min-w-0 space-y-3">
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h2 className="flex items-center gap-2 font-semibold">
              <Headset aria-hidden="true" className="size-4 text-orange-700 dark:text-orange-300" />
              {t("Operatori")}
            </h2>
            <Link className={link} to="?tab=telefono">
              {t("Gestisci disponibilità")}
            </Link>
          </div>
          {team.errore ? (
            <Errore riprova={() => void team.aggiorna()}>
              Non riesco a leggere chi è disponibile.
            </Errore>
          ) : team.inAttesa ? (
            <Attesa />
          ) : !presenti.length ? (
            <p className="text-sm text-muted-foreground">
              {t("Nessun operatore disponibile")}
            </p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {conta(liberi, "libero", "liberi")} ·{" "}
                {conta(attesa, "passaggio in attesa", "passaggi in attesa")} ·{" "}
                {parlano} in conversazione
              </p>
              <ul className="divide-y border-t">
                {presenti.map((c) => (
                  <li
                    key={c.user_id}
                    className="flex justify-between gap-3 py-1.5 text-sm"
                  >
                    <span className="min-w-0 break-words">{c.nome}</span>
                    <span
                      className={
                        "shrink-0 font-medium " +
                        (c.libero
                          ? "text-emerald-700 dark:text-emerald-300"
                          : "text-orange-800 dark:text-orange-300")
                      }
                    >
                      {c.inAttesa && c.attesaDa && <span>#{c.ordineAttesa} · {Math.max(0, Math.floor((now-Date.parse(c.attesaDa))/1000))} s · </span>}
                      {c.stato ??
                        t(
                          c.occupato
                            ? "Occupato"
                            : c.libero
                              ? "Disponibile"
                              : "Non disponibile",
                        )}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h2 className="flex items-center gap-2 font-semibold">
              <PhoneCall aria-hidden="true" className="size-4 text-orange-700 dark:text-orange-300" />
              {t("Linee e AI")}
            </h2>
            <Link className={link + " max-md:hidden"} to="?tab=regole">
              {t("Regole di risposta")}
            </Link>
          </div>
          {lines.isError || agents.isError ? (
            <Errore
              riprova={() => {
                if (lines.isError) void lines.refetch();
                if (agents.isError) void agents.refetch();
              }}
            >
              Non riesco a leggere le linee.
            </Errore>
          ) : lines.isPending ? (
            <Attesa />
          ) : !lines.data.length ? (
            <p className="text-sm text-muted-foreground">
              {t("Nessuna linea attiva.")}
            </p>
          ) : (
            <ul className="divide-y border-t">
              {lines.data.map((l) => {
                const a = agents.data?.find((agent) => agent.id === l.agent_id);
                return (
                  <li
                    key={l.line_id}
                    className="flex flex-wrap justify-between gap-x-3 py-1.5 text-sm"
                  >
                    <strong className="font-medium">{l.numero}</strong>
                    <span className="text-muted-foreground">
                      {a ? a.nome + " · " + t(a.stato) : t("Linea aziendale")}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
