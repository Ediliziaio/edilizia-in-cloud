import { useActionPermissions } from "@/contexts/ActionPermissionsContext";

/** Sender and DNS grants use their own bounded server commands. The generic
 * legacy marketing flag is a fallback, not an additional grant prerequisite. */
export function useEmailSettingsAction(
  action: "email_caselle.4" | "email_caselle.5",
  legacyAllowed: boolean,
) {
  const { decide } = useActionPermissions();
  return decide(action, legacyAllowed, {
    domainAllowed: true,
    legacyScopeAllowed: true,
  }).allowed;
}
