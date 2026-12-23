import { z } from "zod";
import { giorno, nomeMese, provenienza, type Persona, type Report } from "@/components/admin/report-lead/dati";

const testo = z.string().nullable();
const chi = { id: z.string(), contatto: testo, nome: testo, azienda: testo, telefono: testo, percorso: testo };
const schemaTrattativa = z.object({
  ...chi, passo: testo, stato: z.string(), creata: z.string(), nel_passo_dal: z.string(), motivo: testo, chiusa: testo, storico: z.array(z.object({ passo: z.string(), il: z.string() })),
});
const schemaVideochiamata = z.object({
  ...chi, giorno: z.string(), ora: testo, prenotata: z.string(), stato: z.string(), esito: z.enum(["annullata", "assente", "fatta", "futura", "da_segnare"]), calendario: testo, responsabile: testo,
});
const schemaAbbonamento = z.object({
  id: z.string(), nome: testo, creata: z.string(), piano: testo, scade: testo, ultimo_accesso: testo,
  situazione: z.enum(["pagante", "insoluto", "prova", "scaduta", "sospesa", "senza_canone"]),
  /** Manca a chi non può vedere il Fatturato. */
  canone: z.number().nullable(), primo_pagamento: testo,
});
export const schemaVendita = z.object({
  al: z.string(), passi: z.array(z.object({ id: z.string(), percorso: z.string(), nome: z.string(), posizione: z.number() })),
  trattative: z.array(schemaTrattativa), videochiamate: z.array(schemaVideochiamata), aziende: z.array(schemaAbbonamento),
});
export type Vendita = z.infer<typeof schemaVendita>;
export type Trattativa = z.infer<typeof schemaTrattativa>;
export type Videochiamata = z.infer<typeof schemaVideochiamata>;
export type Abbonamento = z.infer<typeof schemaAbbonamento>;

const GIORNO = 86_400_000;
export const GIORNI_FERMA = 14;
export const GIORNI_SCADENZA = 7;
const roma = { timeZone: "Europe/Rome" } as const;
/** Il giorno italiano di un istante, come AAAA-MM-GG. Le date senza ora lo sono già. */
export const dataDi = (iso: string) => iso.length === 10 ? iso : new Intl.DateTimeFormat("en-CA", roma).format(new Date(iso));
const spostaGiorno = (data: string, giorni: number) => new Date(Date.parse(data + "T12:00:00Z") + giorni * GIORNO).toISOString().slice(0, 10);
const tra = (da: string, a: string) => Math.round((Date.parse(dataDi(a) + "T12:00:00Z") - Date.parse(dataDi(da) + "T12:00:00Z")) / GIORNO);
/** Il lunedì della settimana. */
export const settimanaDi = (iso: string) => {
  const data = dataDi(iso);
  return spostaGiorno(data, -((new Date(data + "T12:00:00Z").getUTCDay() + 6) % 7));
};
export const nomeSettimana = (lunedi: string) => {
  const breve = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("it-IT", { day: "numeric", month: "short" });
  return breve(lunedi) + " – " + breve(spostaGiorno(lunedi, 6));
};
export const euro = (v: number) => v.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" } as Intl.NumberFormatOptions);
export const giorniFa = (iso: string, al: string) => { const n = tra(iso, al); return n <= 0 ? "oggi" : n === 1 ? "1 giorno" : n + " giorni"; };

