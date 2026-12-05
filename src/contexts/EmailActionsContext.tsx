import { createContext, useContext, type ReactNode } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import {
  EMAIL_ACTIONS,
  emailAuthorization,
  type EmailActions,
} from "@/lib/authorization/emailAccess";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// Reused native admin/document composers retain their own route/server guards.
// The official company mailbox installs the verified per-action boundary below.
const inherited = Object.fromEntries(
  Object.keys(EMAIL_ACTIONS).map((key) => [key, true]),
) as EmailActions;
const Context = createContext<EmailActions>(inherited);
export const useEmailActions = () => useContext(Context);
export function CompanyEmailActions({ children }: { children: ReactNode }) {
  const p = usePermissions(),
    { user } = useAuth(),
    t = useT();
  const { decide, loading } = useActionPermissions();
  const access = emailAuthorization(
    p,
    (id, legacy) => decide(id, legacy, { ownerUserId: user?.id }),
    loading,
  );
  if (!access.read)
    return (
      <div role="status" className="p-6">
        {t("Non hai il permesso di consultare questa sezione.")}
      </div>
    );
  return <Context.Provider value={access}>{children}</Context.Provider>;
}
