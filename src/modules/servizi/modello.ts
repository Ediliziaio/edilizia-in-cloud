import { servizi, type Servizio } from "./catalogoDati";
export const stati = [
  "Ricevuta",
  "In valutazione",
  "Preventivo inviato",
  "Accettata",
  "In attesa di pagamento",
  "In lavorazione",
  "In attesa",
  "Sospesa",
  "Completata",
  "Consegnata",
  "Rifiutata",
  "Annullata",
  "Rimborsata",
];
export const aree = [
  "Documenti",
  "Tecnica",
  "Finanza",
  "Consulenza",
  "Marketing",
  "Cantiere",
];
export type Partner = {
  portale?: boolean;
  account?: boolean;
  id: string;
  nome: string;
  email: string;
  telefono?: string;
  profilo?: string;
  logo?: string;
};
export type Campo = {
  nome: string;
  tipo: string;
  obbligatorio: boolean;
  scelte: string[];
};
export type FileLocale = { nome: string; base64: string };
export type Scheda = Omit<Servizio, "icon" | "partner"> & {
  partnerId: string;
  attivo: boolean;
  centesimi: number | null;
  mensile: boolean;
  tempi: string;
  campi: Campo[];
  prezzi: Record<string, number | null>;
  ordine: number;
  foto: number;
  pubblicazione: string;
  costo?: number | null;
  commissione?: number;
  iva?: number;
  sconto?: number;
  popup?: import("./configPopup").Popup;
  copertina?: string;
  galleria?: string[];
  dettaglio?: string;
  incluso?: string;
  escluso?: string;
  faq?: string;
  chiavi?: string;
  modalita?: string;
  pagine?: string[];
  fornitore?: string;
  evidenza?: boolean;
  badge?: string;
  azienda?: string;
  piano?: string;
  province?: string;
  dal?: string;
  al?: string;
  destinatari?: string;
  link?: string;
  passi?: string;
  correlati?: string[];
  flusso?: string[];
};
export type Gestione = {
  condivisa?: boolean;
  responsabile?: string;
  scadenza?: string;
  partnerId?: string;
  costo?: number | null;
  pagamento?: string;
  commissione?: number;
};
export type Evento = {
  id: number;
  data: string;
  testo: string;
  tipo: string;
  mittente: string;
  interno: boolean;
  documento?: string;
  file?: string;
};
export type Richiesta = {
  referente?: string;
  id: string;
  azienda: string;
  nome: string;
  data: string;
  stato: string;
  servizio: string;
  titolo: string;
  voce: string;
  cantiere: string;
  prezzo: string;
  partner: string;
  versione: number;
  risposte?: Record<string, string>;
  gestione: Gestione;
  eventi: Evento[];
  preventivo?: number;
  iva?: number;
  centesimi?: number;
};
export type Dati = {
  schede: Scheda[];
  partner: Partner[];
  richieste: Richiesta[];
  preferiti: string[];
  categorie: string[];
  aziende: { id: string; nome: string }[];
  piani: { id: string; nome: string }[];
  revisione: number;
};
export type Azione = {
  tipo:
    | "scheda"
    | "categoria"
    | "partner"
    | "richiesta"
    | "messaggio"
    | "stato"
    | "gestione"
    | "consegna"
    | "preferito";
  dati: object;
  op?: string;
};
export type Salva = (azione: Azione) => Promise<boolean>;
export type Scarica = (id: string, anteprima?: boolean) => Promise<void>;
export const nuovoId = () => crypto.randomUUID();
export function iniziale(): Dati {
  const partner = [
    ...new Set(servizi.map((s) => s.partner).filter(Boolean)),
  ].map((nome, i) => ({
    id: "p" + i,
    nome,
    email: "",
    logo: nome === "Pratica Rapida" ? "/servizi/pratica-rapida.png" : undefined,
  }));
  const schede = servizi.map(({ icon, partner: nome, ...s }, i): Scheda => ({
    ...s,
    partnerId: partner.find((p) => p.nome === nome)?.id ?? "",
    attivo: !["noleggi", "rifiuti"].includes(s.id),
    centesimi: s.id === "enea" ? 6000 : null,
    costo: s.id === "enea" ? 6000 : undefined,
    mensile: false,
    tempi: "",
    campi: [],
    prezzi:
      s.id === "visure"
        ? {
            "Visura camerale ordinaria": 990,
            "Visura camerale storica": 1290,
            "Visura catastale": 690,
            "Estratto di mappa": 990,
            "Elaborato planimetrico": 1090,
            "Bilancio aziendale": 1090,
            "Certificato camerale": 2290,
            "Ispezione ipotecaria": 1990,
          }
        : s.id === "rischio"
          ? { "Verifica IBAN e intestatario": 190 }
          : {},
    ordine: i + 1,
    foto: i,
    pubblicazione: ["noleggi", "rifiuti"].includes(s.id)
      ? "Sospeso"
      : "Pubblicato",
  }));
  return {
    schede,
    partner,
    richieste: [],
    preferiti: [],
    categorie: aree,
    aziende: [],
    piani: [],
    revisione: 1,
  };
}
export function importo(s: Scheda, voce = "") {
  const base = s.prezzi?.[voce] ?? s.centesimi;
  return base == null
    ? null
    : Math.round((base * (100 - (s.sconto || 0))) / 100);
}
export const euro = (n: number) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(
    n / 100,
  );
export function prezzo(s: Scheda, voce = "") {
  if (
    !voce &&
    s.opzioni.some((o) => importo(s, o) !== importo(s, s.opzioni[0]))
  )
    return "Prezzi per opzione";
  const v = importo(s, voce || s.opzioni[0]);
  return v == null
    ? "Su preventivo"
    : v === 0
      ? "Gratuito"
      : euro(v) + (s.mensile ? " / mese" : "");
}
export const nomePartner = (d: Dati, s: Scheda) =>
  d.partner.find((p) => p.id === s.partnerId)?.nome || "";
export const campo =
  "h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm";
export const testo =
  "w-full rounded-md border border-input bg-background p-2 text-sm";
export function fileLocale(f: File, immagine = false): Promise<FileLocale> {
  return new Promise((ok, no) => {
    if (
      !f.size ||
      f.size > (immagine ? 300000 : 2097152) ||
      !(
        immagine
          ? /^image\/(png|jpeg|webp)$/
          : /^(application\/pdf|image\/(png|jpeg))$/
      ).test(f.type)
    )
      return no(Error("File non valido"));
    const r = new FileReader();
    r.onerror = () => no(Error());
    r.onload = () =>
      ok({
        nome: f.name,
        base64: immagine ? String(r.result) : String(r.result).split(",")[1],
      });
    r.readAsDataURL(f);
  });
}
