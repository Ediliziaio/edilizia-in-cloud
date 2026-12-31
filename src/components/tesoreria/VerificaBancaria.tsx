import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { BankMovement } from "@/lib/finance/bankWorkspace";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type Prova = { p_fonte: string; p_riferimento: string; p_dettaglio: string; p_residuo: number };
type DatiProva = Pick<BankMovement, "id" | "description" | "reference" | "amount"> &
  Partial<Pick<BankMovement, "creditor_name" | "debtor_name" | "creditor_iban" | "debtor_iban" | "counterparty_iban">> &
  { links: { remaining: number } };
export const effetti = (m: DatiProva) =>
  /\b(distinta|effetti|ri[. ]?ba|s[. ]?b[. ]?f)\b/i.test([m.description,m.reference].join(" "));

/** Solo un gesto esplicito risolve la richiesta. Cambiare movimento annulla la verifica. */
export function useVerificaBancaria(m: DatiProva) {
  const t = useT();
  const [titolo, setTitolo] = useState("");
  const [rif, setRif] = useState("");
  const [dettaglio, setDettaglio] = useState("");
  const [letto, setLetto] = useState(false);
  const risolvi = useRef<((p: Prova | null) => void) | null>(null);
  const [manuale, setManuale] = useState(false);
  const distinta = effetti(m) || manuale;
  const iban = (m.amount > 0 ? m.debtor_iban : m.creditor_iban) || m.counterparty_iban;
  const nome = m.amount > 0 ? m.debtor_name : m.creditor_name;
  const saldo = m.links.remaining;
  const chiave = JSON.stringify([m.id, saldo, m.reference, m.description, nome, iban]);
  const [iniziale, setIniziale] = useState(chiave);
  if (iniziale !== chiave) {
    setIniziale(chiave);
    setTitolo("");
  }
  useEffect(() => {
    return () => { risolvi.current?.(null); risolvi.current = null; };
  }, [chiave]);
  function chiedi(documenti: string) {
    return new Promise<Prova | null>((resolve) => {
      if (risolvi.current) return resolve(null);
      risolvi.current = resolve;
      setManuale(false); setRif(""); setDettaglio(""); setLetto(false);
      setTitolo(documenti || t("Documenti selezionati"));
    });
  }
  function fine(prova: Prova | null) {
    risolvi.current?.(prova);
    risolvi.current = null;
    setTitolo("");
  }
  const valida = letto && rif.trim().length >= 4 && dettaglio.trim().length >= 12 &&
    (!distinta || (/\d/.test(rif) && /\d/.test(dettaglio) && /[a-z]/i.test(dettaglio)));
  const dialogo = <Dialog open={!!titolo} onOpenChange={v => { if (!v) fine(null); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{distinta ? t("Verifica la distinta") : t("Verifica il documento")}</DialogTitle>
        <DialogDescription>{distinta
          ? t("Controlla ogni effetto sulla distinta. Trascrivi il numero completo di ogni fattura, inclusa la serie.")
          : t("Confronta la contabile con la controparte e il riferimento di ciascun documento.")}</DialogDescription>
      </DialogHeader>
      <div className="space-y-2 break-words rounded-md bg-muted p-3 text-sm">
        <p>{nome || t("Controparte non indicata")}{iban ? " · •••• " + iban.slice(-4) : ""}</p>
        <p>{m.description} {m.reference}</p>
        <p className="font-medium">{titolo}</p>
      </div>
      {!effetti(m) && <Button type="button" variant="outline" onClick={() => {
        setManuale(!manuale); setRif(""); setDettaglio(""); setLetto(false);
      }}>{manuale ? t("Usa una contabile") : t("Usa una distinta Ri.Ba.")}</Button>}
      <label className="text-sm">{distinta ? t("Numero distinta") : t("Riferimento contabile")}
        <Input maxLength={80} value={rif} onChange={e => setRif(e.target.value)} />
      </label>
      <label className="text-sm">{t("Prova verificata")}
        <Textarea value={dettaglio} maxLength={400} onChange={e => setDettaglio(e.target.value)}
          placeholder={distinta ? t("Riga, numero effetto e fattura per ogni quota") : t("Indica i riferimenti verificati, senza IBAN o dati personali")} />
      </label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={letto} onChange={e => setLetto(e.target.checked)} />
        {t("Ho verificato controparte, documento e importo sulla prova originale.")}</label>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => fine(null)}>{t("Lascia in attesa")}</Button>
        <Button type="button" disabled={!valida} onClick={() => fine({ p_fonte: distinta ? "distinta" : "contabile",
          p_riferimento: rif.trim(), p_dettaglio: dettaglio.trim(), p_residuo: saldo })}>{t("Registra abbinamento")}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
  return { chiedi, dialogo };
}
