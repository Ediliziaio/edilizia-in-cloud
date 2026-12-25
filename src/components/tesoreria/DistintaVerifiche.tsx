import type { ReactNode } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import type { RigaConfronto } from "@/lib/finance/distintaRibaConfronto";
import type { riferimentiMultipli } from "@/lib/finance/distintaRibaRiferimenti";

interface Props {
  gruppi: ReturnType<typeof riferimentiMultipli>;
  incerte: RigaConfronto[];
  verificate: Set<RigaConfronto>;
  lavorando: boolean;
  onVerifica: (r: RigaConfronto, checked: boolean) => void;
  mostraRiga: (r: RigaConfronto) => ReactNode;
}

export function DistintaVerifiche({ gruppi, incerte, verificate, lavorando, onVerifica, mostraRiga }: Props) {
  const t = useT();
  return (
    <>
      {gruppi.length > 0 && (
        <div className="space-y-1 border-b bg-muted/40 px-4 py-2 text-xs">
          {gruppi.map(({ chiave, effetto, troncato, coincide, quote }) => (
            <p key={chiave} className="break-words">
              <strong>{effetto.fornitore} · {effetto.numero} · {formatCurrency(Number(effetto.importo))}</strong>
              {" — "}{troncato ? t("Elenco incompleto. Verifica il dettaglio della banca.")
                : coincide ? t("Più fatture con totale coincidente. Verifica il gruppo prima di spostare rate.")
                  : t("Più riferimenti da verificare.")}
              {quote.map((q,i) => <span className="block pl-3" key={i}>
                {q.numero_fattura} · {q.scadenza} · {formatCurrency(Number(q.importo))}
                {q.fuori_distinta && t(" · Fuori distinta")}
              </span>)}
            </p>
          ))}
        </div>
      )}
      {incerte.length > 0 && (
        <div className="border-b bg-orange-50 text-orange-950 dark:bg-orange-950 dark:text-orange-100">
          <p className="px-4 py-2 text-xs font-medium">{t("Riferimenti diversi o incompleti. Verifica ogni abbinamento.")}</p>
          {incerte.map(r => (
            <div key={r.chiave} className="border-t">
              {mostraRiga(r)}
              <label className="flex items-center gap-2 px-4 py-2 text-xs">
                <input type="checkbox" checked={verificate.has(r)} disabled={lavorando}
                  onChange={e => {
                    const checked = e.currentTarget.checked;
                    onVerifica(r, checked);
                  }} />
                {t("Ho verificato questa corrispondenza sui documenti")}
              </label>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export function AvvisoVerifica() {
  const t = useT();
  return <p className="text-xs text-destructive">{t("Verifica i riferimenti evidenziati prima di chiudere.")}</p>;
}
