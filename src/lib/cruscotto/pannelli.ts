/**
 * I riquadri delle dashboard del Cruscotto (23/12/2026): quali sono, quanto sono larghi, in che
 * ordine stanno. Chi le usa può nasconderli e spostarli con «Modifica»; qui c'è solo la regola,
 * il disegno sta in `PannelliCruscotto`.
 */
export type IdScheda = "economico" | "operativo" | "marketing" | "call-center";

export interface DefPannello {
  id: string;
  nome: string;
  /** Prende tutta la riga: le tabelle. */
  largo?: boolean;
  /** Accanto a un altro che si adatta, i due hanno la stessa altezza. */
  stira?: boolean;
  /** Un elenco lungo: accanto ne stanno due, uno sotto l'altro. */
  alto?: boolean;
  /** Dal telefono non c'è: si legge dalla scrivania. */
  soloComputer?: boolean;
  /** Non si vede finché qualcuno non lo accende da «Modifica». */
  spento?: boolean;
}

/** Quello che si salva: l'ordine e i riquadri nascosti. Il resto è nel registro qui sotto. */
export interface SceltaPannelli {
  ordine: string[];
  nascosti: string[];
}

export const PANNELLI: Record<IdScheda, readonly DefPannello[]> = {
  economico: [
    { id: "sintesi", nome: "In sintesi", stira: true },
    { id: "andamento", nome: "Andamento", stira: true, soloComputer: true },
    { id: "da-guardare", nome: "Da guardare oggi" },
    { id: "soldi", nome: "Soldi in arrivo e in uscita", soloComputer: true },
    { id: "margini", nome: "Margine per commessa" },
    { id: "scaduto", nome: "Scaduto per età" },
    { id: "indicatori", nome: "I numeri che comandano", soloComputer: true },
    { id: "pareggio", nome: "Punto di pareggio", soloComputer: true },
    { id: "generali", nome: "Portafoglio contratti", largo: true, soloComputer: true },
    { id: "sedi", nome: "Conto per sede", largo: true, soloComputer: true },
  ],
  operativo: [
    { id: "sintesi", nome: "In sintesi" },
    { id: "programma", nome: "Il programma", alto: true },
    { id: "da-fare", nome: "Da fare adesso" },
    { id: "commesse", nome: "Commesse da seguire", largo: true },
  ],
  marketing: [
    { id: "sintesi", nome: "In sintesi", stira: true },
    { id: "percorso", nome: "Dal lead al contratto", stira: true },
    { id: "da-fare", nome: "Da fare adesso" },
    { id: "canali", nome: "Da dove arrivano i lead" },
    { id: "fasi", nome: "Opportunità aperte per fase", soloComputer: true },
    { id: "andamento", nome: "Andamento", soloComputer: true },
    { id: "persone", nome: "I commerciali", largo: true },
    { id: "confronto", nome: "Confronto canali commerciali", largo: true, soloComputer: true, spento: true },
  ],
  "call-center": [
    { id: "coda", nome: "Da chiamare adesso", alto: true },
    { id: "sintesi", nome: "In sintesi" },
    { id: "percorso", nome: "Dal lead all'appuntamento", soloComputer: true },
    { id: "appuntamenti", nome: "Appuntamenti in arrivo" },
    { id: "operatori", nome: "Gli operatori", largo: true, soloComputer: true },
  ],
};

/**
 * L'ordine salvato, più i riquadri nati dopo: ognuno entra subito dopo il suo precedente nel
 * registro, così una novità si vede al suo posto e non in fondo alla pagina.
 */
export function ordinaPannelli(definizioni: readonly DefPannello[], scelta: SceltaPannelli | null): DefPannello[] {
  const perId = new Map(definizioni.map((d) => [d.id, d]));
  const ordinati = [...new Set(scelta?.ordine ?? [])].map((id) => perId.get(id)).filter((d) => d !== undefined);
  definizioni.forEach((d, i) => {
    if (ordinati.includes(d)) return;
    const precedente = i > 0 ? ordinati.indexOf(definizioni[i - 1]) : -1;
    ordinati.splice(precedente + 1, 0, d);
  });
  return ordinati;
}

/** I nascosti adesso: quelli tolti e quelli spenti di partenza che nessuno ha ancora acceso. */
export function pannelliNascosti(definizioni: readonly DefPannello[], scelta: SceltaPannelli | null): Set<string> {
  const scelti = new Set(scelta?.ordine ?? []);
  return new Set([...(scelta?.nascosti ?? []), ...definizioni.filter((d) => d.spento && !scelti.has(d.id)).map((d) => d.id)]);
}

/** Quelli da disegnare: non nascosti, adatti allo schermo e con qualcosa dentro (permessi compresi). */
export function pannelliDaMostrare(
  definizioni: readonly DefPannello[],
  scelta: SceltaPannelli | null,
  { telefono, presenti }: { telefono: boolean; presenti: ReadonlySet<string> },
): DefPannello[] {
  const nascosti = pannelliNascosti(definizioni, scelta);
  return ordinaPannelli(definizioni, scelta).filter((d) => presenti.has(d.id) && !nascosti.has(d.id) && !(telefono && d.soloComputer));
}

