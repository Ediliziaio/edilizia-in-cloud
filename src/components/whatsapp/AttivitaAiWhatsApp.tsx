// «Attività AI» dentro le pagine WhatsApp e WhatsApp Locale (07/12/2026):
// la stessa schermata dell'Assistente AI, ma solo con quello che fa il bot su
// WhatsApp (messaggi letti, foto e bolle, vocali, risposte, conferme, errori).
// Le attività non dicono da quale numero arrivano: si vedono insieme quelle dei
// numeri Meta e Locale dell'azienda.
import { lazy, Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useAttivitaAi } from "@/hooks/useAttivitaAi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const AttivitaAiTab = lazy(() => import("@/pages/azienda/impostazioni/AttivitaAiTab"));

export default function AttivitaAiWhatsApp() {
  const t = useT();
  const dati = useAttivitaAi(true);
  return (
    <div className="space-y-3">
      <p className="rounded-xl border-l-4 border-primary bg-primary/5 px-4 py-3 text-sm text-foreground">
        {t("Tutto quello che fa Silvio su WhatsApp, in diretta: messaggi letti, foto e bolle, vocali, risposte, conferme ed errori, con i passaggi di ogni attività.")}
      </p>
      <Suspense fallback={<Skeleton className="h-80 w-full rounded-xl" />}>
        <AttivitaAiTab key={dati.ambito} dati={dati} flussoFisso="whatsapp" titolo={t("Attività AI su WhatsApp")} />
      </Suspense>
    </div>
  );
}
