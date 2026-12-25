// src/components/settings/AvanzamentoCommessaConfig.tsx
import { ScelteNonLette } from "@/components/impostazioni/ScelteNonLette";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { usePesoMediaFasi } from "@/hooks/usePesoMediaFasi";
import { PESI_MEDIA, type PesoMedia } from "@/lib/orders/avanzamentoCommessa";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Una regola per tutte le commesse: sta dentro la sezione «Regole per tutte le commesse» della pagina «Fasi e avanzamento». */
export default function AvanzamentoCommessaConfig({ puoModificare }: { puoModificare: boolean }) {
  const t = useT();
  const { pesoMedia, isLoading, erroreLettura, riprovaLettura, salva } = usePesoMediaFasi();
  const bloccato = !puoModificare || isLoading || salva.isPending;
  return (
    <div>
      <div className="px-4 pt-3">
        <h3 id="regola-avanzamento" className="text-sm font-semibold leading-snug">{t("Come si calcola l'avanzamento della commessa")}</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {t("La percentuale che vedi sulla commessa è la media delle sue fasi. Se a una fase manca la data o l'importo, contano alla pari.")}
        </p>
      </div>
      {erroreLettura ? <ScelteNonLette onRiprova={() => void riprovaLettura()} /> : (
        <RadioGroup aria-labelledby="regola-avanzamento" value={isLoading ? "" : pesoMedia} onValueChange={(v) => salva.mutate(v as PesoMedia)} disabled={bloccato} className="gap-0 px-2 py-2">
          {PESI_MEDIA.map((p) => (
            <Label key={p.valore} htmlFor={`peso-${p.valore}`} className="flex cursor-pointer items-start gap-3 rounded-md px-2 py-2 font-normal leading-normal hover:bg-muted/50">
              <RadioGroupItem value={p.valore} id={`peso-${p.valore}`} className="mt-0.5 shrink-0" disabled={bloccato} />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{t(p.etichetta)}</span>
                <span className="block text-xs text-muted-foreground">{t(p.spiegazione)}</span>
              </span>
            </Label>
          ))}
        </RadioGroup>
      )}
    </div>
  );
}
