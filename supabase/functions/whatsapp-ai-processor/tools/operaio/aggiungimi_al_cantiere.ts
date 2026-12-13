// Cantieri non assegnati (07/12/2026): la persona si aggiunge da sé al cantiere su cui
// ha lavorato, se l'azienda lo permette. Sempre dopo un Sì (requires_confirmation).
// L'ufficio riceve l'avviso dal database (campo_autoassegna_cantiere).

import { cercaCantiereNominato, etichettaCommessa } from "../shared/cantiereFuoriSquadra.ts";
import { oggiARoma } from "../shared/cantieriAperti.ts";
import { errResult, okResult, type ToolCtx, type ToolDef, type ToolResult } from "../shared/types.ts";

interface Args { cantiere_id?: string; cantiere?: string; giorno?: "oggi" | "ieri" }

export const aggiungimiAlCantiereDef: Omit<ToolDef, "handler"> = {
  name: "aggiungimi_al_cantiere",
  description: "Aggiunge la persona alla squadra di un cantiere su cui ha lavorato ma non è assegnata, per oggi o ieri, se l'azienda lo permette. Usalo dopo che uno strumento ha risposto NON_IN_SQUADRA, sempre con chiedi_conferma prima. L'ufficio viene avvisato.",
  parameters: {
    type: "object",
    properties: {
      cantiere_id: { type: "string", description: "L'id restituito da NON_IN_SQUADRA" },
      cantiere: { type: "string", description: "Indirizzo, cliente o codice detto dalla persona, se manca l'id" },
      giorno: { type: "string", enum: ["oggi", "ieri"] },
    },
    additionalProperties: false,
  },
  requires_grants: ["rapportino.write"],
  requires_confirmation: true,
};

export async function aggiungimiAlCantiere(ctx: ToolCtx, args: Args): Promise<ToolResult> {
  if (!ctx.user_id) return errResult("senza_account", "Per aggiungerti a un cantiere serve il tuo accesso all’app. Chiedi all’ufficio.");
  let id = /^[0-9a-f-]{36}$/i.test(args.cantiere_id ?? "") ? args.cantiere_id! : null;
  let nome = "";
  if (!id) {
    const trovati = await cercaCantiereNominato(ctx, args.cantiere ?? "");
    if (trovati.length !== 1) {
      return errResult("cantiere_da_indicare", trovati.length
        ? "Quale cantiere?\n" + trovati.map(c => "• " + etichettaCommessa(c)).join("\n")
        : "Non trovo quel cantiere. Indica l’indirizzo, il cliente o il codice della commessa.");
    }
    id = trovati[0].id;
    nome = etichettaCommessa(trovati[0]);
  }
  if (!nome) {
    const { data } = await ctx.supabase.from("orders").select("order_code, client_name, description, indirizzo_lavori")
      .eq("company_id", ctx.company_id).eq("id", id).is("deleted_at", null).maybeSingle();
    if (!data) return errResult("cantiere_non_disponibile", "Non trovo quel cantiere. Indica l’indirizzo o il codice della commessa.");
    nome = etichettaCommessa(data);
  }
  const oggi = oggiARoma();
  const giorno = args.giorno === "ieri"
    ? new Date(Date.parse(oggi + "T12:00:00Z") - 86_400_000).toISOString().slice(0, 10) : oggi;
  const { data, error } = await ctx.supabase.rpc("campo_autoassegna_cantiere", {
    p_company_id: ctx.company_id, p_order_id: id, p_user_id: ctx.user_id, p_giorno: giorno, p_fonte: "whatsapp",
  });
  if (error) return errResult("autoassegnazione_non_riuscita", "Non sono riuscito ad aggiungerti al cantiere. Chiedi all’ufficio.");
  const esito = (data as { esito?: string } | null)?.esito;
  const quando = args.giorno === "ieri" ? "per ieri" : "per oggi";
  if (esito === "aggiunto") {
    return okResult({ order_id: id, giorno }, `Fatto: ti ho aggiunto al cantiere ${nome} ${quando}. L’ufficio è avvisato. Ora puoi mandare rapportino, ore, bolle e foto di questo cantiere.`);
  }
  if (esito === "gia_assegnato") return okResult({ order_id: id, giorno }, `Sei già in squadra sul cantiere ${nome}.`);
  if (esito === "solo_capi") return errResult("solo_capi", "Nella tua azienda solo i capisquadra possono aggiungersi da soli a un cantiere. Chiedi al capo o all’ufficio.");
  return errResult("solo_ufficio", "Nella tua azienda è l’ufficio ad assegnare i cantieri. Chiedi all’ufficio di aggiungerti.");
}
