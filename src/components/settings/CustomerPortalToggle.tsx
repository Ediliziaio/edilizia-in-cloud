import { useState } from "react";
import { ShieldCheck, ShieldOff, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { MessaggioPerUtente, motivoDelRifiuto, righeToccate } from "@/lib/impostazioni/erroriPerUtente";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Toggle "Area privata clienti".
 *
 * Quando attivo → i clienti creati ricevono un account portale (password + email
 *   di benvenuto opzionali).
 * Quando disattivo → la creazione cliente salva solo l'anagrafica, senza
 *   account auth utilizzabile. I clienti esistenti mantengono l'accesso,
 *   ma non ne vengono più creati di nuovi.
 *
 * Il setting è persistito su `companies.customer_portal_enabled` ed è letto
 * anche lato server-side nell'edge function `create-customer` per forzare
 * il comportamento indipendentemente da cosa invia il client.
 *
 * 23/09/2026 — lo accende e lo spegne SOLO EdiliziaInCloud (super admin), su
 * richiesta dell'azienda: l'azienda vede lo stato ma non può cambiarlo. Lo
 * impone anche il database (trigger su companies), non solo questa pagina.
 * Spento vuol dire nessun accesso per nessun cliente, anche per chi l'aveva.
 */
export function CustomerPortalToggle() {
  const t = useT();
  const { effectiveCompany, refreshAuth, userRoles } = useAuth();
  const puoCambiare = userRoles.includes("super_admin");
  const { toast } = useToast();
  const confirm = useConfirm();

  const initial = (effectiveCompany as { customer_portal_enabled?: boolean } | null)
    ?.customer_portal_enabled === true;

  const [enabled, setEnabled] = useState<boolean>(initial);
  const [isSaving, setIsSaving] = useState(false);

  const handleToggle = async (next: boolean) => {
    if (!effectiveCompany?.id) return;

    // ATTIVAZIONE → doppia conferma. Aprire l'area privata è un'azione sensibile:
    // da quel momento ogni nuovo cliente riceve un account con credenziali di
    // accesso (password + email). Richiediamo DUE conferme esplicite. Se una
    // delle due viene annullata, l'interruttore resta com'era (controllato da
    // `enabled`, che non tocchiamo finché entrambe non sono confermate).
    if (next) {
      const first = await confirm({
        title: t("Attivare l'area privata clienti?"),
        description:
          t("I nuovi clienti riceveranno un account con email e password per accedere al portale privato. Vuoi procedere?"),
        confirmLabel: t("Sì, continua"),
      });
      if (!first) return;
      const second = await confirm({
        title: t("Confermi l'attivazione?"),
        description:
          t("Seconda conferma. Attivando l'area privata, ogni nuovo cliente creato potrà accedere con le proprie credenziali. Confermi definitivamente?"),
        confirmLabel: t("Attiva area privata"),
      });
      if (!second) return;
    }

    setIsSaving(true);
    const previous = enabled;
    setEnabled(next); // ottimistic update

    try {
      const { data, error } = await supabase
        .from("companies")
        .update({ customer_portal_enabled: next } as never)
        .eq("id", effectiveCompany.id)
        .select("id");

      if (error) throw error;
      // Con regole di accesso che non bastano l'aggiornamento non dà errore: non tocca righe.
      if (righeToccate(data) === 0) throw new MessaggioPerUtente(t("Il tuo utente non può modificare i dati dell'azienda: chiedi a un amministratore."));

      toast({
        title: next ? t("Area privata attivata") : t("Area privata disattivata"),
        description: next
          ? t("I nuovi clienti riceveranno un account di accesso al portale.")
          : t("I nuovi clienti verranno creati solo in anagrafica (nessun account)."),
      });

      await refreshAuth();
    } catch (e) {
      setEnabled(previous); // rollback
      toast({
        title: t("Non salvato"),
        description: motivoDelRifiuto(e, t("Impossibile aggiornare l'impostazione.")),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className={`h-10 w-10 rounded-lg flex items-center justify-center shrink-0 ${
            enabled ? "bg-emerald-500/10" : "bg-muted"
          }`}>
            {enabled ? (
              <ShieldCheck className="h-5 w-5 text-emerald-500" />
            ) : (
              <ShieldOff className="h-5 w-5 text-muted-foreground" />
            )}
          </div>
          <div className="min-w-0">
            <Label htmlFor="customer-portal-toggle" className="text-sm font-semibold">
              {t("Area privata clienti")}
            </Label>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t("Consenti ai clienti di accedere al portale privato con email e password.")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isSaving && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          <Switch
            id="customer-portal-toggle"
            data-guide-id="profilo-portale-stato"
            checked={enabled}
            onCheckedChange={handleToggle}
            disabled={isSaving || !puoCambiare}
            aria-label={t("Area privata clienti")}
          />
        </div>
      </div>

      <Separator />

      {enabled ? (
        <Alert data-guide-id="profilo-portale-effetto">
          <ShieldCheck className="h-4 w-4" />
          <AlertDescription className="text-xs">
            {t("L'area privata è")} <strong>{t("attiva")}</strong>{t(". Alla creazione di un cliente verrà generato un account con password; puoi comunque scegliere caso-per-caso se creare l'account o salvare solo l'anagrafica.")}
          </AlertDescription>
        </Alert>
      ) : (
        <Alert data-guide-id="profilo-portale-effetto" variant="default" className="border-orange-300 bg-orange-50/50 dark:bg-orange-900/10">
          <ShieldOff className="h-4 w-4" />
          <AlertDescription className="text-xs">
            {t("L'area privata è")} <strong>{t("disattivata")}</strong>{t(". I clienti sono salvati solo in anagrafica: nessun accesso al portale, nessuna email, nessuna password.")}
            {!puoCambiare && ` ${t("La attiva EdiliziaInCloud su richiesta: scrivi all'assistenza.")}`}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
