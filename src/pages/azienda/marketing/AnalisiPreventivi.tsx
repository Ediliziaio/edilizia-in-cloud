import { conCostiDalleRighe } from "@/lib/preventivi/costiDaRighe";
import { preventivoDelModulo } from "@/lib/moduli/quoteBridge";
import { chiaveMotivo, conPerditeUfficio, euroTot, nomeMotivo } from "@/lib/preventivi/hubAnalisi";
import { useState, useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { ChartColumn, ChevronRight } from "lucide-react";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency as eur } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useRegolePrezzo } from "@/hooks/useRegolePrezzo";
import { SilvioPreventivi } from "@/components/marketing/preventivi/SilvioPreventivi";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useViewPreference } from "@/hooks/useViewPreference";
import { leggiMotiviPerdita, CHIAVE_MODULO } from "@/lib/preventivi/motivoPerdita";
import type { PreventivoTipo } from "@/components/marketing/preventivi/UnifiedPreventiviList";
import { eScaduto, mapClassicoStato, type UnifiedStato } from "@/lib/preventivi/statoUnificato";
import { cn } from "@/lib/utils";
import {
  leggiPagine,
  filtroRighe,
  mediana,
  mesiPrima,
  mesiDelPeriodo,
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
const box = "min-w-0 rounded-xl border bg-card p-3";
const select = "h-8 max-w-full rounded-lg border bg-background px-2 text-xs max-sm:min-w-0 max-sm:flex-1";
const fuoco = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const APPROVAZIONI: Record<string, string> = {
  not_required: "Normali",
  pending: "In approvazione",
  approved: "Approvati",
  rejected: "Rifiutati",
  counter_proposed: "Contro-proposta",
};
const GRUPPI: Record<string, string> = {
  tipo: "Tipo lavoro",
  venditore: "Commerciale",
  modello: "Modello",
  motivo: "Motivo della perdita",
};
const STATI: Record<UnifiedStato, [string, string]> = {
  bozza: ["Bozza", "bg-slate-400"],
  in_corso: ["In corso", "bg-blue-500"],
  vinto: ["Vinto", "bg-teal-600"],
  perso: ["Perso", "bg-orange-400"],
  altro: ["Altro", "bg-slate-300"],
};
const SCADUTO: [string, string] = ["Scaduto", "bg-sky-400"];
const nomeMese = (chiave: string, month: "short" | "long") =>
  new Date(chiave + "-15T12:00:00Z").toLocaleDateString("it-IT", { month });
const hrefPreventivo = (r: RigaAnalisi) =>
  preventivoDelModulo(r.source)?.href ??
  (r.source?.startsWith("modulo:fv:") ? "/azienda/marketing/fotovoltaico/" + r.source.slice(10) : null) ??
  (r.source?.startsWith("modulo:computo:")
    ? "/azienda/marketing/preventivi/computo?bozza=" + encodeURIComponent(r.source.slice(15))
    : "/azienda/marketing/preventivi/" + r.id);
export default function AnalisiPreventivi() {
  const { effectiveCompany, user } = useAuth();
  const permissions = usePermissions();
  const company = effectiveCompany?.id;
  if (!company || !(permissions.canViewMargins || permissions.canViewCosts)) return null;
  return <Report key={company + ":" + user?.id} company={company} user={user?.id} />;
}

function Report({ company, user }: { company: string; user?: string }) {
  const t = useT();
  const [months, period] = useViewPreference<number>("analisi-preventivi:mesi", 12, [3, 6, 12, 24]);
  const [spScelto, seller] = useViewPreference<string>("analisi-preventivi:commerciale", "tutti");
  const [approval, status] = useViewPreference<string>("analisi-preventivi:approvazione", "tutti", [
    "tutti",
    ...Object.keys(APPROVAZIONI),
  ]);
  const [gruppo, scegliGruppo] = useViewPreference<string>(
    "analisi-preventivi:gruppo",
    "tipo",
    Object.keys(GRUPPI),
  );
  const rules = useRegolePrezzo(company);
  const { canViewMargins, canViewCosts } = usePermissions();
  const query = useQuery({
    queryKey: ["report-preventivi", company, user, months, canViewMargins, canViewCosts],
    queryFn: async () => {
      const today = new Date(),
        start = mesiPrima(today, months);
      const [rows, people, models, persi, motivi] = await Promise.all([
        leggiPagine<RigaAnalisi>((from, to) =>
          supabase
            .from("quotes")
            .select(
              "id,source,quote_number,status,created_at,total,approval_status,salesperson_id,tipo_lavoro,template_id,viewed_at,sent_at,signed_at,refused_motivo,refused_reason,ai_close_probability_pct,discount_percent,subtotal,discount_amount,prezzo_manuale,commission_amount_snapshot,totale_costo_interno,margine_totale_percentuale",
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
        leggiPagine<{ id: string | null; tipo: string | null; numero: string | null; totale: number | null; created_at: string | null }>((from, to) =>
          supabase
            .from("v_preventivi_unificati")
            .select("id,tipo,numero,totale,created_at")
            .eq("company_id", company)
            .eq("stato_unificato", "perso")
            .neq("tipo", "classico")
            .neq("stato_raw", "scaduto")
            .gte("created_at", mesiPrima(today, months * 2))
            .lt("created_at", today.toISOString())
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to),
        ),
        leggiMotiviPerdita(company),
      ]);
      if (people.error) throw people.error;
      // La pagina la apre solo chi vede costi o margini. Il costo che manca in testata si somma dalle righe.
      const completi = await conCostiDalleRighe(supabase, company, rows);
      const perdite = conPerditeUfficio(
        completi,
        persi.map((p) => ({
          id: p.id!,
          source: "modulo:" + CHIAVE_MODULO[p.tipo as PreventivoTipo] + ":" + p.id,
          numero: p.numero ?? "—",
          totale: p.totale == null ? null : Number(p.totale),
          created_at: p.created_at!,
        })),
        motivi,
      );
      return {
        persiSenzaDocumento: perdite.senzaDocumento,
        rows: perdite.rows.map((r) =>
          canViewMargins ? r : { ...r, margine_totale_percentuale: null, commission_amount_snapshot: null },
        ),
        people: people.data ?? [],
        models: models.data ?? [],
        start,
        today,
      };
    },
    // Cambiando periodo restano i numeri di prima finché non arrivano i nuovi.
    placeholderData: (prima) => prima,
  });
  const data = query.data;
  // Un commerciale ricordato che non c'è più non deve svuotare la pagina.
  const sp =
    data && !["tutti", "none"].includes(spScelto) && !data.people.some((p) => p.id === spScelto)
      ? "tutti"
      : spScelto;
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
  const filtri = (
    <>
      <select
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
      </select>
      <select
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
      </select>
      <select
        aria-label={t("Stato approvazione")}
        className={select}
        value={approval}
        onChange={(e) => status(e.target.value)}
      >
        {Object.entries({ tutti: "Stato approvazione", ...APPROVAZIONI }).map(([v, l]) => (
          <option key={v} value={v}>
            {t(l)}
          </option>
        ))}
      </select>
    </>
  );
  return (
    <div className={cn("space-y-3", query.isPlaceholderData && "opacity-60")} aria-busy={query.isFetching}>
      {data && rules.data ? (
        <Dashboard
          filtri={filtri}
          gruppo={gruppo}
          onGruppo={scegliGruppo}
          showCosts={canViewCosts}
          showMargins={canViewMargins}
          rows={filtroRighe(data.rows, sp, approval)}
          persiSenzaDocumento={filtroRighe(data.persiSenzaDocumento, sp, approval)}
          start={data.start}
          end={data.today.toISOString()}
          people={
            new Map(data.people.map((p) => [p.id, [p.first_name, p.last_name].filter(Boolean).join(" ")]))
          }
          models={new Map(data.models.map((m) => [m.id, m.name]))}
          min={rules.data.margineMinimoPct}
          target={rules.data.margineObiettivoPct}
          filtro={
            sp + " / " + t(approval === "tutti" ? "Tutti gli stati" : APPROVAZIONI[approval])
          }
        />
      ) : (
        <>
          {/* Stesso posto di quando i numeri arrivano: niente salto. */}
          <Numeri voci={NUMERI.filter((nome) => canViewMargins || nome !== "Margine").map((nome) => ({ nome, valore: "" }))} inArrivo />
          <BarraElenco label={t("Filtri")}>{filtri}</BarraElenco>
          <p role="status" className="px-1 text-sm text-muted-foreground">{t("Caricamento…")}</p>
        </>
      )}
    </div>
  );
}

const NUMERI = ["Preventivi", "Valore vinto", "Conversione", "Valore medio", "Margine", "Sconto medio"];
type Numero = {
  nome: string;
  valore: string;
  nota?: string;
  /** Quanto è cambiato rispetto al periodo prima; `bene` manca quando salire o scendere non è né bene né male. */
  delta?: { su: boolean; testo: string; bene?: boolean } | null;
  onClick?: () => void;
};

/** I numeri in una fascia sola, come nelle altre pagine; toccati, aprono l'elenco dei preventivi contati. */
function Numeri({ voci, inArrivo, destra }: { voci: Numero[]; inArrivo?: boolean; destra?: ReactNode }) {
  const t = useT();
  const telefono = useIsMobile(640);
  const freccia = (v: Numero) => (v.delta ? (v.delta.su ? "▲ " : "▼ ") + v.delta.testo : "");
  if (telefono)
    return (
      <KpiMobili
        coda={destra}
        voci={voci.map((v) => ({
          label: [t(v.nome), freccia(v)].filter(Boolean).join(" "),
          valore: inArrivo ? "…" : v.valore,
          tono: "text-[color:var(--blu)]",
          onClick: v.onClick,
        }))}
      />
    );
  return (
    <OperationalSummary label={t("Riepilogo")} title={t("Riepilogo")} icon={ChartColumn} destra={destra}>
      {voci.map((v) => (
        <OperationalSummaryMetric
          key={v.nome}
          label={t(v.nome)}
          value={
            v.delta ? (
              <>
                {v.valore}{" "}
                <span
                  className={cn(
                    "text-[11px] font-semibold",
                    v.delta.bene == null ? "text-muted-foreground" : v.delta.bene ? "text-emerald-700" : "text-red-700",
                  )}
                >
                  {freccia(v)}
                </span>
              </>
            ) : (
              v.valore
            )
          }
          hint={v.nota}
          tone="blue"
          isLoading={inArrivo}
          onClick={v.onClick}
        />
      ))}
    </OperationalSummary>
  );
}

type Props = {
  filtri?: ReactNode;
  gruppo?: string;
  onGruppo?: (gruppo: string) => void;
  showCosts: boolean;
  showMargins: boolean;
  rows: RigaAnalisi[];
  /** Persi dei preventivatori mai mandati in firma: contano solo nei motivi. */
  persiSenzaDocumento?: RigaAnalisi[];
  start: string;
  end: string;
  people: Map<string, string>;
  models: Map<string, string>;
  min: number;
  target: number;
  filtro: string;
};
export function Dashboard({
  filtri,
  gruppo = "tipo",
  onGruppo,
  showCosts,
  showMargins,
  rows,
  persiSenzaDocumento = [],
  start,
  end,
  people,
  models,
  min,
  target,
  filtro,
}: Props) {
  const t = useT();
  const navigate = useNavigate();
  const [group, change] = useState(gruppo),
    [limit, more] = useState(50),
    [sopra, passa] = useState<string | null>(null);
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
  const detail = (name: string, items: RigaAnalisi[]) => {
    choose({ name, items });
    more(50);
  };
  const won = stats.won;
  const owner = (id: string | null) =>
    id ? people.get(id) || t("Commerciale") + " " + id.slice(0, 6) : t("Senza commerciale");
  // Stesso settore scritto in due modi («serramenti» e «Serramenti»): una riga sola.
  const tipo = (r: RigaAnalisi) => {
    const nome = r.tipo_lavoro || preventivoDelModulo(r.source)?.nome || "";
    return nome && human(nome);
  };
  const missing = won.filter((r) => margine(r) == null);

  const perMese = new Map(raggruppa(current, (r) => r.created_at.slice(0, 7)).map((g) => [g.name, g]));
  const mesi = mesiDelPeriodo(start, end);
  const passo = mesi.length <= 13 ? 1 : 3; // ogni quanti mesi scrivere il nome sotto
  const max = Math.max(1, ...Array.from(perMese.values(), (g) => g.items.length));
  const mese = sopra ? perMese.get(sopra) : undefined;
  const letto = sopra ? (mese ?? riepilogo([])) : stats;
  const lettoN = sopra ? (mese?.items.length ?? 0) : current.length;
  const lettoPersi = letto.closed - letto.won.length;

  const assigned = current.filter((r) => r.salesperson_id),
    unassigned = current.filter((r) => !r.salesperson_id);
  const byGroup = raggruppa(
    group === "venditore" ? assigned : group === "motivo" ? [...current.filter(perse), ...persiSenzaDocumento.filter((r) => Date.parse(r.created_at) >= Date.parse(start))] : current,
    (r) =>
      group === "venditore"
        ? r.salesperson_id!
        : group === "modello"
          ? r.template_id || ""
          : group === "motivo"
            ? chiaveMotivo(r)
            : tipo(r),
  );
  const motivo = group === "motivo";
  const valoreGruppo = (g: (typeof byGroup)[number]) => (motivo ? euroTot(g.items) : g.total);
  const maxGruppo = Math.max(1, ...byGroup.map(valoreGruppo));
  const label = (key: string) =>
    !key
      ? t("Non specificato")
      : group === "venditore"
        ? people.get(key) || t("Commerciale") + " " + key.slice(0, 6)
        : group === "modello"
          ? models.get(key) || t("Modello") + " " + key.slice(0, 6)
          : motivo && nomeMotivo(key) ? t(nomeMotivo(key)!) : human(key);

  const sent = current.filter((r) => r.sent_at),
    seen = current.filter((r) => r.viewed_at),
    signed = current.filter((r) => r.signed_at);
  const closing = won.flatMap((r) =>
    r.signed_at && Date.parse(r.signed_at) >= Date.parse(r.created_at)
      ? [(Date.parse(r.signed_at) - Date.parse(r.created_at)) / 86400000]
      : [],
  );
  const times = seen.map(tempo).filter((x): x is number => x != null && Number.isFinite(x));
  const uno = (n: number | null) => (n ?? 0).toLocaleString("it-IT", { maximumFractionDigits: 1 });

  // Il confronto si vede solo quando c'è davvero un periodo precedente da confrontare.
  const confronto = (ora: number | null, prima: number | null, punti: boolean) => {
    if (!previous.length || ora == null || prima == null || (!punti && !prima)) return null;
    const n = punti ? ora - prima : (100 * (ora - prima)) / prima;
    return Math.abs(n) < 0.05 ? null : { su: n > 0, testo: uno(Math.abs(n)) + (punti ? " pt" : "%") };
  };
  const metric = (
    title: string,
    value: string,
    hint: string,
    items: RigaAnalisi[],
    valori: [number | null, number | null, boolean],
    neutro = false,
  ): Numero => {
    const delta = confronto(...valori);
    return {
      nome: title,
      valore: value,
      nota: hint,
      delta: delta && { ...delta, bene: neutro ? undefined : delta.su },
      onClick: () => detail(t(title), items),
    };
  };
  const intero = (n: number | null) => (n == null ? "—" : eur(Math.round(n)).replace(",00", ""));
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
    ...raggruppa(won, tipo)
      .slice(0, 8)
      .map((g) =>
        [human(g.name || t("Non specificato")), g.items.length, eur(g.total), showMargins ? pct(g.margin) : ""]
          .filter((x) => x !== "")
          .join(" · "),
      ),
  ]
    .filter(Boolean)
    .join("\n");
  const bands = [
    ["Sotto il minimo", "bg-red-600", won.filter((r) => margine(r) != null && margine(r)! < min)],
    [
      "Sotto obiettivo",
      "bg-amber-500",
      won.filter((r) => margine(r) != null && margine(r)! >= min && margine(r)! < target),
    ],
    ["Obiettivo raggiunto", "bg-emerald-600", won.filter((r) => margine(r) != null && margine(r)! >= target)],
    ["Dati incompleti", "bg-slate-300", missing],
  ] as const;
  const passi = [
    ["Inviati", sent],
    ["Visualizzati", seen],
    ["Vinti", won],
    ["Firmati", signed],
  ] as const;
  const note = [
    times.length > 0 && t("Prima apertura") + " · " + uno(mediana(times)) + " h",
    closing.length > 0 && t("Firma") + " · " + uno(mediana(closing)) + " " + t("giorni"),
    sent.length > 0 && t("Valore offerte") + " · " + intero(euroTot(sent)),
    stats.countForecast > 0 && t("Previsione ponderata") + " · " + intero(stats.forecast),
  ].filter(Boolean);
  const cella = "whitespace-nowrap px-2 py-2 text-right tabular-nums";
  const testa = "px-2 py-1.5 font-medium";

  return (
    <>
      <Numeri
        voci={[
        metric(
          "Preventivi",
          String(current.length),
          [current.length - stats.closed - stats.scaduti + " " + t("Aperti").toLowerCase(), stats.scaduti && stats.scaduti + " " + t("Scaduti").toLowerCase()].filter(Boolean).join(" · "),
          current,
          [current.length, previous.length, false],
        ),
        metric(
          "Valore vinto",
          intero(stats.total),
          won.length + " " + t("Vinti").toLowerCase(),
          won,
          [stats.total, prev.total, false],
        ),
        metric(
          "Conversione",
          pct(stats.conversion),
          won.length + "/" + stats.closed + " " + t("Chiusi").toLowerCase() + (stats.scaduti ? " · " + t("senza contare gli scaduti") : ""),
          current.filter((r) => vinte(r) || perse(r)),
          [stats.conversion, prev.conversion, true],
        ),
        metric("Valore medio", intero(stats.average), t("Vinti"), won, [stats.average, prev.average, false]),
        ...(showMargins ? [metric(
            "Margine",
            pct(stats.margin),
            missing.length ? t("{n} da verificare", { n: missing.length }) : t("Vinti"),
            stats.coverage ? won.filter((r) => margine(r) != null) : missing,
            [stats.margin, prev.margin, true],
          )] : []),
        metric(
          "Sconto medio",
          pct(stats.discount),
          t("Vinti"),
          won.filter((r) => r.discount_percent != null),
          [stats.discount, prev.discount, true],
          true,
        ),
        ]}
        destra={
          <SilvioPreventivi
            contesto={context}
            domande={["Quali tipi di lavoro rendono di più?", "Dove perdo più margine?", "Quali dati mancano?"]}
          />
        }
      />
      <BarraElenco
        label={t("Filtri")}
        destra={
          <span className="flex min-h-8 items-center text-xs text-muted-foreground">
            {date(start)} – {date(end)} · {t("Data di creazione")}
            {previous.length > 0 && <> · ▲▼ {t("rispetto al periodo precedente")}</>}
          </span>
        }
      >
        {filtri}
      </BarraElenco>
      {!current.length ? (
        <p className={box}>{t("Nessun risultato con i filtri attuali")}</p>
      ) : (
        <>
          <div
            className={cn(
              "grid gap-3 md:grid-cols-2",
              showMargins ? "xl:grid-cols-[2fr_1fr_1fr]" : "xl:grid-cols-[2fr_1fr]",
            )}
          >
            <section className={cn(box, "flex flex-col md:col-span-2 xl:col-span-1")}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h2 className="text-sm font-semibold">{t("Andamento mensile")}</h2>
                <p className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
                  <b className="capitalize text-foreground">
                    {sopra ? nomeMese(sopra, "long") + " " + sopra.slice(0, 4) : t("Totale")}
                  </b>{" "}
                  · {lettoN} {t("Preventivi").toLowerCase()} · {intero(letto.total)}
                </p>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
                {(
                  [
                    ["Vinti", "bg-teal-600", letto.won.length],
                    ["Persi", "bg-orange-400", lettoPersi],
                    ["Scaduti", "bg-sky-400", letto.scaduti],
                    ["Aperti", "bg-slate-300", lettoN - letto.closed - letto.scaduti],
                  ] as const
                ).map(([nome, colore, n]) => (
                  <span key={nome} className="flex items-center gap-1 tabular-nums">
                    <span className={cn("size-2 rounded-sm", colore)} />
                    {t(nome)} {n}
                  </span>
                ))}
              </div>
              <div
                className="mt-2 flex h-36 min-h-36 flex-1 items-stretch gap-0.5"
                onMouseLeave={() => passa(null)}
              >
                {mesi.map((m, i) => {
                  const g = perMese.get(m);
                  const n = g?.items.length ?? 0;
                  const persi = g ? g.closed - g.won.length : 0;
                  const mostraNome = i % passo === 0;
                  return (
                    <button
                      key={m}
                      type="button"
                      disabled={!g}
                      aria-label={
                        nomeMese(m, "long") +
                        " " +
                        m.slice(0, 4) +
                        " · " +
                        [
                          t("Preventivi") + " " + n,
                          t("Vinti") + " " + (g?.won.length ?? 0),
                          t("Persi") + " " + persi,
                          t("Scaduti") + " " + (g?.scaduti ?? 0),
                          eur(g?.total ?? 0),
                        ].join(" · ")
                      }
                      onMouseEnter={() => passa(m)}
                      onFocus={() => passa(m)}
                      onBlur={() => passa(null)}
                      onClick={() => g && detail(nomeMese(m, "long") + " " + m.slice(0, 4), g.items)}
                      className={cn(
                        "flex min-w-0 flex-1 flex-col items-center rounded-md px-0.5 enabled:hover:bg-muted/60",
                        fuoco,
                      )}
                    >
                      <span className="flex w-full min-h-0 flex-1 flex-col items-center justify-end border-b">
                        {n > 0 && mesi.length <= 13 && (
                          <span className="text-[10px] tabular-nums text-muted-foreground">{n}</span>
                        )}
                        {g && (
                          <span
                            className="flex w-full max-w-6 flex-col gap-0.5 overflow-hidden rounded-t"
                            style={{ height: (82 * n) / max + "%" }}
                          >
                            {(
                              [
                                ["bg-slate-300", n - g.closed - g.scaduti],
                                ["bg-sky-400", g.scaduti],
                                ["bg-orange-400", persi],
                                ["bg-teal-600", g.won.length],
                              ] as const
                            ).map(
                              ([colore, parte]) =>
                                parte > 0 && (
                                  <span key={colore} className={cn("w-full", colore)} style={{ flex: parte }} />
                                ),
                            )}
                          </span>
                        )}
                      </span>
                      <span className="h-7 whitespace-nowrap pt-0.5 text-center text-[10px] leading-3 text-muted-foreground">
                        {mostraNome && nomeMese(m, "short")}
                        {mostraNome && m.slice(0, 4) !== mesi[i - passo]?.slice(0, 4) && (
                          <span className="block">’{m.slice(2, 4)}</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
            {showMargins && (
              <section className={box}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <h2 className="text-sm font-semibold">{t("Margine")}</h2>
                  <p className="text-[11px] text-muted-foreground">
                    {t("Minimo")} {pct(min)} · {t("Obiettivo")} {pct(target)}
                  </p>
                </div>
                <div className="my-2.5 flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                  {bands.map(
                    ([name, color, items]) =>
                      items.length > 0 && <span key={name} className={color} style={{ flex: items.length }} />,
                  )}
                </div>
                {bands.map(([name, color, items]) => (
                  <button
                    key={name}
                    type="button"
                    disabled={!items.length}
                    onClick={() => detail(t(name), items)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded px-1 py-1.5 text-left text-xs enabled:hover:bg-muted disabled:text-muted-foreground",
                      fuoco,
                    )}
                  >
                    <span className={"size-2 shrink-0 rounded-full " + color} />
                    <span className="min-w-0 truncate">{t(name)}</span>
                    <b className="ml-auto tabular-nums">{items.length}</b>
                    <ChevronRight size={13} className={items.length ? "" : "invisible"} />
                  </button>
                ))}
              </section>
            )}
            <section className={box}>
              <h2 className="mb-2 text-sm font-semibold">{t("Percorso")}</h2>
              {passi.map(([title, items]) => (
                <button
                  key={title}
                  type="button"
                  disabled={!items.length}
                  onClick={() => detail(t(title), items)}
                  className={cn(
                    "block w-full rounded px-1 py-1 text-left text-xs enabled:hover:bg-muted disabled:text-muted-foreground",
                    fuoco,
                  )}
                >
                  <span className="flex justify-between gap-2">
                    <span className="truncate">{t(title)}</span>
                    <b className="tabular-nums">{items.length}</b>
                  </span>
                  <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted">
                    <span
                      className="block h-full rounded-full bg-eic-navy-deep"
                      style={{ width: (100 * items.length) / current.length + "%" }}
                    />
                  </span>
                </button>
              ))}
              {note.length > 0 && (
                <p className="mt-2 border-t px-1 pt-2 text-[11px] leading-4 text-muted-foreground">
                  {note.map((riga) => (
                    <span key={String(riga)} className="block">
                      {riga}
                    </span>
                  ))}
                </p>
              )}
            </section>
          </div>
          <section className={box}>
            <div className="mb-1 flex flex-wrap items-center gap-1">
              {Object.entries(GRUPPI).map(([key, title]) => (
                <Button
                  variant="ghost"
                  aria-pressed={group === key}
                  size="sm"
                  key={key}
                  className={cn(
                    "h-8 px-2.5 text-xs",
                    group === key && "bg-orange-50 font-semibold text-orange-800 hover:bg-orange-100",
                  )}
                  onClick={() => {
                    change(key);
                    onGruppo?.(key);
                  }}
                >
                  {t(title)}
                </Button>
              ))}
              {group === "venditore" && unassigned.length > 0 && (
                <button
                  type="button"
                  className="ml-auto text-xs text-muted-foreground underline"
                  onClick={() => detail(t("Senza commerciale"), unassigned)}
                >
                  {t("Senza commerciale")} · {unassigned.length}
                </button>
              )}
            </div>
            {byGroup.length ? (
              <div className="max-h-96 overflow-auto">
                <table className="w-full text-xs">
                  <thead className="text-left text-[11px] text-muted-foreground">
                    <tr>
                      <th className={testa}>{t(GRUPPI[group])}</th>
                      <th className={cn(testa, "text-right")}>
                        {t(motivo ? "Persi" : "Preventivi")}
                      </th>
                      {!motivo && (
                        <>
                          <th className={cn(testa, "text-right")}>{t("Vinti")}</th>
                          <th className={cn(testa, "text-right")}>{t("Conversione")}</th>
                          {showMargins && (
                            <th className={cn(testa, "text-right")}>{t("Margine")}</th>
                          )}
                          <th className={cn(testa, "text-right")}>{t("Sconto")}</th>
                          {group === "venditore" && showMargins && (
                            <th className={cn(testa, "text-right")}>{t("Provv.")}</th>
                          )}
                        </>
                      )}
                      <th className={cn(testa, "text-right sm:w-[30%]")}>{t(motivo ? "Valore" : "Valore vinto")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byGroup.map((g) => (
                      <tr
                        key={g.name}
                        className="cursor-pointer border-t hover:bg-muted/50"
                        onClick={() => detail(label(g.name), g.items)}
                      >
                        <td className="px-2 py-2">
                          <button type="button" className={cn("rounded text-left font-semibold", fuoco)}>
                            {label(g.name)}
                          </button>
                        </td>
                        <td className={cella}>{g.items.length}</td>
                        {!motivo && (
                          <>
                            <td className={cella}>{g.won.length}</td>
                            <td className={cella}>{pct(g.conversion)}</td>
                            {showMargins && <td className={cella}>{pct(g.margin)}</td>}
                            <td className={cella}>{pct(g.discount)}</td>
                            {group === "venditore" && showMargins && (
                              <td className={cella}>
                                {g.won.some((r) => r.commission_amount_snapshot != null)
                                  ? eur(g.won.reduce((s, r) => s + (r.commission_amount_snapshot ?? 0), 0))
                                  : "—"}
                              </td>
                            )}
                          </>
                        )}
                        <td className="px-2 py-2">
                          <span className="flex items-center justify-end gap-2">
                            <span className="hidden h-1.5 flex-1 overflow-hidden rounded-full bg-muted sm:block">
                              <span
                                className={cn("block h-full rounded-full", motivo ? "bg-orange-400" : "bg-teal-600")}
                                style={{ width: (100 * valoreGruppo(g)) / maxGruppo + "%" }}
                              />
                            </span>
                            <b className="whitespace-nowrap text-right tabular-nums sm:w-28">
                              {eur(valoreGruppo(g))}
                            </b>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-2 py-3 text-xs text-muted-foreground">
                {t("Nessun risultato con i filtri attuali")}
              </p>
            )}
          </section>
        </>
      )}
      <Dialog open={!!focus} onOpenChange={(aperto) => !aperto && choose(null)}>
        <DialogContent className="flex flex-col gap-3 overflow-hidden p-4 sm:max-w-4xl">
          <DialogHeader className="pr-8 text-left">
            <DialogTitle className="text-base first-letter:uppercase">{focus?.name}</DialogTitle>
            <DialogDescription className="text-xs">
              {t("{n} preventivi", { n: focus?.items.length ?? 0 })} · {eur(euroTot(focus?.items ?? []))}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-auto">
            {focus && focus.items.length === 0 && (
              <p className="py-3 text-xs text-muted-foreground">{t("Nessun risultato con i filtri attuali")}</p>
            )}
            {focus && focus.items.length > 0 && (
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-background text-left text-[11px] text-muted-foreground">
                  <tr>
                    <th className={testa}>{t("Numero")}</th>
                    <th className={testa}>{t("Stato")}</th>
                    <th className={testa}>{t("Commerciale")}</th>
                    {showCosts && <th className={cn(testa, "text-right")}>{t("Costo")}</th>}
                    {showMargins && (
                      <th className={cn(testa, "text-right")}>{t("Margine")}</th>
                    )}
                    <th className={cn(testa, "text-right")}>{t("Sconto")}</th>
                    {showMargins && (
                      <th className={cn(testa, "text-right")}>{t("Provv.")}</th>
                    )}
                    <th className={cn(testa, "text-right")}>{t("Totale")}</th>
                  </tr>
                </thead>
                <tbody>
                  {focus.items.slice(0, limit).map((r) => {
                    const [stato, colore] = eScaduto(r.status) ? SCADUTO : STATI[mapClassicoStato(r.status)];
                    const approvazione = APPROVAZIONI[r.approval_status ?? "not_required"];
                    const etichetta = (
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <span className={cn("size-2 rounded-full", colore)} />
                        {t(stato)}
                      </span>
                    );
                    return (
                      <tr
                        key={r.id}
                        className="cursor-pointer border-t hover:bg-muted/50"
                        onClick={() => navigate(hrefPreventivo(r))}
                      >
                        <td className="px-2 py-2">
                          <Link
                            to={hrefPreventivo(r)}
                            onClick={(e) => e.stopPropagation()}
                            className={cn("rounded font-semibold hover:underline", fuoco)}
                          >
                            {r.quote_number}
                          </Link>
                          <span className="block text-[11px] text-muted-foreground">
                            {human(tipo(r) || t("Non specificato"))}
                          </span>
                        </td>
                        <td className="px-2 py-2">
                          {etichetta}
                          {r.approval_status && r.approval_status !== "not_required" && (
                            <span className="block text-[11px] text-muted-foreground">
                              {approvazione ? t(approvazione) : "—"}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2">{owner(r.salesperson_id)}</td>
                        {showCosts && <td className={cella}>{money(r.totale_costo_interno)}</td>}
                        {showMargins && <td className={cella}>{pct(margine(r))}</td>}
                        <td className={cella}>{pct(r.discount_percent)}</td>
                        {showMargins && <td className={cella}>{money(r.commission_amount_snapshot)}</td>}
                        <td className="whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums">
                          {money(r.total)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {focus && limit < focus.items.length && (
              <Button variant="outline" size="sm" className="mt-2" onClick={() => more(limit + 100)}>
                {t("Mostra altri")} · {focus.items.length - limit}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
