// src/components/orders/generali/condominio/NuovoCondominioDialog.tsx
// Un palazzo nuovo: il cliente (di solito c'è già, si chiama «Condominio …»), il nome e chi lo amministra.
import { useId, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CampiAmministratore } from "@/components/orders/generali/condominio/CampiAmministratore";
import { ScegliCliente } from "@/components/orders/generali/ScegliCliente";
import { useAuth } from "@/contexts/AuthContext";
import { messaggioGenerale } from "@/hooks/useCommesseGenerali";
import { useCompanyCustomers } from "@/hooks/useCompanyCustomers";
import { useClientiConCondominio, useCreaCondominio, type AmministratoreScelto } from "@/hooks/useCondominio";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomeCliente } from "@/lib/orders/nuovaCommessaProposte";

const PROPOSTI = 5;

export function NuovoCondominioDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const id = useId();
  const navigate = useNavigate();
  const { effectiveCompany } = useAuth();
  const { data: clienti = [] } = useCompanyCustomers(effectiveCompany?.id);
  const { data: giaFatti } = useClientiConCondominio();
  const crea = useCreaCondominio();
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [nomeScritto, setNomeScritto] = useState<string | null>(null);
  const [amministratore, setAmministratore] = useState<AmministratoreScelto>({ id: null, nome: "", telefono: "", email: "" });

  const cliente = clienti.find((c) => c.id === clienteId);
  const nome = nomeScritto ?? (cliente ? nomeCliente(cliente) : "");
  // Si propongono e basta: molti «Condominio …» in anagrafica sono clienti con un lavoro solo.
  const proposti = useMemo(() => {
    const fatti = new Set(giaFatti ?? []);
    return giaFatti ? clienti.filter((c) => /^\s*(condominio|cond\.)/i.test(nomeCliente(c)) && !fatti.has(c.id)) : [];
  }, [clienti, giaFatti]);
  const puo = !!clienteId && !!nome.trim() && !crea.isPending;

  const conferma = () => {
    if (!puo || !clienteId) return;
    crea.mutate({ nome, clienteId, amministratore }, {
      onSuccess: ({ id: nuovo, amministratoreSalvato }) => {
        if (amministratoreSalvato) toast.success(t("Condominio creato"));
        else toast.warning(t("Condominio creato"), { description: t("L'amministratore non si è salvato: riscrivilo dalla pagina.") });
        onClose();
        navigate(`/azienda/ordini/${nuovo}`);
      },
      onError: (e) => toast.error(messaggioGenerale(e, "il condominio")),
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !crea.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); conferma(); }}>
          <DialogHeader>
            <DialogTitle>{t("Nuovo condominio")}</DialogTitle>
            <DialogDescription>{t("Un palazzo con i suoi lavori. I proprietari si aggiungono dopo.")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-cliente`}>{t("Cliente")}</Label>
            <ScegliCliente id={`${id}-cliente`} valore={clienteId} onCambia={setClienteId} consentiNuovo />
            {!clienteId && proposti.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {proposti.slice(0, PROPOSTI).map((c) => (
                  <Button key={c.id} type="button" size="sm" variant="outline" className="h-7 max-w-full px-2 text-xs font-normal" onClick={() => setClienteId(c.id)}><span className="truncate">{nomeCliente(c)}</span></Button>
                ))}
                {proposti.length > PROPOSTI && <span className="text-xs text-muted-foreground">{t("e altri {n}", { n: proposti.length - PROPOSTI })}</span>}
              </div>
            )}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-nome`}>{t("Nome")}</Label>
            <Input id={`${id}-nome`} className="h-9" maxLength={300} value={nome} onChange={(e) => setNomeScritto(e.target.value)} placeholder={t("Condominio Verdi — Via Roma 12")} />
          </div>
          <CampiAmministratore valore={amministratore} onCambia={setAmministratore} />
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={crea.isPending} onClick={onClose}>{t("Annulla")}</Button>
            <Button type="submit" disabled={!puo}>{crea.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}{t("Crea condominio")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
