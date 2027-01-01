/**
 * Il materiale avanzato torna in magazzino, direttamente dal cantiere (31/12/2026).
 *
 * L'elenco (`ElencoReso`, lo stesso del rapportino) contiene solo ciò che è uscito per quel cantiere e non è già
 * rientrato né consumato nei rapportini: lo calcola il server, che ricontrolla le quantità all'invio. Passa dalla coda del telefono, quindi parte anche
 * registrato senza rete. Con la conferma del magazzino attiva è una richiesta, altrimenti rientra subito.
 */
import { useState } from "react";
import { Loader2, PackageCheck, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { ElencoReso, useElencoReso, type ScelteReso } from "@/components/campo/ElencoReso";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { accodaReso } from "@/lib/campo/resoInCoda";
import { PILLOLA } from "@/lib/campo/stileCampo";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props { companyId: string; userId: string; orderId: string; nomeCantiere: string; conferma: boolean }

export function CampoReso(props: Props) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return (
    <>
      <button type="button" className={cn(PILLOLA, "w-full text-primary")} onClick={() => setAperto(true)}>
        <Undo2 aria-hidden="true" className="size-4" />{t("Riporta in magazzino")}
      </button>
      <Sheet open={aperto} onOpenChange={setAperto}>
        <SheetContent side="bottom" className="mx-auto flex max-h-[calc(100dvh-env(safe-area-inset-top)-0.5rem)] max-w-2xl flex-col gap-0 overflow-hidden rounded-t-2xl px-0 pb-0 pt-3.5 sm:max-h-[88dvh]">
          <SheetHeader className="shrink-0 space-y-0.5 px-3 pb-2 pr-12 text-left sm:px-4">
            <SheetTitle className="text-base sm:text-lg">{t("Riporta in magazzino")}</SheetTitle>
            <SheetDescription className="break-words text-xs leading-snug">
              {props.nomeCantiere && <span className="block font-medium text-foreground">{props.nomeCantiere}</span>}
              {props.conferma ? t("Il magazzino conferma quando riceve il materiale.") : t("Il materiale torna subito disponibile in magazzino.")}
            </SheetDescription>
          </SheetHeader>
          {aperto && <ModuloReso {...props} chiudi={() => setAperto(false)} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function ModuloReso({ companyId, userId, orderId, nomeCantiere, conferma, chiudi }: Props & { chiudi: () => void }) {
  const t = useT();
  const online = useOnlineStatus();
  const [scelte, setScelte] = useState<ScelteReso>({});
  const { elenco, materiali, scelti, inErrore, righe } = useElencoReso(companyId, userId, orderId, scelte, true);
  const [note, setNote] = useState("");
  const [invio, setInvio] = useState(false);
  // La merce che in magazzino non era mai passata la riceve sempre l'ufficio.
  const aspetta = conferma || scelti.some(m => m.origine !== "magazzino");
  const pronto = scelti.length > 0 && scelti.length <= 100 && !inErrore && !invio;

  const registra = async () => {
    if (!pronto) return;
    setInvio(true);
    try {
      await accodaReso({ company_id: companyId, user_id: userId, order_id: orderId, nomeCantiere, note: note.trim(), righe });
      if (!online) toast.success(t("Reso in coda"));
      chiudi();
    } catch {
      toast.error(t("Non riesco a salvare il reso sul telefono. Riprova."));
      setInvio(false);
    }
  };

  return (
    <>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain border-t px-3 py-2 sm:px-4 sm:py-3">
        {elenco.data === undefined && !elenco.isError && (elenco.isPaused
          ? <p role="status" className="py-4 text-sm text-muted-foreground">{t("L’elenco del materiale non è sul telefono. Riprova quando torna la rete.")}</p>
          : <p role="status" className="flex items-center gap-2 py-4 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin" />{t("Carico i materiali…")}</p>)}
        {elenco.isError && ((elenco.error as { code?: string }).code === "42501" ? (
          <p role="alert" className="py-4 text-sm text-muted-foreground">{t("Non lavori più su questo cantiere: il reso lo registra l’ufficio.")}</p>
        ) : (
          <div role="alert" className="flex items-center justify-between gap-2 text-sm">
            <span>{t("Impossibile aggiornare i materiali.")}</span>
            <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => void elenco.refetch()}>{t("Riprova")}</Button>
          </div>
        ))}
        {elenco.data !== undefined && materiali.length === 0 && (
          <div className="flex flex-col items-center gap-1 py-3 text-center text-sm text-muted-foreground">
            <PackageCheck aria-hidden="true" className="size-7 opacity-50" />
            <p>{t("Non c’è materiale da riportare per questo cantiere.")}</p>
          </div>
        )}
        {elenco.data !== undefined && <ElencoReso materiali={materiali} scelte={scelte} bloccato={invio} onChange={setScelte} />}
        {scelti.length > 0 && (
          <div className="space-y-1 pt-1">
            <Label htmlFor="reso-note" className="text-xs">{t("Note facoltative")}</Label>
            <Textarea id="reso-note" rows={2} value={note} disabled={invio} onChange={event => setNote(event.target.value)} className="min-h-14 text-base sm:text-sm" />
          </div>
        )}
      </div>
      <div className="shrink-0 space-y-1.5 border-t bg-background px-3 pb-[calc(.5rem+env(safe-area-inset-bottom))] pt-2 sm:px-4">
        {!online && scelti.length > 0 && <p role="status" className="text-xs text-muted-foreground">{t("Il reso parte quando torna la rete.")}</p>}
        <Button type="button" className="min-h-11 w-full gap-1.5" disabled={!pronto} onClick={() => void registra()}>
          {invio ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Undo2 aria-hidden="true" className="size-4" />}
          {!online ? t("Metti in coda") : aspetta ? t("Invia il reso") : t("Registra il reso")}
        </Button>
      </div>
    </>
  );
}
