import { preparaPosDaApp } from "./posDatiApp.ts";
import { sha256Hex } from "./improntaDocumento.ts";
import { oggiRoma } from "./posData.ts";
import { normalizzaRiferimentoPsc, stessoRiferimentoPsc } from "./posPsc.ts";
import { confrontaFontiEmissionePos, leggiFonteAppPos, type VerificaVariazioniPos } from "./posVariazioni.ts";
// deno-lint-ignore no-explicit-any
type Db = any;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const HASH = /^[a-f0-9]{64}$/;
const LIMITE = 8 * 1024 * 1024;

/** Auth/permission checks precede this function in genera-pos. All queries and storage paths remain tenant scoped. No writes. */
export async function verificaVariazioniPos(db: Db, p: {companyId: string; posId: string; orderId: string; revisione: number},
  rileva: typeof preparaPosDaApp = preparaPosDaApp, ora = new Date()): Promise<VerificaVariazioniPos> {
  const esito: VerificaVariazioniPos = {stato:"non_verificabile", revisione_base:null, emesso_il:null, controllato_il:ora.toISOString(), voci:[]};
  const {data:e,error} = await db.from("pos_emissioni").select("id,company_id,pos_id,revisione,token,origine,stato,manifest,emesso_il")
    .eq("company_id",p.companyId).eq("pos_id",p.posId).eq("stato","completa").eq("origine","approvazione_corrente")
    .lte("revisione",p.revisione).order("revisione",{ascending:false}).limit(1).maybeSingle();
  if (error) throw new Error("Le fonti dell’emissione non sono disponibili. Riprova.");
  if (!e) return esito;
  const m = e.manifest;
  if (e.company_id !== p.companyId || e.pos_id !== p.posId || !UUID.test(e.id) || !UUID.test(e.token) ||
    e.stato !== "completa" || e.origine !== "approvazione_corrente" || !Number.isSafeInteger(e.revisione) || e.revisione < 0 || e.revisione > p.revisione ||
    !m || m.versione !== 1 || m.companyId !== p.companyId || m.posId !== p.posId || m.emissioneId !== e.id || m.revisione !== e.revisione || m.origine !== e.origine) {
    throw new Error("Identità delle fonti non verificabile. Riapri il POS e riprova.");
  }
  esito.revisione_base = e.revisione; esito.emesso_il = e.emesso_il;
  const path = `${p.companyId}/${e.id}/${e.token}/fonti.json`;
  const files = Array.isArray(m.file) ? m.file.filter((f: {ruolo?:string}) => f.ruolo === "fonti") : [];
  if (!files.length) return esito;
  const f = files[0];
  if (files.length !== 1 || f.path !== path || !HASH.test(f.sha256) || !Number.isSafeInteger(f.dimensione) || f.dimensione <= 0 || f.dimensione > LIMITE) {
    throw new Error("Il riferimento alle fonti conservate non è valido.");
  }
  const {data:file,error:storageError} = await db.storage.from("pos-emissioni").download(path);
  if (storageError || !file || file.size !== f.dimensione || file.size > LIMITE) throw new Error("Le fonti conservate non sono leggibili per intero. Riprova.");
  const bytes = await file.arrayBuffer();
  if (await sha256Hex(bytes) !== f.sha256) throw new Error("L’impronta delle fonti conservate non corrisponde. Verifica l’emissione.");
  let json: unknown;
  try { json = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)); }
  catch { throw new Error("Il documento delle fonti conservate non è leggibile."); }
  const prima = leggiFonteAppPos(json,p.companyId,p.orderId);
  if (!prima) return esito;
  const attuali = await rileva(db,p.companyId,p.orderId);
  const dopo = leggiFonteAppPos({tipo:prima.tipo,commessa:attuali.order,contenuto_rilevato:attuali.contenuto,contesto:attuali.contesto,riferimenti:attuali.fonti},p.companyId,p.orderId);
  if (!dopo) throw new Error("Le fonti attuali non sono complete. Riprova.");
  esito.voci = confrontaFontiEmissionePos(prima,dopo);
  const emissione = new Date(e.emesso_il);
  if (!Number.isFinite(+emissione)) throw new Error("La data dell’emissione non è verificabile.");
  const giornoEmissione = oggiRoma(emissione), oggi = oggiRoma(ora);
  const elenchi = [dopo.riferimenti.attestati, dopo.riferimenti.figure_candidati];
  if (elenchi.some(righe => Array.isArray(righe) && righe.some(r => {
    const data = r?.data_scadenza ?? r?.scadenza;
    // A date remains valid through its last day. No claim is made for absent/malformed dates.
    return typeof data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data) && data >= giornoEmissione && data < oggi;
  }))) esito.voci.push({id:"scadenze",titolo:"Scadenze superate dopo l’emissione",sezioni:["Figure della sicurezza","Formazione"]});
  const {data:avvio,error:avvioError} = await db.from("sicurezza_avvio_commessa").select("stato,psc")
    .eq("company_id",p.companyId).eq("order_id",p.orderId).maybeSingle();
  if (avvioError) throw new Error("La decisione del PSC non è disponibile. Riprova.");
  const primaPsc = normalizzaRiferimentoPsc(m.psc);
  const dopoPsc = normalizzaRiferimentoPsc(avvio?.psc);
  if ((m.psc && !primaPsc) || (primaPsc && (primaPsc.company_id !== p.companyId || primaPsc.order_id !== p.orderId)) ||
    (dopoPsc && (dopoPsc.company_id !== p.companyId || dopoPsc.order_id !== p.orderId))) throw new Error("Il PSC non appartiene a questo cantiere.");
  // A missing decision is an exception, never evidence that no PSC is needed.
  if (!avvio || !["previsto","non_previsto"].includes(avvio.stato) || (avvio.stato === "previsto" && !dopoPsc)) {
    esito.voci.push({id:"psc_da_definire",titolo:"Decisione e documento PSC da verificare",sezioni:["Avvio sicurezza","Procedure PSC"]});
  } else if (avvio.stato === "previsto" ? !stessoRiferimentoPsc(primaPsc,dopoPsc) : !!primaPsc) {
    esito.voci.push({id:"psc",titolo:"Riferimento al PSC",sezioni:["Avvio sicurezza","Procedure PSC","Lavorazioni"]});
  }
  esito.stato = esito.voci.length ? "da_riesaminare" : "nessuna_variazione";
  return esito;
}
