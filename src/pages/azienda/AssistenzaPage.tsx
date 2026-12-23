/**
 * Assistenza e Manutenzione, stessa casa (27/09/2026, richiesta del founder).
 *
 * Due schede — Assistenza | Manutenzioni — nella cornice comune (`PaginaAzienda`); ognuna porta i suoi
 * pulsanti in testata con `ComandiPagina`. La scheda si sceglie con ?vista=assistenza|manutenzioni, così i
 * collegamenti dalle notifiche e dai vecchi indirizzi aprono quella giusta. Chi vede solo una delle due non
 * ha la barra: va dritto alla sua.
 */
import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { LifeBuoy, Wrench } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const TicketsList = lazy(() => import("@/pages/azienda/TicketsList"));
const ManutenzioneList = lazy(() => import("@/pages/azienda/ManutenzioneList"));

export default function AssistenzaPage() {
  const t = useT();
  const perms = usePermissions();
  const [searchParams, setSearchParams] = useSearchParams();

  const puoAssistenza = perms.canViewTickets === true;
  const puoManutenzione = perms.canViewManutenzione === true;

  const richiesta = searchParams.get("vista");
  const attiva: "assistenza" | "manutenzioni" =
    richiesta === "manutenzioni" && puoManutenzione ? "manutenzioni"
    : richiesta === "assistenza" && puoAssistenza ? "assistenza"
    : puoManutenzione && !puoAssistenza ? "manutenzioni" : "assistenza";

  const vaiA = (v: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("vista", v);
    next.delete("tipo"); // cambiando mondo si azzera il filtro tipo dei ticket
    setSearchParams(next);
  };

  return (
    <PaginaAzienda
      titolo={puoAssistenza && puoManutenzione ? t("Assistenza e manutenzioni") : puoManutenzione ? t("Manutenzioni") : t("Assistenza")}
      icona={LifeBuoy}
      schede={{
        label: t("Assistenza e Manutenzione"),
        voci: [
          ...(puoAssistenza || !puoManutenzione ? [{ id: "assistenza", label: t("Assistenza"), icon: LifeBuoy }] : []),
          ...(puoManutenzione ? [{ id: "manutenzioni", label: t("Manutenzioni"), icon: Wrench }] : []),
        ],
        scelta: attiva,
        onCambia: vaiA,
      }}
    >
      <TabsContent key={attiva} value={attiva} className="mt-0">
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
          {attiva === "manutenzioni" ? <ManutenzioneList /> : <TicketsList />}
        </Suspense>
      </TabsContent>
    </PaginaAzienda>
  );
}
