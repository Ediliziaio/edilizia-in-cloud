/**
 * Gli assistenti AI che le aziende trovano nella loro chat (`ai_personas`): istruzioni, fascia di modello e ruoli che li
 * possono usare. Solo super admin (RLS). Gli assistenti del team sono un'altra cosa e stanno in Operativo.
 */
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Stato } from "@/components/admin/ai-shared/Pezzi";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { Pencil } from "lucide-react";

interface Persona {
  id: string;
  persona_key: string;
  display_name: string;
  short_label: string;
  mission: string;
  system_prompt: string;
  category: string;
  recommended_tier_key: string;
  recommended_model: string | null;
  allowed_tools: string[];
  data_scope: string;
  allowed_roles: string[];
  icon: string;
  color: string;
  enabled: boolean;
  is_system: boolean;
  sort_order: number;
}

interface TierMini {
  tier_key: string;
  tier_label: string;
  customer_label: string;
}

const CATEGORY_LABEL: Record<string, string> = {
  finance: "Amministrazione",
  operations: "Cantiere",
  sales: "Vendite",
  marketing: "Marketing",
  hr: "Personale",
  compliance: "Norme e legale",
  client: "Assistenza ai clienti",
  meta: "Direzione e sistema",
};

const CATEGORY_ORDER = [
  "meta", "finance", "operations", "sales", "client", "marketing", "hr", "compliance",
];

const posto = (categoria: string) => {
  const i = CATEGORY_ORDER.indexOf(categoria);
  return i < 0 ? CATEGORY_ORDER.length : i;
};

