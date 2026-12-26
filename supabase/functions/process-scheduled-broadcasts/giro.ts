/**
 * Un giro degli invii di massa WhatsApp (cron ogni minuto).
 *
 * Tolta il 25/09/2026 perché il suo cron non era mai stato acceso: la pagina
 * però ha continuato a far programmare invii che nessuno spediva. Rimessa il
 * 25/12/2026, con le regole che mancavano:
 *  - un invio rimasto fermo più di un giorno NON parte più: accendendo il cron
 *    partirebbero promozioni vecchie di mesi a clienti veri;
 *  - ogni messaggio ha una chiave (invio + numero): se un giro muore a metà si
 *    riprova senza che nessuno riceva due volte, e due contatti con lo stesso
 *    numero ricevono un messaggio solo;
 *  - si salva l'id di Meta: consegnato, letto e risposto arrivano da lì;
 *  - credito finito, modello non approvato o numero scollegato fermano tutto
 *    e lo scrivono, invece di fallire una persona alla volta.
 *
 * Nessun import da internet: lo leggono sia Deno sia i test.
 */
import { type ContattoPerModello, valoriDelModello } from "../_shared/variabiliModelloWhatsApp.ts";

export const DURATA_GIRO_MS = 45_000;
export const PAUSA_MS = 1_000;
const LOTTO = 10;
const INVII_PER_GIRO = 5;
const ORA = 3_600_000;
/** La fascia oraria riapre sempre entro un giorno: oltre, l'invio è vecchio. */
const VECCHIO_MS = 24 * ORA;
/** Un messaggio «In invio» da tanto è di un giro morto a metà. */
const ORFANO_MS = 10 * 60_000;
/** I destinatari si preparano subito dopo aver creato l'invio: un attimo di pazienza. */
const PREPARAZIONE_MS = 10 * 60_000;

export interface RispostaInvio { status: number; corpo: Record<string, unknown> }
export interface Mezzi {
  // deno-lint-ignore no-explicit-any
  db: any;
  /** Chiama whatsapp-send. Se non risponde lancia: l'esito è ignoto. */
  spedisci: (corpo: Record<string, unknown>) => Promise<RispostaInvio>;
  adesso?: () => number;
  attendi?: (ms: number) => Promise<void>;
}

type Invio = {
  id: string; company_id: string; status: string; scheduled_at: string; created_at: string | null;
  wa_number_id: string | null; template_name: string | null; template_variables: unknown;
  window_start: string | null; window_end: string | null; total_contacts: number | null;
};

const INVII = "whatsapp_broadcasts";
const DESTINATARI = "whatsapp_broadcast_recipients";

/** «HH:MM» in Italia: le fasce orarie sono scritte in ora italiana. */
export function oraItaliana(ms: number): string {
  return new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
}

export function dentroLaFascia(inizio: string | null, fine: string | null, ms: number): boolean {
  if (!inizio || !fine) return true;
  const ora = oraItaliana(ms), da = inizio.slice(0, 5), a = fine.slice(0, 5);
  return da <= a ? ora >= da && ora < a : ora >= da || ora < a;
}

export type Esito =
  | { tipo: "inviato"; metaId: string | null }
  | { tipo: "saltato" | "fallito" | "ferma" | "riprova"; motivo: string };

/** Errori di Meta che valgono per tutti, non per una persona: chiave scaduta, conto, modello. */
const META_FERMA = new Set([190, 131042, 131031, 132001, 132015, 132016]);
export function leggiEsito({ status, corpo }: RispostaInvio): Esito {
  const codice = String(corpo.code ?? "");
  const testo = String(corpo.message ?? corpo.error ?? codice ?? "").slice(0, 500);
  if (status === 200 && corpo.success === true) {
    return { tipo: "inviato", metaId: typeof corpo.meta_message_id === "string" ? corpo.meta_message_id : null };
  }
  if (codice === "whatsapp_opt_out") return { tipo: "saltato", motivo: "Non vuole ricevere messaggi WhatsApp" };
  if (codice === "operation_conflict") return { tipo: "saltato", motivo: "Numero già scritto in questo invio" };
  if (corpo.error === "whatsapp_disabled" || status === 402) return { tipo: "ferma", motivo: testo || "Credito o abbonamento WhatsApp da sistemare" };
  if (status === 503) return { tipo: "riprova", motivo: testo };
  const meta = Number((corpo.meta_error as { code?: unknown } | null)?.code);
  if (META_FERMA.has(meta)) return { tipo: "ferma", motivo: testo };
  return { tipo: "fallito", motivo: testo || `Errore ${status}` };
}

