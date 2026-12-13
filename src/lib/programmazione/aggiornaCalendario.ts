import type { QueryClient } from "@tanstack/react-query";

const cambioCommessa = "programmazione:commessa";
const fonti = new Set(["commesse", "cerca", "punti", "fasi", "capi", "riepilogo", "cruscotto"]);

function aggiorna(client: QueryClient, company: string, calendario: boolean) {
  void client.invalidateQueries({
    predicate: ({queryKey: [area, tipo, azienda]}) =>
      (area === "programmazione" && azienda === company && fonti.has(String(tipo))) ||
      (area === "operations-readiness" && tipo === company) ||
      (calendario && area === "calendar-orders" && azienda === company),
  });
}

const pendenti = new WeakMap<QueryClient, Set<string>>();

/** Dopo una scrittura confermata. Non tocca le bozze o le date contrattuali. */
export function commessaModificata(client: QueryClient, company?: string | null, calendario = false) {
  if (!company) return;
  // Una conferma multipla può richiamare refreshWorkQueries una volta per commessa.
  const chiave = company + (calendario ? ":tutto" : ":programma");
  const inCorso = pendenti.get(client) ?? new Set<string>();
  if (inCorso.has(chiave)) return;
  pendenti.set(client, inCorso);
  inCorso.add(chiave);
  queueMicrotask(() => inCorso.delete(chiave));
  aggiorna(client, company, calendario);
  try {
    localStorage.setItem(cambioCommessa, JSON.stringify([company, Date.now()]));
  } catch { /* Il refresh locale funziona anche senza storage. */ }
}

export function ascoltaCalendario(client: QueryClient) {
  const ascolta = (event: StorageEvent) => {
    if (!event.newValue || (event.key !== cambioCommessa && event.key !== "programmazione:aggiornata")) return;
    try {
      const dato: unknown = JSON.parse(event.newValue);
      if (!Array.isArray(dato) || typeof dato[0] !== "string" || !dato[0]) return;
      const [company, giorno] = dato;
      if (event.key === cambioCommessa) aggiorna(client, company, true);
      else if (typeof giorno === "string") {
        void client.invalidateQueries({queryKey:["programmazione","riepilogo",company],
          predicate: ({queryKey: k}) => String(k[3]) <= giorno && giorno <= String(k[4])});
        void client.invalidateQueries({queryKey:["operations-readiness", company]});
      }
    } catch { /* Evento di una versione diversa. */ }
  };
  window.addEventListener("storage", ascolta);
  return () => window.removeEventListener("storage", ascolta);
}
