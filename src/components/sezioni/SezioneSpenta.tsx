/** Chi arriva da un vecchio link a una sezione spenta: cosa è successo e, per l'amministratore, come riaprirla. */
import { Link, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useImpostaSezione } from "@/hooks/useSezioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { sezioneDiIndirizzo } from "@/lib/sezioni/catalogo";
import { userErrorMessage } from "@/lib/userErrorMessage";

export function SezioneSpenta() {
  const t = useT();
  const { pathname } = useLocation();
  const { effectiveCompany } = useAuth();
  const { isAdmin } = usePermissions();
  const imposta = useImpostaSezione(effectiveCompany?.id);
  const s = sezioneDiIndirizzo(pathname);
  if (!s) return null;
  const nome = t(s.titolo);
  return (
    <section aria-labelledby="sezione-spenta" className="mx-auto mt-[8vh] flex max-w-md flex-col items-center rounded-2xl border bg-card px-6 py-8 text-center shadow-sm">
      <span aria-hidden="true" className="flex h-12 w-12 items-center justify-center rounded-xl bg-muted text-muted-foreground"><s.icona className="h-6 w-6" /></span>
      <h1 id="sezione-spenta" className="mt-4 text-lg font-bold text-[color:var(--testo-titolo)]">{t("{nome}: sezione spenta", { nome })}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {isAdmin ? t("L’azienda ha scelto di non usarla. I dati ci sono ancora: se la riaccendi ritrovi tutto.") : t("L’azienda ha scelto di non usarla. Se ti serve, chiedi a un amministratore di riaccenderla.")}
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {isAdmin && (
          <Button disabled={imposta.isPending} onClick={() => imposta.mutate({ id: s.id, accesa: true }, {
            onSuccess: () => toast.success(t("{nome}: accesa", { nome })),
            onError: (e) => toast.error(t("Non salvato: {nome} è rimasta com’era", { nome }), { description: userErrorMessage(e) }),
          })}>{t("Riaccendi")}</Button>
        )}
        <Button asChild variant="outline"><Link to="/azienda/attivita">{t("Torna alle attività")}</Link></Button>
      </div>
    </section>
  );
}
