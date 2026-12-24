/**
 * Modulo Fotovoltaico: catalogo incentivi (fv_incentivi_catalogo) e parametri di calcolo (fv_parametri_calcolo), che si
 * aggiornano senza pubblicare quando cambia la normativa; secret che servono e consumo della Solar API.
 */

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TabsContent } from "@/components/ui/tabs";
import { UniformSelect } from "@/components/ui/uniform-select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina, PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { BarChart3, ExternalLink, Key, Loader2, Pencil, Settings, Sparkles, Sun } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { toast } from "sonner";

interface IncentivoRow {
  id: string;
  codice: string;
  nome: string;
  descrizione_breve: string | null;
  tipo: string;
  aliquota: number | null;
  plafond_max_eur: number | null;
  durata_anni: number | null;
  cumulabile_con: string[] | null;
  non_cumulabile_con: string[] | null;
  attivo: boolean;
  data_inizio_validita: string | null;
  data_fine_validita: string | null;
  fonte_normativa: string | null;
  link_normativa: string | null;
  ordinamento: number;
}

interface ParametroRow {
  chiave: string;
  valore: number;
  unita: string | null;
  descrizione: string | null;
  categoria: string | null;
  ultima_modifica: string;
}

const SCHEDE = [
  { id: "incentivi", label: "Catalogo incentivi", icon: Sparkles },
  { id: "parametri", label: "Parametri calcolo", icon: Settings },
  { id: "api", label: "API & Secrets", icon: Key },
  { id: "stats", label: "Utilizzo", icon: BarChart3 },
] as const;
type Scheda = (typeof SCHEDE)[number]["id"];

const TIPI_INCENTIVO: Record<string, string> = {
  detrazione_irpef: "Detrazione IRPEF",
  fondo_perduto: "Fondo perduto",
  tariffa_incentivante: "Tariffa incentivante",
  sconto_iva: "Sconto IVA",
  deducibilita_fiscale: "Deducibilità fiscale",
  informativa: "Informativa",
};

const Attesa = () => <div className="flex justify-center py-12"><Loader2 aria-label="Caricamento" className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

function NonLetto({ cosa, riprova }: { cosa: string; riprova: () => void }) {
  return <Avviso critico azioni={<Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={riprova}>Riprova</Button>}>Non riesco a leggere {cosa}.</Avviso>;
}

export default function AdminFvModulo() {
  const [scheda, setScheda] = useState<Scheda>("incentivi");
  return (
    <PaginaAzienda titolo="Modulo Fotovoltaico" icona={Sun}
      schede={{ label: "Sezioni del modulo fotovoltaico", voci: [...SCHEDE], scelta: scheda, onCambia: (id) => setScheda(id as Scheda) }}>
      <TabsContent value={scheda} className="mt-0 space-y-3">
        {scheda === "incentivi" && <TabIncentivi />}
        {scheda === "parametri" && <TabParametri />}
        {scheda === "api" && <TabApiSecrets />}
        {scheda === "stats" && <TabStatistiche />}
      </TabsContent>
    </PaginaAzienda>
  );
}

