/** I costi orari ufficiali della provincia, da toccare per usarli; avvisa se il costo scritto è più basso. */
import { formatCurrency } from "@/lib/formatters";
import { qualificaDalNome, QUALIFICHE, type CostoUfficiale } from "@/lib/prezzario/manodoperaPerProvincia";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  ufficiale: CostoUfficiale;
  costo: number | null;
  /** Nome o qualifica dell'operatore: decide con quale costo confrontarlo. */
  nome?: string;
  onUsa: (costo: number, qualifica: string) => void;
}

export function CostoUfficialeManodopera({ ufficiale, costo, nome = "", onUsa }: Props) {
  const t = useT();
  const riferimento = QUALIFICHE.find((q) => q.id === qualificaDalNome(nome))!;
  const atteso = ufficiale.costi[riferimento.id];
  const differenza = costo && atteso != null ? atteso - costo : 0;
  return (
    <div className="space-y-1.5 text-xs">
      <p className="text-muted-foreground">{t("Costo ufficiale a {provincia}, {anno}. Tocca un valore per usarlo.", { provincia: ufficiale.provincia, anno: String(ufficiale.anno) })}</p>
      <div className="flex flex-wrap gap-1.5">
        {QUALIFICHE.map(({ id, nome: qualifica }) => ufficiale.costi[id] != null && (
          <button key={id} type="button" aria-pressed={costo === ufficiale.costi[id]} onClick={() => onUsa(ufficiale.costi[id]!, t(qualifica))}
            className="min-h-8 rounded-full border bg-background px-2.5 py-1 transition-colors hover:bg-muted aria-pressed:border-primary/40 aria-pressed:bg-primary/10 aria-pressed:text-primary">
            {t(qualifica)} <strong className="tabular-nums">{formatCurrency(ufficiale.costi[id]!)}</strong>
          </button>
        ))}
      </div>
      {differenza >= 0.01 && (
        <p role="note" className="text-orange-700 dark:text-orange-400">
          {t("{importo} all'ora in meno del costo ufficiale ({qualifica}).", { importo: formatCurrency(differenza), qualifica: t(riferimento.nome) })}
        </p>
      )}
    </div>
  );
}
