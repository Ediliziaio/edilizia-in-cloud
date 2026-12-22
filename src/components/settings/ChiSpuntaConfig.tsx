// src/components/settings/ChiSpuntaConfig.tsx
import { ScelteNonLette } from "@/components/impostazioni/ScelteNonLette";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useChiSpunta } from "@/hooks/useChiSpunta";
import { CHI_SPUNTA, type ChiSpunta } from "@/lib/orders/chiSpunta";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Una regola per tutte le commesse: sta dentro la sezione «Regole per tutte le commesse» della pagina «Fasi e avanzamento». */
export default function ChiSpuntaConfig({ puoModificare }: { puoModificare: boolean }) {
  const t = useT();
  const { chiSpunta, isLoading, erroreLettura, riprovaLettura, salva } = useChiSpunta();
  const bloccato = !puoModificare || isLoading || salva.isPending;
  return (
    <div>
      <div className="px-4 pt-3">
        <h3 id="regola-chi-spunta" className="text-sm font-semibold leading-snug">{t("Chi può spuntare le sottofasi dal cantiere")}</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {t("L'ufficio spunta sempre. Questa regola vale per chi lavora in cantiere: operai, squadre, ditte.")}
        </p>
      </div>
      {erroreLettura ? <ScelteNonLette onRiprova={() => void riprovaLettura()} /> : (
        <RadioGroup aria-labelledby="regola-chi-spunta" value={isLoading ? "" : chiSpunta} onValueChange={(v) => salva.mutate(v as ChiSpunta)} disabled={bloccato} className="gap-0 px-2 py-2">
          {CHI_SPUNTA.map((s) => (
            <Label key={s.valore} htmlFor={`chi-spunta-${s.valore}`} className="flex cursor-pointer items-start gap-3 rounded-md px-2 py-2 font-normal leading-normal hover:bg-muted/50">
              <RadioGroupItem value={s.valore} id={`chi-spunta-${s.valore}`} className="mt-0.5 shrink-0" disabled={bloccato} />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{t(s.etichetta)}</span>
                <span className="block text-xs text-muted-foreground">{t(s.spiegazione)}</span>
              </span>
            </Label>
          ))}
        </RadioGroup>
      )}
    </div>
  );
}
