/**
 * CrmHotTable — "Da lavorare adesso": i lead più caldi e le opportunità più
 * calde in una tabella (attività, punteggio, selezione multipla + export CSV).
 *
 * Dati reali:
 *  - Lead: marketing_contacts ordinati per ai_score (fallback: attività recente)
 *  - Sparkline: marketing_contact_activities aggregate per settimana (8 bucket)
 *  - Opportunità: marketing_opportunities aperte ordinate per valore×probabilità
 */
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { supabase } from "@/integrations/supabase/client";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Flame, Download, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Riquadro } from "./Riquadro";

/* ────────────────────────── formatters ────────────────────────── */

const eurCompact = (n: number) => {
  const v = Math.round(n || 0);
  if (Math.abs(v) >= 1_000_000) return `€ ${(v / 1_000_000).toFixed(1).replace(".", ",")}M`;
  if (Math.abs(v) >= 1000) return `€ ${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1).replace(".", ",")}k`;
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(v);
};

const shortDate = (iso: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short" }).format(d);
};

/** Probabilità vuota = 50%, come il «Ponderato» della pagina Opportunità. */
const normProb = (p: number | null) => {
  if (p == null) return 0.5;
  return p > 1 ? p / 100 : p;
};

/* ────────────────────────── tipi riga ────────────────────────── */

interface LeadRow {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  company_name: string | null;
  ai_score: number | null;
  ai_score_tier: string | null;
  ai_next_action: string | null;
  ai_predicted_value_eur: number | null;
  source: string | null;
  last_activity_at: string | null;
  created_at: string | null;
}

interface OppRow {
  id: string;
  name: string | null;
  company_name: string | null;
  value: number | null;
  probability: number | null;
  stage_id: string | null;
  next_action: string | null;
  next_action_date: string | null;
  last_activity_at: string | null;
  updated_at: string | null;
  contact_id: string | null;
}

type Heat = "hot" | "warm" | "cold";

const leadHeat = (l: LeadRow): Heat => {
  const t = (l.ai_score_tier || "").toLowerCase();
  const s = l.ai_score ?? 0;
  if (t.includes("cald") || t.includes("hot") || s >= 70) return "hot";
  if (t.includes("tiep") || t.includes("warm") || s >= 40) return "warm";
  return "cold";
};

const oppHeat = (p: number): Heat => (p >= 0.6 ? "hot" : p >= 0.3 ? "warm" : "cold");

const HEAT_LABEL: Record<Heat, string> = { hot: "Alta", warm: "Media", cold: "Bassa" };
/** L'arancio dice dove mettere le mani: solo i più caldi. */
const HEAT_TONO: Record<Heat, string> = { hot: "font-semibold text-orange-700 dark:text-orange-300", warm: "", cold: "text-muted-foreground" };

/** Sparkline 8 punti: trend su → verde, giù → rosso, piatta → grigio. */
function Sparkline({ data }: { data: number[] }) {
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const flat = max === 0;
  const up = data[data.length - 1] >= data[0];
  const points = data
    .map((v, i) => `${(i / (data.length - 1)) * 60},${18 - ((v - min) / range) * 14}`)
    .join(" ");
  const lastY = 18 - ((data[data.length - 1] - min) / range) * 14;
  return (
    <span
      className={cn(
        "inline-block",
        flat
          ? "text-muted-foreground/40"
          : up
            ? "text-emerald-600 dark:text-emerald-400"
            : "text-red-600 dark:text-red-400",
      )}
      title={flat ? "Nessuna attività tracciata" : `Attività ultime 8 settimane (${data.reduce((s, v) => s + v, 0)})`}
    >
      <svg width="60" height="20" viewBox="0 0 60 20" className="overflow-visible" aria-hidden="true">
        <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {!flat && <circle cx={60} cy={lastY} r="2.5" fill="currentColor" />}
      </svg>
    </span>
  );
}

/* ────────────────────────── data hooks ────────────────────────── */

const SPARK_WEEKS = 8;
const WEEK_MS = 7 * 86_400_000;

