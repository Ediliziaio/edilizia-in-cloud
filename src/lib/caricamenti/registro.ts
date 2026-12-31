/** I caricamenti in corso, ovunque siano partiti: li legge l'indicatore in fondo allo schermo. */
export interface CaricamentoAttivo {
  id: string;
  nome: string;
  byte: number;
  /** null = in corso ma senza una misura. */
  percentuale: number | null;
  stato: "invio" | "rete" | "fatto" | "errore";
  errore?: string;
  /** Il pop-up che l'ha avviato è ancora aperto e lo mostra già lui. */
  nascosto?: boolean;
  annulla?: () => void;
  riprova?: () => void;
}

let elenco: CaricamentoAttivo[] = [];
const ascolti = new Set<() => void>();
const avvisa = () => ascolti.forEach((a) => a());

export const caricamentiAttivi = () => elenco;
export const ascoltaCaricamenti = (a: () => void) => { ascolti.add(a); return () => { ascolti.delete(a); }; };

export function segnaCaricamento(id: string, modifica: Partial<Omit<CaricamentoAttivo, "id">>) {
  const c = elenco.find((x) => x.id === id);
  if (c && Object.entries(modifica).every(([k, v]) => c[k as keyof CaricamentoAttivo] === v)) return;
  elenco = c
    ? elenco.map((x) => (x.id === id ? { ...x, ...modifica } : x))
    : [...elenco, { id, nome: "", byte: 0, percentuale: null, stato: "invio", ...modifica }];
  avvisa();
}

export function togliCaricamento(id: string) {
  if (!elenco.some((x) => x.id === id)) return;
  elenco = elenco.filter((x) => x.id !== id);
  avvisa();
}

export const inViaggio = (c: CaricamentoAttivo) => c.stato === "invio" || c.stato === "rete";

/** All'uscita dall'account: nessun file deve partire con la sessione di chi entra dopo. */
export function fermaTuttiICaricamenti() {
  for (const c of elenco) if (inViaggio(c)) c.annulla?.();
  elenco = [];
  avvisa();
}
