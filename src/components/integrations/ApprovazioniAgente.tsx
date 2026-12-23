/**
 * «Da approvare» — azioni di un collegamento AI a livello "proponi" (11/12/2026).
 *
 * Un connettore OAuth a livello "proponi" vede e "autorizza" gli strumenti di
 * scrittura come se fosse operativo, ma la scrittura non esegue: finisce in
 * private.agente_azioni_in_attesa (tabella chiusa, nessun accesso diretto) e
 * aspetta qui. Approvata, esegue una sola volta (il server MCP la reclama in
 * modo atomico); rifiutata o scaduta, non esegue mai. Si legge con la RPC
 * agente_azioni_lista e si decide con agente_azione_decidi — mai una select
 * sulla tabella, che non ha grant per nessuno tranne service_role.
 *
 * Riusata identica nell'area azienda (SettingsDaApprovare.tsx, p_ambito
 * "azienda") e nell'area superadmin (dentro AdminSettingsIntegrations.tsx,
 * p_ambito "piattaforma", p_company_id null).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, Clock, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

type Stato = "in_attesa" | "approvata" | "rifiutata" | "scaduta" | "eseguita" | "fallita";

interface AzioneInAttesa {
  id: string;
  tool_name: string;
  args: Record<string, unknown>;
  stato: Stato;
  creato_il: string;
  scadenza: string;
  decisa_da: string | null;
  decisa_il: string | null;
  motivo_rifiuto: string | null;
  completata_il: string | null;
  esito: { error?: string } | null;
}

// Le RPC non sono nei tipi generati (vedi lib/aiConnector.ts e AdminAssistentiAi.tsx).
type RpcLibera = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };
const rpc = supabase as unknown as RpcLibera;

const CAMPI_DESTINATARIO = ["to", "destinatario", "telefono", "numero", "email"];
const CAMPI_CONTENUTO = ["oggetto", "subject", "titolo", "nome", "testo", "messaggio", "corpo", "html", "text", "note", "nota"];

function quando(iso: string): string {
  const d = new Date(iso);
  const minuti = Math.round((Date.now() - d.getTime()) / 60000);
  if (Math.abs(minuti) < 1) return "adesso";
  if (minuti > 0) {
    if (minuti < 60) return `${minuti} min fa`;
    if (minuti < 24 * 60) return `${Math.round(minuti / 60)} h fa`;
    return d.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "2-digit" });
  }
  const tra = -minuti;
  if (tra < 60) return `tra ${tra} min`;
  if (tra < 24 * 60) return `tra ${Math.round(tra / 60)} h`;
  return `il ${d.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" })}`;
}

function RiepilogoAzione({ args }: { args: Record<string, unknown> }) {
  const destinatario = CAMPI_DESTINATARIO.map((c) => args[c]).find((v) => typeof v === "string" && v.trim());
  const righeContenuto = CAMPI_CONTENUTO
    .map((c) => [c, args[c]] as const)
    .filter(([, v]) => typeof v === "string" && v.trim())
    .slice(0, 2);
  const altriCampi = Object.entries(args).filter(
    ([k, v]) => !CAMPI_DESTINATARIO.includes(k) && !CAMPI_CONTENUTO.includes(k) && typeof v !== "object" && v !== null && v !== "",
  );
  return (
    <div className="min-w-0 space-y-0.5 text-xs text-muted-foreground">
      {typeof destinatario === "string" && <p>a <span className="font-medium text-foreground">{destinatario}</span></p>}
      {righeContenuto.map(([k, v]) => (
        <p key={k} className="truncate">{k}: <span className="text-foreground">{String(v).slice(0, 140)}</span></p>
      ))}
      {altriCampi.length > 0 && (
        <p className="truncate">{altriCampi.map(([k, v]) => `${k}: ${String(v)}`).join(" · ")}</p>
      )}
    </div>
  );
}

export function useAzioniInAttesa(companyId: string | null, ambito: "azienda" | "piattaforma") {
  return useQuery({
    queryKey: ["agente-azioni", ambito, companyId],
    queryFn: async (): Promise<AzioneInAttesa[]> => {
      const { data, error } = await rpc.rpc("agente_azioni_lista", { p_company_id: companyId, p_ambito: ambito });
      if (error) throw new Error(error.message);
      return (data ?? []) as AzioneInAttesa[];
    },
    // Niente realtime: la tabella è in `private`, chiusa anche a chi è autenticato.
    // Un controllo ogni 20s basta per una coda di approvazioni, non per una chat.
    refetchInterval: 20_000,
    staleTime: 10_000,
  });
}

function useDecidiAzione(ambito: "azienda" | "piattaforma", companyId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, decisione, motivo }: { id: string; decisione: "approva" | "rifiuta"; motivo?: string }) => {
      const { data, error } = await rpc.rpc("agente_azione_decidi", { p_id: id, p_decisione: decisione, p_motivo: motivo ?? null });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; changed: boolean; stato: string };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["agente-azioni", ambito, companyId] }),
    onError: (e: Error) => toast.error("Non sono riuscito a decidere", { description: e.message }),
  });
}

const BADGE_STATO: Record<Stato, { label: string; className: string }> = {
  in_attesa: { label: "In attesa", className: "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300" },
  approvata: { label: "Approvata, in esecuzione", className: "bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300" },
  eseguita: { label: "Eseguita", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300" },
  rifiutata: { label: "Rifiutata", className: "bg-muted text-muted-foreground" },
  scaduta: { label: "Scaduta", className: "bg-muted text-muted-foreground" },
  fallita: { label: "Fallita", className: "bg-destructive/10 text-destructive" },
};

export default function ApprovazioniAgente({ companyId, ambito }: { companyId: string | null; ambito: "azienda" | "piattaforma" }) {
  const { data: azioni = [], isLoading, error } = useAzioniInAttesa(companyId, ambito);
  const decidi = useDecidiAzione(ambito, companyId);
  const [daRifiutare, setDaRifiutare] = useState<AzioneInAttesa | null>(null);
  const [motivo, setMotivo] = useState("");

  const inAttesa = azioni.filter((a) => a.stato === "in_attesa");
  const decise = azioni.filter((a) => a.stato !== "in_attesa").slice(0, 20);

  if (error) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 p-4 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0" /> Azioni non caricate: {error.message}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-2 p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              In attesa di approvazione {inAttesa.length > 0 && `(${inAttesa.length})`}
            </p>
          </div>
          {isLoading ? (
            <p className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">Caricamento…</p>
          ) : inAttesa.length === 0 ? (
            <p className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
              Nessuna azione in attesa. Un collegamento a livello «proponi» che tenta una scrittura compare qui.
            </p>
          ) : (
            <div className="divide-y rounded-md border">
              {inAttesa.map((a) => (
                <div key={a.id} className="flex flex-wrap items-start gap-3 px-3 py-2.5">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <code className="font-mono text-sm font-medium">{a.tool_name}</code>
                      <span className="text-xs text-muted-foreground">{quando(a.creato_il)} · scade {quando(a.scadenza)}</span>
                    </div>
                    <RiepilogoAzione args={a.args} />
                  </div>
                  <div className="ml-auto flex shrink-0 gap-1.5">
                    <Button
                      size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive"
                      onClick={() => { setDaRifiutare(a); setMotivo(""); }}
                      disabled={decidi.isPending}
                    >
                      <X className="h-3.5 w-3.5" /> Rifiuta
                    </Button>
                    <Button
                      size="sm" className="h-7 gap-1 px-2 text-xs"
                      onClick={() => decidi.mutate({ id: a.id, decisione: "approva" })}
                      disabled={decidi.isPending}
                    >
                      {decidi.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Approva
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {decise.length > 0 && (
        <Card>
          <CardContent className="space-y-2 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Decise di recente</p>
            <div className="divide-y rounded-md border text-xs">
              {decise.map((a) => {
                const badge = BADGE_STATO[a.stato] ?? { label: a.stato, className: "bg-muted text-muted-foreground" };
                return (
                  <div key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                    <code className="font-mono">{a.tool_name}</code>
                    <Badge className={cn("text-[10px]", badge.className)}>{badge.label}</Badge>
                    {a.motivo_rifiuto && <span className="truncate text-muted-foreground">— {a.motivo_rifiuto}</span>}
                    {a.stato === "fallita" && a.esito?.error && (
                      <span className="truncate text-destructive" title={a.esito.error}>— {a.esito.error}</span>
                    )}
                    <span className="ml-auto shrink-0 text-muted-foreground">{quando(a.decisa_il ?? a.creato_il)}</span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      <AlertDialog open={!!daRifiutare} onOpenChange={(o) => !o && setDaRifiutare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rifiutare «{daRifiutare?.tool_name}»?</AlertDialogTitle>
            <AlertDialogDescription>Non eseguirà mai. Puoi scrivere il motivo, utile a chi gestisce il collegamento.</AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea
            value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (facoltativo)"
            className="min-h-20" maxLength={500}
          />
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (daRifiutare) decidi.mutate({ id: daRifiutare.id, decisione: "rifiuta", motivo: motivo.trim() || undefined }); setDaRifiutare(null); }}
            >
              Rifiuta
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
