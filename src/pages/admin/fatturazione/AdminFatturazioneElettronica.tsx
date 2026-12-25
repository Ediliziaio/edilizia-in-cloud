// FE Operations — Dashboard super_admin per la Fatturazione Elettronica.
// Risponde a: CHI usa la FE, QUANTO invia/riceve, QUANTO costa, QUANTO ricaricare.
// Modello intermediario: 1 account openapi piattaforma → N cedenti (aziende).
import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  Loader2, Wallet, Receipt, Inbox, Send, AlertTriangle, Settings2, Euro, Building2,
} from "lucide-react";
import { toast } from "sonner";

interface FeCompany {
  company_id: string;
  name: string;
  fiscal_id: string | null;
  provider: string | null;
  stato: string;
  delega_stato: string;
  last_error: string | null;
  registered_at: string | null;
  sent_total: number;
  sent_month: number;
  oa_sent_total: number;
  oa_sent_month: number;
  rec_total: number;
  rec_month: number;
  last_activity: string | null;
  cost_total: number;
  cost_month: number;
}
interface FeOverview {
  env: string;
  generated_at: string;
  pricing: { cost_per_invoice: number; cost_per_receipt: number };
  companies: FeCompany[];
  totals: Record<string, number>;
  wallet: {
    balance: number | null;
    source: "live" | "manuale" | null;
    threshold: number;
    months_buffer: number;
    projected_monthly: number;
    recommended_topup: number;
    low: boolean;
    endpoint_configured: boolean;
    updated_at: string | null;
    error: string | null;
  };
}

const eur = (n: number | null | undefined) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(Number(n ?? 0));
const dateIt = (s: string | null) => (s ? new Date(s).toLocaleDateString("it-IT") : "—");

const VERDE = "text-emerald-700 dark:text-emerald-400";
const ARANCIO = "text-orange-700 dark:text-orange-300";
const STATO: Record<string, { nome: string; classe?: string }> = {
  attivo: { nome: "Attivo", classe: VERDE },
  registrato: { nome: "Registrato" },
  errore: { nome: "Errore", classe: "font-medium text-destructive" },
  pending: { nome: "In corso", classe: ARANCIO },
  disattivato: { nome: "Disattivato", classe: "text-muted-foreground" },
};
const DELEGA: Record<string, { nome: string; classe?: string }> = {
  attiva: { nome: "Attiva", classe: VERDE },
  richiesta: { nome: "Richiesta", classe: ARANCIO },
  revocata: { nome: "Revocata", classe: "font-medium text-destructive" },
};

