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

  // Senza lettura i numeri non si sanno: «—», mai zero.
  const n = (chiave: string) => data?.totals?.[chiave] ?? "—";
  const soldi = (v: number | null | undefined) => (v == null ? "—" : eur(v));
  const wallet = data?.wallet;

  const prova = data?.env === "sandbox" || data?.env === "test";

  return (
    <PaginaAzienda titolo="Fatturazione Elettronica" icona={Receipt} azioni={<>
      {data?.generated_at && <span className="text-xs text-muted-foreground max-md:hidden">Aggiornato {new Date(data.generated_at).toLocaleString("it-IT")}</span>}
      {data?.env && <Badge variant="outline">{prova ? "Ambiente di prova" : "Attiva"}</Badge>}
      <BottoneAggiorna inCorso={isFetching} onClick={() => void refetch()} />
      <ConfigDialog open={configOpen} onOpenChange={setConfigOpen} data={data} onSaved={() => { setConfigOpen(false); queryClient.invalidateQueries({ queryKey: ["fe-operations", "overview"] }); }} />
    </>}>
      {error && (
        <p role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"><AlertTriangle className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1">La fatturazione elettronica non è stata letta: i numeri mancanti sono segnati con «—».</span><Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => void refetch()}>Riprova</Button></p>
      )}

      <NumeriPagina titolo="Questo mese" inAttesa={isLoading} errore={!!error} numeri={[
        { nome: "Aziende", icona: Building2, valore: n("companies"), dettaglio: `${n("companies_attive")} attive, con delega` },
        { nome: "Fatture inviate", icona: Send, valore: n("sent_month"), dettaglio: `${n("sent_total")} in tutto · ${n("oa_sent_total")} con Openapi` },
        { nome: "Fatture ricevute", icona: Inbox, valore: n("rec_month"), dettaglio: `${n("rec_total")} in tutto` },
        { nome: "Costo stimato", icona: Euro, valore: soldi(data?.totals?.cost_month), dettaglio: `${soldi(data?.totals?.cost_total)} in tutto`, spiega: "Fatture inviate e ricevute per i prezzi scritti in «Configura»" },
      ]} />

      {/* Il credito da cui si pagano gli invii e le ricezioni SDI di tutte le aziende. */}
      <NumeriPagina titolo="Credito Openapi" icona={Wallet} inAttesa={isLoading} numeri={[
        { nome: "Saldo", valore: wallet?.balance != null ? eur(wallet.balance) : "—", tono: wallet?.low ? "attenzione" : undefined, spiega: "Il credito da cui si pagano gli invii e le ricezioni SDI di tutte le aziende", dettaglio: wallet?.source === "live" ? "letto adesso" : wallet?.source === "manuale" ? `scritto a mano · ${dateIt(wallet?.updated_at ?? null)}` : "non impostato" },
        { nome: "Consumo al mese", valore: soldi(wallet?.projected_monthly) },
        { nome: "Avvisa sotto", valore: soldi(wallet?.threshold) },
        { nome: "Ricarica consigliata", valore: wallet?.recommended_topup ? eur(wallet.recommended_topup) : "—", tono: wallet?.recommended_topup ? "attenzione" : undefined, dettaglio: wallet?.months_buffer ? `per circa ${wallet.months_buffer} mesi` : undefined },
      ]} />
      {wallet?.low && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300">
          <AlertTriangle className="h-4 w-4 shrink-0 text-orange-600" />Saldo sotto soglia: ricarica almeno {eur(wallet.recommended_topup)} per non bloccare gli invii.
        </p>
      )}
      {wallet?.error && <p className="text-xs text-muted-foreground">Saldo non letto da Openapi: {wallet.error}</p>}
      {wallet?.balance == null && !wallet?.endpoint_configured && (
        <p className="text-xs text-muted-foreground">Scrivi il saldo in <b>Configura</b> per vedere quanto ricaricare.</p>
      )}

      <Card className="overflow-hidden"><CardContent className="p-0">
        {isLoading ? (
          <div className="space-y-2 p-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : error && !data ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Elenco non disponibile.</p>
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
      <p className="text-xs text-muted-foreground">Prezzi: {soldi(data?.pricing.cost_per_invoice)} per ogni invio, {soldi(data?.pricing.cost_per_receipt)} per ogni ricezione. Si cambiano in «Configura».</p>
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
          <DialogTitle>Prezzi e credito Openapi</DialogTitle>
          <DialogDescription>Servono solo a stimare costi e ricarica: non cambiano quello che pagano le aziende.</DialogDescription>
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
            <Label className="text-xs">Saldo attuale (€)</Label>
            <Input type="number" step="0.01" min="0" value={form.openapi_wallet_balance ?? ""} onChange={(e) => set("openapi_wallet_balance", e.target.value)} placeholder="Dal sito Openapi" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Avvisa sotto (€)</Label>
            <Input type="number" step="1" min="0" value={form.openapi_wallet_threshold ?? ""} onChange={(e) => set("openapi_wallet_threshold", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Mesi da coprire con la ricarica</Label>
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
