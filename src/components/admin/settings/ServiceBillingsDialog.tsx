/**
 * ServiceBillingsDialog — registro incassi mensili di un cliente-servizio
 * (public.aedix_service_billings). Per ogni mese: dovuto (fatturato) vs incassato,
 * data incasso, SOCIETÀ del gruppo su cui è stato incassato (un cliente può pagare
 * su società diverse), stato. Alimenta la tab "Servizi" di /admin/fatturato.
 */
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Plus, Pencil, Trash2, Loader2, Wallet } from "lucide-react";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { eur, oggiLocale } from "./formatoServizi";
import { PagamentoModificabile, type PagamentoRegistrato } from "./PagamentoModificabile";
import { RIGA_SCAGLIONI, importoRiga, rigaScaglioniVuota, statoIncasso, type ProvRiga } from "./contiServizi";
import { normalizzaScaglioni } from "@/components/admin/clienti-marketing/provvigioni";

export interface ServiceBilling {
  id: string;
  service_client_id: string;
  periodo: string;        // YYYY-MM-DD (primo del mese)
  importo_dovuto: number;
  importo_incassato: number;
  data_incasso: string | null;
  societa: string | null;
  stato: string;
  note: string | null;
  righe_provvigione: ProvRiga[] | null;
  provvigione_commerciale: string | null;
  provvigione_pct: number | null;
  provvigione_importo: number;
  provvigione_stato: string;
  provvigione_pagata_at: string | null;
  updated_at: string;
  pagamenti?: PagamentoRegistrato[];
}
interface CommLineLite { id: string; etichetta: string; base: string; percentuale: number; }

/** Il contratto di cui si registrano gli incassi. */
export interface ContrattoIncassi { id: string; cliente_nome: string; importo: number; commerciale?: string | null; billing_model: string; provvigione_scaglioni: unknown }
const NOME_STATO: Record<string, string> = { dovuto: "da incassare", parziale: "in parte", incassato: "incassato" };
const monthLabel = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("it-IT", { month: "short", year: "numeric" });
const toMonthInput = (d?: string) => (d ? d.slice(0, 7) : "");
const fromMonthInput = (m: string) => (m ? `${m}-01` : "");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = () => supabase as any;

type Draft = Partial<ServiceBilling>;

