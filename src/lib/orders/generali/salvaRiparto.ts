import { confrontaAziende } from "@/lib/auth/aziendaServer";
import type { Metodo } from "./verificaMargini";

type Esito = {data:unknown;error:unknown};
type Servizio = {
  rpc: (nome:string, parametri?:Record<string,unknown>)=>PromiseLike<Esito>;
};

/** Controllo al clic, anche se il controllo periodico non ha ancora rilevato il cambio. */
export async function scriviRiparto(db:Servizio, azienda:string | undefined, generale:string,
  versione:string, prima:Record<string,Metodo>, criteri:Record<string,Metodo>) {
  if (!azienda) throw new Error("Seleziona l’azienda prima di salvare il riparto.");
  const sessione = await db.rpc("get_my_company_id");
  if (sessione.error || typeof sessione.data !== "string" ||
      confrontaAziende(azienda,sessione.data).stato !== "allineata") {
    throw new Error("Riparto non salvato. Verifica l’azienda attiva e riallinea la sessione prima di riprovare.");
  }
  const {error} = await db.rpc("generale_riparto_residui",{
    p_generale: generale, p_versione: versione, p_prima: prima, p_criteri: criteri,
  });
  if (error) throw new Error("Riparto non salvato. Verifica i permessi e ricarica la bozza.");
}
