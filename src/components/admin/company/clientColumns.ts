import { colonnePerFinestra, useColonneScelte } from "@/components/admin/useColonneScelte";

export type ColKey = "plan" | "mrr" | "users" | "customers" | "orders" | "lastAccess" | "trial" | "health" | "owner" | "email" | "sector" | "tags";

/** `larghezza` in px: ogni cliente sta su una riga sola, quindi le colonne hanno spazio dichiarato. */
export const COLONNE_CLIENTI: { key: ColKey; label: string; larghezza: number }[] = [
  { key: "plan", label: "Piano", larghezza: 116 },
  { key: "mrr", label: "Canone al mese", larghezza: 100 },
  { key: "users", label: "Staff", larghezza: 74 },
  { key: "customers", label: "Clienti finali", larghezza: 84 },
  { key: "orders", label: "Commesse", larghezza: 108 },
  { key: "lastAccess", label: "Ultimo accesso", larghezza: 96 },
  { key: "trial", label: "Cliente dal / scadenza prova", larghezza: 112 },
  { key: "health", label: "Attività", larghezza: 122 },
  { key: "owner", label: "Responsabile", larghezza: 136 },
  { key: "email", label: "Email", larghezza: 210 },
  { key: "sector", label: "Settore", larghezza: 130 },
  { key: "tags", label: "Etichette", larghezza: 160 },
];

/** Colonne sempre presenti: selezione, dettagli, stato, azioni; più il minimo per leggere il nome. */
export const LARGHEZZA_FISSA = 36 + 32 + 104 + 76;
const LARGHEZZA_NOME = 150;
export function larghezzaMinima(colonne: ColKey[]): number {
  return LARGHEZZA_FISSA + LARGHEZZA_NOME + COLONNE_CLIENTI.reduce((s, c) => s + (colonne.includes(c.key) ? c.larghezza : 0), 0);
}

/**
 * Se le colonne entrano nel riquadro non impone niente; se tanto si deve scorrere,
 * dà al nome (che resta fermo) lo spazio per leggersi intero. Da usare dentro un
 * contenitore con `container-type: inline-size`.
 */
export function minimaTabella(colonne: ColKey[]): string {
  const minima = larghezzaMinima(colonne);
  return `clamp(0px, (${minima}px - 100cqw) * 9999, ${minima + 55}px)`;
}

/** Dalla più importante: chi non ha scelto le colonne vede tutte quelle che entrano nella finestra. */
const SOGLIE: [ColKey, number][] = [
  ["lastAccess", 0], ["plan", 1024], ["mrr", 1024], ["users", 1280], ["health", 1280],
  ["orders", 1360], ["trial", 1440], ["owner", 1600], ["customers", 1680], ["email", 1900],
];
const REGOLE = {
  chiave: "companies_visible_cols",
  ordine: COLONNE_CLIENTI.map((c) => c.key),
  soglie: SOGLIE,
  daIgnorare: [["plan", "lastAccess", "health"], ["plan", "mrr", "users", "lastAccess", "health"]].map((v) => JSON.stringify(v)),
};
export const colonnePredefinite = (finestra: number): ColKey[] => colonnePerFinestra(REGOLE, finestra);
export const useColonneClienti = () => useColonneScelte<ColKey>(REGOLE);
