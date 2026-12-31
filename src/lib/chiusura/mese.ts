import { z } from "zod";
import { evento, id, importo, periodo, positivo, regolato } from "./flussi";

const serie = <T extends z.ZodType>(r: T) => z.array(r).max(5000);
const conto = z.strictObject({
  id: z.uuid(),
  valuta: z.literal("EUR"),
  estratto: importo,
  mastri: serie(z.uuid()).min(1),
  fonte: id.min(3),
});
const regola = z.strictObject({
  versione: id,
  ccnl: id,
  livello: id,
  territorio: id,
  cassa: id,
  dal: periodo,
  al: periodo,
  fonte: id,
  validatore: id,
});
const paga = z.strictObject({
  persona: z.uuid(),
  rapporto: id,
  tipo: z.enum(["ordinaria", "tredicesima", "quattordicesima", "aggiuntiva"]),
  busta: z.uuid(),
  documento: id,
  sostituiti: serie(id),
  regola: id,
  netto: positivo,
  lordo: positivo,
  precedente: positivo.nullable(),
  variazione: id.optional(),
  contributi: positivo,
  irpef: positivo,
  dipendente: positivo,
  ore: positivo,
  extra: positivo,
  assenze: positivo,
  ratei: importo,
  tfr: importo,
  indiretti: positivo,
  altriCosti: importo,
  quote: serie(
    z.strictObject({ conto: id, ref: id, cent: positivo.positive(), tipo: z.enum(["acconto", "saldo"]) }),
  ),
});
const ricevuta = z.strictObject({
  ente: z.enum(["INPS", "Cassa", "F24"]),
  id,
  versione: id,
  protocollo: id,
  data: z.iso.date(),
  esito: z.enum(["accolta", "scartata", "inviata"]),
  fonte: id,
});
const tributo = z.strictObject({
  id: z.uuid(),
  modello: id,
  versione: id,
  debito: positivo,
  credito: positivo,
  conto: id.optional(),
  ref: id.optional(),
});
const cantiere = z.strictObject({
  ordine: z.uuid(),
  mut: id,
  cuc: id,
  cassa: id,
  impresa: id,
  subappalto: id.optional(),
  attestazione: id.optional(),
  soglia: positivo.optional(),
  budget: positivo,
  ricavi: positivo,
  altriCosti: importo,
});
const ore = z.strictObject({ persona: z.uuid(), ordine: z.uuid(), dichiarate: positivo });
const debito = z.strictObject({
  voce: z.enum(["TFR", "Contributi", "IRPEF", "F24", "Netti", "Ratei", "Cassa"]),
  conto: z.uuid(),
  iniziale: importo,
  competenza: importo,
  regolato: importo,
  finale: importo,
  fonte: id,
});
export const fascicolo = z.strictObject({
  azienda: z.uuid(),
  periodo,
  versione: id,
  fonte: id,
  conti: serie(conto),
  regole: serie(regola),
  paghe: serie(paga),
  eventi: serie(evento),
  tributi: serie(tributo),
  ricevute: serie(ricevuta),
  cantieri: serie(cantiere),
  ore: serie(ore),
  debiti: serie(debito),
  denunce: serie(z.strictObject({ ente: z.enum(["INPS", "Cassa"]), id, versione: id })),
  cassa: positivo,
});
export type Fascicolo = z.infer<typeof fascicolo>;
type Busta = {
  id: string;
  persona: string;
  tipo: string;
  stato: string;
  documento: string | null;
  netto: number | null;
  lordo: number | null;
  contributi: number | null;
  dipendente: number | null;
  irpef: number | null;
  ore: number | null;
  extra: number | null;
  assenze: number | null;
};
export type Quadro = {
  precedente?: {
    periodo: string;
    debiti: Fascicolo["debiti"];
    paghe: Pick<Fascicolo["paghe"][number], "persona" | "tipo" | "rapporto" | "netto">[];
  } | null;
  tfr: number | null;
  azienda: string;
  periodo: string;
  versione: number;
  chiuso: boolean;
  storico: { versione: number; quando: string; motivo: string }[];
  dati: Fascicolo | null;
  banca: {
    al: string;
    contabile: number;
    banca: number | null;
    conti: { id: string; nome: string; valuta: string; saldo: number | null; fonte: string }[];
  };
  libri: { numero: number; dare: number; avere: number; errate: number };
  mastri: Record<string, number>;
  attesi: string[];
  buste: Busta[];
  ore: { persona: string; ordine: string; ore: number }[];
  f24: { id: string; codice: string; importo: number; stato: string; origine: string | null }[];
};

