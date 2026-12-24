/**
 * CrmFirmographicsCard — cluster dei contatti per SETTORE (codice ATECO) e per
 * DIMENSIONE azienda (company_size). Completa il cluster per mestiere/zona.
 *
 * I conteggi li fa il database su tutti i contatti (useCrmSegmenti); empty-state
 * se ATECO e dimensione non sono compilati.
 */
import { useMemo } from "react";
import { Factory } from "lucide-react";
import { nomeAteco } from "@/lib/crm/ateco";
import { Barrette, Riquadro } from "./Riquadro";
import { useCrmSegmenti } from "./useCrmSegmenti";

export function CrmFirmographicsCard({ companyId }: { companyId: string }) {
  // Conta il database su TUTTI i contatti (prima: campione di 5.000).
  const q = useCrmSegmenti(companyId);

  const { ateco, sizes } = useMemo(
    () => ({
      ateco: (q.data?.ateco ?? []).map((a) => ({ nome: nomeAteco(a.ateco), valore: a.n })),
      sizes: (q.data?.dimensioni ?? []).map((d) => ({ nome: d.dimensione, valore: d.n })),
    }),
    [q.data],
  );

  return (
    <Riquadro titolo="Rubrica per settore" icona={Factory} nota="da codice ATECO" inAttesa={q.isLoading}
      vuoto={ateco.length === 0 && sizes.length === 0 && "ATECO e dimensione non ancora compilati sui contatti."}>
      <Barrette righe={ateco} />
      {sizes.length ? (
        <div className="mt-3">
          <h3 className="mb-2 text-xs font-medium text-muted-foreground">Per dimensione</h3>
          <Barrette righe={sizes} />
        </div>
      ) : <p className="mt-3 border-t pt-2 text-xs text-muted-foreground">La dimensione dell'azienda non è compilata su nessun contatto.</p>}
    </Riquadro>
  );
}
