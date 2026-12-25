/**
 * La tendina «Voce del conto economico del cantiere» di un conto di costo (impostazioni, Categorie costi).
 *
 * La prima scelta è la proposta di serie (MAPPA_DI_SERIE), o «Da scegliere» se il conto non ne ha
 * una: scegliendola non si salva niente, e una scelta salvata prima si toglie. Si scrive una riga
 * solo quando l'azienda sceglie una voce diversa dalla proposta: la tabella tiene le differenze.
 */
import { toast } from "sonner";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { cn } from "@/lib/utils";
import { chiaveConto, ETICHETTA_VOCE, VOCI_CANTIERE, voceDaSalvare, voceDiSerie, type MappaContoVoce, type VoceCantiere } from "@/lib/orders/vociCantierePerConto";

export function SceltaVoceCantiere({ conto, mappa, modifica, tabellaPresente, salvando, onSalva, className }: {
  conto: string;
  mappa: MappaContoVoce;
  /** Chi può scrivere (permesso «Costi», non in sola lettura). */
  modifica: boolean;
  /** Senza la tabella (aggiornamento non ancora applicato) la scelta non ha dove andare. */
  tabellaPresente: boolean;
  salvando?: boolean;
  onSalva: (voce: VoceCantiere | null) => Promise<unknown>;
  className?: string;
}) {
  const t = useT();
  const serie = voceDiSerie(conto);
  const scelta = mappa.get(chiaveConto(conto)) ?? null;
  const valore = scelta && scelta !== serie ? scelta : "";
  const proposta = serie ? t("Proposta: {voce}", { voce: t(ETICHETTA_VOCE[serie]) }) : t("Da scegliere");
  const spenta = !modifica || !tabellaPresente || !!salvando;
  return (
    <UniformSelect
      value={valore}
      disabled={spenta}
      aria-label={t("Voce del conto economico del cantiere per {conto}", { conto })}
      title={!tabellaPresente ? t("La scelta sarà disponibile dopo il prossimo aggiornamento: per ora vale la proposta.") : undefined}
      className={cn("h-8 w-full max-w-[16rem] rounded-md border border-input bg-background px-2 text-xs", !valore && !serie && "text-orange-700", className)}
      onChange={(e) => {
        const nuova = voceDaSalvare(conto, e.target.value);
        if (nuova === (valore || null)) return;
        onSalva(nuova).then(
          () => toast.success(t("Voce del conto aggiornata")),
          (err: unknown) => toast.error(userErrorMessage(err, t("Non sono riuscito a salvare la voce del conto. Riprova."))),
        );
      }}
    >
      <option value="">{proposta}</option>
      {VOCI_CANTIERE.filter((v) => v !== serie).map((v) => <option key={v} value={v}>{t(ETICHETTA_VOCE[v])}</option>)}
    </UniformSelect>
  );
}
