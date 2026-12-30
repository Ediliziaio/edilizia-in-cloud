import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ClienteCombobox } from "./ClienteCombobox";
import { useCompanyCustomers } from "@/hooks/useCompanyCustomers";
import { saveAuthorizedOrder } from "@/lib/authorization/orders";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Change only the job's customer link. No access to the full customer editor,
 * financial fields, assignments or other header changes is implied. */
export function OrderCustomerChange({
  companyId,
  orderId,
  version,
  customerId,
  canEdit,
  onSaved,
}: {
  companyId: string;
  orderId: string;
  version: number;
  customerId: string | null;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false),
    [selected, setSelected] = useState(customerId ?? ""),
    [expectedVersion, setExpectedVersion] = useState(version);
  const customers = useCompanyCustomers(companyId, open);
  const save = useMutation({
    mutationFn: async () => {
      if (
        !canEdit ||
        !selected ||
        selected === customerId ||
        !customers.data?.some((c) => c.id === selected)
      )
        throw new Error(t("Seleziona un cliente"));
      await saveAuthorizedOrder({
        companyId,
        orderId,
        version: expectedVersion,
        patch: { customer_id: selected },
      });
    },
    onSuccess: () => {
      setOpen(false);
      // La scheda del cliente di prima e di quello nuovo, se già lette, vanno rilette.
      void queryClient.invalidateQueries({ queryKey: ["scheda-cliente"] });
      onSaved();
    },
  });
  const changeOpen = (next: boolean) => {
    if (save.isPending) return;
    if (next) {
      setSelected(customerId ?? "");
      setExpectedVersion(version);
      save.reset();
    }
    setOpen(next);
  };
  return (
    <>
      {canEdit && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`${t("Cliente")}: ${t("Modifica")}`}
          disabled={!Number.isInteger(version)}
          onClick={() => changeOpen(true)}
        >
          {t("Modifica")}
        </Button>
      )}
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogContent
          className="sm:max-w-lg"
          onInteractOutside={(e) => {
            if (save.isPending) e.preventDefault();
          }}
          onEscapeKeyDown={(e) => {
            if (save.isPending) e.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("Cliente")}</DialogTitle>
            <DialogDescription>{t("Seleziona un cliente")}</DialogDescription>
          </DialogHeader>
          {customers.isLoading ? (
            <p role="status">{t("Caricamento clienti…")}</p>
          ) : customers.isError ? (
            <div role="alert">
              <p>{t("Clienti non caricati.")}</p>
              <Button
                type="button"
                variant="outline"
                onClick={() => void customers.refetch()}
              >
                {t("Riprova")}
              </Button>
            </div>
          ) : (
            <fieldset
              disabled={save.isPending || !canEdit}
              className="flex min-w-0"
            >
              <ClienteCombobox
                clienti={customers.data ?? []}
                value={selected}
                onChange={setSelected}
              />
            </fieldset>
          )}
          {save.isError && (
            <p role="alert" className="text-sm text-destructive">
              {messaggioErrore(save.error, t("Salvataggio non riuscito"))}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={save.isPending}
              onClick={() => changeOpen(false)}
            >
              {t("Annulla")}
            </Button>
            <Button
              type="button"
              disabled={
                !canEdit ||
                save.isPending ||
                customers.isLoading ||
                customers.isError ||
                !selected ||
                selected === customerId
              }
              onClick={() => save.mutate()}
            >
              {t("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
