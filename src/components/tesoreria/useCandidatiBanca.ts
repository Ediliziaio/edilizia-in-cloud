import { useInfiniteQuery } from "@tanstack/react-query";
import { bankRpc } from "@/lib/finance/bankWorkspace";
import type { CandidatoRipartizione } from "./RipartizioneMovimento";

type Cursore = (number | string)[];
type Voce = CandidatoRipartizione & { cursore?: Cursore };

export function useCandidatiBanca(
  company: string,
  id: string,
  existing: boolean,
  term: string,
  enabled = true,
) {
  return useInfiniteQuery({
    queryKey: ["bank-candidati", company, id, existing, term, "pagine"],
    enabled,
    retry: false,
    initialPageParam: null as Cursore | null,
    queryFn: ({ pageParam, signal }) =>
      bankRpc<Voce[]>(
        pageParam ? "bank_candidati_pagina" : "bank_candidati_movimento",
        {
          p_company: company,
          p_tx: id,
          p_search: term,
          p_existing: existing,
          ...(pageParam ? { p_dopo: pageParam } : {}),
        },
        signal,
      ),
    getNextPageParam: (page) =>
      page.length === 100 ? page[99].cursore : undefined,
    select: (
      { pages },
    ) => [...new Map(pages.flat().map((c) => [c.key, c])).values()],
  });
}
