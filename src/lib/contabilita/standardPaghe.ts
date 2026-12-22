import type { ContoContabile } from "./libroGiornale";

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

type VocePaghe = { key: string; natura: string; codice?: string | null };
export function contoPaghe(
  r: VocePaghe,
  conti: ContoContabile[],
  scelta?: string,
) {
  const validi = conti.filter(
    (c) => c.attivo && c.movimentabile && c.natura === r.natura,
  );
  if (scelta != null) return validi.find((c) => c.id === scelta)?.id ?? "";
  const modello = modelloPaghe(r.key, r.natura);
  const codice = r.codice || modello?.codice;
  if (!codice) return "";
  const ruoli = validi.filter((c) => c.codice_standard === codice);
  const candidati = ruoli.length
    ? ruoli
    : validi.filter((c) => !c.codice_standard && c.codice === codice);
  if (candidati.length !== 1) return "";
  const c = candidati[0];
  if (
    modello &&
    ((!c.codice_standard &&
      c.descrizione.trim().toLowerCase() !== modello.nome.toLowerCase()) ||
      c.voce_cee?.replaceAll(".", "").toUpperCase() !==
        modello.voce.replaceAll(".", "").toUpperCase())
  )
    return "";
  return c.id;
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
    if (
      conti.some(
        (c) =>
          c.descrizione?.trim().toLowerCase() === modello.nome.toLowerCase(),
      )
    )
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
