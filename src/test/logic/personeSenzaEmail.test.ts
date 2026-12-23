import { describe, expect, it } from "vitest";
import { categoriaEmail, personeSenzaEmail, type InvioMancato, type LetturaPersone } from "../../components/admin/platform-health/persone";

const OGGI = "2026-12-22";
const PIANO = '{"Error":"Your plan expired. Please renew your plan."}';
const ko = (dati: Partial<InvioMancato> = {}): InvioMancato => ({
  recipient: "anna@example.it", company_id: "a1", template_type: "appuntamento_cliente_conferma", stream: "transactional", subject: "Il tuo appuntamento",
  sent_at: "2026-12-10T08:00:00Z", error_message: PIANO, contatto: null, appuntamento: "ap1", ...dati,
});
const lettura = (mancati: InvioMancato[], altro: Partial<LetturaPersone> = {}): LetturaPersone => ({
  mancati, arrivati: [], troncato: false, aziende: [{ id: "a1", name: "Edil Uno" }],
  appuntamenti: [{ id: "ap1", contact_id: "c1", appointment_date: "2026-12-24", appointment_time: "09:30:00", cancelled_at: null, status: "confermato" }],
  contatti: [{ id: "c1", first_name: "Anna", last_name: "Verdi", phone: "333 1234567", deleted_at: null }], ...altro,
});
const elenco = (mancati: InvioMancato[], altro?: Partial<LetturaPersone>) => personeSenzaEmail(lettura(mancati, altro), OGGI);

describe("chi non ha ricevuto le email", () => {
  it("la stessa email ritentata è una riga sola, con nome, telefono e appuntamento", () => {
    const [p, ...altri] = elenco([ko(), ko({ recipient: " Anna@Example.it ", sent_at: "2026-12-11T08:00:00Z" })]);
    expect(altri).toEqual([]);
    expect(p).toMatchObject({ nome: "Anna Verdi", telefono: "333 1234567", azienda: "Edil Uno", contatto: "c1", prossimo: { giorno: "2026-12-24", ora: "09:30" } });
    expect(p.email).toMatchObject([{ nome: "Conferma appuntamento", tentativi: 2, primo: "2026-12-10T08:00:00Z", ultimo: "2026-12-11T08:00:00Z" }]);
  });

  it("se il nuovo tentativo è riuscito l’ha ricevuta; un’altra email no, ma si segnala", () => {
    const { recipient, company_id, template_type, subject, appuntamento } = ko();
    const arrivata = { recipient, company_id, template_type, subject, appuntamento, sent_at: "2026-12-12T08:00:00Z" };
    expect(elenco([ko()], { arrivati: [arrivata] })).toEqual([]);
    expect(elenco([ko()], { arrivati: [{ ...arrivata, sent_at: "2026-12-09T08:00:00Z" }] })).toHaveLength(1);
    expect(elenco([ko()], { arrivati: [{ ...arrivata, company_id: "a2" }] })[0].arrivataDopo).toBeNull();
    expect(elenco([ko()], { arrivati: [{ ...arrivata, appuntamento: "ap2" }] })[0].arrivataDopo).toBe("2026-12-12T08:00:00Z");
  });

  it("indirizzi sbagliati e bloccati restano fuori, l’azienda senza credito no", () => {
    expect(elenco([ko({ error_message: "Destinatario in suppression list (hard_bounce)" }), ko({ error_message: "Indirizzo email non valido" })])).toEqual([]);
    expect(elenco([ko({ error_message: "Insufficient credits: Crediti email insufficienti" })])[0].email[0].causa).toBe("azienda-credito");
  });

  it("prima gli appuntamenti ancora da venire; annullati e passati non sono urgenti", () => {
    const app = (id: string, appointment_date: string, altro = {}) => ({ id, contact_id: null as string | null, appointment_date, appointment_time: null as string | null, cancelled_at: null as string | null, status: "confermato", ...altro });
    const persone = elenco([
      ko({ recipient: "marketing@example.it", template_type: "automation_send", stream: "marketing", appuntamento: null, sent_at: "2026-12-20T08:00:00Z" }),
      ko({ recipient: "passato@example.it", appuntamento: "p", sent_at: "2026-12-19T08:00:00Z" }),
      ko({ recipient: "annullato@example.it", appuntamento: "x" }),
      ko({ recipient: "dopo@example.it", appuntamento: "d" }),
      ko({ recipient: "oggi@example.it", appuntamento: "o" }),
    ], { appuntamenti: [app("p", "2026-12-20"), app("x", "2026-12-28", { status: "annullato" }), app("d", "2026-12-29"), app("o", OGGI)] });
    expect(persone.map((p) => p.indirizzo.split("@")[0])).toEqual(["oggi", "dopo", "passato", "annullato", "marketing"]);
    expect(persone.map((p) => !!p.prossimo)).toEqual([true, true, false, false, false]);
  });

  it("l’avviso al titolare non prende il nome del cliente", () => {
    const [p] = elenco([ko({ recipient: "titolare@example.it", template_type: "public_booking_avviso_titolare" })]);
    expect(p).toMatchObject({ nome: null, telefono: null, categoria: "interna", prossimo: null });
  });

  it("riconosce i tipi di email", () => {
    const tipo = (template_type: string, stream = "transactional") => categoriaEmail({ template_type, stream, appuntamento: null });
    for (const t of ["appuntamento_promemoria_1h", "public_booking_conferma"]) expect(tipo(t)).toBe("appuntamento");
    for (const t of ["mattino", "task_assigned", "commesse_generali_avvisi", "admin_new_lead_notification", "appuntamento_consulente_nuovo"]) expect(tipo(t)).toBe("interna");
    for (const t of ["invoice_send", "password_reset", "auth_password_changed_notification", "quote_signature"]) expect(tipo(t)).toBe("servizio");
    expect(tipo("automation_send", "marketing")).toBe("marketing");
  });
});
