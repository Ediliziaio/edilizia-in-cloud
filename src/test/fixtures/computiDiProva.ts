// Tre computi inventati, sempre uguali: piccolo con IVA mista, medio con detrazioni nelle misure, grande da mille voci.
import { bozzaVuota, misuraVuota, voceVuota, type BozzaComputo, type MisuraEditor, type VoceEditor } from "@/lib/computo/editorNativo";

const voce = (id: string, campi: Partial<VoceEditor>): VoceEditor => ({ ...voceVuota(), id, ...campi });
const misura = (id: string, campi: Partial<MisuraEditor>): MisuraEditor => ({ ...misuraVuota(), id, ...campi });
const italiano = (n: number) => n.toFixed(2).replace(".", ",");

/** 5 voci: IVA 10% generale, due voci al 22%, una sicurezza, sconto del 3,5%. */
export const computoPiccolo = (): BozzaComputo => ({
  ...bozzaVuota(), titolo: "Rifacimento bagno Via dei Mille 4", committente: "Prova Rossi", ivaModalita: "applicata", ivaAliquota: "10",
  sconto: { tipo: "percentuale", valore: "3,5", descrizione: "Sconto commerciale" },
  voci: [
    voce("p1", { capitolo: "Demolizioni e rimozioni", tariffa: "01.A02.A10", descrizione: "Demolizione di pavimento e rivestimento, compreso il trasporto", unita: "mq", quantita: "28,45", prezzo: "18,75", costo: "11,20" }),
    voce("p2", { capitolo: "Pavimenti e rivestimenti", tariffa: "01.A12.B75", descrizione: "Posa di gres porcellanato rettificato 60x60", unita: "mq", quantita: "28,45", prezzo: "42,33", costo: "27" }),
    voce("p3", { capitolo: "Impianti idraulici", descrizione: "Punti acqua calda e fredda con scarico", unita: "cad", quantita: "5", prezzo: "186,5", costo: "98" }),
    voce("p4", { capitolo: "Impianti idraulici", descrizione: "Fornitura mobile lavabo con specchio", unita: "cad", quantita: "1", prezzo: "1249,99", iva: "22", costo: "890" }),
    voce("p5", { capitolo: "Sicurezza", descrizione: "Oneri della sicurezza", unita: "corpo", quantita: "1", prezzo: "350", iva: "22", corpo: true, sicurezza: true, costo: "350" }),
  ],
});

const CAPITOLI_MEDIO = ["Demolizioni e rimozioni", "Opere murarie", "Intonaci", "Massetti", "Pavimenti e rivestimenti", "Impianti elettrici", "Serramenti", "Tinteggiature"];
const STANZE = ["Pareti soggiorno", "Pareti camera", "Pareti cucina", "Pareti bagno", "Vano scala"];

/** 40 voci in 8 capitoli: misure con parti negative per i vuoti, una formula, una voce in detrazione, una percentuale, una opzionale. */
export const computoMedio = (): BozzaComputo => ({
  ...bozzaVuota(), titolo: "Ristrutturazione appartamento Via Garibaldi 21", committente: "Prova Bianchi", ivaModalita: "applicata", ivaAliquota: "10",
  voci: CAPITOLI_MEDIO.flatMap((capitolo, c) => STANZE.map((stanza, n) => {
    const id = `m${c + 1}-${n + 1}`;
    const base = {
      capitolo, categoria: n < 3 ? "Piano terra" : "Piano primo", unita: "mq",
      tariffa: `${String(c + 1).padStart(2, "0")}.${String(n + 1).padStart(3, "0")}`,
      prezzo: italiano(12.35 + c * 7.4 + n * 3.15), costo: italiano(7 + c * 4 + n * 2),
    };
    if (c === 5) return voce(id, { ...base, descrizione: `Punti luce e prese ${n + 1}`, unita: "cad", quantita: String(4 + n * 3) });
    if (c === 7 && n === 4) return voce(id, { ...base, descrizione: "Sovrapprezzo per lavori in altezza", unita: "%", quantita: "3250,5", prezzo: "4,5" });
    if (c === 1 && n === 4) return voce(id, { ...base, descrizione: "Detrazione muratura non eseguita", quantita: "6,4", detrazione: true });
    if (c === 6 && n === 4) return voce(id, { ...base, descrizione: "Zanzariere", unita: "cad", quantita: "6", opzionale: true });
    return voce(id, {
      ...base, descrizione: `${stanza} · ${capitolo.toLowerCase()}`,
      misure: [
        misura(`${id}-a`, { descrizione: "Pareti lunghe", parti: "2", lunghezza: "5,45", altezza: "2,7" }),
        misura(`${id}-b`, { descrizione: "Pareti corte", parti: "2", lunghezza: "3,15", altezza: "2,7" }),
        misura(`${id}-c`, { descrizione: "A dedurre porta", parti: "-1", lunghezza: "0,8", altezza: "2,1" }),
        misura(`${id}-d`, { descrizione: "A dedurre finestra", parti: "-2", lunghezza: "1,2", altezza: "1,45" }),
        ...(n === 2 ? [misura(`${id}-e`, { descrizione: "Nicchia", formula: "(1,2+0,6)*2,7" })] : []),
      ],
    });
  })),
});

const LAVORI = ["Allestimento cantiere", "Ponteggi", "Demolizioni", "Scavi e reinterri", "Fondazioni", "Strutture in elevazione", "Solai", "Copertura", "Impermeabilizzazioni", "Murature e tramezzi", "Impianto idraulico", "Impianto termico", "Impianto elettrico", "Intonaci interni", "Cappotto esterno", "Massetti", "Pavimenti", "Serramenti", "Tinteggiature", "Opere esterne"];
const CORPI = ["corpo A", "corpo B", "corpo C", "autorimessa", "parti comuni"];
const PARTI = ["Preparazione delle superfici", "Tracciamento e quote", "Fornitura del materiale", "Posa piano terra", "Posa piano primo", "Posa piano secondo", "Vano scala", "Lato nord", "Raccordi e pezzi speciali", "Finitura"];

/** 100 capitoli da 10 voci: è il computo su cui si misura la velocità. */
export const computoGrande = (): BozzaComputo => ({
  ...bozzaVuota(), titolo: "Complesso residenziale Le Querce", committente: "Prova Costruzioni", ivaModalita: "applicata", ivaAliquota: "10",
  voci: Array.from({ length: 1000 }, (_, i) => {
    const c = Math.floor(i / 10), n = i % 10;
    const lavoro = LAVORI[c % 20], corpo = CORPI[Math.floor(c / 20)];
    const id = `g${String(i + 1).padStart(4, "0")}`;
    const prezzo = (i * 37) % 180 + 4.35;
    return voce(id, {
      capitolo: `${lavoro} · ${corpo}`, categoria: n < 5 ? "Forniture" : "Posa",
      tariffa: `${String(c + 1).padStart(3, "0")}.${String(n + 1).padStart(2, "0")}`,
      descrizione: `${PARTI[n]} · ${lavoro.toLowerCase()} ${corpo}`, unita: "mq",
      prezzo: italiano(prezzo), costo: italiano(prezzo * 0.7),
      ...(n === 3
        ? { misure: [misura(`${id}-a`, { parti: "3", lunghezza: "4,35", larghezza: "2,15" }), misura(`${id}-b`, { parti: "-1", lunghezza: "1,2", larghezza: "0,85" })] }
        : { quantita: italiano((i * 13) % 90 + 1.25) }),
    });
  }),
});
