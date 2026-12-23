/**
 * Webfleet (ex TomTom Telematics): le soste dei furgoni. Guida: WEBFLEET.connect 1.76.
 * L'elenco dei viaggi arriva per tutti i furgoni in una richiesta sola; la sosta è il tempo tra la fine di un viaggio e
 * l'inizio del successivo. L'elenco delle soste (showStandStills) andrebbe chiesto un furgone alla volta, sei al minuto.
 * Le richieste dello stesso utente non possono sovrapporsi, e i viaggi si chiedono al massimo una volta al minuto.
 */
import { type Accesso, AccessoNegato, type Sosta } from "./gpsGeotab.ts";

type Rete = (url: string, init: RequestInit) => Promise<Response>;
type Riga = Record<string, unknown>;
export class TroppePresto extends Error {}
const NON_RICONOSCIUTO = new Set([1101, 1105, 1106, 1114, 1132, 1140, 1143, 1146, 4107]);
const NON_ABILITATO = new Set([45, 8014]);
/** Oltre un mese Webfleet vuole un furgone per volta: 28 giorni vanno bene anche a febbraio. */
const MASSIMO = 28 * 86_400_000;

export async function sosteWebfleet(a: Accesso, dal: Date, al: Date, rete: Rete): Promise<Sosta[]> {
  const basic = btoa(String.fromCharCode(...new TextEncoder().encode(`${a.utente}:${a.password}`)));
  const chiedi = async (action: string, altri: Record<string, string> = {}): Promise<Riga[]> => {
    const q = new URLSearchParams({ lang: "en", account: a.archivio, apikey: a.chiave ?? "", action, outputformat: "json", useUTF8: "true", useISO8601: "true", ...altri });
    const r = await rete(`https://csv.webfleet.com/extern?${q}`, { headers: { Authorization: `Basic ${basic}` } });
    const testo = await r.text();
    let corpo: unknown = null;
    try { corpo = JSON.parse(testo); } catch { /* gli errori arrivano come «codice, descrizione» */ }
    // Il codice sta nell'intestazione; per sicurezza si guarda anche nel testo.
    const codice = Number(r.headers.get("X-Webfleet-Errorcode") ?? (corpo as Riga | null)?.errorCode ?? /^\s*(\d+)\s*,/.exec(testo)?.[1] ?? 0);
    if (codice === 63) return []; // nessun dato nel periodo
    if (NON_RICONOSCIUTO.has(codice) || r.status === 401) throw new AccessoNegato("Webfleet non riconosce account, utente, password o chiave.");
    if (NON_ABILITATO.has(codice)) throw new AccessoNegato("Questo utente Webfleet non è abilitato a collegare altri programmi: chiedi all'assistenza Webfleet.");
    if (codice === 8011 || codice === 8015) throw new TroppePresto("Webfleet accetta una richiesta al minuto: aspetta un minuto e riprova.");
    if (codice || !r.ok || !Array.isArray(corpo)) throw new Error("Webfleet non risponde");
    return corpo as Riga[];
  };
  // Prima i furgoni: una password sbagliata si scopre qui, senza consumare la richiesta al minuto dei viaggi.
  const mezzi = await chiedi("showVehicleReportExtern");
  const da = new Date(Math.max(dal.getTime(), al.getTime() - MASSIMO));
  const viaggi = await chiedi("showTripReportExtern", { range_pattern: "ud", rangefrom_string: da.toISOString(), rangeto_string: al.toISOString() });

  const testo = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
  const chi = (r: Riga) => testo(r.objectuid) || testo(r.objectno);
  const perMezzo = new Map(mezzi.map((m) => [chi(m), m]));
  const perFurgone = new Map<string, Riga[]>();
  for (const v of viaggi) perFurgone.set(chi(v), [...(perFurgone.get(chi(v)) ?? []), v]);

  return [...perFurgone].flatMap(([furgone, suoi]) => {
    const m = perMezzo.get(furgone);
    suoi.sort((x, y) => Date.parse(testo(x.start_time)) - Date.parse(testo(y.start_time)));
    return suoi.flatMap((v, i): Sosta[] => {
      const arrivo = Date.parse(testo(v.end_time)), lat = Number(v.end_latitude) / 1e6, lng = Number(v.end_longitude) / 1e6;
      // Ultimo viaggio: è ancora fermo. Vale fino ad adesso, e il giro dopo la corregge.
      const partenza = Math.min(Date.parse(testo(suoi[i + 1]?.start_time)) || al.getTime(), al.getTime());
      // I viaggi segnati come privati non ci riguardano.
      if (Number(v.tripmode) === 1 || !testo(v.tripid) || (!lat && !lng) || !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180) || !(partenza - arrivo >= 600_000)) return [];
      return [{ chiave: `webfleet:${testo(v.tripid)}`, targa: testo(m?.licenseplatenumber) || null, nome: testo(m?.objectname) || testo(v.objectname) || null, arrivo: new Date(arrivo).toISOString(), partenza: new Date(partenza).toISOString(), lat, lng }];
    });
  });
}
