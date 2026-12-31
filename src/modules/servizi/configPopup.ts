import { soloContatto } from "./contatto";
import type { Scheda } from "./modello";
import { introduzioni } from "./testiFinestra";
import { azioni } from "./posizioni";
export type Popup = {
  settori?: Record<string, VariantePopup>;
  immagine?: string;
  foto?: number;
  titolo?: string;
  intro?: string;
  scelta?: string;
  modulo?: string;
  invia?: string;
  bozza?: string;
  passi?: string[];
  voci?: Record<
    string,
    { descrizione?: string; aiuto?: string; invia?: string }
  >;
};
export const formatoPopup = 3.15;
export function fotoPopup(s: Scheda, voce: string) {
  const p = s.popup;
  if (p?.immagine && /^data:image\/(jpeg|webp|png);base64,/.test(p.immagine))
    return { foto: s.foto, copertina: p.immagine };
  if (p?.foto != null) return { foto: p.foto, copertina: "" };
  if (s.id === "enea" && voce === "Serramenti e infissi" && !s.copertina)
    return {
      foto: s.foto,
      copertina: "/module-art/serramenti-finestre-cover-02.jpg",
    };
  return s;
}
export function testiPopup(s: Scheda, voce: string) {
  const p = s.popup;
  const op = p?.voci?.[voce];
  const contatto = soloContatto(s);
  const standard = [
    "Qui trovi subito la ricevuta e il numero della pratica.",
    s.modalita === "API"
      ? "Controlla lo stato della prova e gli eventuali documenti nella pratica."
      : s.id === "incassi"
        ? "Il team esamina la richiesta. Qualsiasi azione verso il cliente va concordata con il legale."
        : s.id === "marketing"
          ? "Il team valuta zona e obiettivo. Nessuna campagna parte automaticamente."
          : "Il team verifica i dati e può chiederti i documenti mancanti.",
    "Riapri la pratica da “Le mie richieste” per leggere le risposte e inviare allegati.",
  ];
  return {
    titolo: p?.titolo?.trim() || s.titolo,
    intro: p?.intro?.trim() || introduzioni[s.id] || s.descrizione,
    scelta:
      p?.scelta?.trim() ||
      titoloScelta[s.id] ||
      (s.id === "polizze" ? "Scegli una copertura" : "Scegli una prestazione"),
    modulo:
      p?.modulo?.trim() ||
      (contatto ? "Come possiamo contattarti?" : "Prepara la richiesta"),
    invia:
      op?.invia?.trim() ||
      p?.invia?.trim() ||
      (contatto
        ? "Richiedi un contatto"
        : s.modalita === "API"
          ? "Simula richiesta"
          : invito[s.id] || azioni[s.id] || "Invia richiesta locale"),
    bozza: p?.bozza?.trim() || "Salva bozza",
    passi: standard.map((t, i) => p?.passi?.[i]?.trim() || t),
    aiuto: op?.aiuto?.trim(),
  };
}
const titoloScelta: Record<string, string> = {
  incassi: "Come vuoi procedere?",
  marketing: "Come vuoi trovare nuovi clienti?",
  enea: "Quale intervento hai concluso?",
  legale: "Su cosa vuoi un parere?",
  visure: "Quale documento ti serve?",
  rischio: "Cosa vuoi verificare?",
  numeri: "Cosa vuoi analizzare?",
};
const invito: Record<string, string> = {
  incassi: "Chiedi una valutazione al legale",
  marketing: "Richiedi una proposta",
  enea: "Invia la richiesta ENEA",
  legale: "Richiedi un parere",
  numeri: "Richiedi l’analisi",
  sito: "Richiedi una proposta",
  fisco: "Richiedi un confronto",
};
export type VariantePopup = {
  titolo?: string;
  intro?: string;
  voci?: Record<string, { descrizione?: string; invia?: string }>;
};
export type CopyPopup = {
  titolo: string;
  intro: string;
  descrizione: string;
  invia: string;
};
export function perSettore(s: Scheda, settore?: string): Scheda {
  const p = s.popup,
    v = settore && p?.settori?.[settore];
  if (!p || !v) return s;
  const voci = { ...p.voci };
  for (const [key, value] of Object.entries(v.voci || {}))
    voci[key] = { ...voci[key], ...value };
  return { ...s, popup: { ...p, ...v, voci } };
}
export function applicaCopy(
  p: Popup,
  settore: string,
  voce: string,
  copy: Partial<CopyPopup>,
): Popup {
  const base = settore ? p.settori?.[settore] : p;
  const mod = { ...base, voci: { ...base?.voci } };
  if (copy.titolo) mod.titolo = copy.titolo;
  if (copy.intro) mod.intro = copy.intro;
  if (copy.descrizione || copy.invia)
    mod.voci[voce] = {
      ...mod.voci[voce],
      ...(copy.descrizione ? { descrizione: copy.descrizione } : {}),
      ...(copy.invia ? { invia: copy.invia } : {}),
    };
  return settore
    ? { ...p, settori: { ...p.settori, [settore]: mod } }
    : { ...p, ...mod };
}