// ─── TAB Incentivi ──────────────────────────────────────────────────────────
function TabIncentivi() {
  const qc = useQueryClient();
  const { data: incentivi = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-fv-incentivi"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("fv_incentivi_catalogo" as never)
        .select("*")
        .order("ordinamento");
      if (error) throw error;
      return (data as IncentivoRow[]) ?? [];
    },
  });

  const [editing, setEditing] = useState<IncentivoRow | null>(null);

  const upsert = useMutation({
    mutationFn: async (row: Partial<IncentivoRow>) => {
      const { error } = await supabase
        .from("fv_incentivi_catalogo" as never)
        .upsert({ ...row, ultima_modifica: new Date().toISOString() } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-fv-incentivi"] });
      // Sprint 3 #5: invalida anche la cache del modulo cliente per
      // riflettere immediatamente il nuovo stato in wizard.
      qc.invalidateQueries({ queryKey: ["fv", "incentivi-catalogo"] });
      toast.success("Incentivo aggiornato");
      setEditing(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      <ComandiPagina nuovo={{ etichetta: "Nuovo incentivo", breve: "Nuovo", onClick: () => setEditing({} as IncentivoRow) }} />
      {isError ? <NonLetto cosa="il catalogo incentivi" riprova={() => void refetch()} /> : isLoading ? <Attesa /> : (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {incentivi.length === 0 ? <StatoVuoto icona={Sparkles} titolo="Nessun incentivo nel catalogo" /> : (
              <ElencoTabella<IncentivoRow>
                nome="Catalogo incentivi"
                righe={incentivi}
                chiave={(i) => i.id}
                colonne={[
                  { titolo: "Nome", classe: "max-w-72 truncate", suggerimento: (i) => i.descrizione_breve || i.nome, cella: (i) => i.nome },
                  { titolo: "Stato", telefono: "destra", cella: (i) => i.attivo ? <Stato tono="buono">Attivo</Stato> : <Stato tono="spento">Inattivo</Stato> },
                  { titolo: "Codice", classe: "font-mono text-xs", cella: (i) => i.codice },
                  { titolo: "Tipo", cella: (i) => TIPI_INCENTIVO[i.tipo] ?? i.tipo },
                  { titolo: "Aliquota", numero: true, cella: (i) => i.aliquota != null ? `${(i.aliquota * 100).toFixed(0)}%` : "—" },
                  { titolo: "Plafond", numero: true, cella: (i) => i.plafond_max_eur != null ? `${i.plafond_max_eur.toLocaleString("it-IT")} €` : "—" },
                  { titolo: "Durata", cella: (i) => i.durata_anni ? `${i.durata_anni} anni` : "—" },
                  { titolo: "Validità", cella: (i) => i.data_fine_validita ? `Fino al ${new Date(i.data_fine_validita).toLocaleDateString("it-IT")}` : "Senza scadenza" },
                ]}
                comandi={(i) => (
                  <Button variant="ghost" size="icon" className="h-8 w-8" title="Modifica" aria-label={`Modifica ${i.nome}`} onClick={() => setEditing(i)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                )}
              />
            )}
          </CardContent>
        </Card>
      )}

      {editing && (
        <DialogIncentivo
          row={editing}
          onClose={() => setEditing(null)}
          onSave={(r) => upsert.mutate(r)}
          saving={upsert.isPending}
        />
      )}
    </>
  );
}

function DialogIncentivo({
  row,
  onClose,
  onSave,
  saving,
}: {
  row: IncentivoRow;
  onClose: () => void;
  onSave: (r: Partial<IncentivoRow>) => void;
  saving: boolean;
}) {
  const [data, setData] = useState<Partial<IncentivoRow>>(row);
  const update = <K extends keyof IncentivoRow>(k: K, v: IncentivoRow[K]) =>
    setData((d) => ({ ...d, [k]: v }));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{data.id ? "Modifica incentivo" : "Nuovo incentivo"}</DialogTitle>
        </DialogHeader>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <Label>Codice *</Label>
            <Input
              value={data.codice ?? ""}
              onChange={(e) => update("codice", e.target.value.toUpperCase())}
              placeholder="DETR_50_PRIMA"
            />
          </div>
          <div>
            <Label>Nome *</Label>
            <Input value={data.nome ?? ""} onChange={(e) => update("nome", e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <Label>Descrizione breve (massimo 140 caratteri)</Label>
            <Textarea
              value={data.descrizione_breve ?? ""}
              onChange={(e) => update("descrizione_breve", e.target.value)}
              maxLength={140}
              rows={2}
            />
          </div>
          <div>
            <Label>Tipo *</Label>
            <UniformSelect
              className="w-full border rounded-md p-2 text-sm"
              value={data.tipo ?? ""}
              onChange={(e) => update("tipo", e.target.value)}
            >
              <option value="">Seleziona…</option>
              {Object.entries(TIPI_INCENTIVO).map(([valore, nome]) => <option key={valore} value={valore}>{nome}</option>)}
            </UniformSelect>
          </div>
          <div>
            <Label>Aliquota (decimale, es. 0.5 = 50%)</Label>
            <Input
              type="number"
              step="0.001"
              value={data.aliquota ?? ""}
              onChange={(e) => update("aliquota", e.target.value ? Number(e.target.value) : null)}
            />
          </div>
          <div>
            <Label>Plafond max €</Label>
            <Input
              type="number"
              value={data.plafond_max_eur ?? ""}
              onChange={(e) => update("plafond_max_eur", e.target.value ? Number(e.target.value) : null)}
            />
          </div>
          <div>
            <Label>Durata anni</Label>
            <Input
              type="number"
              value={data.durata_anni ?? ""}
              onChange={(e) => update("durata_anni", e.target.value ? Number(e.target.value) : null)}
            />
          </div>
          <div>
            <Label>Inizio validità</Label>
            <Input
              type="date"
              value={data.data_inizio_validita ?? ""}
              onChange={(e) => update("data_inizio_validita", e.target.value || null)}
            />
          </div>
          <div>
            <Label>Fine validità</Label>
            <Input
              type="date"
              value={data.data_fine_validita ?? ""}
              onChange={(e) => update("data_fine_validita", e.target.value || null)}
            />
          </div>
          <div className="sm:col-span-2">
            <Label>Fonte normativa</Label>
            <Input
              value={data.fonte_normativa ?? ""}
              onChange={(e) => update("fonte_normativa", e.target.value)}
              placeholder="Legge 190/2025 art. 1 c. 55"
            />
          </div>
          <div className="sm:col-span-2">
            <Label>Link normativa (URL Gazzetta)</Label>
            <Input
              value={data.link_normativa ?? ""}
              onChange={(e) => update("link_normativa", e.target.value)}
              placeholder="https://www.gazzettaufficiale.it/..."
            />
          </div>
          <div className="sm:col-span-2 flex items-center gap-2">
            <input
              type="checkbox"
              id="attivo"
              checked={data.attivo ?? true}
              onChange={(e) => update("attivo", e.target.checked)}
              className="h-4 w-4"
            />
            <Label htmlFor="attivo">Incentivo attivo (selezionabile dal motore)</Label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Annulla
          </Button>
          <Button onClick={() => onSave(data)} disabled={saving || !data.codice || !data.nome}>
            {saving ? "Salvataggio…" : "Salva"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── TAB Parametri Calcolo ──────────────────────────────────────────────────
function TabParametri() {
  const qc = useQueryClient();
  const { data: parametri = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-fv-parametri"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("fv_parametri_calcolo" as never)
        .select("*")
        .order("categoria")
        .order("chiave");
      if (error) throw error;
      return (data as ParametroRow[]) ?? [];
    },
  });

  const upsert = useMutation({
    mutationFn: async (row: { chiave: string; valore: number }) => {
      const { error } = await supabase
        .from("fv_parametri_calcolo" as never)
        .update({ valore: row.valore, ultima_modifica: new Date().toISOString() } as never)
        .eq("chiave", row.chiave);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-fv-parametri"] });
      // Sprint 3 #5: invalida anche la cache lato wizard
      qc.invalidateQueries({ queryKey: ["fv", "parametri-calcolo"] });
      toast.success("Parametro aggiornato");
    },
  });

  if (isError) return <NonLetto cosa="i parametri di calcolo" riprova={() => void refetch()} />;
  if (isLoading) return <Attesa />;

  return (
    <>
      <p className="text-xs text-muted-foreground">
        Il valore si salva uscendo dal campo e vale subito per i nuovi calcoli: i progetti già emessi mantengono i loro.
      </p>
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {parametri.length === 0 ? <StatoVuoto icona={Settings} titolo="Nessun parametro di calcolo" /> : (
            <ElencoTabella<ParametroRow>
              nome="Parametri di calcolo"
              righe={parametri}
              chiave={(p) => p.chiave}
              colonne={[
                { titolo: "Parametro", classe: "max-w-96 truncate", suggerimento: (p) => p.descrizione, cella: (p) => p.descrizione || p.chiave },
                { titolo: "Categoria", telefono: "destra", classe: "capitalize", cella: (p) => <Stato tono="spento" className="capitalize">{p.categoria ?? "altro"}</Stato> },
                { titolo: "Valore", numero: true, cella: (p) => (
                  <Input
                    // Dopo il salvataggio riparte dal valore nuovo.
                    key={p.valore}
                    type="number"
                    step="0.0001"
                    aria-label={p.descrizione || p.chiave}
                    defaultValue={p.valore}
                    onBlur={(e) => {
                      const v = Number(e.target.value);
                      if (!Number.isFinite(v) || v === p.valore) return;
                      upsert.mutate({ chiave: p.chiave, valore: v });
                    }}
                    className="inline-block h-8 w-28 text-right tabular-nums"
                  />
                ) },
                { titolo: "Unità", cella: (p) => p.unita || "—" },
                { titolo: "Chiave", classe: "font-mono text-xs text-muted-foreground", cella: (p) => p.chiave },
              ]}
            />
          )}
        </CardContent>
      </Card>
    </>
  );
}

// ─── TAB API & Secrets ──────────────────────────────────────────────────────
const SECRET = [
  { chiave: "GOOGLE_SOLAR_API_KEY", uso: "Analisi del tetto dal satellite (10.000 chiamate al mese gratis, poi 5 $ ogni 1.000)", serve: true, link: "https://console.cloud.google.com/apis/library/solar.googleapis.com" },
  { chiave: "GOOGLE_STATIC_MAPS_API_KEY", uso: "Immagini satellitari per il PDF Vendita (28.000 chiamate al mese gratis)", serve: true, link: "https://developers.google.com/maps/documentation/maps-static" },
  { chiave: "MAPBOX_TOKEN", uso: "Mappa interattiva nel passo 4 del percorso (alternativa a Google Maps)", serve: true, link: "https://account.mapbox.com/access-tokens/" },
  { chiave: "OPENAI_API_KEY", uso: "Assistente AI (seconda fase: proposte aggiuntive automatiche, tono delle email)", serve: false, link: null },
];

const FUNZIONI = [
  { nome: "fv-onboarding-cliente", uso: "Validazione e prima verifica degli incentivi" },
  { nome: "fv-solar-api-fetch", uso: "Chiama la Solar API: dati riusati per 180 giorni, controllo della quota, dati di prova senza chiave" },
  { nome: "fv-pvgis-fetch", uso: "Alternativa gratuita PVGIS (dati riusati per 365 giorni)" },
  { nome: "fv-calcolo-finanziario", uso: "Motore completo (NPV, IRR, sensibilità, ipotesi)" },
  { nome: "fv-genera-pdf", uso: "Vendita 12 pagine, Tecnico 6 pagine, Mobile 3 pagine" },
];

function TabApiSecrets() {
  return (
    <>
      <p className="text-xs text-muted-foreground">
        I secret si configurano su Supabase (Project Settings → Edge Functions → Secrets). Se ne manca uno, le funzioni usano dati di prova.
      </p>
      <Riquadro pieno titolo="Secret necessari per il modulo FV" icona={Key}>
        <ElencoTabella
          nome="Secret necessari per il modulo FV"
          righe={SECRET}
          chiave={(k) => k.chiave}
          colonne={[
            { titolo: "Secret", classe: "font-mono text-xs", cella: (k) => k.chiave },
            { titolo: "Stato", cella: (k) => k.serve ? <Stato tono="attenzione">Da configurare</Stato> : <Stato tono="spento">Non necessario</Stato> },
            { titolo: "A cosa serve", telefono: "intera", classe: "max-w-2xl truncate", suggerimento: (k) => k.uso, cella: (k) => k.uso },
          ]}
          comandi={(k) => k.link && (
            <Button asChild variant="ghost" size="icon" className="h-8 w-8">
              <a href={k.link} target="_blank" rel="noopener noreferrer" title="Apri la pagina della chiave" aria-label={`Apri la pagina di ${k.chiave}`}><ExternalLink className="h-3.5 w-3.5" /></a>
            </Button>
          )}
        />
      </Riquadro>
      <Riquadro pieno titolo="Edge function pubblicate">
        <ElencoTabella
          nome="Edge function pubblicate"
          righe={FUNZIONI}
          chiave={(f) => f.nome}
          colonne={[
            { titolo: "Funzione", classe: "font-mono text-xs", cella: (f) => f.nome },
            { titolo: "Cosa fa", telefono: "intera", classe: "max-w-2xl truncate", suggerimento: (f) => f.uso, cella: (f) => f.uso },
          ]}
        />
      </Riquadro>
    </>
  );
}

// ─── TAB Statistiche ────────────────────────────────────────────────────────
function TabStatistiche() {
  const { data: usage = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-fv-solar-usage"],
    queryFn: async () => {
      const meseCorrente = new Date().toISOString().slice(0, 7);
      const { data, error } = await supabase
        .from("fv_solar_api_usage" as never)
        .select("*")
        .eq("mese_anno", meseCorrente);
      if (error) throw error;
      return (data as Array<{ source: string; call_count: number; cost_estimate_eur: number }>) ?? [];
    },
  });

  const stats = useMemo(() => {
    let api = 0, cache = 0, errors = 0, cost = 0;
    for (const r of usage) {
      if (r.source === "api") api += r.call_count;
      else if (r.source === "cache") cache += r.call_count;
      else if (r.source === "error") errors += r.call_count;
      cost += (r.cost_estimate_eur ?? 0) * r.call_count;
    }
    const total = api + cache + errors;
    return { api, cache, errors, total, cost, hitRate: total > 0 ? cache / total : 0 };
  }, [usage]);

  if (isError) return <NonLetto cosa="l'utilizzo della Solar API" riprova={() => void refetch()} />;

  return (
    <>
      <NumeriPagina titolo="Solar API, mese corrente" inAttesa={isLoading} numeri={[
        { nome: "Chiamate totali", valore: stats.total },
        { nome: "Da API", valore: stats.api, spiega: "Gratis fino a 10.000 al mese", tono: stats.api > 8000 ? "attenzione" : undefined },
        { nome: "Da cache", valore: stats.cache, spiega: "Risposte già in memoria: non si pagano" },
        { nome: "Cache usata", valore: `${(stats.hitRate * 100).toFixed(0)}%`, spiega: "Quota delle chiamate servita dalla cache" },
        { nome: "Costo stimato", valore: formatCurrency(stats.cost) },
      ]} />
      {stats.api > 8000 && (
        <Avviso>
          <strong>Quasi al limite gratuito</strong>: superate le 8.000 chiamate Solar API questo mese (gratis fino a 10.000). Le nuove chiamate potrebbero generare costi.
        </Avviso>
      )}
    </>
  );
}
