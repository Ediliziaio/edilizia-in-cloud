import {
  interventoDaCommessa,
  nuovoId,
  type Intervento,
  siSovrappongono,
  spostaGiorno,
  type Giornata,
  type PersonaGiorno,
  type MezzoGiorno,
  type SquadraGiorno,
  type CommessaGiorno,
} from "./giornata";
export interface Catalogo {
  persone: PersonaGiorno[];
  mezzi: MezzoGiorno[];
  squadre: SquadraGiorno[];
  fasi?: { id: string; orderId: string; nome: string }[];
  commesse: CommessaGiorno[];
}
export type Proposta = {
  originale: string;
  faseId?: string;
  attivita?: string;
  cantiere: string;
  persone: string[];
  mezzi: string[];
  inizio: string;
  fine: string;
  nota: string;
  dubbi: string[];
  includi: boolean;
};
const normalizza = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const contiene = (s: string, k: string | null) =>
  !!k &&
  normalizza(k).length >= 2 &&
  (" " + s + " ").includes(" " + normalizza(k) + " ");
const unici = (ids: string[]) => [...new Set(ids)];
// Un refuso genera solo un suggerimento. Mai assegnare una persona per somiglianza.
function refuso(a: string, b: string) {
  if (
    a.length < 5 ||
    b.length < 5 ||
    a === b ||
    Math.abs(a.length - b.length) > 1
  )
    return false;
  if (a.length < b.length) return refuso(b, a);
  let k = 0;
  while (a[k] === b[k]) k++;
  if (a.length > b.length) return a.slice(k + 1) === b.slice(k);
  return (
    a.slice(k + 1) === b.slice(k + 1) ||
    (a[k] === b[k + 1] &&
      a[k + 1] === b[k] &&
      a.slice(k + 2) === b.slice(k + 2))
  );
}
function siti(s: string, c: Catalogo) {
  return c.commesse.filter((x) =>
    [x.codice, x.cliente, x.descrizione, x.indirizzo].some((n) =>
      contiene(s, n),
    ),
  );
}
export function analizza(
  testo: string,
  c: Catalogo,
  giorno: string,
  alias = "",
  oggi = giorno,
) {
  const coppie = alias
    .split("\n")
    .map((l) => l.split("="))
    .filter((a) => a.length === 2 && a.every((v) => normalizza(v).length >= 2));
  function espandi(t: string) {
    const s = normalizza(t);
    return normalizza(
      [s, ...coppie.filter(([k]) => contiene(s, k)).map(([, v]) => v)].join(
        " ",
      ),
    );
  }
  const blocchi: string[] = [];
  // Se una nota contiene più destinazioni separa anche le eccezioni esplicite.
  // Non attribuire a un cantiere il personale citato solo nelle istruzioni successive.
  // Una frase descrittiva senza sito resta parte della stessa scheda.
  for (const parte of testo.trim().split(/\n\s*\n/)) {
    for (const riga of parte.split(/\n(?=\s*(?:(?:#\s*)?cantiere\b|[^\n]*\b(?:ferie|malattia|assente|riposo|permesso)\b))/i)) {
      const frasi = riga
        .split(/(?:;|[.!?])\s+|\n/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (
        frasi.length > 1 &&
        (frasi.every((f) => siti(espandi(f), c).length === 1) ||
          (frasi.some((f) => siti(espandi(f), c).length === 1) &&
            frasi.every(
              (f) =>
                siti(espandi(f), c).length === 1 ||
                /\b(ferie|malattia|assente|riposo|permesso|raggiunge|come oggi|come ieri|in magazzino)\b/.test(
                  normalizza(f),
                ),
            )))
      )
        blocchi.push(...frasi);
      else if (riga.trim()) blocchi.push(riga.trim());
    }
  }
  if (blocchi.length > 50)
    throw Error("Analizza al massimo 50 blocchi alla volta.");
  const data = normalizza(testo);
  const giorni = [
    "domenica",
    "lunedi",
    "martedi",
    "mercoledi",
    "giovedi",
    "venerdi",
    "sabato",
  ];
  const prossimi = giorni.filter(
    (nome) =>
      contiene(data, nome + " prossimo") || contiene(data, nome + " prossima"),
  );
  const distanza =
    prossimi.length === 1
      ? (giorni.indexOf(prossimi[0]) -
          new Date(oggi + "T12:00:00Z").getUTCDay() +
          7) %
          7 || 7
      : 0;
  const offset =
    distanza ||
    (contiene(data, "dopodomani") ? 2 : contiene(data, "domani") ? 1 : 0);
  const temporale =
    offset ||
    /\b(lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica|ieri|settimana|prossim[oa])\b/.test(
      data,
    ) ||
    /\b\d{1,2}[/-]\d{1,2}\b/.test(testo.replace(/\b\d{1,2}[:.]\d{2}\b/g, " "));
  const nomiCatalogo = new Set(c.persone.map((p) => normalizza(p.nome)));
  let precedente: string[]=[];
  return blocchi.map((originale): Proposta => {
    const s = espandi(originale);
    const cantieri = siti(s, c);
    const dubbi: string[] = [];
    const magazzino=!cantieri.length && contiene(s,"in magazzino");
    if(magazzino) dubbi.push("Conferma il lavoro libero in magazzino.");
    else if (cantieri.length !== 1)
      dubbi.push(
        cantieri.length ? "Più cantieri possibili" : "Cantiere da scegliere",
      );
    if (temporale)
      dubbi.push(
        offset
          ? "Data possibile " +
              spostaGiorno(oggi, offset) +
              ". Controlla la data selezionata."
          : "Verifica la data indicata.",
      );
    if (
      /\b(sposta|annulla|togli|senza|invece|tranne|non|inverti|sostituisci)\b/.test(
        s,
      )
    )
      dubbi.push(
        "Modifica da eseguire sulle schede. Qui puoi solo aggiungere.",
      );
    const fasi =
      cantieri.length === 1
        ? (c.fasi?.filter(
            (f) => f.orderId === cantieri[0].id && contiene(s, f.nome),
          ) ?? [])
        : [];
    if (fasi.length > 1) dubbi.push("Scegli una lavorazione");
    const persone: string[] = [];
    const nomi = new Map<string, PersonaGiorno[]>();
    for (const p of c.persone) {
      const n = normalizza(p.nome);
      if (contiene(s, n)) nomi.set(n, [...(nomi.get(n) ?? []), p]);
    }
    const parole = s
      .split(" ")
      .filter((t) => t.length >= 5 && !nomiCatalogo.has(t) && !/^\d+$/.test(t));
    for (const n of nomiCatalogo) {
      if (nomi.has(n) || !parole.some((t) => refuso(t, n))) continue;
      dubbi.push("Forse intendevi " + n + "? Verifica la persona");
    }
    for (const [n, gruppo] of nomi) {
      const esatti = gruppo.filter(
        (p) => p.cognome && contiene(s, p.nome + " " + p.cognome),
      );
      const candidati = esatti.length ? esatti : gruppo;
      if (candidati.length === 1) persone.push(candidati[0].id);
      else if (
        esatti.length > 1 &&
        new Set(esatti.map((p) => normalizza(p.cognome ?? ""))).size ===
          esatti.length
      )
        persone.push(...esatti.map((p) => p.id));
      else dubbi.push("Scegli quale " + n);
    }
    for (const sq of c.squadre.filter((q) => contiene(s, q.nome))) {
      if (
        !sq.componenti.length ||
        c.squadre.filter((x) => normalizza(x.nome) === normalizza(sq.nome))
          .length !== 1
      )
        dubbi.push("Squadra da controllare: " + sq.nome);
      else persone.push(...sq.componenti);
    }
    const esclusione=s.match(/\b(?:tranne|eccetto|escluso|esclusa|senza) (.+)$/);
    if(esclusione){
      const esclusi=new Set<string>();
      for(const nome of nomiCatalogo) if(contiene(esclusione[1],nome)){
        const candidati=nomi.get(nome)??[];
        const esatti=candidati.filter(p=>p.cognome&&contiene(esclusione[1],p.nome+" "+p.cognome));
        for(const p of esatti.length?esatti:candidati) esclusi.add(p.id);
        if(!esatti.length&&candidati.length>1)dubbi.push("Scegli quale "+nome+" escludere");
      }
      for(let i=persone.length-1;i>=0;i--) if(esclusi.has(persone[i]))persone.splice(i,1);
      dubbi.push("Controlla le persone escluse prima di confermare.");
    }
    const eccezione=/\b(ferie|malattia|assente|assenti|riposo|permesso|non|annulla|sposta|sostituisci|tranne|eccetto|senza|invece|escluso|esclusa)\b/.test(s);
    const incerta=()=>dubbi.some(d=>/Scegli quale|Forse intendevi|Squadra da controllare/.test(d));
    if(!persone.length && precedente.length && !eccezione && !incerta() && cantieri.length===1 &&
       /^(?:poi |nel pomeriggio |la mattina |dopo )?(?:passano|vanno|si spostano|stessa squadra|gli stessi)\b/.test(s)){
      persone.push(...precedente);
      dubbi.push("Squadra ripresa dalla frase precedente. Conferma i nomi.");
    }
    precedente=eccezione||incerta()||cantieri.length!==1?[]:unici(persone);
    const senzaMezzo=s.match(/\bsenza (.+)$/)?.[1];
    const mezzi = c.mezzi
      .filter(m=>!senzaMezzo || !(contiene(senzaMezzo,m.nome)||contiene(senzaMezzo,m.targa)))
      .filter((m) => contiene(s, m.nome) || contiene(s, m.targa))
      .filter((m) => {
        if (
          contiene(s, m.targa) ||
          c.mezzi.filter((x) => normalizza(x.nome) === normalizza(m.nome))
            .length === 1
        )
          return true;
        dubbi.push("Scegli la targa per " + m.nome);
        return false;
      })
      .map((m) => m.id);
    const ore = [
      ...originale.matchAll(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/g),
    ].map((m) => m[1].padStart(2, "0") + ":" + m[2]);
    const misto=originale.match(/(?<![\d:./-])\b([01]?\d|2[0-3])(?:[:.]([0-5]\d))?(?:\s+alle\s+|\s*[-–—]\s*)([01]?\d|2[0-3])(?:[:.]([0-5]\d))?\b(?![:./-]\d)/i);
    if(ore.length===1 && misto && (!!misto[2]!==!!misto[4])){
      ore.splice(0,1,misto[1].padStart(2,"0")+":"+(misto[2]??"00"),misto[3].padStart(2,"0")+":"+(misto[4]??"00"));
      dubbi.push("Verifica la fascia oraria proposta");
    }
    if (!ore.length) {
      const oreIntere = originale.match(
        /\b(?:dalle\s+)?([01]?\d|2[0-3])(?:\s+alle\s+|\s*[-–]\s*)([01]?\d|2[0-3])\b/i,
      );
      if (oreIntere && !/\d[/-]\d+[/-]\d/.test(originale)) {
        ore.push(
          oreIntere[1].padStart(2, "0") + ":00",
          oreIntere[2].padStart(2, "0") + ":00",
        );
        dubbi.push("Verifica la fascia oraria proposta");
      }
    }
    if (!ore.length) {
      const inizio = originale.match(/\b(?:ore|alle|dalle)\s+([01]?\d|2[0-3])\b(?![:./-]\d)/i);
      if (inizio) {
        ore.push(inizio[1].padStart(2, "0") + ":00");
        dubbi.push("Verifica l’orario di fine");
      }
    }
    if (
      /\b(ferie|malattia|assente|assenti|riposo|permesso|sera|eccetto|escluso)\b/.test(
        s,
      )
    )
      dubbi.push(
        "Verifica orari, eccezioni e assenze. Nessuna modifica alle presenze.",
      );
    if (/\b(come oggi|come ieri|stessi di ieri|come ieri sera)\b/.test(s))
      dubbi.push(
        "Importa solo le schede da mantenere. Le altre restano da verificare.",
      );
    if (/\b(raggiunge|raggiungi|e poi)\b/.test(s))
      dubbi.push(
        "Verifica le tappe separatamente. Indica per ciascuna cantiere e orario.",
      );
    if (!ore.length && !eccezione && !/\d/.test(s)) {
      const mattina=/\b(mattina|mattino)\b/.test(s);
      const pomeriggio=contiene(s,"pomeriggio");
      if(mattina!==pomeriggio && !/\b(sera|notte|tutto il giorno|intera giornata)\b/.test(s)){
        ore.push(...(mattina?["08:00","12:00"]:["13:00","17:00"]));
        dubbi.push("Fascia indicativa. Verifica gli orari prima di includere la scheda.");
      }
    }
    if(/\b(mattina|mattino|pomeriggio)\b/.test(s)&&!dubbi.some(d=>d.startsWith("Fascia indicativa"))) dubbi.push("Verifica la fascia oraria proposta");
    if(ore.length===2 && ore[1]<=ore[0]) dubbi.push(ore[1]===ore[0]||ore[1]==="00:00"?"Verifica l’ora di fine sulla scheda.":"Fine prima dell’inizio. Se è un turno notturno verifica le due date in Analizza programmazione.");
    if (ore.length > 2) dubbi.push("Più fasce orarie");
    return {
      originale,
      faseId: fasi.length === 1 ? fasi[0].id : undefined,
      cantiere: cantieri.length === 1 ? cantieri[0].id : magazzino?"libero":"",
      ...(magazzino?{attivita:"Magazzino"}:{}),
      persone: unici(persone),
      mezzi,
      inizio: ore[0] ?? "",
      fine: ore[1] ?? "",
      nota: "",
      dubbi: unici(dubbi),
      includi: !dubbi.length,
    };
  });
}
export function prepara(g: Giornata, righe: Proposta[], c: Catalogo) {
  const interventi = g.interventi.slice();
  const errori: string[] = [],
    avvisi: string[] = [],
    esiti: string[] = [];
  for (const r of righe.filter((x) => x.includi)) {
    const sito = c.commesse.find((x) => x.id === r.cantiere);
    const titolo = r.cantiere === "libero" ? r.attivita?.trim() : "";
    if ((!sito && !titolo) || sito?.chiusa) {
      errori.push("Scegli un cantiere aperto");
      continue;
    }
    if (r.fine && (!r.inizio || r.fine <= r.inizio)) {
      errori.push("Controlla gli orari");
      continue;
    }
    for (const id of r.persone) {
      const p = c.persone.find((x) => x.id === id);
      if (!p || p.assenza)
        errori.push(p ? p.nome + " · " + p.assenza : "Persona non disponibile");
    }
    if (r.mezzi.some((id) => !c.mezzi.some((m) => m.id === id)))
      errori.push("Mezzo non disponibile");
    const candidati = interventi.filter(
      (i) =>
        (sito
          ? i.tipo === "commessa" && i.orderId === sito.id
          : i.tipo === "altro" &&
            !i.orderId &&
            normalizza(i.titolo) === normalizza(titolo)) &&
        (!r.inizio || i.inizio === r.inizio),
    );
    if (candidati.length > 1) {
      errori.push(
        "Più interventi sullo stesso cantiere. Specifica l’orario sulle schede.",
      );
      continue;
    }
    const prima = candidati[0];
    if (prima && r.fine && r.fine !== prima.fine) {
      errori.push("Rettifica l’orario sulla scheda esistente");
      continue;
    }
    const base: Intervento =
      prima ??
      (sito
        ? interventoDaCommessa(sito, {
            inizio: r.inizio || null,
            fine: r.fine || null,
          })
        : {
            id: nuovoId(),
            tipo: "altro",
            titolo,
            orderId: null,
            codice: null,
            indirizzo: null,
            faseId: null,
            inizio: r.inizio || null,
            fine: r.fine || null,
            persone: [],
            mezzi: [],
            capoId: null,
            note: null,
          });
    if (
      r.faseId &&
      (!c.fasi?.some((f) => f.id === r.faseId && f.orderId === r.cantiere) ||
        (base.faseId && base.faseId !== r.faseId))
    )
      errori.push("Controlla la fase sulla scheda esistente");
    const nota = r.nota.trim();
    const dopo = {
      ...base,
      faseId: r.faseId || base.faseId,
      persone: unici([...base.persone, ...r.persone]),
      mezzi: unici([...base.mezzi, ...r.mezzi]),
      note:
        nota && !("\n" + (base.note ?? "") + "\n").includes("\n" + nota + "\n")
          ? [base.note, nota].filter(Boolean).join("\n")
          : base.note,
    };
    if ((dopo.note?.length ?? 0) > 1000)
      errori.push("Nota della scheda troppo lunga");
    if (prima && JSON.stringify(prima) === JSON.stringify(dopo)) {
      esiti.push("Già presente · " + base.titolo);
      continue;
    }
    for (const i of interventi) {
      if (
        i === prima ||
        (!i.persone.some((id) => r.persone.includes(id)) &&
          !i.mezzi.some((id) => r.mezzi.includes(id)))
      )
        continue;
      if (!i.inizio || !i.fine || !dopo.inizio || !dopo.fine)
        avvisi.push("Verifica gli orari con " + i.titolo);
      else if (siSovrappongono(i, dopo))
        errori.push("Sovrapposizione con " + i.titolo);
    }
    if (prima) interventi[interventi.indexOf(prima)] = dopo;
    else interventi.push(dopo);
    esiti.push((prima ? "Integra" : "Aggiungi") + " · " + base.titolo);
  }
  const cambia = interventi.some((i, k) => g.interventi[k] !== i);
  return {
    errori: unici(errori),
    avvisi: unici(avvisi),
    esiti,
    giornata: errori.length || !cambia ? g : { ...g, interventi },
  };
}
