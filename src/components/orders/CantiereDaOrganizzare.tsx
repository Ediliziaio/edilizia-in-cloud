// src/components/orders/CantiereDaOrganizzare.tsx
import { ChevronRight, ListChecks, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useAccessiCommessa } from "@/hooks/useAccessiCommessa";
import { useManodoperaPresenteCommessa } from "@/hooks/useManodoperaPresenteCommessa";
import { useImpostazioniAvvio } from "@/hooks/useImpostazioniAvvio";
import { cn } from "@/lib/utils";
import { CONTROLLI_AVVIO, cosaManca, senzaControllo, type ControlloAvvio } from "@/lib/orders/nuovaCommessa";
import { AvvisoCommessa, TesseraVoce } from "@/components/orders/AvvisoCommessa";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  orderId: string;
  indirizzo: string | null | undefined;
  inizio: string | null | undefined;
  fine: string | null | undefined;
  /** Quante fasi ha la commessa; `null` finché si leggono (il riquadro aspetta, non allarma). */
  fasi: number | null;
  /** Quante rate ha il piano di pagamento; `null` finché si leggono. */
  rate: number | null;
  /** Chi ha «Ordini e Commesse»: gli altri non possono sistemare niente, quindi non vedono il riquadro. */
  puoModificare: boolean;
  /** Chi può cambiare le impostazioni dell'azienda: può anche dire «non mi serve». */
  puoConfigurare: boolean;
  /**
   * Commesse che per come sono fatte non hanno un piano rate: l'appalto a
   * misura, dove l'importo si sa alla fine e le rate nascono dal rendiconto.
   * Senza questo il riquadro chiederebbe per sempre «come si paga».
   */
  senzaRate?: boolean;
  onVai: (chiave: ControlloAvvio) => void;
}

/**
 * «Cantiere da organizzare»: una riga nella panoramica che dice cosa manca a una commessa
 * appena nata (indirizzo, date, fasi, chi lavora, come si paga), con il pulsante che porta
 * a sistemarlo. Sparisce da solo quando non manca niente di quello che l'azienda ha scelto di
 * controllare, e chi lo ritiene inutile lo toglie per tutta l'azienda.
 */
export function CantiereDaOrganizzare({ orderId, indirizzo, inizio, fine, fasi, rate, puoModificare, puoConfigurare, senzaRate, onVai }: Props) {
  const t = useT();
  const confirm = useConfirm();
  const { data: accessi, isLoading: accessiInLettura, isError: accessiNonLetti } = useAccessiCommessa(orderId);
  const manodopera = useManodoperaPresenteCommessa(orderId);
  const { controlli, isLoading: impostazioniInLettura, salva } = useImpostazioniAvvio();

  if (!puoModificare || impostazioniInLettura || accessiInLettura || manodopera.isLoading || fasi === null || rate === null) return null;
  // Se gli accessi non si leggono non si può dire che manchino: nessun falso allarme.
  // Workers without an app account and subcontracting companies still work here.
  // Never create fictitious access rights merely to dismiss this reminder.
  const persone = accessiNonLetti || manodopera.isError || manodopera.data ? 1 : accessi?.length ?? 0;
  const controlliValidi = senzaRate ? senzaControllo(controlli, "pagamenti") : controlli;
  const mancanze = cosaManca({ indirizzo, inizio, fine, fasi, persone, rate }, controlliValidi);
  if (mancanze.length === 0) return null;
  const voci = mancanze.map((m) => t(m.mancante));

  const nonServePiu = async (chiave: ControlloAvvio) => {
    const etichetta = CONTROLLI_AVVIO.find((c) => c.chiave === chiave)?.etichetta;
    const voce = etichetta ? t(etichetta).toLowerCase() : chiave;
    const ok = await confirm({
      title: t("Non ricordarmi più «{voce}»?", { voce }),
      description: t("Vale per tutte le commesse dell'azienda. Si può riattivare in Impostazioni → Fasi e avanzamento."),
      confirmLabel: t("Non ricordarmelo più"),
    });
    if (ok) salva.mutate({ controlli: senzaControllo(controlli, chiave) });
  };

  return (
    <AvvisoCommessa nome={t("Cantiere da organizzare")}>
      <div className={cn("flex min-h-[3.25rem] gap-x-3 gap-y-1.5 px-4 py-2", voci.length === 1 ? "items-center" : "flex-wrap items-start")}>
        <TesseraVoce><ListChecks className="h-4 w-4" /></TesseraVoce>
        <p className="min-w-0 flex-1 basis-3/4 text-sm font-semibold leading-5 text-foreground">
          {voci.length === 1 ? t("Manca: {voce}", { voce: voci[0] }) : t("Mancano: {elenco} e {ultima}", { elenco: voci.slice(0, -1).join(", "), ultima: voci[voci.length - 1] })}
          <span className="block text-xs font-normal leading-4 text-muted-foreground">{t("Cantiere da organizzare")}</span>
        </p>
        <div className={cn("flex items-center gap-1.5", voci.length === 1 ? "shrink-0" : "flex-wrap pl-12")}>
          {mancanze.map((m, i) => (
            // Sul telefono basta il primo pulsante: gli altri si vedono dopo averlo sistemato.
            <span key={m.chiave} className={cn("inline-flex items-center", i > 0 && "max-sm:hidden")}>
              <Button type="button" variant="outline" className={cn("h-8 min-h-0 gap-0.5 px-2.5 text-xs font-semibold text-[color:var(--blu)]", voci.length === 1 && "border-0 bg-transparent px-0 hover:bg-transparent")} onClick={() => onVai(m.chiave)}>
                {t(m.azione)}{voci.length === 1 && <ChevronRight className="h-4 w-4" aria-hidden="true" />}
              </Button>
              {puoConfigurare && (
                <button
                  type="button"
                  aria-label={t("Non ricordarmi più: {voce}", { voce: t(m.mancante) })}
                  className="ml-0.5 rounded p-1 text-slate-500 hover:text-slate-800 max-sm:hidden dark:hover:text-white"
                  onClick={() => { void nonServePiu(m.chiave); }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </span>
          ))}
        </div>
      </div>
    </AvvisoCommessa>
  );
}
