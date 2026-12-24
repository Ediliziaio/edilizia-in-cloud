/**
 * Prezzi dell'AI: per ogni fascia di modello il costo del fornitore e il prezzo per il cliente, più le offerte fatte a
 * singole aziende. Solo super admin (RLS sulle tabelle).
 */
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";

interface PricingTier {
  id: string;
  tier_key: string;
  tier_label: string;
  tier_description: string | null;
  customer_label: string;
  cost_per_1m_input_eur: number;
  cost_per_1m_output_eur: number;
  markup_pct: number;
  retail_per_1m_input_eur: number;
  retail_per_1m_output_eur: number;
  enabled: boolean;
  sort_order: number;
}

interface PricingOverride {
  id: string;
  company_id: string;
  tier_key: string | null;
  custom_markup_pct: number | null;
  discount_pct: number | null;
  valid_from: string | null;
  valid_until: string | null;
  reason: string;
  promo_code: string | null;
  enabled: boolean;
  created_at: string;
}

interface CompanyMini {
  id: string;
  name: string;
}

interface RevenueDay {
  day: string;
  calls: number;
  cost_real_eur: number;
  revenue_eur: number;
  margin_eur: number;
  markup_real_pct: number | null;
}

const fmtEur = (n: number | null | undefined, decimals = 4) =>
  n == null ? "—" : `${Number(n).toLocaleString("it-IT", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} €`;

