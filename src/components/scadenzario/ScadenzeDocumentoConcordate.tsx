import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";

type Riga = { id: string; description: string; due_date: string | null; status: string };
const db = supabase as typeof supabase & { from: typeof supabase.from };

/** Le date concordate non riscrivono l'XML o il documento fiscale già emesso. */
export function ScadenzeDocumentoConcordate({ documentoId }: { documentoId: string }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const permessi = usePermissions();
  const companyId = effectiveCompany?.id;
  const q = useQuery({
    queryKey: ["scadenze-documento-concordate", companyId, documentoId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.from("scadenze").select("id,description,due_date,status")
        .eq("company_id", companyId!).or(`invoice_id.eq.${documentoId},notes.ilike.%[DOC:${documentoId}]%`).order("due_date");
      if (error) throw error;
      const righe = (data ?? []) as Riga[];
      if (!righe.length) return [];
      const { data: concordate, error: erroreDate } = await db.from("scadenze_date_concordate" as never)
        .select("scadenza_id,data_concordata").eq("company_id", companyId!).in("scadenza_id", righe.map(r => r.id));
      if (erroreDate) throw erroreDate;
      const date = new Map((concordate as unknown as Array<{ scadenza_id: string; data_concordata: string }> ?? []).map(r => [r.scadenza_id, r.data_concordata]));
      return righe.map(r => ({ ...r, due_date: date.get(r.id) ?? (r.due_date === "9999-12-31" ? null : r.due_date) }));
    },
    retry: false,
  });
  if (q.isPending) return <p role="status" className="px-4 py-2 text-xs">{t("Caricamento scadenze…")}</p>;
  if (q.isError) return <div role="alert" className="px-4 py-2 text-xs">{t("Scadenze non disponibili.")} <button className="underline" onClick={() => void q.refetch()}>{t("Riprova")}</button></div>;
  if (!q.data?.length) return null;
  return <details className="shrink-0 border-b bg-slate-50 px-4 py-2" open>
    <summary className="cursor-pointer text-xs font-medium">{t("Scadenze concordate")}</summary>
    <div className="mt-2 max-h-40 space-y-2 overflow-y-auto">
      {q.data.map(r => <DataRata key={`${companyId}:${r.id}:${r.due_date}`} riga={r} puoModificare={permessi.canViewBilling && !permessi.solaLettura && (!permessi.studioDelegato || !!permessi.studioOperativo)} />)}
      <p className="text-[11px] text-muted-foreground">{t("La nuova data aggiorna lo Scadenzario. Il documento fiscale originale resta invariato.")}</p>
    </div>
  </details>;
}
function DataRata({ riga: r, puoModificare }: { riga: Riga; puoModificare: boolean }) {
  const t = useT();
  const client = useQueryClient();
  const [data, setData] = useState(r.due_date ?? "");
  const [attesa, setAttesa] = useState(false);
  const [errore, setErrore] = useState("");
  const modificabile = puoModificare && ["da_pagare", "parziale"].includes(r.status);
  return <form className="flex flex-wrap items-center gap-2" onSubmit={async e => {
    e.preventDefault(); if (!data || attesa || !modificabile) return;
    setAttesa(true); setErrore("");
    try {
      const { error } = await supabase.rpc("scadenza_documento_data_concordata" as never, { p_id: r.id, p_data: data, p_precedente: r.due_date } as never);
      if (error) throw error;
      refreshFinancialQueries(client);
      await client.invalidateQueries({ queryKey: ["scadenze-documento-concordate"] });
    } catch (e) { setErrore(e instanceof Error ? e.message : t("Data non modificata. Riapri la fattura e riprova.")); }
    finally { setAttesa(false); }
  }}>
    <span className="min-w-0 flex-1 truncate text-xs" title={r.description}>{r.description}</span>
    <Input aria-label={t("Scadenza concordata: {rata}", { rata: r.description })} type="date" className="h-8 w-40 text-xs" min="1900-01-01" max="2200-12-31" disabled={!modificabile || attesa} value={data} onChange={e => setData(e.target.value)} />
    {modificabile && <Button type="submit" size="sm" variant="outline" className="h-8 text-xs" disabled={!data || attesa || data === r.due_date}>{attesa ? t("Salvataggio…") : t("Salva data")}</Button>}
    {errore && <p role="alert" className="w-full text-xs text-destructive">{errore}</p>}
  </form>;
}