export function ServiceBillingsDialog({
  client, open, onOpenChange,
}: {
  client: ContrattoIncassi | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState<Draft | null>(null);
  /** La riga com'era quando si è aperto il modulo: `rows` può essere riletto nel frattempo. */
  const [salvato, setSalvato] = useState<ServiceBilling | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const { data: rows = [], isLoading, isError, refetch } = useQuery({
    enabled: !!client?.id && open,
    queryKey: ["admin", "service-billings", client?.id],
    queryFn: async (): Promise<ServiceBilling[]> => {
      const { data, error } = await sb().from("aedix_service_billings").select("*,pagamenti:aedix_service_payments(id,importo,data)").eq("service_client_id", client!.id).order("periodo", { ascending: false });
      if (error) throw error; return (data ?? []) as ServiceBilling[];
    },
  });

  // Righe provvigione ricorrenti del cliente (se modello "provvigione").
  const { data: commLines = [], isLoading: righeInLettura, isError: righeInErrore } = useQuery({
    enabled: !!client?.id && open,
    queryKey: ["admin", "commission-lines", client?.id],
    queryFn: async (): Promise<CommLineLite[]> => {
      const { data, error } = await sb().from("aedix_service_commission_lines").select("*").eq("service_client_id", client!.id).eq("attivo", true).order("ordine");
      if (error) throw error;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return ((data ?? []) as any[]).map((l) => ({ id: l.id as string, etichetta: (l.etichetta ?? "") as string, base: (l.base ?? "fatturato") as string, percentuale: Number(l.percentuale) || 0 }));
    },
  });
  // Con gli scaglioni la riga è una sola e la percentuale dipende dalla base del
  // mese, come nella chiusura: i contratti a scaglioni non hanno commission_lines.
  const scaglioni = useMemo(() => (client?.billing_model === "provvigione" ? normalizzaScaglioni(client.provvigione_scaglioni) : []), [client]);
  const isProvClient = scaglioni.length > 0 || commLines.length > 0;

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["admin", "service-billings", client?.id] });
    qc.invalidateQueries({ queryKey: ["admin", "service-billings-all"] });
    qc.invalidateQueries({ queryKey: ["admin", "service-payments"] });
    qc.invalidateQueries({ queryKey: ["admin", "servizi-fatturato"] });
    qc.invalidateQueries({ queryKey: ["admin-fatturato-snapshot"] });
    qc.invalidateQueries({ queryKey: ["chiusura-mese"] });
    qc.invalidateQueries({ queryKey: ["clienti-marketing"] });
  };

  const save = useMutation({
    mutationFn: async (d: Draft) => {
      const incassato = Number(d.importo_incassato) || 0;
      const dovuto = Number(d.importo_dovuto) || 0;
      const stato = statoIncasso(dovuto, incassato);
      const payload = {
        service_client_id: client!.id, periodo: d.periodo, importo_dovuto: dovuto, importo_incassato: incassato,
        data_incasso: d.data_incasso || null, societa: d.societa?.trim() || null, stato, note: d.note ?? null,
        righe_provvigione: d.righe_provvigione ?? [],
        provvigione_commerciale: d.provvigione_commerciale?.trim() || null,
        provvigione_pct: d.provvigione_pct != null ? Number(d.provvigione_pct) : null,
        provvigione_importo: Number(d.provvigione_importo) || 0,
        provvigione_stato: d.provvigione_stato || "da_pagare",
        provvigione_pagata_at: d.provvigione_stato === "pagata" ? (d.provvigione_pagata_at || oggiLocale()) : null,
        updated_at: new Date().toISOString(),
      };
      const t = sb().from("aedix_service_billings");
      if (!d.id) {
        const { error } = await t.insert(payload);
        if (error) throw error;
        return;
      }
      // Se intanto è entrato un pagamento, riscrivere l'incassato lo cancellerebbe dallo storico.
      const { data, error } = await t.update(payload).eq("id", d.id).eq("importo_incassato", salvato?.importo_incassato ?? 0).eq("updated_at", salvato?.updated_at ?? "").select("id");
      if (error) throw error;
      if (!data?.length) { invalidate(); throw new Error("Questo mese è stato modificato nel frattempo: chiudi il modulo e riaprilo con i dati aggiornati."); }
    },
    onSuccess: () => { invalidate(); toast.success("Incasso salvato"); setForm(null); },
    onError: (e: unknown) => toast.error("Errore", { description: messaggioErrore(e) }),
  });
  const del = useMutation({
    mutationFn: async (id: string) => { const { error } = await sb().from("aedix_service_billings").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => { invalidate(); toast.success("Eliminato"); setDeleteId(null); },
    onError: (e: unknown) => toast.error("Errore", { description: messaggioErrore(e) }),
  });

  const tot = useMemo(() => ({
    dovuto: rows.reduce((s, r) => s + Number(r.importo_dovuto), 0),
    incassato: rows.reduce((s, r) => s + Number(r.importo_incassato), 0),
    // Mese per mese: un incasso in più non copre il mese dopo.
    manca: rows.reduce((s, r) => s + Math.max(0, Number(r.importo_dovuto) - Number(r.importo_incassato)), 0),
  }), [rows]);

  const seedRighe = (): ProvRiga[] => scaglioni.length ? [rigaScaglioniVuota()] : commLines.map((l) => ({ line_id: l.id, etichetta: l.etichetta, base: l.base, base_valore: 0, percentuale: l.percentuale, importo: 0 }));
  const openNew = () => {
    setSalvato(null);
    const now = new Date();
    const m = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    setForm({ periodo: fromMonthInput(m), importo_dovuto: isProvClient ? 0 : (client?.importo ?? 0), importo_incassato: 0, stato: "dovuto", provvigione_commerciale: client?.commerciale ?? null, provvigione_stato: "da_pagare", provvigione_importo: 0, righe_provvigione: seedRighe() });
  };
  const openEditRow = (r: ServiceBilling) => {
    setSalvato(r);
    const righe = r.righe_provvigione && r.righe_provvigione.length ? r.righe_provvigione : seedRighe();
    setForm({ ...r, righe_provvigione: isProvClient ? righe : (r.righe_provvigione ?? []) });
  };
  // Aggiorna la base di una riga → ricalcola importo riga e dovuto totale.
  const updateRiga = (i: number, base_valore: number) => setForm((f) => {
    if (!f?.righe_provvigione) return f;
    const righe = f.righe_provvigione.map((rg, j) => (j === i ? importoRiga(rg, base_valore, scaglioni) : rg));
    return { ...f, righe_provvigione: righe, importo_dovuto: righe.reduce((s, rg) => s + rg.importo, 0) };
  });
  // La provvigione del commerciale è una % sull'incassato: lo segue, salvo che
  // sia già pagata o corretta a mano (stessa regola di `conPagamento`).
  const cambiaIncassato = (importo_incassato: number) => setForm((f) => {
    if (!f) return f;
    const pct = f.provvigione_pct;
    const segue = pct != null && f.provvigione_stato !== "pagata" && Math.round(((Number(f.importo_incassato) || 0) * pct) / 100) === Math.round(Number(f.provvigione_importo) || 0);
    // Un pagamento in più è di oggi, finché non si sceglie un'altra data.
    const prima = salvato?.data_incasso ?? null;
    const sale = importo_incassato > Number(salvato?.importo_incassato ?? 0);
    const data = f.data_incasso || null;
    const data_incasso = sale ? (data === prima ? oggiLocale() : data) : data === oggiLocale() ? prima : data;
    return { ...f, importo_incassato, data_incasso, ...(segue ? { provvigione_importo: Math.round((importo_incassato * pct) / 100) } : {}) };
  });
  const canSave = !!form?.periodo && Number(form.importo_dovuto) >= 0 && Number(form.importo_incassato) >= 0;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) setForm(null); onOpenChange(v); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Wallet className="h-4 w-4" /> Incassi · {client?.cliente_nome}</DialogTitle>
          <DialogDescription>
            Dovuto {eur(tot.dovuto)} · Incassato {eur(tot.incassato)}
            {tot.manca > 0 ? ` · da incassare ${eur(tot.manca)}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          {isLoading ? (
            <div className="flex justify-center py-8 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>
          ) : isError ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-8 text-center">
              <p className="text-sm text-muted-foreground">Non riesco a leggere gli incassi di questo contratto.</p>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>Riprova</Button>
            </div>
          ) : rows.length === 0 && !form ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-8 text-center">
              <Wallet className="h-8 w-8 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">Nessun incasso registrato. Aggiungi il primo mese.</p>
            </div>
          ) : (
            rows.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-lg border p-2.5">
                <div className="min-w-0 flex-1">
                  <div className="font-medium capitalize leading-tight">{monthLabel(r.periodo)}</div>
                  <div className="text-xs text-muted-foreground">
                    {eur(r.importo_incassato)} / {eur(r.importo_dovuto)}
                    {r.societa ? ` · ${r.societa}` : ""}
                    {r.provvigione_importo > 0 ? ` · prov. ${eur(r.provvigione_importo)}${r.provvigione_commerciale ? ` (${r.provvigione_commerciale})` : ""} ${r.provvigione_stato === "pagata" ? "pagata" : "da pagare"}` : ""}
                  </div>
                  {(r.pagamenti?.length ?? 0) > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {[...r.pagamenti!].sort((a, b) => a.data.localeCompare(b.data)).map((p) => <PagamentoModificabile key={p.id} pagamento={p} disabled={!!form} onFatto={invalidate} />)}
                    </div>
                  )}
                </div>
                <span className={cn("text-xs font-medium", r.stato === "incassato" ? "text-emerald-700 dark:text-emerald-400" : r.stato === "parziale" ? "text-orange-700 dark:text-orange-300" : "text-muted-foreground")}>{NOME_STATO[r.stato] ?? r.stato}</span>
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditRow(r)} aria-label="Modifica"><Pencil className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => setDeleteId(r.id)} aria-label="Elimina"><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))
          )}
        </div>

        {form ? (
          <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="incasso-campo-1">Mese *</Label>
                <Input id="incasso-campo-1" type="month" value={toMonthInput(form.periodo)} onChange={(e) => setForm((f) => ({ ...f, periodo: fromMonthInput(e.target.value) }))} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="incasso-campo-2">Società</Label>
                <Input id="incasso-campo-2" value={form.societa ?? ""} onChange={(e) => setForm((f) => ({ ...f, societa: e.target.value }))} placeholder="Su quale società" />
              </div>
            </div>
            {isProvClient && form.righe_provvigione && (
              <div className="rounded-lg border border-dashed p-2.5">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Provvigione del mese — base cliente × %</div>
                <div className="space-y-2">
                  {form.righe_provvigione.map((rg, i) => (
                    <div key={rg.line_id || i} className="grid grid-cols-[1fr_6rem_4.5rem] items-center gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm">{rg.etichetta || "Provvigione"}</div>
                        <div className="text-[11px] text-muted-foreground">{rg.base === "incassato" ? "Incassato" : "Fatturato"} cliente · {rg.percentuale.toLocaleString("it-IT")}%{rg.line_id === RIGA_SCAGLIONI ? " effettivo" : ""}</div>
                      </div>
                      <div className="relative">
                        <Input type="number" value={rg.base_valore} onChange={(e) => updateRiga(i, Number(e.target.value))} className="h-9 pr-5" aria-label="Base del mese" placeholder="0" />
                        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">€</span>
                      </div>
                      <div className="text-right text-sm font-medium tabular-nums">{eur(rg.importo)}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-3 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="incasso-campo-3">Dovuto €</Label>
                <Input id="incasso-campo-3" type="number" value={form.importo_dovuto ?? 0} readOnly={isProvClient} className={isProvClient ? "bg-muted/50" : ""} title={isProvClient ? "Calcolato dalle basi qui sopra" : undefined} onChange={(e) => setForm((f) => ({ ...f, importo_dovuto: Number(e.target.value) }))} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="incasso-campo-4">Incassato €</Label>
                <Input id="incasso-campo-4" type="number" value={form.importo_incassato ?? 0} onChange={(e) => cambiaIncassato(Number(e.target.value))} />
              </div>
              <div className="grid gap-1.5">
                <Label>Stato</Label>
                <p className="flex h-10 items-center text-sm text-muted-foreground" title="Dipende da dovuto e incassato">{NOME_STATO[statoIncasso(Number(form.importo_dovuto) || 0, Number(form.importo_incassato) || 0)]}</p>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="incasso-campo-5">Data incasso</Label>
              <Input id="incasso-campo-5" type="date" value={form.data_incasso ?? ""} onChange={(e) => setForm((f) => ({ ...f, data_incasso: e.target.value }))} />
              {salvato && Number(form.importo_incassato) < Number(salvato.importo_incassato) && (
                <p className="text-xs text-muted-foreground">Si tolgono {eur(Number(salvato.importo_incassato) - Number(form.importo_incassato))} a partire dall'ultimo pagamento registrato.{(salvato.pagamenti?.length ?? 0) > 1 ? " Per correggerne un altro, annulla e tocca il pagamento nell'elenco qui sopra." : ""}</p>
              )}
              {salvato && Number(form.importo_incassato) > Number(salvato.importo_incassato) && Number(salvato.importo_incassato) > 0 && (
                <p className="text-xs text-muted-foreground">I {eur(Number(form.importo_incassato) - Number(salvato.importo_incassato))} in più contano come un pagamento a parte, in questa data.</p>
              )}
            </div>

            <div className="rounded-lg border border-dashed p-2.5">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Provvigione commerciale</div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="incasso-campo-6">Commerciale</Label>
                  <Input id="incasso-campo-6" value={form.provvigione_commerciale ?? ""} onChange={(e) => setForm((f) => ({ ...f, provvigione_commerciale: e.target.value }))} placeholder="Nome" />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="incasso-campo-7">Stato</Label>
                  <Select value={form.provvigione_stato ?? "da_pagare"} onValueChange={(v) => setForm((f) => ({ ...f, provvigione_stato: v }))}>
                    <SelectTrigger id="incasso-campo-7"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="da_pagare">Da pagare</SelectItem><SelectItem value="pagata">Pagata</SelectItem></SelectContent>
                  </Select>
                </div>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="incasso-campo-8">% su incassato</Label>
                  <Input id="incasso-campo-8" type="number" value={form.provvigione_pct ?? ""} placeholder="es. 10"
                    onChange={(e) => {
                      const pct = e.target.value === "" ? null : Number(e.target.value);
                      setForm((f) => ({ ...f, provvigione_pct: pct, provvigione_importo: pct != null ? Math.round(((Number(f.importo_incassato) || 0) * pct) / 100) : (f.provvigione_importo ?? 0) }));
                    }} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="incasso-campo-9">Importo €</Label>
                  <Input id="incasso-campo-9" type="number" value={form.provvigione_importo ?? 0} onChange={(e) => setForm((f) => ({ ...f, provvigione_importo: Number(e.target.value) }))} />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setForm(null)}>Annulla</Button>
              <Button size="sm" disabled={!canSave || save.isPending} onClick={() => save.mutate(form)} className="gap-2">
                {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{form.id ? "Salva" : "Aggiungi"}
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="outline" onClick={openNew} disabled={isLoading || isError || righeInLettura || righeInErrore} className="w-full gap-2"><Plus className="h-4 w-4" /> Registra incasso mese</Button>
        )}

        <AlertDialog open={!!deleteId} onOpenChange={(v) => { if (!v) setDeleteId(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Eliminare questo incasso?</AlertDialogTitle>
              <AlertDialogDescription>L'incasso del mese verrà eliminato definitivamente.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Annulla</AlertDialogCancel>
              <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { if (deleteId) del.mutate(deleteId); }}>{del.isPending ? "Eliminazione…" : "Elimina"}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
