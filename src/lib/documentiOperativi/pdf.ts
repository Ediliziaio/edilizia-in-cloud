import { jsPDF } from "jspdf";
import { dimensioniLogo, disponiLogoTestata } from "../../../supabase/functions/_shared/dimensioniLogo";
import {
  fondoRigaAlternata,
  normalizzaModelloPdf,
  type ModelloPdf,
} from "../../../supabase/functions/_shared/modelliPdfOperativi";
import { testoDocumento } from "../../../supabase/functions/_shared/testoDocumento";
import { STANDARD_DOCUMENTI } from "./standard";
import { condizioniDellOrdine } from "@/lib/condizioni/perDocumento";
import {
  type AziendaDocumento,
  type DocumentoOperativo,
  type RigaDocumentoOperativo,
  titoloDocumento,
  testoBozza,
  testoInversioneContabile,
  senzaPrezzi,
  footerAzienda,
  condizioniDocumento,
  TITOLO_CONDIZIONI_ACQUISTO,
  applicaModelloAlDocumento,
  totaliDocumento,
  importoRiga,
  euro,
  importoIt,
  numeroIt,
  quantitaDocumento,
  quantitaETariffaTrasporto,
  kmRigaTrasporto,
  oreIt,
  dataIt,
  documentoIncompleto,
  haImportiDocumento,
  importiIvaEsclusa,
  tipoModelloDocumento,
  NOTA_TOTALE_ECONOMIA,
} from "./modello";

import { disegnaPiedeJsPdf, fontPiedeBase64, limiteContenutoJsPdf, personalizzazioneDocumento, puntiInMm } from "../../../supabase/functions/_shared/personalizzazioneDocumenti";
import {
  accentoDocumento,
  evidenzaDocumento,
  colore,
  pagina,
  rgb255,
  riquadro as stileRiquadro,
  sezione as stileSezione,
  tabella as stileTabella,
  testata as stileTestata,
} from "../../../supabase/functions/_shared/stileDocumenti";

type Rgb = [number, number, number];
/** Le misure dello stile sono in punti; il documento è in millimetri. */
const mm = puntiInMm;

/**
 * I cinque documenti operativi (ordine fornitore, RDO, ordine servizi, rapporto trasporti, lavori in economia) nello
 * stile unico dei documenti (`_shared/stileDocumenti.ts`, 10/11/2026): logo a sinistra su bianco, titolo a destra,
 * filetto d'accento; titoli di sezione, tabelle, riquadri e piè uguali a quelli degli altri documenti. Restano le
 * scelte dei Modelli PDF: titolo, testi, carattere, colore (diventa l'accento), margini, dimensione del testo, scala
 * del logo, colore dei riquadri, numerazione, nota di pagina, firma.
 */
