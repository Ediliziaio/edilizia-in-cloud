/**
 * Claude e ChatGPT collegati all'area superadmin (25/11/2026): il contenuto dei due popup di Integrazioni.
 *
 * Il server MCP è lo stesso delle aziende (platform-mcp); cambia l'ambito del consenso: sulla pagina di consenso il
 * super admin sceglie «Area superadmin» e il server gli dà gli strumenti di piattaforma.
 *
 * Tre sezioni: come collegare e chi è collegato (con revoca), le azioni da approvare con la pausa di tutti, le ultime
 * azioni. I collegamenti li legge admin_mcp_collegamenti (solo i propri, solo super admin).
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import ApprovazioniAgente, { useAzioniInAttesa } from "@/components/integrations/ApprovazioniAgente";
import PausaCollegamentiAi, { usePausaCollegamenti } from "@/components/integrations/PausaCollegamentiAi";
import { PercorsoCollegamentoAi } from "@/components/integrations/ConnettoreAiPopup";
import { PallinoStato } from "@/components/integrations/StatoCollegamento";
import type { PopupComponentProps } from "@/components/integrations/IntegrationsCatalog";
import { LIVELLI_SUPERADMIN, assistenteDelClient, statoCollegamentoAi, type AssistenteAi } from "@/lib/aiConnector";
import { cn } from "@/lib/utils";

export interface CollegamentoAi {
  id: string;
  client_id: string;
  client_name: string | null;
  ambito: "azienda" | "piattaforma" | string;
  company_id: string | null;
  company_name: string | null;
  livello: string;
  invii: boolean;
  created_at: string;
  last_used_at: string | null;
  chiamate_24h: number;
  errori_24h: number;
}

interface AzioneAi {
  created_at: string;
  strumento: string;
  esito: number;
  durata_ms: number | null;
  collegamento: string;
  azienda: string | null;
}

// Le RPC nuove non sono ancora nei tipi generati.
type RpcLibera = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };
const rpc = supabase as unknown as RpcLibera;
type UntypedFrom = { from: (t: string) => any };

const CHIAVE = ["admin", "assistenti-ai"] as const;
const NOME: Record<AssistenteAi, string> = { claude: "Claude", chatgpt: "ChatGPT", gemini: "Gemini" };
const LIVELLO: Record<string, string> = { operativo: "Operativo", proponi: "Propone", consulente: "Consulente" };

function quando(iso: string | null): string {
  if (!iso) return "mai";
  const d = new Date(iso);
  const minuti = Math.round((Date.now() - d.getTime()) / 60000);
  if (minuti < 1) return "adesso";
  if (minuti < 60) return `${minuti} min fa`;
  if (minuti < 24 * 60) return `${Math.round(minuti / 60)} h fa`;
  return d.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

/** Chi non è ChatGPT (un client sconosciuto, o Gemini che qui non ha una scheda) si vede da Claude: altrimenti non si potrebbe revocare. */
function appartieneA(assistente: AssistenteAi, nome: string | null): boolean {
  return (assistenteDelClient(nome) === "chatgpt" ? "chatgpt" : "claude") === assistente;
}

/** Stato di un assistente nell'area superadmin: scheda e popup dicono la stessa cosa. */
// eslint-disable-next-line react-refresh/only-export-components
export function statoAssistentePiattaforma(assistente: AssistenteAi, collegamenti: CollegamentoAi[]) {
  const suoi = collegamenti
    .filter((c) => c.ambito === "piattaforma" && appartieneA(assistente, c.client_name))
    .map((c) => ({ client_name: NOME[assistente], last_used_at: c.last_used_at }));
  return statoCollegamentoAi(assistente, suoi, []);
}

export function useCollegamentiAi() {
  return useQuery({
    queryKey: [...CHIAVE, "collegamenti"],
    queryFn: async (): Promise<CollegamentoAi[]> => {
      const { data, error } = await rpc.rpc("admin_mcp_collegamenti");
      if (error) throw new Error(error.message);
      return (data ?? []) as CollegamentoAi[];
    },
    staleTime: 30 * 1000,
  });
}

function useUltimeAzioni() {
  return useQuery({
    queryKey: [...CHIAVE, "azioni"],
    queryFn: async (): Promise<AzioneAi[]> => {
      const { data, error } = await rpc.rpc("admin_mcp_ultime_azioni", { p_limite: 50 });
      if (error) throw new Error(error.message);
      return (data ?? []) as AzioneAi[];
    },
    staleTime: 30 * 1000,
  });
}

