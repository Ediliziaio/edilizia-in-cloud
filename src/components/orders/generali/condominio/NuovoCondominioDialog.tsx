// src/components/orders/generali/condominio/NuovoCondominioDialog.tsx
// Un palazzo nuovo: il cliente (di solito c'è già, si chiama «Condominio …»), il nome e chi lo amministra.
import { useId, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CampiAmministratore } from "@/components/orders/generali/condominio/CampiAmministratore";
import { CampoCreazione, RiquadroCreazione, TipoScelto } from "@/components/orders/generali/creazione/ElementiCreazione";
import { ScegliCliente } from "@/components/orders/generali/ScegliCliente";
import { useAuth } from "@/contexts/AuthContext";
import { messaggioGenerale } from "@/hooks/useCommesseGenerali";
import { useCompanyCustomers } from "@/hooks/useCompanyCustomers";
import { useClientiConCondominio, useCreaCondominio, type AmministratoreScelto } from "@/hooks/useCondominio";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomeCliente } from "@/lib/orders/nuovaCommessaProposte";
import { cn } from "@/lib/utils";

const PROPOSTI = 5;

export function NuovoCondominioDialog({ onClose, onCambiaTipo }: { onClose: () => void; onCambiaTipo?: () => void }) {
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

  const mancano = [...(clienteId ? [] : [t("il cliente")]), ...(nome.trim() ? [] : [t("il nome")])];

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
      <DialogContent ampiezza="modulo" struttura="contenuta">
        <DialogHeader>
          <DialogTitle>{t("Nuovo condominio")}</DialogTitle>
          <DialogDescription className="sr-only">{t("Un palazzo con i suoi lavori. I proprietari si aggiungono dopo.")}</DialogDescription>
        </DialogHeader>
        <form className="commessa-modal-form" aria-busy={crea.isPending} onSubmit={(e) => { e.preventDefault(); conferma(); }}>
          <DialogBody>
            <fieldset disabled={crea.isPending} className="min-w-0 space-y-4">
              <TipoScelto modello="condominio" onCambia={onCambiaTipo} disabled={crea.isPending} />
              <div className="grid items-start gap-4 md:grid-cols-2">
                <RiquadroCreazione titolo={t("Dati principali")}>
                  <CampoCreazione id={`${id}-cliente`} etichetta={t("Cliente")} obbligatorio>
                    <ScegliCliente id={`${id}-cliente`} valore={clienteId} onCambia={setClienteId} consentiNuovo />
                  </CampoCreazione>
                  <CampoCreazione id={`${id}-nome`} etichetta={t("Nome")} obbligatorio>
                    <Input id={`${id}-nome`} className="h-9" maxLength={300} value={nome} onChange={(e) => setNomeScritto(e.target.value)} placeholder={t("Condominio Verdi — Via Roma 12")} />
                  </CampoCreazione>
                  {/* Restano anche dopo la scelta: se sparissero, il riquadro si accorcerebbe sotto il mouse. */}
                  {proposti.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs text-muted-foreground">{t("Condomini già in anagrafica:")}</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {proposti.slice(0, PROPOSTI).map((c) => (
                          <Button key={c.id} type="button" size="sm" variant="outline" aria-pressed={c.id === clienteId} className={cn("h-7 max-w-full px-2 text-xs font-normal", c.id === clienteId && "border-primary bg-primary/10")} onClick={() => setClienteId(c.id)}><span className="truncate">{nomeCliente(c)}</span></Button>
                        ))}
                        {proposti.length > PROPOSTI && <span className="text-xs text-muted-foreground">{t("e altri {n}", { n: proposti.length - PROPOSTI })}</span>}
                      </div>
                    </div>
                  )}
                </RiquadroCreazione>
                <RiquadroCreazione titolo={t("Amministratore del condominio")} nota={t("(facoltativo)")}>
                  <CampiAmministratore valore={amministratore} onCambia={setAmministratore} senzaTitolo />
                </RiquadroCreazione>
              </div>
              <p className="text-xs text-muted-foreground">{t("Proprietari, appartamenti e lavori si aggiungono dopo, dalla sua pagina.")}</p>
            </fieldset>
          </DialogBody>
          <DialogFooter className="gap-2">
            <p role="status" className="mr-auto min-h-5 self-center text-sm text-muted-foreground">{mancano.length > 0 ? t("Per creare manca {cosa}.", { cosa: mancano.join(` ${t("e")} `) }) : ""}</p>
            <Button type="button" variant="outline" disabled={crea.isPending} onClick={onClose}>{t("Annulla")}</Button>
            <Button type="submit" disabled={!puo}>{crea.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}{t("Crea condominio")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
