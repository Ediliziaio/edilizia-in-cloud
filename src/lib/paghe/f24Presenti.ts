import type { LetturaF24 } from "./lettoreBustePaga";
import { codiceTributo, type RigaF24 } from "./riepilogoF24";

/** Un F24 già registrato, con lo stato del pagamento e i tributi che contiene. */
export interface F24Presente {
  id: string;
  anno: number;
  mese: number;
  saldo: number;
  data_versamento: string;
  scadenza: { status: string } | null;
  righe: Pick<RigaF24, "sezione" | "codice" | "causale">[];
}

const cent = (n: number) => Math.round(Number(n) * 100);

export const saldoF24 = (f: Pick<LetturaF24, "totaleDebiti" | "totaleCrediti">) => cent(f.totaleDebiti - f.totaleCrediti) / 100;

/** Un F24 pagato non si sostituisce: prima si toglie il pagamento dallo Scadenzario. */
export const f24Pagato = (f: F24Presente) => ["pagata", "parziale"].includes(f.scadenza?.status ?? "");

/**
 * Gli F24 dello stesso mese che il nuovo potrebbe correggere: hanno almeno un tributo in comune, con un importo o una
 * data diversi. Registrarli tutti e due raddoppierebbe quanto c'è da pagare, quindi si chiede. Non si chiede per lo
 * stesso identico F24 (lo sostituisce il database) né per uno di soli altri tributi, come l'IVA accanto alle paghe.
 */
export function f24DaCorreggere(nuovo: LetturaF24, anno: number | null, mese: number | null, presenti: F24Presente[]): F24Presente[] {
  const delMese = presenti.filter((f) => f.anno === anno && f.mese === mese);
  const stesso = (f: F24Presente) => cent(f.saldo) === cent(saldoF24(nuovo)) && nuovo.dataVersamento === f.data_versamento;
  if (delMese.some(stesso)) return [];
  const tributi = new Set(nuovo.righe.map(codiceTributo));
  return delMese.filter((f) => f.righe.some((r) => tributi.has(codiceTributo(r))));
}

/**
 * Il PDF di un F24 rimasto solo in archivio, senza versamento né scadenza: tolto da qualcuno, oppure tornato a vedersi
 * quando è stato tolto quello che ne aveva preso il posto. Null se è registrato, o se non è mai stato letto.
 */
export function f24SoloArchivio(dati: unknown): { tolto: { nome: string | null; il: string } | null } | null {
  const d = dati as { f24?: unknown; f24_versamento_id?: string | null; f24_tolto?: { nome?: string | null; il?: string } | null } | null | undefined;
  if (!d?.f24 || d.f24_versamento_id) return null;
  return { tolto: d.f24_tolto?.il ? { nome: d.f24_tolto.nome ?? null, il: d.f24_tolto.il } : null };
}
