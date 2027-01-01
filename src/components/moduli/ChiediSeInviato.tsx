import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useFasiCommerciali, useSalvaFaseCommerciale } from "@/components/marketing/preventivi/FaseCommerciale";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { taskToday } from "@/lib/attivita/workspace";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import type { ModuloCommessa } from "@/lib/moduli/convertiInCommessa";
import { getModuleQuote, type ModuleQuoteRow } from "@/lib/moduli/quoteBridge";
import { daChiedereSeInviato } from "@/lib/preventivi/faseCommerciale";
import { creaRichiamoPreventivo, giornoRichiamo } from "@/lib/preventivi/richiamoPreventivo";
import { queryKeys } from "@/lib/queryKeys";

type Props = {
  companyId: string;
  /** L'id del progetto, del computo o del preventivo classico: quello con cui si salva la fase. */
  id: string;
  computo?: boolean;
  /** Assente (e senza `computo`) = preventivo classico. */
  modulo?: ModuloCommessa;
  /** Lo stato del documento del cliente, come per il menu dello stato. */
  statoDocumento: string;
  cliente: string;
  /** «Preventivo RST-2026-001»: finisce nel titolo del promemoria. */
  titolo: string;
  /** Il preventivo nell'elenco unico, per legare il promemoria a contatto e trattativa. Di serie `id`. */
  documentoId?: string | null;
  /** Quante volte il PDF è uscito da questa pagina: a ogni scarico riuscito si chiede una volta. */
  scaricato: number;
};

const SCELTE = [
  { giorni: 3, nome: "Tra 3 giorni" },
  { giorni: 7, nome: "Tra una settimana" },
  { giorni: 0, nome: "No" },
] as const;

/**
 * Dopo lo scarico del PDF: «Lo stai mandando al cliente?» (01/01/2027). Chi lo manda da WhatsApp o dalla sua email
 * non passa dall'invio per firma, e il preventivo restava «Bozza» per sempre.
 * Segna la fase «Inviato al cliente» e, se si vuole, crea l'attività per richiamarlo. Non manda niente.
 */
export function ChiediSeInviato({ companyId, id, computo = false, modulo, statoDocumento, cliente, titolo, documentoId = id, scaricato }: Props) {
  const t = useT();
  const campo = useId();
  const client = useQueryClient();
  const { user, isImpersonating } = useAuth();
  const permessi = usePermissions();
  const fasi = useFasiCommerciali(companyId, id);
  const salva = useSalvaFaseCommerciale({ companyId, id, computo, modulo, silenzioso: true });
  const [chiesto, setChiesto] = useState(0);
  const [giorni, setGiorni] = useState<number>(3);
  const [occupato, setOccupato] = useState(false);

  // Chi è entrato nell'azienda di un altro non si lascia promemoria lì dentro.
  const conRichiamo = !!user?.id && !isImpersonating;
  const aperto = scaricato > chiesto && !!fasi.data && permessi.canEditPreventivi && !permessi.solaLettura
    && (occupato || daChiedereSeInviato(statoDocumento, fasi.data.get(id)));
  const quando = giorni ? giornoRichiamo(taskToday(), giorni) : null;
  const dataScritta = quando && new Date(`${quando}T12:00:00`).toLocaleDateString(intlCampo(), { weekday: "long", day: "numeric", month: "long" });

  const conferma = async () => {
    setOccupato(true);
    try {
      await salva.mutateAsync("inviato");
    } catch {
      setOccupato(false); // L'errore lo dice già il salvataggio: la finestra resta aperta per riprovare.
      return;
    }
    if (conRichiamo && quando) {
      try {
        await creaRichiamoPreventivo({ companyId, userId: user!.id, documentoId, cliente, titolo, giorno: quando });
        void client.invalidateQueries({ queryKey: queryKeys.tasks.all });
        void client.invalidateQueries({ queryKey: ["my-task-count"] });
        toast.success(t("Segnato come inviato"), { description: t("Promemoria per richiamarlo: {data}.", { data: dataScritta! }) });
      } catch {
        toast.warning(t("Segnato come inviato"), { description: t("Il promemoria non è stato creato: aggiungilo dalle Attività.") });
      }
    } else toast.success(t("Segnato come inviato"));
    setChiesto(scaricato);
    setOccupato(false);
  };

  return (
    <AlertDialog open={aperto} onOpenChange={(o) => { if (!o && !occupato) setChiesto(scaricato); }}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader className="text-left">
          <AlertDialogTitle>{t("Lo stai mandando al cliente?")}</AlertDialogTitle>
          <AlertDialogDescription>{t("Lo segniamo «Inviato al cliente». Da qui non parte nessun messaggio.")}</AlertDialogDescription>
        </AlertDialogHeader>
        {conRichiamo && (
          <div className="space-y-2">
            <p id={campo} className="text-sm font-medium">{t("Ricordami di richiamarlo")}</p>
            <div role="radiogroup" aria-labelledby={campo} className="grid grid-cols-3 gap-2">
              {SCELTE.map((s) => (
                <Button key={s.giorni} type="button" role="radio" aria-checked={giorni === s.giorni} disabled={occupato}
                  variant={giorni === s.giorni ? "scelta" : "outline"} className="h-auto min-h-11 whitespace-normal px-2 text-sm"
                  onClick={() => setGiorni(s.giorni)}>{t(s.nome)}</Button>
              ))}
            </div>
            {/* Lo spazio resta anche senza data: la finestra non salta. */}
            <p className="min-h-4 text-xs text-muted-foreground" aria-live="polite">{dataScritta}</p>
          </div>
        )}
        <AlertDialogFooter className="gap-2">
          <Button type="button" variant="outline" className="min-h-11" disabled={occupato} onClick={() => setChiesto(scaricato)}>{t("Non ancora")}</Button>
          <Button type="button" className="min-h-11" disabled={occupato} onClick={() => void conferma()}>
            {occupato && <Loader2 className="mr-1.5 size-4 animate-spin" />}{t("Sì, segna inviato")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Il computo non ha uno stato suo: vale quello del documento del cliente (stessa lettura della testata). */
export function ChiediSeInviatoComputo({ companyId, id, ...resto }: Pick<Props, "companyId" | "id" | "cliente" | "titolo" | "scaricato">) {
  const { data, isSuccess } = useQuery<ModuleQuoteRow | null>({
    queryKey: ["module-quote", companyId, "computo", id],
    queryFn: () => getModuleQuote(companyId, "computo", id),
  });
  if (!isSuccess) return null;
  return <ChiediSeInviato {...resto} companyId={companyId} id={id} computo statoDocumento={data?.status ?? "bozza"} documentoId={data?.id ?? null} />;
}
