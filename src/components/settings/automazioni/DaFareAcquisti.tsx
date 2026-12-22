/**
 * Impostazioni → Automazioni, riquadro «Da fare»: il lavoro che le regole lasciano a una persona.
 * Un numero per cosa, con dove si fa. I numeri a zero non si mostrano; se la lettura fallisce lo dice.
 * Conteggi da `acquisti_da_fare` (migrazione 20290404307000).
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface DaFare {
  proposte: number;
  da_ricontrollare: number;
  fornitori_senza_tipo: number;
  fatture_senza_fornitore: number;
  fatture_senza_identificativo: number;
}

export function useDaFareAcquisti(companyId: string) {
  return useQuery({
    queryKey: ["acquisti-da-fare", companyId],
    enabled: !!companyId,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<DaFare> => {
      const { data, error } = await db.rpc("acquisti_da_fare", { p_company: companyId });
      if (error) throw error;
      return data as DaFare;
    },
  });
}

interface Voce {
  chiave: string;
  numero: number;
  testo: string;
  dove: string;
  link?: string;
}

/** Le voci da mostrare, nell'ordine in cui conviene farle. Esportata per i test. */
export function vociDaFare(d: DaFare): Voce[] {
  const conId = d.fatture_senza_fornitore - d.fatture_senza_identificativo;
  const voci: Voce[] = [
    // Le proposte da confermare (d.proposte) no: le dice già la voce «Collegamento automatico», col suo pulsante.
    {
      chiave: "da_ricontrollare",
      numero: d.da_ricontrollare,
      testo: d.da_ricontrollare === 1 ? "fattura agganciata a un ordine per solo importo, da ricontrollare" : "fatture agganciate a un ordine per solo importo, da ricontrollare",
      dove: "«Verifica collegamenti» → Da ricontrollare",
    },
    {
      chiave: "fornitori_senza_tipo",
      numero: d.fornitori_senza_tipo,
      testo: d.fornitori_senza_tipo === 1 ? "fornitore senza tipo" : "fornitori senza tipo",
      dove: "Tipi dei fornitori",
      link: "/azienda/documenti/tipi-fornitori",
    },
    {
      chiave: "fatture_con_identificativo",
      numero: conId,
      testo: conId === 1 ? "fattura senza fornitore (estero, P.IVA non valida o doppione in rubrica)" : "fatture senza fornitore (estero, P.IVA non valida o doppione in rubrica)",
      dove: "Fornitori → fornitori dalle fatture",
      link: "/azienda/impostazioni/fornitori",
    },
    {
      chiave: "fatture_senza_identificativo",
      numero: d.fatture_senza_identificativo,
      testo:
        d.fatture_senza_identificativo === 1
          ? "fattura senza P.IVA né codice fiscale del fornitore: va scelto a mano"
          : "fatture senza P.IVA né codice fiscale del fornitore: va scelto a mano",
      dove: "Fatture ricevute",
      link: "/azienda/documenti/fatture-ricevute",
    },
  ];
  return voci.filter((v) => v.numero > 0);
}


export function DaFareAcquisti({ companyId }: { companyId: string }) {
  const t = useT();
  const { data, isLoading, isError } = useDaFareAcquisti(companyId);
  const voci = data ? vociDaFare(data) : [];
  // Restano solo le proposte, già dette sopra: né un elenco vuoto né un «niente da fare» falso.
  if (data && !voci.length && data.proposte > 0) return null;
  return (
    <section className="space-y-2" aria-labelledby="da-fare-acquisti">
      <h3 id="da-fare-acquisti" className="font-medium">{t("Da fare")}</h3>
      {isLoading && <p className="text-sm text-muted-foreground">{t("Carico…")}</p>}
      {isError && <p className="text-sm text-muted-foreground">{t("Non riesco a leggere il lavoro da fare (permesso o rete).")}</p>}
      {data && !voci.length && <p className="text-sm text-muted-foreground">{t("Niente da fare: le regole hanno chiuso tutto.")}</p>}
      {voci.length > 0 && (
        <ul className="divide-y rounded-lg border bg-card">
          {voci.map((v) => (
            <li key={v.chiave} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-2 gap-y-1 px-4 py-2 text-sm md:grid-cols-[4rem_minmax(0,1fr)_18rem] md:items-center">
              <span className="font-semibold tabular-nums">{new Intl.NumberFormat(intlCampo()).format(v.numero)}</span>
              <span>{t(v.testo)}</span>
              {v.link ? (
                <Link to={v.link} className="col-start-2 text-primary hover:underline md:col-start-auto">{t(v.dove)}</Link>
              ) : (
                <span className="col-start-2 text-muted-foreground md:col-start-auto">{t(v.dove)}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
