import { useCallback, useState, useSyncExternalStore } from "react";

interface Regole<K extends string> {
  /** Nome in localStorage. */
  chiave: string;
  /** Tutte le colonne, nell'ordine in cui si vedono. */
  ordine: K[];
  /** Da che larghezza di finestra ogni colonna entra da sola; chi manca si vede solo se scelto. */
  soglie: [K, number][];
  /** Vecchi valori di fabbrica finiti in memoria: non sono una scelta della persona. */
  daIgnorare?: string[];
}

export function colonnePerFinestra<K extends string>({ ordine, soglie }: Pick<Regole<K>, "ordine" | "soglie">, finestra: number): K[] {
  const entrano = new Set(soglie.filter(([, min]) => finestra >= min).map(([k]) => k));
  return ordine.filter((k) => entrano.has(k));
}

function leggiScelta<K extends string>({ chiave, ordine, daIgnorare = [] }: Regole<K>): K[] | null {
  try {
    const dati: unknown = JSON.parse(localStorage.getItem(chiave) ?? "null");
    if (!Array.isArray(dati)) return null;
    const valide = dati.filter((k): k is K => (ordine as unknown[]).includes(k));
    return valide.length === 0 || daIgnorare.includes(JSON.stringify(valide)) ? null : valide;
  } catch { return null; }
}

const ascolta = (cb: () => void) => { window.addEventListener("resize", cb); return () => window.removeEventListener("resize", cb); };

/** Colonne visibili: quelle scelte dalla persona, altrimenti tutte quelle che entrano nella finestra. */
export function useColonneScelte<K extends string>(regole: Regole<K>) {
  // Il gradino, non i pixel: la pagina si ridisegna solo quando cambia una colonna.
  const gradino = () => Math.max(...regole.soglie.map(([, min]) => (window.innerWidth >= min ? min : 0)));
  const finestra = useSyncExternalStore(ascolta, gradino, () => 1440);
  const [scelta, setScelta] = useState<K[] | null>(() => leggiScelta(regole));
  const visibili = scelta ?? colonnePerFinestra(regole, finestra);
  const { chiave } = regole;
  const salva = useCallback((colonne: K[] | null) => {
    setScelta(colonne);
    try {
      if (colonne) localStorage.setItem(chiave, JSON.stringify(colonne)); else localStorage.removeItem(chiave);
    } catch { /* memoria del browser non disponibile: la scelta vale fino alla ricarica */ }
  }, [chiave]);
  const cambia = (key: K) => {
    const nuove = visibili.includes(key) ? visibili.filter((k) => k !== key) : [...visibili, key];
    salva(nuove.length ? nuove : null);
  };
  return { visibili, personalizzate: scelta !== null, cambia, ripristina: () => salva(null) };
}
