import type { QueryClient } from "@tanstack/react-query";

/** Aggiorna i lettori della commessa senza creare movimenti né ricontabilizzare ore. */
export function isRendicontoQueryKey(key: readonly unknown[], order: string, company?: string | null) {
  switch (key[0]) {
    case "rendiconti-giornalieri":
    case "order-economics-canonical":
      return key[1] === order;
    case "hr-commessa-ore":
      return key[1] === order && (!company || key[2] === company);
    case "rendiconto-giornaliero":
      return key[2] === order && (!company || key[3] === company);
    case "rendiconti-azienda":
    case "marginalita-widget":
      return !!company && key[1] === company;
    case "marginalita-cantieri":
      return !!company && key[2] === company;
    case "appalto-rendiconto":
      if (key[1] === "azienda-giornalieri") return !!company && key[2] === company;
      if (key[1] === "in-attesa") return key[3] === order || key[3] === "tutti";
      return key[1] === order;
    default:
      return false;
  }
}

export function refreshRendicontoQueries(qc: QueryClient, order: string, company?: string | null) {
  if (!order) return;
  void qc.invalidateQueries({ predicate: q => isRendicontoQueryKey(q.queryKey, order, company) });
}
