/**
 * Commesse → Rapportini → Rendiconti → «Storico mensili» (19/12/2026, chiesto da Impresa Vulcano):
 * tutti i rendiconti di periodo già composti (`appalto_sal`), numerati, con committente, commessa,
 * periodo e totale. Prima si vedevano solo committente per committente dentro «Da fatturare», e chi
 * li manda non ritrovava più cosa era stato generato e inviato, e quindi fatturato.
 * «Apri» mostra sotto lo stesso pannello di «Da fatturare» (PDF, invio, fattura) per quel committente.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import SalAppalto from "@/components/orders/SalAppalto";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { STATI_SAL } from "@/lib/appalto/rendiconto";
import { cn } from "@/lib/utils";

interface RigaSal {
  id: string; numero: number; stato: string; committente_id: string | null; order_id: string | null;
  periodo_dal: string | null; periodo_al: string | null; totale: number | null;
  inviato_at: string | null; documento_fiscale_id: string | null; created_at: string;
}
export interface VoceStorico extends RigaSal { committente: string; commessa: string | null }

const giornoIT = (iso: string | null) => {
  if (!iso) return "—";
  const [a, m, g] = iso.slice(0, 10).split("-");
  return g && m && a ? `${g}/${m}/${a}` : iso;
};

type Db = { from: (t: string) => any };

async function leggiStorico(companyId: string): Promise<VoceStorico[]> {
  const db = supabase as unknown as Db;
  const { data, error } = await db.from("appalto_sal")
    .select("id, numero, stato, committente_id, order_id, periodo_dal, periodo_al, totale, inviato_at, documento_fiscale_id, created_at")
    .eq("company_id", companyId)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw error;
  const righe = (data ?? []) as RigaSal[];
  const clienti = [...new Set(righe.map((r) => r.committente_id).filter(Boolean))] as string[];
  const commesse = [...new Set(righe.map((r) => r.order_id).filter(Boolean))] as string[];
  const [p, o] = await Promise.all([
    clienti.length ? db.from("profiles").select("id, first_name, last_name, business_name").in("id", clienti) : { data: [], error: null },
    commesse.length ? db.from("orders_visibili").select("id, order_code, description").in("id", commesse) : { data: [], error: null },
  ]);
  if (p.error) throw p.error;
  if (o.error) throw o.error;
  const nomi = new Map<string, string>((p.data ?? []).map((x: { id: string; first_name?: string | null; last_name?: string | null; business_name?: string | null }) =>
    [x.id, (x.business_name ?? "").trim() || [x.first_name, x.last_name].filter(Boolean).join(" ").trim() || "—"]));
  const ordini = new Map<string, string>((o.data ?? []).map((x: { id: string; order_code?: string | null; description?: string | null }) =>
    [x.id, [x.order_code, x.description].filter(Boolean).join(" · ") || x.id]));
  return righe.map((r) => ({
    ...r,
    totale: r.totale == null ? null : Number(r.totale),
    committente: r.committente_id ? nomi.get(r.committente_id) ?? "—" : "—",
    commessa: r.order_id ? ordini.get(r.order_id) ?? null : null,
  }));
}

export default function StoricoRendicontiPeriodo() {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { canViewOrderAmounts, canEditOrders } = usePermissions();
  const [committente, setCommittente] = useState("");
  const [anno, setAnno] = useState("");
  const [aperto, setAperto] = useState<VoceStorico | null>(null);

  const lettura = useQuery({
    queryKey: ["appalto-sal", "storico-azienda", companyId],
    enabled: !!companyId && canViewOrderAmounts,
    queryFn: () => leggiStorico(companyId!),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const tutte = lettura.data ?? [];
  const opzioniCommittenti = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of tutte) if (r.committente_id) m.set(r.committente_id, r.committente);
    return [{ value: "", label: tr("Tutti i committenti") }, ...[...m].sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => ({ value, label }))];
  }, [tutte, tr]);
  const anni = useMemo(() => [...new Set(tutte.map((r) => (r.periodo_al ?? r.created_at).slice(0, 4)))].sort().reverse(), [tutte]);
  const visibili = tutte.filter((r) => (!committente || r.committente_id === committente)
    && (!anno || (r.periodo_al ?? r.created_at).startsWith(anno)));
  const totale = visibili.filter((r) => r.stato !== "annullato").reduce((s, r) => s + (r.totale ?? 0), 0);

  if (!canViewOrderAmounts) {
    return <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
      {tr("I rendiconti hanno i prezzi: per vederli serve il permesso «Venduto e importi». Chiedilo al titolare.")}
    </p>;
  }
  if (lettura.isLoading) return <Skeleton className="h-48 w-full rounded-xl" />;
  if (lettura.isError) {
    return <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      {messaggioErrore(lettura.error, tr("Elenco non caricato"))}
      <Button size="sm" variant="outline" onClick={() => void lettura.refetch()}>{tr("Riprova")}</Button>
    </div>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <OfficeSelect label={tr("Committente")} value={committente} onValueChange={(v) => { setCommittente(v); setAperto(null); }}
          options={opzioniCommittenti} className="h-8 w-56 text-xs max-sm:flex-1" />
        <OfficeSelect label={tr("Anno")} value={anno} onValueChange={setAnno}
          options={[{ value: "", label: tr("Tutti gli anni") }, ...anni.map((a) => ({ value: a, label: a }))]} className="h-8 w-32 text-xs" />
        <span className="ml-auto text-xs text-slate-500">
          {tr("Rendiconti")} <b className="tabular-nums text-slate-900">{visibili.length}</b>
          <span className="mx-2 text-slate-300">·</span>
          {tr("Totale")} <b className="tabular-nums text-slate-900">{formatCurrency(totale)}</b>
        </span>
      </div>

      {visibili.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {tutte.length === 0
            ? tr("Nessun rendiconto mensile ancora composto. Si compone da «Da fatturare».")
            : tr("Nessun rendiconto con questi filtri.")}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-xs">
            <caption className="sr-only">{tr("Storico dei rendiconti mensili")}</caption>
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">{tr("N.")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{tr("Committente")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{tr("Commessa")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{tr("Periodo")}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{tr("Totale")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{tr("Stato")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{tr("Inviato")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{tr("Fattura")}</th>
                <th scope="col" className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {visibili.map((r) => (
                <tr key={r.id} className={cn("border-t border-slate-100", aperto?.id === r.id && "bg-slate-100", r.stato === "annullato" && "text-slate-400 line-through")}>
                  <td className="px-3 py-1.5 font-semibold tabular-nums">{r.numero}</td>
                  <td className="px-3 py-1.5 font-medium text-slate-900">{r.committente}</td>
                  <td className="px-3 py-1.5 text-slate-700">{r.commessa ?? <span className="text-slate-500">{tr("Tutte le commesse")}</span>}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-slate-600">{giornoIT(r.periodo_dal)} – {giornoIT(r.periodo_al)}</td>
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{r.totale == null ? "—" : formatCurrency(r.totale)}</td>
                  <td className="px-3 py-1.5">{tr(STATI_SAL[r.stato]?.etichetta ?? r.stato)}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-slate-600">{r.inviato_at ? giornoIT(r.inviato_at) : "—"}</td>
                  <td className="px-3 py-1.5">{r.documento_fiscale_id ? <span className="text-emerald-700">{tr("Collegata")}</span> : <span className="text-slate-400">—</span>}</td>
                  <td className="px-3 py-1.5 text-right">
                    {r.committente_id && <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" aria-pressed={aperto?.id === r.id}
                      onClick={() => setAperto(aperto?.id === r.id ? null : r)}>{aperto?.id === r.id ? tr("Chiudi") : tr("Apri")}</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {aperto?.committente_id && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <p className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900">
            {tr("Rendiconti di {nome}", { nome: aperto.committente })}{aperto.commessa ? ` · ${aperto.commessa}` : ""}
          </p>
          <div className="p-2">
            <SalAppalto key={`${aperto.committente_id}-${aperto.order_id ?? "tutte"}`} committenteId={aperto.committente_id}
              orderId={aperto.order_id} puoModificare={canEditOrders} vedeImporti={canViewOrderAmounts} senzaCornice />
          </div>
        </div>
      )}
    </div>
  );
}
