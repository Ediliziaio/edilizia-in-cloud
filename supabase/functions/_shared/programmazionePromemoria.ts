/** Promemoria di programmazione: repository durabile + adattatori già presenti.
 * Nessun I/O implicito; il default è dry-run. Nessun invio incerto viene ritentato. */
export type CanaleProgrammazione = "push" | "email" | "whatsapp";
export interface InvioProgrammazione {
 id: string; company_id: string; user_id: string; canale: CanaleProgrammazione;
 stato: string; token: string; titolo: string; testo: string; url: string; dedup: string;
 outbox_id: string | null; whatsapp_numero_id: string | null; telefono: string | null;
}
export interface EsitoInvioProgrammazione { stato: "sent" | "blocked" | "uncertain"; motivo?: string }
export interface RepositoryProgrammazione {
 rpc(nome: string, argomenti: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string;code?:string } | null }>;
}
export type InviiProgrammazione = Partial<Record<CanaleProgrammazione, (invio: InvioProgrammazione) => Promise<EsitoInvioProgrammazione>>>;
function object(v: unknown): v is Record<string, unknown> { return !!v && typeof v === "object" && !Array.isArray(v); }
function isJob(v: unknown): v is InvioProgrammazione {
 return object(v) && ["id", "company_id", "user_id", "token", "titolo", "testo", "url", "dedup"].every(k => typeof v[k] === "string")
  && ["push", "email", "whatsapp"].includes(String(v.canale)) && v.stato === "sending";
}
function endpointEventiAssente(error:{code?:string;message:string}):boolean {
 return(error.code==="PGRST202"&&/^Could not find the function public\.programmazione_eventi_prepara\([^)]*\) in the schema cache\.?$/.test(error.message))
 ||(error.code==="42883"&&/^function (?:public\.)?programmazione_eventi_prepara\([^)]*\) does not exist$/.test(error.message));
}
export async function processaPromemoriaProgrammazione(db: RepositoryProgrammazione, options: { companyId: string; adesso?: string; dryRun?: boolean; limite?: number }, invii: InviiProgrammazione = {}) {
 const dryRun = options.dryRun !== false;
 const adesso=options.adesso??new Date().toISOString();
 const tick = await db.rpc("programmazione_promemoria_tick", { p_company_id: options.companyId, p_adesso: adesso, p_dry_run: dryRun });
 if (tick.error) throw new Error(tick.error.message);
 const eventi=await db.rpc("programmazione_eventi_prepara",{p_company_id:options.companyId,p_adesso:adesso,p_dry_run:dryRun});
 // Durante un aggiornamento non inviare eventi se la migrazione non è presente.
 // Soltanto endpoint assente consente di mantenere il flusso reminder precedente.
 if(eventi.error&&!endpointEventiAssente(eventi.error))throw new Error(eventi.error.message);
 const claim = await db.rpc("programmazione_promemoria_prendi", { p_company_id: options.companyId, p_limit: Math.max(1, Math.min(options.limite ?? 20, 100)), p_dry_run: dryRun,p_adesso:adesso });
 if (claim.error) throw new Error(claim.error.message);
 if (!Array.isArray(claim.data)) throw new Error("Coda promemoria non valida");
 const esiti: Array<{ id: string; canale: string; stato: string }> = [];
 if (dryRun) return { dry_run: true, pianificazione: tick.data, eventi:eventi.error?{disponibile:false}:eventi.data, consegne: claim.data, esiti };
 for (const raw of claim.data) {
  if (!object(raw)) throw new Error("Consegna promemoria non valida");
  if (raw.stato === "blocked") { esiti.push({ id: String(raw.id), canale: String(raw.canale), stato: "blocked" }); continue; }
  if (!isJob(raw) || raw.company_id !== options.companyId) throw new Error("Identità o lease della consegna non validi");
  let esito: EsitoInvioProgrammazione;
  const invia = invii[raw.canale];
  if (!invia) esito = { stato: "blocked", motivo: "Connettore non disponibile nel processore" };
  else {
   try { esito = await invia(raw); }
   catch { esito = { stato: "uncertain", motivo: "Risposta interrotta: verificare il provider prima di ripetere l'invio" }; }
  }
  if (!["sent", "blocked", "uncertain"].includes(esito.stato)) throw new Error("Esito del provider non valido");
  const saved = await db.rpc("programmazione_promemoria_esito", { p_id: raw.id, p_canale: raw.canale, p_token: raw.token, p_stato: esito.stato, p_motivo: esito.motivo ?? null });
  if (saved.error) throw new Error(saved.error.message);
  esiti.push({ id: raw.id, canale: raw.canale, stato: esito.stato });
 }
 return { dry_run: false, pianificazione: tick.data, eventi:eventi.error?{disponibile:false}:eventi.data, consegne: claim.data.length, esiti };
}

