/**
 * Chiusura aziendale che scala le ferie: una richiesta di ferie approvata per ogni persona, come se l'avesse chiesta lei.
 * I giorni NON vanno anche fra le festività: lì varrebbero come giorni non lavorativi e non scalerebbero niente.
 */
import type { ConfigurazioneContratto } from "@/hooks/useContrattiPersonale";
import type { RichiestaWithProfilo } from "@/hooks/useRichieste";
import type { HrProfilo } from "@/types/hr";
import type { AssenzaScheda } from "./avvisiPresenze";
import type { VoceCalendario } from "./calendarioAziendale";
import { missingItalianHolidays, type Holiday } from "./calendarioLavorativo";
import { presenzaDaOrarioPossibile } from "./regolePersonale";
import { ultimeVersioni, type MovimentoEdile, type RigaRegistro } from "./registroEdile";
import { saldoRichiesta, type SaldoRichiesta } from "./saldoRichiesta";
import { eAssenza } from "./tipiRichiesta";

const NOTA = "Chiusura aziendale: ";
/** La scrive solo l'ufficio e la legge il dipendente nell'avviso: è anche il segno che lega le ferie alla loro chiusura. */
export const notaChiusura = (nome: string) => NOTA + nome;

export type MotivoFuori = "saldo" | "scheda" | "contratto" | "richiesta" | "assenza" | "lavorato" | "impiego";
export interface PersonaChiusura { id: string; nome: string; saldo: SaldoRichiesta | null; fuori: MotivoFuori | null }
export interface DatiChiusura {
  dal: string; al: string; nome: string; oggi: string;
  profili: readonly HrProfilo[];
  richieste: readonly Pick<RichiestaWithProfilo, "profilo_id" | "tipo" | "stato" | "data_inizio" | "data_fine" | "note_risposta">[];
  assenze: readonly AssenzaScheda[];
  /** Chi ha già ore scritte in quei giorni. */
  lavorato: ReadonlySet<string>;
  festivita: readonly Holiday[];
  /** Solo per chi ha il saldo a ore, con un'apertura scritta. */
  registri: Readonly<Record<string, RigaRegistro[]>>;
  contratti: readonly ConfigurazioneContratto[];
}

/** Feste nazionali del periodo che non sono in calendario: senza, il 25 dicembre scalerebbe un giorno di ferie. */
export function festeDaAggiungere(festivita: readonly Holiday[], dal: string, al: string): Holiday[] {
  const feste: Holiday[] = [];
  for (let anno = Number(dal.slice(0, 4)); anno <= Number(al.slice(0, 4)); anno++) feste.push(...missingItalianHolidays([...festivita], anno).filter((h) => h.data >= dal && h.data <= al));
  return feste;
}

function sottoZeroConsentito(registro: readonly RigaRegistro[], id: string) {
  const regole = ultimeVersioni(registro.filter((r) => r.tipo === "regole")) as RigaRegistro<{ consentiSaldoNegativo?: boolean }>[];
  return !!(regole.find((r) => r.profilo_id === id) ?? regole.find((r) => r.profilo_id === null))?.dati.consentiSaldoNegativo;
}

/** Chi scala e chi no, con il motivo. Chi non è dipendente, non è in servizio o quei giorni non lavora non compare. */
export function personeChiusura(d: DatiChiusura): PersonaChiusura[] {
  const tocca = (dal: string, al: string | null) => dal <= d.al && (al ?? dal) >= d.dal;
  const persone: PersonaChiusura[] = [];
  for (const p of d.profili) {
    if (!presenzaDaOrarioPossibile(p) || (p.data_assunzione && p.data_assunzione > d.al) || (p.data_cessazione && p.data_cessazione < d.dal)) continue;
    const sue = d.richieste.filter((r) => r.profilo_id === p.id && (r.stato === "approvata" || r.stato === "in_attesa") && tocca(r.data_inizio, r.data_fine));
    if (sue.some((r) => r.stato === "approvata" && r.data_inizio === d.dal && r.data_fine === d.al && r.note_risposta === notaChiusura(d.nome))) continue;
    const registro = d.registri[p.id] ?? [];
    let saldo: SaldoRichiesta;
    try {
      saldo = saldoRichiesta({
        richiesta: { tipo: "ferie", data_inizio: d.dal, data_fine: d.al, ore_richieste: null }, persona: p, festivita: [...d.festivita], oggi: d.oggi,
        movimenti: registro.filter((r) => r.tipo === "movimento") as RigaRegistro<MovimentoEdile>[], contratti: d.contratti.filter((c) => !c.profilo_id || c.profilo_id === p.id),
      });
    } catch { saldo = { unita: "giorni", attuale: 0, consumo: null, dopo: null, impedimento: "calendario" }; } // giorni di lavoro scritti in un modo che non si riconosce
    if (saldo.impedimento === "nessun_giorno") continue;
    const fuori: MotivoFuori | null = sue.some((r) => eAssenza(r.tipo) || r.tipo === "smart_working" || r.tipo === "trasferta") ? "richiesta"
      : d.assenze.some((a) => a.hr_profilo_id === p.id && tocca(a.data_inizio, a.data_fine)) ? "assenza"
      : d.lavorato.has(p.id) ? "lavorato"
      : (p.data_assunzione && p.data_assunzione > d.dal) || (p.data_cessazione && p.data_cessazione < d.al) ? "impiego"
      : saldo.impedimento === "contratto" ? "contratto" : saldo.impedimento ? "scheda"
      : saldo.dopo! < 0 && !(saldo.unita === "ore" && sottoZeroConsentito(registro, p.id)) ? "saldo" : null;
    persone.push({ id: p.id, nome: `${p.cognome} ${p.nome}`.trim(), saldo: saldo.impedimento ? null : saldo, fuori });
  }
  return persone.sort((a, b) => a.nome.localeCompare(b.nome, "it"));
}

export type VoceFerie = VoceCalendario & { tipo: "ferie"; richieste: RichiestaWithProfilo[] };

/** Le chiusure che hanno scalato le ferie, una riga ciascuna accanto alle altre voci del calendario. */
export function vociFerie(richieste: readonly RichiestaWithProfilo[], anno: number): VoceFerie[] {
  const gruppi = new Map<string, VoceFerie>();
  for (const r of richieste) {
    if (r.tipo !== "ferie" || r.stato !== "approvata" || !r.note_risposta?.startsWith(NOTA)) continue;
    if (r.data_inizio.slice(0, 4) > String(anno) || r.data_fine.slice(0, 4) < String(anno)) continue;
    const chiave = `${r.data_inizio}|${r.data_fine}|${r.note_risposta}`, gruppo = gruppi.get(chiave);
    if (gruppo) gruppo.richieste.push(r);
    else gruppi.set(chiave, { chiave, dal: r.data_inizio, al: r.data_fine, descrizione: r.note_risposta.slice(NOTA.length), tipo: "ferie", righe: [], richieste: [r] });
  }
  return [...gruppi.values()];
}
