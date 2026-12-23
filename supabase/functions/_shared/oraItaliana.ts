/**
 * L'istante di un evento esterno tradotto nella data e nell'ora italiane con
 * cui vivono gli appuntamenti: `appointment_date` e `appointment_time` non
 * hanno fuso, sono l'ora di Roma.
 *
 * Google manda «2026-10-02T10:00:00+02:00», e l'offset dipende dal fuso del
 * calendario di chi l'ha creato. Il server delle edge function gira in UTC:
 * `new Date(iso).getHours()` restituisce l'ora UTC, e fino al 19/09/2026 ogni
 * evento importato da Google finiva 2 ore prima d'estate e 1 d'inverno (le
 * 10:00 diventavano le 08:00; fra mezzanotte e le due anche il giorno era
 * quello prima).
 */

const FORMATO = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** «2026-10-02T08:00:00Z» → { data: "2026-10-02", ora: "10:00" }. */
export function dataOraItaliana(iso: string | null | undefined): { data: string; ora: string } | null {
  if (!iso) return null;
  const istante = new Date(iso);
  if (Number.isNaN(istante.getTime())) return null;
  const p: Record<string, string> = {};
  for (const parte of FORMATO.formatToParts(istante)) p[parte.type] = parte.value;
  return { data: `${p.year}-${p.month}-${p.day}`, ora: `${p.hour}:${p.minute}` };
}

/**
 * L'inverso: le «10:00» del «2026-10-02» a Roma → «2026-10-02T08:00:00.000Z», come vogliono le colonne col
 * fuso (`timestamptz`). Sul server `new Date("2026-10-02T10:00:00")` sono le 10:00 UTC: fino al 23/12/2026
 * un sopralluogo o un ticket chiesto a Silvio per le 9 finiva alle 10, d'estate alle 11.
 * null se quel giorno o quell'ora non esistono.
 *
 * `romaVersoUtc` fa lo stesso conto per le prenotazioni, ma sta nella loro libreria: Silvio non la importa,
 * altrimenti ogni modifica alle prenotazioni ripubblicherebbe anche lui (funzioniDaRipubblicare.test.ts).
 */
export function istanteItaliano(data: string, ora: string): string | null {
  const scritta = `${data}T${ora}`;
  const comeUtc = Date.parse(`${scritta}:00Z`);
  // Il 31 febbraio verrebbe letto come 3 marzo e le 24:00 come il giorno dopo: se riscrivendola cambia, non è vera.
  if (Number.isNaN(comeUtc) || new Date(comeUtc).toISOString().slice(0, 16) !== scritta) return null;
  const avantiDiRoma = (t: number): number => {
    const roma = dataOraItaliana(new Date(t).toISOString());
    return roma ? Date.parse(`${roma.data}T${roma.ora}:00Z`) - t : 0;
  };
  // Due passaggi: nelle ore attorno al cambio dell'ora lo scarto letto al primo è quello sbagliato.
  return new Date(comeUtc - avantiDiRoma(comeUtc - avantiDiRoma(comeUtc))).toISOString();
}

/** Il giorno di oggi a Roma, con il nome: il modello, senza, lo tira a indovinare. */
export function oggiInParole(at: Date = new Date()): { iso: string; testo: string } {
  const f = (o: Intl.DateTimeFormatOptions, l = "it-IT") => new Intl.DateTimeFormat(l, { timeZone: "Europe/Rome", ...o }).format(at);
  const iso = f({ year: "numeric", month: "2-digit", day: "2-digit" }, "en-CA");
  const [a, m, g] = iso.split("-");
  return { iso, testo: `${f({ weekday: "long" })} ${g}/${m}/${a}` };
}
