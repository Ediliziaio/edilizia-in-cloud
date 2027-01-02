import type { Query, QueryClient } from "@tanstack/react-query";

const fontiOrdine = new Set(["order-economics-canonical", "order-economics-vehicles",
  "oes-employees", "oes-external-teams", "oes-errors", "oes-salespeople", "merce-da-fatturare",
  "order-phases-progress", "order_work_phases", "order-items", "commessa-costi-da-completare"]);
const fontiAzienda = new Set(["commessa-impegni-acquisti", "affidabilita-conto", "commessa-bolle-ddt", "commessa-fatture-fornitori"]);

export function fonteConto(k: readonly unknown[], ordine: string, azienda: string) {
  const nome = String(k[0]);
  if (nome === "order_work_phases") return k[1] === ordine && (k[2] == null || k[2] === azienda);
  if (fontiOrdine.has(nome)) return k[1] === ordine;
  if (fontiAzienda.has(nome)) return k[1] === azienda && k[2] === ordine;
  // La verifica SDI aggiorna solo gli esiti di invio, non gli importi.
  if (nome === "ordine-fatture") return k[1] === ordine && k[2] === azienda && k[3] !== "trasmissione";
  if (nome === "orders") return k[1] === "detail" && k[2] === ordine && (k[3] == null || k[3] === azienda);
  return ((nome === "order-supplier-payments" && k[1] === "quadro") ||
    (nome === "company-costs" && k[1] === "commessa-diretti")) && k[2] === ordine && k[3] === azienda;
}

// Nella coda finanziaria può non esserci alcuna richiesta in volo tra due letture.
// Contano anche le fonti invalidate e in attesa, mai quelle di un'altra scheda.
export function statoLetturaConto(client: QueryClient, ordine: string, azienda: string) {
  return statoFonti(client.getQueryCache().getAll().filter(q => fonteConto(q.queryKey, ordine, azienda)));
}

function statoFonti(fonti: Iterable<Query>) {
  let attesa = false;
  for (const q of fonti) {
    if (!q.isActive()) continue;
    const s = q.state;
    if (s.fetchStatus === "paused") return "offline";
    if (s.status === "error" && s.fetchStatus === "idle") return "errore";
    // Un controllo periodico (es. fatture ogni 15 s) mantiene valida la lettura
    // precedente. Una modifica esplicita invece invalida le fonti fino a fine lettura.
    if (s.isInvalidated || s.status !== "success") attesa = true;
  }
  return attesa ? "attesa" : "pronto";
}

export type StatoLetturaConto = ReturnType<typeof statoLetturaConto>;

// Una sola scansione alla sottoscrizione. Durante le riletture seriali React
// chiede molte volte lo stato, anche con migliaia di altre schede in cache.
export function osservaConto(client: QueryClient, ordine: string, azienda: string) {
  const cache = client.getQueryCache();
  const fonti = new Set<Query>();
  let attivo = false;
  return {
    stato: () => attivo ? statoFonti(fonti) : statoLetturaConto(client, ordine, azienda),
    subscribe(notify: () => void) {
      for (const q of cache.getAll()) if (fonteConto(q.queryKey, ordine, azienda)) fonti.add(q);
      attivo = true;
      const stop = cache.subscribe(event => {
        if (event.type === "observerResultsUpdated") return;
        const q = event.query;
        if (event.type === "added" && fonteConto(q.queryKey, ordine, azienda)) fonti.add(q);
        if (!fonti.has(q)) return;
        if (event.type === "removed") fonti.delete(q);
        notify();
      });
      return () => { stop(); attivo = false; fonti.clear(); };
    },
  };
}
