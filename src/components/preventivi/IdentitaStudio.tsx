import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  useCompanySalesProfile,
  type CompanySalesProfile,
} from "@/hooks/useCompanySalesProfile";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { AiSalesProfileForm } from "./AiSalesProfileForm";
import { Button } from "@/components/ui/button";

export default function IdentitaStudio({ edit }: { edit: boolean }) {
  const { effectiveCompany: c } = useAuth();
  const t = useT();
  const { profile, save, isSaving, isLoading, isError, retry } =
    useCompanySalesProfile();
  const [draft, setDraft] = useState<CompanySalesProfile | null>(null);
  useSettingsDraftGuard(!!draft);
  if (!c) return null;
  const color = c.brand_primary_color || "#1e3a5f";
  return (
    <section className="grid gap-6 lg:grid-cols-[minmax(240px,1fr)_2fr]">
      <div className="space-y-4">
        <article className="rounded-2xl border bg-white p-6 shadow-sm">
          <div
            className="mb-6 h-2 rounded-full"
            style={{ background: color }}
          />
          {c.logo_url && (
            <img
              src={c.logo_url}
              alt={t("Logo aziendale")}
              className="mb-5 h-16 max-w-full object-contain object-left"
            />
          )}
          <h2 className="text-xl font-semibold">{c.business_name || c.name}</h2>
          <p className="mt-2 break-words text-sm text-muted-foreground">
            {[c.legal_address, c.legal_city, c.email, c.phone]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <div className="mt-6 flex items-center gap-2 text-sm">
            <span
              className="h-5 w-5 rounded-full"
              style={{ background: color }}
            />
            {color}
          </div>
          <div className="mt-6 grid gap-3 border-t pt-4 text-sm font-medium underline underline-offset-4">
            <Link to="/azienda/impostazioni/profilo#logo">
              {t("Profilo aziendale")}
            </Link>
            <Link to="/azienda/impostazioni/branding">
              {t("Marchio e colori")}
            </Link>
          </div>
        </article>
        <p className="text-sm text-muted-foreground">
          {t(
            "I modelli con logo o colori personalizzati mantengono le proprie scelte.",
          )}
        </p>
      </div>
      <div className="rounded-2xl border bg-white p-5">
        <h2 className="text-lg font-semibold">{t("Profilo commerciale")}</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          {t(
            "Questi dati guidano la generazione dei testi. Le offerte già create rimangono invariate.",
          )}
        </p>
        {isError ? (
          <Button variant="outline" onClick={() => void retry()}>
            {t("Riprova")}
          </Button>
        ) : isLoading ? (
          <p role="status">{t("Caricamento…")}</p>
        ) : (
          <>
            <fieldset disabled={!edit || isSaving}>
              <AiSalesProfileForm
                value={draft ?? profile}
                onChange={setDraft}
              />
            </fieldset>
            {edit && (
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <Button
                  variant="outline"
                  disabled={!draft || isSaving}
                  onClick={() => setDraft(null)}
                >
                  {t("Annulla modifiche")}
                </Button>
                <Button
                  disabled={!draft || isSaving}
                  onClick={async () => {
                    if (!draft) return;
                    try {
                      await save(draft);
                      setDraft(null);
                      toast.success(t("Profilo salvato"));
                    } catch {
                      toast.error(t("Salvataggio non riuscito"));
                    }
                  }}
                >
                  {t("Salva profilo")}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
