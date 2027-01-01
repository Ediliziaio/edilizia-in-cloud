import { Button } from "@/components/ui/button";
import { useVerificaBancaria, type Prova } from "./VerificaBancaria";
export function VerificaUscita({ movimento, disabilitato, testo, collega }: {
  movimento: import("@/hooks/useExpensePaymentDetail").MovimentoBancaProposto;
  disabilitato: boolean;
  testo: string;
  collega: (prova: Prova) => void;
}) {
  const saldo = Math.abs(movimento.importo);
  const verifica = useVerificaBancaria({ id: movimento.transaction_id, description: movimento.causale,
    reference: null, amount: -saldo, links: { remaining: saldo } });
  return <>
    {verifica.dialogo}
    <Button type="button" size="sm" variant="outline" disabled={disabilitato} onClick={async () => {
      const prova = await verifica.chiedi(movimento.righe.map(r => (r.titolo || r.tipo) + " · " +
        r.importo.toLocaleString("it-IT", {style:"currency",currency:"EUR"})).join(" + "));
      if (prova) collega(prova);
    }}>{testo}</Button>
  </>;
}
