/** Una dashboard senza azienda: la sta caricando chi è entrato come assistenza, oppure non ce n'è una. */
import { Loader2, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function SenzaAzienda() {
  const t = useT();
  const { isImpersonating, impersonatedCompanyId } = useAuth();
  const inArrivo = isImpersonating || impersonatedCompanyId;
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
      {inArrivo ? <Loader2 className="mb-4 h-8 w-8 animate-spin" /> : <Users className="mb-4 h-12 w-12 opacity-50" />}
      <p className="font-medium text-foreground">{inArrivo ? t("Caricamento azienda…") : t("Nessuna azienda selezionata")}</p>
    </div>
  );
}