export interface InvocaFunzioneProgrammazione {
 (nome: string, options: { body: Record<string, unknown> }): PromiseLike<{ data: unknown; error: unknown }>;
}
/** Adattatori dei tre servizi già presenti; email usa la riga outbox verificata
 * nel claim SQL. Nessun indirizzo o destinatario può arrivare dal testo dell'AI. */
export function inviiProgrammazioneEsistenti(invoke: InvocaFunzioneProgrammazione): InviiProgrammazione {
 const invia = async (canale: CanaleProgrammazione, job: InvioProgrammazione): Promise<EsitoInvioProgrammazione> => {
  if (canale === "email" && !job.outbox_id) return { stato: "blocked", motivo: "Bozza email non disponibile" };
  if (canale === "whatsapp" && (!job.whatsapp_numero_id || !job.telefono)) return { stato: "blocked", motivo: "Numero o recapito operativo non disponibile" };
  const nome = canale === "email" ? "email-send" : canale === "whatsapp" ? "whatsapp-send" : "push-notifica";
  const body: Record<string, unknown> = canale === "email" ? { outbox_id: job.outbox_id }
   : canale === "whatsapp" ? { wa_number_id: job.whatsapp_numero_id, company_id: job.company_id, to: job.telefono, text: `${job.titolo}\n${job.testo}`, idempotency_key: `programmazione:${job.id}:whatsapp` }
   : { user_id: job.user_id, title: job.titolo, body: job.testo, url: job.url, tag: `programmazione:${job.id}` };
  const result = await invoke(nome, { body });
  if (result.error) {
   const context = object(result.error) && object(result.error.context) ? result.error.context : null;
   const status = context && typeof context.status === "number" ? context.status : null;
   return { stato: status !== null && status >= 400 && status < 500 && status !== 409 ? "blocked" : "uncertain", motivo: "Il servizio non ha confermato la consegna" };
  }
  if (!object(result.data)) return { stato: "uncertain", motivo: "Risposta del servizio incompleta" };
  if (canale === "push") {
   const native = object(result.data.native) ? result.data.native : {};
   return Number(result.data.inviate ?? 0) + Number(native.inviate ?? 0) > 0 ? { stato: "sent" } : { stato: "blocked", motivo: "Nessun dispositivo ha confermato la consegna" };
  }
  if (result.data.ok === true || result.data.success === true || typeof result.data.message_id === "string") return { stato: "sent" };
  return { stato: "blocked", motivo: "Consegna rifiutata; verifica il connettore o il modello WhatsApp necessario" };
 };
 return { push: job => invia("push", job), email: job => invia("email", job), whatsapp: job => invia("whatsapp", job) };
}

/** Si aggancia al giro periodico già esistente. Ogni azienda entra soltanto
 * dopo opt-in automatico nel database; le altre rimangono in simulazione. */
export async function processaProgrammazionePeriodica(db: RepositoryProgrammazione, invii: InviiProgrammazione, companyId?: string) {
 const aziende=await db.rpc("programmazione_promemoria_aziende",{p_company_id:companyId??null,p_limit:20});
 if(aziende.error)throw new Error(aziende.error.message);
 if(!Array.isArray(aziende.data))throw new Error("Elenco aziende periodico non valido");
 const esiti:unknown[]=[];
 for(const row of aziende.data.slice(0,20)){
  if(!object(row)||typeof row.company_id!=="string"||(companyId!==undefined&&row.company_id!==companyId))throw new Error("Identità azienda del giro periodico non valida");
  const esito=await processaPromemoriaProgrammazione(db,{companyId:row.company_id,dryRun:false,limite:5},invii);esiti.push({company_id:row.company_id,...esito});
 }
 return {aziende:esiti.length,esiti};
}
