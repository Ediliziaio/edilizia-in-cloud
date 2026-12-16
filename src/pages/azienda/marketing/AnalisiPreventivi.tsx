import { UniformSelect } from "@/components/ui/uniform-select";
import { preventivoDelModulo } from "@/lib/moduli/quoteBridge";
import { euroTot } from "@/lib/preventivi/hubAnalisi";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronRight } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency as eur } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useRegolePrezzo } from "@/hooks/useRegolePrezzo";
import { SilvioPreventivi } from "@/components/marketing/preventivi/SilvioPreventivi";
import { Button } from "@/components/ui/button";
import {
  leggiPagine,
  filtroRighe,
  mediana,
  mesiPrima,
  raggruppa,
  riepilogo,
  margine,
  vinte,
  perse,
  type RigaAnalisi,
} from "@/lib/preventivi/hubAnalisi";

const pct = (n: number | null) =>
  n == null ? "—" : n.toLocaleString("it-IT", { maximumFractionDigits: 1 }) + "%";
const money = (n: number | null) => (n == null ? "—" : eur(n));
const human = (s: string) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const tempo = (r: RigaAnalisi) =>
  r.sent_at && r.viewed_at && Date.parse(r.viewed_at) >= Date.parse(r.sent_at)
    ? (Date.parse(r.viewed_at) - Date.parse(r.sent_at)) / 3600000
    : null;
const box = "min-w-0 rounded-xl border bg-card p-4";
const select = "h-9 max-w-full rounded-lg border bg-background px-2 text-sm";
export default function AnalisiPreventivi() {
  const { effectiveCompany, user } = useAuth();
  const permissions = usePermissions();
  const company = effectiveCompany?.id;
  if (!company || !(permissions.canViewMargins || permissions.canViewCosts)) return null;
  return <Report key={company + ":" + user?.id} company={company} user={user?.id} />;
}

function Report({ company, user }: { company: string; user?: string }) {
  const t = useT();
  const [months, period] = useState(12),
    [sp, seller] = useState("tutti"),
    [approval, status] = useState("tutti");
  const rules = useRegolePrezzo(company);
  const { canViewMargins, canViewCosts } = usePermissions();
  const query = useQuery({
    queryKey: ["report-preventivi", company, user, months, canViewMargins, canViewCosts],
    queryFn: async () => {
      const today = new Date(),
        start = mesiPrima(today, months);
      const [rows, people, models] = await Promise.all([
        leggiPagine<RigaAnalisi>((from, to) =>
          supabase
            .from("quotes")
            .select(
              "id,source,quote_number,status,created_at,total,approval_status,salesperson_id,tipo_lavoro,template_id,viewed_at,sent_at,signed_at,refused_motivo,refused_reason,ai_close_probability_pct,discount_percent,commission_amount_snapshot,totale_costo_interno,margine_totale_percentuale",
            )
            .eq("company_id", company)
            .is("deleted_at", null)
            .gte("created_at", mesiPrima(today, months * 2))
            .lt("created_at", today.toISOString())
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to),
        ),
        supabase
          .from("salespeople")
          .select("id,first_name,last_name")
          .eq("company_id", company)
          .order("last_name"),
        supabase.from("quote_templates").select("id,name").eq("company_id", company),
      ]);
      if (people.error) throw people.error;
      return {
        rows: rows.map((r) =>
          canViewMargins ? r : { ...r, margine_totale_percentuale: null, commission_amount_snapshot: null },
        ),
        people: people.data ?? [],
        models: models.data ?? [],
        start,
        today,
      };
    },
  });
  const data = query.data;
  if (query.isError || rules.isError)
    return (
      <div role="alert" className={box}>
        {t("Errore nel caricamento dei dati")}{" "}
        <Button
          variant="outline"
          onClick={() => {
            void query.refetch();
            void rules.refetch();
          }}
        >
          {t("Riprova")}
        </Button>
      </div>
    );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold tracking-tight">{t("Analisi preventivi")}</h1>
        <div className="flex flex-wrap gap-2">
          <UniformSelect
            aria-label={t("Periodo")}
            className={select}
            value={months}
            onChange={(e) => period(+e.target.value)}
          >
            {[3, 6, 12, 24].map((n, i) => (
              <option key={n} value={n}>
                {t(["Ultimi 3 mesi", "Ultimi 6 mesi", "Ultimo anno", "Ultimi 2 anni"][i])}
              </option>
            ))}
          </UniformSelect>
          <UniformSelect
            aria-label={t("Commerciale")}
            className={select}
            value={sp}
            onChange={(e) => seller(e.target.value)}
          >
            <option value="tutti">{t("Tutti i commerciali")}</option>
            <option value="none">{t("Senza commerciale")}</option>
            {data?.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.first_name} {p.last_name}
              </option>
            ))}
          </UniformSelect>
          <UniformSelect
            aria-label={t("Stato approvazione")}
            className={select}
            value={approval}
            onChange={(e) => status(e.target.value)}
          >
            {Object.entries({
              tutti: "Stato approvazione",
              not_required: "Normali",
              pending: "In approvazione",
              approved: "Approvati",
              rejected: "Rifiutati",
              counter_proposed: "Contro-proposta",
            }).map(([v, l]) => (
              <option key={v} value={v}>
                {t(l)}
              </option>
            ))}
          </UniformSelect>
        </div>
      </div>
      {data && rules.data ? (
        <Dashboard
          key={[months, sp, approval, query.dataUpdatedAt].join("/")}
          showCosts={canViewCosts}
          showMargins={canViewMargins}
          rows={filtroRighe(data.rows, sp, approval)}
          start={data.start}
          end={data.today.toISOString()}
          people={
            new Map(data.people.map((p) => [p.id, [p.first_name, p.last_name].filter(Boolean).join(" ")]))
          }
          models={new Map(data.models.map((m) => [m.id, m.name]))}
          min={rules.data.margineMinimoPct}
          target={rules.data.margineObiettivoPct}
          filtro={
            sp +
            " / " +
            t(
              (
                {
                  tutti: "Tutti gli stati",
                  not_required: "Normali",
                  pending: "In approvazione",
                  approved: "Approvati",
                  rejected: "Rifiutati",
                  counter_proposed: "Contro-proposta",
                } as Record<string, string>
              )[approval],
            )
          }
        />
      ) : (
        <p role="status">{t("Caricamento…")}</p>
      )}
    </div>
  );
}

