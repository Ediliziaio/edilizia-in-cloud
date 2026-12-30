import { Button } from "@/components/ui/button";
import { useConsumiMateriali } from "@/hooks/useConsumiMateriali";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import type { OrderItemData } from "@/lib/orderUtils";
import { useFattureFornitoriCommessa } from "./OrderDocumentiFornitore";

interface Props {
  orderId: string;
  articoli: Pick<OrderItemData, "id" | "name" | "unita_misura">[];
  magazzino: boolean;
  costi: boolean;
  apri: (tab: "articoli" | "costi") => void;
  /**
   * Quanto il cliente deve ancora, IVA inclusa. `null`: la cifra non si può dire (senza «Venduto e
   * importi», o incassi non letti) e si scrive solo di controllare. Assente: non c'è un cliente che paga.
   */
  daIncassare?: number | null;
}

// La chiusura non dispone rientri, pagamenti o aggiornamenti delle fatture.
export function VerificaChiusuraCommessa({orderId, articoli, magazzino, costi, apri, daIncassare}: Props) {
  const t = useT();
  const materiali = useConsumiMateriali(magazzino ? orderId : null, magazzino, true);
  const fatture = useFattureFornitoriCommessa(orderId, costi, true);
  const nomi = new Map(articoli.map(r => [r.id, r]));
  const saldi = magazzino ? Array.from(materiali.data?.saldi.values() ?? []) : [];
  const scoperti = saldi.filter(s => s.disponibili != null && s.disponibili < 0);
  const sospesi = saldi.filter(s => s.disponibili == null);
  const residui = saldi.filter(s => s.disponibili != null && s.disponibili > 0);
  const aperti = [...scoperti, ...residui, ...sospesi];
  const verifiche = costi ? fatture.data?.filter(f => f.legame !== "suggerita" && (!f.verificata || f.daControllare)) ?? [] : [];
  const attesaMateriali = magazzino && (materiali.isPending || materiali.isFetching);
  const attesaCosti = costi && (fatture.isPending || fatture.isFetching);
  const erroreMateriali = magazzino && (materiali.isError || materiali.data?.erroreSaldi);
  const erroreCosti = costi && fatture.isError;
  const incassi = daIncassare === null || (daIncassare !== undefined && daIncassare >= 0.005);
  if (!incassi && !attesaMateriali && !attesaCosti && !erroreMateriali && !erroreCosti && !aperti.length && !verifiche.length) return null;
  return <section role="status" className="space-y-2 rounded-lg border border-amber-300 p-3 text-sm">
    <strong>{t("Prima di chiudere la commessa")}</strong>
    {incassi && <p>{daIncassare === null ? t("Controlla che il cliente abbia saldato prima di chiudere.")
      : t("Restano da incassare {importo}, IVA inclusa.", { importo: formatCurrency(daIncassare) })}</p>}
    {(attesaMateriali || attesaCosti) && <p>{t("Verifica in corso…")}</p>}
    {!attesaMateriali && (erroreMateriali || aperti.length > 0) && <div>
      {erroreMateriali ? <p>{t("Saldi di cantiere non disponibili.")}</p> : <>
        <p>{t("Righe con residui o quantità da verificare")} ({aperti.length})</p>
        {scoperti.length > 0 && <p className="font-medium">{t("Uscite superiori alle consegne registrate")} ({scoperti.length})</p>}
        <ul className="max-h-48 list-disc overflow-y-auto pl-5">
          {aperti.map(s => {
            const r = nomi.get(s.riga);
            const quantita = s.disponibili == null ? t("Saldo da verificare")
              : [Math.abs(s.disponibili).toLocaleString("it-IT", { maximumFractionDigits: 12 }), r?.unita_misura,
                s.disponibili < 0 ? t("da riconciliare") : t("disponibili in cantiere")].filter(Boolean).join(" ");
            return <li key={s.riga} className="break-words">{r?.name || t("Materiale")} · {quantita}</li>;
          })}
        </ul>
      </>}
      <Button type="button" size="sm" variant="link" onClick={() => apri("articoli")}>{t("Controlla i materiali")}</Button>
    </div>}
    {!attesaCosti && (erroreCosti || verifiche.length > 0) && <div>
      <p>{erroreCosti ? t("Verifica delle fatture non disponibile.") : t("Fatture fornitore da verificare") + " (" + verifiche.length + ")"}</p>
      <Button type="button" size="sm" variant="link" onClick={() => apri("costi")}>{t("Controlla le fatture")}</Button>
    </div>}
  </section>;
}
