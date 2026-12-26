/** Impostazioni → Sezioni attive: l'amministratore spegne ciò che l'azienda non usa. */
import { Link } from "react-router-dom";
import { InterruttoriSezioni } from "@/components/sezioni/InterruttoriSezioni";
import { useAuth } from "@/contexts/AuthContext";
import { useStatoPiano } from "@/hooks/useStatoPiano";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { SEZIONI, sezioneNelPiano } from "@/lib/sezioni/catalogo";

export default function SettingsSezioni() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const { stato } = useStatoPiano();
  const fuori = SEZIONI.filter((s) => !sezioneNelPiano(s, stato));
  return (
    // In fondo resta il posto per Silvio: senza, coprirebbe l'ultimo interruttore.
    <div className="md:pb-20"><InterruttoriSezioni
      companyId={effectiveCompany?.id}
      disponibile={(s) => !fuori.includes(s)}
      guida={t("Spegni quello che non usi: sparisce dal menu per tutta l’azienda, i dati restano")}
      nota={fuori.length > 0 && (
        <p className="px-1 text-xs text-muted-foreground">
          {t("Non incluse nel tuo piano:")} {fuori.map((s) => t(s.titolo)).join(", ")}.{" "}
          <Link to="/azienda/impostazioni/abbonamento" className="font-medium text-primary hover:underline">{t("Vedi il piano")}</Link>
        </p>
      )}
    /></div>
  );
}