function useHotLeads(companyId: string, nowMs: number) {
  const leads = useQuery({
    queryKey: ["crm-dash", "hot-table-leads", companyId],
    staleTime: 60_000,
    queryFn: async () => {
      const base = () => supabase
        .from("marketing_contacts")
        .select(
          "id,first_name,last_name,email,company_name,ai_score,ai_score_tier,ai_next_action,ai_predicted_value_eur,source,last_activity_at,created_at",
        )
        .eq("company_id", companyId)
        .is("deleted_at", null);
      const conPunteggio = await base().gt("ai_score", 0).order("ai_score", { ascending: false }).limit(8);
      if (conPunteggio.error) throw conPunteggio.error;
      if (conPunteggio.data?.length) return conPunteggio.data as LeadRow[];
      // Punteggio 0 non è «caldo»: ordinando per punteggio un contatto fermo da mesi finiva primo.
      const recenti = await base().order("last_activity_at", { ascending: false, nullsFirst: false }).limit(8);
      if (recenti.error) throw recenti.error;
      return (recenti.data ?? []) as LeadRow[];
    },
  });

  const ids = (leads.data ?? []).map((l) => l.id);
  const acts = useQuery({
    queryKey: ["crm-dash", "hot-table-acts", companyId, ids.join(",")],
    enabled: ids.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const sinceIso = new Date(nowMs - SPARK_WEEKS * WEEK_MS).toISOString();
      const { data, error } = await supabase
        .from("marketing_contact_activities")
        .select("contact_id,created_at")
        .eq("company_id", companyId)
        .in("contact_id", ids)
        .gte("created_at", sinceIso)
        .limit(4000);
      if (error) return new Map<string, number[]>();
      const map = new Map<string, number[]>();
      for (const id of ids) map.set(id, Array.from({ length: SPARK_WEEKS }, () => 0));
      for (const a of (data ?? []) as { contact_id: string | null; created_at: string }[]) {
        if (!a.contact_id) continue;
        const arr = map.get(a.contact_id);
        if (!arr) continue;
        const weeksAgo = Math.floor((nowMs - new Date(a.created_at).getTime()) / WEEK_MS);
        const i = SPARK_WEEKS - 1 - weeksAgo;
        if (i >= 0 && i < SPARK_WEEKS) arr[i]++;
      }
      return map;
    },
  });

  return { leads, sparkByContact: acts.data ?? new Map<string, number[]>() };
}

function useHotOpps(companyId: string) {
  const stages = useQuery({
    queryKey: ["crm-dash", "stages", companyId],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_pipeline_stages")
        .select("id,name,position")
        .eq("company_id", companyId)
        .order("position", { ascending: true });
      if (error) throw error;
      return (data ?? []) as { id: string; name: string | null; position: number | null }[];
    },
  });

  const opps = useQuery({
    queryKey: ["crm-dash", "hot-table-opps", companyId],
    staleTime: 60_000,
    queryFn: async () => {
      const open = await leggiTutteLeRighe<OppRow>((da, a) =>
        supabase
          .from("marketing_opportunities")
          .select("id,name,company_name,value,probability,stage_id,next_action,next_action_date,last_activity_at,updated_at,contact_id")
          .eq("company_id", companyId)
          .eq("status", "open")
          .is("deleted_at", null)
          .order("id")
          .range(da, a),
      );
      // Prima il valore atteso (valore × probabilità); a parità la prossima azione più vecchia, poi chi si muove.
      open.sort((a, b) => {
        const fa = (a.value ?? 0) * normProb(a.probability);
        const fb = (b.value ?? 0) * normProb(b.probability);
        if (fb !== fa) return fb - fa;
        const na = a.next_action_date ?? "9999", nb = b.next_action_date ?? "9999";
        if (na !== nb) return na.localeCompare(nb);
        return (b.last_activity_at ?? b.updated_at ?? "").localeCompare(a.last_activity_at ?? a.updated_at ?? "");
      });
      return open.slice(0, 8);
    },
  });

  const stageName = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of stages.data ?? []) m.set(s.id, s.name ?? "—");
    return m;
  }, [stages.data]);

  return { opps, stageName };
}

/* ────────────────────────── componente ────────────────────────── */

type View = "leads" | "opps";