export default function AdminSettingsAIPricing() {
  const qc = useQueryClient();
  const [editTier, setEditTier] = useState<PricingTier | null>(null);
  const [newOverrideOpen, setNewOverrideOpen] = useState(false);

  const { data: tiers, isLoading: tiersLoading, error: tiersError } = useQuery({
    queryKey: ["ai_pricing_tiers"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_pricing_tiers")
        .select("*")
        .order("sort_order");
      if (error) throw error;
      return (data ?? []) as unknown as PricingTier[];
    },
  });

  const { data: overrides, isLoading: overridesLoading, error: overridesError } = useQuery({
    queryKey: ["ai_pricing_overrides"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_pricing_overrides")
        .select("*, companies:company_id(id, name)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as Array<PricingOverride & { companies: CompanyMini }>;
    },
  });

  const { data: revenue, isLoading: revenueLoading } = useQuery({
    queryKey: ["ai_revenue_summary_30d"],
    queryFn: async () => {
      const since = new Date();
      since.setDate(since.getDate() - 30);
      // La vista non è più leggibile dal browser (costi e margini, 15/11/2026):
      // passa dalla funzione riservata agli admin.
      const { data, error } = await supabase.rpc("admin_ai_revenue_summary", { p_da: since.toISOString().slice(0, 10) });
      if (error) throw error;
      return (data ?? []) as unknown as RevenueDay[];
    },
  });

  const { data: tierTaskCount } = useQuery({
    queryKey: ["ai_tier_task_count"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_router_config")
        .select("tier_key, enabled")
        .eq("enabled", true);
      if (error) throw error;
      const counts = new Map<string, number>();
      for (const row of (data ?? []) as unknown as Array<{ tier_key: string }>) {
        if (!row.tier_key) continue;
        counts.set(row.tier_key, (counts.get(row.tier_key) ?? 0) + 1);
      }
      return counts;
    },
  });

  const updateTierMut = useMutation({
    mutationFn: async (input: {
      id: string;
      cost_per_1m_input_eur: number;
      cost_per_1m_output_eur: number;
      markup_pct: number;
      customer_label: string;
      enabled: boolean;
    }) => {
      const { error } = await supabase
        .from("ai_pricing_tiers")
        .update({
          cost_per_1m_input_eur: input.cost_per_1m_input_eur,
          cost_per_1m_output_eur: input.cost_per_1m_output_eur,
          markup_pct: input.markup_pct,
          customer_label: input.customer_label,
          enabled: input.enabled,
        })
        .eq("id", input.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Fascia aggiornata");
      qc.invalidateQueries({ queryKey: ["ai_pricing_tiers"] });
      setEditTier(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const stats = (revenue ?? []).reduce(
    (acc, d) => ({
      calls: acc.calls + Number(d.calls),
      cost: acc.cost + Number(d.cost_real_eur ?? 0),
      revenue: acc.revenue + Number(d.revenue_eur ?? 0),
      margin: acc.margin + Number(d.margin_eur ?? 0),
    }),
    { calls: 0, cost: 0, revenue: 0, margin: 0 },
  );
  const marginPct = stats.cost > 0 ? (stats.margin / stats.cost) * 100 : 0;

  const nomeFascia = new Map((tiers ?? []).map((t) => [t.tier_key, t.tier_label]));

  return (
    <>
      <ComandiPagina nuovo={{ etichetta: "Nuova offerta", breve: "Offerta", onClick: () => setNewOverrideOpen(true) }} />
      <NumeriPagina titolo="Ultimi 30 giorni" inAttesa={revenueLoading} numeri={[
        { nome: "Ricavi", valore: fmtEur(stats.revenue, 2) },
        { nome: "Costi", valore: fmtEur(stats.cost, 2), spiega: "Quanto abbiamo pagato ai fornitori" },
        { nome: "Margine", valore: fmtEur(stats.margin, 2) },
        { nome: "Sul costo", valore: `${marginPct > 0 ? "+" : ""}${marginPct.toFixed(1).replace(".", ",")}%`, spiega: "Margine in percentuale del costo" },
        { nome: "Chiamate", valore: stats.calls.toLocaleString("it-IT") },
        { nome: "Offerte attive", valore: (overrides ?? []).filter((o) => o.enabled).length },
      ]} />

      <Riquadro titolo="Listino" nota="Per milione di token. Il prezzo è il costo per il ricarico: 0,25 € al 350% diventano 0,875 €." pieno>
        {tiersLoading ? <Skeleton className="m-4 h-48" /> : tiersError ? (
          <Avviso critico className="m-3">Non riesco a leggere il listino: {(tiersError as Error).message}</Avviso>
        ) : !tiers?.length ? <p className="px-4 py-6 text-sm text-muted-foreground">Nessuna fascia configurata.</p> : (
          <ElencoTabella
            nome="Listino per fascia"
            righe={tiers}
            chiave={(t) => t.id}
            colonne={[
              { titolo: "Fascia", cella: (t) => t.tier_label, suggerimento: (t) => t.tier_key },
              { titolo: "Il cliente legge", cella: (t) => t.customer_label },
              { titolo: "Stato", cella: (t) => <Stato tono={t.enabled ? "buono" : "spento"}>{t.enabled ? "Attiva" : "Spenta"}</Stato>, telefono: "destra" },
              { titolo: "Compiti", numero: true, cella: (t) => tierTaskCount?.get(t.tier_key) ?? 0 },
              { titolo: "Costo ingresso", numero: true, cella: (t) => fmtEur(t.cost_per_1m_input_eur) },
              { titolo: "Costo uscita", numero: true, cella: (t) => fmtEur(t.cost_per_1m_output_eur) },
              { titolo: "Ricarico", numero: true, cella: (t) => `${Number(t.markup_pct).toFixed(0)}%` },
              { titolo: "Prezzo ingresso", numero: true, cella: (t) => fmtEur(t.retail_per_1m_input_eur) },
              { titolo: "Prezzo uscita", numero: true, cella: (t) => fmtEur(t.retail_per_1m_output_eur) },
            ]}
            comandi={(t) => (
              <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Modifica ${t.tier_label}`} onClick={() => setEditTier(t)}><Pencil className="h-3.5 w-3.5" /></Button>
            )}
          />
        )}
      </Riquadro>

      <Riquadro titolo="Offerte per azienda" nota="Una sola attiva per azienda e fascia. Le altre aziende pagano il listino." pieno>
        {overridesLoading ? <Skeleton className="m-4 h-24" /> : overridesError ? (
          <Avviso critico className="m-3">Non riesco a leggere le offerte: {(overridesError as Error).message}</Avviso>
        ) : !overrides?.length ? <p className="px-4 py-6 text-sm text-muted-foreground">Nessuna offerta: tutte le aziende pagano il listino.</p> : (
          <ElencoTabella
            nome="Offerte per azienda"
            righe={overrides}
            chiave={(o) => o.id}
            colonne={[
              { titolo: "Azienda", cella: (o) => o.companies?.name ?? "—" },
              { titolo: "Stato", cella: (o) => <Stato tono={o.enabled ? "buono" : "spento"}>{o.enabled ? "Attiva" : "Spenta"}</Stato>, telefono: "destra" },
              { titolo: "Fascia", cella: (o) => o.tier_key ? nomeFascia.get(o.tier_key) ?? o.tier_key : "Tutte" },
              { titolo: "Ricarico", numero: true, cella: (o) => o.custom_markup_pct ? `${Number(o.custom_markup_pct).toFixed(0)}%` : "—" },
              { titolo: "Sconto", numero: true, cella: (o) => o.discount_pct ? `-${Number(o.discount_pct).toFixed(0)}%` : "—" },
              { titolo: "Dal", cella: (o) => o.valid_from ? new Date(o.valid_from).toLocaleDateString("it-IT") : "Sempre" },
              { titolo: "Al", cella: (o) => o.valid_until ? new Date(o.valid_until).toLocaleDateString("it-IT") : "Senza scadenza" },
              { titolo: "Motivo", cella: (o) => o.reason, classe: "max-w-64 truncate", suggerimento: (o) => o.reason },
              { titolo: "Codice", cella: (o) => o.promo_code || "—" },
            ]}
            comandi={(o) => <DeleteOverrideButton id={o.id} />}
          />
        )}
      </Riquadro>

      {editTier && (
        <EditTierDialog
          tier={editTier}
          onClose={() => setEditTier(null)}
          onSave={(payload) => updateTierMut.mutate({ id: editTier.id, ...payload })}
          saving={updateTierMut.isPending}
        />
      )}

      <NewOverrideDialog
        open={newOverrideOpen}
        tiers={tiers ?? []}
        onClose={() => setNewOverrideOpen(false)}
      />
    </>
  );
}

function EditTierDialog({
  tier, onClose, onSave, saving,
}: {
  tier: PricingTier;
  onClose: () => void;
  onSave: (payload: {
    cost_per_1m_input_eur: number;
    cost_per_1m_output_eur: number;
    markup_pct: number;
    customer_label: string;
    enabled: boolean;
  }) => void;
  saving: boolean;
}) {
  const [costIn, setCostIn] = useState(String(tier.cost_per_1m_input_eur));
  const [costOut, setCostOut] = useState(String(tier.cost_per_1m_output_eur));
  const [markup, setMarkup] = useState(String(tier.markup_pct));
  const [label, setLabel] = useState(tier.customer_label);
  const [enabled, setEnabled] = useState(tier.enabled);

  const previewIn  = (Number(costIn)  || 0) * (Number(markup) || 0) / 100;
  const previewOut = (Number(costOut) || 0) * (Number(markup) || 0) / 100;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Modifica {tier.tier_label}</DialogTitle>
          <DialogDescription>
            Costo del fornitore e ricarico: il prezzo per il cliente si calcola da solo.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label>Nome che legge il cliente</Label>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Costo ingresso, € per milione</Label>
              <Input type="number" step="0.001" value={costIn} onChange={(e) => setCostIn(e.target.value)} />
            </div>
            <div>
              <Label>Costo uscita, € per milione</Label>
              <Input type="number" step="0.001" value={costOut} onChange={(e) => setCostOut(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Ricarico, in % del costo (minimo 100)</Label>
            <Input type="number" step="1" min="100" value={markup} onChange={(e) => setMarkup(e.target.value)} />
          </div>
          <p className="rounded-lg border bg-muted/30 px-3 py-2 text-xs">
            Il cliente pagherà {fmtEur(previewIn, 4)} in ingresso e {fmtEur(previewOut, 4)} in uscita, per milione di token.
          </p>
          <div className="flex items-center gap-2">
            <Checkbox id="fascia-attiva" checked={enabled} onCheckedChange={(v) => setEnabled(v === true)} />
            <Label htmlFor="fascia-attiva" className="font-normal">Fascia attiva</Label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annulla</Button>
          <Button
            onClick={() => onSave({
              cost_per_1m_input_eur: Number(costIn),
              cost_per_1m_output_eur: Number(costOut),
              markup_pct: Number(markup),
              customer_label: label,
              enabled,
            })}
            disabled={saving}
          >
            {saving ? "Salvataggio…" : "Salva"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewOverrideDialog({
  open, tiers, onClose,
}: {
  open: boolean;
  tiers: PricingTier[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [companyId, setCompanyId] = useState<string>("");
  const [tierKey, setTierKey] = useState<string>("__all__");
  const [markupPct, setMarkupPct] = useState<string>("");
  const [discountPct, setDiscountPct] = useState<string>("");
  const [reason, setReason] = useState<string>("");
  const [validUntil, setValidUntil] = useState<string>("");
  const [promoCode, setPromoCode] = useState<string>("");

  const { data: companies } = useQuery({
    queryKey: ["companies_for_override"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("id, name")
        .order("name");
      if (error) throw error;
      return (data ?? []) as unknown as CompanyMini[];
    },
    enabled: open,
  });

  const createMut = useMutation({
    mutationFn: async () => {
      if (!companyId) throw new Error("Seleziona azienda");
      if (!reason.trim()) throw new Error("Motivazione obbligatoria");
      if (!markupPct && !discountPct) throw new Error("Scrivi un ricarico o uno sconto");

      const { error } = await supabase.from("ai_pricing_overrides").insert({
        company_id: companyId,
        tier_key: tierKey === "__all__" ? null : tierKey,
        custom_markup_pct: markupPct ? Number(markupPct) : null,
        discount_pct: discountPct ? Number(discountPct) : null,
        valid_until: validUntil || null,
        reason: reason.trim(),
        promo_code: promoCode || null,
        enabled: true,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Offerta creata");
      qc.invalidateQueries({ queryKey: ["ai_pricing_overrides"] });
      onClose();
      setCompanyId(""); setTierKey("__all__"); setMarkupPct(""); setDiscountPct("");
      setReason(""); setValidUntil(""); setPromoCode("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Nuova offerta speciale</DialogTitle>
          <DialogDescription>
            Uno sconto o un ricarico diverso per una sola azienda. Una sola offerta attiva per azienda e fascia.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Azienda</Label>
            <Select value={companyId} onValueChange={setCompanyId}>
              <SelectTrigger><SelectValue placeholder="Seleziona azienda…" /></SelectTrigger>
              <SelectContent>
                {(companies ?? []).map(c => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Fascia</Label>
            <Select value={tierKey} onValueChange={setTierKey}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Tutte le fasce</SelectItem>
                {tiers.map(t => (
                  <SelectItem key={t.tier_key} value={t.tier_key}>{t.tier_label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Ricarico %</Label>
              <Input type="number" placeholder="es. 200" value={markupPct} onChange={(e) => setMarkupPct(e.target.value)} />
              <p className="text-xs text-muted-foreground mt-1">Al posto di quello del listino</p>
            </div>
            <div>
              <Label>Sconto %</Label>
              <Input type="number" placeholder="es. 20" value={discountPct} onChange={(e) => setDiscountPct(e.target.value)} />
              <p className="text-xs text-muted-foreground mt-1">Sul prezzo finale</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Valida fino a</Label>
              <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </div>
            <div>
              <Label>Codice promo</Label>
              <Input placeholder="es. PARTNER_GOLD" value={promoCode} onChange={(e) => setPromoCode(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Motivo *</Label>
            <Textarea
              rows={2}
              placeholder="es. partner, primo mese omaggio…"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annulla</Button>
          <Button onClick={() => createMut.mutate()} disabled={createMut.isPending}>
            {createMut.isPending ? "Salvataggio…" : "Crea offerta"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteOverrideButton({ id }: { id: string }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const mut = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("ai_pricing_overrides").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Offerta rimossa");
      qc.invalidateQueries({ queryKey: ["ai_pricing_overrides"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Button
      size="icon"
      variant="ghost"
      className="h-7 w-7 text-destructive"
      aria-label="Elimina l'offerta"
      onClick={async () => { if (await confirm({ title: "Eliminare questa offerta?", confirmLabel: "Elimina", variant: "destructive" })) mut.mutate(); }}
      disabled={mut.isPending}
    >
      <Trash2 className="h-3.5 w-3.5" />
    </Button>
  );
}
