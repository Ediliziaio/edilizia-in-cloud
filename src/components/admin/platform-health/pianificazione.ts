/** Lettura delle pianificazioni di pg_cron: cinque campi, orari in UTC. */

const MINUTO = 60_000;
const GIORNO = 86_400_000;
const GIORNI = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];

interface Pianificazione {
  minuti: number[];
  ore: number[];
  giorni: Set<number>;
  mesi: Set<number>;
  settimana: Set<number>;
  giorniLiberi: boolean;
  settimanaLibera: boolean;
}

function campo(testo: string, min: number, max: number): number[] | null {
  const valori = new Set<number>();
  for (const parte of testo.split(",")) {
    const trovato = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/.exec(parte);
    if (!trovato) return null;
    const [, da, a, passo] = trovato;
    const inizio = da === "*" ? min : Number(da);
    const fine = a != null ? Number(a) : da === "*" || passo ? max : inizio;
    const salto = passo ? Number(passo) : 1;
    if (inizio < min || fine > max || inizio > fine || salto < 1) return null;
    for (let n = inizio; n <= fine; n += salto) valori.add(n);
  }
  return [...valori].sort((x, y) => x - y);
}

export function leggiPianificazione(schedule: string | null | undefined): Pianificazione | null {
  const campi = schedule?.trim().split(/\s+/);
  if (campi?.length !== 5) return null;
  const [minuti, ore, giorni, mesi, settimana] = [
    campo(campi[0], 0, 59), campo(campi[1], 0, 23), campo(campi[2], 1, 31), campo(campi[3], 1, 12), campo(campi[4], 0, 7),
  ];
  if (!minuti || !ore || !giorni || !mesi || !settimana) return null;
  return {
    minuti, ore, giorni: new Set(giorni), mesi: new Set(mesi), settimana: new Set(settimana.map((g) => g % 7)),
    giorniLiberi: campi[2].startsWith("*"), settimanaLibera: campi[4].startsWith("*"),
  };
}

function giornoValido(p: Pianificazione, data: Date) {
  if (!p.mesi.has(data.getUTCMonth() + 1)) return false;
  const mese = p.giorni.has(data.getUTCDate());
  const settimana = p.settimana.has(data.getUTCDay());
  // Regola di cron: se giorno del mese e della settimana sono entrambi indicati, ne basta uno.
  return p.giorniLiberi || p.settimanaLibera ? mese && settimana : mese || settimana;
}

function cerca(schedule: string | null | undefined, da: number, verso: 1 | -1): Date | null {
  const p = leggiPianificazione(schedule);
  if (!p || !Number.isFinite(da)) return null;
  const mezzanotte = Math.floor(da / GIORNO) * GIORNO;
  const orari = p.ore.flatMap((ora) => p.minuti.map((minuto) => (ora * 60 + minuto) * MINUTO));
  if (verso === -1) orari.reverse();
  for (let i = 0; i <= 366; i++) {
    const giorno = mezzanotte + verso * i * GIORNO;
    if (!giornoValido(p, new Date(giorno))) continue;
    const trovato = orari.find((orario) => verso === 1 ? giorno + orario > da : giorno + orario <= da);
    if (trovato != null) return new Date(giorno + trovato);
  }
  return null;
}

export const partenzaPrecedente = (schedule: string | null | undefined, da: number) => cerca(schedule, da, -1);
export const partenzaSuccessiva = (schedule: string | null | undefined, da: number) => cerca(schedule, da, 1);

const oraItaliana = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

/** «Ogni 5 minuti», «Ogni giorno alle 04:20»: l'ora è quella italiana della data di riferimento. */
export function frequenzaInParole(schedule: string | null | undefined, riferimento: number): string {
  const p = leggiPianificazione(schedule);
  if (!p) return schedule || "—";
  const ogniGiorno = p.giorniLiberi && p.settimanaLibera && p.mesi.size === 12;
  const passo = p.minuti.length > 1 ? p.minuti[1] - p.minuti[0] : 60;
  const regolare = p.minuti.every((m, i) => i === 0 || m - p.minuti[i - 1] === passo) && p.minuti.length === Math.round(60 / passo);
  if (ogniGiorno && p.ore.length === 24 && regolare) {
    return passo === 1 ? "Ogni minuto" : passo === 60 ? "Ogni ora" : "Ogni " + passo + " minuti";
  }
  const volte = p.ore.length * p.minuti.length;
  if (volte > 1) {
    const ore = p.ore.length > 1 ? p.ore[1] - p.ore[0] : 0;
    if (ogniGiorno && p.minuti.length === 1 && ore * p.ore.length === 24 && p.ore.every((o, i) => i === 0 || o - p.ore[i - 1] === ore)) {
      return "Ogni " + ore + " ore";
    }
    return volte + " volte al giorno" + (ogniGiorno ? "" : ", solo in certi giorni");
  }
  const prossima = partenzaSuccessiva(schedule, riferimento);
  const alle = prossima ? " alle " + oraItaliana.format(prossima) : "";
  if (ogniGiorno) return "Ogni giorno" + alle;
  if (p.giorniLiberi && p.settimana.size === 1) return "Ogni " + GIORNI[[...p.settimana][0]] + alle;
  if (p.settimanaLibera && p.giorni.size === 1 && p.mesi.size === 12) return "Il giorno " + [...p.giorni][0] + " di ogni mese" + alle;
  return "In certi giorni" + alle;
}