type Props = {
  showCosts: boolean;
  showMargins: boolean;
  rows: RigaAnalisi[];
  start: string;
  end: string;
  people: Map<string, string>;
  models: Map<string, string>;
  min: number;
  target: number;
  filtro: string;
};
export function Dashboard({
  showCosts,
  showMargins,
  rows,
  start,
  end,
  people,
  models,
  min,
  target,
  filtro,
}: Props) {
  const t = useT();
  const [group, change] = useState("tipo"),
    [limit, more] = useState(20);
  const [focus, choose] = useState<{ name: string; items: RigaAnalisi[] } | null>(null);
  const [current, previous] = useMemo(() => {
    const date = Date.parse(start);
    return [
      rows.filter((r) => Date.parse(r.created_at) >= date),
      rows.filter((r) => Date.parse(r.created_at) < date),
    ];
  }, [rows, start]);
  const stats = riepilogo(current),
    prev = riepilogo(previous);
  const active = focus?.items ?? current;
  const detail = (name: string, items: RigaAnalisi[]) => {
    choose({ name, items });
    more(20);
    requestAnimationFrame(() => document.getElementById("preventivi-dettaglio")?.focus());
  };
  const won = stats.won;
  const owner = (id: string | null) =>
    id ? people.get(id) || t("Commerciale") + " " + id.slice(0, 6) : t("Senza commerciale");
  const margins = (n: number | null) => (showMargins ? pct(n) : "");
  const labels: Record<string, string> = {
    not_required: "Normali",
    pending: "In approvazione",
    approved: "Approvati",
    rejected: "Rifiutati",
    counter_proposed: "Contro-proposta",
  };
  const missing = won.filter((r) => margine(r) == null);
  const byMonth = raggruppa(current, (r) => r.created_at.slice(0, 7)).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const max = Math.max(1, ...byMonth.map((g) => g.items.length));
  const assigned = current.filter((r) => r.salesperson_id),
    unassigned = current.filter((r) => !r.salesperson_id);
  const byGroup = raggruppa(
    group === "venditore" ? assigned : group === "motivo" ? current.filter(perse) : current,
    (r) =>
      group === "venditore"
        ? r.salesperson_id!
        : group === "modello"
          ? r.template_id || ""
          : group === "motivo"
            ? r.refused_motivo || r.refused_reason || ""
            : r.tipo_lavoro || preventivoDelModulo(r.source)?.nome || "",
  );
  const label = (key: string) =>
    !key
      ? t("Non specificato")
      : group === "venditore"
        ? people.get(key) || t("Commerciale") + " " + key.slice(0, 6)
        : group === "modello"
          ? models.get(key) || t("Modello") + " " + key.slice(0, 6)
          : human(key);
  const sent = current.filter((r) => r.sent_at),
    seen = current.filter((r) => r.viewed_at),
    signed = current.filter((r) => r.signed_at);
  const metric = (title: string, value: string, old: string, items: RigaAnalisi[]) => (
    <button
      type="button"
      className="min-w-0 rounded-xl border bg-card px-3 py-2 text-left hover:border-orange-400"
      onClick={() => detail(t(title), items)}
    >
      <span className="text-xs text-muted-foreground">{t(title)}</span>
      <strong className="my-0.5 block break-words text-base lg:text-lg tabular-nums">{value}</strong>
      <span className="text-xs text-muted-foreground">
        {t("Periodo precedente")} · {previous.length ? old : "—"}
      </span>
    </button>
  );
  const date = (v: string) => new Date(v).toLocaleDateString("it-IT");
  const context = [
    date(start) + " – " + date(end),
    (people.get(filtro.split(" / ")[0]) ??
      (filtro.startsWith("none") ? t("Senza commerciale") : t("Tutti i commerciali"))) +
      " · " +
      filtro.split(" / ")[1],
    t("Documenti registrati") + " · " + current.length,
    won.length + " " + t("Vinti") + " · " + eur(stats.total),
    showMargins
      ? t("Margine mediano") + " " + pct(stats.margin) + " (" + stats.coverage + "/" + won.length + ")"
      : "",
    t("Sconto medio") + " " + pct(stats.discount),
    ...raggruppa(won, (r) => r.tipo_lavoro || preventivoDelModulo(r.source)?.nome || "")
      .slice(0, 8)
      .map(
        (g) =>
          human(g.name || t("Non specificato")) +
          " · " +
          g.items.length +
          " · " +
          eur(g.total) +
          " · " +
          margins(g.margin),
      ),
  ].join("\n");
  const bands = [
    ["Sotto il minimo", "bg-red-600", won.filter((r) => margine(r) != null && margine(r)! < min)],
    [
      "Sotto obiettivo",
      "bg-amber-500",
      won.filter((r) => margine(r) != null && margine(r)! >= min && margine(r)! < target),
    ],
    ["Obiettivo raggiunto", "bg-emerald-600", won.filter((r) => margine(r) != null && margine(r)! >= target)],
    ["Dati incompleti", "bg-slate-400", missing],
  ] as const;
  const closing = won.flatMap((r) =>
    r.signed_at && Date.parse(r.signed_at) >= Date.parse(r.created_at)
      ? [(Date.parse(r.signed_at) - Date.parse(r.created_at)) / 86400000]
      : [],
  );
  const times = seen.map(tempo).filter((x): x is number => x != null && Number.isFinite(x));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {date(start)} – {date(end)} · {t("Data di creazione")} · {t("Documenti registrati")}{" "}
          {current.length} · {t("Vinti")} {won.length}
        </span>
        <SilvioPreventivi
          contesto={context}
          domande={["Quali tipi di lavoro rendono di più?", "Dove perdo più margine?", "Quali dati mancano?"]}
        >
          <Button variant="outline" onClick={() => detail(t("Vinti"), won)}>
            {t("Vinti")} · {won.length}
          </Button>
        </SilvioPreventivi>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 2xl:grid-cols-6">
        {metric("Preventivi", String(current.length), String(previous.length), current)}
        {metric("Valore vinto", eur(stats.total), eur(prev.total), won)}
        {metric(
          "Tasso conversione",
          pct(stats.conversion),
          pct(prev.conversion),
          current.filter((r) => vinte(r) || perse(r)),
        )}
        {metric("Valore medio", money(stats.average), money(prev.average), won)}
        {showMargins &&
          metric(
            "Margine mediano",
            pct(stats.margin),
            pct(prev.margin),
            won.filter((r) => margine(r) != null),
          )}
        {metric(
          "Sconto medio",
          pct(stats.discount),
          pct(prev.discount),
          won.filter((r) => r.discount_percent != null),
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("Conversione sulle offerte chiuse. Valore, margine e sconto sulle vinte.")}{" "}
        {showMargins && (
          <>
            {t("Margine")} · {stats.coverage}/{won.length}
          </>
        )}
      </p>
      {!current.length ? (
        <p className={box}>{t("Nessun risultato con i filtri attuali")}</p>
      ) : (
        <>
          {showMargins && missing.length > 0 && (
            <button
              className="flex w-full items-center justify-between rounded-lg border bg-muted/40 p-3 text-left text-sm"
              onClick={() => detail(t("Dati incompleti"), missing)}
            >
              {t("Margine da verificare")} · {missing.length}/{won.length}
              <ArrowRight size={16} />
            </button>
          )}
          <div className={showMargins ? "grid gap-3 lg:grid-cols-[1.4fr_1fr]" : "grid gap-3"}>
            <section className={box}>
              <h2 className="font-semibold">{t("Andamento mensile")}</h2>
              <p className="mb-3 text-xs text-muted-foreground">
                {t("Preventivi")} / {t("Vinti")} / {t("Persi")}
              </p>
              <div className="max-h-60 overflow-y-auto">
                {byMonth.map((g) => (
                  <button
                    key={g.name}
                    onClick={() => detail(g.name, g.items)}
                    className="flex w-full items-center gap-3 rounded py-2 text-xs tabular-nums hover:bg-muted"
                  >
                    <span>{g.name.split("-").reverse().join("/")}</span>
                    <span className="flex flex-1 overflow-hidden rounded-full bg-muted">
                      <span
                        className="flex h-2 bg-slate-300"
                        style={{ width: (100 * g.items.length) / max + "%" }}
                      >
                        <span
                          className="bg-teal-700"
                          style={{ width: (100 * g.won.length) / g.items.length + "%" }}
                        />
                        <span
                          className="bg-rose-400"
                          style={{ width: (100 * (g.closed - g.won.length)) / g.items.length + "%" }}
                        />
                      </span>
                    </span>
                    <span>
                      {g.items.length} / {g.won.length} / {g.closed - g.won.length}
                    </span>
                    <b className="hidden w-28 text-right sm:block">{eur(g.total)}</b>
                  </button>
                ))}
              </div>
            </section>
            {showMargins && (
              <section className={box}>
                <h2 className="font-semibold">{t("Margine")}</h2>
                <p className="mb-3 text-xs text-muted-foreground">
                  {t("Minimo")} {pct(min)} · {t("Obiettivo")} {pct(target)}
                </p>
                {bands.map(([name, color, items]) => (
                  <button
                    key={name}
                    onClick={() => detail(t(name), items)}
                    className="flex w-full items-center gap-2 rounded py-2 text-sm hover:bg-muted"
                  >
                    <span className={"size-2 rounded-full " + color} />
                    {t(name)}
                    <b className="ml-auto">{items.length}</b>
                    <ChevronRight size={14} />
                  </button>
                ))}
              </section>
            )}
          </div>
          <section className={box}>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["Inviati", sent],
                  ["Visualizzati", seen],
                  ["Vinti", won],
                  ["Firmati", signed],
                ] as const
              ).map(([title, items]) => (
                <button
                  key={title}
                  className="flex-1 rounded-lg bg-muted/50 p-2 text-sm hover:bg-muted"
                  onClick={() => detail(t(title), items)}
                >
                  {t(title)} <b>{items.length}</b>
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span>
                {t("Valore offerte")} · {eur(euroTot(sent))}
              </span>
              <span>
                {t("Eventi registrati")} · {t("Prima apertura")}{" "}
                {times.length
                  ? mediana(times)?.toLocaleString("it-IT", { maximumFractionDigits: 1 }) + " h"
                  : "—"}{" "}
                ({times.length})
              </span>
              <span>
                {t("Firma")} ·{" "}
                {closing.length
                  ? mediana(closing)?.toLocaleString("it-IT", { maximumFractionDigits: 1 }) +
                    " " +
                    t("giorni")
                  : "—"}{" "}
                ({closing.length})
              </span>
              <span>
                {t("Previsione ponderata")} · {stats.countForecast ? eur(stats.forecast) : "—"} (
                {stats.countForecast})
              </span>
            </div>
          </section>
          <section className={box}>
            <div className="mb-3 flex flex-wrap gap-2">
              {Object.entries({
                tipo: "Tipo lavoro",
                venditore: "Commerciale",
                modello: "Modello",
                motivo: "Motivo rifiuto",
              }).map(([key, title]) => (
                <Button
                  variant={group === key ? "secondary" : "ghost"}
                  aria-pressed={group === key}
                  size="sm"
                  key={key}
                  onClick={() => change(key)}
                >
                  {t(title)}
                </Button>
              ))}
            </div>
            {group === "venditore" && unassigned.length > 0 && (
              <button
                className="mb-2 text-sm underline"
                onClick={() => detail(t("Senza commerciale"), unassigned)}
              >
                {t("Senza commerciale")} · {unassigned.length}
              </button>
            )}
            <div className="max-h-80 overflow-auto">
              {byGroup.map((g) => (
                <button
                  key={g.name}
                  className="grid w-full grid-cols-2 items-center gap-2 border-t py-3 text-left text-xs hover:bg-muted/50 sm:grid-cols-4"
                  onClick={() => detail(label(g.name), g.items)}
                >
                  <b className="break-words text-sm">{label(g.name)}</b>
                  <span>
                    {g.items.length} ·{" "}
                    {group === "motivo"
                      ? money(euroTot(g.items))
                      : t("Vinti") + " " + g.won.length + " · " + pct(g.conversion)}
                  </span>
                  {group !== "motivo" && (
                    <>
                      <span>
                        {showMargins && (
                          <>
                            {t("Margine")} {pct(g.margin)} ·{" "}
                          </>
                        )}
                        {t("Sconto")} {pct(g.discount)}
                        {group === "venditore" && showMargins && (
                          <span className="block text-muted-foreground">
                            {t("Provv.")}{" "}
                            {g.won.some((r) => r.commission_amount_snapshot != null)
                              ? eur(g.won.reduce((s, r) => s + (r.commission_amount_snapshot ?? 0), 0))
                              : "—"}
                          </span>
                        )}
                      </span>
                      <b className="sm:text-right">{eur(g.total)}</b>
                    </>
                  )}
                </button>
              ))}
              {!byGroup.length && <p>{t("Nessun risultato con i filtri attuali")}</p>}
            </div>
          </section>
          <section className={box} id="preventivi-dettaglio" tabIndex={-1}>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-semibold">
                {focus?.name ?? t("Preventivi analizzati")} · {active.length}
              </h2>
              {focus && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    choose(null);
                    more(20);
                  }}
                >
                  {t("Tutti")}
                </Button>
              )}
            </div>
            {active.slice(0, limit).map((r) => (
              <Link
                className="grid grid-cols-2 items-center gap-2 border-t py-3 text-xs hover:bg-muted/50 lg:grid-cols-5"
                key={r.id}
                to={
                  preventivoDelModulo(r.source)?.href ??
                  (r.source?.startsWith("modulo:computo:")
                    ? "/azienda/marketing/preventivi/computo?bozza=" + encodeURIComponent(r.source.slice(15))
                    : "/azienda/marketing/preventivi/" + r.id)
                }
              >
                <span>
                  <b className="block text-sm">{r.quote_number}</b>
                  {human(r.tipo_lavoro || preventivoDelModulo(r.source)?.nome || t("Non specificato"))}
                </span>
                <span>
                  {human(r.status)} · {money(r.total)}
                </span>
                <span>
                  {showCosts && (
                    <>
                      {t("Costo")} {money(r.totale_costo_interno)}{" "}
                    </>
                  )}
                  {showMargins && (
                    <>
                      {t("Margine")} {pct(margine(r))}
                    </>
                  )}
                </span>
                <span>
                  {t("Sconto")} {pct(r.discount_percent)}{" "}
                  {showMargins && (
                    <>
                      {t("Provv.")} {money(r.commission_amount_snapshot)}
                    </>
                  )}
                </span>
                <span>
                  {owner(r.salesperson_id)} · {t(labels[r.approval_status ?? "not_required"] ?? "—")}
                </span>
              </Link>
            ))}
            {limit < active.length && (
              <Button variant="outline" onClick={() => more(limit + 50)}>
                {t("Mostra altri")} · {active.length - limit}
              </Button>
            )}
          </section>
        </>
      )}
    </>
  );
}
