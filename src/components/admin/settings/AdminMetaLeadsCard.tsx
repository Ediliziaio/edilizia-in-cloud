/**
 * Facebook e Instagram per i brand della piattaforma (19/09/2026).
 *
 * «I lead delle mie sponsorizzate vorrei che finissero nell'area del
 * superadmin, per il brand mio, separata dalle aziende.» Il collegamento
 * Facebook esisteva solo nelle impostazioni di un'azienda: la pagina «Flo»
 * era rimasta agganciata a Demo Azienda, col collegamento scaduto dall'08/06,
 * e i lead si fermavano lì.
 *
 * Qui lo stesso wizard delle aziende (login Facebook → pagine → moduli →
 * pipeline) lavora per il CRM della piattaforma: i lead diventano contatti e
 * opportunità in /admin/marketing, nella pipeline del brand scelta per ogni
 * modulo.
 *
 * Dal 22/12/2026 sta tutto qui: la voce di menu «Moduli lead Meta» (la pagina delle aziende rimontata nel superadmin)
 * è stata tolta, e i contatti per modulo, l'importazione dei passati e la regola dei rientri sono qui. È il contenuto
 * del popup «Facebook e Instagram» di Integrazioni; i due dialoghi (collegamento e «Risolvi problemi») li apre anche
 * la pagina, dal menu della scheda e da «Da sistemare».
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { PallinoStato } from "@/components/integrations/StatoCollegamento";
import { MetaIntegrationWizard } from "@/components/integrations/MetaIntegrationWizard";
import { MetaTroubleshootDialog } from "@/components/integrations/MetaTroubleshootDialog";
import { MetaCompanyProvider } from "@/components/integrations/metaCompanyContext";
import { RientroLeadCard } from "@/components/integrations/RientroLeadCard";
import { queryKeys } from "@/lib/queryKeys";
import ModuliMetaPiattaforma from "./ModuliMetaPiattaforma";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import type { Integration, MetaWizardStep } from "@/types/integrations";

const PIATTAFORMA = PLATFORM_ADMIN_COMPANY_ID;

function statoCollegamento(i: Integration | null): { testo: string; tono: "ok" | "attenzione" | "spento" } {
  if (!i) return { testo: "Non collegato", tono: "spento" };
  if (i.status === "connected") return { testo: "Collegato", tono: "ok" };
  if (i.status === "token_expired") return { testo: "Collegamento scaduto", tono: "attenzione" };
  if (i.status === "error") return { testo: "Collegamento in errore", tono: "attenzione" };
  return { testo: "Non collegato", tono: "spento" };
}

/** Il collegamento Meta della piattaforma: mai quello dell'azienda in cui si sta lavorando. */
export function useIntegrazioneMetaPiattaforma() {
  return useQuery({
    queryKey: queryKeys.metaForms.integration(PIATTAFORMA),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("integrations")
        .select("*")
        .eq("company_id", PIATTAFORMA)
        .eq("provider", "meta")
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as Integration | null;
    },
  });
}

/** Collegamento guidato e «Risolvi problemi», al lavoro per la piattaforma. */
export function DialoghiMetaPiattaforma({
  passo, setPasso, problemiAperto, setProblemiAperto, integrazione, disconnetti = false,
}: {
  /** null = collegamento guidato chiuso; altrimenti il passo da cui aprirlo. */
  passo: MetaWizardStep | null;
  setPasso: (passo: MetaWizardStep | null) => void;
  problemiAperto: boolean;
  setProblemiAperto: (aperto: boolean) => void;
  integrazione: Integration | null;
  /** Si apre già sulla conferma di disconnessione. */
  disconnetti?: boolean;
}) {
  const queryClient = useQueryClient();
  return (
    <MetaCompanyProvider companyId={PIATTAFORMA}>
      <MetaIntegrationWizard
        open={passo !== null}
        onOpenChange={(aperto) => { if (!aperto) setPasso(null); }}
        integration={integrazione}
        initialStep={passo ?? undefined}
        openDisconnect={disconnetti}
        onComplete={() => { void queryClient.invalidateQueries({ queryKey: queryKeys.metaForms.all }); }}
      />
      <MetaTroubleshootDialog
        open={problemiAperto}
        onOpenChange={setProblemiAperto}
        integration={integrazione}
        onReconnect={() => { setProblemiAperto(false); setPasso("oauth"); }}
      />
    </MetaCompanyProvider>
  );
}

export default function AdminMetaLeadsCard() {
  const [passo, setPasso] = useState<MetaWizardStep | null>(null);
  // «Risolvi problemi»: permessi, pagine mancanti e recupero dei lead degli
  // ultimi giorni — quelli rimasti fermi mentre la pagina era altrove.
  const [problemiAperto, setProblemiAperto] = useState(false);
  const integrazioneQ = useIntegrazioneMetaPiattaforma();
  const integrazione = integrazioneQ.data ?? null;
  const stato = statoCollegamento(integrazione);
  const collegato = integrazione?.status === "connected";

  return (
    <div className="space-y-3">
      {integrazioneQ.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Controllo il collegamento…
        </div>
      ) : integrazioneQ.isError ? (
        <p className="text-sm text-destructive">
          Non riesco a leggere il collegamento: {(integrazioneQ.error as Error)?.message}
        </p>
      ) : (
        <>
          <PallinoStato tono={stato.tono}>{stato.testo}</PallinoStato>
          {integrazione ? (
            <ModuliMetaPiattaforma integrationId={integrazione.id} collegato={collegato} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Accedi con Facebook, scegli le pagine dei tuoi brand e i moduli: per ogni modulo decidi in quale pipeline
              entrano i lead (Marketing Edile, Edilizia.io, Florin Andriciuc…).
            </p>
          )}
        </>
      )}

      <div className="flex flex-wrap gap-2">
        {!collegato ? (
          <Button size="sm" onClick={() => setPasso("oauth")} disabled={integrazioneQ.isLoading}>
            {integrazione ? "Ricollega Facebook" : "Collega con Facebook"}
          </Button>
        ) : (
          <>
            <Button size="sm" onClick={() => setPasso("pages")}>Pagine</Button>
            <Button size="sm" variant="outline" onClick={() => setPasso("forms")}>Moduli e pipeline</Button>
            <Button size="sm" variant="outline" onClick={() => setProblemiAperto(true)}>
              Recupera lead e risolvi problemi
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPasso("oauth")}>Ricollega</Button>
          </>
        )}
      </div>

      {integrazione && (
        <RientroLeadCard
          key={`${integrazione.rientro_lead_modo ?? "off"}:${integrazione.rientro_lead_giorni ?? 90}`}
          integration={integrazione}
          canManage
        />
      )}

      <DialoghiMetaPiattaforma
        passo={passo}
        setPasso={setPasso}
        problemiAperto={problemiAperto}
        setProblemiAperto={setProblemiAperto}
        integrazione={integrazione}
      />
    </div>
  );
}
