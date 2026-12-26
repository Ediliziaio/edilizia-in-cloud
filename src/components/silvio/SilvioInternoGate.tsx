import type { ReactNode } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import { silvioInternoAuthorization } from "@/lib/authorization/chatSilvioAccess";
import { AzioneNegataAvviso } from "@/components/authorization/AzioneNegataAvviso";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** La pagina di Silvio solo a chi non ha negato «Aprire il proprio assistente interno». */
export function SilvioInternoGate({ children }: { children: ReactNode }) {
  const t = useT();
  const { apri } = silvioInternoAuthorization(usePermissions());
  if (!apri) return <AzioneNegataAvviso titolo={t("Silvio non disponibile")} />;
  return <>{children}</>;
}
