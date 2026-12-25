/**
 * Dashboard SuperAdmin per il modulo SMS Marketing.
 * Conto globale, tabella aziende, editor prezzi e pacchetti.
 */
import { useState } from "react";
import { Building2, Euro, LineChart as Andamento, Loader2, MessageSquare, Package, Save } from "lucide-react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { toast } from "sonner";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { ComandiPagina, PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { TabsContent } from "@/components/ui/tabs";
import { useSmsSuperAdmin } from "@/hooks/useSmsSuperAdmin";
import type { SmsPricingConfig } from "@/types/sms-superadmin";
import type { SmsPacchettoCrediti } from "@/types/sms-marketing";

const euro = (v: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(v);
const numero = (v: number, decimali = 0) => v.toLocaleString("it-IT", { minimumFractionDigits: decimali, maximumFractionDigits: Math.max(decimali, 2), useGrouping: "always" });

// ─── Prezzi ───────────────────────────────────────────────

const PREZZI = [
  { campo: "prezzo_numero_mensile", nome: "Prezzo numero mensile (€)", passo: "0.01", base: 30 },
  { campo: "prezzo_per_sms", nome: "Prezzo per SMS (€)", passo: "0.000001", base: 0.06 },
  { campo: "costo_wholesale_sms", nome: "Costo wholesale Telnyx (€)", passo: "0.000001", base: 0.008, nota: "Non visibile alle aziende" },
  { campo: "soglia_crediti_minima", nome: "Soglia minima crediti (€)", passo: "1", base: 50, intero: true },
  { campo: "crediti_bonus_primo_acquisto", nome: "Bonus primo acquisto (€)", passo: "1", base: 20, intero: true },
] as const;

function SmsPricingEditor() {
  const { pricingConfig, isLoadingPricing, savePricing, isSavingPricing } = useSmsSuperAdmin();
  const [form, setForm] = useState<Partial<SmsPricingConfig>>({});
  const current = { ...pricingConfig, ...form };

  const handleSave = async () => {
    if (Object.keys(form).length === 0) { toast.info("Nessuna modifica da salvare"); return; }
    await savePricing(form);
    setForm({});
  };

  if (isLoadingPricing) return <Skeleton className="h-48 w-full" />;

  const prezzo = current.prezzo_per_sms ?? 0.06;
  const margine = prezzo - (current.costo_wholesale_sms ?? 0.008);

  return (
    <>
      <ComandiPagina nuovo={
        <Button className={BOTTONE_NUOVO} onClick={() => void handleSave()} disabled={isSavingPricing || Object.keys(form).length === 0}>
          {isSavingPricing ? <Loader2 className="animate-spin" /> : <Save />}Salva<span className="max-sm:hidden">configurazione</span>
        </Button>} />
      <Riquadro titolo="Configurazione prezzi" nota="Prezzi applicati a tutte le aziende (modifica con attenzione)">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {PREZZI.map((p) => (
            <div key={p.campo} className="space-y-1">
              <Label htmlFor={p.campo} className="text-xs">{p.nome}</Label>
              <Input id={p.campo} type="number" step={p.passo} className="h-9" value={current[p.campo] ?? p.base}
                onChange={(e) => setForm((f) => ({ ...f, [p.campo]: "intero" in p ? parseInt(e.target.value) : parseFloat(e.target.value) }))} />
              {"nota" in p && <p className="text-xs text-muted-foreground">{p.nota}</p>}
            </div>
          ))}
        </div>
        <p className="text-sm">
          Margine stimato per SMS: <strong className="tabular-nums">{margine.toLocaleString("it-IT", { minimumFractionDigits: 3, maximumFractionDigits: 6 })} €</strong>
          <span className="text-muted-foreground"> · {(margine / prezzo * 100).toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}% del prezzo</span>
        </p>
      </Riquadro>
    </>
  );
}

// ─── Pacchetti ────────────────────────────────────────────

function SmsPacchettiEditor() {
  const { pacchetti, isLoadingPacchetti, savePacchetto, isSavingPacchetto } = useSmsSuperAdmin();
  const [editing, setEditing] = useState<Partial<SmsPacchettoCrediti> | null>(null);
  const cambia = (dati: Partial<SmsPacchettoCrediti>) => setEditing((f) => ({ ...f, ...dati }));

  const handleSave = async () => {
    if (!editing) return;
    await savePacchetto(editing as Omit<SmsPacchettoCrediti, "id"> & { id?: string });
    setEditing(null);
  };

  if (isLoadingPacchetti) return <Skeleton className="h-48 w-full" />;

  return (
    <>
      <ComandiPagina nuovo={{ etichetta: "Nuovo pacchetto", breve: "Nuovo", onClick: () => setEditing({ nome: "", importo_eur: 0, crediti_eur: 0, bonus_percentuale: 0, evidenziato: false, attivo: true, ordine: pacchetti.length + 1 }) }} />
      <Riquadro titolo="Pacchetti crediti" nota="Pacchetti disponibili all'acquisto dalle aziende" pieno>
        {pacchetti.length === 0
          ? <p className="py-8 text-center text-sm text-muted-foreground">Nessun pacchetto.</p>
          : <ElencoTabella nome="Pacchetti crediti" righe={pacchetti} chiave={(p) => p.id} classeRiga={(p) => !p.attivo && "text-muted-foreground"}
              comandi={(p) => <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setEditing({ ...p })}>Modifica</Button>}
              colonne={[
                { titolo: "Pacchetto", cella: (p) => p.nome },
                { titolo: "Prezzo", cella: (p) => euro(p.importo_eur), numero: true },
                { titolo: "Crediti", cella: (p) => euro(p.crediti_eur), numero: true },
                { titolo: "Bonus", cella: (p) => p.bonus_percentuale > 0 ? `+${numero(p.bonus_percentuale)}%` : "—", numero: true },
                { titolo: "Consigliato", cella: (p) => p.evidenziato ? "Sì" : "—" },
                { titolo: "Stato", cella: (p) => <Stato tono={p.attivo ? "buono" : "spento"}>{p.attivo ? "Attivo" : "Spento"}</Stato>, telefono: "destra" },
              ]} />}
      </Riquadro>

      <Dialog open={editing !== null} onOpenChange={(aperta) => !aperta && setEditing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{editing?.id ? "Modifica pacchetto" : "Nuovo pacchetto"}</DialogTitle></DialogHeader>
          {editing && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="pacchetto-nome" className="text-xs">Nome</Label>
                  <Input id="pacchetto-nome" value={editing.nome ?? ""} onChange={(e) => cambia({ nome: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pacchetto-importo" className="text-xs">Importo € (prezzo pagato)</Label>
                  <Input id="pacchetto-importo" type="number" step="0.01" value={editing.importo_eur ?? 0} onChange={(e) => cambia({ importo_eur: parseFloat(e.target.value) })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pacchetto-crediti" className="text-xs">Crediti € accreditati</Label>
                  <Input id="pacchetto-crediti" type="number" step="0.01" value={editing.crediti_eur ?? 0} onChange={(e) => cambia({ crediti_eur: parseFloat(e.target.value) })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pacchetto-bonus" className="text-xs">Bonus %</Label>
                  <Input id="pacchetto-bonus" type="number" step="1" value={editing.bonus_percentuale ?? 0} onChange={(e) => cambia({ bonus_percentuale: parseInt(e.target.value) })} />
                </div>
              </div>
              <div className="flex items-center gap-4 text-sm">
                <label className="flex items-center gap-2"><Switch checked={editing.evidenziato ?? false} onCheckedChange={(v) => cambia({ evidenziato: v })} />Consigliato</label>
                <label className="flex items-center gap-2"><Switch checked={editing.attivo ?? true} onCheckedChange={(v) => cambia({ attivo: v })} />Attivo</label>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Annulla</Button>
            <Button onClick={() => void handleSave()} disabled={isSavingPacchetto}>{isSavingPacchetto ? "Salvataggio…" : "Salva"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── Aziende ──────────────────────────────────────────────

function SmsTenantTable() {
  const { tenants, isLoadingTenants } = useSmsSuperAdmin();
  if (isLoadingTenants) return <Skeleton className="h-64 w-full" />;

  return (
    <Riquadro titolo="Aziende con SMS attivo" nota={`${tenants.length} ${tenants.length === 1 ? "azienda" : "aziende"} con modulo SMS`} pieno>
      {tenants.length === 0
        ? <p className="py-8 text-center text-sm text-muted-foreground">Nessuna azienda con SMS attivo</p>
        : <ElencoTabella nome="Aziende con SMS attivo" righe={tenants} chiave={(t) => t.company_id} colonne={[
            { titolo: "Azienda", cella: (t) => t.company_name },
            { titolo: "Numero", cella: (t) => t.numero_e164 ?? "—" },
            { titolo: "Crediti", cella: (t) => euro(t.crediti_wallet), numero: true },
            { titolo: "SMS mese", cella: (t) => numero(t.sms_mese), numero: true },
            { titolo: "Incassato", cella: (t) => euro(t.fatturato_mese), numero: true },
            { titolo: "Costo mio", cella: (t) => euro(t.costo_wholesale_mese), numero: true },
            { titolo: "Margine", cella: (t) => <Stato tono={t.margine_mese >= 0 ? "buono" : "critico"}>{euro(t.margine_mese)}</Stato>, numero: true },
            { titolo: "Margine %", cella: (t) => t.fatturato_mese > 0 ? `${numero(Math.round(t.margine_percentuale))}%` : "—", numero: true },
          ]} />}
    </Riquadro>
  );
}

// ─── Andamento ────────────────────────────────────────────

function SmsPLChart() {
  const { plStats, isLoadingPL } = useSmsSuperAdmin();
  if (isLoadingPL) return <Skeleton className="h-64 w-full" />;
  if (!plStats) return null;

  const chartData = plStats.trend.map((p) => ({ ...p, mese: p.mese.slice(5) })); // "2025-04" → "04"

  return (
    <Riquadro titolo="Andamento ricavi SMS (ultimi 6 mesi)">
      <ResponsiveContainer width="100%" height={220}>
        <LineChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
          <XAxis dataKey="mese" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={50} tickFormatter={(v: number) => `${numero(Math.round(v))} €`} />
          <Tooltip formatter={(v: number) => euro(v)} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line type="monotone" dataKey="fatturato" name="Fatturato" stroke="#f97316" strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </Riquadro>
  );
}

// ─── Pagina ───────────────────────────────────────────────

const SCHEDE = [
  { id: "tenant", label: "Aziende", icon: Building2 },
  { id: "pl", label: "Andamento", icon: Andamento },
  { id: "prezzi", label: "Prezzi", icon: Euro },
  { id: "pacchetti", label: "Pacchetti", icon: Package },
];

export default function SmsSuperAdminPage() {
  const { plStats, isLoadingPL } = useSmsSuperAdmin();
  const [scheda, setScheda] = useState("tenant");

  return (
    <PaginaAzienda titolo="Prezzi e pacchetti SMS" icona={MessageSquare} schede={{ label: "Sezioni SMS", voci: SCHEDE, scelta: scheda, onCambia: setScheda }}>
      <TabsContent value={scheda} className="mt-0 space-y-3">
        <NumeriPagina titolo="Questo mese" inAttesa={isLoadingPL} numeri={[
          { nome: "Aziende attive", valore: plStats?.tenant_attivi ?? 0, spiega: "Con numero +39 attivo" },
          { nome: "SMS inviati", valore: numero(plStats?.sms_totali ?? 0), spiega: "Mese corrente" },
          { nome: "Fatturato", valore: euro(plStats?.fatturato_totale ?? 0), spiega: "Ricariche crediti" },
          { nome: "Margine", valore: euro(plStats?.margine_totale ?? 0), dettaglio: plStats ? `${plStats.margine_percentuale.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}% del fatturato` : undefined },
        ]} />
        {scheda === "tenant" ? <SmsTenantTable /> : scheda === "pl" ? <SmsPLChart /> : scheda === "prezzi" ? <SmsPricingEditor /> : <SmsPacchettiEditor />}
      </TabsContent>
    </PaginaAzienda>
  );
}
