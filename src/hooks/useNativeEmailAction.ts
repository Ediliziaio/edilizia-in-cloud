import { useAuth } from "@/contexts/AuthContext";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";

/** Additional restriction on a native document or personal-mailbox command.
 * Its native ownership/source decision remains necessary. In particular these
 * routes do not acquire a marketing prerequisite through the mailbox layout. */
export function useNativeEmailAction(action: string, nativeAllowed = true) {
  const { user } = useAuth();
  const { decide } = useActionPermissions();
  return nativeAllowed && decide(action, true, {
    ownerUserId: user?.id,
    domainAllowed: nativeAllowed,
    legacyScopeAllowed: nativeAllowed,
  }).allowed;
}
