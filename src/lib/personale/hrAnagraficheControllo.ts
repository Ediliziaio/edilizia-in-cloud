import { validaCodiceFiscale } from "@/lib/fatturazione/validazioniAnagrafiche";

export interface ProfiloControlloHr {
  id: string;
  company_id: string;
  nome: string;
  cognome: string;
  employee_id: string | null;
  matricola: string | null;
  codice_fiscale: string | null;
  data_assunzione: string | null;
  data_cessazione: string | null;
  attivo: boolean | null;
  reparto?: string | null;
  sede_id?: string | null;
}

export function mancaDataAssunzione(p: Pick<ProfiloControlloHr, "attivo" | "data_assunzione">) {
  return p.attivo === true && !p.data_assunzione;
}

type ProfiloEtichettaHr = Pick<ProfiloControlloHr, "id" | "nome" | "cognome"> &
  Partial<Pick<ProfiloControlloHr, "reparto" | "data_assunzione" | "data_cessazione" | "attivo">>;

export type StatoAnagraficheHr = "distinti" | "storico_compatibile" | "da_verificare" | "dati_insufficienti";
export type TipoGruppoAnagraficheHr = "nome" | "codice_fiscale" | "employee_id";

export interface EvidenzaAnagraficheHr {
  profili: [string, string];
  stato: StatoAnagraficheHr;
  motivi: string[];
}

export interface GruppoAnagraficheHr {
  id: string;
  tipo: TipoGruppoAnagraficheHr;
  profili: ProfiloControlloHr[];
  stato: StatoAnagraficheHr;
  evidenze: EvidenzaAnagraficheHr[];
  coppieTotali: number;
  evidenzeComplete: boolean;
}

export interface AnalisiAnagraficheHr {
  gruppi: GruppoAnagraficheHr[];
  conteggi: {
    profili: number;
    profiliCoinvolti: number;
    gruppiOmonimi: number;
    gruppiIdentificativi: number;
    profiliDaVerificare: number;
  };
}