export default function AdminSettingsAIPersonas() {
  const [editPersona, setEditPersona] = useState<Persona | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");

  const { data: personas, isLoading, error } = useQuery({
    queryKey: ["ai_personas"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_personas")
        .select("*")
        .order("sort_order");
      if (error) throw error;
      return (data ?? []) as unknown as Persona[];
    },
  });

  const { data: tiers } = useQuery({
    queryKey: ["ai_pricing_tiers_mini"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_pricing_tiers")
        .select("tier_key, tier_label, customer_label")
        .eq("enabled", true)
        .order("sort_order");
      if (error) throw error;
      return (data ?? []) as unknown as TierMini[];
    },
  });

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of personas ?? []) {
      counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
    }
    return counts;
  }, [personas]);

  const visti = useMemo(() => {
    const q = search.toLowerCase();
    return (personas ?? [])
      .filter((p) => (categoryFilter === "all" || p.category === categoryFilter)
        && (!q || [p.display_name, p.short_label, p.persona_key, p.mission].some((t) => t.toLowerCase().includes(q))))
      .sort((a, b) => posto(a.category) - posto(b.category) || a.sort_order - b.sort_order);
  }, [personas, search, categoryFilter]);
  const fascia = useMemo(() => new Map((tiers ?? []).map((t) => [t.tier_key, t.tier_label])), [tiers]);
  const tutti = personas ?? [];

  return (
    <>
      {error && <Avviso critico>Non riesco a leggere gli assistenti: {(error as Error).message}</Avviso>}
      <NumeriPagina inAttesa={isLoading} numeri={[
        { nome: "Assistenti", valore: tutti.length },
        { nome: "Per le aziende", valore: tutti.filter((p) => p.enabled && !p.is_system).length, spiega: "Attivi e visibili nella chat delle aziende" },
        { nome: "Di sistema", valore: tutti.filter((p) => p.is_system).length, spiega: "Lavorano dietro le quinte, non si possono interpellare" },
        { nome: "Modelli costosi", valore: tutti.filter((p) => ["t4_premium", "t5_deep"].includes(p.recommended_tier_key)).length, spiega: "Usano le due fasce più care" },
      ]} />

      <BarraElenco label="Filtra gli assistenti" classeFiltri={FILTRI_A_CAPO} destra={!isLoading && <p className="flex h-8 items-center text-xs text-muted-foreground">{visti.length}{visti.length !== tutti.length ? ` di ${tutti.length}` : ""} assistenti</p>}>
        <CampoRicerca rigaIntera etichetta="Cerca un assistente" placeholder="Nome o compito…" valore={search} onCambia={setSearch} />
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger aria-label="Area" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutte le aree</SelectItem>
            {[...categoryCounts].sort(([a], [b]) => posto(a) - posto(b)).map(([c, n]) => <SelectItem key={c} value={c}>{CATEGORY_LABEL[c] ?? c} ({n})</SelectItem>)}
          </SelectContent>
        </Select>
      </BarraElenco>
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
          ) : visti.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">{tutti.length ? "Nessun assistente con questi filtri." : "Nessun assistente."}</p>
          ) : (
            <ElencoTabella
              nome="Assistenti delle aziende"
              righe={visti}
              chiave={(p) => p.id}
              colonne={[
                { titolo: "Assistente", cella: (p) => p.display_name, suggerimento: (p) => p.persona_key },
                { titolo: "Ruolo", cella: (p) => p.short_label, classe: "max-w-56 truncate", suggerimento: (p) => p.short_label },
                { titolo: "Area", cella: (p) => CATEGORY_LABEL[p.category] ?? p.category },
                { titolo: "Stato", cella: (p) => <Stato tono={!p.enabled ? "spento" : p.is_system ? "neutro" : "buono"}>{!p.enabled ? "Spento" : p.is_system ? "Di sistema" : "Attivo"}</Stato>, telefono: "destra" },
                { titolo: "Fascia", cella: (p) => fascia.get(p.recommended_tier_key) ?? p.recommended_tier_key },
                { titolo: "Modello", cella: (p) => p.recommended_model || "—" },
                { titolo: "Chi può usarlo", cella: (p) => p.allowed_roles.join(", ") || "—", classe: "max-w-56 truncate", suggerimento: (p) => p.allowed_roles.join(", ") },
                { titolo: "Compito", cella: (p) => <TestoLungo testo={p.mission} />, telefono: "intera" },
              ]}
              comandi={(p) => (
                <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Modifica ${p.display_name}`} onClick={() => setEditPersona(p)}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
              )}
            />
          )}
        </CardContent>
      </Card>

      {editPersona && (
        <EditPersonaDialog
          persona={editPersona}
          tiers={tiers ?? []}
          onClose={() => setEditPersona(null)}
        />
      )}
    </>
  );
}

function EditPersonaDialog({
  persona, tiers, onClose,
}: {
  persona: Persona;
  tiers: TierMini[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [displayName, setDisplayName] = useState(persona.display_name);
  const [shortLabel, setShortLabel] = useState(persona.short_label);
  const [mission, setMission] = useState(persona.mission);
  const [systemPrompt, setSystemPrompt] = useState(persona.system_prompt);
  const [tierKey, setTierKey] = useState(persona.recommended_tier_key);
  const [recommendedModel, setRecommendedModel] = useState(persona.recommended_model ?? "");
  const [allowedRoles, setAllowedRoles] = useState(persona.allowed_roles.join(", "));
  const [enabled, setEnabled] = useState(persona.enabled);

  const updateMut = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("ai_personas")
        .update({
          display_name: displayName,
          short_label: shortLabel,
          mission,
          system_prompt: systemPrompt,
          recommended_tier_key: tierKey,
          recommended_model: recommendedModel || null,
          allowed_roles: allowedRoles.split(",").map(r => r.trim()).filter(Boolean),
          enabled,
        })
        .eq("id", persona.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(`Assistente "${displayName}" aggiornato`);
      qc.invalidateQueries({ queryKey: ["ai_personas"] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{persona.display_name}</DialogTitle>
          <DialogDescription>
            Le modifiche valgono dal prossimo messaggio, per tutte le aziende. Codice: {persona.persona_key}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Nome visualizzato</Label>
              <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </div>
            <div>
              <Label>Sottotitolo</Label>
              <Input value={shortLabel} onChange={(e) => setShortLabel(e.target.value)} />
            </div>
          </div>

          <div>
            <Label>Compito, in breve</Label>
            <Textarea rows={2} value={mission} onChange={(e) => setMission(e.target.value)} />
          </div>

          <div>
            <Label>Istruzioni complete per il modello</Label>
            <Textarea
              rows={14}
              className="font-mono text-xs"
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
            />
            <p className="text-xs text-muted-foreground mt-1">
              {systemPrompt.length.toLocaleString("it-IT")} caratteri, circa {Math.round(systemPrompt.length / 4).toLocaleString("it-IT")} token
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Fascia del modello</Label>
              <Select value={tierKey} onValueChange={setTierKey}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {tiers.map(t => (
                    <SelectItem key={t.tier_key} value={t.tier_key}>
                      {t.tier_label} <span className="text-muted-foreground ml-1">({t.customer_label})</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Un modello preciso, al posto della fascia</Label>
              <Input
                placeholder="es. anthropic/claude-haiku-4.5, vuoto per usare la fascia"
                value={recommendedModel}
                onChange={(e) => setRecommendedModel(e.target.value)}
              />
            </div>
          </div>

          <div>
            <Label>Chi può usarlo</Label>
            <Input
              placeholder="super_admin, owner, cfo, ..."
              value={allowedRoles}
              onChange={(e) => setAllowedRoles(e.target.value)}
            />
            <p className="text-xs text-muted-foreground mt-1">
              Codici dei ruoli separati da virgola: solo loro possono usare l'assistente.
            </p>
          </div>

          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <Label>Attivo</Label>
              <p className="text-xs text-muted-foreground">
                Se è spento, le aziende non lo vedono nella chat
              </p>
            </div>
            <Switch aria-label="Attivo" checked={enabled} onCheckedChange={setEnabled} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annulla</Button>
          <Button onClick={() => updateMut.mutate()} disabled={updateMut.isPending}>
            {updateMut.isPending ? "Salvataggio…" : "Salva"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
