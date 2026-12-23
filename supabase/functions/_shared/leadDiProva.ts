// Il lead di prova («Fai una prova» nel pop-up di Facebook e Instagram) percorre la
// strada dei lead veri: contatto, opportunità, automazioni. Ma dietro non c'è nessuno:
// i messaggi al contatto partirebbero verso un numero che può essere di un estraneo.

/** Come nasce l'id di un lead di prova in meta-api-proxy: resta in meta_lead_id sul contatto. */
export const PREFISSO_LEAD_DI_PROVA = "test_";

export function eLeadDiProva(metaLeadId: unknown): boolean {
  return typeof metaLeadId === "string" && metaLeadId.startsWith(PREFISSO_LEAD_DI_PROVA);
}

/** Azioni che scrivono o telefonano al contatto, col campo che le manda invece a un destinatario fisso. */
const VERSO_IL_CONTATTO: Record<string, string | null> = {
  send_email: "email_to",
  send_whatsapp: "whatsapp_to",
  send_whatsapp_locale: null,
  send_company_whatsapp_locale: null,
  send_sms: "sms_to",
  send_ai_message: null,
  call_with_ai_agent: null,
};

/** true se l'azione raggiungerebbe il contatto; un destinatario fisso (un collega) non lo raggiunge. */
export function azioneVersoIlContatto(azione: string, cfg: Record<string, unknown>): boolean {
  if (!(azione in VERSO_IL_CONTATTO)) return false;
  const campo = VERSO_IL_CONTATTO[azione];
  const fisso = campo ? cfg[campo] : null;
  return !(typeof fisso === "string" && fisso.trim() !== "" && !fisso.includes("{{"));
}
