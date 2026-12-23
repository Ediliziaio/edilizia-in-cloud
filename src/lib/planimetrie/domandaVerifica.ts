import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import type { VerificaLettura } from "../../../shared/planimetrie/letturaTipi.ts";
import { oggettoDellaSigla } from "../../../shared/planimetrie/sigleDaChiarire.ts";
import { misuraApertura, verificaConfermata } from "../../../shared/planimetrie/verificaDocumento.ts";

type Traduci = (testo: string, valori?: Record<string, string | number>) => string;

/** Le frasi della lettura portano il soggetto in testa: «Lunghezza della vasca: 145 scritta nel riquadro, …». */
function soggetto(descrizione: string): string {
  const inizio = descrizione.split(/[:;(]|, |\. /)[0].trim().replace(/\.$/, "");
  return inizio.length >= 8 ? inizio : descrizione;
}

/**
 * La verifica detta come una domanda. Il testo salvato non cambia: fa parte della firma delle conferme.
 * Quando la domanda dice meno del testo originale, `dettaglio` lo riporta per intero.
 */
export function domandaVerifica(doc: Planimetria, v: VerificaLettura, t: Traduci): { titolo: string; dettaglio?: string } {
  const con = (titolo: string) => ({ titolo, ...(titolo !== v.descrizione ? { dettaglio: v.descrizione } : {}) });
  if (v.sigla) return {
    titolo: v.sigla.scritta ? t("Sul foglio c’è scritto solo «{sigla}»: cosa c’è qui?", { sigla: v.sigla.scritta }) : t("La lettura vede una doccia accanto alla vasca: cosa c’è davvero?"),
    // Risposto o già disegnato, sulla pianta il tratteggio non c'è più.
    ...(!verificaConfermata(doc, v) && !oggettoDellaSigla(doc, v) ? { dettaglio: t("Riquadro di {larghezza} × {profondita} cm, tratteggiato sulla pianta. Si disegna solo quando scegli.", { larghezza: Math.round(v.sigla.larghezza), profondita: Math.round(v.sigla.profondita) }) } : {}),
  };
  if (v.id === "confronto-muri") return con(t("Stanze e misure sono giuste?"));
  if (v.id === "confronto-aperture") return con(t("Porte e finestre ci sono tutte e sono al posto giusto?"));
  if (v.id === "confronto-elementi") return con(t("Sanitari e arredi sono giusti?"));

  const r = v.riferimento;
  const stato = doc.livelli.find(l => l.id === r?.livelloId)?.fatto;
  if (r?.tipo === "locale") {
    const nome = stato?.locali.find(l => l.id === r.oggettoId)?.nome;
    if (nome && v.superficieLegenda) return con(t("{nome}: la superficie è giusta?", { nome }));
    if (nome && r.campo === "larghezza") return con(t("{nome}: quanto misura da sinistra a destra?", { nome }));
    if (nome && r.campo === "profondita") return con(t("{nome}: quanto misura dall’alto in basso?", { nome }));
    if (nome && r.campo === "altezza") return con(t("{nome}: quanto è alto il soffitto?", { nome }));
  }
  if (r?.tipo === "apertura") {
    const tipo = stato?.aperture.find(a => a.id === r.oggettoId)?.tipo;
    const nome = tipo === "porta" ? t("Porta") : tipo === "finestra" ? t("Finestra") : tipo === "portafinestra" ? t("Portafinestra") : tipo === "varco" ? t("Varco") : undefined;
    if (nome && r.campo === "verso") return con(t("{nome}: da che parte si apre?", { nome }));
    const misura = misuraApertura(v);
    if (nome && misura === "larghezza") return con(t("{nome}: quanto misura in larghezza?", { nome }));
    if (nome && misura === "altezza") return con(t("{nome}: quanto misura in altezza?", { nome }));
    if (nome && misura === "davanzale") return con(t("{nome}: quanto è alto il davanzale?", { nome }));
  }
  const nome = soggetto(v.descrizione);
  // Sulle posizioni i numeri sono distanze diverse, non letture alternative della stessa misura.
  if (r?.campo !== "posizione" && (v.valoriLettiCm?.length ?? 0) > 1) return con(t("{nome}: qual è la misura giusta?", { nome }));
  return con(nome);
}
