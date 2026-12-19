// Le regole del backup a blocchi (20/09/2026), senza chiamate: si provano da sole.
//
// Perché esiste. Il backup settimanale chiedeva al database il dump intero di
// ogni azienda in una sola istruzione (admin_esporta_azienda), e PostgREST
// ferma un'istruzione a 8 secondi. Finché le aziende erano piccole bastava;
// il 20/09 le quattro più grandi — BeMade, Il Bagno Group, Best Infissi e la
// Demo — sono andate tutte in «statement timeout», e due erano senza copia già
// dalla domenica prima. Nessuno l'ha visto: il cron non legge la risposta.
//
// Il backup a blocchi esisteva già per l'area super admin (19/09). Qui le due
// decisioni che servono per usarlo con tutte: chi va a blocchi, e quanto è
// grande un blocco.

// La cartella nuova ha un orario UTC e un ID univoco. Le copie giornaliere restano leggibili.
const GIORNO_BACKUP = "\\d{4}-\\d{2}-\\d{2}";
const ID_BACKUP = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const GENERAZIONE_BACKUP = `${GIORNO_BACKUP}-\\d{9}-${ID_BACKUP}`;
export const CARTELLA_BACKUP_BLOCCHI = new RegExp(`^(?:${GIORNO_BACKUP}|${GENERAZIONE_BACKUP})$`);
export const TOKEN_RIPRESA_BACKUP = new RegExp(
  `^(?:${GIORNO_BACKUP}|(${GENERAZIONE_BACKUP})/ripresa-${ID_BACKUP}\\.json)$`,
);

// Un blocco è un file, e passa tutto intero dalla memoria della funzione
// (256 MB). Il peso di una riga cambia di mille volte da una tabella all'altra:
// 5.000 note sono 2 MB, 5.000 email con il corpo HTML sono 137 MB. Quindi si
// parte bassi e ci si regola sul peso del blocco appena letto.
// Il primo blocco di fatture può già superare 43 MB con 500 righe.
// Si misura prima un campione piccolo; anche una singola riga può essere grande.
export const BLOCCO_INIZIALE = 50;
export const BLOCCO_MINIMO = 1;
export const BLOCCO_MASSIMO = 5000;
/** Sotto questo peso (caratteri) il prossimo blocco raddoppia. */
export const BLOCCO_LEGGERO = 1_000_000;
/** Sopra questo peso il prossimo blocco si dimezza. */
export const BLOCCO_PESANTE = 4_000_000;

/**
 * Quanto testo scrive una chiamata prima di passare la mano. Il limite vero è la CPU: l'area super admin moriva
 * verso i 480 MB, dopo due minuti. Oltre si riparte in una chiamata nuova dal blocco a cui si era arrivati.
 */
export const TETTO_TESTO_PER_CHIAMATA = 100_000_000;
/** Un backup che non finisce in tante chiamate ha qualcosa che non va: si chiude dichiarandosi incompleto. */
export const MASSIMO_CHIAMATE = 40;

const entro = (n: number) => Math.max(BLOCCO_MINIMO, Math.min(BLOCCO_MASSIMO, Math.round(n)));

/** Quante righe chiedere al prossimo blocco, visto quanto pesava l'ultimo. */
export function prossimoLimite(limite: number, caratteriUltimoBlocco: number): number {
  if (caratteriUltimoBlocco > BLOCCO_PESANTE) return entro(limite / 2);
  if (caratteriUltimoBlocco < BLOCCO_LEGGERO) return entro(limite * 2);
  return entro(limite);
}

/**
 * Un blocco non è passato (troppo lento, troppo grande): si riprova dallo
 * stesso punto con un quarto delle righe. `null` = era già al minimo, la
 * tabella si dichiara fallita e si va avanti con le altre.
 */
export function limiteDopoErrore(limite: number): number | null {
  if (limite <= BLOCCO_MINIMO) return null;
  return entro(limite / 4);
}

// admin_backup_da_comprimere ammette blocchi fino a 30 MiB.
// Un record indivisibile deve comunque essere salvato per intero.
export function riduciBloccoGrande(righe: number, testo: string): number | null {
  const max = 30 * 1024 * 1024;
  if (righe <= 1 || testo.length * 3 <= max) return null;
  const bytes = new Blob([testo]).size;
  if (bytes <= max) return null;
  return Math.max(1, Math.floor(righe * max / bytes * 0.9));
}
