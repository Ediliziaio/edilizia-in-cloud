import { useMemo, useState } from "react";
import { PhoneCall } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NewTaskDialog } from "@/components/admin/tasks/NewTaskDialog";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";

/** Dalla riga di un'azienda da seguire al richiamo in agenda, col motivo già scritto. */
export function PianificaRichiamo({ azienda, nome, motivo }: { azienda: string; nome: string; motivo?: string | null }) {
  const { permissions } = useSuperAdminPermissions();
  const [aperto, setAperto] = useState(false);
  const prefill = useMemo(() => ({ companyId: azienda, type: "follow_up" as const, title: `Richiamare ${nome}`, description: motivo ?? undefined }), [azienda, nome, motivo]);
  if (!permissions.can_manage_companies && !permissions.can_manage_tickets) return null;
  return <>
    <Button type="button" variant="ghost" size="icon" className="h-7 w-7" title="Pianifica richiamo" aria-label={`Pianifica richiamo a ${nome}`} onClick={() => setAperto(true)}><PhoneCall /></Button>
    {aperto && <NewTaskDialog open onOpenChange={setAperto} prefill={prefill} />}
  </>;
}
