import { Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { StockCampo } from "@/hooks/campo/useCampoPrelievo";
import { quantitaPrelievo } from "@/lib/campo/magazzino";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// eslint-disable-next-line react-refresh/only-export-components
export const formatoInputQuantita = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 20, useGrouping: false });

/** Meno, numero, più e togli: lo stesso campo per il prelievo e per il reso. */
export function QuantitaMateriale({ id, articolo, valore, disponibile, errore, bloccata, inRiepilogo, onChange, onRemove }: {
  id: string;
  articolo: Pick<StockCampo, "name" | "unita_misura">;
  valore: string;
  disponibile: number;
  errore?: string;
  bloccata: boolean;
  inRiepilogo?: boolean;
  onChange: (valore: string) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const quantita = valore.trim() ? quantitaPrelievo(valore) : 0;
  const meno = Number((quantita - 1).toFixed(8));
  const piu = Math.min(disponibile, Number((quantita + 1).toFixed(8)));

  return (
    <div>
      <div className="flex items-center gap-1.5">
        <Button type="button" variant="outline" size="icon" className="min-h-11 w-11 shrink-0"
          disabled={bloccata || !(meno > 0)} aria-label={t("Diminuisci quantità di {nome}", { nome: articolo.name })}
          onClick={() => onChange(formatoInputQuantita.format(meno))}>
          <Minus aria-hidden="true" className="h-4 w-4" />
        </Button>
        <Input id={id} inputMode="decimal"
          aria-label={inRiepilogo ? t("Verifica quantità di {nome}", { nome: articolo.name }) : t("Quantità di {nome}", { nome: articolo.name })} aria-invalid={!!errore}
          aria-describedby={errore ? `${id}-errore` : undefined}
          value={valore} disabled={bloccata} onChange={(e) => onChange(e.target.value)}
          className="min-h-11 min-w-12 max-w-24 flex-1 px-1 text-center text-base tabular-nums" />
        {articolo.unita_misura && <span className="min-w-0 max-w-16 break-words text-sm text-muted-foreground">{articolo.unita_misura}</span>}
        <Button type="button" variant="outline" size="icon" className="min-h-11 w-11 shrink-0"
          disabled={bloccata || !(piu > quantita)} aria-label={t("Aumenta quantità di {nome}", { nome: articolo.name })}
          onClick={() => onChange(formatoInputQuantita.format(piu))}>
          <Plus aria-hidden="true" className="h-4 w-4" />
        </Button>
        <Button type="button" variant="ghost" size="icon" className="ml-auto min-h-11 w-11 shrink-0" disabled={bloccata}
          aria-label={inRiepilogo ? t("Togli {nome} dal riepilogo", { nome: articolo.name }) : t("Rimuovi {nome}", { nome: articolo.name })} onClick={onRemove}>
          <X aria-hidden="true" className="h-4 w-4" />
        </Button>
      </div>
      {errore && <p id={`${id}-errore`} className="mt-1 text-xs font-medium text-destructive">{errore}</p>}
    </div>
  );
}
