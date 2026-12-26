import { clienteUtente } from "./aziendaTools.ts";
import { type KeyCtx, sha256Hex, type ToolDef, ToolError } from "./lib.ts";
import { canonicalJson } from "./protocol.ts";
import { leggiProgetto } from "./revisionePreventivo.ts";

type SceltaCommessa = {
  modello: { id: string; modulo: string; chiave: string };
  pref: string;
};

export function conversioneIntervento(
  scegli: (ctx: KeyCtx, chiave: unknown) => SceltaCommessa,
): ToolDef[] {
  const base = {
    chiave: { type: "string", minLength: 1, maxLength: 500 },
    progetto_id: { type: "string", format: "uuid" },
    raggruppa_capitoli: {
      type: "boolean",
      description: "Una fase per capitolo nei moduli edili. Di norma false.",
    },
  };
  const schema = {
    type: "object",
    properties: base,
    required: ["chiave", "progetto_id"],
    additionalProperties: false,
  };
  async function esegui(
    ctx: KeyCtx,
    a: Record<string, unknown>,
    salva: boolean,
  ) {
    const { modello, pref } = scegli(ctx, a.chiave);
    const id = String(a.progetto_id), db = clienteUtente(ctx);
    await leggiProgetto(db, ctx.company_id!, pref, id, modello);
    const modulo = modello.modulo === "bagni" || modello.modulo === "tetti"
      ? modello.modulo
      : pref;
    if (a.raggruppa_capitoli && (modulo === "fv" || modulo === "sr")) {
      throw new ToolError(
        "Raggruppamento disponibile solo per i moduli edili.",
      );
    }
    const rif = { p_modulo: modulo, p_progetto_id: id };
    const { data: c, error } = await db.rpc("modulo_contratto", rif);
    if (error || !c) throw new ToolError("Contratto non verificabile.");
    // Una risposta interrotta può nascondere un salvataggio riuscito. Rileggere
    // solo la commessa dello stesso contratto con il token e l'azienda correnti.
    if (!salva && c.ordine_id) {
      const ordine = await db.from("orders").select("id,order_code").eq(
        "company_id",
        ctx.company_id,
      )
        .eq("id", c.ordine_id).maybeSingle();
      if (!ordine.error && ordine.data && ordine.data.id === c.ordine_id) {
        return {
          gia_convertito: true,
          progetto_id: id,
          commessa_id: ordine.data.id,
          codice: ordine.data.order_code,
          avviso:
            "Commessa esistente. Verifica le fasi e le rate senza creare una seconda commessa.",
        };
      }
    }
    if (c.ordine_id || c.famiglia) {
      throw new ToolError(
        "Esiste già una commessa per questo contratto o per una sua copia. Verifica i lavori extra nel gestionale.",
      );
    }
    if (c.firmato !== true) {
      throw new ToolError("Serve un contratto firmato per creare la commessa.");
    }
    const parametri = {
      ...rif,
      p_raggruppa_capitoli: a.raggruppa_capitoli === true,
      p_voci_materiale: null,
    };
    const { data: p, error: err } = await db.rpc(
      "converti_modulo_commessa_atomic",
      { ...parametri, p_anteprima: true, p_impronta: null },
    );
    if (
      err || !p || p.id || typeof p.impronta !== "string" || !p.impronta ||
      !Array.isArray(p.materiali) || !Array.isArray(p.fasi) ||
      ![p.totale, p.imponibile, p.aliquota].every(Number.isFinite) ||
      p.imponibile <= 0 || p.totale <= 0 ||
      (p.rate != null && !Array.isArray(p.rate))
    ) {
      throw new ToolError(
        "Anteprima non disponibile. Controlla contratto, importi e autorizzazioni.",
      );
    }
    // L'impronta nativa resta sul server. La conferma è legata anche al consenso e alle opzioni mostrate.
    const revisione = await sha256Hex(canonicalJson({
      azienda: ctx.company_id,
      utente: ctx.created_by,
      consenso: ctx.id,
      chiave: modello.chiave,
      parametri,
      impronta: p.impronta,
      // I gruppi di misura dei serramenti ricevono un UUID nuovo a ogni anteprima.
      materiali: p.materiali.map((r: Record<string, unknown>) => ({
        ...r,
        gruppo_id: null,
      })),
      fasi: p.fasi,
      rate: p.rate ?? [],
      imponibile: p.imponibile,
      totale: p.totale,
      aliquota: p.aliquota,
      esclusi: p.esclusi ?? 0,
    }));
    const riepilogo = {
      progetto_id: id,
      chiave: modello.chiave,
      raggruppa_capitoli: parametri.p_raggruppa_capitoli,
      imponibile: p.imponibile,
      totale: p.totale,
      aliquota: p.aliquota,
      numero_materiali: p.materiali.length,
      numero_fasi: p.fasi.length,
      numero_rate_preventivo: p.rate?.length ?? 0,
      esclusi: p.esclusi ?? 0,
    };
    if (!salva) {
      const offset = Number(a.offset ?? 0);
      if (
        (offset > 0 || a.revisione !== undefined) && a.revisione !== revisione
      ) {
        throw new ToolError(
          "Riparti dalla prima pagina con la revisione corrente.",
        );
      }
      const fine = offset + 25;
      return {
        ...riepilogo,
        revisione,
        firmato: true,
        materiali: p.materiali.slice(offset, fine).map((
          r: Record<string, unknown>,
        ) => ({ nome: r.name, quantita: r.quantity })),
        fasi: p.fasi.slice(offset, fine).map((r: Record<string, unknown>) => ({
          nome: r.name,
        })),
        rate: (p.rate ?? []).slice(offset, fine).map((
          r: Record<string, unknown>,
        ) => ({ nome: r.label, importo: r.amount })),
        prossimo_offset:
          Math.max(p.materiali.length, p.fasi.length, p.rate?.length ?? 0) >
              fine
            ? fine
            : null,
        avviso:
          "Si usano i materiali proposti. Per fasi o rate assenti si applicano le impostazioni di avvio aziendali se previste.",
      };
    }
    if (a.revisione !== revisione) {
      throw new ToolError(
        "Anteprima cambiata. Ripeti anteprima_commessa_intervento e chiedi nuova conferma.",
      );
    }
    const risultato = await db.rpc("converti_modulo_commessa_atomic", {
      ...parametri,
      p_anteprima: false,
      p_impronta: p.impronta,
    });
    if (risultato.error || !risultato.data?.id) {
      throw new ToolError(
        "Conversione non confermata. Controlla la commessa nel gestionale prima di riprovare.",
      );
    }
    const commessa_id = risultato.data.id;
    let avviata = false;
    try {
      const avvio = await db.rpc("commessa_avvia", { p_order_id: commessa_id });
      avviata = !avvio.error && !!avvio.data;
    } catch { /* La conversione è già definitiva. */ }
    return {
      ...riepilogo,
      commessa_id,
      creata: true,
      avvio_confermato: avviata,
      ...(!avviata
        ? {
          avviso:
            "Commessa già creata. Verifica fasi e rate nel gestionale senza ripetere la conversione.",
        }
        : {}),
    };
  }
  return [{
    name: "anteprima_commessa_intervento",
    scope: "orders:read",
    description:
      "Anteprima della commessa da preventivo specializzato firmato. Mostra importi, materiali proposti, esclusioni, fasi e rate. Segui prossimo_offset con la stessa revisione. Se la commessa esiste già ne verifica il codice. Nessun salvataggio.",
    inputSchema: {
      ...schema,
      properties: {
        ...base,
        offset: { type: "integer", minimum: 0 },
        revisione: { type: "string", pattern: "^[a-f0-9]{64}$" },
      },
    },
    handler: (_, ctx, a) => esegui(ctx, a, false),
  }, {
    name: "converti_commessa_intervento",
    scope: "orders:write",
    conferma: true,
    description:
      "Crea la commessa dal contratto firmato con i materiali proposti. Prima mostra il riepilogo completo e le esclusioni di anteprima_commessa_intervento, chiedi conferma e riusa chiave, progetto, raggruppamento e revisione. Non ripetere se l'avvio è incerto.",
    inputSchema: {
      ...schema,
      properties: {
        ...base,
        revisione: { type: "string", pattern: "^[a-f0-9]{64}$" },
      },
      required: [...schema.required, "revisione"],
    },
    handler: (_, ctx, a) => esegui(ctx, a, true),
  }];
}
