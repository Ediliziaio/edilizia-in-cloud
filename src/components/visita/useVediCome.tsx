import { Suspense, useState, type ReactNode } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { visitaInCorso } from "@/lib/visita/visita";
import type { PersonaDaVedere } from "./FinestraVediCome";

const FinestraVediCome = lazyWithRetry(() => import("./FinestraVediCome"));
const RegistroVisite = lazyWithRetry(() => import("./RegistroVisite"));

/**
 * Il pulsante c'è solo per l'amministratore dell'azienda; chi si può vedere davvero lo decide il database, che nella
 * finestra dà il motivo. Il superadmin ha già il suo «Visualizza come», che resta com'era.
 */
export function useVediCome() {
  const { user, role, isImpersonating } = useAuth();
  const { isAdmin } = usePermissions();
  const [persona, setPersona] = useState<PersonaDaVedere | null>(null);
  const [registro, setRegistro] = useState(false);
  const disponibile = isAdmin && role !== "super_admin" && !isImpersonating && !visitaInCorso();

  const finestre: ReactNode = disponibile && (persona || registro) ? (
    <Suspense fallback={null}>
      {persona && <FinestraVediCome persona={persona} onChiudi={() => setPersona(null)} />}
      {registro && <RegistroVisite onChiudi={() => setRegistro(false)} />}
    </Suspense>
  ) : null;

  return {
    disponibile,
    puoVedere: (u: { id: string; effectiveRole?: string | null; is_blocked?: boolean | null }) =>
      disponibile && u.id !== user?.id && !u.is_blocked && !!u.effectiveRole && u.effectiveRole !== "company_admin",
    apri: setPersona,
    apriRegistro: () => setRegistro(true),
    finestre,
  };
}
