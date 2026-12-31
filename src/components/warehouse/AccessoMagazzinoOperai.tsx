/**
 * Chi può prelevare dall'app, in un punto solo (31/12/2026).
 *
 * Il permesso stava nella scheda di ogni persona, una alla volta, e quasi nessuna azienda lo trovava. Qui l'elenco
 * degli operai col loro accesso, da cambiare a uno a uno. Scrive la stessa colonna della scheda persona
 * (staff_permissions.magazzino_campo) e nient'altro; il database lo lascia fare solo agli amministratori.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ETICHETTE_MAGAZZINO_CAMPO, LIVELLI_MAGAZZINO_CAMPO, livelloMagazzinoCampo } from "../../../shared/campo-magazzino";

export function AccessoMagazzinoOperai({ companyId }: { companyId: string | null }) {
  const t = useT();
  const { isAdmin, solaLettura } = usePermissions();
  const [aperto, setAperto] = useState(false);
  if (!isAdmin || solaLettura || !companyId) return null;
  return (
    <Dialog open={aperto} onOpenChange={setAperto}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
          <KeyRound aria-hidden="true" className="size-3.5" />{t("Chi può prelevare")}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85dvh] max-w-lg flex-col gap-3">
        <DialogHeader>
          <DialogTitle>{t("Chi può prelevare dall’app")}</DialogTitle>
          <DialogDescription>{t("Con «Inventario e prelievi» l’operaio prende e riporta il materiale dei suoi cantieri. I prezzi non li vede.")}</DialogDescription>
        </DialogHeader>
        {aperto && <Elenco companyId={companyId} />}
      </DialogContent>
    </Dialog>
  );
}

function Elenco({ companyId }: { companyId: string }) {
  const t = useT();
  const qc = useQueryClient();
  const persone = useCompanyStaffUsers(companyId, "all");
  const chiave = ["accesso-magazzino-operai", companyId];
  const accessi = useQuery({
    queryKey: chiave,
    queryFn: async () => {
      const { data, error } = await supabase.from("staff_permissions")
        .select("user_id, magazzino_campo, sola_lettura").eq("company_id", companyId);
      if (error) throw error;
      return data ?? [];
    },
  });
  const cambia = useMutation({
    mutationFn: async ({ id, livello }: { id: string; livello: string }) => {
      const { data, error } = await supabase.from("staff_permissions")
        .update({ magazzino_campo: livelloMagazzinoCampo(livello) }).eq("company_id", companyId).eq("user_id", id).select("user_id");
      if (error) throw error;
      if (!data?.length) throw new Error(t("Il permesso non è stato salvato. Ricarica la pagina e riprova."));
    },
    onSuccess: (_, { id }) => {
      void qc.invalidateQueries({ queryKey: queryKeys.users.detail(id) });
      toast.success(t("Accesso al magazzino aggiornato"));
    },
    onError: (errore: Error) => toast.error(t("Operazione non riuscita"), { description: errore.message }),
    onSettled: () => qc.invalidateQueries({ queryKey: chiave }),
  });

  if (persone.isError || accessi.isError) return (
    <p role="alert" className="text-sm text-destructive">{t("Non riesco a caricare gli operai.")}{" "}
      <Button type="button" variant="link" className="h-auto p-0" onClick={() => { void persone.refetch(); void accessi.refetch(); }}>{t("Riprova")}</Button></p>
  );
  if (!persone.data || !accessi.data) return (
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin" />{t("Carico gli operai…")}</p>
  );
  const permessi = new Map(accessi.data.map(a => [a.user_id, a]));
  const operai = persone.data.filter(p => p.roles?.includes("employee") && permessi.has(p.id));
  if (!operai.length) return <p className="text-sm text-muted-foreground">{t("Nessun operaio ha ancora l’accesso all’app. Si dà da Operai.")}</p>;
  return (
    <ul className="min-h-0 divide-y overflow-y-auto rounded-lg border">
      {operai.map(p => {
        const nome = [p.first_name, p.last_name].filter(Boolean).join(" ") || p.email || t("Operaio");
        const accesso = permessi.get(p.id)!;
        const inCorso = cambia.isPending && cambia.variables?.id === p.id;
        const livello = inCorso ? cambia.variables!.livello : accesso.magazzino_campo ?? "";
        return (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1.5">
            <span className="min-w-0 flex-1 break-words text-sm font-medium">{nome}
              {accesso.sola_lettura && livello === "prelievi" && <span className="block text-xs font-normal text-muted-foreground">{t("È in Sola lettura: vede le giacenze ma non preleva.")}</span>}
            </span>
            <UniformSelect aria-label={t("Accesso al magazzino di {nome}", { nome })} value={livello} disabled={cambia.isPending}
              onChange={event => cambia.mutate({ id: p.id, livello: event.target.value })} className="h-9 w-52 rounded-md text-sm">
              <option value="">{t("Secondo il ruolo")}</option>
              {LIVELLI_MAGAZZINO_CAMPO.map(l => <option key={l} value={l}>{t(ETICHETTE_MAGAZZINO_CAMPO[l])}</option>)}
            </UniformSelect>
          </li>
        );
      })}
    </ul>
  );
}
