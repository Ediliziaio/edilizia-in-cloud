/**
 * Sezione «Dati appalto e fatturazione PA» dentro la creazione e la modifica della commessa.
 * Si vede da sola se il cliente è una PA; per privati e aziende si accende a mano (es. un
 * finanziamento pubblico con CUP). Le righe si salvano col modulo, con salvaRiferimentiPa.
 */
import { Landmark } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { BozzaRiferimentoPa, FonteRiferimentoEsistente } from "@/lib/orders/riferimentiPa";
import { RiferimentiPaEditor } from "./RiferimentiPaEditor";
import { TitoloRiquadro } from "../TitoloRiquadro";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  clientePa: boolean;
  attivo: boolean;
  onAttivoChange: (v: boolean) => void;
  bozze: BozzaRiferimentoPa[];
  onChange: (b: BozzaRiferimentoPa[]) => void;
  fonti?: FonteRiferimentoEsistente[];
  disabilitato?: boolean;
}

export function SezioneRiferimentiPa({ clientePa, attivo, onAttivoChange, bozze, onChange, fonti, disabilitato }: Props) {
  const t = useT();
  const visibile = clientePa || attivo;
  return (
    <section aria-labelledby="sezione-riferimenti-pa" className="space-y-3 rounded-2xl border bg-card px-4 py-3 shadow-sm sm:px-6">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1 lg:flex lg:flex-wrap lg:items-baseline lg:gap-x-3">
          <TitoloRiquadro id="sezione-riferimenti-pa" icona={<Landmark className="h-4 w-4" />}>{t("Dati appalto e fatturazione PA")}</TitoloRiquadro>
          {!visibile && <p className="text-xs text-muted-foreground max-lg:mt-1">{t("Per privati e aziende servono solo in casi particolari, per esempio un lavoro con finanziamento pubblico che chiede il CUP in fattura.")}</p>}
        </div>
        {clientePa ? (
          <span className="shrink-0 rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-900">{t("Cliente Pubblica Amministrazione")}</span>
        ) : (
          <div className="flex shrink-0 items-center gap-2">
            <Label htmlFor="riferimenti-pa-attivi" className="text-sm">{attivo ? t("Attivi") : t("Spenti")}</Label>
            <Switch id="riferimenti-pa-attivi" checked={attivo} disabled={disabilitato} onCheckedChange={onAttivoChange} aria-label={t("Usa i dati appalto e fatturazione PA")} />
          </div>
        )}
      </div>
      {visibile && <RiferimentiPaEditor bozze={bozze} onChange={onChange} fonti={fonti} disabilitato={disabilitato} />}
    </section>
  );
}
