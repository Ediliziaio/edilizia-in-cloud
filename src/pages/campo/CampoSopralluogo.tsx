import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useFieldSurveyAccess } from "@/hooks/useFieldSurveys";
import { SurveyAccessContext } from "@/contexts/SurveyAccessContext";
import SopralluogoEditor from "@/pages/azienda/sopralluoghi/SopralluogoEditor";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
export default function CampoSopralluogo() {
  const { id } = useParams<{ id: string }>();
  const access = useFieldSurveyAccess(id || null);
  const qc = useQueryClient();
  const t = useT();
  // Drop cached technical data when authorization is revoked, never render stale details.
  useEffect(() => {
    if ((access.data?.can_view === false || access.isError) && id)
      qc.removeQueries({ queryKey: ["sopralluogo", id] });
  }, [access.data?.can_view, access.isError, id, qc]);
  if (!id || access.isError)
    return (
      <div role="alert" className="p-5">
        {t("Impossibile verificare l’accesso.")}{" "}
        <Button onClick={() => void access.refetch()}>{t("Riprova")}</Button>
      </div>
    );
  if (access.isPending)
    return (
      <p role="status" className="p-5">
        {t("Verifico l’assegnazione…")}
      </p>
    );
  if (!access.data?.can_view)
    return (
      <section className="space-y-4 rounded-2xl border bg-background p-5">
        <p role="alert" data-guida-rilievo="avviso">
          {t("Sopralluogo non disponibile: serve un’assegnazione autorizzata dall’ufficio.")}
        </p>
        <Button asChild className="min-h-11">
          <Link data-guida-rilievo="elenco" to="/campo/sopralluoghi">{t("Torna ai sopralluoghi")}</Link>
        </Button>
      </section>
    );
  return (
    <SurveyAccessContext.Provider
      value={{ field: true, canEdit: access.data.can_edit }}
    >
      <SopralluogoEditor />
    </SurveyAccessContext.Provider>
  );
}