export async function giroInvii({ db, spedisci, adesso = Date.now, attendi = (ms) => new Promise((r) => setTimeout(r, ms)) }: Mezzi) {
  const partenza = adesso();
  const iso = () => new Date(adesso()).toISOString();
  const conta = { inviati: 0, falliti: 0, saltati: 0, chiusi: 0, rinviati: 0 };
  const tempoFinito = () => adesso() - partenza >= DURATA_GIRO_MS;

  // deno-lint-ignore no-explicit-any
  const sicuro = async (domanda: PromiseLike<any>) => {
    const r = await domanda;
    if (r.error) throw new Error(r.error.message);
    return r;
  };

  async function contatori(id: string) {
    const quanti = async (stati: string[]) =>
      (await sicuro(db.from(DESTINATARI).select("id", { count: "exact", head: true }).eq("broadcast_id", id).in("status", stati))).count ?? 0;
    const [sent_count, failed_count, replied_count] = [
      await quanti(["sent", "delivered", "read", "replied"]), await quanti(["failed"]), await quanti(["replied"]),
    ];
    await sicuro(db.from(INVII).update({ sent_count, failed_count, replied_count }).eq("id", id));
  }

  /** Ferma tutto e lascia scritto il motivo accanto a chi non ha ricevuto niente. */
  async function chiudiConMotivo(invio: Invio, motivo: string) {
    await sicuro(db.from(INVII).update({ status: "failed", completed_at: iso() }).eq("id", invio.id).in("status", ["scheduled", "sending"]));
    await sicuro(db.from(DESTINATARI).update({ status: "cancelled", error_message: motivo, sent_at: null }).eq("broadcast_id", invio.id).eq("status", "pending"));
    await contatori(invio.id);
    conta.chiusi++;
  }

  async function lavora(invio: Invio) {
    if (invio.status === "scheduled") {
      if (adesso() - Date.parse(invio.scheduled_at) > VECCHIO_MS) {
        return await chiudiConMotivo(invio, "Non partito entro un giorno dall'orario previsto: crea un nuovo invio");
      }
      if (!invio.total_contacts) {
        if (adesso() - Date.parse(invio.created_at ?? invio.scheduled_at) < PREPARAZIONE_MS) return;
        return await chiudiConMotivo(invio, "Nessun destinatario");
      }
    }
    if (!dentroLaFascia(invio.window_start, invio.window_end, adesso())) { conta.rinviati++; return; }

    // Numero e modello si controllano una volta per giro, prima di toccare i destinatari.
    const { data: numero } = invio.wa_number_id
      ? await sicuro(db.from("ai_whatsapp_numbers").select("id, stato").eq("id", invio.wa_number_id).eq("company_id", invio.company_id).is("deleted_at", null).maybeSingle())
      : { data: null };
    if (!numero || ["suspended", "removed"].includes(numero.stato)) return await chiudiConMotivo(invio, "Il numero che scrive non è collegato");
    const { data: modelli } = await sicuro(db.from("wa_meta_templates").select("template_language, variables_count")
      .eq("company_id", invio.company_id).eq("wa_number_id", invio.wa_number_id).eq("template_name", invio.template_name).eq("status", "APPROVED").limit(1));
    const modello = modelli?.[0];
    if (!modello) return await chiudiConMotivo(invio, "Il modello non è più approvato da Meta");

    if (invio.status === "scheduled") {
      const { data } = await sicuro(db.from(INVII).update({ status: "sending", started_at: iso() }).eq("id", invio.id).eq("status", "scheduled").select("id"));
      if (!data?.length) return; // annullato o già preso da un altro giro
    }

    await sicuro(db.from(DESTINATARI).update({ status: "pending", sent_at: null })
      .eq("broadcast_id", invio.id).eq("status", "sending").lt("sent_at", new Date(adesso() - ORFANO_MS).toISOString()));

    while (!tempoFinito()) {
      const { data: attesa } = await sicuro(db.from(DESTINATARI).select("id").eq("broadcast_id", invio.id).eq("status", "pending").limit(LOTTO));
      if (!attesa?.length) {
        const { data: inCorso } = await sicuro(db.from(DESTINATARI).select("id").eq("broadcast_id", invio.id).eq("status", "sending").limit(1));
        if (!inCorso?.length) await sicuro(db.from(INVII).update({ status: "completed", completed_at: iso() }).eq("id", invio.id).eq("status", "sending"));
        break;
      }
      // Presa atomica: un altro giro in parallelo non riceve le stesse persone.
      const { data: presi } = await sicuro(db.from(DESTINATARI).update({ status: "sending", sent_at: iso() })
        .in("id", attesa.map((r: { id: string }) => r.id)).eq("status", "pending").select("id, contact_id, phone"));
      if (!presi?.length) break;

      const daRilasciare = new Set<string>(presi.map((r: { id: string }) => r.id));
      let ferma: string | null = null;
      let smetti = false;
      try {
        const { data: contatti } = await sicuro(db.from("marketing_contacts")
          .select("id, first_name, last_name, phone, email, company_name, city, province, address, postal_code, opt_out, optout_whatsapp, unsubscribed, deleted_at")
          .eq("company_id", invio.company_id).in("id", presi.map((r: { contact_id: string }) => r.contact_id)));
        // deno-lint-ignore no-explicit-any
        const perId = new Map<string, any>((contatti ?? []).map((c: { id: string }) => [c.id, c]));

        for (const r of presi as { id: string; contact_id: string; phone: string }[]) {
          if (tempoFinito()) break;
          // «Annulla» vale anche a invio iniziato: si guarda prima di ogni messaggio.
          const { data: ora } = await sicuro(db.from(INVII).select("status").eq("id", invio.id).maybeSingle());
          if (ora?.status !== "sending") { smetti = true; break; }

          const segna = async (valori: Record<string, unknown>) => {
            daRilasciare.delete(r.id);
            await sicuro(db.from(DESTINATARI).update(valori).eq("id", r.id).eq("status", "sending"));
          };
          const salta = async (motivo: string) => { conta.saltati++; await segna({ status: "skipped", error_message: motivo, sent_at: null }); };

          const contatto = perId.get(r.contact_id);
          if (!contatto || contatto.deleted_at) { await salta("Contatto eliminato"); continue; }
          if (contatto.opt_out || contatto.optout_whatsapp || contatto.unsubscribed) { await salta("Non vuole ricevere messaggi WhatsApp"); continue; }
          const { valori, mancanti } = valoriDelModello(modello.variables_count ?? 0, invio.template_variables, contatto as ContattoPerModello);
          if (mancanti.length) { await salta(`Manca nella scheda: ${mancanti.map((m) => m.campo).join(", ")}`); continue; }

          const inizio = adesso();
          let esito: Esito;
          try {
            esito = leggiEsito(await spedisci({
              company_id: invio.company_id, wa_number_id: invio.wa_number_id, to: r.phone, contact_id: r.contact_id, type: "template",
              idempotency_key: `broadcast:${invio.id}:${r.phone.replace(/\D/g, "")}`,
              template: {
                name: invio.template_name, language: modello.template_language,
                ...(valori.length ? { components: [{ type: "body", parameters: valori.map((text) => ({ type: "text", text })) }] } : {}),
              },
            }));
          } catch (e) {
            // Non si sa se è partito: resta «In invio». Fra dieci minuti si riprova con la STESSA chiave,
            // e whatsapp-send restituisce l'esito vero invece di scrivere di nuovo.
            console.error(`[invio ${invio.id}] nessuna risposta:`, e instanceof Error ? e.message : e);
            daRilasciare.delete(r.id);
            smetti = true;
            break;
          }
          if (esito.tipo === "inviato") { conta.inviati++; await segna({ status: "sent", sent_at: iso(), meta_message_id: esito.metaId, error_message: null }); }
          else if (esito.tipo === "saltato") await salta(esito.motivo);
          else if (esito.tipo === "riprova") { smetti = true; break; }
          else { conta.falliti++; await segna({ status: "failed", error_message: esito.motivo, sent_at: null }); }
          if (esito.tipo === "ferma") { ferma = esito.motivo; break; }
          await attendi(Math.max(0, PAUSA_MS - (adesso() - inizio)));
        }
      } finally {
        if (daRilasciare.size) {
          await db.from(DESTINATARI).update({ status: "pending", sent_at: null }).in("id", [...daRilasciare]).eq("status", "sending");
        }
      }
      if (ferma) return await chiudiConMotivo(invio, ferma);
      if (smetti) break;
    }
    await contatori(invio.id);
  }

  const { data: invii } = await sicuro(db.from(INVII)
    .select("id, company_id, status, scheduled_at, created_at, wa_number_id, template_name, template_variables, window_start, window_end, total_contacts")
    .in("status", ["scheduled", "sending"]).lte("scheduled_at", iso()).order("scheduled_at", { ascending: true }).limit(50));
  let lavorati = 0;
  for (const invio of (invii ?? []) as Invio[]) {
    if (tempoFinito() || lavorati >= INVII_PER_GIRO) break;
    const primaRinviati = conta.rinviati;
    try { await lavora(invio); }
    catch (e) { console.error(`[invio ${invio.id}]`, e instanceof Error ? e.message : e); }
    if (conta.rinviati === primaRinviati) lavorati++;
  }

  // Consegne e risposte arrivano dopo la fine: per tre giorni si riallineano i numeri, ogni dieci minuti.
  if (new Date(partenza).getUTCMinutes() % 10 === 0 && !tempoFinito()) {
    const { data: finiti } = await sicuro(db.from(INVII).select("id").eq("status", "completed")
      .gte("completed_at", new Date(partenza - 72 * ORA).toISOString()).order("completed_at", { ascending: false }).limit(10));
    for (const f of finiti ?? []) await contatori(f.id);
  }
  return { ...conta, invii: invii?.length ?? 0 };
}
