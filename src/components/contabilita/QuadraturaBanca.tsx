import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { FiscalQueryState } from "@/components/fatturazione/FiscalQueryState";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const db = supabase as any;

interface ContoBanca {
  id: string; nome: string; iban: string | null; manuale: boolean; saldo: number;
  ultimo_movimento: string | null; giorni_fermo: number | null; movimenti: number;
  da_riconciliare: number; importo_da_riconciliare: number;
}
interface Quadratura { al: string; contabile: number; banca: number; differenza: number; conti: ContoBanca[] }

/** Oltre questi giorni senza movimenti un conto aggiornato a mano (CSV, Excel, PDF) si considera fermo. */
const GIORNI_FERMO = 7;

/**
 * Il conto Banca c/c della contabilità nasce da incassi e pagamenti registrati, non dall'estratto.
 * Qui si mettono a confronto: se i due numeri si allontanano, o l'estratto non è aggiornato, lo si vede.
 */
export function QuadraturaBanca({ companyId }: { companyId: string | undefined }) {
  const tr = useT();
  const q = useQuery({
    queryKey: ["contabilita-generale", companyId, "quadratura-banca"],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await db.rpc("contabilita_quadratura_banca", { p_company: companyId });
      if (error) throw error;
      return data as Quadratura;
    },
  });
  // Un controllo che non è riuscito non è un controllo superato: prima l'errore faceva sparire il riquadro.
  if (q.isError) return <FiscalQueryState loading={false} error onRetry={() => void q.refetch()} />;
  const d = q.data;
  if (d && d.differenza === null && (d.conti.length || d.contabile !== 0)) return <AvvisoInRiga testo={tr("Banca da verificare")}>
    {tr("Saldo alla data non disponibile o valuta diversa da EUR. Controlla gli estratti per conto.")}
  </AvvisoInRiga>;
  if (!d || d.conti.length === 0) return null;

  const fermi = d.conti.filter((c) => c.movimenti > 0 && (c.giorni_fermo ?? 0) > GIORNI_FERMO);
  const senzaMovimenti = d.conti.filter((c) => c.movimenti === 0 && c.manuale);
  const daRiconciliare = d.conti.reduce((n, c) => n + c.da_riconciliare, 0);
  const quadra = Math.abs(d.differenza) < 0.01;
  if (quadra && fermi.length === 0 && daRiconciliare === 0) return null;

  return (
    <AvvisoInRiga testo={<>{tr("Banca")} · {quadra ? tr("Da sistemare") : tr("Da verificare")}</>}>
      <p className="font-semibold">
        {quadra
          ? tr("Banca: la contabilità quadra con l'estratto, ma c'è da sistemare")
          : tr("Banca: la contabilità non quadra con l'estratto di {differenza}", { differenza: formatCurrency(Math.abs(d.differenza)) })}
      </p>
        <p>
          {tr("Conto Banca c/c in contabilità: {contabile}. Saldo dei conti in banca: {banca}.", {
            contabile: formatCurrency(d.contabile), banca: formatCurrency(d.banca),
          })}
          {!quadra && " " + tr("La contabilità registra incassi e pagamenti collegati a fatture e prima nota: i movimenti dell'estratto che non sono stati abbinati non ci sono, e viceversa.")}
        </p>
        <ul className="list-disc space-y-0.5 pl-5">
          {fermi.map((c) => (
            <li key={`f${c.id}`}>
              {tr("{conto}: l'ultimo movimento è del {data} ({giorni} giorni fa). Importa l'estratto aggiornato (PDF, CSV o Excel) o collega la banca.", {
                conto: c.nome, data: c.ultimo_movimento ? formatDateIt(c.ultimo_movimento) : "", giorni: c.giorni_fermo ?? 0,
              })}
            </li>
          ))}
          {senzaMovimenti.map((c) => (
            <li key={`s${c.id}`}>{tr("{conto}: nessun movimento importato.", { conto: c.nome })}</li>
          ))}
          {d.conti.filter((c) => c.da_riconciliare > 0).map((c) => (
            <li key={`r${c.id}`}>
              {tr("{conto}: {n} movimenti da riconciliare ({importo}).", { conto: c.nome, n: c.da_riconciliare, importo: formatCurrency(c.importo_da_riconciliare) })}
            </li>
          ))}
        </ul>
        <Link to="/azienda/tesoreria" className="inline-block font-medium underline underline-offset-2">{tr("Vai alla Tesoreria")}</Link>
    </AvvisoInRiga>
  );
}
