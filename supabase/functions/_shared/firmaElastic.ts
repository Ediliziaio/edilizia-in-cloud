/**
 * La firma DKIM da pubblicare per un dominio, letta dalla risposta di Elastic Email.
 *
 * Ogni dominio ha la sua chiave a 2048 bit: va copiata dall'account, non da un altro
 * dominio. Fino al 16/12/2026 la pagina mostrava a tutti la stessa chiave fissa a
 * 1024 bit: chi la inseriva correttamente restava «In attesa» per sempre.
 *
 * Niente API Deno: la prova anche Vitest.
 */
export interface FirmaDominio {
  host: string;
  value: string;
}

/** Legge dal provider la firma di QUESTO dominio. null = non letta: si avvisa, mai una chiave di riserva. */
export async function leggiFirmaElastic(apiKey: string, domain: string): Promise<FirmaDominio | null> {
  if (!apiKey) return null;
  try {
    const res = await fetch(`https://api.elasticemail.com/v4/domains/${encodeURIComponent(domain)}`, {
      headers: { "X-ElasticEmail-ApiKey": apiKey },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      console.warn(`firmaElastic: firma di ${domain} non letta: ${res.status}`);
      return null;
    }
    const firma = firmaDaElastic(await res.json().catch((): unknown => null), domain);
    if (!firma) console.warn(`firmaElastic: la risposta per ${domain} non contiene una firma utilizzabile`);
    return firma;
  } catch (e) {
    console.warn(`firmaElastic: firma di ${domain} non letta:`, e instanceof Error ? e.message : String(e));
    return null;
  }
}

const testo = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** La chiave pubblica vera dentro `p=`: un valore troncato o un segnaposto non passa. */
const chiaveDentro = (valore: string) => /(?:^|;)\s*p=([A-Za-z0-9+/=]{200,})\s*(?:;|$)/.exec(valore)?.[1] ?? null;

/** null = la risposta non contiene una firma utilizzabile: meglio nessun valore che uno sbagliato. */
export function firmaDaElastic(risposta: unknown, dominio: string): FirmaDominio | null {
  const r = (risposta ?? {}) as Record<string, unknown>;
  const rec = (r.DKIMRecord ?? r.dkimRecord ?? r.DkimRecord) as Record<string, unknown> | null | undefined;
  if (!rec || typeof rec !== "object") return null;

  // Nei pannelli DNS il valore si scrive intero e senza virgolette: i pezzi
  // "…" "…" della notazione dei file di zona si riuniscono qui.
  const unito = testo(rec.RecordValue).replace(/"\s*"/g, "").replace(/"/g, "").trim();
  let value = chiaveDentro(unito) ? unito : "";
  if (!value) {
    const chiave = testo(rec.PublicKey).replace(/-----[^-]+-----/g, "").replace(/["\s]/g, "");
    const dichiarata = chiaveDentro(chiave);
    if (dichiarata) value = chiave;
    else if (/^[A-Za-z0-9+/=]{200,}$/.test(chiave)) value = `k=rsa;t=s;p=${chiave}`;
  }
  if (!value) return null;

  // Il selettore documentato è `api`; se un giorno cambia, lo dice la risposta.
  const selettore = testo(rec.Selector).toLowerCase().replace(/\._domainkey.*$/, "");
  const nome = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(selettore) ? selettore : "api";
  return { host: `${nome}._domainkey.${dominio}`, value };
}
