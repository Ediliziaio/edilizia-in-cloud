import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { fetchAuthorizationOrganization } from "@/lib/authorization/api";
import { AuthorizationWorkspace } from "@/components/users/AuthorizationWorkspace";
import { Button } from "@/components/ui/button";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** A bounded permission-management page. No full profiles, credentials,
 * sessions, payroll or user-management roles are loaded for a delegate. */
export default function SettingsDelegatedPermissions() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const { userId } = useParams();
  const navigate = useNavigate();
  const [dirty, setDirty] = useState(false);
  const canLeave = useSettingsDraftGuard(dirty);
  const companyId = effectiveCompany?.id;
  const organization = useQuery({
    queryKey: ["authorization-organization", companyId],
    queryFn: ({ signal }) => fetchAuthorizationOrganization(companyId!, signal),
    enabled: !!companyId,
    staleTime: 30_000,
    retry: 1,
  });
  const people =
    organization.data?.people.filter(
      (person) =>
        person.user_id &&
        organization.data?.manageableUserIds?.includes(person.user_id),
    ) ?? [];
  const selected =
    people.find((person) => person.user_id === userId) ??
    (!userId ? people[0] : undefined);
  const open = (id: string) => {
    if (canLeave()) {
      setDirty(false);
      navigate(`/azienda/impostazioni/permessi-team/${id}`);
    }
  };
  if (!companyId || organization.isPending)
    return <p role="status">{t("Caricamento dei collaboratori…")}</p>;
  if (organization.isError)
    return (
      <div role="alert" className="space-y-3 rounded-xl border p-5">
        <p>
          {t(
            "Non è disponibile una delega per gestire i permessi di questo team, oppure la verifica non è riuscita.",
          )}
        </p>
        <Button variant="outline" onClick={() => void organization.refetch()}>
          {t("Riprova")}
        </Button>
      </div>
    );
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">{t("Permessi del mio team")}</h2>
        <p className="text-sm text-muted-foreground">
          {t(
            "Gestisci le attività comprese nella tua delega. La posizione nel Personale e gli ambiti autorizzati vengono verificati dal server a ogni salvataggio.",
          )}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {people.map((person) => (
          <Button
            key={person.id}
            variant={
              person.user_id === selected?.user_id ? "default" : "outline"
            }
            size="sm"
            onClick={() => open(person.user_id!)}
          >
            {person.nome} {person.cognome}
          </Button>
        ))}
      </div>
      {selected?.user_id ? (
        <AuthorizationWorkspace
          key={`${companyId}:${selected.user_id}`}
          companyId={companyId}
          userId={selected.user_id}
          userName={`${selected.nome} ${selected.cognome}`}
          onDirtyChange={setDirty}
          onOpenPerson={(id) => {
            if (people.some((person) => person.user_id === id)) open(id);
          }}
        />
      ) : (
        <p className="rounded-xl border p-5">
          {t(
            "Questa persona non rientra tra i collaboratori di cui puoi gestire i permessi. Le deleghe e le assegnazioni restano sotto il controllo dell’amministratore.",
          )}
        </p>
      )}
    </div>
  );
}