export function CrmHotTable({ companyId }: { companyId: string }) {
  const navigate = useNavigate();
  const [nowMs] = useState(() => Date.now());
  const [view, setView] = useState<View>("leads");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const { leads, sparkByContact } = useHotLeads(companyId, nowMs);
  const { opps, stageName } = useHotOpps(companyId);

  const leadRows = leads.data ?? [];
  const oppRows = opps.data ?? [];
  const rows = view === "leads" ? leadRows.map((l) => l.id) : oppRows.map((o) => o.id);
  const isLoading = view === "leads" ? leads.isLoading : opps.isLoading;
  const isError = view === "leads" ? leads.isError : opps.isError;

  const allSelected = rows.length > 0 && rows.every((id) => selected.has(id));
  const someSelected = rows.some((id) => selected.has(id));

  const toggleAll = () => {
    setSelected((prev) => {
      if (rows.every((id) => prev.has(id))) return new Set([...prev].filter((id) => !rows.includes(id)));
      return new Set([...prev, ...rows]);
    });
  };
  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const switchView = (v: View) => {
    setView(v);
    setSelected(new Set());
  };

  const leadName = (l: LeadRow) =>
    [l.first_name, l.last_name].filter(Boolean).join(" ").trim() || l.company_name || "Contatto";

  const exportCsv = () => {
    const sep = ";";
    let csv: string;
    if (view === "leads") {
      const sel = leadRows.filter((l) => selected.has(l.id));
      csv = ["Nome;Email;Azienda;Fonte;Punteggio AI;Valore previsto;Prossima azione;Ultima attività"]
        .concat(
          sel.map((l) =>
            [
              leadName(l), l.email ?? "", l.company_name ?? "", l.source ?? "",
              l.ai_score ?? "", l.ai_predicted_value_eur ?? "", l.ai_next_action ?? "",
              l.last_activity_at ?? "",
            ].map((v) => `"${String(v).replaceAll('"', '""')}"`).join(sep),
          ),
        )
        .join("\n");
    } else {
      const sel = oppRows.filter((o) => selected.has(o.id));
      csv = ["Opportunità;Azienda;Stadio;Valore;Probabilità %;Forecast;Prossima azione;Scadenza azione"]
        .concat(
          sel.map((o) =>
            [
              o.name ?? "", o.company_name ?? "", stageName.get(o.stage_id ?? "") ?? "",
              o.value ?? 0, Math.round(normProb(o.probability) * 100),
              Math.round((o.value ?? 0) * normProb(o.probability)),
              o.next_action ?? "", o.next_action_date ?? "",
            ].map((v) => `"${String(v).replaceAll('"', '""')}"`).join(sep),
          ),
        )
        .join("\n");
    }
    // BOM esplicito: Excel apre il CSV UTF-8 con gli accenti corretti.
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = view === "leads" ? "lead-caldi.csv" : "opportunita-calde.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const scoredLeads = leadRows.filter((l) => (l.ai_score ?? 0) > 0).length;
  // Finché nessuno ha un punteggio, tre colonne vuote e «BASSA» per tutti non dicono niente.
  const conPunteggio = scoredLeads > 0;

  const tutti = (
    <TableHead className="w-9">
      <Checkbox checked={allSelected ? true : someSelected ? "indeterminate" : false} onCheckedChange={toggleAll} aria-label={view === "leads" ? "Seleziona tutti" : "Seleziona tutte"} />
    </TableHead>
  );
  const scelta = (id: string, nome: string) => (
    <TableCell onClick={(e) => e.stopPropagation()}>
      <Checkbox checked={selected.has(id)} onCheckedChange={() => toggleOne(id)} aria-label={`Seleziona ${nome}`} />
    </TableCell>
  );

  return (
    <Riquadro titolo="Da lavorare adesso" icona={Flame} tabella inAttesa={isLoading}
      nota={<>oggi, indipendente dal periodo · {view === "leads"
        ? conPunteggio ? "i lead più caldi per punteggio AI" : "quelli che si sono mossi per ultimi"
        : "prima il valore più alto, poi le azioni scadute"}</>}
      destra={<VisteElenco label="Cosa lavorare" valore={view} onCambia={switchView} viste={[
        { id: "leads", nome: conPunteggio ? "Lead caldi" : "Lead recenti" },
        { id: "opps", nome: "Trattative" },
      ]} />}
      vuoto={rows.length === 0 && (isError ? "Elenco non disponibile. Usa «Aggiorna» in alto." : view === "leads"
        ? "Nessun contatto nel CRM: importa lead o attiva lo scraper."
        : "Nessuna opportunità aperta in pipeline.")}>
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-orange-50/60 px-3 py-1.5 text-xs dark:bg-orange-500/10">
          <span className="font-medium" role="status">
            {selected.size} {view === "leads" ? "lead" : "opportunità"} selezionat{selected.size === 1 ? "a" : "e"}
          </span>
          {/* Da telefono niente esportazioni (regola del progetto). */}
          <Button size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={exportCsv}><Download aria-hidden="true" /> Esporta CSV</Button>
          <Button size="sm" variant="ghost" className={BOTTONE_SECONDARIO} onClick={() => setSelected(new Set())}><X aria-hidden="true" /> Deseleziona</Button>
        </div>
      )}
      {view === "leads" ? (
        <Table>
          <TableHeader>
            <TableRow>
              {tutti}
              <TableHead>Lead</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Azienda</TableHead>
              <TableHead>Fonte</TableHead>
              {conPunteggio && <><TableHead className="text-right">Punteggio AI</TableHead><TableHead className="text-right">Valore previsto</TableHead></>}
              <TableHead>Attività 8 sett.</TableHead>
              {conPunteggio && <><TableHead>Probabilità</TableHead><TableHead>Prossima mossa</TableHead></>}
              <TableHead>Ultima attività</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {leadRows.map((l) => {
              const heat = leadHeat(l);
              const name = leadName(l);
              return (
                <TableRow key={l.id} data-state={selected.has(l.id) ? "selected" : undefined} className="cursor-pointer whitespace-nowrap" onClick={() => navigate(`/admin/marketing/contatti/${l.id}`)}>
                  {scelta(l.id, name)}
                  <TableCell><Link to={`/admin/marketing/contatti/${l.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">{name}</Link></TableCell>
                  <TableCell>{l.email || "—"}</TableCell>
                  <TableCell className="max-w-64 truncate" title={l.company_name ?? undefined}>{l.company_name || "—"}</TableCell>
                  <TableCell>{(l.source || "—").trim()}</TableCell>
                  {conPunteggio && <>
                    <TableCell className={cn("text-right tabular-nums", HEAT_TONO[heat])}>{l.ai_score != null ? Math.round(l.ai_score) : "—"}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{l.ai_predicted_value_eur ? eurCompact(l.ai_predicted_value_eur) : "—"}</TableCell>
                  </>}
                  <TableCell><Sparkline data={sparkByContact.get(l.id) ?? Array.from({ length: SPARK_WEEKS }, () => 0)} /></TableCell>
                  {conPunteggio && <>
                    <TableCell className={HEAT_TONO[heat]}>{HEAT_LABEL[heat]}</TableCell>
                    <TableCell className="max-w-72 truncate" title={l.ai_next_action ?? undefined}>{l.ai_next_action || "—"}</TableCell>
                  </>}
                  <TableCell>{shortDate(l.last_activity_at ?? l.created_at)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {tutti}
              <TableHead>Opportunità</TableHead>
              <TableHead>Azienda</TableHead>
              <TableHead>Stadio</TableHead>
              <TableHead className="text-right">Valore</TableHead>
              <TableHead className="text-right">Forecast</TableHead>
              <TableHead>Probabilità</TableHead>
              <TableHead>Prossima azione</TableHead>
              <TableHead>Entro il</TableHead>
              <TableHead>Aggiornata</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {oppRows.map((o) => {
              const prob = normProb(o.probability);
              const heat = oppHeat(prob);
              const forecast = (o.value ?? 0) * prob;
              const overdue = o.next_action_date ? new Date(o.next_action_date).getTime() < nowMs - 86_400_000 : false;
              return (
                <TableRow key={o.id} data-state={selected.has(o.id) ? "selected" : undefined} className="cursor-pointer whitespace-nowrap" onClick={() => navigate(`/admin/marketing/opportunita?apri=${o.id}`)}>
                  {scelta(o.id, o.name ?? "opportunità")}
                  <TableCell className="max-w-72 truncate" title={o.name ?? undefined}><Link to={`/admin/marketing/opportunita?apri=${o.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">{o.name || "Opportunità"}</Link></TableCell>
                  <TableCell className="max-w-64 truncate" title={o.company_name ?? undefined}>{o.company_name || "—"}</TableCell>
                  <TableCell>{stageName.get(o.stage_id ?? "") ?? "—"}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{o.value ? eurCompact(o.value) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{forecast ? eurCompact(forecast) : "—"}</TableCell>
                  <TableCell className={HEAT_TONO[heat]}>{HEAT_LABEL[heat]} · {Math.round(prob * 100)}%</TableCell>
                  <TableCell className="max-w-72 truncate" title={o.next_action ?? undefined}>{o.next_action || "—"}</TableCell>
                  <TableCell className={overdue ? "font-medium text-red-600 dark:text-red-400" : undefined} title={overdue ? "Azione scaduta" : undefined}>{shortDate(o.next_action_date)}</TableCell>
                  <TableCell>{shortDate(o.last_activity_at ?? o.updated_at)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </Riquadro>
  );
}