export interface BandaPannelli {
  tipo: "largo" | "pari" | "colonne";
  sinistra: DefPannello[];
  destra: DefPannello[];
}

const ingombro = (colonna: readonly DefPannello[]) => colonna.reduce((somma, d) => somma + (d.alto ? 2 : 1), 0);

/** L'ultimo rimasto spaiato lascerebbe un vuoto a fianco: prende tutta la riga, sotto gli altri. */
function pareggia(banda: BandaPannelli, ultimo: DefPannello): BandaPannelli[] {
  const { sinistra, destra } = banda;
  const colonna = sinistra.includes(ultimo) ? sinistra : destra;
  const altra = colonna === sinistra ? destra : sinistra;
  if (banda.tipo !== "colonne" || altra.length === 0 || ingombro(colonna) - (ultimo.alto ? 2 : 1) !== ingombro(altra)) return [banda];
  colonna.pop();
  return [banda, { tipo: "largo", sinistra: [ultimo], destra: [] }];
}

/**
 * Dalla fila ordinata alle righe della pagina: due riquadri che si adattano stanno alla pari, uno
 * largo prende la riga, gli altri riempiono due colonne indipendenti (così nessuno ha vuoti sotto).
 */
export function disponiPannelli(visibili: readonly DefPannello[]): BandaPannelli[] {
  const bande: BandaPannelli[] = [];
  for (let i = 0; i < visibili.length; i++) {
    const uno = visibili[i];
    const ultima = bande[bande.length - 1];
    const prossimo = visibili[i + 1];
    const allaPari = (a: DefPannello | undefined, b: DefPannello | undefined) => !!a?.stira && !a.largo && !!b?.stira && !b.largo;
    if (uno.largo) {
      bande.push({ tipo: "largo", sinistra: [uno], destra: [] });
    } else if (allaPari(uno, prossimo)) {
      bande.push({ tipo: "pari", sinistra: [uno], destra: [prossimo] });
      i++;
    } else if (ultima?.tipo === "colonne") {
      (ingombro(ultima.sinistra) > ingombro(ultima.destra) ? ultima.destra : ultima.sinistra).push(uno);
    } else {
      bande.push({ tipo: "colonne", sinistra: [uno], destra: [] });
    }
    const chiude = !prossimo || prossimo.largo || allaPari(prossimo, visibili[i + 2]);
    if (chiude && bande[bande.length - 1].tipo === "colonne") bande.push(...pareggia(bande.pop()!, uno));
  }
  return bande;
}

/** Il segno che una riga di `dashboards` è la disposizione di una scheda del Cruscotto, non una dashboard creata. */
export const ICONA_STANDARD = "standard:";
export const eDashboardStandard = (d: { icon?: string | null }) => !!d.icon?.startsWith(ICONA_STANDARD);

export interface RigaStandard {
  id: string;
  icon: string | null;
  scope: string;
  owner_id: string;
  updated_at: string;
  dashboard_versions: Array<{ layout: unknown }> | null;
}
/** Per scheda: la scelta che vale e dove è scritta (la mia, quella di tutta l'azienda). */
export type RigheStandard = Partial<Record<IdScheda, { scelta: SceltaPannelli; personale: string | null; azienda: string | null }>>;

const testi = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : []);

export function leggiRigheStandard(righe: readonly RigaStandard[], userId: string): RigheStandard {
  const esito: RigheStandard = {};
  // Dalla più recente: se due amministratori salvano insieme, vale l'ultimo.
  for (const r of [...righe].sort((a, b) => b.updated_at.localeCompare(a.updated_at))) {
    const scheda = r.icon?.slice(ICONA_STANDARD.length) as IdScheda;
    const layout = r.dashboard_versions?.[0]?.layout as { globalFilters?: { pannelli?: { ordine?: unknown; nascosti?: unknown } } } | undefined;
    const pannelli = layout?.globalFilters?.pannelli;
    if (!eDashboardStandard(r) || !(scheda in PANNELLI) || !pannelli) continue;
    const personale = r.scope === "personal" && r.owner_id === userId;
    if (!personale && r.scope !== "company") continue;
    const scelta = { ordine: testi(pannelli.ordine), nascosti: testi(pannelli.nascosti) };
    const gia = esito[scheda];
    if (!gia) esito[scheda] = { scelta, personale: personale ? r.id : null, azienda: personale ? null : r.id };
    else if (personale && !gia.personale) esito[scheda] = { scelta, personale: r.id, azienda: gia.azienda };
    else if (!personale && !gia.azienda) esito[scheda] = { ...gia, azienda: r.id };
  }
  return esito;
}
