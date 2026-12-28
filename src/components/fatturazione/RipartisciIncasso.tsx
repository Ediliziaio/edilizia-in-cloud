import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { leggiCampoIncasso, verificaQuoteIncasso, type CommessaIncasso } from "@/lib/fatturazione/quoteIncasso";

interface Props {
  commesse: CommessaIncasso[];
  importi: Record<string, string>;
  totaleCentesimi: number;
  onChange: (importi: Record<string, string>) => void;
}

/** The user explicitly decides which job receives each part of the receipt. */
export function RipartisciIncasso({ commesse, importi, totaleCentesimi, onChange }: Props) {
  const t = useT();
  const { assegnato, valido } = verificaQuoteIncasso(commesse, importi, totaleCentesimi);
  if (commesse.length === 1) {
    const [unica] = commesse;
    return (
      <p className="text-xs text-muted-foreground">
        {t("L'incasso va sulla commessa {nome}.", { nome: unica.nome })}{" "}
        {t("Da incassare")}: {formatCurrency(Math.max(0, unica.totale - unica.incassato))}
      </p>
    );
  }
  return (
    <fieldset className="space-y-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">{t("Ripartisci l'incasso tra le commesse")}</legend>
      {commesse.map((commessa, index) => {
        const id = `incasso-commessa-${index}`;
        return (
          <div className="grid grid-cols-[1fr_8rem] items-center gap-3" key={commessa.ordine_id}>
            <div className="min-w-0">
              <Label htmlFor={id} className="block truncate">{commessa.nome}</Label>
              <span className="text-xs text-muted-foreground">
                {t("Da incassare")}: {formatCurrency(Math.max(0, commessa.totale - commessa.incassato))}
              </span>
            </div>
            <div>
              <CampoNumeroIT id={id} testo={importi[commessa.ordine_id] ?? ""} leggi={leggiCampoIncasso}
                onTesto={(testo) => onChange({ ...importi, [commessa.ordine_id]: testo })} />
            </div>
          </div>
        );
      })}
      <p className="text-xs text-muted-foreground">
        {t("Importo assegnato")}: {formatCurrency(assegnato / 100)} / {formatCurrency(totaleCentesimi / 100)}
      </p>
      {!valido && totaleCentesimi > 0 && (
        <p className="text-xs text-destructive">{t("Per registrare l'incasso, assegna tutto l'importo alle commesse.")}</p>
      )}
    </fieldset>
  );
}
