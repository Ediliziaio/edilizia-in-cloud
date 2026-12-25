import { Dato } from "@/components/shared/FasciaNumeri";
import { TITOLO_CONTRATTO_MENO_COSTI } from "@/lib/orders/baseMargine";
import { SimulaLavorazione } from "../SimulaLavorazione";
/**
 * Tab Commesse — marginalità per cantiere/commessa.
 *
 * Mostra:
 *  • KPI aggregati (numero, preventivo, margine, commesse in perdita)
 *  • Tabella commesse con: preventivo | consuntivo | %avanz | margine corrente
 *    | proiezione finale (margine atteso a chiusura) | semaforo
 *  • Filtro per stato (tutti / in corso / completate)
 */

import { scenarioCantiere } from "@/lib/controlloGestione/scenarioCantiere";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import { Risposta } from "@/components/controllo-gestione/ui/Risposta";
import { ErrorBlock } from "@/components/controllo-gestione/ui/ErrorBlock";
import { EmptyState } from "@/components/controllo-gestione/ui/EmptyState";
import {
  useMarginalitaCommesse, type Semaforo, type CommessaRiga,
} from "@/hooks/controlloGestione/useMarginalitaCommesse";
import { useCompanyStructure } from "@/hooks/controlloGestione/useCompanyStructure";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatCurrencyCompact, formatDate } from "@/lib/formatters";
import { percIt } from "@/lib/controlloGestione/formatoCG";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { AlertTriangle, Timer } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { ExportButton } from "@/components/controllo-gestione/ui/ExportButton";
import { exportXlsx } from "@/lib/controlloGestione/exportXlsx";
import {
  mesiApertura, margineAlMese, mesiSostenibili, mesiRitardo, costoRitardo, fmtMesi,
} from "@/lib/controlloGestione/tempoCommessa";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { Card, CardContent, CardHeader, CardTitle, StrisciaNumeri, TABELLA, ToggleGroup, ToggleGroupItem } from "@/components/controllo-gestione/ui/stile";
import { useSpesaInterne } from "@/hooks/useCommessaInterna";
import { usePermissions } from "@/hooks/usePermissions";

interface Props {
  anno: number;
}

const SEMAFORO_COLORS: Record<Semaforo, string> = {
  verde:  "bg-emerald-500",
  giallo: "bg-orange-500",
  rosso:  "bg-red-500",
  grigio: "bg-muted-foreground/40",
};

/** Giorno/mese/anno in cifre: nella tabella il periodo sta su una riga. */
const dataCorta = (d: string) =>
  new Date(d).toLocaleDateString(intlCampo(), { day: "2-digit", month: "2-digit", year: "2-digit" });

const SEMAFORO_BG: Record<Semaforo, string> = {
  verde:  "border-0 px-0 text-foreground",
  giallo: "border-0 px-0 text-foreground",
  rosso:  "border-0 px-0 text-foreground",
  grigio: "border-0 px-0 text-muted-foreground",
};

const SEMAFORO_LABEL: Record<Semaforo, string> = {
  verde:  "Marginalità ≥ 15%",
  giallo: "Marginalità 0–15%",
  rosso:  "In perdita",
  grigio: "Non valutabile",
};

const FILTRI = ["all", "in_corso", "completato", "assistenza"] as const;
const ORDINI = ["preventivo", "manodopera", "perdita"] as const;

