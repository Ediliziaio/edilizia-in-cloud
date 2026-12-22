/**
 * Le rate scritte su un preventivo classico (`quotes.payment_phases`) nel formato dei preventivatori edili e del
 * computo (18/12/2026). Se non si riproducono senza cambiarle (percentuali che non fanno 100, troppe rate) tornano
 * null e chi chiama avvisa: un piano sbagliato nel documento è peggio di uno da riscrivere.
 */
import { MOMENTI_RATA, pianoPagamentiSchema, type MomentoRata } from "@/lib/computo/pagamentiSchema";
import { leggiPianoPagamento, leggiRitenutaPiano, MAX_NOME_RATA_PIANO, MAX_RATE_PIANO, pianoCompleto, type PianoPagamento } from "@/lib/preventivi/pianoPagamento";

type Fase = { nome: string; percent: number; evento: string | null; numero: number | null; aMisura: boolean; soglia: number | null; fase: string | null; giorni: number; fineMese: boolean };
const due = (n: number) => Math.round(n * 100) / 100;
const oggetto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Le rate vecchie hanno il «quando» solo nel nome. */
function eventoDalNome(nome: string): { evento: string | null; numero: number | null } {
  const sal = /\bSAL\s*(?:n\.?\s*)?(\d+)|(\d+)\s*[°º]\s*SAL\b/i.exec(nome);
  if (sal) return { evento: "sal_numero", numero: Number(sal[1] ?? sal[2]) };
  if (/fine (dei )?lavori|ultimazione/i.test(nome)) return { evento: "fine_lavori", numero: null };
  if (/inizio (dei )?lavori|avvio/i.test(nome)) return { evento: "inizio_lavori", numero: null };
  if (/collaudo/i.test(nome)) return { evento: "collaudo", numero: null };
  if (/\bfirma|accettazione|conferma/i.test(nome)) return { evento: "firma_contratto", numero: null };
  return { evento: null, numero: null };
}

function leggiFasi(raw: unknown, totale: number): Fase[] | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  const fasi = raw.filter(oggetto).map((f): Fase => {
    const nome = String(f.label ?? "").trim() || "Rata";
    const scritto = typeof f.evento === "string" && f.evento ? { evento: f.evento, numero: Number(f.numero) || null } : eventoDalNome(nome);
    const percent = f.percent != null && f.percent !== "" ? Number(f.percent) : totale > 0 ? Number(f.amount) / totale * 100 : NaN;
    return {
      nome, percent: due(percent), ...scritto, aMisura: f.aMisura === true || f.a_misura === true,
      soglia: f.soglia != null ? Number(f.soglia) : null, fase: typeof f.fase === "string" && f.fase ? f.fase : null,
      giorni: Math.trunc(Number(f.termineGiorni ?? f.termine_giorni) || 0), fineMese: (f.termineFineMese ?? f.termine_fine_mese) === true,
    };
  });
  if (fasi.length !== raw.length || fasi.some((f) => !Number.isFinite(f.percent) || f.percent < 0 || f.percent > 100)) return null;
  if (!fasi.some((f) => f.aMisura)) {
    // Rate nate da importi: le percentuali a due decimali possono mancare 100 di un soffio.
    const resto = due(100 - fasi.reduce((s, f) => s + f.percent, 0));
    if (Math.abs(resto) > 0.05) return null;
    const ultima = fasi[fasi.length - 1];
    ultima.percent = due(ultima.percent + resto);
  }
  return fasi;
}

/** Per bagni, tetti, pavimenti… */
export function pianoPerMestiere(raw: unknown, totale: number, ritenuta: unknown, note: string | null): PianoPagamento | null {
  const fasi = leggiFasi(raw, totale);
  if (!fasi || fasi.length > MAX_RATE_PIANO || fasi.some((f) => f.nome.length > MAX_NOME_RATA_PIANO)) return null;
  const piano = leggiPianoPagamento({
    modo: fasi.some((f) => f.evento === "sal_numero") ? "sal" : "rate", note, ritenuta,
    righe: fasi.map((f) => ({ nome: f.nome, percent: f.aMisura ? 0 : f.percent, evento: f.evento, numero: f.numero, aMisura: f.aMisura, termineGiorni: f.giorni, termineFineMese: f.fineMese })),
  });
  return pianoCompleto(piano) ? piano : null;
}

const NEL_COMPUTO: Record<string, MomentoRata> = {
  accettazione_preventivo: "firma_contratto", consegna_cantiere: "merce_magazzino", data_posa: "inizio_lavori",
  fattura_acconto: "firma_contratto", fattura_saldo: "fine_lavori",
};

/** Per il computo. */
export function pianoPerComputo(raw: unknown, totale: number, ritenuta: unknown) {
  const fasi = leggiFasi(raw, totale);
  if (!fasi || fasi.length > 24 || fasi.some((f) => f.nome.length > 200)) return null;
  const r = leggiRitenutaPiano(ritenuta);
  const esito = pianoPagamentiSchema.safeParse({
    rate: fasi.map((f) => {
      const evento = f.evento ? (f.evento in MOMENTI_RATA ? f.evento : NEL_COMPUTO[f.evento] ?? "accordo") : "accordo";
      return {
        id: crypto.randomUUID(), descrizione: f.nome, base: f.aMisura ? "avanzamento" : "percentuale",
        percentuale: f.aMisura ? "" : String(f.percent).replace(".", ","), evento, numero: evento === "sal_numero" ? f.numero : null,
        soglia: f.soglia, fasi: f.fase ? [f.fase] : [], termineGiorni: f.giorni, termineFineMese: f.fineMese,
      };
    }),
    ...(r ? { ritenuta: { percentuale: String(r.percentuale).replace(".", ","), svincolo: r.svincolo, mesi: r.mesi, su: oggetto(ritenuta) && ritenuta.su === "tutte" ? "tutte" : "sal" } } : {}),
  });
  return esito.success ? esito.data : null;
}