export function mediana(valori: number[]): number | null {
  if (!valori.length) return null;
  const v = [...valori].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
export const testoGiorni = (n: number | null) => n === null ? "—" : n < 1 ? "Stesso giorno" : n === 1 ? "1 giorno" : n.toLocaleString("it-IT", { maximumFractionDigits: 1 }) + " giorni";

/* ---- Percorso: si parte dalla vendita del software, gli altri si scelgono ---- */
export const TUTTI = "tutti";
export function percorsi(persone: Persona[], vendita?: Vendita): { nomi: string[]; saas: string } {
  const nomi = [...new Set([...persone.map((p) => p.pipeline), ...(vendita?.passi.map((p) => p.percorso) ?? [])].filter((n): n is string => !!n))].sort((a, b) => a.localeCompare(b, "it"));
  return { nomi, saas: nomi.find((n) => /saas/i.test(n)) ?? TUTTI };
}
/** Chi non ha ancora una trattativa sta con la vendita del software: è lì che entra chi arriva dal sito. */
export const nelPercorso = (percorso: string, saas: string) => (nome: string | null) => percorso === TUTTI || nome === percorso || (nome === null && percorso === saas);

/* ---- Videochiamate ---- */
export const misureVideo = {
  tenute: { nome: "In agenda", filtro: (v: Videochiamata) => v.esito !== "futura" },
  annullate: { nome: "Annullate", filtro: (v: Videochiamata) => v.esito === "annullata" },
  fatte: { nome: "Fatte", filtro: (v: Videochiamata) => v.esito === "fatta" },
  assenti: { nome: "Non presentate", filtro: (v: Videochiamata) => v.esito === "assente" },
  esito: { nome: "Senza esito", filtro: (v: Videochiamata) => v.esito === "da_segnare" },
} satisfies Record<string, { nome: string; filtro: (v: Videochiamata) => boolean }>;
export type MisuraVideo = keyof typeof misureVideo;
export const quanteVideo = (v: Videochiamata[], m: MisuraVideo) => v.filter(misureVideo[m].filtro).length;
/** Presenza = fatte su fatte e non presentate. Senza esiti segnati non si può dire, e non si dice. */
export function presenza(v: Videochiamata[]): string {
  const fatte = quanteVideo(v, "fatte"), segnate = fatte + quanteVideo(v, "assenti");
  return segnate ? Math.round(fatte / segnate * 100) + "%" : "—";
}
export const testoEsito: Record<Videochiamata["esito"], string> = { annullata: "Annullata", assente: "Non presentata", fatta: "Fatta", futura: "Fissata", da_segnare: "Senza esito" };

export const gruppiVideo = {
  settimana: "Settimana", mese: "Mese", calendario: "Calendario", responsabile: "Responsabile", provenienza: "Provenienza", giorno: "Giorno della settimana", ora: "Ora", anticipo: "Anticipo di prenotazione",
} as const;
export type GruppoVideo = keyof typeof gruppiVideo;
const giorniSettimana = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];

/** Chiave (per l'ordine) e nome del gruppo. */
export function gruppoVideo(v: Videochiamata, per: GruppoVideo, persone: Map<string, Persona>): [string, string] {
  if (per === "settimana") { const s = settimanaDi(v.giorno); return [s, nomeSettimana(s)]; }
  if (per === "mese") { const m = v.giorno.slice(0, 7); return [m, nomeMese(m)]; }
  if (per === "calendario") return [v.calendario ?? "~", v.calendario ?? "Senza calendario"];
  if (per === "responsabile") return [v.responsabile ?? "~", v.responsabile ?? "Nessuno"];
  if (per === "provenienza") { const p = v.contatto ? persone.get(v.contatto) : undefined; const n = p ? provenienza(p.fonte) : "Non indicata"; return [n, n]; }
  if (per === "giorno") { const g = (new Date(v.giorno + "T12:00:00Z").getUTCDay() + 6) % 7; return [String(g), giorniSettimana[g]]; }
  if (per === "ora") {
    if (!v.ora) return ["9", "Senza ora"];
    const h = Number(v.ora.slice(0, 2));
    return h < 11 ? ["1", "Prima delle 11"] : h < 14 ? ["2", "Dalle 11 alle 14"] : h < 17 ? ["3", "Dalle 14 alle 17"] : ["4", "Dalle 17 in poi"];
  }
  const g = tra(v.prenotata, v.giorno);
  return g <= 0 ? ["1", "Lo stesso giorno"] : g <= 2 ? ["2", "1 o 2 giorni prima"] : g <= 7 ? ["3", "Da 3 a 7 giorni prima"] : ["4", "Oltre una settimana prima"];
}

