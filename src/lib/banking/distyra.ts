/**
 * Collegamento del conto corrente con Distyra (PSD2, sola lettura).
 *
 * E' il canale in uso: Salt Edge non ha mai avuto credenziali configurate e non ha
 * nessuna connessione viva. Distyra copre 333 banche italiane, il primo collegamento
 * e' gratis e ogni successivo costa 5 euro al mese.
 */
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";

export class ConsensoInAttesa extends Error {}

export function ricordaTentativo(azienda:string, id:string, renewal=false) {
  try {
    sessionStorage.setItem("distyra:"+azienda,JSON.stringify({id,renewal,quando:Date.now()}));
  } catch { /* Il ritorno con dy resta disponibile. */ }
}

export function riprendiTentativo(azienda:string):{id:string;renewal:boolean}|undefined {
  try {
    const key="distyra:"+azienda;
    const raw=sessionStorage.getItem(key);
    if (!raw) return;
    sessionStorage.removeItem(key);
    const {id,quando,renewal}=JSON.parse(raw);
    if (typeof id==="string" && Date.now()-quando>=0 && Date.now()-quando<30*60000) return {id,renewal:renewal===true};
  } catch { /* Nessun tentativo locale affidabile. */ }
}

export async function invokeDistyra(companyId: string | null | undefined, body: Record<string, unknown>, options: { onScreen?: boolean } = {}) {
  if (!companyId) throw new Error("Seleziona un'azienda per collegare il conto.");
  const onScreen = options.onScreen === true && typeof document !== "undefined" && document.visibilityState === "visible";
  const { data, error } = await supabase.functions.invoke("bank-distyra", { body: { ...body, company_id: companyId, on_screen: onScreen } });
  if (error) {
    const ripiego = "Collegamento bancario non disponibile. Riprova fra poco.";
    if (body.action === "finalize" && error.context instanceof Response && error.context.status===409) {
      const dettaglio=await error.context.clone().json().catch(():null=>null);
      if (dettaglio?.code==="consenso_in_attesa") throw new ConsensoInAttesa(dettaglio.error);
    }
    const messaggio = await edgeErrorMessage(error, ripiego);
    throw new Error(/Failed to (send|fetch)|non-2xx|NetworkError|Load failed/i.test(messaggio) ? ripiego : messaggio);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

/**
 * Si apre solo un indirizzo di Distyra. La specifica non dichiara il dominio della pagina
 * ospitata, quindi si accetta qualunque sottodominio di distyra.com in https e nient'altro:
 * un indirizzo che arrivasse manomesso porterebbe il cliente a mettere le credenziali della
 * banca su un sito altrui.
 */
export function validDistyraUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password
      && (u.hostname === "distyra.com" || u.hostname.endsWith(".distyra.com"));
  } catch { return false; }
}