export default function AdminFatturazioneElettronica() {
  const queryClient = useQueryClient();
  const [configOpen, setConfigOpen] = useState(false);

  const { data, isLoading, isFetching, error, refetch } = useQuery<FeOverview>({
    queryKey: ["fe-operations", "overview"],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("fe-operations", { body: { action: "overview" } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      return data as FeOverview;
    },
    staleTime: 60_000,
  });

  const totals = data?.totals ?? {};
  const wallet = data?.wallet;

  const prova = data?.env === "sandbox" || data?.env === "test";

  return (
    <PaginaAzienda titolo="Fatturazione Elettronica" icona={Receipt} azioni={<>
      {data?.generated_at && <span className="text-xs text-muted-foreground max-md:hidden">Aggiornato {new Date(data.generated_at).toLocaleString("it-IT")}</span>}
      {data?.env && <Badge variant="outline">{prova ? "Sandbox" : "Produzione"}</Badge>}
      <BottoneAggiorna inCorso={isFetching} onClick={() => void refetch()} />
      <ConfigDialog open={configOpen} onOpenChange={setConfigOpen} data={data} onSaved={() => { setConfigOpen(false); queryClient.invalidateQueries({ queryKey: ["fe-operations", "overview"] }); }} />
    </>}>
      {error && (
        <p role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"><AlertTriangle className="h-4 w-4 shrink-0" />{(error as Error).message}</p>
      )}

      <NumeriPagina titolo="Questo mese" inAttesa={isLoading} numeri={[
        { nome: "Aziende FE", icona: Building2, valore: totals.companies ?? 0, dettaglio: `${totals.companies_attive ?? 0} attive (delega ok)` },
        { nome: "Fatture inviate", icona: Send, valore: totals.sent_month ?? 0, dettaglio: `${totals.sent_total ?? 0} totali · ${totals.oa_sent_total ?? 0} via openapi` },
        { nome: "Fatture ricevute", icona: Inbox, valore: totals.rec_month ?? 0, dettaglio: `${totals.rec_total ?? 0} totali` },
        { nome: "Costo stimato", icona: Euro, valore: eur(totals.cost_month), dettaglio: `${eur(totals.cost_total)} storico` },
      ]} />

      {/* Il credito da cui si pagano gli invii e le ricezioni SDI di tutte le aziende. */}
      <NumeriPagina titolo="Wallet openapi" icona={Wallet} inAttesa={isLoading} numeri={[
        { nome: "Saldo", valore: wallet?.balance != null ? eur(wallet.balance) : "—", tono: wallet?.low ? "attenzione" : undefined, spiega: "Il credito da cui si pagano gli invii e le ricezioni SDI di tutte le aziende", dettaglio: wallet?.source === "live" ? "live" : wallet?.source === "manuale" ? `manuale · ${dateIt(wallet?.updated_at ?? null)}` : "non impostato" },
        { nome: "Consumo al mese", valore: eur(wallet?.projected_monthly) },
        { nome: "Soglia allerta", valore: eur(wallet?.threshold) },
        { nome: "Ricarica consigliata", valore: wallet?.recommended_topup ? eur(wallet.recommended_topup) : "—", tono: wallet?.recommended_topup ? "attenzione" : undefined, dettaglio: `copre ~${wallet?.months_buffer ?? 2} mesi` },
      ]} />
      {wallet?.low && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300">
          <AlertTriangle className="h-4 w-4 shrink-0 text-orange-600" />Saldo sotto soglia: ricarica almeno {eur(wallet.recommended_topup)} per non bloccare gli invii.
        </p>
      )}
      {wallet?.error && <p className="text-xs text-muted-foreground">Wallet live: {wallet.error}</p>}
      {wallet?.balance == null && !wallet?.endpoint_configured && (
        <p className="text-xs text-muted-foreground">Imposta il saldo manuale (o un endpoint wallet) da <b>Configura</b> per vedere la ricarica consigliata.</p>
      )}

      <Card className="overflow-hidden"><CardContent className="p-0">
        {isLoading ? (
          <div className="space-y-2 p-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : !data?.companies.length ? (
          <StatoVuoto icona={Receipt} titolo="Nessuna azienda ha ancora usato la Fatturazione Elettronica." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="whitespace-nowrap">
                <TableHead>Azienda</TableHead>
                <TableHead>P.IVA o codice fiscale</TableHead>
                <TableHead>Stato</TableHead>
                <TableHead>Delega</TableHead>
                <TableHead className="text-right">Inviate nel mese</TableHead>
                <TableHead className="text-right">Inviate in tutto</TableHead>
                <TableHead className="text-right">Ricevute nel mese</TableHead>
                <TableHead className="text-right">Ricevute in tutto</TableHead>
                <TableHead className="text-right">Costo del mese</TableHead>
                <TableHead className="text-right">Costo in tutto</TableHead>
                <TableHead>Ultima attività</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.companies.map((c) => {
                const stato = STATO[c.stato] ?? { nome: "Non attivo", classe: "text-muted-foreground" };
                const delega = DELEGA[c.delega_stato] ?? { nome: "No", classe: "text-muted-foreground" };
                return (
                  <TableRow key={c.company_id} className="whitespace-nowrap">
                    <TableCell className="max-w-72 truncate font-medium" title={c.name}>{c.name}</TableCell>
                    <TableCell className="tabular-nums">{c.fiscal_id || "—"}</TableCell>
                    <TableCell className={stato.classe}>{stato.nome}</TableCell>
                    <TableCell className={delega.classe}>{delega.nome}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{c.sent_month}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.sent_total}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{c.rec_month}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.rec_total}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{eur(c.cost_month)}</TableCell>
                    <TableCell className="text-right tabular-nums">{eur(c.cost_total)}</TableCell>
                    <TableCell>{dateIt(c.last_activity)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent></Card>
      <p className="text-xs text-muted-foreground">Prezzi: {eur(data?.pricing.cost_per_invoice)}/invio · {eur(data?.pricing.cost_per_receipt)}/ricezione (configurabili).</p>
    </PaginaAzienda>
  );
}

// ─── Dialog configurazione prezzi/wallet ──────────────────────────────────
function ConfigDialog({ open, onOpenChange, data, onSaved }: {
  open: boolean; onOpenChange: (v: boolean) => void; data?: FeOverview; onSaved: () => void;
}) {
  const [form, setForm] = useState<Record<string, string>>({});
  // Seed UNA volta all'apertura: un refetch in background mentre il dialog è aperto
  // non deve sovrascrivere le modifiche in corso dell'admin.
  const seededRef = useRef(false);
  useEffect(() => {
    if (!open) { seededRef.current = false; return; }
    if (data && !seededRef.current) {
      seededRef.current = true;
      setForm({
        openapi_cost_per_invoice: String(data.pricing.cost_per_invoice ?? ""),
        openapi_cost_per_receipt: String(data.pricing.cost_per_receipt ?? ""),
        openapi_wallet_balance: data.wallet.balance != null ? String(data.wallet.balance) : "",
        openapi_wallet_threshold: String(data.wallet.threshold ?? ""),
        openapi_wallet_months_buffer: String(data.wallet.months_buffer ?? ""),
      });
    }
  }, [open, data]);
  const set = (k: string, v: string) => setForm((p) => ({ ...p, [k]: v }));

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = { action: "set_config" };
      for (const [k, v] of Object.entries(form)) if (v !== "") body[k] = v;
      const { data, error } = await supabase.functions.invoke("fe-operations", { body });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: () => { toast.success("Configurazione salvata"); onSaved(); },
    onError: (e: Error) => toast.error(e?.message || "Errore salvataggio"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO}><Settings2 />Configura</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Prezzi & Wallet</DialogTitle>
          <DialogDescription>Costi unitari openapi e saldo del wallet (per stimare la ricarica).</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-4 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Costo per invio (€)</Label>
            <Input type="number" step="0.01" min="0" value={form.openapi_cost_per_invoice ?? ""} onChange={(e) => set("openapi_cost_per_invoice", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Costo per ricezione (€)</Label>
            <Input type="number" step="0.01" min="0" value={form.openapi_cost_per_receipt ?? ""} onChange={(e) => set("openapi_cost_per_receipt", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Saldo wallet attuale (€)</Label>
            <Input type="number" step="0.01" min="0" value={form.openapi_wallet_balance ?? ""} onChange={(e) => set("openapi_wallet_balance", e.target.value)} placeholder="da pannello openapi" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Soglia allerta (€)</Label>
            <Input type="number" step="1" min="0" value={form.openapi_wallet_threshold ?? ""} onChange={(e) => set("openapi_wallet_threshold", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Mesi di buffer ricarica</Label>
            <Input type="number" step="1" min="1" value={form.openapi_wallet_months_buffer ?? ""} onChange={(e) => set("openapi_wallet_months_buffer", e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annulla</Button>
          <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} className="gap-1.5">
            {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Salva
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
