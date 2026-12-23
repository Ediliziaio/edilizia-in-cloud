import { useQuery } from "@tanstack/react-query";
import { BookOpen, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { apriDocumentoPaghe } from "@/lib/paghe/apriDocumentoPaghe";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const db = supabase as any;

interface RigaScrittura {
  riga: number; dare: number | string; avere: number | string; descrizione: string | null;
  contabilita_conti: { codice: string; descrizione: string } | null;
}
interface ScritturaViva {
  id: string; numero: number; esercizio: number; data_registrazione: string; causale: string;
  contabilita_righe: RigaScrittura[];
}
interface VersamentoF24 { id: string; documento_id: string | null; anno: number; mese: number; saldo: number }

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/**
 * In che conti è finito il pagamento. Vale soprattutto per quello che non ha una fattura dietro
 * (F24, stipendi, Cassa Edile, tributi): lì il conto non si deduce da un documento, e chi paga
 * deve poter vedere dove la registrazione ha portato i soldi — e aprire il PDF da cui nasce.
 */
export function ImputazioneContabile({ companyId, scadenzaId, pagamentiIds, pagata, aperto }: {
  companyId: string; scadenzaId: string; pagamentiIds: string[]; pagata: boolean; aperto: boolean;
}) {
  const tr = useT();
  const f24 = useQuery({
    queryKey: ["scadenza-contabile", "f24", scadenzaId],
    enabled: aperto,
    queryFn: async (): Promise<VersamentoF24[]> => {
      const { data, error } = await db.from("f24_versamenti").select("id, documento_id, anno, mese, saldo").eq("company_id", companyId).eq("scadenza_id", scadenzaId).limit(3);
      if (error) throw error;
      return (data ?? []) as VersamentoF24[];
    },
  });
  const registrazioni = useQuery({
    queryKey: ["scadenza-contabile", "scritture", scadenzaId, pagamentiIds],
    enabled: aperto && pagamentiIds.length > 0,
    queryFn: async (): Promise<ScritturaViva[]> => {
      const { data, error } = await db.from("contabilita_scritture")
        .select("id, numero, esercizio, data_registrazione, causale, storno_di, contabilita_righe(riga, dare, avere, descrizione, contabilita_conti(codice, descrizione))")
        .eq("company_id", companyId).in("origine_id", pagamentiIds).is("storno_di", null).order("numero", { ascending: true }).limit(20);
      if (error) throw error;
      const elenco = (data ?? []) as ScritturaViva[];
      if (!elenco.length) return [];
      const { data: storni, error: errStorni } = await db.from("contabilita_scritture").select("storno_di").eq("company_id", companyId).in("storno_di", elenco.map((x) => x.id));
      if (errStorni) throw errStorni;
      const stornate = new Set<string>((storni ?? []).map((x: { storno_di: string }) => x.storno_di));
      return elenco.filter((x) => !stornate.has(x.id));
    },
  });

  const versamenti = f24.data ?? [];
  const scritture = registrazioni.data ?? [];
  // Niente da mostrare: una scadenza con fattura, non ancora pagata, non ha ancora un conto da far vedere.
  if (!versamenti.length && !scritture.length && !pagata) return null;

  return (
    <section className="space-y-2 rounded-lg border p-3" data-testid="imputazione-contabile">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold"><BookOpen className="h-4 w-4" /> {tr("Registrazione contabile")}</h3>
        {versamenti.filter((v) => v.documento_id).map((v) => (
          <Button key={v.id} size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs"
            onClick={() => apriDocumentoPaghe(v.documento_id as string).catch(() => toast.error(tr("Non riesco ad aprire l'F24. Riprova tra poco.")))}>
            <FileText className="h-3.5 w-3.5" />{tr("Apri l'F24 (PDF)")} · {MESI[v.mese - 1] ?? v.mese} {v.anno}
          </Button>
        ))}
      </div>
      {registrazioni.isPending && pagamentiIds.length > 0 ? <p role="status" className="text-sm text-muted-foreground">{tr("Caricamento…")}</p>
        : registrazioni.isError ? <p role="alert" className="text-sm text-destructive">{tr("Non riesco a leggere la registrazione contabile.")}</p>
        : !scritture.length ? <p className="text-sm text-muted-foreground">{pagata || pagamentiIds.length > 0 ? tr("Il pagamento non è ancora in contabilità: si registra da solo entro 15 minuti.") : tr("Si registra in contabilità quando la segni pagata.")}</p>
        : scritture.map((x) => (
          <div key={x.id} className="space-y-1">
            <p className="text-xs text-muted-foreground">{tr("Scrittura n. {numero}/{esercizio} del {data} · {causale}", { numero: x.numero, esercizio: x.esercizio, data: formatDateIt(x.data_registrazione), causale: x.causale })}</p>
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-1 pr-2 font-medium">{tr("Conto")}</th><th className="py-1 pr-2 font-medium">{tr("Note")}</th>
                <th className="py-1 pr-2 text-right font-medium">{tr("Dare")}</th><th className="py-1 text-right font-medium">{tr("Avere")}</th>
              </tr></thead>
              <tbody>
                {[...x.contabilita_righe].sort((a, b) => a.riga - b.riga).map((r) => (
                  <tr key={r.riga} className="border-b last:border-0">
                    <td className="py-1 pr-2">{r.contabilita_conti ? `${r.contabilita_conti.codice} ${r.contabilita_conti.descrizione}` : tr("Conto non disponibile")}</td>
                    <td className="py-1 pr-2 text-xs text-muted-foreground">{r.descrizione ?? ""}</td>
                    <td className="py-1 pr-2 text-right tabular-nums">{Number(r.dare) ? formatCurrency(Number(r.dare)) : ""}</td>
                    <td className="py-1 text-right tabular-nums">{Number(r.avere) ? formatCurrency(Number(r.avere)) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </section>
  );
}
