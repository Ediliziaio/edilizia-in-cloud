import type { ContoContabile } from "./libroGiornale";
import { nomeConto } from "./nomeConto";

// Modelli facoltativi per piani esistenti. Non determinano da soli la destinazione contabile.
export const standardPaghe = {
  compensi: {
    codice: "30.15",
    nome: "Compensi amministratori",
    natura: "costo",
    voce: "B.7",
  },
  edile: {
    codice: "30.14",
    nome: "Contributi Cassa Edile",
    natura: "costo",
    voce: "B.9.b",
  },
  debitoEdile: {
    codice: "13.21",
    nome: "Debiti verso Cassa Edile",
    natura: "passivo",
    voce: "D.13",
  },
  attivi: {
    codice: "20.06",
    nome: "Arrotondamenti attivi",
    natura: "ricavo",
    voce: "A.5",
  },
  passivi: {
    codice: "30.41",
    nome: "Arrotondamenti passivi",
    natura: "costo",
    voce: "B.14",
  },
} as const;

export function modelloPaghe(key: string, natura: string) {
  const modello =
    key === "arrInps" || key === "arrNetto"
      ? natura === "ricavo"
        ? standardPaghe.attivi
        : standardPaghe.passivi
      : key === "compensi" || key === "edile" || key === "debitoEdile"
        ? standardPaghe[key]
        : undefined;
  return modello?.natura === natura ? modello : undefined;
}

export function codiceDisponibile(codice: string, conti: ContoContabile[]) {
  return !conti.some(
    (c) => c.codice === codice || c.codice_standard === codice,
  );
}

const ARROTONDAMENTI = new Set(["arrInps", "arrNetto"]);
type VocePaghe = { key: string; natura: string; codice?: string | null };
export function contoPaghe(
  r: VocePaghe,
  conti: ContoContabile[],
  scelta?: string,
) {
  const validi = conti.filter(
    (c) => c.attivo && c.movimentabile && c.natura === r.natura,
  );
  if (scelta != null) {
    const scelto = validi.find((c) => c.id === scelta)?.id;
    // Gli arrotondamenti cambiano segno da un mese all'altro: il conto ricordato per il mese
    // scorso (attivo) non vale se oggi l'arrotondamento è un costo. Si torna alla proposta.
    if (scelto || !ARROTONDAMENTI.has(r.key)) return scelto ?? "";
  }
  const modello = modelloPaghe(r.key, r.natura);
  const codice = r.codice || modello?.codice;
  if (!codice) return "";
  const voceOk = (c: ContoContabile) =>
    !modello ||
    c.voce_cee?.replaceAll(".", "").toUpperCase() ===
      modello.voce.replaceAll(".", "").toUpperCase();
  const ruoli = validi.filter((c) => c.codice_standard === codice);
  let candidati = ruoli.length
    ? ruoli
    : validi.filter(
        (c) =>
          !c.codice_standard &&
          c.codice === codice &&
          (!modello || nomeConto(c.descrizione) === nomeConto(modello.nome)),
      );
  // Nessun conto col codice del modello: vale un conto con un nome equivalente e la stessa voce.
  if (!candidati.length && modello)
    candidati = validi.filter(
      (c) => nomeConto(c.descrizione) === nomeConto(modello.nome),
    );
  if (candidati.length !== 1 || !voceOk(candidati[0])) return "";
  return candidati[0].id;
}

export function propostePaghe(
  righe: VocePaghe[],
  conti: ContoContabile[],
  mappa: Record<string, string>,
) {
  const gruppi = new Map<
    string,
    { modello: NonNullable<ReturnType<typeof modelloPaghe>>; chiavi: string[] }
  >();
  for (const r of righe) {
    const modello = modelloPaghe(r.key, r.natura);
    if (!modello || mappa[r.key] || !codiceDisponibile(modello.codice, conti))
      continue;
    if (conti.some((c) => nomeConto(c.descrizione) === nomeConto(modello.nome)))
      continue;
    if (
      !conti.some(
        (c) =>
          c.codice === modello.codice.split(".")[0] &&
          c.attivo &&
          !c.movimentabile &&
          c.natura === r.natura &&
          c.sezione_cee === (r.natura === "passivo" ? "SPP" : "CE"),
      )
    )
      continue;
    const gruppo = gruppi.get(modello.codice) ?? {
      modello,
      chiavi: [] as string[],
    };
    gruppo.chiavi.push(r.key);
    gruppi.set(modello.codice, gruppo);
  }
  return Array.from(gruppi.values());
}

/**
 * Il conto scelto per una voce delle paghe è lontano da quello che la voce usa di solito?
 * («Salari e stipendi» su «Materiali di consumo».) Non blocca: il piano dei conti è dell'azienda,
 * e un sottoconto o un conto con lo stesso nome vanno bene. Restituisce il codice atteso, o null.
 */
export function contoInsolito(
  r: VocePaghe,
  scelto: ContoContabile | undefined,
  conti: ContoContabile[],
): string | null {
  if (!scelto) return null;
  const atteso = r.codice || modelloPaghe(r.key, r.natura)?.codice;
  if (!atteso) return null;
  const codice = scelto.codice_standard || scelto.codice;
  if (codice === atteso || codice.startsWith(atteso + ".")) return null;
  const nome = nomeConto(scelto.descrizione);
  const modello = modelloPaghe(r.key, r.natura);
  const nomiAttesi = new Set(
    [
      ...conti
        .filter((c) => c.codice === atteso || c.codice_standard === atteso)
        .map((c) => nomeConto(c.descrizione)),
      ...(modello ? [nomeConto(modello.nome)] : []),
    ].filter(Boolean),
  );
  if (nomiAttesi.has(nome)) return null;
  // Il compenso di un collaboratore ha il suo conto, che di solito si chiama così.
  if (r.key === "compensi" && /compens|collabor/i.test(scelto.descrizione)) return null;
  return atteso;
}