export function creaPdfOperativo(
  d: DocumentoOperativo,
  a: AziendaDocumento,
  logo?: string,
  personalizzazione?: ModelloPdf,
): jsPDF {
  const rendiconto = d.rendicontoTrasporti;
  const modello = normalizzaModelloPdf(tipoModelloDocumento(d), rendiconto
    ? { ...personalizzazione, titolo: "", introduzione: "", conclusione: "", notaPagina: "", etichettaFirma: "" }
    : personalizzazione);
  d = applicaModelloAlDocumento(d, modello);
  if (!modello.mostraLogo) logo = undefined;
  const veste = personalizzazioneDocumento(a.id);
  const logoDellaVeste = Boolean(logo && veste.logoAltezza && veste.logoLarghezzaMax);
  // Logo grande e carattere proprio pesano: si comprime solo chi li ha.
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: logoDellaVeste || !!rendiconto });
  pdf.setProperties({
    title: `${modello.titolo || titoloDocumento(d)} ${d.numero}`,
    author: a.business_name || a.name,
    subject: modello.titolo || titoloDocumento(d),
  });
  const left = modello.margine || mm(pagina.margineLaterale),
    width = 210 - left * 2,
    // Col piè proprio (Vulcano, quattro righe) il contenuto si ferma più in alto.
    bottom = limiteContenutoJsPdf(veste, width, 268);
  const INCHIOSTRO = rgb255(colore.inchiostro),
    TENUE = rgb255(colore.testoTenue),
    LINEA = rgb255(colore.linea),
    FONDO_INTESTAZIONE = rgb255(colore.fondoIntestazione),
    // Il colore dei riquadri scelto nei Modelli PDF resta; altrimenti il fondo tenue dello stile.
    FONDO = rgb255(modello.coloreRiquadri || colore.fondoTenue),
    ACCENTO = rgb255(accentoDocumento({
      coloreVeste: veste.piedeColore,
      coloreAzienda: modello.colore || a.brand_primary_color,
    })),
    // Filetto della testata e numeri che contano: il secondario dell'azienda, se c'è; altrimenti l'accento.
    EVIDENZA = rgb255(evidenzaDocumento({
      coloreVeste: veste.piedeColore,
      coloreModello: modello.colore,
      coloreAzienda: a.brand_primary_color,
      secondarioAzienda: a.brand_secondary_color,
    }));
  const corpo = modello.dimensioneTesto || pagina.corpo;
  const standard = rendiconto
    ? { ...STANDARD_DOCUMENTI.trasporti, titoloPdf: titoloDocumento(d), destinatario: "COMMITTENTE", condizioni: "Conferma del rendiconto" }
    : d.rendicontoGiornaliero
      ? { ...STANDARD_DOCUMENTI[d.tipo], titoloPdf: titoloDocumento(d), destinatario: "COMMITTENTE" }
      : d.tipo === "richiesta" && d.riguardaLavori
        ? { ...STANDARD_DOCUMENTI.richiesta, destinatario: "SPETT.LE DITTA" }
        : STANDARD_DOCUMENTI[d.tipo];
  // Prima le scelte di questi documenti, poi i simboli che Helvetica non ha: «≥», «−», spunte ed emoji uscivano a caso.
  const safe = (v: string) =>
    testoDocumento(v
      .replace(/\u00a0/g, " ")
      .replace(/[–—]/g, "-")
      .replace(/→/g, "> ")
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"'));
  const font = (size: number, bold = false, tinta: Rgb = INCHIOSTRO) => {
    pdf.setFont(modello.carattere, bold ? "bold" : "normal");
    pdf.setFontSize(size);
    pdf.setTextColor(...tinta);
  };
  const lines = (value: string, w: number) =>
    pdf.splitTextToSize(safe(value), w) as string[];
  /** Altezza di una riga di testo, in mm. */
  const passo = (size: number, interlinea: number = pagina.interlinea) => mm(size * interlinea);
  const filetto = (tinta: Rgb, spessore: number, x1: number, y1: number, x2: number, y2: number) => {
    pdf.setDrawColor(...tinta);
    pdf.setLineWidth(mm(spessore));
    pdf.line(x1, y1, x2, y2);
  };
  const pad = mm(stileRiquadro.padding);
  const disegnaRiquadro = (x: number, yy: number, w: number, h: number) => {
    pdf.setFillColor(...FONDO);
    pdf.setDrawColor(...LINEA);
    pdf.setLineWidth(mm(stileRiquadro.bordo));
    pdf.roundedRect(x, yy, w, h, mm(stileRiquadro.raggio), mm(stileRiquadro.raggio), "FD");
  };
  const etichetta = (t: string, x: number, base: number, align: "left" | "right" = "left") => {
    font(stileRiquadro.etichettaCorpo, false, TENUE);
    pdf.text(safe(t).toUpperCase(), x, base, { align, charSpace: mm(0.5) });
  };
  // Il titolo personalizzato del rapporto in economia non vale per il rendiconto giornaliero.
  // Il titolo scelto nel modello vale se il documento punta al modello del rendiconto (08/12/2026):
  // prima un rendiconto leggeva il modello «Lavori in economia», e un titolo scritto là avrebbe
  // ribattezzato il rendiconto di qualcun altro. Dai tipi `rendiconto_*` in poi il titolo è suo, ed
  // è l'unico modo per chiamare «Rendiconto di periodo» il documento del periodo.
  const titoloDelModello = d.rendicontoGiornaliero && !d.modelloPdf ? "" : modello.titolo;
  const titolo = safe(titoloDelModello || (d.modelloPdf === "rendiconto_periodo" ? "Riepilogo lavorazioni" : standard.titoloPdf)) + (d.bozza ? " (BOZZA)" : "");
  const sottotitolo = [`N. ${safe(d.numero)}`, d.data ? dataIt(d.data) : "", d.bozza ? safe(testoBozza(d)) : ""].filter(Boolean).join(" · ");
  let y = mm(pagina.margineAlto);

  /** Testata: logo a sinistra su bianco, titolo e numero · data a destra, filetto d'accento sotto. */
  const head = () => {
    const top = mm(pagina.margineAlto);
    let hSx = 0,
      wSx = 0;
    let immagine: { tipo: string; w: number; h: number } | null = null;
    let ragione: string[] = [];
    const passoRagione = passo(stileTestata.ragioneSocialeCorpo, 1.2);
    if (logo) {
      const info = pdf.getImageProperties(logo);
      // La veste decide la misura di serie; la scelta dell'utente la scala anche per Vulcano.
      font(stileTestata.titoloCorpo, true);
      const spazioTitolo = Math.min(pdf.getTextWidth(titolo), width * 0.5) + 8;
      const misure = dimensioniLogo(
        { larghezza: info.width, altezza: info.height },
        { larghezza: Math.min(mm(veste.logoLarghezzaMax ?? stileTestata.logoLarghezzaMax), width - spazioTitolo), altezza: mm(veste.logoAltezza ?? stileTestata.logoAltezza) },
        modello.scalaLogo,
        { larghezza: width, altezza: mm(140) },
      );
      wSx = misure.larghezza;
      hSx = misure.altezza;
      immagine = { tipo: info.fileType, w: wSx, h: hSx };
    } else if (modello.mostraLogo) {
      // Senza logo: la ragione sociale, in grassetto.
      font(stileTestata.ragioneSocialeCorpo, true);
      ragione = lines(a.business_name || a.name, width * 0.5).slice(0, 2);
      wSx = Math.max(...ragione.map((r) => pdf.getTextWidth(r)));
      hSx = ragione.length * passoRagione;
    }
    font(stileTestata.titoloCorpo, true);
    const disposizione = disponiLogoTestata(width, wSx, Math.max(50, Math.min(pdf.getTextWidth(titolo), width * 0.5)), logo ? modello.allineamentoLogo : "left", 8);
    const { titoloSotto, larghezzaTesto: wDx, allineamentoTesto: align } = disposizione;
    const xTesto = left + disposizione.ancoraTestoX;
    let corpoTitolo: number = stileTestata.titoloCorpo;
    font(corpoTitolo, true);
    let righeTitolo = lines(titolo, wDx);
    if (righeTitolo.length > 2) {
      corpoTitolo = 11;
      font(corpoTitolo, true);
      righeTitolo = lines(titolo, wDx);
    }
    const passoTitolo = passo(corpoTitolo, 1.2);
    font(stileTestata.sottotitoloCorpo, false, TENUE);
    const righeSottotitolo = lines(sottotitolo, wDx);
    const passoSottotitolo = passo(stileTestata.sottotitoloCorpo, 1.3);
    const hDx = righeTitolo.length * passoTitolo + righeSottotitolo.length * passoSottotitolo;
    const fondo = top + (titoloSotto ? hSx + mm(12) + hDx : Math.max(hSx, hDx));
    if (immagine) pdf.addImage(logo!, immagine.tipo, left + disposizione.logoX, titoloSotto ? top : fondo - immagine.h, immagine.w, immagine.h);
    else if (ragione.length) {
      font(stileTestata.ragioneSocialeCorpo, true);
      ragione.forEach((r, i) => pdf.text(r, left, fondo - hSx + passoRagione * (i + 0.78)));
    }
    font(corpoTitolo, true);
    const inizioDx = fondo - hDx;
    righeTitolo.forEach((r, i) =>
      pdf.text(r, xTesto, inizioDx + passoTitolo * (i + 0.78), { align }),
    );
    font(stileTestata.sottotitoloCorpo, false, TENUE);
    righeSottotitolo.forEach((r, i) => pdf.text(r, xTesto, fondo - 0.8 - (righeSottotitolo.length - i - 1) * passoSottotitolo, { align }));
    const yFiletto = fondo + mm(stileTestata.filettoDistanza);
    filetto(EVIDENZA, stileTestata.filettoSpessore, left, yFiletto, left + width, yFiletto);
    y = yFiletto + mm(stileTestata.spazioDopo);
  };
  const nuovaPagina = () => {
    pdf.addPage();
    head();
  };
  const ensure = (h: number) => {
    if (y + h > bottom) nuovaPagina();
  };
  /** Testo di corpo (9,5 pt, o la dimensione scelta nei Modelli PDF); `nota`: 8 pt tenue. */
  const paragraph = (text: string, nota = false) => {
    const size = nota ? pagina.nota : corpo;
    const tinta = nota ? TENUE : INCHIOSTRO;
    const l = passo(size);
    font(size, false, tinta);
    for (const line of lines(text, width)) {
      ensure(l);
      font(size, false, tinta);
      pdf.text(line, left, y + l * 0.72);
      y += l;
    }
    y += 1.5;
  };
  /** Titolo di sezione a una quota data, in una colonna: restituisce dove comincia il contenuto. */
  const titoloSezioneA = (title: string, x: number, w: number, yy: number) => {
    yy += mm(stileSezione.spazioPrima);
    font(stileSezione.corpo, true, ACCENTO);
    const base = yy + mm(stileSezione.corpo) * 0.75;
    pdf.text(safe(title).toUpperCase(), x, base, { charSpace: mm(stileSezione.spaziatura) });
    const yLinea = base + 1.3;
    filetto(LINEA, stileSezione.filetto, x, yLinea, x + w, yLinea);
    return yLinea + mm(stileSezione.spazioDopo);
  };
  const section = (title: string) => {
    ensure(mm(stileSezione.spazioPrima) + 14);
    y = titoloSezioneA(title, left, width, y);
  };
  head();
  if (modello.introduzione) paragraph(modello.introduzione);

  // Anagrafiche: due riquadri affiancati.
  const cardWidth = (width - 4) / 2;
  const recipient = [
    d.destinatario.nome,
    d.destinatario.indirizzo,
    d.destinatario.partitaIva && `P.IVA ${d.destinatario.partitaIva}`,
    d.destinatario.email,
  ].filter(Boolean) as string[];
  const rightTitle =
    d.destinazioneTipo === "ritiro" &&
    (d.tipo === "materiali" || d.tipo === "richiesta")
      ? "RITIRO PRESSO"
      : d.riguardaLavori ? "CANTIERE" : standard.destinazione;
  const destination =
    d.tipo === "economia"
      ? [
          d.commessa || "Da indicare",
          d.luogo,
          d.periodo && `Periodo ${d.periodo}`,
        ]
      : d.tipo === "trasporti"
        ? [
            d.periodo || "Da indicare",
            // Le ore solo se ci sono: «0 ore uomo» non dice niente (10/11/2026).
            (() => {
              const oreUomo = d.righe.reduce((s, r) => s + (r.oreUomo || 0), 0);
              const oreMezzo = d.righe.reduce((s, r) => s + (r.oreMezzo || 0), 0);
              const viaggiContabili = d.righe.every((r) => r.unita === "viaggio" || !!(r.carico && r.scarico && r.mezzo));
              const n = rendiconto && viaggiContabili
                ? d.righe.reduce((s, r) => s + (r.unita === "viaggio" ? r.quantita : 1), 0)
                : d.righe.length;
              const [singolare, plurale] = rendiconto && !viaggiContabili ? ["voce", "voci"] : ["viaggio", "viaggi"];
              const km = rendiconto ? d.righe.reduce((s, r) => s + (kmRigaTrasporto(r) ?? 0), 0) : 0;
              return [
                `${numeroIt(n)} ${n === 1 ? singolare : plurale}`,
                km > 0 ? `${numeroIt(km)} km` : null,
                oreUomo > 0 ? `${numeroIt(oreUomo)} ore uomo` : null,
                oreMezzo > 0 ? `${numeroIt(oreMezzo)} ore mezzo` : null,
              ].filter(Boolean).join(" - ");
            })(),
            d.commessa,
            rendiconto && d.luogo,
          ]
        : [
            d.luogo || "Da indicare",
            d.tipo === "richiesta" && d.commessa
              ? `Commessa ${d.commessa}`
              : null,
            d.riguardaLavori && d.periodo ? `Periodo previsto ${d.periodo}` : null,
          ];
  const passoValore = passo(stileRiquadro.valoreCorpo, 1.3);
  const altoEtichetta = mm(stileRiquadro.etichettaCorpo) + 1.8;
  const cardLines = (values: (string | null | undefined | false)[]) =>
    values
      .filter((v): v is string => !!v)
      .flatMap((v) => lines(v, cardWidth - 2 * pad));
  font(stileRiquadro.valoreCorpo, true);
  const l = cardLines(recipient),
    r = cardLines(destination);
  const cardH = 2 * pad + altoEtichetta + Math.max(1, l.length, r.length) * passoValore;
  [0, 1].forEach((i) => {
    const x = left + i * (cardWidth + 4);
    disegnaRiquadro(x, y, cardWidth, cardH);
    etichetta(i === 0 ? standard.destinatario : rightTitle, x + pad, y + pad + mm(stileRiquadro.etichettaCorpo) * 0.75);
    (i === 0 ? l : r).forEach((v, n) => {
      font(stileRiquadro.valoreCorpo, n === 0);
      pdf.text(v, x + pad, y + pad + altoEtichetta + passoValore * (n + 0.75));
    });
  });
  y += cardH + 4;

  // Dati dell'ordine: un riquadro a tre colonne.
  const meta: [string, string][] =
    d.tipo === "richiesta"
      ? [
          ["Rispondere entro", dataIt(d.scadenzaOfferta) || "Da indicare"],
          d.riguardaLavori
            ? ["Inizio lavori previsto", dataIt(d.inizioLavori) || "Da concordare"]
            : ["Materiale in cantiere entro", dataIt(d.consegna) || "Da indicare"],
          ["Referente", d.referenteConsegna || d.referente || "Da indicare"],
        ]
      : [
          ["Commessa", d.commessa || "Acquisto generico"],
          [
            d.tipo === "servizi" ? "Riferimento" : "Consegna richiesta",
            d.tipo === "servizi"
              ? d.riferimento || "Da indicare"
              : dataIt(d.consegna) || "Da indicare",
          ],
          [
            "Referente per la consegna",
            d.referenteConsegna || d.referente || "Da indicare",
          ],
        ];
  if (d.tipo !== "trasporti" && d.tipo !== "economia") {
    const colW = width / 3;
    font(stileRiquadro.valoreCorpo);
    const valori = meta.map(([, v]) => lines(v, colW - 2 * pad));
    const altoRiga = (n: number) => altoEtichetta + n * passoValore;
    const primaRiga = altoRiga(Math.max(...valori.map((v) => v.length)));
    const secondaRiga = d.tipo === "servizi" ? 2.5 + altoRiga(1) : 0;
    const mh = 2 * pad + primaRiga + secondaRiga;
    disegnaRiquadro(left, y, width, mh);
    const colonna = (k: string, v: string[], i: number, yy: number) => {
      const x = left + i * colW + pad;
      etichetta(k, x, yy + mm(stileRiquadro.etichettaCorpo) * 0.75);
      font(stileRiquadro.valoreCorpo);
      v.forEach((riga, n) => pdf.text(riga, x, yy + altoEtichetta + passoValore * (n + 0.75)));
    };
    meta.forEach(([k], i) => colonna(k, valori[i], i, y + pad));
    if (d.tipo === "servizi") {
      [
        ["Inizio lavori", dataIt(d.inizioLavori) || "Da indicare"],
        ["Fine lavori", dataIt(d.fineLavori) || "Da indicare"],
      ].forEach(([k, v], i) => colonna(k, [v], i, y + pad + primaRiga + 2.5));
    }
    y += mh + 4;
  }
  if (d.riferimento && d.tipo !== "servizi")
    paragraph(`Riferimento: ${d.riferimento}`, true);
  if (d.codiceCliente)
    paragraph(`Nostro codice cliente: ${d.codiceCliente}`, true);
  if (d.referenteEmail || d.referenteTelefono)
    paragraph(
      `${d.riguardaLavori ? "Referente della ditta" : "Referente fornitore"}: ${[d.referente, d.referenteEmail, d.referenteTelefono].filter(Boolean).join(" - ")}`,
      true,
    );
  if (d.tipo === "richiesta")
    paragraph(
      `Vi chiediamo la vostra migliore offerta per ${d.riguardaLavori ? "le lavorazioni del computo" : "la fornitura qui sotto"}. Compilate le colonne vuote e rimandateci questo foglio, oppure inviateci la vostra offerta con il riferimento ${d.numero}.`,
    );
  if (d.tipo === "economia") {
    // I numeri chiave del periodo: quattro riquadri; il totale ha il valore nell'accento.
    // Ogni riga in una sola categoria (15/11/2026): prima le ditte e la manodopera, poi mezzi e noli; tutto il
    // resto (materiali, smaltimenti, voci extra) nel terzo riquadro, così i tre riquadri fanno il totale.
    const categoria = (r: RigaDocumentoOperativo): number =>
      r.categoriaRendiconto ? (r.categoriaRendiconto === "manodopera" ? 0 : r.categoriaRendiconto === "mezzo" ? 2 : 1) :
      /^(manodopera|ditta)\b|operaio/i.test(r.descrizione) ? 0 : /^material/i.test(r.descrizione) ? 1 : /^mezzo\b|mezzi|\bnol[oi]\b|noleggio/i.test(r.descrizione) ? 2 : 1;
    const titoli = ["Manodopera", "Materiali e voci", "Mezzi e noli", "Totale periodo"];
    const interventi = new Set(d.righe.map((r) => r.gruppo || "Intervento")).size;
    const w = (width - 9) / 4;
    const hNumero = passo(stileRiquadro.numeroCorpo, 1.2);
    const hStat = 2 * pad + altoEtichetta + hNumero + passo(pagina.nota, 1.3);
    ensure(hStat + 4);
    titoli.forEach((titolo, i) => {
      const x = left + i * (w + 3);
      disegnaRiquadro(x, y, w, hStat);
      etichetta(titolo, x + pad, y + pad + mm(stileRiquadro.etichettaCorpo) * 0.75);
      font(stileRiquadro.numeroCorpo, i === 3, i === 3 ? EVIDENZA : INCHIOSTRO);
      const entries = i < 3 ? d.righe.filter((r) => categoria(r) === i) : d.righe;
      const totale = i < 3 ? entries.reduce((sum, r) => sum + importoRiga(r), 0) : totaliDocumento(d).imponibile;
      const valorizzate = entries.filter((r) => r.prezzo != null || r.importo != null);
      const parziale = valorizzate.length > 0 && valorizzate.length < entries.length;
      pdf.text(!entries.length ? "—" : !valorizzate.length ? "Da definire" : euro(totale), x + pad, y + pad + altoEtichetta + hNumero * 0.75);
      const somma = (u: RegExp) => entries.reduce((sum, r) => sum + (u.test(r.unita.toLowerCase()) ? r.quantita : 0), 0);
      const ore = somma(/^(h|ora|ore)$/), giornate = somma(/^giorn/);
      const tempo = [ore > 0 ? `${numeroIt(ore)} ore` : null, giornate > 0 ? `${numeroIt(giornate)} ${giornate === 1 ? "giornata" : "giornate"}` : null].filter(Boolean).join(" + ");
      const detail =
        i === 3
          ? `${interventi} ${interventi === 1 ? "intervento" : "interventi"}`
          : i === 0
            ? tempo || "0 ore"
            : `${entries.length} ${entries.length === 1 ? "voce" : "voci"}`;
      font(pagina.nota, false, TENUE);
      pdf.text(`${detail}${parziale ? " · parziale" : ""}`, x + pad, y + hStat - pad);
    });
    y += hStat + 5;
  }
  type Col = {
    title: string;
    width: number;
    align?: "right";
    value: (r: RigaDocumentoOperativo, i: number) => string;
    blank?: boolean;
  };
  const emptyPrices = d.tipo === "richiesta" || senzaPrezzi(d);
  const money = importoIt;
  let cols: Col[];
  const totaleTrasporto = (r: RigaDocumentoOperativo) =>
    r.prezzo == null && r.importo == null ? "Da definire" : money(importoRiga(r));
  if (rendiconto)
    cols = [
      { title: "DATA", width: 23, value: (r) => dataIt(r.data) },
      { title: "CARICO / VOCE", width: 26, value: (r) => r.carico || r.descrizione },
      { title: "SCARICO", width: 26, value: (r) => r.scarico || "-" },
      {
        title: "MEZZO", width: 22, value: (r) => [
          r.mezzo || "-",
          r.oreUomo ? `${numeroIt(r.oreUomo)} h uomo` : null,
          r.oreMezzo ? `${numeroIt(r.oreMezzo)} h mezzo` : null,
        ].filter(Boolean).join("\n"),
      },
      { title: "KM", width: 14, align: "right", value: (r) => {
        const km = kmRigaTrasporto(r);
        return km == null ? "-" : numeroIt(km);
      } },
      { title: "DDT", width: 25, value: (r) => r.ddt || "-" },
      { title: "QUANTITÀ E TARIFFA", width: 24, align: "right", value: (r) => quantitaETariffaTrasporto(r, "\n") },
      { title: "IMPORTO", width: 22, align: "right", value: totaleTrasporto },
    ];
  else if (d.tipo === "trasporti")
    cols = [
      // DATA a 23: a 9 pt la data intera sta in una riga.
      { title: "DATA", width: 23, value: (r) => dataIt(r.data) },
      { title: "CARICO", width: 31, value: (r) => r.carico || r.descrizione },
      { title: "SCARICO", width: 31, value: (r) => r.scarico || "-" },
      { title: "MEZZO", width: 22, value: (r) => r.mezzo || "-" },
      {
        title: "ORE UOMO",
        width: 16,
        align: "right",
        value: (r) => safe(oreIt(r.oreUomo)),
      },
      {
        title: "ORE MEZZO",
        width: 16,
        align: "right",
        value: (r) => safe(oreIt(r.oreMezzo)),
      },
      { title: "DDT", width: 19, value: (r) => r.ddt || "-" },
      {
        title: "IMPORTO",
        width: 24,
        align: "right",
        value: totaleTrasporto,
      },
    ];
  else {
    const economy = d.tipo === "economia";
    const discount =
      !economy &&
      (d.tipo === "richiesta" || d.righe.some((r) => (r.sconto || 0) > 0));
    const iva = !economy && d.tipo !== "richiesta" && !senzaPrezzi(d);
    const descWidth =
      182 -
      (economy ? 0 : 8) -
      // U.M. a 18: a 9 pt «sacchi» o «mq/mese» stanno in una riga.
      18 -
      14 -
      24 -
      25 -
      (discount ? 18 : 0) -
      (iva ? 14 : 0);
    cols = [
      ...(economy
        ? []
        : [
            {
              title: "N.",
              width: 8,
              value: (_: RigaDocumentoOperativo, i: number) => String(i + 1),
            },
          ]),
      {
        title: economy
          ? "VOCE"
          : d.tipo === "servizi"
            ? "OGGETTO DEI LAVORI"
            : "DESCRIZIONE",
        width: descWidth,
        value: (r) => [r.descrizione,
          d.tipo === "materiali" && r.specifiche?.sku ? `Codice: ${r.specifiche.sku}` : null,
          r.nota].filter(Boolean).join("\n"),
      },
      { title: "U.M.", width: 18, value: (r) => r.unita },
      {
        title: "Q.TÀ",
        width: 14,
        align: "right",
        value: (r) => quantitaDocumento(d, r.quantita),
      },
      {
        title: "PREZZO",
        width: 24,
        align: "right",
        blank: emptyPrices,
        value: (r) =>
          emptyPrices ? "" : r.prezzo == null ? "Da definire" : money(r.prezzo),
      },
      ...(discount
        ? [
            {
              title: "SCONTO %",
              width: 18,
              align: "right" as const,
              blank: emptyPrices,
              value: (r: RigaDocumentoOperativo) =>
                emptyPrices ? "" : numeroIt(r.sconto || 0),
            },
          ]
        : []),
      {
        title: "IMPORTO",
        width: 25,
        align: "right",
        blank: emptyPrices,
        value: (r) =>
          emptyPrices
            ? ""
            : r.prezzo == null && r.importo == null
              ? "Da definire"
              : money(importoRiga(r)),
      },
      ...(iva
        ? [
            {
              title: "IVA",
              width: 14,
              align: "right" as const,
              value: (r: RigaDocumentoOperativo) =>
                d.inversioneContabile
                  ? "inv."
                  : r.iva == null
                    ? "Da definire"
                    : `${r.iva}%`,
            },
          ]
        : []),
    ];
  }
  cols.forEach((c) => {
    c.width *= width / 182;
  });
  // Tabella: intestazione su fondo grigio, righe separate da un filetto, niente bordi verticali.
  const padX = mm(stileTabella.paddingOrizzontale);
  const rigaMin = mm(stileTabella.altezzaRigaMin);
  const passoRiga = passo(stileTabella.corpo, 1.3);
  const padY = 1.2;
  const passoIntestazione = passo(stileTabella.intestazioneCorpo, 1.2);
  font(stileTabella.intestazioneCorpo, true);
  const titoliColonne = cols.map((c) => lines(c.title, Math.max(4, c.width - 2 * padX)));
  const altoIntestazione = Math.max(
    rigaMin,
    Math.max(...titoliColonne.map((t) => t.length)) * passoIntestazione + 2 * padY + 1,
  );
  const tableHeader = () => {
    ensure(altoIntestazione + rigaMin);
    pdf.setFillColor(...FONDO_INTESTAZIONE);
    pdf.rect(left, y, width, altoIntestazione, "F");
    font(stileTabella.intestazioneCorpo, true, TENUE);
    let x = left;
    cols.forEach((c, i) => {
      const t = titoliColonne[i];
      const inizio = y + (altoIntestazione - t.length * passoIntestazione) / 2;
      t.forEach((riga, n) =>
        pdf.text(riga, c.align ? x + c.width - padX : x + padX, inizio + passoIntestazione * (n + 0.75), {
          align: c.align || "left",
        }),
      );
      x += c.width;
    });
    y += altoIntestazione;
  };
  /** Raggruppamento dentro la tabella delle lavorazioni: riga su fondo tenue, grassetto. */
  const rigaGruppo = (t: string) => {
    font(stileTabella.corpo, true);
    const testo = lines(t, width - 2 * padX);
    const h = Math.max(rigaMin, testo.length * passoRiga + 2 * padY);
    pdf.setFillColor(...rgb255(colore.fondoTenue));
    pdf.rect(left, y, width, h, "F");
    testo.forEach((riga, n) => pdf.text(riga, left + padX, y + padY + passoRiga * (n + 0.72)));
    y += h;
    filetto(LINEA, stileTabella.filetto, left, y, left + width, y);
  };
  /** Righe alternate, se il modello le vuole: si ricomincia a contare a ogni gruppo. */
  let posizione = 0;
  const fondoAlternato = (da: number, alto: number) => {
    // Mezzo filetto più in basso: la linea della riga sopra resta intera.
    pdf.setFillColor(...rgb255(fondoRigaAlternata(modello)));
    pdf.rect(left, da + mm(stileTabella.filetto) / 2, width, alto - mm(stileTabella.filetto) / 2, "F");
  };
  let groupTotal = 0, groupKnown = false, groupUnknown = false,
    currentGroup = "";
  /** Riga del totale: grassetto, filetto inchiostro sopra. */
  const groupFooter = () => {
    if (currentGroup && d.tipo === "economia") {
      ensure(rigaMin);
      filetto(INCHIOSTRO, stileTabella.filettoTotale, left, y, left + width, y);
      font(d.modelloPdf === "rendiconto_periodo" ? Math.max(7, stileTabella.corpo - 1) : stileTabella.corpo, true);
      const base = y + rigaMin / 2 + mm(stileTabella.corpo) * 0.3;
      pdf.text(groupKnown && groupUnknown ? "Totale intervento parziale" : "Totale intervento", left + padX, base);
      pdf.text(groupKnown ? euro(groupTotal) : "Da definire", left + width - padX, base, { align: "right" });
      y += rigaMin + 3;
    }
  };
  tableHeader();
  d.righe.forEach((row, index) => {
    if ((d.tipo === "economia" || (d.riguardaLavori && row.gruppo)) && (index === 0 || row.gruppo !== currentGroup)) {
      groupFooter();
      currentGroup = row.gruppo || "Lavori in economia";
      groupTotal = 0;
      groupKnown = false;
      groupUnknown = false;
      if (y + 2 * rigaMin > bottom) {
        nuovaPagina();
        tableHeader();
      }
      rigaGruppo(currentGroup);
      posizione = 0;
      if (row.lavorazione) paragraph(row.lavorazione);
    }
    font(stileTabella.corpo);
    const cells = cols.map((c) => lines(c.value(row, index), c.width - 2 * padX));
    const count = Math.max(1, ...cells.map((c) => c.length));
    const h = Math.max(rigaMin, count * passoRiga + 2 * padY);
    const reserveSubtotal =
      d.tipo === "economia" &&
      (index === d.righe.length - 1 ||
        d.righe[index + 1]?.gruppo !== row.gruppo)
        ? rigaMin
        : 0;
    if (y + h + reserveSubtotal > bottom) {
      nuovaPagina();
      tableHeader();
      if (currentGroup) rigaGruppo(`${currentGroup} (segue)`);
    }
    // Ogni riga resta intera quando possibile; descrizioni molto lunghe proseguono con testata ripetuta.
    let segmentStart = y;
    let riga = y + padY;
    const alterna = modello.righeAlternate && posizione++ % 2 === 1;
    /** Il fondo del pezzo di riga che sta in questa pagina, dalla riga di testo `n` in poi. */
    const fondoPezzo = (n: number) => {
      if (!alterna) return;
      const quante = Math.min(count - n, Math.max(1, Math.floor((bottom - padY - riga) / passoRiga + 1e-6)));
      fondoAlternato(segmentStart, Math.max(rigaMin, quante * passoRiga + 2 * padY));
    };
    if (riga + passoRiga + padY <= bottom) fondoPezzo(0);
    for (let n = 0; n < count; n++) {
      if (riga + passoRiga + padY > bottom) {
        nuovaPagina();
        tableHeader();
        if (d.riguardaLavori && currentGroup) rigaGruppo(`${currentGroup} (segue)`);
        segmentStart = y;
        riga = y + padY;
        fondoPezzo(n);
      }
      let x = left;
      cols.forEach((c, i) => {
        if (cells[i][n]) {
          font(stileTabella.corpo);
          pdf.text(
            cells[i][n],
            c.align ? x + c.width - padX : x + padX,
            riga + passoRiga * 0.72,
            { align: c.align || "left" },
          );
        }
        x += c.width;
      });
      riga += passoRiga;
    }
    y = Math.max(riga + padY, segmentStart + rigaMin);
    let x = left;
    cols.forEach((c) => {
      if (c.blank) filetto(TENUE, 0.5, x + padX, y - 1.6, x + c.width - padX, y - 1.6);
      x += c.width;
    });
    filetto(LINEA, stileTabella.filetto, left, y, left + width, y);
    groupTotal += importoRiga(row);
    if (row.prezzo != null || row.importo != null) groupKnown = true;
    else groupUnknown = true;
  });
  groupFooter();

  // Pagamento a sinistra, riepilogo (o le voci da indicare) a destra.
  const altezzaSconti=d.riepilogoSconti&&d.tipo!=="richiesta"&&!senzaPrezzi(d)
    ? mm(stileSezione.spazioPrima)+2*pad+7*passoValore+3+passo(stileRiquadro.numeroCorpo,1.2)+2 : 40;
  ensure(Math.max(d.modelloPdf === "rendiconto_periodo" && modello.mostraFirma ? 78 : 40,altezzaSconti));
  const sy = y;
  let fine = y;
  const payX = d.tipo === "richiesta" ? left + width / 2 + 2 : left;
  const payWidth =
    d.tipo === "richiesta" ? width / 2 - 2 : emptyPrices ? width - 92 : width - 80;
  let py = rendiconto && !d.pagamento ? sy : titoloSezioneA("Pagamento", payX, payWidth, sy);
  const pay = [
    d.tipo === "richiesta" ? "Condizione concordata con voi:" : "",
    d.pagamento || (rendiconto ? null : d.tipo === "economia" ? "Da concordare con il committente" : d.riguardaLavori ? "Da concordare con la ditta" : "Da definire con il fornitore"),
    d.inversioneContabile ? "Fatturazione" : null,
    d.inversioneContabile ? testoInversioneContabile(d) : null,
    d.banca,
    d.iban,
  ].filter(Boolean) as string[];
  const passoCorpo = passo(corpo);
  pay.forEach((t) => {
    font(corpo);
    const ls = lines(t, payWidth);
    ls.forEach((riga, n) => pdf.text(riga, payX, py + passoCorpo * (n + 0.72)));
    py += ls.length * passoCorpo + 1;
  });
  if (d.tipo === "richiesta") {
    font(pagina.nota, false, TENUE);
    const ls = lines(d.riguardaLavori ? "Se proponete condizioni diverse per questi lavori, indicatelo qui:" : "Se per questa fornitura ne proponete una diversa, indicatela qui:", payWidth);
    ls.forEach((riga, n) => pdf.text(riga, payX, py + 1 + passo(pagina.nota) * (n + 0.72)));
    py += 1 + ls.length * passo(pagina.nota) + 9;
    filetto(TENUE, 0.5, payX, py, payX + payWidth, py);
    py += 3;
  }
  fine = Math.max(fine, py);
  if (d.tipo !== "richiesta" && !senzaPrezzi(d)) {
    // Il riepilogo: imponibile e IVA, poi la riga del totale col valore nell'accento.
    const t = totaliDocumento(d);
    const tw = 72;
    const tx = left + width - tw;
    const ty = sy + mm(stileSezione.spazioPrima);
    // L'IVA scelta sulla commessa (rendiconti): si mostra la scomposizione anche in economia,
    // che di suo conta IVA esclusa. Con l'inversione contabile non si applica e lo si scrive.
    const ivaScelta = d.ivaRendiconto && !d.inversioneContabile ? d.ivaRendiconto : null;
    const nomeIva = ivaScelta
      ? `IVA ${numeroIt(ivaScelta.pct)}%${ivaScelta.compresa ? " (compresa)" : ""}`
      : d.inversioneContabile ? "IVA inv. contabile" : "IVA";
    const voci: [string, string][] =
      importiIvaEsclusa(d) && !ivaScelta
        ? []
        : [
            ["Imponibile", euro(t.imponibile)],
            [nomeIva, d.inversioneContabile ? "-" : euro(t.iva)],
          ];
    if (d.riepilogoSconti) voci.unshift(
      ["Totale lordo righe", euro(d.riepilogoSconti.lordo)],
      ["Sconti sulle righe", euro(d.riepilogoSconti.scontiRiga)],
      ["Subtotale", euro(d.riepilogoSconti.subtotale)],
      ["Sconto complessivo", euro(d.riepilogoSconti.scontoFinale)],
      ["Risparmio complessivo", euro(d.riepilogoSconti.risparmio)],
    );
    const passoTotale = passo(stileRiquadro.numeroCorpo, 1.2);
    const hTot = 2 * pad + voci.length * passoValore + (voci.length ? 3 : 0) + passoTotale;
    disegnaRiquadro(tx, ty, tw, hTot);
    let by = ty + pad;
    voci.forEach(([k, v]) => {
      etichetta(k, tx + pad, by + passoValore * 0.72);
      font(stileRiquadro.valoreCorpo);
      pdf.text(v, tx + tw - pad, by + passoValore * 0.72, { align: "right" });
      by += passoValore;
    });
    if (voci.length) {
      by += 1;
      filetto(INCHIOSTRO, stileTabella.filettoTotale, tx + pad, by, tx + tw - pad, by);
      by += 2;
    }
    const base = by + passoTotale * 0.75;
    font(corpo, true);
    pdf.text(
      documentoIncompleto(d)
        ? "Totale parziale"
        : ivaScelta
          ? (ivaScelta.compresa ? "Totale (IVA compresa)" : "Totale IVA inclusa")
          : importiIvaEsclusa(d)
            ? "Totale IVA esclusa"
            : d.tipo === "trasporti"
              ? "Totale"
              : "Totale ordine",
      tx + pad,
      base,
    );
    font(stileRiquadro.numeroCorpo, true, EVIDENZA);
    pdf.text(haImportiDocumento(d) ? euro(t.totale) : "Da definire", tx + tw - pad, base, { align: "right" });
    fine = Math.max(fine, ty + hTot + 2);
    y = fine;
    if (documentoIncompleto(d))
      paragraph("Da completare: totali delle sole voci valorizzate.", true);
    // Cosa conta il totale (11/11/2026): il rendiconto d'appalto conta altro.
    if (d.tipo === "economia") paragraph(NOTA_TOTALE_ECONOMIA, true);
    fine = y;
  } else if (emptyPrices && modello.mostraDaIndicare) {
    const x = d.tipo === "richiesta" ? left : left + width - 86;
    const w = d.tipo === "richiesta" ? width / 2 - 6 : 86;
    let oy = titoloSezioneA(
      d.tipo === "richiesta"
        ? "Da indicare nella vostra offerta"
        : "Da indicare nella vostra conferma",
      x,
      w,
      sy,
    );
    [
      d.riguardaLavori ? "Tempi di esecuzione" : "Tempi di consegna",
      "Validità dell'offerta",
      d.riguardaLavori ? "Materiali inclusi?" : "Trasporto e scarico inclusi?",
    ].forEach((t) => {
      font(corpo);
      pdf.text(t, x, oy + 4);
      filetto(TENUE, 0.5, x + 46, oy + 4.6, x + w, oy + 4.6);
      oy += 7.5;
    });
    fine = Math.max(fine, oy);
  }
  y = fine + 2;
  if (d.tipo === "servizi") {
    section("Prima di entrare in cantiere ci servono");
    paragraph(
      "- DURC in corso di validità e visura camerale.\n- POS o documentazione di sicurezza richiesta per il lavoro.\n- Elenco delle persone e dei mezzi che verranno in cantiere.",
    );
  }
  if (d.note) {
    section("Note");
    paragraph(d.note);
  }
  if (d.noteConsegna) {
    section("Istruzioni di consegna / accesso");
    paragraph(d.noteConsegna);
  }
  // Le istruzioni e le firme formano un blocco: niente pagina finale con sole firme.
  const condizioni = condizioniDocumento(d);
  if (condizioni.trim()) {
    font(corpo);
    const altezzaCondizioni = lines(condizioni, width).length * passoCorpo + 36;
    ensure(Math.min(altezzaCondizioni, bottom - 52));
    // Niente titolo di sezione senza condizioni sotto: l'azienda può averle tolte tutte.
    section(standard.condizioni);
    paragraph(condizioni);
  }
  if (d.condizioniContratto?.trim()) {
    section(TITOLO_CONDIZIONI_ACQUISTO);
    paragraph(d.condizioniContratto, true);
  }
  if (modello.conclusione) {
    font(corpo);
    ensure(
      Math.min(
        lines(modello.conclusione, width).length * passoCorpo + 30,
        bottom - 52,
      ),
    );
    paragraph(modello.conclusione);
  }
  if (modello.mostraFirma) {
    // Firme: una riga inchiostro, sotto la didascalia tenue.
    ensure(24);
    y += 14;
    filetto(INCHIOSTRO, 0.5, left, y, left + width / 2 - 5, y);
    filetto(INCHIOSTRO, 0.5, left + width / 2 + 5, y, left + width, y);
    font(pagina.nota, false, TENUE);
    pdf.text(safe(a.business_name || a.name), left, y + 4, { maxWidth: width / 2 - 5 });
    pdf.text(
      (modello.etichettaFirma && safe(modello.etichettaFirma)) ||
        (d.tipo === "richiesta"
          ? d.riguardaLavori ? "Timbro e firma della ditta, e data" : "Timbro e firma del fornitore, e data"
          : d.tipo === "economia" || d.tipo === "trasporti"
            ? `Per accettazione - ${safe(d.destinatario.nome)}`
            : "Per accettazione - timbro e firma del fornitore"),
      left + width / 2 + 5,
      y + 4,
      { maxWidth: width / 2 - 5 },
    );
  }
  const foot = a.righeSocietarie?.length ? a.righeSocietarie : footerAzienda(a);
  if (a.fontPiede) {
    pdf.addFileToVFS("EBGaramond-Regular.ttf", a.fontPiede);
    pdf.addFont("EBGaramond-Regular.ttf", "EBGaramond", "normal");
  }
  const pagine = pdf.getNumberOfPages();
  for (let page = 1; page <= pagine; page++) {
    pdf.setPage(page);
    const numeroPagina = modello.numerazione ? `Pag. ${page} / ${pagine}` : "";
    if (veste.piedeRighe) {
      // Il piè dell'esempio del titolare (10/11/2026): niente filetto, righe proprie, sotto la pagina.
      disegnaPiedeJsPdf(pdf, veste, {
        font: a.fontPiede ? "EBGaramond" : modello.carattere,
        pulisci: a.fontPiede ? undefined : safe,
        larghezzaUtile: width,
        pagina: numeroPagina,
      });
      if (modello.notaPagina) {
        font(6.5, false, TENUE);
        pdf.text(safe(modello.notaPagina), left, 291, { maxWidth: width / 2 - 20 });
      }
      continue;
    }
    // Piè: le righe societarie centrate, 7 pt tenue; sotto il numero di pagina.
    const basePagina = 290;
    const passoPiede = passo(7, 1.35);
    // La nota sta a sinistra del numero di pagina: se è lunga va su due righe, e i dati aziendali salgono di una.
    // Prima si rimpiccioliva fino a 4 punti, illeggibile in stampa.
    font(6.5, false, TENUE);
    const nota = modello.notaPagina ? lines(modello.notaPagina, width / 2 - (modello.numerazione ? 10 : 0)).slice(0, 2) : [];
    const passoNota = passo(6.5, 1.25);
    const ultimaRiga = (modello.numerazione ? basePagina - passoPiede - 0.6 : basePagina - (nota.length ? passoPiede + 0.6 : 0))
      - (nota.length > 1 ? passoNota : 0);
    foot.forEach((line, i) => {
      font(7, false, TENUE);
      if (a.fontPiede && veste.piedeColore) {
        pdf.setFont("EBGaramond", "normal");
        pdf.setTextColor(veste.piedeColore);
      }
      const content = safe(line),
        tw = pdf.getTextWidth(content);
      if (tw > width) pdf.setFontSize((7 * width) / tw);
      pdf.text(content, 105, ultimaRiga - (foot.length - 1 - i) * passoPiede, { align: "center" });
    });
    font(6.5, false, TENUE);
    nota.forEach((riga, i) => pdf.text(riga, left, basePagina - (nota.length - 1 - i) * passoNota));
    if (numeroPagina) {
      font(7, false, TENUE);
      pdf.text(numeroPagina, 105, basePagina, { align: "center" });
    }
  }
  return pdf;
}