export function TabCommesse({ anno }: Props) {
  const t = useT();
  // Filtro e ordine stanno nell'indirizzo: aprendo una commessa e tornando indietro si ritrovano.
  const [parametri, setParametri] = useSearchParams();
  const filter = FILTRI.find((x) => x === parametri.get("stato")) ?? "all";
  const sortBy = ORDINI.find((x) => x === parametri.get("ordina")) ?? "preventivo";
  const scrivi = (chiave: string, valore: string, base: string) => setParametri((prima) => {
    const q = new URLSearchParams(prima);
    if (valore === base) q.delete(chiave); else q.set(chiave, valore);
    return q;
  }, { replace: true });
  const setFilter = (v: (typeof FILTRI)[number]) => scrivi("stato", v, "all");
  const setSortBy = (v: (typeof ORDINI)[number]) => scrivi("ordina", v, "preventivo");
  // Mobile: numeri senza spiegazioni, filtro di stato e una riga per cantiere
  // (nome, cliente, margine a fine lavori). Ordinamento, semaforo riassunto,
  // formula ed esportazione restano al desktop.
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const statusFilter = filter === "all" ? null : filter;
  const q = useMarginalitaCommesse(anno, statusFilter);
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;

  // I lavori per sé non hanno un ricavo: una riga sola, fuori dai numeri qui sotto.
  const { canViewCosts } = usePermissions();
  const interne = useSpesaInterne(anno, !!canViewCosts);

  // Formula condivisa con il dettaglio commessa. I costi legati a un ordine e
  // gli operai già imputati restano costi diretti: qui entra solo la struttura.
  const structure = useCompanyStructure();

  // Consegna promessa per commessa: la RPC non la espone, la leggiamo a parte
  // (una query leggera) per calcolare il costo del ritardo. La data-ancora
  // "oggi" viaggia col risultato: il react-compiler vieta new Date() nel render.
  const promesseQuery = useQuery({
    queryKey: ["cg", "commesse-promesse", companyId],
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      // A pagine da mille: PostgREST non ne dà di più per richiesta, e con
      // .limit(2000) le commesse oltre la millesima perdevano il costo del ritardo.
      const righe: { id: string; expected_date: string }[] = [];
      for (let da = 0; ; da += 1000) {
        const { data, error } = await supabase
          .from("orders")
          .select("id, expected_date")
          .eq("company_id", companyId!)
          .not("expected_date", "is", null)
          .order("id")
          .range(da, da + 999);
        if (error) throw error;
        righe.push(...((data ?? []) as { id: string; expected_date: string }[]));
        if (!data || data.length < 1000) break;
      }
      return {
        perId: new Map(righe.map((o) => [o.id, o.expected_date])),
        oggi: new Date().toLocaleDateString("en-CA"),
      };
    },
  });
  const promesse = promesseQuery.data?.perId;
  const oggi = promesseQuery.data?.oggi ?? "";

  // Quota di struttura per cantiere (definizione del controllo di gestione:
  // struttura NON-manodopera ÷ cantieri paralleli): fissi aziendali senza
  // gli stipendi, più i soli stipendi di chi NON viene imputato ai cantieri.
  // Null (mai zero finto) finché mancano i fissi.
  const strutturaNonManodopera = structure.data?.monthlyStructure ?? null;
  const quotaStruttura = structure.data?.monthlyPerActiveOrder ?? null;
  const cantieriAttiviStruttura = structure.data?.activeOrders ?? 0;

  const counts = useMemo(() => {
    if (!q.data) return null;
    const bySem: Record<Semaforo, number> = { verde: 0, giallo: 0, rosso: 0, grigio: 0 };
    let senzaDati = 0;
    q.data.righe.forEach((r) => {
      bySem[r.semaforo] = (bySem[r.semaforo] ?? 0) + 1;
      if (r.semaforo === "grigio" && !r.dati_economici_completi) senzaDati++;
    });
    // «Non valutabile» = senza costi o preventivo, oppure ancora sotto il 20% di avanzamento.
    return { ...bySem, senzaDati, troppoPresto: bySem.grigio - senzaDati };
  }, [q.data]);

  // Manodopera aggregata: soldi (€), tempo (ore) e incidenza sui costi diretti.
  const labor = useMemo(() => {
    if (!q.data) return null;
    let costo = 0, ore = 0, consuntivo = 0;
    q.data.righe.forEach((r) => {
      costo += r.costo_manodopera ?? 0;
      ore += r.ore_manodopera ?? 0;
      consuntivo += r.consuntivo ?? 0;
    });
    return { costo, ore, incidenza: consuntivo > 0 ? (costo / consuntivo) * 100 : null };
  }, [q.data]);

  // Ordine tabella: default per valore contratto, oppure per incidenza manodopera
  // (dove la manodopera pesa di più sul costo della commessa).
  const righeSorted = useMemo(() => {
    if (!q.data) return [];
    const arr = [...q.data.righe];
    if (sortBy === "perdita") {
      // Prima le commesse in perdita, dalla perdita più grande.
      const chiave = (r: CommessaRiga) => (r.margine_atteso !== null && r.margine_atteso < 0 ? r.margine_atteso : Infinity);
      arr.sort((a, b) => chiave(a) - chiave(b));
    } else if (sortBy === "manodopera") {
      const incid = (r: CommessaRiga) => (r.consuntivo > 0 ? (r.costo_manodopera ?? 0) / r.consuntivo : 0);
      arr.sort((a, b) => incid(b) - incid(a) || (b.costo_manodopera ?? 0) - (a.costo_manodopera ?? 0));
    }
    return arr;
  }, [q.data, sortBy]);

  if (q.isLoading) {
    return <Skeleton className="h-96 w-full rounded-xl" />;
  }
  if (q.isError) return <ErrorBlock onRetry={() => q.refetch()} />;
  if (!q.data) return null;

  const { kpi } = q.data;
  const righe = righeSorted;
  const peggiori = righe.filter((r) => r.margine_atteso !== null && r.margine_atteso < 0)
    .sort((a, b) => (a.margine_atteso ?? 0) - (b.margine_atteso ?? 0)).slice(0, 3);
  const tutteDaValutare = righe.length > 0 && counts?.grigio === righe.length;

  return (
    <TooltipProvider delayDuration={150}>
    <div className="space-y-4">
      {righe.length > 0 && (
        <Risposta
          tono={kpi.n_in_perdita > 0 ? "male" : tutteDaValutare ? "manca" : "bene"}
          frase={kpi.n_in_perdita > 0
            ? kpi.n_in_perdita === 1 ? t("Un cantiere su {tot} finirà in perdita, di questo passo.", { tot: righe.length }) : t("{n} cantieri su {tot} finiranno in perdita, di questo passo.", { n: kpi.n_in_perdita, tot: righe.length })
            : tutteDaValutare ? t("Non si può ancora dire: mancano i costi o i lavori sono appena iniziati.")
            : t("Nessuno: non ci sono cantieri previsti in perdita.")}
          perche={peggiori.length > 0 && <>{t("I peggiori:")}{" "}
            {peggiori.map((r, i) => <span key={r.id}>{i > 0 && " · "}<Link to={`/azienda/ordini/${r.id}`} className="font-medium text-foreground underline underline-offset-2">{r.description || r.order_code}</Link> {formatCurrencyCompact(r.margine_atteso ?? 0)}</span>)}
          </>}
        />
      )}
      {/* KPI bar */}
      <p className="text-xs text-muted-foreground">
        {t("{n} commesse aperte nel {anno}", { n: kpi.n_anno ?? kpi.n_commesse, anno })}
        {(kpi.n_pregresso ?? 0) > 0 && <>{" "}{t("+ {n} degli anni prima ancora da chiudere", { n: kpi.n_pregresso ?? 0 })}</>}.{" "}{t("Clicca una riga per aprirla.")}
      </p>
      <StrisciaNumeri>
        <KPIMini
          label={t("Commesse")}
          value={String(kpi.n_commesse)}
          sub={t("{inCorso} in lavorazione · {finite} finite · {assistenza} in assistenza", { inCorso: kpi.n_in_corso, finite: kpi.n_completate, assistenza: kpi.n_assistenza ?? 0 })}
        />
        <KPIMini
          label={t("Preventivato")}
          value={formatCurrency(kpi.preventivo_totale)}
          sub={t("Contratti più varianti approvate, senza IVA")}
        />
        <KPIMini
          label={t("Costi sostenuti")}
          value={formatCurrency(kpi.consuntivo_totale)}
          sub={t("Costi diretti delle commesse valutabili")}
        />
        <KPIMini
          label={t("Manodopera")}
          value={labor ? formatCurrency(labor.costo) : "—"}
          sub={
            labor
              ? `${t("{n} ore", { n: labor.ore.toLocaleString(intlCampo()) })}${labor.incidenza !== null ? ` · ${t("{valore} dei costi", { valore: percIt(labor.incidenza, 0) })}` : ""}`
              : "—"
          }
        />
        <KPIMini
          label={t("Margine atteso a fine lavori")}
          value={(kpi.preventivo_con_margine_atteso ?? kpi.preventivo_valutabile) > 0 ? formatCurrency(kpi.margine_atteso_totale) : "—"}
          sub={
            (kpi.preventivo_con_margine_atteso ?? kpi.preventivo_valutabile) > 0
              ? t("{valore} sulle commesse valutabili", { valore: percIt((kpi.margine_atteso_totale / (kpi.preventivo_con_margine_atteso ?? kpi.preventivo_valutabile)) * 100) })
              : t("Costi da completare")
          }
        />
        <KPIMini
          label={t("Stimate in perdita")}
          value={String(kpi.n_in_perdita)}
          sub={kpi.n_in_perdita > 0 ? t("A fine lavori i costi supereranno il preventivo") : t("Nessuna commessa in perdita")}
          onClick={kpi.n_in_perdita > 0 ? () => setSortBy("perdita") : undefined}
        />
        <KPIMini
          label={t("Non valutabili")}
          value={String(counts?.grigio ?? 0)}
          sub={counts && counts.grigio > 0
            ? t("{senzaDati} senza costi o preventivo · {troppoPresto} sotto il 20% di avanzamento", { senzaDati: counts.senzaDati, troppoPresto: counts.troppoPresto })
            : t("Tutte valutabili")}
        />
        {isMobile ? null : quotaStruttura !== null ? (
          <KPIMini
            label={t("Quota struttura")}
            value={t("{importo}/mese", { importo: formatCurrency(quotaStruttura) })}
            sub={t("{importo} struttura ÷ {n} cantieri attivi", { importo: formatCurrency(strutturaNonManodopera ?? 0), n: cantieriAttiviStruttura })}
          />
        ) : (
          <Dato nome={t("Quota struttura")} valore="—" nota={structure.isError ? t("Dati struttura non disponibili")
            : cantieriAttiviStruttura <= 0 ? t("Nessun cantiere in corso")
            : <Link to="/azienda/costi" className="font-medium text-primary hover:underline">{t("Inserisci i costi fissi →")}</Link>} />
        )}
      </StrisciaNumeri>

      {!!interne.data?.quante && (
        <p className="flex flex-wrap items-center justify-between gap-x-3 rounded-xl border bg-card px-4 py-2 text-sm">
          <span>{t("Commesse interne")} <span className="text-muted-foreground">({interne.data.quante}) · {t("lavori per te, fuori da preventivato e margini")}</span></span>
          <span className="font-semibold tabular-nums">{formatCurrency(interne.data.speso)}</span>
        </p>
      )}

      {/* Filtro stato + ordinamento + semaforo summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <ToggleGroup
            type="single"
            value={filter}
            onValueChange={(v) => v && setFilter(v as typeof filter)}
          >
            <ToggleGroupItem value="all" variant="outline" size="sm" className="tap-compact">{t("Tutte")}</ToggleGroupItem>
            <ToggleGroupItem value="in_corso" variant="outline" size="sm" className="tap-compact">{t("Da completare")}</ToggleGroupItem>
            <ToggleGroupItem value="assistenza" variant="outline" size="sm">{t("Assistenza")}</ToggleGroupItem>
            <ToggleGroupItem value="completato" variant="outline" size="sm" className="tap-compact">{t("Completate")}</ToggleGroupItem>
          </ToggleGroup>
          <div className="flex items-center gap-1.5 max-sm:hidden">
            <span className="text-xs text-muted-foreground">{t("Ordina:")}</span>
            <ToggleGroup
              type="single"
              value={sortBy}
              onValueChange={(v) => v && setSortBy(v as typeof sortBy)}
            >
              <ToggleGroupItem value="preventivo" variant="outline" size="sm">{t("Valore")}</ToggleGroupItem>
              <ToggleGroupItem value="manodopera" variant="outline" size="sm">{t("Incidenza manodopera")}</ToggleGroupItem>
              <ToggleGroupItem value="perdita" variant="outline" size="sm">{t("Prima le perdite")}</ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>

        {counts && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs max-sm:hidden">
            {(Object.keys(SEMAFORO_LABEL) as Semaforo[]).map((s) => (
              counts[s] > 0 && (
                <Badge key={s} variant="outline" className={cn("text-[11px]", SEMAFORO_BG[s])}>
                  <span className={cn("mr-1.5 inline-block h-1.5 w-1.5 rounded-full", SEMAFORO_COLORS[s])} />
                  {t(SEMAFORO_LABEL[s])}: {counts[s]}
                </Badge>
              )
            ))}
          </div>
        )}
      </div>

      {isMobile && righe.length > 0 && (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {righe.map((r) => (
            <li key={r.id}>
              <Link to={`/azienda/ordini/${r.id}`} className="flex items-center gap-2.5 py-2 pl-0 pr-3 active:bg-muted/40">
              <span className={cn("ml-3 block h-2 w-2 shrink-0 rounded-full", SEMAFORO_COLORS[r.semaforo])} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium leading-tight">{r.description || r.order_code}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {r.cliente ?? "—"} · {percIt(r.pct_avanzamento * 100, 0)}
                </p>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <p className={cn(
                  "text-[13px] font-semibold leading-tight",
                  r.margine_atteso !== null && r.margine_atteso < 0 && "text-red-700 dark:text-red-400",
                )}>
                  {r.margine_atteso !== null ? formatCurrencyCompact(r.margine_atteso) : "—"}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {r.margine_atteso_perc !== null ? percIt(r.margine_atteso_perc, 0) : t("non valutabile")}
                </p>
              </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {/* Tabella commesse */}
      <Card className={cn("rounded-xl", isMobile && righe.length > 0 && "hidden")}>
        <CardHeader className="flex flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle>{t("Marginalità per cantiere")}</CardTitle>
            <p className="text-xs text-muted-foreground">
              {t("Margine a fine lavori = preventivo − costi ÷ avanzamento, dal 20% di avanzamento in su. Tempo: margine al mese contro la quota di struttura.")}
            </p>
          </div>
          <ExportButton
            onExport={async () => {
              await exportXlsx({
                filename: `commesse_${anno}.xlsx`,
                brand: { title: "Marginalità Commesse", subtitle: `Esercizio ${anno}` },
                sheets: [{
                  name: `Commesse ${anno}`,
                  columns: [
                    { header: "Codice", key: "order_code", width: 12 },
                    { header: "Descrizione", key: "description", width: 35 },
                    { header: "Cliente", key: "cliente", width: 25 },
                    { header: "Stato", key: "status", width: 12 },
                    { header: "% avanz.", key: "pct_disp", width: 10 },
                    { header: "Preventivo", key: "preventivo", width: 14, type: "number" },
                    { header: "Consuntivo", key: "consuntivo", width: 14, type: "number" },
                    { header: "Manodopera €", key: "costo_manodopera", width: 14, type: "number" },
                    { header: "Ore manodopera", key: "ore_manodopera", width: 14, type: "number" },
                    { header: "Incid. manodopera %", key: "incid_mo", width: 16 },
                    { header: "Contratto − costi ora", key: "margine_export", width: 16, type: "number" },
                    { header: "Costo atteso", key: "costo_atteso", width: 14, type: "number" },
                    { header: "Margine fine", key: "margine_atteso", width: 14, type: "number" },
                    { header: "Margine fine %", key: "margine_atteso_perc", width: 12 },
                    { header: "Mesi apertura", key: "mesi_apertura", width: 12 },
                    { header: "Margine €/mese", key: "margine_mese", width: 14, type: "number" },
                    { header: "Costo ritardo €", key: "costo_ritardo", width: 14, type: "number" },
                    { header: "Semaforo", key: "semaforo", width: 10 },
                  ],
                  rows: righe.map((r) => {
                    const mesi = oggi ? mesiApertura(r.work_start, r.work_end, oggi) : null;
                    const alMese = mesi !== null ? margineAlMese(r.margine, mesi) : null;
                    const rit = costoRitardo(
                      oggi ? mesiRitardo(promesse?.get(r.id) ?? null, r.work_end, oggi) : 0,
                      quotaStruttura,
                    );
                    return {
                      ...r,
                      margine_export: r.dati_economici_completi ? r.margine : null,
                      pct_disp: percIt(r.pct_avanzamento * 100, 0),
                      incid_mo: r.consuntivo > 0
                        ? percIt((r.costo_manodopera / r.consuntivo) * 100, 0)
                        : "—",
                      mesi_apertura: mesi !== null ? fmtMesi(mesi) : "—",
                      margine_mese: alMese !== null ? Math.round(alMese) : null,
                      costo_ritardo: rit !== null ? Math.round(rit) : null,
                    };
                  }),
                }],
              });
            }}
          />
        </CardHeader>
        <CardContent>
          {righe.length === 0 ? (
            <EmptyState
              title={t("Nessuna commessa")}
              description={
                filter === "all"
                  ? t("Per il {anno} non ci sono commesse registrate.", { anno: String(anno ?? "") })
                  : t("Nessuna commessa per questo filtro.")
              }
            />
          ) : (
            <div className={TABELLA}>
              <table className="w-full text-[13px]">
                <thead className="bg-muted/40">
                  <tr>
                    <th className="w-2 px-1 py-2"></th>
                    <th className="min-w-[190px] px-2 py-2 text-left text-xs font-medium text-muted-foreground">{t("Commessa")}</th>
                    <th className="px-2 py-2 text-left text-xs font-medium text-muted-foreground">{t("Cliente")}</th>
                    <th className="px-2 py-2 text-left text-xs font-medium text-muted-foreground">{t("Inizio")}</th>
                    <th className="px-2 py-2 text-left text-xs font-medium text-muted-foreground">{t("Fine")}</th>
                    <th className="px-2 py-2 text-right text-xs font-medium text-muted-foreground">{t("Preventivo")}</th>
                    <th className="px-2 py-2 text-right text-xs font-medium text-muted-foreground">{t("Consuntivo")}</th>
                    <th className="px-2 py-2 text-right text-xs font-medium text-muted-foreground">{t("Manodopera")}</th>
                    <th className="px-2 py-2 text-right text-xs font-medium text-muted-foreground">{t("% sui costi")}</th>
                    <th className="px-2 py-2 text-right text-xs font-medium text-muted-foreground">{t("Ore")}</th>
                    <th className="px-2 py-2 text-left text-xs font-medium text-muted-foreground">{t("Avanz.")}</th>
                    <th className="px-2 py-2 text-right text-xs font-medium text-muted-foreground">{t("Tempo")}</th>
                    <th className="px-2 py-2 text-right text-xs font-medium text-muted-foreground">{t("Margine al mese")}</th>
                    <th className="px-2 py-2 text-right text-xs font-medium text-muted-foreground">{t("Costo del ritardo")}</th>
                    <th className="px-2 py-2 text-right text-xs font-medium text-muted-foreground" title={t(TITOLO_CONTRATTO_MENO_COSTI)}>{t("Contratto − costi ora")}</th>
                    <th className="px-2 py-2 text-right text-xs font-medium text-muted-foreground">%</th>
                    <th className="px-2 py-2 text-right text-xs font-medium text-muted-foreground">{t("Margine fine prev.")}</th>
                    <th className="px-2 py-2 text-right text-xs font-medium text-muted-foreground">%</th>
                  </tr>
                </thead>
                <tbody>
                  {righe.map((r) => (
                    <tr
                      key={r.id}
                      className="cursor-pointer border-t hover:bg-muted/20"
                      onClick={(e) => {
                        // Il link del nome gestisce da solo il clic (anche con Ctrl/Cmd).
                        if ((e.target as HTMLElement).closest("a")) return;
                        navigate(`/azienda/ordini/${r.id}`);
                      }}
                    >
                      <td className="px-1">
                        <span className={cn("mx-1 block h-2 w-2 rounded-full", SEMAFORO_COLORS[r.semaforo])} />
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex max-w-[360px] items-center gap-2">
                            <Link to={`/azienda/ordini/${r.id}`} title={r.description ?? undefined} className="block min-w-0 truncate font-medium hover:text-primary hover:underline">
                              {r.order_code && (
                                <span className="mr-1 whitespace-nowrap font-mono text-xs text-muted-foreground">
                                  {r.order_code}
                                </span>
                              )}
                              {r.description}
                            </Link>
                            {r.creation_year !== undefined && r.creation_year < anno && (
                              <Badge variant="outline" className="shrink-0 text-[10px] font-normal">
                                {t("Del {anno}", { anno: r.creation_year })} · {r.work_state === "completed" ? t("rate da incassare") : t("ancora aperta")}
                              </Badge>
                            )}
                        </div>
                      </td>
                      <td className="max-w-[220px] truncate px-2 py-2 text-muted-foreground" title={r.cliente ?? undefined}>{r.cliente ?? "—"}</td>
                      <td className="px-2 py-2 tabular-nums text-muted-foreground">{r.work_start ? dataCorta(r.work_start) : "—"}</td>
                      <td className="px-2 py-2 tabular-nums text-muted-foreground">{r.work_end ? dataCorta(r.work_end) : "—"}</td>
                      <td className="px-2 py-2 whitespace-nowrap text-right tabular-nums">
                        {formatCurrency(r.preventivo)}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap text-right tabular-nums">
                        {formatCurrency(r.consuntivo)}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap text-right tabular-nums">
                        {r.costo_manodopera > 0 ? formatCurrency(r.costo_manodopera) : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className={cn(
                        "px-2 py-2 text-right tabular-nums",
                        r.consuntivo > 0 && r.costo_manodopera / r.consuntivo >= 0.4 ? "font-medium text-orange-600" : "text-muted-foreground",
                      )}>
                        {r.costo_manodopera > 0 && r.consuntivo > 0 ? percIt((r.costo_manodopera / r.consuntivo) * 100, 0) : "—"}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                        {r.ore_manodopera > 0 ? `${r.ore_manodopera.toLocaleString(intlCampo())} h` : "—"}
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex items-center gap-2">
                          <Progress value={Math.min(r.pct_avanzamento * 100, 100)} className="h-1.5 w-10 bg-muted" />
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {percIt(r.pct_avanzamento * 100, 0)}
                          </span>
                        </div>
                      </td>
                      <CellaTempo
                        riga={r}
                        promessa={promesse?.get(r.id) ?? null}
                        oggi={oggi}
                        quotaStruttura={quotaStruttura}
                      />
                      <td
                        className={cn(
                          "px-2 py-2 whitespace-nowrap text-right tabular-nums",
                          r.margine < 0 && "text-red-700 dark:text-red-400",
                          r.margine > 0 && "text-emerald-700 dark:text-emerald-400",
                        )}
                      >
                        {r.dati_economici_completi ? formatCurrency(r.margine) : (
                          <span className="text-xs font-medium text-orange-700">{t("Costi da completare")}</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                        {r.dati_economici_completi ? percIt(r.margine_perc) : "—"}
                      </td>
                      <td
                        className={cn(
                          "px-2 py-2 whitespace-nowrap text-right tabular-nums",
                          r.margine_atteso !== null && r.margine_atteso < 0 && "text-red-700 dark:text-red-400 font-semibold",
                          r.margine_atteso !== null && r.margine_atteso > 0 && "text-emerald-700 dark:text-emerald-400",
                        )}
                      >
                        {r.margine_atteso !== null ? (
                          <>
                            {r.margine_atteso < 0 && (
                              <AlertTriangle className="mr-1 inline h-3 w-3" />
                            )}
                            {formatCurrency(r.margine_atteso)}
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {r.dati_economici_completi ? t("Sotto il 20%: troppo presto") : "—"}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                        {r.margine_atteso !== null && r.margine_atteso_perc !== null ? percIt(r.margine_atteso_perc) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
      <SimulaLavorazione key={q.data.meta?.company_id} />
      {righe.length > 0 && <SimulaCosti key={q.data.meta?.company_id + "-" + anno + filter} righe={righe} />}
    </div>
    </TooltipProvider>
  );
}

/**
 * Colonna "Tempo": mesi di apertura, margine al mese (ambra se sotto la quota
 * di struttura: il cantiere non sta pagando l'affitto dell'azienda) e costo
 * del ritardo sulla consegna promessa. Tooltip con la scomposizione completa.
 */
function CellaTempo({
  riga, promessa, oggi, quotaStruttura,
}: {
  riga: CommessaRiga;
  promessa: string | null;
  oggi: string;
  quotaStruttura: number | null;
}) {
  const t = useT();
  const mesi = oggi ? mesiApertura(riga.work_start, riga.work_end, oggi) : null;
  const alMese = mesi !== null ? margineAlMese(riga.margine, mesi) : null;
  const ritardoMesi = oggi ? mesiRitardo(promessa, riga.work_end, oggi) : 0;
  const ritardoEur = costoRitardo(ritardoMesi, quotaStruttura);
  const sostenibili = mesiSostenibili(riga.margine, quotaStruttura);
  const sottoQuota =
    alMese !== null && quotaStruttura !== null && alMese < quotaStruttura;

  if (mesi === null) {
    return (
      <>
      <td className="px-2 py-2 text-right">
        <span
          className="text-xs text-muted-foreground"
          title={t("Compila la data di inizio lavori sulla commessa")}
        >
          —
        </span>
      </td>
      <td className="px-2 py-2 text-right text-muted-foreground">—</td>
      <td className="px-2 py-2 text-right text-muted-foreground">—</td>
      </>
    );
  }

  return (
    <>
    <td className="px-2 py-2 text-right">
      <Tooltip>
        <TooltipTrigger asChild>
            <span className="inline-flex cursor-default items-center gap-1 whitespace-nowrap tabular-nums">
              <Timer className="h-3 w-3 text-muted-foreground" />
              {t("{n} mesi", { n: fmtMesi(mesi) })}
            </span>
        </TooltipTrigger>
        <TooltipContent side="left" className="max-w-[260px] space-y-1 text-xs">
          <p>
            {t("Aperta da")} <strong>{t("{n} mesi", { n: fmtMesi(mesi) })}</strong>
            {riga.work_end ? ` ${t("(chiusa)")}` : ""}.
          </p>
          {alMese !== null && quotaStruttura !== null && (
            <p>
              {t("Rende {importo}/mese contro una quota di struttura di {quota}/mese", { importo: formatCurrency(alMese), quota: formatCurrency(quotaStruttura) })}
              {sottoQuota && ` ${t("— sotto quota: il cantiere non paga l'affitto dell'azienda")}`}.
            </p>
          )}
          {sostenibili !== null && (
            <p>
              {t("Il margine attuale paga la struttura per")}{" "}
              <strong>{t("{n} mesi", { n: fmtMesi(sostenibili) })}</strong>.
            </p>
          )}
          {ritardoEur !== null && (
            <p>
              {t("{n} mesi oltre la consegna promessa{data}: ≈{importo} di struttura consumata in più.", { n: fmtMesi(ritardoMesi), data: promessa ? ` (${formatDate(promessa)})` : "", importo: formatCurrency(ritardoEur) })}
            </p>
          )}
          {quotaStruttura === null && (
            <p className="text-muted-foreground">
              {t("Inserisci i costi fissi in Costi per vedere quota di struttura e costo del ritardo.")}
            </p>
          )}
        </TooltipContent>
      </Tooltip>
    </td>
    <td className={cn("px-2 py-2 text-right tabular-nums", sottoQuota ? "font-medium text-orange-600" : "text-muted-foreground")}>
      {alMese !== null ? formatCurrency(alMese) : t("appena aperta")}
    </td>
    <td className={cn("px-2 py-2 text-right tabular-nums", ritardoEur !== null ? "font-medium text-orange-700 dark:text-orange-300" : "text-muted-foreground")}>
      {ritardoEur !== null ? `−${formatCurrency(ritardoEur)}` : "—"}
    </td>
    </>
  );
}

function KPIMini({
  label, value, sub, onClick,
}: {
  label: string;
  value: string;
  sub?: string;
  onClick?: () => void;
}) {
  return <Dato nome={label} valore={value} nota={sub} onClick={onClick} />;
}

function SimulaCosti({ righe }: { righe: CommessaRiga[] }) {
  const [id, scegli] = useState("");
  const [impegni, setImpegni] = useState("");
  const [altri, setAltri] = useState("");
  const base = righe.find(r => r.id === id);
  const stima = base && scenarioCantiere(base, impegni, altri);
  return (
    <details className="space-y-3 rounded-xl border p-4 text-sm">
      <summary className="cursor-pointer font-medium">Simula il costo a finire</summary>
      <p>La simulazione resta su questo dispositivo e si azzera cambiando cantiere. Usa la stessa base IVA del consuntivo.</p>
      <label className="block">Cantiere
        <select className="mt-1 block w-full rounded-md border bg-background p-2" value={id}
          onChange={e => { scegli(e.target.value); setImpegni(""); setAltri(""); }}>
          <option value="">Scegli una commessa</option>
          {righe.map(r => <option key={r.id} value={r.id}>{r.order_code} · {r.description}</option>)}
        </select>
      </label>
      {base && (!base.dati_economici_completi ? <p role="status">Servono ricavi e costi registrati.</p> : <>
        <p>Ricavo previsto {formatCurrency(base.preventivo)} · Costi già registrati {formatCurrency(base.consuntivo)}</p>
        <p>Escludi gli importi già nel consuntivo. Inserisci ogni costo una sola volta, anche se hai già versato un acconto.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Impegni ancora da maturare (€)
            <input className="mt-1 block w-full rounded-md border bg-background p-2" inputMode="decimal" value={impegni} onChange={e => setImpegni(e.target.value)} />
          </label>
          <label>Altri costi futuri senza impegno (€)
            <input className="mt-1 block w-full rounded-md border bg-background p-2" inputMode="decimal" value={altri} onChange={e => setAltri(e.target.value)} />
          </label>
        </div>
        <div role="status" className="rounded-lg bg-muted p-3 tabular-nums">
          {stima ? <>
            <p>A finire {formatCurrency(stima.aFinire)} · Costo finale {formatCurrency(stima.finale)}</p>
            <strong>Margine simulato {formatCurrency(stima.margine)}</strong>
            {stima.scostamentoCosto != null && <p>Differenza di costo rispetto alla proiezione lineare {formatCurrency(stima.scostamentoCosto)}</p>}
          </> : "Indica entrambi gli importi, anche zero, senza separatori delle migliaia e con al massimo due decimali."}
        </div>
      </>)}
    </details>
  );
}

export default TabCommesse;