export function riparti(cent: number, pesi: number[]) {
  if (!Number.isSafeInteger(cent) || cent < 0 || pesi.some((n) => !Number.isSafeInteger(n) || n < 0)) {
    throw Error("Quote non valide");
  }
  const totale = pesi.reduce((s, n) => s + BigInt(n), 0n);
  if (!totale) return [];
  let somma = 0n, prima = 0n;
  return pesi.map((n) => {
    somma += BigInt(n);
    const ora = (BigInt(cent) * somma + totale / 2n) / totale;
    const quota = Number(ora - prima);
    prima = ora;
    return quota;
  });
}
export function verifica(q: Quadro, f: Fascicolo) {
  if (q.azienda !== f.azienda || q.periodo !== f.periodo) throw Error("Azienda o periodo diversi");
  const problemi = new Map<string, { area: string; fonte: string; azione: string; responsabile: string }>();
  const segnala = (area: string, fonte: string, azione: string) => {
    const responsabile = area === "Paghe" || area === "Denunce"
      ? "Consulente del lavoro"
      : area === "Cantieri"
      ? "Responsabile commessa"
      : "Amministrazione";
    problemi.set(JSON.stringify([area, fonte, azione]), { area, fonte, azione, responsabile });
  };
  const unico = (valori: string[], nome: string) => {
    if (valori.length !== new Set(valori).size) throw Error("Riferimento duplicato · " + nome);
  };
  unico(f.conti.map((c) => c.id), "conto");
  unico([...f.conti.flatMap((c) => c.mastri), ...f.debiti.map((d) => d.conto)], "mastro");
  if (q.precedente) {
    for (const d of q.precedente.debiti) {
      const nuovo = f.debiti.find((x) => x.conto === d.conto && x.voce === d.voce);
      if (!nuovo || d.finale !== nuovo.iniziale) {
        segnala("Contabilità", d.conto, "Riconciliare la riapertura con il saldo di " + q.precedente.periodo);
      }
    }
    for (const d of f.debiti) {
      if (d.iniziale !== 0 && !q.precedente.debiti.some((x) => x.conto === d.conto)) {
        segnala("Contabilità", d.conto, "Documentare il saldo iniziale del nuovo conto");
      }
    }
  }
  for (const r of f.ricevute) {
    if (r.data.slice(0, 7) < f.periodo) {
      segnala("Denunce", r.protocollo, "Ricevuta antecedente alla competenza");
    }
  }
  for (const e of f.eventi) {
    if (e.esito === "addebitato" && !e.data) {
      segnala("Banca", e.id, "Manca la data contabile");
    }
  }
  for (const r of f.regole) {
    if (
      r.dal > r.al ||
      f.regole.some((x) =>
        x !== r && x.ccnl === r.ccnl && x.livello === r.livello && x.cassa === r.cassa &&
        x.territorio === r.territorio && x.dal <= r.al && r.dal <= x.al
      )
    ) {
      throw Error("Decorrenze contrattuali ambigue");
    }
  }
  unico(f.eventi.map((e) => e.conto + "|" + e.id), "evento");
  unico(f.paghe.map((p) => p.busta), "busta");
  unico(f.paghe.map((p) => [p.persona, p.rapporto, p.tipo].join("|")), "mensilità");
  unico(f.paghe.flatMap((p) => [p.documento, ...p.sostituiti]), "documento");
  unico(f.regole.map((r) => r.versione), "regola");
  unico(f.tributi.map((t) => t.id), "tributo");
  unico(f.ore.map((r) => r.ordine + r.persona), "ore");
  unico(f.cantieri.map((c) => c.ordine), "cantiere");
  unico(f.debiti.map((d) => d.conto), "mastro debiti");
  unico(f.denunce.map((d) => d.ente + "|" + d.id), "denuncia");
  unico(f.ricevute.map((r) => r.ente + "|" + r.protocollo), "protocollo");
  if (!q.libri.numero || q.libri.errate || q.libri.dare !== q.libri.avere) {
    segnala("Contabilità", q.periodo, "Controllare scritture, Dare e Avere");
  }
  for (const c of q.banca.conti) {
    if (!f.conti.some((x) => x.id === c.id)) segnala("Banca", c.id, "Acquisire estratto alla data");
  }
  if (!f.conti.length) segnala("Banca", q.periodo, "Verificare copertura conti");
  for (const c of f.conti) {
    const saldo = c.mastri.reduce((s, k) => s + (q.mastri[k] ?? NaN), 0);
    if (saldo !== c.estratto) segnala("Banca", c.id, "Confrontare estratto e mastrini del conto");
    const db = q.banca.conti.find((x) => x.id === c.id);
    if (!db || db.valuta !== c.valuta || db.saldo === null || Math.round(db.saldo * 100) !== c.estratto) {
      segnala("Banca", c.id, "Verificare il saldo alla data e la valuta");
    }
  }
  if (f.conti.reduce((s, c) => s + c.estratto, 0) !== Math.round(q.banca.contabile * 100)) {
    segnala("Banca", q.periodo, "Verificare il saldo complessivo dei mastrini");
  }
  const prova = (ente: string, r: { id: string; versione: string }) => {
    const risposte = f.ricevute.filter((x) =>
      x.ente === ente && x.id === r.id && x.versione === r.versione && x.esito !== "inviata"
    );
    if (risposte.length !== 1 || risposte[0].esito !== "accolta") {
      segnala(
        ente === "F24" ? "F24" : "Denunce",
        ente + " " + r.id,
        "Acquisire esito valido per la versione " + r.versione,
      );
    }
  };
  for (const ente of ["INPS", "Cassa"]) {
    if (!f.denunce.some((d) => d.ente === ente)) {
      segnala("Denunce", ente, "Verificare applicabilità e acquisire la denuncia");
    }
  }
  for (const d of f.denunce) prova(d.ente, d);
  if (!q.attesi.length && !q.buste.length) segnala("Paghe", q.periodo, "Verificare perimetro del personale");
  const riferimenti: string[] = [];
  const dopoChiusura = { F24: 0, Netti: 0 };
  const successivo = (conto: string, ref: string) =>
    f.eventi.some((e) =>
      e.esito === "addebitato" && e.conto === conto &&
      e.riferimento === ref && e.data && e.data.slice(0, 7) > f.periodo
    );
  const modelli = new Map<string, typeof f.tributi>();
  for (const t of f.tributi) {
    const r = q.f24.find((x) => x.id === t.id);
    if (!r || r.stato === "annullato" || r.importo !== t.debito) {
      segnala("F24", t.id, "Verificare codice, versione e debito del registro");
    }
    const gruppo = modelli.get(t.modello) ?? [];
    gruppo.push(t);
    modelli.set(t.modello, gruppo);
  }
  for (const r of q.f24) {
    if (r.stato !== "annullato" && !f.tributi.some((t) => t.id === r.id)) {
      segnala("F24", r.id, "Collegare la riga al modello");
    }
  }
  for (const [modello, righe] of modelli) {
    const t = righe[0], saldo = righe.reduce((s, x) => s + x.debito - x.credito, 0);
    if (righe.some((x) => x.versione !== t.versione || x.conto !== t.conto || x.ref !== t.ref)) {
      throw Error("Modello F24 incoerente");
    }
    prova("F24", { id: modello, versione: t.versione });
    if (saldo < 0 || (!saldo && (t.ref || t.conto))) {
      segnala("F24", modello, "Controllare compensazione e saldo");
    }
    if (saldo > 0) {
      if (t.conto && t.ref) riferimenti.push(t.conto + "|" + t.ref);
      if (!t.conto || !t.ref || regolato(f.eventi, t.conto, t.ref, saldo) !== "regolato") {
        segnala("F24", modello, "Verificare addebito e quietanza");
      } else if (successivo(t.conto, t.ref)) dopoChiusura.F24 += saldo;
    }
  }
  const costi = new Map<string, number>();
  let sospeso = 0, indiretti = 0, totale = 0, regolate = 0;
  const scartate = new Set(f.paghe.flatMap((p) => p.sostituiti));
  for (const persona of q.attesi) {
    if (!f.paghe.some((p) => p.persona === persona && p.tipo === "ordinaria")) {
      segnala("Paghe", persona, "Verificare busta ordinaria e rapporto nel mese");
    }
  }
  for (const b of q.buste) {
    if (!f.paghe.some((p) => p.busta === b.id) && !scartate.has(b.documento ?? "")) {
      segnala("Paghe", b.id, "Verificare busta aggiuntiva, duplicata o sostituita");
    }
  }
  for (const p of f.paghe) {
    const b = q.buste.find((b) => b.id === p.busta);
    const avvisa = (msg: string) => segnala("Paghe", p.busta, msg);
    const reg = f.regole.find((r) => r.versione === p.regola && r.dal <= q.periodo && q.periodo <= r.al);
    const prima = q.precedente?.paghe.filter((x) =>
      x.persona === p.persona && x.rapporto === p.rapporto && x.tipo === p.tipo
    );
    if (prima?.length && (prima.length !== 1 || p.precedente !== prima[0].netto)) {
      avvisa("Verificare il netto del mese precedente");
    }
    const fuoriCassa = f.ore.some((o) =>
      o.persona === p.persona && f.cantieri.find((c) => c.ordine === o.ordine)?.cassa !== reg?.cassa
    );
    if (reg && fuoriCassa) avvisa("Verificare Cassa territoriale e assegnazione del contratto");
    if (!reg) avvisa("Regola fuori copertura. Sospendere la stima");
    if (
      !b || b.persona !== p.persona || b.tipo !== p.tipo || b.documento !== p.documento ||
      !["emesso", "pagato"].includes(b.stato)
    ) avvisa("Controllare rapporto, originale e stato della busta");
    if (b) {
      for (
        const k of ["lordo", "netto", "irpef", "dipendente", "contributi", "ore", "extra", "assenze"] as const
      ) if (b[k] !== p[k]) avvisa("Confrontare con il prospetto · " + k);
    }
    if (p.precedente !== null && p.precedente !== p.netto && !p.variazione) {
      avvisa("Motivare variazione del netto");
    }
    let pagato = 0;
    for (const x of p.quote) {
      riferimenti.push(x.conto + "|" + x.ref);
      const stato = regolato(f.eventi, x.conto, x.ref, x.cent);
      if (stato === "regolato") {
        pagato += x.cent;
        if (successivo(x.conto, x.ref)) dopoChiusura.Netti += x.cent;
      } else avvisa(x.tipo + " · " + x.ref + " · " + stato);
    }
    if (pagato !== p.netto) {
      avvisa("Verificare residuo stipendio · " + ((p.netto - pagato) / 100).toFixed(2) + " EUR");
    } else if (p.netto > 0) regolate++;
    const costo = p.lordo + p.contributi + p.altriCosti;
    if (costo < p.indiretti) throw Error("Indiretti superiori al costo");
    totale += costo;
    indiretti += p.indiretti;
    const diretto = costo - p.indiretti;
    if (!diretto) continue;
    const righe = q.ore.filter((o) => o.persona === p.persona && o.ore > 0).sort((a, b) =>
      String(a.ordine).localeCompare(String(b.ordine))
    );
    if (
      !b || b.contributi !== p.contributi || b.lordo !== p.lordo || b.ore !== p.ore ||
      p.tipo !== "ordinaria" ||
      !reg || fuoriCassa || !["emesso", "pagato"].includes(b.stato) || b.documento !== p.documento ||
      b.persona !== p.persona || b.tipo !== p.tipo || f.paghe.filter((x) =>
          x.persona === p.persona && x.tipo === "ordinaria"
        ).length !== 1 ||
      !p.ore || righe.reduce((s, r) => s + r.ore, 0) !== p.ore ||
      righe.some((r) => !f.cantieri.some((c) => c.ordine === r.ordine))
    ) {
      sospeso += diretto;
      avvisa("Costo sospeso. Controllare ore complessive e dati di competenza");
      continue;
    }
    const riparto = riparti(diretto, righe.map((r) => r.ore));
    righe.forEach((r, i) => costi.set(r.ordine, (costi.get(r.ordine) ?? 0) + riparto[i]));
  }
  unico(riferimenti, "disposizione");
  const usati = new Set(riferimenti);
  for (const e of f.eventi) {
    if (!usati.has(e.conto + "|" + e.riferimento)) {
      segnala("Banca", e.id, "Esito senza disposizione associata");
    }
  }
  for (const r of [...q.ore, ...f.ore]) {
    const origine = q.ore.find((x) => x.persona === r.persona && x.ordine === r.ordine);
    const dichiarazione = f.ore.find((x) => x.persona === r.persona && x.ordine === r.ordine);
    if (
      !origine || !dichiarazione || origine.ore !== dichiarazione.dichiarate || !f.cantieri.some((c) =>
        c.ordine === r.ordine
      ) || !f.paghe.some((p) => p.persona === r.persona && p.tipo === "ordinaria")
    ) {
      segnala("Cantieri", r.ordine || "Non assegnato", "Controllare le ore per persona e denuncia");
    }
  }
  const margini = f.cantieri.map((c) => {
    const costo = costi.get(c.ordine) ?? 0;
    if (!c.attestazione) {
      segnala("Cantieri", c.ordine, "Verificare attestazione o applicabilità della congruità");
    }
    if (c.soglia !== undefined && costo < c.soglia) {
      segnala("Cantieri", c.ordine, "Indicatore gestionale sotto soglia, acquisire riscontro ufficiale");
    }
    return { id: c.ordine, costo, scarto: costo - c.budget, margine: c.ricavi - costo - c.altriCosti };
  });
  const somma = (nome: "tfr" | "ratei" | "netto" | "irpef" | "dipendente" | "contributi") =>
    f.paghe.reduce((s, p) => s + p[nome], 0);
  if (q.tfr !== somma("tfr") && f.paghe.length) {
    segnala("Paghe", "TFR", "Confrontare quote del consulente e movimenti TFR");
  }
  const attesi = {
    TFR: somma("tfr"),
    Ratei: somma("ratei"),
    Netti: somma("netto"),
    IRPEF: somma("irpef"),
    Contributi: somma("contributi") + somma("dipendente") - f.cassa,
    Cassa: f.cassa,
    F24: f.tributi.reduce((s, t) => s + t.debito - t.credito, 0),
  };
  for (const [voce, importo] of Object.entries(dopoChiusura)) {
    const residuo = f.debiti.filter((d) => d.voce === voce).reduce((s, d) => s + d.finale, 0);
    if (importo > 0 && residuo < importo) {
      segnala(
        "Contabilità",
        voce,
        "Ripristinare al termine del mese il debito regolato nel periodo successivo",
      );
    }
  }
  for (const [voce, atteso] of Object.entries(attesi)) {
    const v = f.debiti.filter((d) => d.voce === voce);
    if (!v.length || v.reduce((s, d) => s + d.competenza, 0) !== atteso) {
      segnala("Contabilità", voce, "Confrontare competenza e prospetto del consulente");
    }
  }
  for (const d of f.debiti) {
    if (d.iniziale + d.competenza - d.regolato !== d.finale || q.mastri[d.conto] !== -d.finale) {
      segnala("Contabilità", d.conto, "Controllare saldo del debito e mastrino · " + d.voce);
    }
  }
  if (margini.reduce((s, c) => s + c.costo, 0) + indiretti + sospeso !== totale) {
    throw Error("Riparto non quadrato");
  }
  return { problemi: [...problemi.values()], margini, totale, indiretti, sospeso, regolate, dopoChiusura };
}