export async function generaPdfOperativo(
  d: DocumentoOperativo,
  a: AziendaDocumento,
  personalizzazione?: ModelloPdf,
): Promise<Blob> {
  const modello =
    personalizzazione ??
    (await (
      await import("@/lib/modelliPdf/repository")
    ).leggiModelloPdf(a.id, tipoModelloDocumento(d)));
  if (d.condizioniContratto === undefined) d = { ...d, condizioniContratto: await condizioniDellOrdine(d, a) };
  let logo: string | undefined;
  if (a.logo_url && modello.mostraLogo) {
    const response = await fetch(a.logo_url, {
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok)
      throw new Error(
        "Impossibile caricare il logo aziendale. Verifica il logo nelle impostazioni.",
      );
    const blob = await response.blob();
    const image = await createImageBitmap(blob);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Anteprima logo non disponibile");
      ctx.drawImage(image, 0, 0);
      logo = canvas.toDataURL("image/png");
    } finally {
      image.close();
    }
  }
  // Il piè di pagina: i dati societari veri, uguali in tutti i documenti (09/11/2026).
  const [{ supabase }, societari] = await Promise.all([import("@/integrations/supabase/client"), import("../../../supabase/functions/_shared/datiSocietari")]);
  const righeSocietarie = societari.righeSocietarie(await societari.caricaDatiSocietari(supabase, a.id));
  const fontPiede = personalizzazioneDocumento(a.id).piedeFont ? await fontPiedeBase64() : null;
  return creaPdfOperativo(d, { ...a, righeSocietarie, fontPiede }, logo, modello).output("blob");
}
