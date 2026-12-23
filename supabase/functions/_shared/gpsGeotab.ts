/**
 * Geotab: le soste dei furgoni. Si entra con archivio, utente e password dell'azienda; Geotab risponde anche con il
 * server su cui stanno i dati («ThisServer» se è quello di partenza).
 * Solo le soste di almeno dieci minuti: per sapere in quale cantiere era il furgone il percorso non serve.
 */
export interface Sosta { chiave: string; targa: string | null; nome: string | null; arrivo: string; partenza: string; lat: number; lng: number }
export interface Accesso { archivio: string; utente: string; password: string; /** Solo Webfleet. */ chiave?: string }
export class AccessoNegato extends Error {}
type Rete = (url: string, init: RequestInit) => Promise<Response>;

export async function sosteGeotab(a: Accesso, dal: Date, al: Date, rete: Rete): Promise<Sosta[]> {
  let server = "my.geotab.com";
  const chiama = async <T>(method: string, params: Record<string, unknown>): Promise<T> => {
    const r = await rete(`https://${server}/apiv1`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ method, params }) });
    const corpo = await r.json().catch((): null => null) as { result?: T; error?: { message?: string; errors?: { name?: string }[] } } | null;
    if (corpo?.error) {
      const nomi = (corpo.error.errors ?? []).map((e) => e.name).join(" ");
      if (/InvalidUser|DbUnavailable|DatabaseNotFound/i.test(`${nomi} ${corpo.error.message ?? ""}`)) throw new AccessoNegato("Geotab non riconosce archivio, utente o password.");
      throw new Error("Geotab ha rifiutato la richiesta");
    }
    if (!r.ok || !corpo || corpo.result === undefined) throw new Error("Geotab non risponde");
    return corpo.result;
  };
  const login = await chiama<{ path: string; credentials: Record<string, unknown> }>("Authenticate", { database: a.archivio, userName: a.utente, password: a.password });
  if (login.path && login.path !== "ThisServer") {
    // L'indirizzo arriva da fuori: si va solo sui server di Geotab.
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.geotab\.com$/i.test(login.path)) throw new Error("Geotab ha indicato un server sconosciuto");
    server = login.path;
  }
  const credentials = login.credentials;
  const mezzi = await chiama<{ id: string; name?: string; licensePlate?: string }[]>("Get", { typeName: "Device", credentials, resultsLimit: 5000 });
  const viaggi = await chiama<{ id: string; device?: { id: string }; stop?: string; nextTripStart?: string; stopPoint?: { x: number; y: number } }[]>("Get", {
    typeName: "Trip", credentials, resultsLimit: 5000, search: { fromDate: dal.toISOString(), toDate: al.toISOString() },
  });
  const perId = new Map(mezzi.map((m) => [m.id, m]));
  return viaggi.flatMap((v) => {
    const p = v.stopPoint, arrivo = Date.parse(v.stop ?? "");
    // Ancora fermo: Geotab mette una data lontanissima. Vale fino ad adesso, e il giro dopo la allunga.
    const partenza = Math.min(Date.parse(v.nextTripStart ?? "") || al.getTime(), al.getTime());
    if (!p || (!p.x && !p.y) || Math.abs(p.y) > 90 || Math.abs(p.x) > 180 || !(partenza - arrivo >= 600_000)) return [];
    const m = perId.get(v.device?.id ?? "");
    return [{ chiave: `geotab:${v.id}`, targa: m?.licensePlate?.trim() || null, nome: m?.name?.trim() || null, arrivo: new Date(arrivo).toISOString(), partenza: new Date(partenza).toISOString(), lat: p.y, lng: p.x }];
  });
}
