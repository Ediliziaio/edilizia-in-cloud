// src/components/orders/generali/condominio/AmministratoreDialog.tsx
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CampiAmministratore } from "@/components/orders/generali/condominio/CampiAmministratore";
import { messaggioGenerale } from "@/hooks/useCommesseGenerali";
import { useSalvaAmministratore, type AmministratoreScelto } from "@/hooks/useCondominio";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Amministratore } from "@/lib/orders/generali/condominio";

export function AmministratoreDialog({ generaleId, attuale, onClose }: { generaleId: string; attuale: Amministratore | null; onClose: () => void }) {
  const t = useT();
  const salva = useSalvaAmministratore(generaleId);
  const [a, setA] = useState<AmministratoreScelto>({ id: attuale?.id ?? null, nome: attuale?.nome ?? "", telefono: attuale?.telefono ?? "", email: attuale?.email ?? "" });
  const manda = (v: AmministratoreScelto) => salva.mutate(v, {
    onSuccess: () => { toast.success(t("Modifiche salvate")); onClose(); },
    onError: (e) => toast.error(messaggioGenerale(e, "l'amministratore")),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !salva.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (a.nome.trim() && !salva.isPending) manda(a); }}>
          <DialogHeader>
            <DialogTitle>{t("Amministratore del condominio")}</DialogTitle>
            <DialogDescription>{t("Chi segue il palazzo: a lui va la divisione della spesa.")}</DialogDescription>
          </DialogHeader>
          <CampiAmministratore valore={a} onCambia={setA} />
          <DialogFooter className="gap-2">
            {attuale && <Button type="button" variant="ghost" className="sm:mr-auto" disabled={salva.isPending} onClick={() => manda({ id: null, nome: "", telefono: "", email: "" })}>{t("Togli")}</Button>}
            <Button type="button" variant="outline" disabled={salva.isPending} onClick={onClose}>{t("Annulla")}</Button>
            <Button type="submit" disabled={!a.nome.trim() || salva.isPending}>{salva.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}{t("Salva")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
