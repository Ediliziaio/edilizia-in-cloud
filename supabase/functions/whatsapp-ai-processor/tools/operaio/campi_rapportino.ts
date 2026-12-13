import { requireSiteAccess } from "../shared/siteAccess.ts";
import { verificaContestoRapportino } from "./rapportinoSquadra.ts";
import { oggiARoma } from "../shared/cantieriAperti.ts";
// Cosa chiede l'azienda, oltre a ore e lavori, sul rapportino di questa commessa.
//
// Senza questo, un rapportino dettato a voce arriva all'ufficio senza i campi che
// l'azienda ha deciso (i metri quadri del giorno, la spunta sulla sicurezza): il
// modulo vive nell'app Campo e il bot non lo guardava.

import type { ToolCtx, ToolResult, ToolDef } from "../shared/types.ts";
import { errResult, okResult } from "../shared/types.ts";
import { resolveCantiere } from "../shared/resolve_cantiere.ts";
import { leggiModuloWhatsapp, campoDaChiedere } from "../shared/moduloDelCantiere.ts";

export const campiRapportinoDef: Omit<ToolDef, "handler"> = {
  name: "campi_rapportino",
  description:
    "Dice quali informazioni l'azienda vuole sul rapportino di un cantiere, oltre a ore, lavori e materiali. " +
    "Chiamalo PRIMA di crea_rapportino ogni volta che il cantiere e' noto. " +
    "Chiedi all'operaio SOLO i campi in `da_chiedere`, tutti in UN messaggio e con parole sue; " +
    "quelli in `facoltativi` non si chiedono, si compilano solo se l'operaio ne parla da se'. " +
    "Poi passa le risposte a crea_rapportino in campi_extra, con le chiavi esatte. " +
    "Se l'operaio non sa rispondere o non risponde, manda lo stesso il rapportino: li completa l'ufficio.",
  parameters: {
    type: "object",
    properties: {
      order_id: { type: "string", description: "UUID cantiere (orders.id). Opzionale se c'e' cantiere_hint." },
      cantiere_hint: { type: "string", description: "Nome parziale del cantiere." },
    },
    additionalProperties: false,
  },
  requires_grants: ["rapportino.write"],
};

export async function campiRapportino(
  ctx: ToolCtx,
  args: { order_id?: string; cantiere_hint?: string },
): Promise<ToolResult<{
  da_chiedere: ReturnType<typeof campoDaChiedere>[];
  facoltativi: ReturnType<typeof campoDaChiedere>[];
  cantiere_id: string;
}>> {
  let orderId = args.order_id;
  if (!orderId) {
    const resolved = await resolveCantiere(ctx, args.cantiere_hint);
    if (!resolved.cantiere_id) {
      return errResult("cantiere_ambiguous", resolved.ask_user ?? "A quale cantiere ti riferisci?");
    }
    orderId = resolved.cantiere_id;
  }
  let campi;
  try {
    await requireSiteAccess(ctx, orderId);
    const regole = await verificaContestoRapportino(ctx, orderId, oggiARoma(ctx.sentAt ? new Date(ctx.sentAt) : new Date()));
    campi = (await leggiModuloWhatsapp(ctx, orderId, regole)).campi;
  } catch {
    return errResult("modulo_non_disponibile", "Non posso verificare i permessi o il modulo della commessa. Riprova.");
  }
  // Separati apposta: un'azienda che ha solo campi facoltativi non deve vedere il
  // bot fare domande che prima non faceva.
  return okResult({
    da_chiedere: campi.filter(c => c.obbligatorio).map(campoDaChiedere),
    facoltativi: campi.filter(c => !c.obbligatorio).map(campoDaChiedere),
    cantiere_id: orderId,
  });
}
