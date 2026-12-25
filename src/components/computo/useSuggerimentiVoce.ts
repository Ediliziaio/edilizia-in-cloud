// Quello che il listino e il prezzario propongono mentre si scrive una voce: per codice o per parole.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useDebounce } from "@/hooks/useDebounce";
import { mapUnitaMisura, useListinoVociSearch } from "@/hooks/useListinoLavorazioni";
import { costoTariffa, unitaTariffa, type CostiTariffa } from "@/lib/listino/costoTariffa";
import { usePrezzarioVociGlobalSearch } from "@/lib/prezzario/queries";
import { termineDiRicerca } from "@/lib/ricercaPostgrest";
import type { PickedVoce } from "@/components/ristrutturazione/ComputoEditor/types";

export type Suggerimento = { chiave: string; origine: "listino" | "prezzario"; etichetta: string; voce: PickedVoce };
const PER_ORIGINE = 5;
type Tariffa = CostiTariffa & { id: string; nome: string; codice: string | null; unita: string | null; unita_fatturazione: string | null; prezzo_vendita: number | null; modulo: string | null };

export function useSuggerimentiVoce(testo: string, companyId: string | undefined, attivo: boolean): { voci: Suggerimento[]; cerca: boolean } {
  const scritto = testo.trim().split("\n")[0].slice(0, 80);
  const termine = useDebounce(scritto, 300);
  const acceso = attivo && !!companyId && termine.length >= 2;
  const lavorazioni = useListinoVociSearch(termine, null, acceso, PER_ORIGINE);
  const tariffe = useQuery({
    queryKey: ["computo-suggerimenti-tariffe", companyId, termine],
    enabled: acceso, staleTime: 60_000,
    queryFn: async () => {
      const t = termineDiRicerca(termine);
      if (!t) return [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).from("tariffe_aziendali")
        .select("id, nome, codice, unita, unita_fatturazione, prezzo_vendita, costo_interno, prezzo_costo, costo_default, modulo:custom_field_values->_listino_modulo->>modulo")
        .eq("company_id", companyId!).eq("attivo", true).or(`nome.ilike.%${t}%,codice.ilike.%${t}%`).order("nome").limit(PER_ORIGINE * 2);
      if (error) throw new Error(error.message);
      // Le voci con l'area di un modulo stanno già nel listino lavorazioni: qui sarebbero doppie.
      return ((data ?? []) as Tariffa[]).filter((r) => !r.modulo).slice(0, PER_ORIGINE);
    },
  });
  const prezzario = usePrezzarioVociGlobalSearch(acceso && termine.length >= 3 ? termine : "");
  const voci = useMemo((): Suggerimento[] => !acceso ? [] : [
    ...(lavorazioni.data ?? []).map((v): Suggerimento => ({ chiave: `l-${v.id}`, origine: "listino", etichetta: v.capitolo_nome ?? "",
      voce: { descrizione: v.descrizione, unita_misura: v.unita_misura, unita_originale: v.unita_misura, prezzo_unitario: v.prezzo_unitario, costo_materiali: v.costo_materiali, costo_manodopera: v.costo_manodopera, codice_tariffa: v.codice, fonte: v.fonte } })),
    ...(tariffe.data ?? []).map((r): Suggerimento => {
      const costo = costoTariffa(r) ?? 0, unita = r.unita_fatturazione || r.unita ? unitaTariffa(r as never, "") : null;
      return { chiave: `t-${r.id}`, origine: "listino", etichetta: "", voce: { descrizione: r.nome, unita_misura: mapUnitaMisura(unita), unita_originale: unita, prezzo_unitario: Number(r.prezzo_vendita) || costo, costo_materiali: 0, costo_manodopera: costo, codice_tariffa: r.codice } };
    }),
    ...(prezzario.data ?? []).slice(0, PER_ORIGINE).map((v): Suggerimento => ({ chiave: `p-${v.id}`, origine: "prezzario", etichetta: v.fonteLabel,
      voce: { descrizione: v.descrizione, unita_misura: mapUnitaMisura(v.unita_misura), unita_originale: v.unita_misura, prezzo_unitario: Number(v.prezzo) || 0, costo_materiali: 0, costo_manodopera: 0, codice_tariffa: v.codice, fonte: v.fonteLabel } })),
  ], [acceso, lavorazioni.data, tariffe.data, prezzario.data]);
  return { voci, cerca: acceso && (lavorazioni.isFetching || tariffe.isFetching || prezzario.isFetching || scritto !== termine) };
}