function useRevoca() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (c: CollegamentoAi) => {
      const { data, error } = await (supabase as unknown as UntypedFrom)
        .from("mcp_oauth_grants")
        .update({ revoked_at: new Date().toISOString() })
        .eq("id", c.id).is("revoked_at", null)
        .select("id").maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) throw new Error("Collegamento non trovato o già revocato");
      // Senza questo, al prossimo collegamento Supabase salterebbe la pagina di
      // consenso e non si potrebbe scegliere di nuovo dove lavora l'assistente.
      const { error: errProvider } = await supabase.auth.oauth.revokeGrant({ clientId: c.client_id }).catch(
        (e: unknown) => ({ error: e as Error }),
      );
      return { consensoProvider: !errProvider };
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: CHIAVE });
      toast.success("Collegamento revocato", {
        description: r.consensoProvider ? undefined : "Se l'assistente si ricollega da solo, rimuovi il connettore anche dalle sue impostazioni.",
      });
    },
    onError: (e: Error) => toast.error("Revoca non riuscita", { description: e.message }),
  });
}

function Collegamento({ assistente }: { assistente: AssistenteAi }) {
  const { data: tutti = [], isLoading, error, refetch } = useCollegamentiAi();
  const revoca = useRevoca();
  const [daRevocare, setDaRevocare] = useState<CollegamentoAi | null>(null);
  const nome = NOME[assistente];
  const collegamenti = tutti.filter((c) => appartieneA(assistente, c.client_name));
  const diPiattaforma = collegamenti.filter((c) => c.ambito === "piattaforma");
  const soloAzienda = diPiattaforma.length === 0 && collegamenti.length > 0;
  const stato = statoAssistentePiattaforma(assistente, collegamenti);
  const { data: inPausa = false } = usePausaCollegamenti(null, "piattaforma");
  const fermo = inPausa && diPiattaforma.length > 0;
  const percorso = (
    <PercorsoCollegamentoAi
      assistente={assistente}
      consenso="Nella pagina di consenso scegli «Area superadmin», il livello e, solo se servono, gli invii reali."
    />
  );

  if (isLoading) return <Loader2 className="size-5 animate-spin text-muted-foreground" />;
  if (error) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm" role="alert">
        <span className="text-destructive">Collegamenti non caricati: {(error as Error).message}</span>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>Riprova</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Dove lavora</p>
          <p className="font-semibold">Area superadmin</p>
        </div>
        <PallinoStato tono={fermo ? "attenzione" : stato.status === "connected" ? "ok" : stato.status === "warning" ? "attenzione" : "spento"}>
          {fermo ? "In pausa: si riattiva da Approvazioni" : stato.status === "disconnected" ? "Non collegato" : stato.detail}
        </PallinoStato>
      </div>

      {collegamenti.length > 0 && (
        <ul className="divide-y rounded-lg border" aria-label={`Collegamenti di ${nome}`}>
          {collegamenti.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {c.client_name ?? "Assistente"}
                  <span className={cn("font-normal", c.ambito === "piattaforma" ? "text-primary" : "text-muted-foreground")}>
                    {" · "}{c.ambito === "piattaforma" ? "Area superadmin" : c.company_name ?? "Azienda"}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {LIVELLO[c.livello] ?? c.livello}
                  {c.invii && <span className="font-medium text-orange-700 dark:text-orange-400"> · invii reali</span>}
                  {" · "}usato {quando(c.last_used_at)} · {c.chiamate_24h} {c.chiamate_24h === 1 ? "chiamata" : "chiamate"}/24h
                  {c.errori_24h > 0 && <span className="text-destructive"> · {c.errori_24h} {c.errori_24h === 1 ? "errore" : "errori"}</span>}
                </p>
              </div>
              <Button
                size="sm" variant="ghost" className="h-8 shrink-0 gap-1 px-2 text-destructive hover:text-destructive"
                disabled={revoca.isPending} onClick={() => setDaRevocare(c)}
              >
                <Unlink className="h-3.5 w-3.5" /> Revoca
              </Button>
            </li>
          ))}
        </ul>
      )}

      {soloAzienda && (
        <p className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900 dark:border-orange-900 dark:bg-orange-950/30 dark:text-orange-200">
          {nome} oggi è collegato a un'azienda. Per portarlo nell'area superadmin revoca prima quel collegamento: altrimenti
          il consenso viene saltato e resta legato all'azienda.
        </p>
      )}

      {diPiattaforma.length === 0 && percorso}

      <div className="divide-y border-t">
        {diPiattaforma.length > 0 && (
          <details className="py-3">
            <summary className="cursor-pointer font-medium">Ricollega o cambia i permessi</summary>
            <p className="my-2 text-muted-foreground">Revoca il collegamento qui sopra, poi rifai i tre passi.</p>
            {percorso}
          </details>
        )}
        <details className="py-3">
          <summary className="cursor-pointer font-medium">Che cosa può fare a ogni livello</summary>
          <ul className="mt-2 space-y-2">
            {LIVELLI_SUPERADMIN.map((l) => (
              <li key={l.id}><span className="font-medium">{l.titolo}.</span> <span className="text-muted-foreground">{l.descrizione}</span></li>
            ))}
          </ul>
        </details>
      </div>

      <AlertDialog open={!!daRevocare} onOpenChange={(o) => !o && setDaRevocare(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revocare {daRevocare?.client_name ?? "l'assistente"}?</AlertDialogTitle>
            <AlertDialogDescription>
              Da subito l'assistente non potrà più leggere né agire
              {daRevocare?.ambito === "piattaforma" ? " nell'area superadmin" : ` su ${daRevocare?.company_name ?? "questa azienda"}`}.
              Per ricollegarlo servirà un nuovo consenso.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (daRevocare) revoca.mutate(daRevocare); setDaRevocare(null); }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Revoca
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Attivita({ assistente }: { assistente: AssistenteAi }) {
  const { data = [], isLoading, error } = useUltimeAzioni();
  const azioni = data.filter((a) => appartieneA(assistente, a.collegamento)).slice(0, 12);
  if (isLoading) return <Loader2 className="size-5 animate-spin text-muted-foreground" />;
  if (error) return <p role="alert" className="text-sm text-destructive">Attività non caricata: {(error as Error).message}</p>;
  return (
    <div className="space-y-2">
      {azioni.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{NOME[assistente]} non ha ancora fatto niente nella piattaforma.</p>
      ) : (
        <ul className="divide-y rounded-lg border text-xs">
          {azioni.map((a, i) => (
            <li key={`${a.created_at}-${i}`} className="flex items-center gap-3 px-3 py-1.5">
              <span className="w-16 shrink-0 text-muted-foreground">{quando(a.created_at)}</span>
              <code className="min-w-0 truncate font-mono">{a.strumento}</code>
              {a.azienda && <span className="min-w-0 truncate text-muted-foreground">{a.azienda}</span>}
              <span className={cn("ml-auto shrink-0", a.esito >= 400 ? "text-destructive" : "text-emerald-600")}>
                {a.esito >= 400 ? `errore ${a.esito}` : "ok"}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Button asChild size="sm" variant="link" className="h-7 px-0 text-xs">
        <Link to="/admin/impostazioni/audit">Registro attività completo</Link>
      </Button>
    </div>
  );
}

function AssistentePopup({ assistente, scheda }: { assistente: AssistenteAi; scheda?: string }) {
  const [attiva, setAttiva] = useState(scheda === "approvazioni" ? "approvazioni" : "collegamento");
  const { data: azioni = [] } = useAzioniInAttesa(null, "piattaforma");
  const inAttesa = azioni.filter((a) => a.stato === "in_attesa").length;
  return (
    <Tabs value={attiva} onValueChange={setAttiva} className="min-w-0">
      <TabsList className="grid w-full grid-cols-3">
        <TabsTrigger value="collegamento" className="max-sm:px-1.5 max-sm:text-xs">Collegamento</TabsTrigger>
        <TabsTrigger value="approvazioni" className="max-sm:px-1.5 max-sm:text-xs">
          Approvazioni
          {inAttesa > 0 && (
            <span className="ml-1.5 rounded-full bg-orange-100 px-1.5 text-[10px] font-medium tabular-nums text-orange-800 dark:bg-orange-950/60 dark:text-orange-300">{inAttesa}</span>
          )}
        </TabsTrigger>
        <TabsTrigger value="attivita" className="max-sm:px-1.5 max-sm:text-xs">Attività</TabsTrigger>
      </TabsList>
      <TabsContent value="collegamento" className="mt-4"><Collegamento assistente={assistente} /></TabsContent>
      <TabsContent value="approvazioni" className="mt-4 space-y-3">
        <p className="text-sm text-muted-foreground">
          Vale per tutti gli assistenti dell'area superadmin: chi è collegato al livello «Propone» non esegue niente finché non approvi qui.
        </p>
        <PausaCollegamentiAi companyId={null} ambito="piattaforma" />
        <ApprovazioniAgente companyId={null} ambito="piattaforma" />
      </TabsContent>
      <TabsContent value="attivita" className="mt-4"><Attivita assistente={assistente} /></TabsContent>
    </Tabs>
  );
}

export function ClaudeAdminPopup({ scheda }: PopupComponentProps) {
  return <AssistentePopup assistente="claude" scheda={scheda} />;
}
export function ChatGptAdminPopup({ scheda }: PopupComponentProps) {
  return <AssistentePopup assistente="chatgpt" scheda={scheda} />;
}
