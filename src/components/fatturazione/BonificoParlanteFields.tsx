import { Checkbox } from "@/components/ui/checkbox";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  importiBonifico,
  previsioneBonifico,
  validaBonifico,
  type BonificoForm,
} from "@/lib/fatturazione/bonificiParlanti";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const inCampo = (n: number) => n.toFixed(2).replace(".", ",");

export function BonificoParlanteFields({
  lordo,
  data,
  riferimento,
  value,
  onChange,
}: {
  lordo: number;
  data: string;
  riferimento: string;
  value: BonificoForm;
  onChange: (value: BonificoForm) => void;
}) {
  const t = useT();
  const forecast = previsioneBonifico(lordo, data);
  const edit = (key: keyof BonificoForm, next: string) =>
    onChange({ ...value, [key]: next, confermato: false });
  const importi = importiBonifico(value);
  const error = validaBonifico({
    ...importi,
    lordo,
    data,
    riferimento,
    banca: value.banca,
    confermato: true,
  });
  return (
    <section
      className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3 max-sm:col-span-2"
      aria-label={t("Dettaglio bonifico parlante")}
    >
      <p className="text-sm font-medium">
        {t("Lordo cliente e netto bancario separati")}
      </p>
      <p className="text-xs text-muted-foreground">
        {t("La fattura si salda per il lordo. Verifica ritenuta e commissioni sulla contabile; non modificano l’IVA della fattura.")}
      </p>
      {forecast ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span>
            {t("Previsione {aliquota}% su lordo ÷ 1,22:", { aliquota: forecast.aliquota })}{" "}
            <strong>{formatCurrency(forecast.ritenuta)}</strong>
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              onChange({
                ...value,
                ritenuta: inCampo(forecast.ritenuta),
                netto: inCampo(forecast.netto - (importi.commissioni || 0)),
                confermato: false,
              })
            }
          >
            {t("Usa come proposta")}
          </Button>
        </div>
      ) : (
        <p className="text-xs text-amber-800">
          {t("Inserisci importo e data validi. Regimi prima del 2015: verifica storica necessaria.")}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        {(
          [
            ["ritenuta", "Ritenuta effettiva €"],
            ["commissioni", "Commissioni trattenute €"],
            ["netto", "Accredito netto effettivo €"],
          ] as const
        ).map(([key, label]) => (
          <div key={key}>
            <Label htmlFor={`bp-${key}`}>{t(label)}</Label>
            <CampoNumeroIT
              id={`bp-${key}`}
              testo={value[key]}
              onTesto={(testo) => edit(key, testo)}
            />
          </div>
        ))}
        <div>
          <Label htmlFor="bp-banca">{t("Banca accreditante")}</Label>
          <Input
            id="bp-banca"
            maxLength={160}
            value={value.banca}
            onChange={(e) => edit("banca", e.target.value)}
          />
        </div>
      </div>
      {forecast &&
        Math.abs(importi.ritenuta - forecast.ritenuta) > 0.01 && (
          <p className="text-xs text-amber-800">
            {t("Ritenuta diversa dalla previsione: conserva il riscontro bancario. Si registrerà l’importo effettivo, non quello stimato.")}
          </p>
        )}
      {error && (
        <p role="status" className="text-xs text-amber-800">
          {error}
        </p>
      )}
      <Label className="flex items-start gap-2 text-xs leading-5">
        <Checkbox
          checked={value.confermato}
          disabled={!!error}
          onCheckedChange={(checked) =>
            onChange({ ...value, confermato: checked === true })
          }
        />
        {t("Ho confrontato lordo, ritenuta, commissioni e netto con la contabile bancaria.")}
      </Label>
    </section>
  );
}
