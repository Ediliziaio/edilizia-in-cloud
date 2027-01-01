/**
 * Gli avvisi di un collega, dalla sua scheda: gli stessi interruttori che vede lui nella pagina Notifiche.
 * Fino al 01/01/2027 qui c'era una griglia di venti eventi per tre canali che nessuna funzione leggeva.
 */
import { useParams } from "react-router-dom";
import { AvvisiPerEvento } from "@/components/notifications/AvvisiPerEvento";
import { useAuth } from "@/contexts/AuthContext";
import { usePersoneAuthorization } from "@/hooks/usePersoneAuthorization";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function UserNotificationsTab() {
  const t = useT();
  const { userId } = useParams<{ userId: string }>();
  const { user } = useAuth();
  // Le proprie preferenze sono di ognuno; quelle di un collega chiedono «Gestire notifiche dei colleghi».
  const persone = usePersoneAuthorization();
  const puoSalvare = userId === user?.id || persone.notifiche;
  return (
    <div className="max-w-3xl space-y-3">
      {!puoSalvare && <p className="text-sm text-muted-foreground">{t("Le notifiche dei colleghi non le puoi cambiare.")}</p>}
      <AvvisiPerEvento userId={userId} soloLettura={!puoSalvare} />
    </div>
  );
}