const MAX_EVIDENZE_GRUPPO = 50;
const ORDINE_ITALIANO = new Intl.Collator("it-IT", { sensitivity: "base" });
const testo = (s?: string | null) => typeof s === "string" ? s.trim().replace(/\s+/gu, " ") : "";
const idValido = (s: unknown): s is string => typeof s === "string" && /^[a-z0-9][a-z0-9_-]*$/i.test(s);
const nomeNormalizzato = (s: string) => testo(s).normalize("NFD").replace(/\p{M}/gu, "")
  .replace(/\s*['‘’ʼ＇`´]\s*/gu, "").toLocaleLowerCase("it-IT");
const chiaveNome = (p: ProfiloEtichettaHr) => {
  const nome = nomeNormalizzato(p.nome);
  const cognome = nomeNormalizzato(p.cognome);
  return nome && cognome ? JSON.stringify([cognome, nome]) : "";
};
const chiaveCf = (value: string | null) => testo(value).replace(/\s/gu, "").toUpperCase();
const cfValido = (cf: string) => cf !== "" && cf !== "00000000000" && validaCodiceFiscale(cf).valida;

function dataCanonica(value?: string | null): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const data = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(data.getTime()) && data.toISOString().slice(0, 10) === value;
}

function confrontaId(a: string, b: string) {
  return a === b ? 0 : a < b ? -1 : 1;
}

function ordinaProfili(a: ProfiloEtichettaHr, b: ProfiloEtichettaHr) {
  return ORDINE_ITALIANO.compare(testo(a.cognome), testo(b.cognome))
    || ORDINE_ITALIANO.compare(testo(a.nome), testo(b.nome))
    || confrontaId(dataCanonica(a.data_assunzione) ? a.data_assunzione : "",
      dataCanonica(b.data_assunzione) ? b.data_assunzione : "")
    || confrontaId(a.id, b.id);
}

function verificaIdProfili(profili: readonly ProfiloEtichettaHr[]) {
  const visti = new Set<string>();
  for (const p of profili) {
    if (!idValido(p.id) || visti.has(p.id)) throw new Error("Il controllo richiede ID profilo validi e univoci.");
    visti.add(p.id);
  }
}

function raggruppa<T>(elementi: readonly T[], chiave: (elemento: T) => string) {
  const gruppi = new Map<string, T[]>();
  for (const elemento of elementi) {
    const key = chiave(elemento);
    if (!key) continue;
    const gruppo = gruppi.get(key);
    if (gruppo) gruppo.push(elemento);
    else gruppi.set(key, [elemento]);
  }
  return gruppi;
}

type Periodo = { stato: "incoerente" } | { stato: "valido"; inizio: string | null; fine: string | null };

function periodo(p: ProfiloControlloHr): Periodo {
  const { data_assunzione: inizio, data_cessazione: fine } = p;
  if ((inizio != null && !dataCanonica(inizio)) || (fine != null && !dataCanonica(fine))
    || (inizio != null && fine != null && inizio > fine)) return { stato: "incoerente" };
  return { stato: "valido", inizio, fine };
}

type ProfiloLetto = {
  profilo: ProfiloControlloHr;
  nome: string;
  cf: string;
  cfValido: boolean;
  dipendente: string;
  matricola: string;
  rapporto: Periodo;
};

function preparaProfilo(profilo: ProfiloControlloHr): ProfiloLetto {
  const cf = chiaveCf(profilo.codice_fiscale);
  return {
    profilo, nome: chiaveNome(profilo), cf, cfValido: cfValido(cf),
    dipendente: idValido(profilo.employee_id) ? profilo.employee_id : "",
    matricola: testo(profilo.matricola).toUpperCase(), rapporto: periodo(profilo),
  };
}

function confrontaProfili(a: ProfiloLetto, b: ProfiloLetto): EvidenzaAnagraficheHr {
  const nomiConfrontabili = !!a.nome && !!b.nome;
  const nomeUguale = nomiConfrontabili && a.nome === b.nome;
  const cfConfrontabili = a.cfValido && b.cfValido;
  const cfUguale = cfConfrontabili && a.cf === b.cf;
  const cfDiverso = cfConfrontabili && !cfUguale;
  const cfNonValido = (a.cf !== "" && !a.cfValido) || (b.cf !== "" && !b.cfValido);
  const cfNonValidoRipetuto = cfNonValido && a.cf !== "" && a.cf === b.cf;
  const entrambiDipendenti = !!a.dipendente && !!b.dipendente;
  const dipendenteUguale = entrambiDipendenti && a.dipendente === b.dipendente;
  const dipendenteDiverso = entrambiDipendenti && !dipendenteUguale;
  const collegaProfilo = cfUguale || dipendenteUguale;
  const motivi: string[] = [
    nomeUguale ? "Stesso nome e cognome normalizzati." : nomiConfrontabili ? "Nomi o cognomi diversi." : "Nome o cognome incompleto.",
  ];
  const risultato = (stato: StatoAnagraficheHr): EvidenzaAnagraficheHr => ({
    profili: [a.profilo.id, b.profilo.id], stato, motivi,
  });

  if (cfUguale) motivi.push("Codice fiscale coincidente e valido.");
  if (cfDiverso) motivi.push("Codici fiscali diversi e validi.");
  if (cfNonValido) motivi.push(cfNonValidoRipetuto ? "Stesso codice fiscale non valido." : "Un codice fiscale riportato non è valido.");
  if (dipendenteUguale) motivi.push("Collegamento alla stessa scheda dipendente.");
  if (dipendenteDiverso) motivi.push("Collegamento a schede dipendente diverse.");
  if (a.matricola && b.matricola) motivi.push(a.matricola === b.matricola ? "Stessa matricola riportata." : "Matricole diverse.");

  if ((dipendenteUguale && cfDiverso) || (cfUguale && dipendenteDiverso)) {
    motivi.push("Gli identificativi sono in conflitto.");
    return risultato("da_verificare");
  }
  if (cfNonValidoRipetuto || (collegaProfilo && cfNonValido)) return risultato("da_verificare");
  if (collegaProfilo && nomiConfrontabili && !nomeUguale) {
    motivi.push("Identificativo condiviso tra profili con nomi diversi.");
    return risultato("da_verificare");
  }
  if (cfDiverso) return risultato("distinti");
  if (!collegaProfilo) {
    motivi.push("Mancano identificativi confrontabili sufficienti a distinguere i profili.");
    return risultato("dati_insufficienti");
  }

  const primo = a.rapporto;
  const secondo = b.rapporto;
  if (primo.stato === "incoerente" || secondo.stato === "incoerente") {
    motivi.push("Date del rapporto non valide o in ordine inverso.");
    return risultato("da_verificare");
  }
  if (!primo.inizio || !secondo.inizio) {
    motivi.push("Servono le date di assunzione di entrambi i rapporti.");
    return risultato("dati_insufficienti");
  }
  const primoPrecede = primo.inizio <= secondo.inizio;
  const finePrecedente = primoPrecede ? primo.fine : secondo.fine;
  const inizioSuccessivo = primoPrecede ? secondo.inizio : primo.inizio;
  if (primo.inizio === secondo.inizio || (finePrecedente && finePrecedente >= inizioSuccessivo)) {
    motivi.push("I periodi documentati si sovrappongono.");
    return risultato("da_verificare");
  }
  if (!finePrecedente) {
    motivi.push("Serve la data di cessazione del rapporto iniziato prima.");
    return risultato("dati_insufficienti");
  }
  if (!nomeUguale) {
    motivi.push("Il nominativo va completato prima di classificare i rapporti.");
    return risultato("dati_insufficienti");
  }
  motivi.push("La cessazione del primo rapporto precede la nuova assunzione.");
  return risultato("storico_compatibile");
}

function statoGruppo(evidenze: readonly EvidenzaAnagraficheHr[]): StatoAnagraficheHr {
  const stati = new Set(evidenze.map(e => e.stato));
  if (stati.has("da_verificare")) return "da_verificare";
  if (stati.size > 1 || stati.has("dati_insufficienti")) return "dati_insufficienti";
  return stati.has("storico_compatibile") ? "storico_compatibile" : "distinti";
}

function creaGruppo(tipo: TipoGruppoAnagraficheHr, letti: ProfiloLetto[]): GruppoAnagraficheHr {
  const coppieTotali = letti.length * (letti.length - 1) / 2;
  const evidenze: EvidenzaAnagraficheHr[] = [];
  // Inizia dalle coppie vicine nell’ordinamento. Il limite vale anche per il lavoro di confronto.
  for (let distanza = 1; distanza < letti.length && evidenze.length < MAX_EVIDENZE_GRUPPO; distanza++) {
    for (let i = 0; i + distanza < letti.length && evidenze.length < MAX_EVIDENZE_GRUPPO; i++) {
      evidenze.push(confrontaProfili(letti[i], letti[i + distanza]));
    }
  }
  const profili = letti.map(r => r.profilo);
  const primoId = profili.map(p => p.id).sort(confrontaId)[0];
  const evidenzeComplete = evidenze.length === coppieTotali;
  const stato = statoGruppo(evidenze);
  return {
    id: `${tipo}:${primoId}`, tipo, profili, evidenze, coppieTotali, evidenzeComplete,
    stato: evidenzeComplete || stato === "da_verificare" ? stato : "dati_insufficienti",
  };
}

export function analizzaAnagraficheHr(companyId: string, profili: readonly ProfiloControlloHr[]): AnalisiAnagraficheHr {
  if (!idValido(companyId) || profili.some(p => p.company_id !== companyId)) {
    throw new Error("Le anagrafiche devono appartenere all’azienda selezionata.");
  }
  verificaIdProfili(profili);
  const letti = [...profili].sort(ordinaProfili).map(preparaProfilo);
  const gruppi: GruppoAnagraficheHr[] = [];
  const confronti = [
    ["nome", raggruppa(letti, p => p.nome)],
    ["codice_fiscale", raggruppa(letti, p => p.cf)],
    ["employee_id", raggruppa(letti, p => p.dipendente)],
  ] as const;
  const coinvolti = new Set<string>();
  const daVerificare = new Set<string>();
  let gruppiOmonimi = 0;
  for (const [tipo, mappa] of confronti) {
    for (const membri of mappa.values()) {
      if (membri.length < 2) continue;
      const gruppo = creaGruppo(tipo, membri);
      gruppi.push(gruppo);
      if (tipo === "nome") gruppiOmonimi++;
      for (const p of gruppo.profili) {
        coinvolti.add(p.id);
        if (!gruppo.evidenzeComplete) daVerificare.add(p.id);
      }
      for (const e of gruppo.evidenze) {
        if (e.stato === "da_verificare" || e.stato === "dati_insufficienti") {
          for (const id of e.profili) daVerificare.add(id);
        }
      }
    }
  }
  return { gruppi, conteggi: {
    profili: profili.length, profiliCoinvolti: coinvolti.size, gruppiOmonimi,
    gruppiIdentificativi: gruppi.length - gruppiOmonimi, profiliDaVerificare: daVerificare.size,
  } };
}

function dataItaliana(data: string) {
  const [anno, mese, giorno] = data.split("-");
  return `${giorno}/${mese}/${anno}`;
}

export function etichetteAnagraficheHr(profili: readonly ProfiloEtichettaHr[]): Map<string, string> {
  verificaIdProfili(profili);
  const ordinati = [...profili].sort(ordinaProfili);
  const chiaveEtichetta = (p: ProfiloEtichettaHr) => chiaveNome(p) ||
    JSON.stringify([nomeNormalizzato(p.cognome), nomeNormalizzato(p.nome)]);
  const etichette = new Map<string, string>();
  for (const gruppo of raggruppa(ordinati, chiaveEtichetta).values()) {
    gruppo.forEach((profilo, indice) => {
      const nome = [testo(profilo.nome), testo(profilo.cognome)].filter(Boolean).join(" ") || "Nominativo non disponibile";
      if (gruppo.length === 1) {
        etichette.set(profilo.id, nome);
        return;
      }
      const assunzione = dataCanonica(profilo.data_assunzione) ? profilo.data_assunzione : null;
      const cessazione = dataCanonica(profilo.data_cessazione) ? profilo.data_cessazione : null;
      const inizio = assunzione ? `Dal ${dataItaliana(assunzione)}` : "";
      const fine = cessazione ? `al ${dataItaliana(cessazione)}` : "";
      const rapporto = assunzione && cessazione && assunzione > cessazione ? "Date rapporto da verificare"
        : inizio && fine ? `${inizio} ${fine}` : inizio || (fine ? `Fino ${fine}` : "");
      const dettagli = [testo(profilo.reparto), rapporto, `Profilo ${indice + 1}`].filter(Boolean);
      etichette.set(profilo.id, [nome, ...dettagli].join(" · "));
    });
  }
  return etichette;
}
