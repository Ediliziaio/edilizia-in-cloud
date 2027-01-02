/**
 * Il versamento mensile alla Cassa Edile. L'importo da bonificare sta nella denuncia
 * mensile (MUT) che la Cassa riceve dall'ufficio paghe: la busta riporta solo la quota
 * del lavoratore, e la parte del datore non si ricostruisce. Qui il titolare inserisce
 * l'importo della denuncia e nasce la scadenza nello Scadenzario, che poi si abbina al
 * bonifico in banca come ogni altra. La quota letta dalle buste serve da controllo.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HardHat, Loader2, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { parseDecimalIT } from "@/lib/parseDecimalIT";
import { readAllPages } from "@/lib/personale/readAllPages";
import { queryKeys } from "@/lib/queryKeys";
import { NOMI_MESI } from "@/lib/paghe/lettoreBustePaga";
import { IntestazionePaghe } from "@/components/personale/PeriodoPaghe";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Versamento {
  id: string; anno: number; mese: number; cassa: string; importo: number; data_scadenza: string; riferimento: string | null;
  quota_lavoratori: number | null; buste_con_quota: number | null; scadenza_id: string | null; stato: string | null; pagato_il: string | null;
}
const STATO: Record<string, { testo: string; classe: string }> = {
  da_pagare: { testo: "Da pagare", classe: "text-amber-700" }, parziale: { testo: "Pagato in parte", classe: "text-amber-700" },
  pagata: { testo: "Pagato", classe: "text-green-700" }, annullata: { testo: "Annullato", classe: "text-muted-foreground" },
};
const data = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" });
const isoLocale = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function CassaEdileVersamenti({ companyId, canEdit, anno: annoVista, mese: meseVista }: { companyId: string; canEdit: boolean; anno: string; mese: string }) {
  const queryClient = useQueryClient();
  const oggi = new Date();
  // Si versa di norma il mese dopo: il default è il mese scorso.
  const scorso = new Date(oggi.getFullYear(), oggi.getMonth() - 1, 1);
  const [aperto, setAperto] = useState(false);
  const [mese, setMese] = useState(String(scorso.getMonth() + 1));
  const [anno, setAnno] = useState(String(scorso.getFullYear()));
  const [importo, setImporto] = useState("");
  const [scadenza, setScadenza] = useState(isoLocale(new Date(oggi.getFullYear(), oggi.getMonth(), 20)));
  const [riferimento, setRiferimento] = useState("");
  const [cassa, setCassa] = useState("Cassa Edile");

  const { data: tutti = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["cassa-edile-versamenti", companyId, annoVista],
    queryFn: async (): Promise<Versamento[]> => {
      const lista = await readAllPages((da, a) => supabase.from("cassa_edile_versamenti" as never)
        .select("*").eq("company_id", companyId).eq("anno", Number(annoVista))
        .order("mese", { ascending: false }).order("id").range(da, a), 100) as unknown as Versamento[];
      const ids = lista.map((x) => x.scadenza_id).filter((x): x is string => !!x);
      const stati = new Map<string, { status: string; paid_date: string | null }>();
      for (let i = 0; i < ids.length; i += 100) {
        const { data: s, error } = await supabase.from("scadenze").select("id, status, paid_date")
          .eq("company_id", companyId).in("id", ids.slice(i, i + 100));
        if (error) throw error;
        for (const r of s ?? []) stati.set(r.id, { status: r.status, paid_date: r.paid_date });
      }
      return lista.map((x) => ({ ...x, stato: x.scadenza_id ? stati.get(x.scadenza_id)?.status ?? null : null, pagato_il: x.scadenza_id ? stati.get(x.scadenza_id)?.paid_date ?? null : null }));
    },
    enabled: !!companyId,
  });

  // La quota dei lavoratori nelle buste del mese scelto, per il confronto mentre si compila.
  const { data: quota } = useQuery({
    queryKey: ["cassa-edile-quota", companyId, anno, mese],
    queryFn: async () => {
      const { data: q, error } = await supabase.rpc("cassa_edile_quota_buste" as never, { p_company: companyId, p_anno: Number(anno), p_mese: Number(mese) } as never);
      if (error) throw error;
      return q as unknown as { quota_lavoratori: number; buste: number };
    },
    enabled: aperto && !!companyId && Number(anno) > 2000,
  });

  const invalida = () => {
    queryClient.invalidateQueries({ queryKey: ["cassa-edile-versamenti"] });
    queryClient.invalidateQueries({ queryKey: queryKeys.scadenzario.all });
  };

  const registra = useMutation({
    mutationFn: async () => {
      const valore = parseDecimalIT(importo);
      if (!Number.isFinite(valore) || valore <= 0) throw new Error("Scrivi l'importo della denuncia");
      const { error } = await supabase.rpc("cassa_edile_registra" as never, {
        p_company: companyId, p_anno: Number(anno), p_mese: Number(mese), p_importo: Math.round(valore * 100) / 100,
        p_data_scadenza: scadenza, p_cassa: cassa, p_riferimento: riferimento || null, p_note: null,
      } as never);
      if (error) throw new Error(error.code === "P0001" ? error.message : "Non sono riuscito a registrare il versamento. Riprova tra poco.");
    },
    onSuccess: () => { toast.success("Versamento registrato: è nello Scadenzario"); invalida(); setAperto(false); setImporto(""); setRiferimento(""); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Registrazione non riuscita"),
  });

  const versamenti = tutti.filter((v) => meseVista === "tutti" || v.mese === Number(meseVista));
  const annulla = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("cassa_edile_annulla" as never, { p_company: companyId, p_versamento: id } as never);
      if (error) throw new Error(error.code === "P0001" ? error.message : "Non sono riuscito ad annullare il versamento.");
    },
    onSuccess: () => { toast.success("Versamento annullato"); invalida(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Annullo non riuscito"),
  });

  if (isError) return <p role="alert">Versamenti Cassa Edile o scadenze non disponibili. <Button onClick={() => void refetch()}>Riprova</Button></p>;
  if (isLoading) return <p role="status">Caricamento versamenti Cassa Edile…</p>;

  return (
    <div className="space-y-2">
      <IntestazionePaghe icona={<HardHat className="h-5 w-5 text-primary" aria-hidden="true" />} titolo="Cassa Edile" conteggio={versamenti.length} nota="versamento mensile dalla denuncia · il pagamento è nello Scadenzario">
        {canEdit && <Button size="sm" variant="outline" className="h-8" onClick={() => setAperto(true)}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Registra versamento</Button>}
      </IntestazionePaghe>
      {versamenti.length > 0 ? (
        <div className="divide-y rounded-lg border bg-white">
          {versamenti.map((v) => {
            const stato = STATO[v.stato ?? ""] ?? null;
            return (
              <div key={v.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{v.cassa} {NOMI_MESI[v.mese - 1].toLowerCase()} {v.anno}{v.riferimento ? <span className="ml-2 font-normal text-muted-foreground">{v.riferimento}</span> : null}</span>
                {v.quota_lavoratori != null && v.buste_con_quota ? <span className="hidden text-xs text-muted-foreground md:inline">quota lavoratori in busta {formatCurrency(v.quota_lavoratori)} ({v.buste_con_quota} buste)</span> : null}
                <span className="hidden text-xs text-muted-foreground sm:inline">entro il {data(v.data_scadenza)}</span>
                <span className="shrink-0 tabular-nums">{formatCurrency(v.importo)}</span>
                {stato && <span className={`shrink-0 text-xs ${stato.classe}`}>{stato.testo}{v.pagato_il && v.stato === "pagata" ? ` il ${data(v.pagato_il)}` : ""}</span>}
                {canEdit && v.stato !== "pagata" && v.stato !== "parziale" && (
                  <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Annulla versamento" disabled={annulla.isPending} onClick={() => annulla.mutate(v.id)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                )}
              </div>
            );
          })}
          <div className="px-3 py-1.5 text-xs"><Link to="/azienda/scadenzario" className="text-primary underline">Apri lo Scadenzario</Link></div>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed px-3 py-3 text-xs text-muted-foreground">Nessun versamento registrato. L'importo da pagare è quello della denuncia mensile della Cassa Edile: inseriscilo e finisce nello Scadenzario.</p>
      )}

      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Versamento alla Cassa Edile</DialogTitle>
            <DialogDescription>Inserisci l'importo della denuncia mensile (MUT) del mese. Nasce una scadenza da pagare nello Scadenzario.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label>Mese di competenza</Label>
              <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={mese} onChange={(e) => setMese(e.target.value)}>
                {NOMI_MESI.map((n, i) => <option key={n} value={String(i + 1)}>{n}</option>)}
              </select></div>
            <div className="space-y-1"><Label>Anno</Label><Input inputMode="numeric" value={anno} onChange={(e) => setAnno(e.target.value.replace(/\D/g, "").slice(0, 4))} /></div>
            <div className="space-y-1"><Label>Importo della denuncia (€)</Label><Input inputMode="decimal" value={importo} onChange={(e) => setImporto(e.target.value)} placeholder="0,00" /></div>
            <div className="space-y-1"><Label>Da pagare entro</Label><Input type="date" value={scadenza} onChange={(e) => setScadenza(e.target.value)} /></div>
            <div className="space-y-1"><Label>Cassa</Label><Input value={cassa} onChange={(e) => setCassa(e.target.value)} /></div>
            <div className="space-y-1"><Label>Riferimento (facoltativo)</Label><Input value={riferimento} onChange={(e) => setRiferimento(e.target.value)} placeholder="n. denuncia" /></div>
          </div>
          {quota && quota.buste > 0 && (
            <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">Nelle buste di {NOMI_MESI[Number(mese) - 1].toLowerCase()} {anno} la quota trattenuta ai lavoratori è {formatCurrency(quota.quota_lavoratori)} ({quota.buste} buste). Fa parte dell'importo della denuncia, insieme alla parte del datore e agli accantonamenti.</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAperto(false)}>Annulla</Button>
            <Button onClick={() => registra.mutate()} disabled={registra.isPending || !importo}>{registra.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}Registra</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
