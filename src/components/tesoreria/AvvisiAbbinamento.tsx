import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatDateIt } from "@/lib/formatters";
import { avvisiAbbinamento, type AvvisoAbbinamento, type DocumentoDaControllare, type MovimentoDaControllare } from "@/lib/finance/avvisiAbbinamento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const CON_FATTURA = ["ricevuta", "rata_fornitore", "scadenza"];

/** Quando è stata emessa la fattura dietro a ogni riga: l'elenco dei candidati porta la scadenza, non l'emissione. */
async function leggiEmissioni(company: string, documenti: { key: string; tipo: string; id: string }[]) {
  const fattura = new Map<string, string>();
  for (const d of documenti) if (d.tipo === "ricevuta") fattura.set(d.key, d.id);
  for (const [tipo, tabella] of [["rata_fornitore", "rate_fornitori"], ["scadenza", "scadenze"]] as const) {
    const righe = documenti.filter((d) => d.tipo === tipo);
    if (!righe.length) continue;
    // `string` di proposito: nei tipi generati `scadenze.fattura_ricevuta_id` non c'è ancora.
    const { data, error } = await supabase.from(tabella).select("id, fattura_ricevuta_id" as string)
      .eq("company_id", company).in("id", righe.map((d) => d.id));
    if (error) throw error;
    const perId = new Map((data as unknown as { id: string; fattura_ricevuta_id: string | null }[]).map((r) => [r.id, r.fattura_ricevuta_id]));
    for (const d of righe) { const f = perId.get(d.id); if (f) fattura.set(d.key, f); }
  }
  if (!fattura.size) return {};
  const { data, error } = await supabase.from("fatture_ricevute").select("id, data_fattura")
    .eq("company_id", company).in("id", [...new Set(fattura.values())]);
  if (error) throw error;
  const date = new Map(data.map((f) => [f.id, f.data_fattura]));
  return Object.fromEntries([...fattura].map(([key, id]) => [key, date.get(id) ?? null]));
}

export function useAvvisiAbbinamento(company: string, m: MovimentoDaControllare, documenti: DocumentoDaControllare[]) {
  const conData = m.transaction_type === "debit"
    ? documenti.filter((d) => CON_FATTURA.includes(d.tipo)).map(({ key, tipo, id }) => ({ key, tipo, id })) : [];
  const emissioni = useQuery({
    queryKey: ["abbinamento-emissioni", company, conData.map((d) => d.key).sort().join(",")],
    enabled: conData.length > 0,
    staleTime: 60_000,
    retry: false,
    queryFn: () => leggiEmissioni(company, conData),
  });
  return {
    avvisi: avvisiAbbinamento(m, documenti, emissioni.data),
    inLettura: conData.length > 0 && emissioni.isPending,
    dateNonLette: emissioni.isError,
  };
}

export function ElencoAvvisi({ avvisi, dateNonLette = false }: { avvisi: AvvisoAbbinamento[]; dateNonLette?: boolean }) {
  const t = useT();
  if (!avvisi.length && !dateNonLette) return null;
  return (
    <div role="status" className="flex w-full basis-full gap-2 rounded-md border border-orange-200 bg-orange-50 p-2 text-xs text-orange-950">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-700" />
      <ul className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
        {avvisi.map((a) => (
          <li key={`${a.tipo}:${a.key}`}>
            <strong>{a.titolo}</strong>{": "}
            {a.tipo === "fornitore"
              ? t("nella causale del movimento non compare «{nome}». Controlla che il fornitore sia quello giusto.", { nome: a.nome })
              : t("la fattura è del {emissione}, dopo il pagamento del {pagamento}. Controlla che non sia un’altra fattura.", { emissione: formatDateIt(a.emissione), pagamento: formatDateIt(a.pagamento) })}
          </li>
        ))}
        {dateNonLette && <li>{t("Non è stato possibile leggere la data delle fatture: controllala prima di confermare.")}</li>}
      </ul>
    </div>
  );
}

/** Vicino a «Conferma»: cosa non torna tra il pagamento e i documenti scelti. */
export function AvvisiAbbinamento({ company, movimento, documenti }: { company: string; movimento: MovimentoDaControllare; documenti: DocumentoDaControllare[] }) {
  return <ElencoAvvisi {...useAvvisiAbbinamento(company, movimento, documenti)} />;
}