export interface GruppoRighe<T> { chiave: string; nome: string; righe: T[] }
/** I gruppi di tempo dal più recente, quelli con un ordine loro in quell'ordine, gli altri dal più numeroso. */
export function raggruppaRighe<T>(righe: T[], gruppo: (r: T) => [string, string], ordine: "recente" | "chiave" | "numero"): GruppoRighe<T>[] {
  const gruppi = new Map<string, GruppoRighe<T>>();
  for (const r of righe) {
    const [chiave, nome] = gruppo(r);
    const g = gruppi.get(chiave);
    if (g) g.righe.push(r);
    else gruppi.set(chiave, { chiave, nome, righe: [r] });
  }
  return [...gruppi.values()].sort((a, b) => ordine === "recente" ? b.chiave.localeCompare(a.chiave) : ordine === "chiave" ? a.chiave.localeCompare(b.chiave)
    : b.righe.length - a.righe.length || a.nome.localeCompare(b.nome, "it"));
}
export const ordineVideo = (per: GruppoVideo) => per === "settimana" || per === "mese" ? "recente" : per === "giorno" || per === "ora" || per === "anticipo" ? "chiave" : "numero";

/** Le settimane fra la prima e l'ultima, anche vuote: un buco nel grafico è un'informazione. */
export function serieVideo(righe: Videochiamata[]) {
  if (!righe.length) return [];
  const date = righe.map((v) => settimanaDi(v.giorno)).sort();
  const serie: { settimana: string; fatte: number; assenti: number; esito: number; annullate: number }[] = [];
  for (let s = date[0]; s <= date[date.length - 1]; s = spostaGiorno(s, 7)) {
    const sue = righe.filter((v) => settimanaDi(v.giorno) === s);
    serie.push({ settimana: s, fatte: quanteVideo(sue, "fatte"), assenti: quanteVideo(sue, "assenti"), esito: quanteVideo(sue, "esito"), annullate: quanteVideo(sue, "annullate") });
  }
  return serie;
}

/* ---- Trattative ---- */
export const aperta = (t: Trattativa) => t.stato === "open";
export const ferma = (al: string) => (t: Trattativa) => aperta(t) && tra(t.nel_passo_dal, al) > GIORNI_FERMA;
export interface RigaPasso { id: string; nome: string; ora: Trattativa[]; ferme: Trattativa[]; daQuanto: number | null; entrate: Trattativa[]; uscite: Trattativa[] }
/** Una riga per passo: chi c'è adesso, e chi ci è entrato nel periodo (`dentro` dice se una data è nel periodo). */
export function perPasso(vendita: Vendita, trattative: Trattativa[], percorso: string, dentro: (iso: string) => boolean): RigaPasso[] {
  return vendita.passi.filter((p) => p.percorso === percorso).map((p) => {
    const ora = trattative.filter((t) => aperta(t) && t.passo === p.id);
    const entrate = trattative.filter((t) => t.storico.some((s) => s.passo === p.id && dentro(s.il)));
    return {
      id: p.id, nome: p.nome, ora, ferme: ora.filter(ferma(vendita.al)), daQuanto: mediana(ora.map((t) => tra(t.nel_passo_dal, vendita.al))),
      entrate, uscite: entrate.filter((t) => t.passo !== p.id),
    };
  }).filter((r) => r.ora.length || r.entrate.length);
}

export const chiuse = (trattative: Trattativa[], stato: "won" | "lost", nel: (iso: string) => boolean) => trattative.filter((t) => t.stato === stato && !!t.chiusa && nel(t.chiusa));

/* ---- Prove e abbonamenti ---- */
export const situazioni: Record<Abbonamento["situazione"], string> = { pagante: "Pagante", insoluto: "Pagamento fallito", prova: "In prova", scaduta: "Scaduta", sospesa: "Sospesa", senza_canone: "Attiva senza canone" };
export const usataDaPoco = (al: string) => (a: Abbonamento) => !!a.ultimo_accesso && Date.parse(al) - Date.parse(a.ultimo_accesso) <= 7 * GIORNO;
export const inScadenza = (al: string) => (a: Abbonamento) => a.situazione === "prova" && !!a.scade && Date.parse(a.scade) >= Date.parse(al) && Date.parse(a.scade) - Date.parse(al) <= GIORNI_SCADENZA * GIORNO;
export const maiEntrata = (a: Abbonamento) => !a.ultimo_accesso;
export const canoneDi = (aziende: Abbonamento[]) => aziende.some((a) => a.canone !== null) ? aziende.reduce((t, a) => t + (a.canone ?? 0), 0) : null;
export const gruppiAziende = { mese: "Mese di registrazione", situazione: "Situazione", piano: "Piano", provenienza: "Provenienza" } as const;
export type GruppoAziende = keyof typeof gruppiAziende;
export function gruppoAzienda(a: Abbonamento, per: GruppoAziende, fonti: Map<string, Persona>): [string, string] {
  if (per === "mese") { const m = dataDi(a.creata).slice(0, 7); return [m, nomeMese(m)]; }
  if (per === "situazione") return [a.situazione, situazioni[a.situazione]];
  if (per === "piano") return [a.piano ?? "~", a.piano ?? "Senza piano"];
  const p = fonti.get(a.id);
  const n = p ? provenienza(p.fonte) : "Contatto non riconosciuto";
  return [n, n];
}
/** Azienda → persona che l'ha portata. Chi era già cliente non ha portato niente. */
export const personePerAzienda = (persone: Persona[]) => new Map(persone.filter((p) => p.cliente && !p.cliente.gia_cliente).map((p) => [p.cliente!.id, p]));

