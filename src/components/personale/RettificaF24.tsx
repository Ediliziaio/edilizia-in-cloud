import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";

type Anteprima = {
  importo: number;
  orfane?: number;
  crediti?: number;
  inAvere?: number;
  giaRettificato?: number;
  motivo?: string;
  scrittura?: { id: string; numero: number; data: string };
  contoCrediti?: boolean;
  periodoAperto?: boolean;
};

/**
 * Il pagamento dell'F24 ha messo in Avere su 13.12 i crediti compensati (1655, 1701, 1704): la
 * prima nota del consulente li ha già su 05.12, e il debito IRPEF risulta pagato due volte.
 * Qui si vede il giroconto che lo rimette a posto (Dare 13.12 / Avere 05.12) e lo si registra
 * solo confermando. La scrittura del pagamento non si tocca.
 */
export function RettificaF24({
  company,
  f24,
  onFatto,
}: {
  company: string;
  f24: string;
  onFatto: () => void;
}) {
  const client = useQueryClient();
  const [busy, B] = useState(false);
  const key = ["paghe-rettifica-f24", company, f24];
  const q = useQuery({
    queryKey: key,
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "paghe_rettifica_f24" as never,
        { p_company: company, p_f24: f24, p_conferma: false } as never,
      );
      if (error) throw new Error(error.message);
      return data as unknown as Anteprima;
    },
  });
  const a = q.data;
  async function applica() {
    if (!a || busy) return;
    const testo = a.importo
      ? `Registrare il giroconto di ${formatCurrency(a.importo)}: Dare 13.12 Erario c/ritenute, Avere 05.12 Crediti d’imposta? La scrittura del pagamento F24 resta com’è.`
      : "Stornare la rettifica rimasta senza il suo pagamento F24?";
    if (!window.confirm(testo)) return;
    B(true);
    try {
      const { error } = await supabase.rpc(
        "paghe_rettifica_f24" as never,
        { p_company: company, p_f24: f24, p_conferma: true } as never,
      );
      if (error) throw new Error(error.message);
      toast.success("Rettifica registrata. Rileggo il mese.");
      onFatto();
      void refreshFinancialQueries(client);
    } catch (e) {
      toast.error((e as Error).message || "Rettifica non registrata");
    } finally {
      await q.refetch();
      B(false);
    }
  }
  if (q.isPending) return <p>Calcolo la rettifica del pagamento F24…</p>;
  if (q.isError)
    return (
      <p role="alert">
        Rettifica non disponibile: {(q.error as Error).message}.{" "}
        <button type="button" className="underline" onClick={() => void q.refetch()}>
          Riprova
        </button>
      </p>
    );
  if (!a || (!a.importo && !a.orfane)) {
    return a?.motivo ? <p className="text-muted-foreground">{a.motivo}</p> : null;
  }
  const bloccata = !!a.importo && (a.contoCrediti === false || a.periodoAperto === false);
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-sm">
      <strong>Rettifica guidata del pagamento F24</strong>
      {!!a.importo && a.scrittura && (
        <p>
          La scrittura n. {a.scrittura.numero} del {formatDateIt(a.scrittura.data)} ha messo in Avere su 13.12
          crediti compensati per {formatCurrency(a.importo)}
          {a.giaRettificato ? ` (già rettificati ${formatCurrency(a.giaRettificato)})` : ""}. Il
          giroconto proposto:
        </p>
      )}
      {!!a.importo && (
        <table className="w-full tabular-nums">
          <tbody>
            <tr>
              <td>13.12 Erario c/ritenute</td>
              <td className="text-right">Dare {formatCurrency(a.importo)}</td>
            </tr>
            <tr>
              <td>05.12 Crediti d’imposta e acconti</td>
              <td className="text-right">Avere {formatCurrency(a.importo)}</td>
            </tr>
          </tbody>
        </table>
      )}
      {!!a.orfane && (
        <p>
          {a.orfane === 1 ? "Una rettifica precedente è rimasta" : `${a.orfane} rettifiche precedenti sono rimaste`}{" "}
          senza il pagamento a cui si riferiva (stornato e rifatto): confermando si storna.
        </p>
      )}
      {a.contoCrediti === false && (
        <p role="alert">Manca il conto 05.12 nel piano dei conti: crealo prima di rettificare.</p>
      )}
      {a.periodoAperto === false && (
        <p role="alert">Il periodo del pagamento è chiuso: la rettifica va concordata con il consulente.</p>
      )}
      <button
        type="button"
        disabled={busy || bloccata}
        className="rounded border px-3 py-1 disabled:opacity-50"
        onClick={applica}
      >
        {a.importo ? "Registra la rettifica" : "Storna la rettifica orfana"}
      </button>
    </div>
  );
}