/* ---- Riepilogo ---- */
/** L'attività settimana per settimana, ognuna contata nel giorno in cui succede. */
export function settimane(persone: Persona[], video: Videochiamata[], aziende: Abbonamento[], al: string, quante = 8) {
  const corrente = settimanaDi(al);
  return Array.from({ length: quante }, (_, i) => {
    const s = spostaGiorno(corrente, -7 * i);
    const qui = (iso: string | null) => !!iso && settimanaDi(iso) === s;
    const inAgenda = video.filter((v) => qui(v.giorno));
    return {
      chiave: s, nome: (i === 0 ? "Questa, " : "") + nomeSettimana(s), persone: persone.filter((p) => qui(p.arrivo)), prenotate: video.filter((v) => qui(v.prenotata)),
      fatte: inAgenda.filter(misureVideo.fatte.filtro), assenti: inAgenda.filter(misureVideo.assenti.filtro), esito: inAgenda.filter(misureVideo.esito.filtro),
      registrate: aziende.filter((a) => qui(a.creata)), pagamenti: aziende.filter((a) => qui(a.primo_pagamento)),
    };
  });
}

/** Quanto passa fra un momento e il successivo: mediana, perché un caso lentissimo non la sposta. */
export function tempi(persone: Persona[], video: Videochiamata[], aziende: Abbonamento[], nel: (iso: string) => boolean = () => true) {
  const prima = new Map<string, Videochiamata>();
  for (const v of video) if (v.contatto && v.esito !== "annullata") { const c = prima.get(v.contatto); if (!c || v.prenotata < c.prenotata) prima.set(v.contatto, v); }
  const giorniTra = (coppie: [string, string | null | undefined][]) => coppie.filter((c): c is [string, string] => !!c[1]).map(([a, b]) => tra(a, b)).filter((n) => n >= 0);
  const registrate = persone.filter((p) => p.cliente && !p.cliente.gia_cliente);
  return [
    { nome: "Dall’arrivo alla prenotazione della videochiamata", giorni: giorniTra(persone.map((p) => [p.arrivo, prima.get(p.id)?.prenotata])) },
    { nome: "Dalla prenotazione alla videochiamata", giorni: giorniTra([...prima.values()].filter((v) => nel(v.prenotata)).map((v) => [v.prenotata, v.giorno])) },
    { nome: "Dall’arrivo alla registrazione dell’azienda", giorni: giorniTra(registrate.map((p) => [p.arrivo, p.cliente!.creata])) },
    { nome: "Dalla registrazione al primo pagamento", giorni: giorniTra(aziende.map((a) => [a.creata, a.primo_pagamento])) },
  ].map((t) => ({ nome: t.nome, casi: t.giorni.length, mediana: mediana(t.giorni) }));
}

export const quandoVideo = (v: Videochiamata) => giorno(v.giorno) + (v.ora ? ", " + v.ora : "");
export const nomeDi = (r: { nome?: string | null; azienda?: string | null }) => r.nome ?? r.azienda ?? "Senza nome";
export const testiDi = (r: Trattativa | Videochiamata) => [r.nome, r.azienda, r.telefono];
export type DatiReport = { lead: Report; vendita: Vendita };
