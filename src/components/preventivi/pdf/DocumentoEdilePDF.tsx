import { colonnePercorso } from "@/lib/preventivi/colonnePercorso";
/**
 * DocumentoEdilePDF — il «Piano dei lavori»: il documento che gli otto
 * preventivatori edili consegnano al cliente.
 *
 * Impianto editoriale: copertina nel colore dell'azienda (la foto va in tinta),
 * capitoli numerati con il titolo che porta una parola in corsivo, richieste in
 * ordine coi filetti, tempi a barre, l'investimento su una pagina a sé. Il
 * prezzo arriva dopo il valore: chi siamo, il progetto, come lavoriamo, i lavori
 * già fatti vengono prima del piano e del totale.
 *
 * Caratteri: solo quelli interni al PDF (Helvetica e Times). Nessun download,
 * nessuna attesa di rete, nessun PDF che non esce perché un font non risponde.
 * ⚠️ I caratteri interni sono WinAnsi: niente frecce, niente spunte, niente segno
 * meno tipografico U+2212 (spariscono in silenzio). Si usano il trattino normale,
 * il punto mediano e le virgolette basse. Lo controlla pdfImpaginazioneFix.test.ts.
 *
 * Niente promesse a nome dell'azienda: garanzie, percorso, domande frequenti e
 * recensioni compaiono solo se l'azienda le ha scritte nel suo modello.
 */
import * as React from "react";
import { GraficoPreventivo } from "./GraficoPreventivo";
import {
  Document, Page, Text, View, Image, Link, Svg, Rect, Path, Circle, Line, G, Defs, LinearGradient, RadialGradient, Stop, Font, Polygon,
} from "@react-pdf/renderer";
import { formatCurrency } from "@/lib/formatters";
import { percentualeIt } from "@/lib/preventivi/percentuale";
import { htmlToRichBlocks } from "@/lib/ristrutturazione/richTextPdf";
import { promoDelPreventivo, rataDelPreventivoPdf } from "@/lib/preventivi/finanziamentoLite";
import { fraseValiditaChiusura } from "@/lib/preventivi/validitaOfferta";
import { creaTema, coloriCopertina, copertinaInTinta, type TemaDocumento } from "./temaDocumento";
import { chiaveLibera, ordineEffettivo } from "./ordineCapitoli";
import { edileSectionDestination } from "./sectionDestinations";
import { IconaPdf } from "./IconaPdf";
import { eTavola } from "@/lib/pdf/proporzioniImmagine";
import { ensurePdfBufferCompatibility } from "@/lib/pdf/ensurePdfBufferCompatibility";
import {
  Domande, ParoleDeiClienti, SchedeGaranzie, VotiOnline,
  altezzeDomande, stimaParoleDeiClienti, stimaSchedeGaranzie, stimaVotiOnline,
} from "./provaSocialePdf";
import { BLOCCHI, type ChiaveBlocco } from "../../../../supabase/functions/_shared/blocchiPreventivo";
import { MODULO_RECESSO } from "../../../../supabase/functions/_shared/condizioniStandard";
import type { PaginaConTestata } from "../../../../supabase/functions/_shared/testatePagine";
import { giorniDellaDurata, perArticoli, senzaNumeroDavanti, spezzaAccento } from "./testoDocumento";
import { TestoContrattoPdf } from './TestoContrattoPdf';
import { PieSocietario } from './FoglioCondizioniPDF';
import { margineInferiorePiede, personalizzazioneDocumento } from "../../../../supabase/functions/_shared/personalizzazioneDocumenti";
import { clausoleStampateEdile, segnaClausoleDelDocumento } from '@/lib/fea/clausoleDelDocumento';
import { altezzaTesto, righeDiTesto, testoDaHtml, type FamigliaPdf } from "./misuraTesto";
import type {
  DocEdileBlocco, DocEdileCapitolo, DocEdileDati, DocEdileFase, DocEdileFoto, DocEdileFotoBlocco, DocEdileTotali, DocEdileVoceElenco,
} from "./documentoEdileTipi";

// Must run before react-pdf resolves any image, including the first PDF preview.
ensurePdfBufferCompatibility();

// Le parole italiane spezzate dal sillabatore inglese erano brutte: mai a capo dentro la parola.
Font.registerHyphenationCallback((word) => [word]);


// A4 misura 595,28 × 841,89 punti: un elemento alto 842 «non ci sta» e il
// motore lo manda alla pagina dopo (la copertina usciva su tre fogli).
const LARGHEZZA = 595;
const ALTEZZA = 841;
const MARGINE = 48;
const UTILE = LARGHEZZA - MARGINE * 2;

const dueCifre = (n: number) => String(n).padStart(2, "0");
const oggi = () => new Date().toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
// Le quantità col punto delle migliaia anche a quattro cifre («1.250 kg», non «1250»), come
// gli importi di formatCurrency; fino a due decimali, senza zeri inutili.
const FORMATO_QUANTITA = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2, useGrouping: "always" } as unknown as Intl.NumberFormatOptions);
const quantita = (q: number): string => FORMATO_QUANTITA.format(Number(q) || 0);
// Percentuali all'italiana («7,5%», «7,25%»): il punto decimale e il decimale tagliato non vanno su un documento italiano.
const percento = (v: number): string => percentualeIt(v);
/** «IVA 10% inclusa», oppure «IVA 10% e 22% inclusa» quando i beni significativi superano il resto dei lavori. */
const etichettaIvaInclusa = (t: DocEdileTotali): string =>
  t.aliquoteIva && t.aliquoteIva.length > 1 ? `IVA ${t.aliquoteIva.map(r => r.aliquota == null ? "" : percento(r.aliquota)).filter(Boolean).join(" e ")} inclusa`
    : t.ivaRipartita && t.ivaRipartita.imponibile22 > 0 ? "IVA 10% e 22% inclusa" : t.iva === 0 ? "IVA non applicata" : `IVA ${percento(t.ivaPct)} inclusa`;

// ─── Quanto occupa un capitolo, prima di disegnarlo ──────────────────────────
// react-pdf non dice dove finisce una pagina. Per riempire con una foto le pagine
// che resterebbero mezze bianche, il documento stima l'altezza dei capitoli che
// non si spezzano, con le larghezze vere dei caratteri (misuraTesto). Le stime
// ricalcano gli stili dei componenti qui sotto: chi cambia un corpo o un margine
// lì, lo cambia anche qui. Sbagliano per eccesso: meglio un filo di bianco che
// una foto che non ci sta e finisce da sola sulla pagina dopo.

/** L'altezza scrivibile di una pagina: 841 punti meno i margini di 96 sopra e sotto. */
const ALTEZZA_UTILE = ALTEZZA - 96 * 2;
/** Testata col logo grande (personalizzazioneDocumenti): dove comincia e di quanto spinge giù la pagina. */
// 10/11/2026: il piè di Vulcano è passato a quattro righe (84 punti col bianco): la testata sale di 6 e la pagina
// scende di 10 invece di 20, così il fondo resta a 86 e l'altezza utile non cambia.
const TESTATA_GRANDE_CIMA = 16;
const SPOSTAMENTO_TESTATA_GRANDE = 10;
/** Lo stacco fra due capitoli sulla stessa pagina. */
const STACCO = 30;
/**
 * Un capitolo segue il precedente sulla stessa pagina solo se, a stima, ci sta con
 * questo margine; altrimenti va a capo per scelta. Così la pagina che il documento
 * prevede è quella che esce davvero: per pochi punti il motore decideva diverso, e
 * la foto che doveva riempire la pagina finiva da sola su quella dopo.
 */
const MARGINE_PREVISIONE = 24;

const fam = (nome: string): FamigliaPdf =>
  (["Helvetica", "Helvetica-Bold", "Times-Roman", "Times-Bold", "Times-Italic"] as const).find((f) => f === nome) ?? "Helvetica";
const senzaAsterischi = (t: string) => t.replace(/\*/g, "");

function stimaTesta(tema: TemaDocumento, titolo: string, sommario?: string | null): number {
  const larga = UTILE - 64;
  const titoloH = righeDiTesto(senzaAsterischi(titolo), larga, fam(tema.caratteri.titolo), 23) * 23 * 1.2;
  const sommarioH = sommario ? 6 + altezzaTesto(sommario, Math.min(400, larga), fam(tema.caratteri.testo), 10, 1.45) : 0;
  return Math.max(46, 3 + 8 * 1.2 + 5 + titoloH + sommarioH) + 18;
}

const STIMA_TITOLINO = 8 * 1.2 + 5 + 1 + 8;
/** La miniatura di un prodotto del listino nella riga del piano dei lavori (quadrata) e lo stacco dal testo. */
const FOTO_VOCE = 38;
const STACCO_FOTO_VOCE = 8;

function stimaSchede(tema: TemaDocumento, voci: DocEdileVoceElenco[], colonne: 2 | 3): number {
  let totale = 0;
  for (let i = 0; i < voci.length; i += colonne) {
    const riga = voci.slice(i, i + colonne);
    const interna = (UTILE - 10 * (riga.length - 1)) / riga.length - 24;
    const alte = riga.map((v) => 10 + 18 * 1.2 + 4
      + altezzaTesto(senzaNumeroDavanti(v.titolo), interna, fam(tema.caratteri.forte), 10, 1.3)
      + (v.descrizione ? 3 + altezzaTesto(v.descrizione, interna, fam(tema.caratteri.testo), 9.5, 1.45) : 0) + 12);
    totale += Math.max(...alte) + 10;
  }
  return totale;
}

function stimaPassi(tema: TemaDocumento, voci: DocEdileVoceElenco[]): number {
  const perRiga = colonnePercorso(voci);
  let totale = 0;
  for (let i = 0; i < voci.length; i += perRiga) {
    const riga = voci.slice(i, i + perRiga);
    const colonna = UTILE / riga.length;
    const alte = riga.map((v, j) => {
      const larga = colonna - (j === riga.length - 1 ? 0 : 10);
      return 24 + 8 + altezzaTesto(senzaNumeroDavanti(v.titolo), larga, fam(tema.caratteri.forte), 10, 1.25)
        + (v.descrizione ? 3 + altezzaTesto(v.descrizione, larga, fam(tema.caratteri.testo), 9, 1.45) : 0);
    });
    totale += Math.max(...alte) + 14;
  }
  return totale;
}

function stimaTempi(tema: TemaDocumento, fasi: DocEdileFase[]): number {
  const larga = UTILE - 24 - 12 - 250;
  let totale = 0;
  for (const f of fasi) {
    const sinistra = altezzaTesto(senzaNumeroDavanti(f.fase), larga, fam(tema.caratteri.forte), 10, 1.2)
      + (f.descrizione ? 2 + altezzaTesto(f.descrizione, larga, fam(tema.caratteri.testo), 9, 1.4) : 0);
    totale += 16.6 + Math.max(sinistra, 9 + (f.durata ? 3 + 8.5 * 1.2 : 0));
  }
  const giorni = fasi.map((f) => giorniDellaDurata(f.durata));
  const nota = giorni.every((g) => g != null) && (giorni as number[]).reduce((a, b) => a + b, 0) >= 7 ? 9 + 9.5 * 1.3 : 0;
  return totale + nota;
}

function stimaTestoRicco(tema: TemaDocumento, html: string | null | undefined, larghezza: number, corpo: number, interlinea: number): number {
  const blocchi = testoDaHtml(html).split("\n").filter((b) => b.trim());
  return blocchi.reduce((t, b) => t + altezzaTesto(b, larghezza, fam(tema.caratteri.testo), corpo, interlinea) + 6, 0);
}

/** La foto che riempie la fine di una pagina: stacco, foto e la riga «immagine indicativa». */
const CORNICE_RIEMPIMENTO = 14 + 15;
/** Il margine di sicurezza sulle stime (che già sbagliano per eccesso di 20-30 punti). */
const SICUREZZA_RIEMPIMENTO = 16;
/** Sotto questa altezza una foto sembra un ritaglio: meglio il bianco. */
const RIEMPIMENTO_MINIMO = 120;
/**
 * La foto di un blocco (o dei prossimi passi) che divide la pagina con un capitolo
 * corto: non più bassa di così. Una fascia, come quelle del Fotovoltaico (almeno 39 mm).
 */
const FOTO_BLOCCO_DIVISA = 120;

// ─── La foto che riempie la fine di una pagina ────────────────────────────────
function FotoRiempimento({ tema, foto, altezza }: { tema: TemaDocumento; foto: DocEdileFotoBlocco; altezza: number }) {
  return (
    <View wrap={false} style={{ marginTop: 14 }}>
      <Image src={foto.src} style={{ width: UTILE, height: altezza, objectFit: "cover" }} />
      {foto.diSerie ? (
        <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8, color: tema.grigioChiaro, marginTop: 5 }}>Immagine indicativa.</Text>
      ) : null}
    </View>
  );
}

/**
 * La foto che riempie il fondo dell'ultima pagina di un foglio che scorre: alta
 * esattamente quanto il bianco che resta, misurato dal motore a pagine fatte (come
 * FotoInFondo dei Serramenti). Il documento decide solo se metterla, con la stima;
 * con un'altezza stimata, se il capitolo sopra era più lungo della stima, la foto
 * finiva da sola sulla pagina dopo.
 */
function FotoInFondo({ tema, foto }: { tema: TemaDocumento; foto: DocEdileFotoBlocco }) {
  return (
    <View fixed style={{ flexGrow: 1 }} render={(fogli) => {
      // react-pdf passa anche subPageTotalPages (layout, resolvePageIndices), ma i suoi tipi non lo dicono.
      const { subPageNumber, subPageTotalPages } = fogli as { subPageNumber?: number; subPageTotalPages?: number };
      if (subPageNumber == null || subPageTotalPages == null || subPageNumber !== subPageTotalPages) return null;
      return (
        <View style={{ flexGrow: 1, marginTop: 14 }}>
          <Image src={foto.src} style={{ flexGrow: 1, flexBasis: 0, width: UTILE, objectFit: "cover" }} />
          {foto.diSerie ? (
            <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8, color: tema.grigioChiaro, marginTop: 5 }}>Immagine indicativa.</Text>
          ) : null}
        </View>
      );
    }} />
  );
}

// ─── Titolo con la parola in corsivo ─────────────────────────────────────────
function TitoloAccento({ tema, testo, corpo, colore, coloreAccento, allineamento = "left", interlinea = 1.2 }: {
  tema: TemaDocumento; testo: string; corpo: number; colore: string; coloreAccento: string;
  allineamento?: "left" | "center"; interlinea?: number;
}) {
  return (
    <Text style={{ fontFamily: tema.caratteri.titolo, fontSize: corpo, color: colore, lineHeight: interlinea, letterSpacing: -corpo * 0.022, textAlign: allineamento }}>
      {spezzaAccento(testo).map((p, i) =>
        p.accento ? (
          // Il corsivo del Times è più minuto dell'Helvetica nero: un filo più grande per pareggiare.
          // L'interlinea va ripetuta su ogni pezzo: quella del contenitore, coi pezzi annidati, non vale.
          <Text key={i} style={{ fontFamily: tema.caratteri.accento, fontSize: corpo * 1.1, color: coloreAccento, letterSpacing: -corpo * 0.012, lineHeight: interlinea / 1.1 }}>{p.testo}</Text>
        ) : (
          // La dimensione va ripetuta anche qui: senza, l'interlinea di un pezzo
          // annidato si calcola su un carattere di 12 punti, e un titolo di copertina
          // su quattro righe usciva con le righe una sopra l'altra.
          <Text key={i} style={{ fontSize: corpo, lineHeight: interlinea }}>{p.testo}</Text>
        ),
      )}
    </Text>
  );
}

// ─── La barra a segmenti: il segno ricorrente del documento ──────────────────
function BarraSegmenti({ colore, larghezza, spessore = 2.5 }: { colore: string; larghezza: number; spessore?: number }) {
  const opacita = [1, 0.72, 0.48, 0.28, 0.14];
  const passo = larghezza / opacita.length;
  return (
    <Svg width={larghezza} height={spessore} viewBox={`0 0 ${larghezza} ${spessore}`}>
      {opacita.map((o, i) => (
        <Rect key={i} x={i * passo} y={0} width={passo - (i < opacita.length - 1 ? 3 : 0)} height={spessore} fill={colore} opacity={o} />
      ))}
    </Svg>
  );
}

// ─── Testo ricco (chi siamo, modalità di pagamento) ──────────────────────────
function TestoRicco({ tema, html, stile }: { tema: TemaDocumento; html: string | null | undefined; stile: Record<string, unknown> }) {
  const blocchi = htmlToRichBlocks(html);
  if (!blocchi.length) return null;
  return (
    <View>
      {blocchi.map((b, i) => {
        const righe = b.runs.map((r, j) => (
          <Text key={j} style={{ ...(r.bold ? { fontFamily: tema.caratteri.forte } : {}), ...(r.italic ? { fontFamily: "Helvetica-Oblique" } : {}) }}>{r.text}</Text>
        ));
        return b.type === "bullet" ? (
          <View key={i} style={{ flexDirection: "row", marginBottom: 3 }}>
            <Text style={[stile, { width: 12 }]}>•</Text>
            <Text style={[stile, { flex: 1 }]}>{righe}</Text>
          </View>
        ) : (
          <Text key={i} style={[stile, { marginBottom: 6 }]}>{righe}</Text>
        );
      })}
    </View>
  );
}

// ─── Decorazione di copertina ────────────────────────────────────────────────
// «square» era una finestra a quattro ante, nata coi serramenti e finita sulle
// copertine di piscine, tetti e impianti elettrici. Ora è un segno da tavola di
// progetto: squadre agli angoli, assi e una quota. Vale per ogni mestiere.
function Decorazione({ colore, stile }: { colore: string; stile: "square" | "circle" | "line" | "pattern" | "none" }) {
  if (stile === "none") return null;
  const lato = 150;
  if (stile === "circle") {
    return (
      <Svg width={lato} height={lato} viewBox="0 0 150 150">
        <Circle cx={75} cy={75} r={70} stroke={colore} strokeWidth={1.4} fill="none" opacity={0.55} />
        <Circle cx={75} cy={75} r={48} stroke={colore} strokeWidth={1} fill="none" opacity={0.35} />
        <Circle cx={75} cy={75} r={26} stroke={colore} strokeWidth={0.8} fill="none" opacity={0.22} />
      </Svg>
    );
  }
  if (stile === "line") {
    return (
      <Svg width={lato} height={lato} viewBox="0 0 150 150">
        <Line x1={75} y1={6} x2={75} y2={144} stroke={colore} strokeWidth={1.6} opacity={0.6} />
        <Line x1={58} y1={30} x2={92} y2={30} stroke={colore} strokeWidth={1} opacity={0.4} />
        <Line x1={58} y1={120} x2={92} y2={120} stroke={colore} strokeWidth={1} opacity={0.4} />
      </Svg>
    );
  }
  if (stile === "pattern") {
    const punti: React.ReactNode[] = [];
    for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
      punti.push(<Circle key={`${r}-${c}`} cx={15 + c * 24} cy={15 + r * 24} r={1.8} fill={colore} opacity={0.4} />);
    }
    return <Svg width={lato} height={lato} viewBox="0 0 150 150"><G>{punti}</G></Svg>;
  }
  return (
    <Svg width={lato} height={lato} viewBox="0 0 150 150">
      <G opacity={0.55}>
        {/* squadre agli angoli */}
        <Path d="M 12 40 L 12 12 L 40 12" stroke={colore} strokeWidth={1.4} fill="none" />
        <Path d="M 110 12 L 138 12 L 138 40" stroke={colore} strokeWidth={1.4} fill="none" />
        <Path d="M 138 110 L 138 138 L 110 138" stroke={colore} strokeWidth={1.4} fill="none" />
        <Path d="M 40 138 L 12 138 L 12 110" stroke={colore} strokeWidth={1.4} fill="none" />
      </G>
      <G opacity={0.3}>
        {/* assi */}
        <Line x1={75} y1={24} x2={75} y2={126} stroke={colore} strokeWidth={0.8} strokeDasharray="5 4" />
        <Line x1={24} y1={75} x2={126} y2={75} stroke={colore} strokeWidth={0.8} strokeDasharray="5 4" />
        <Circle cx={75} cy={75} r={22} stroke={colore} strokeWidth={0.8} fill="none" />
      </G>
      <Circle cx={75} cy={75} r={2.2} fill={colore} opacity={0.7} />
    </Svg>
  );
}

/** Tavola di progetto sul fondo pieno: la copertina senza foto non è un rettangolo vuoto. */
function TavolaDiProgetto({ colore, conSegni }: { colore: string; conSegni: boolean }) {
  const verticali: React.ReactNode[] = [];
  const orizzontali: React.ReactNode[] = [];
  for (let x = 35; x < LARGHEZZA; x += 35) verticali.push(<Line key={`v${x}`} x1={x} y1={0} x2={x} y2={ALTEZZA} stroke={colore} strokeWidth={0.4} />);
  for (let y = 35; y < ALTEZZA; y += 35) orizzontali.push(<Line key={`o${y}`} x1={0} y1={y} x2={LARGHEZZA} y2={y} stroke={colore} strokeWidth={0.4} />);
  return (
    <Svg width={LARGHEZZA} height={ALTEZZA} viewBox={`0 0 ${LARGHEZZA} ${ALTEZZA}`}>
      <G opacity={0.07}>{verticali}{orizzontali}</G>
      <G opacity={conSegni ? 0.16 : 0}>
        <Circle cx={470} cy={250} r={190} stroke={colore} strokeWidth={0.8} fill="none" />
        <Circle cx={470} cy={250} r={120} stroke={colore} strokeWidth={0.6} fill="none" />
        <Line x1={210} y1={250} x2={595} y2={250} stroke={colore} strokeWidth={0.6} strokeDasharray="6 5" />
        <Line x1={470} y1={20} x2={470} y2={520} stroke={colore} strokeWidth={0.6} strokeDasharray="6 5" />
      </G>
    </Svg>
  );
}

// ─── Intestazione e piè di pagina delle pagine interne ───────────────────────
// Il segno di sezione si ripete in testata, senza cambiare colori o logo aziendali.
function FilettoSettore({ dati, tema }: { dati: DocEdileDati; tema: TemaDocumento }) {
  const v = dati.vistaStudio?.vista;
  if (!v || v === "classico") return <BarraSegmenti colore={tema.fondoSecondario} larghezza={UTILE} />;
  const frazioni = {
    tecnico: [1,1,1,1,1,1,1,1], interni: [2,1,1], architettura: [5,1],
    energia: [1,2,3,5], esterni: [1,4,1], prodotto: [1,1,4],
    essenziale: [1], cantiere: [1,1,1,1],
  }[v];
  return <View style={{flexDirection:"row",height:2.5}}>
    {frazioni.map((peso,i)=><View key={i} style={{flex:peso,marginLeft:i?3:0,
      height:v==="essenziale"?0.7:2.5,backgroundColor:i%2?tema.tintaSecondariaForte:tema.fondoSecondario}}/>)}
  </View>;
}

function Intestazione({ tema, dati }: { tema: TemaDocumento; dati: DocEdileDati }) {
  const { azienda, modulo, codice } = dati;
  // La data del documento, non quella della stampa: lo stesso foglio non può dire due date (30/11/2026).
  const sobrio = dati.stile === "sobrio";
  const veste = personalizzazioneDocumento(azienda.companyId);
  // Logo grande: occupa la riga, e il riferimento del preventivo va sotto. Il nome sta già nel logo.
  if (veste.logoAltezza && veste.logoLarghezzaMax && azienda.logoUrl) return (
    <View fixed style={{ position: "absolute", top: TESTATA_GRANDE_CIMA, left: MARGINE, right: MARGINE }}>
      <Image src={azienda.logoUrl} style={{ height: veste.logoAltezza, width: veste.logoLarghezzaMax, objectFit: "contain", objectPositionX: 0 }} />
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", height: 11, marginTop: 3 }}>
        {sobrio ? <View /> : (
          <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 7.5, color: tema.inchiostroSecondario, letterSpacing: 1.3 }}>
            {`PIANO DEI LAVORI · ${modulo.etichetta.toUpperCase()}`}
          </Text>
        )}
        {codice ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8.5, color: tema.grigio }}>{`PREVENTIVO N. ${codice} · ${dati.dataDocumento || oggi()}`}</Text> : null}
      </View>
      {sobrio
        ? <View style={{ marginTop: 4, height: 0.8, backgroundColor: tema.inchiostro }} />
        : <View style={{ marginTop: 4 }}><FilettoSettore dati={dati} tema={tema} /></View>}
    </View>
  );
  return (
    <View fixed style={{ position: "absolute", top: 30, left: MARGINE, right: MARGINE }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 26 }}>
        {azienda.logoUrl ? (
          <View style={{ maxWidth: UTILE - 215 }}>
            <Image src={azienda.logoUrl} style={{ height: 17, maxWidth: 110, objectFit: "contain", objectPositionX: 0 }} />
            <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 7, color: tema.inchiostro, maxLines: 1, textOverflow: "ellipsis" }}>{azienda.nome}</Text>
          </View>
        ) : (
          // Una riga sola, e mai sopra il blocco a destra: con «Costruzioni Edili
          // Generali Fratelli Bianchi & Figli S.r.l. Unipersonale» ci finiva sopra.
          <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10, color: tema.inchiostro, letterSpacing: 0.6, maxWidth: UTILE - 200, maxLines: 1, textOverflow: "ellipsis" }}>{azienda.nome.toUpperCase()}</Text>
        )}
        <View style={{ alignItems: "flex-end" }}>
          {sobrio ? null : (
          <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 7.5, color: tema.inchiostroSecondario, letterSpacing: 1.3 }}>
            {`PIANO DEI LAVORI · ${modulo.etichetta.toUpperCase()}`}
          </Text>
          )}
          {codice ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8.5, color: tema.grigio, marginTop: 2 }}>{`PREVENTIVO N. ${codice} · ${dati.dataDocumento || oggi()}`}</Text> : null}
        </View>
      </View>
      {sobrio
        ? <View style={{ marginTop: 6, height: 0.8, backgroundColor: tema.inchiostro }} />
        : <View style={{ marginTop: 8 }}><FilettoSettore dati={dati} tema={tema} /></View>}
    </View>
  );
}

function PieDiPagina({ tema, dati }: { tema: TemaDocumento; dati: DocEdileDati }) {
  // I dati societari, su ogni foglio e per tutti (Florin, 09/11/2026).
  if (dati.azienda.righeSocietarie?.length) return <PieSocietario righe={dati.azienda.righeSocietarie} font={tema.caratteri.testo} margine={MARGINE} companyId={dati.azienda.companyId} />;
  const { azienda, modello, codice } = dati;
  const recapiti = [azienda.indirizzo, azienda.telefono, azienda.email].filter(Boolean).join("  ·  ");
  const fiscali = [azienda.partitaIva ? `P.IVA ${azienda.partitaIva}` : null, azienda.sito].filter(Boolean).join("  ·  ");
  return (
    <View fixed style={{ position: "absolute", bottom: 26, left: MARGINE, right: MARGINE, borderTopWidth: 0.6, borderTopColor: tema.filetto, paddingTop: 7 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
        <View style={{ flex: 1, paddingRight: 16 }}>
          <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8, color: tema.inchiostro }}>{azienda.nome}</Text>
          {modello.mostraPieLegale && recapiti ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 7.5, color: tema.grigioChiaro, marginTop: 1.5 }}>{recapiti}</Text> : null}
          {modello.mostraPieLegale && fiscali ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 7.5, color: tema.grigioChiaro, marginTop: 1.5 }}>{fiscali}</Text> : null}
          {modello.testoPiePagina ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 7.5, color: tema.grigioChiaro, marginTop: 1.5 }}>{modello.testoPiePagina}</Text> : null}
          {modello.mostraPieVersione ? (
            <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 7.5, color: tema.grigioChiaro, marginTop: 1.5 }}>
              {dati.bozzaLocale ? `Bozza locale · ${oggi()} · generata con EdiliziaInCloud · nessuna emissione` : `Documento ${codice ?? ""} · ${oggi()} · emesso tramite EdiliziaInCloud · Andriciuc Florin Ovidiu`}
            </Text>
          ) : null}
        </View>
        <Text
          style={{ fontFamily: tema.caratteri.forte, fontSize: 8.5, color: tema.inchiostroSecondario }}
          render={({ pageNumber, totalPages }) => `Pag. ${pageNumber} / ${totalPages}`}
        />
      </View>
    </View>
  );
}

// ─── Apertura di capitolo ────────────────────────────────────────────────────
function Capitolo({ tema, numero, occhiello, titolo, sommario, staccoSopra = 0, sectionKey, sobrio = false }: {
  tema: TemaDocumento; numero: number; occhiello: string; titolo: string; sommario?: string | null; staccoSopra?: number; sectionKey: string;
  /** Documento sobrio: solo l'etichetta della sezione, piccola, senza numero né titolo. */
  sobrio?: boolean;
}) {
  if (sobrio) {
    return (
      <View id={edileSectionDestination(sectionKey)} style={{ marginTop: staccoSopra }} minPresenceAhead={80} wrap={false}>
        <TitolinoSezione tema={tema} testo={occhiello} />
      </View>
    );
  }
  return (
    <View id={edileSectionDestination(sectionKey)} style={{ flexDirection: "row", marginTop: staccoSopra, marginBottom: 18 }} minPresenceAhead={130} wrap={false}>
      <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 46, color: tema.inchiostroSecondario, width: 64, lineHeight: 1, letterSpacing: -1.5 }}>{dueCifre(numero)}</Text>
      <View style={{ flex: 1, paddingTop: 3 }}>
        <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8, color: tema.inchiostroSecondario, letterSpacing: 1.6, marginBottom: 5 }}>{occhiello.toUpperCase()}</Text>
        <TitoloAccento tema={tema} testo={titolo} corpo={23} colore={tema.inchiostro} coloreAccento={tema.inchiostroSecondario} />
        {sommario ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 10, color: tema.grigio, marginTop: 6, lineHeight: 1.45, maxWidth: 400 }}>{sommario}</Text> : null}
      </View>
    </View>
  );
}

function TitolinoSezione({ tema, testo }: { tema: TemaDocumento; testo: string }) {
  return (
    <View style={{ marginBottom: 8 }} minPresenceAhead={60}>
      <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8, color: tema.inchiostro, letterSpacing: 1.5 }}>{testo.toUpperCase()}</Text>
      <View style={{ height: 1, backgroundColor: tema.inchiostro, marginTop: 5 }} />
    </View>
  );
}

/** «Le richieste, in ordine»: numero nel colore dell'azienda, testo, filetto. */
function ElencoInOrdine({ tema, voci }: { tema: TemaDocumento; voci: DocEdileVoceElenco[] }) {
  return (
    <View>
      {voci.map((v, i) => (
        <View key={i} wrap={false} style={{ flexDirection: "row", paddingVertical: 7, borderBottomWidth: 0.6, borderBottomColor: tema.filetto }}>
          <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 9.5, color: tema.inchiostroSecondario, width: 26, paddingTop: 0.5 }}>{dueCifre(i + 1)}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10, color: tema.inchiostro, lineHeight: 1.3 }}>{senzaNumeroDavanti(v.titolo)}</Text>
            {v.descrizione ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9.5, color: tema.grigio, marginTop: 2, lineHeight: 1.45 }}>{v.descrizione}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

// ─── Come lavoriamo: i passi in fila, uniti da una linea ─────────────────────
function Passi({
  tema,
  voci,
  vista,
  verticale,
}: {
  verticale?: boolean;
  tema: TemaDocumento;
  voci: DocEdileVoceElenco[];
  vista?: VistaDati["vista"];
}) {
  if (
    verticale &&
    voci.length >= 3 &&
    voci.length <= 5 &&
    voci.every((v) => v.titolo.length <= 45 && (v.descrizione?.length ?? 0) < 160)
  ) {
    return (
      <View>
        {voci.map((v, i) => (
          <View
            key={i}
            wrap={false}
            style={{ flexDirection: "row", paddingVertical: 21, borderTopWidth: 0.7, borderTopColor: tema.filetto }}
          >
            <Text
              style={{
                width: 80,
                fontFamily: vista === "interni" || vista === "architettura" ? "Times-Italic" : tema.caratteri.forte,
                fontSize: 30,
                color: tema.inchiostroSecondario,
              }}
            >
              {dueCifre(i + 1)}
            </Text>
            <View style={{ flex: 1, paddingRight: 28 }}>
              <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 15, color: tema.inchiostro }}>
                {senzaNumeroDavanti(v.titolo.replace(/^\s*\d{1,2}\s*·\s*/, ""))}
              </Text>
              {v.descrizione ? (
                <Text
                  style={{ marginTop: 6, lineHeight: 1.45, fontFamily: tema.caratteri.testo, fontSize: 11, color: tema.grigio }}
                >
                  {v.descrizione}
                </Text>
              ) : null}
            </View>
          </View>
        ))}
      </View>
    );
  }
  const perRiga = colonnePercorso(voci);
  const righe: DocEdileVoceElenco[][] = [];
  for (let i = 0; i < voci.length; i += perRiga) righe.push(voci.slice(i, i + perRiga));
  let contatore = 0;
  return (
    <View>
      {righe.map((riga, r) => (
        <View key={r} wrap={perRiga === 1 && (riga[0].descrizione?.length ?? 0) > 1600} style={{ flexDirection: "row", marginBottom: 14 }}>
          {riga.map((v, i) => {
            contatore += 1;
            const ultimo = i === riga.length - 1;
            return (
              <View key={i} style={{ flex: 1, paddingRight: ultimo ? 0 : 10 }}>
                <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 8 }}>
                  {vista === "cantiere" || vista === "tecnico" ? (
                    <View style={{ height: 24, flex: 1, justifyContent: "center", backgroundColor: tema.tintaSecondaria }}>
                      <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 9, color: tema.inchiostroSecondario, marginLeft: 7 }}>
                        {vista === "cantiere" ? "FASE" : "STEP"} {dueCifre(contatore)}
                      </Text>
                      <View style={{ position: "absolute", bottom: 0, height: 3, width: "100%", backgroundColor: tema.fondoSecondario }} />
                    </View>
                  ) : vista === "interni" || vista === "architettura" ? (
                    <Text style={{ height: 24, fontFamily: "Times-Italic", fontSize: 18, color: tema.inchiostroSecondario }}>
                      {dueCifre(contatore)}
                    </Text>
                  ) : (
                    <View
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 12,
                        backgroundColor: tema.fondoSecondario,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10, color: tema.bianco }}>{contatore}</Text>
                    </View>
                  )}
                  {!ultimo && vista !== "cantiere" && vista !== "tecnico" ? (
                    <View style={{ flex: 1, height: 1, backgroundColor: tema.tintaSecondariaForte, marginLeft: 6 }} />
                  ) : null}
                </View>
                <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10, color: tema.inchiostro, lineHeight: 1.25 }}>
                  {senzaNumeroDavanti(v.titolo.replace(/^\s*\d{1,2}\s*·\s*/, ""))}
                </Text>
                {v.descrizione ? (
                  <Text
                    style={{ fontFamily: tema.caratteri.testo, fontSize: 9, color: tema.grigio, marginTop: 3, lineHeight: 1.45 }}
                  >
                    {v.descrizione}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

// ─── Schede (perché sceglierci, garanzie) ────────────────────────────────────

function Schede({ tema, voci, colonne }: { tema: TemaDocumento; voci: DocEdileVoceElenco[]; colonne: 2 | 3 }) {
  const righe: DocEdileVoceElenco[][] = [];
  for (let i = 0; i < voci.length; i += colonne) righe.push(voci.slice(i, i + colonne));
  const spazio = 10;
  let contatore = 0;
  return (
    <View>
      {righe.map((riga, r) => {
        // L'ultima riga si divide tutta la larghezza: 5 voci = tre schede e poi due larghe.
        const larghezza = (UTILE - spazio * (riga.length - 1)) / riga.length;
        return (
          <View key={r} wrap={false} style={{ flexDirection: "row", marginBottom: spazio }}>
            {riga.map((v, i) => {
              contatore += 1;
              return (
                <View key={i} style={{ width: larghezza, marginLeft: i === 0 ? 0 : spazio, backgroundColor: tema.cartaCalda, borderTopWidth: 2, borderTopColor: tema.fondoSecondario, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12 }}>
                  <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 18, color: tema.inchiostroSecondario, marginBottom: 4 }}>{dueCifre(contatore)}</Text>
                  <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10, color: tema.inchiostro, lineHeight: 1.3 }}>{senzaNumeroDavanti(v.titolo)}</Text>
                  {v.descrizione ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9.5, color: tema.grigio, marginTop: 3, lineHeight: 1.45 }}>{v.descrizione}</Text> : null}
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

// ─── Fotografie: la prima grande, le altre a coppie ──────────────────────────
function DidascaliaFoto({ tema, f }: { tema: TemaDocumento; f: DocEdileFoto }) {
  return f.didascalia || f.luogo ? (
      <View style={{ flexDirection: "row", marginTop: 5 }}>
        {f.didascalia ? <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 9, color: tema.inchiostro }}>{f.didascalia}</Text> : null}
        {f.luogo ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9, color: tema.grigioChiaro }}>{`${f.didascalia ? "  ·  " : ""}${f.luogo}`}</Text> : null}
      </View>
    ) : null;
}

function Galleria({ tema, foto }: { tema: TemaDocumento; foto: DocEdileFoto[] }) {
  if (!foto.length) return null;
  const [prima, ...altre] = foto;
  const coppie: DocEdileFoto[][] = [];
  for (let i = 0; i < altre.length; i += 2) coppie.push(altre.slice(i, i + 2));
  return (
    <View>
      <View wrap={false} style={{ marginBottom: 14 }}>
        <Image src={prima.url} style={{ width: UTILE, height: 246, objectFit: "cover" }} />
        <DidascaliaFoto tema={tema} f={prima} />
      </View>
      {coppie.map((coppia, r) => (
        <View key={r} wrap={false} style={{ flexDirection: "row", marginBottom: 14 }}>
          {coppia.map((f, i) => (
            <View key={f.id ?? i} style={{ width: (UTILE - 12) / 2, marginLeft: i === 0 ? 0 : 12 }}>
              <Image src={f.url} style={{ width: (UTILE - 12) / 2, height: 150, objectFit: "cover" }} />
              <DidascaliaFoto tema={tema} f={f} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

// ─── I tempi: una barra per fase, una dopo l'altra ───────────────────────────
function Tempi({ tema, fasi, cantiere }: { cantiere?:boolean; tema: TemaDocumento; fasi: DocEdileFase[] }) {
  const giorni = fasi.map((f) => giorniDellaDurata(f.durata));
  const misurabile = giorni.every((g) => g != null);
  const pesi = misurabile ? (giorni as number[]) : fasi.map(() => 1);
  const totale = pesi.reduce((s, g) => s + g, 0) || 1;
  const pista = 250;
  return (
    <View>
      {fasi.map((f, i) => {
        const x = (pesi.slice(0, i).reduce((somma, peso) => somma + peso, 0) / totale) * pista;
        const w = Math.max(10, (pesi[i] / totale) * pista);
        return (
          <View key={i} wrap={false} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 8, borderBottomWidth: 0.6, borderBottomColor: tema.filetto }}>
            <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 9.5, color: tema.inchiostroSecondario, width: 24 }}>{dueCifre(i + 1)}</Text>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10, color: tema.inchiostro }}>{senzaNumeroDavanti(f.fase)}</Text>
              {f.descrizione ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9, color: tema.grigio, marginTop: 2, lineHeight: 1.4 }}>{f.descrizione}</Text> : null}
            </View>
            <View style={{ width: pista }}>
              <View style={{ height: 9, backgroundColor: tema.tinta }}>
                <View style={{ position: "absolute", left: Math.min(x, pista - w), top: 0, width: cantiere&&!misurabile?9:w, borderRadius:cantiere&&!misurabile?5:0, height: 9, backgroundColor: tema.fondo }} />
              </View>
              {f.durata ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8.5, color: tema.grigio, marginTop: 3, marginLeft: Math.min(x, pista - 60) }}>{f.durata}</Text> : null}
            </View>
          </View>
        );
      })}
      {misurabile && totale >= 7 ? (
        <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9.5, color: tema.grigio, marginTop: 9 }}>
          {"Durata complessiva stimata: circa "}
          <Text style={{ fontFamily: tema.caratteri.forte, color: tema.inchiostro }}>{`${Math.round(totale / 7)} settimane`}</Text>
          {". I tempi si confermano insieme all'avvio dei lavori."}
        </Text>
      ) : null}
    </View>
  );
}

// ─── Il piano dei lavori: capitoli e voci ────────────────────────────────────
function TabellaCapitolo({ tema, cap, indice, mostraMargine, mostraPrezzi, mostraQta, mostraSubtotali, mostraImporti = true, mostraScontiRiga = true, spazioDopo = 0, senzaFascia = false, sobrio = false }: {
  tema: TemaDocumento; cap: DocEdileCapitolo; indice: number;
  /** Documento sobrio: la tabella fitta del computo — caratteri più piccoli, righe strette, niente rientro. */
  sobrio?: boolean;
  /** Una categoria sola: la fascia col suo nome e il subtotale ripeterebbe il titolo e il totale. */
  senzaFascia?: boolean;
  mostraMargine: boolean; mostraPrezzi: boolean; mostraQta: boolean; mostraSubtotali: boolean;
  /** False col prezzo scritto a mano: le righe possono essere a 0 €, e «0,00 €» su ogni riga smentirebbe il prezzo. */
  mostraImporti?: boolean;
  mostraScontiRiga?: boolean;
  /** Keep the last chapter with the following economic summary, not on an empty page. */
  spazioDopo?: number;
}) {
  const testa = { fontFamily: tema.caratteri.forte, fontSize: sobrio ? 7 : 7.5, color: sobrio ? tema.grigio : tema.grigioChiaro, letterSpacing: sobrio ? 0.4 : 0.9 } as const;
  const cella = { fontFamily: tema.caratteri.testo, fontSize: sobrio ? 8.5 : 10, color: tema.inchiostro } as const;
  const rientro = sobrio ? 0 : 28;
  const riga = (v: DocEdileCapitolo["voci"][number]) => (
    <View key={v.id} wrap={false} style={{ flexDirection: "row", paddingVertical: sobrio ? 3.5 : 6, borderTopWidth: sobrio ? 0.4 : 0.6, borderTopColor: tema.filetto }}>
      <View style={{ flex: 1, paddingLeft: rientro, paddingRight: 8, ...(v.foto ? { flexDirection: "row" as const } : {}) }}>
        {/* Un prodotto scelto dal listino porta la sua foto e la sua descrizione; le altre righe restano com'erano. */}
        {v.foto ? (
          <Image
            src={v.foto}
            style={{ width: FOTO_VOCE, height: FOTO_VOCE, marginRight: STACCO_FOTO_VOCE, objectFit: "contain", borderWidth: 0.6, borderColor: tema.filetto, borderRadius: 3 }}
          />
        ) : null}
        <View style={v.foto ? { flex: 1 } : undefined}>
          <Text style={[cella, { lineHeight: 1.35 }]}>{v.descrizione}</Text>
          {mostraScontiRiga && mostraPrezzi && mostraImporti && (v.scontoPct ?? 0) > 0 ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9, color: tema.grigio, marginTop: 2 }}>{`Sconto riga: ${quantita(v.scontoPct!)}%`}</Text> : null}
          {v.dettaglio ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9, color: tema.grigio, marginTop: 2, lineHeight: 1.4 }}>{v.dettaglio}</Text> : null}
          {v.fonte ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8, color: tema.grigioChiaro, marginTop: 1.5 }}>{`Fonte: ${v.fonte}`}</Text> : null}
        </View>
      </View>
      {mostraQta ? <Text style={[cella, { width: 40, textAlign: "center", color: tema.grigio }]}>{v.unitaMisura ?? ""}</Text> : null}
      {mostraQta ? <Text style={[cella, { width: 44, textAlign: "right" }]}>{v.quantita===null ? v.progressione_dati?.basePrezzo==="corpo" ? "—" : "Da definire" : quantita(v.quantita)}</Text> : null}
      {mostraPrezzi ? <Text style={[cella, { width: 66, textAlign: "right", color: tema.grigio }]}>{v.prezzoUnitario===null ? "Da definire" : formatCurrency(v.prezzoUnitario)}</Text> : null}
      {mostraImporti ? <Text style={[cella, { width: 74, textAlign: "right", fontFamily: tema.caratteri.forte }]}>{v.progressione_dati?.trattamento==="omaggio"?"Omaggio":v.progressione_dati?.trattamento==="compreso"?"Compreso":v.importo===null?"Da definire":formatCurrency(v.importo)}</Text> : null}
      {mostraMargine ? <Text style={[cella, { width: 58, textAlign: "right", color: "#15803D" }]}>{v.margineEur != null ? formatCurrency(v.margineEur) : "—"}</Text> : null}
    </View>
  );
  return (
    <View minPresenceAhead={spazioDopo} style={{ marginBottom: sobrio ? 8 : 16 }}>
      {/* Il titolo deve viaggiare con la prima voce: una soglia fissa non basta con descrizioni lunghe. */}
      <View wrap={false}>
        {senzaFascia ? null : sobrio ? (
          <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 3, backgroundColor: tema.cartaCalda, paddingHorizontal: 4 }}>
            <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8.5, color: tema.inchiostro, flex: 1 }}>{cap.nome}</Text>
            {mostraSubtotali ? <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8.5, color: tema.inchiostro }}>{formatCurrency(cap.subtotale)}</Text> : null}
          </View>
        ) : (
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingBottom: 6, borderBottomWidth: 1.2, borderBottomColor: tema.fondoSecondario }}>
          <View style={{ flexDirection: "row", alignItems: "flex-end", flex: 1 }}>
            <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 17, color: tema.inchiostroSecondario, width: 28, lineHeight: 1 }}>{dueCifre(indice)}</Text>
            <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 11.5, color: tema.inchiostro, flex: 1 }}>{cap.nome}</Text>
          </View>
          {mostraSubtotali ? <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 11, color: tema.inchiostro }}>{formatCurrency(cap.subtotale)}</Text> : null}
        </View>
        )}
        <View style={{ flexDirection: "row", paddingTop: sobrio ? 4 : 6, paddingBottom: sobrio ? 3 : 4 }}>
          <Text style={[testa, { flex: 1, paddingLeft: rientro }]}>{sobrio ? "DESCRIZIONE" : "LAVORAZIONE"}</Text>
          {mostraQta ? <Text style={[testa, { width: 40, textAlign: "center" }]}>U.M.</Text> : null}
          {mostraQta ? <Text style={[testa, { width: 44, textAlign: "right" }]}>Q.TÀ</Text> : null}
          {mostraPrezzi ? <Text style={[testa, { width: 66, textAlign: "right" }]}>PREZZO</Text> : null}
          {mostraImporti ? <Text style={[testa, { width: 74, textAlign: "right" }]}>IMPORTO</Text> : null}
          {mostraMargine ? <Text style={[testa, { width: 58, textAlign: "right" }]}>MARGINE</Text> : null}
        </View>
        {cap.voci[0] ? riga(cap.voci[0]) : null}
      </View>
      {cap.voci.slice(1).map(riga)}
    </View>
  );
}

/**
 * Un indirizzo email è una parola sola: se è lungo non va a capo e sborda dal
 * riquadro. Lo si spezza prima della chiocciola, dove si legge ancora bene.
 */
function emailACapo(email: string | null): string | null {
  if (!email || email.length <= 30 || !email.includes("@")) return email;
  const [nome, dominio] = email.split("@");
  return `${nome}\n@${dominio}`;
}

/** Una riga da firmare: filetto e, sotto, che cosa ci va scritto. */
function LineaFirma({ tema, etichetta, chi, larghezza, altezza = 34, timbro }: {
  tema: TemaDocumento; etichetta: string; chi?: string; larghezza?: number; altezza?: number;
  /** Il timbro dell'impresa: poggia sulla riga, nello spazio della firma, e può salire di 14 punti. */
  timbro?: string | null;
}) {
  return (
    <View style={{ width: larghezza, flex: larghezza ? undefined : 1 }}>
      <View style={{ height: altezza }}>
        {timbro ? <Image src={timbro} style={{ position: "absolute", left: 0, bottom: 2, width: 110, height: altezza + 14, objectFit: "contain", objectPositionX: 0, objectPositionY: "100%" }} /> : null}
      </View>
      <View style={{ borderTopWidth: 0.7, borderTopColor: tema.inchiostro, paddingTop: 4 }}>
        <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8, color: tema.grigio, letterSpacing: 0.9 }}>{etichetta}</Text>
        {chi ? <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8.5, color: tema.inchiostro, marginTop: 2, maxLines: 1, textOverflow: "ellipsis" }}>{chi}</Text> : null}
      </View>
    </View>
  );
}

/** Le voci del riepilogo che il cliente firma: etichetta a sinistra, valore a destra. */
function RigaRiepilogo({ tema, etichetta, valore, forte = false }: {
  tema: TemaDocumento; etichetta: string; valore: string; forte?: boolean;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", paddingVertical: 5, borderBottomWidth: 0.5, borderBottomColor: tema.filetto }}>
      <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8.5, color: tema.grigio, letterSpacing: 0.8, width: 118, paddingTop: 2 }}>{etichetta.toUpperCase()}</Text>
      <Text style={{ fontFamily: forte ? tema.caratteri.forte : tema.caratteri.testo, fontSize: forte ? 13 : 9.5, color: tema.inchiostro, flex: 1, lineHeight: 1.4 }}>{valore}</Text>
    </View>
  );
}

// ─── Copertina ───────────────────────────────────────────────────────────────
export type DatiCopertinaDocumento = Pick<DocEdileDati, "cliente" | "cantiere" | "codice" | "tipoIntervento" | "localita" | "stile" | "dataDocumento"> & {
  modello: Pick<DocEdileDati["modello"], "copertina">;
  azienda: Pick<DocEdileDati["azienda"], "nome" | "logoUrl" | "logoChiaroUrl" | "companyId"> & { indirizzo?: string | null };
  modulo: Pick<DocEdileDati["modulo"], "titoloCopertina" | "sottotitoloCopertina">;
};

/** Shared composition: the same cover is used by the edile and serramenti PDFs. */
export function CopertinaDocumento({ tema, dati, bookmark, data, nota, avviso, colori }: {
  tema: TemaDocumento;
  dati: DatiCopertinaDocumento;
  bookmark?: string;
  data?: string;
  nota?: string;
  avviso?: string;
  colori?: { occhiello?: string; titolo?: string; sottotitolo?: string };
}) {
  const veste = personalizzazioneDocumento(dati.azienda.companyId);
  // I colori della copertina propri dell'azienda (Renova) vincono su quelli del modello, testi compresi.
  const c = veste.copertina ? { ...dati.modello.copertina, coloreFondo: veste.copertina.fondo, coloreTesto: veste.copertina.testo } : dati.modello.copertina;
  const coloriTesti = veste.copertina
    ? { titolo: veste.copertina.titolo, occhiello: veste.copertina.occhiello, sottotitolo: veste.copertina.sottotitolo }
    : colori;
  const coloriScelti = coloriCopertina(tema, { fondo: c.coloreFondo, testo: c.coloreTesto });
  const { fondo, testo } = coloriScelti;
  // L'evidenza si calcola per i fondi scuri: su quello chiaro dell'azienda vale il suo occhiello.
  const evidenza = veste.copertina?.occhiello ?? coloriScelti.evidenza;
  const opacita = c.opacitaVelo ?? 0.6;
  const inTinta = copertinaInTinta(c.opacitaVelo);
  // In tinta la foto prende il colore dell'azienda (pieno, come una stampa a due colori) e
  // il testo poggia sulla sua versione scura; a colori il velo è nero, quanto basta per leggere.
  const coloreVelo = inTinta ? (c.coloreFondo ? fondo : tema.fondo) : "#000000";
  const coloreAppoggio = inTinta ? fondo : "#000000";
  const titolo = c.titolo || dati.modulo.titoloCopertina;
  const sottotitolo = c.sottotitolo || [dati.tipoIntervento, dati.localita].filter(Boolean).join(" · ") || dati.modulo.sottotitoloCopertina;
  // Il documento sobrio non ripete sotto il titolo lo stesso titolo (il preventivo classico li prende dallo stesso campo).
  const sottotitoloDaStampare = dati.stile === "sobrio" && sottotitolo.replace(/\*/g, "").trim() === titolo.replace(/\*/g, "").trim() ? "" : sottotitolo;
  const occhiello = c.occhiello || "Piano dei lavori";
  const corpoTitolo = Math.max(26, Math.min(54, c.corpoTitolo ?? 42));
  const corpoOcchiello = Math.max(7, Math.min(12, c.corpoOcchiello ?? 8.5));
  const corpoSottotitolo = Math.max(10, Math.min(16, c.corpoSottotitolo ?? 12.5));
  // Il logo scelto per la copertina vince; poi, su fondo scuro, il logo chiaro del kit del marchio.
  const logo = veste.logoCopertinaUrl || c.logoUrl || (testo === "#FFFFFF" ? dati.azienda.logoChiaroUrl : null) || dati.azienda.logoUrl;
  const altezzaLogo = Math.min(160, (veste.logoCopertinaAltezza ?? 50) * c.scalaLogo);
  // Un logo scuro su un fondo scuro non si legge: se non c'è quello chiaro, gli si mette sotto un fondo bianco.
  const logoSuBianco = veste.logoCopertinaAltezza != null && testo === "#FFFFFF" && !c.logoUrl && !dati.azienda.logoChiaroUrl;
  const larghezzaLogo = Math.min(LARGHEZZA - MARGINE * 2 - (logoSuBianco ? 12 : 0), (veste.logoCopertinaLarghezzaMax ?? 190) * c.scalaLogo);
  const centro = c.allineamento === "center";
  const giustificaLogo = c.posizioneLogo === "top_right" ? "flex-end" : c.posizioneLogo === "top_center" ? "center" : "flex-start";
  const giustificaTesto = c.verticale === "top" ? "flex-start" : c.verticale === "center" ? "center" : "flex-end";
  // Il velo (quanto colore sulla foto) lo sceglie l'azienda. La leggibilità no: dietro
  // al testo c'è sempre un fondo che sfuma, qualunque foto e qualunque opacità.
  const [inAlto, inBasso] = c.verticale === "top" ? [1, 0.55] : [0.55, 1];

  const scheda: Array<{ etichetta: string; valore: string }> = [
    { etichetta: "Preparato per", valore: dati.cliente },
    { etichetta: "Cantiere", valore: dati.cantiere || "—" },
    { etichetta: "Riferimento", valore: dati.codice ?? "—" },
    // `data=""` è chiesto apposta: la copia «senza data» (per ora solo dai Serramenti) non stampa la casella.
    ...(data === "" ? [] : [{ etichetta: "Data", valore: data ?? dati.dataDocumento ?? oggi() }]),
  ];

  return (
    <Page id={edileSectionDestination("cover")} bookmark={bookmark} size="A4" style={{ backgroundColor: fondo, fontFamily: tema.caratteri.testo }}>
      {c.immagineUrl ? (
        <Image src={c.immagineUrl} style={{ position: "absolute", top: 0, left: 0, width: LARGHEZZA, height: ALTEZZA, objectFit: "cover" }} />
      ) : null}
      <View style={{ position: "absolute", top: 0, left: 0, width: LARGHEZZA, height: ALTEZZA }}>
        <Svg width={LARGHEZZA} height={ALTEZZA} viewBox={`0 0 ${LARGHEZZA} ${ALTEZZA}`}>
          <Defs>
            <LinearGradient id="velo-verticale" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={coloreVelo} stopOpacity={opacita * inAlto} />
              <Stop offset="0.5" stopColor={coloreVelo} stopOpacity={opacita * 0.75} />
              <Stop offset="1" stopColor={coloreVelo} stopOpacity={opacita * inBasso} />
            </LinearGradient>
            <LinearGradient id="fondo-testo-basso" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0.4" stopColor={coloreAppoggio} stopOpacity={0} />
              <Stop offset="0.7" stopColor={coloreAppoggio} stopOpacity={0.8} />
              <Stop offset="1" stopColor={coloreAppoggio} stopOpacity={0.96} />
            </LinearGradient>
            <LinearGradient id="fondo-testo-alto" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={coloreAppoggio} stopOpacity={0.96} />
              <Stop offset="0.34" stopColor={coloreAppoggio} stopOpacity={0.78} />
              <Stop offset="0.62" stopColor={coloreAppoggio} stopOpacity={0} />
            </LinearGradient>
            <LinearGradient id="velo-diagonale" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={coloreVelo} stopOpacity={opacita * 0.4} />
              <Stop offset="1" stopColor={coloreVelo} stopOpacity={Math.min(1, opacita * 1.1)} />
            </LinearGradient>
            <RadialGradient id="velo-vignetta" cx="0.5" cy="0.45" r="0.8" fx="0.5" fy="0.45">
              <Stop offset="0" stopColor={coloreVelo} stopOpacity={opacita * 0.35} />
              <Stop offset="0.7" stopColor={coloreVelo} stopOpacity={opacita * 0.8} />
              <Stop offset="1" stopColor={coloreVelo} stopOpacity={Math.min(1, opacita * 1.15)} />
            </RadialGradient>
            <LinearGradient id="fondo-pieno" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={tema.fondo} stopOpacity={0.55} />
              <Stop offset="1" stopColor="#000000" stopOpacity={0.28} />
            </LinearGradient>
          </Defs>
          {c.immagineUrl ? (
            <G>
              <Rect
                x={0} y={0} width={LARGHEZZA} height={ALTEZZA}
                fill={c.stileVelo === "flat" ? coloreVelo : c.stileVelo === "gradient_diag" ? "url(#velo-diagonale)" : c.stileVelo === "vignette" ? "url(#velo-vignetta)" : "url(#velo-verticale)"}
                opacity={c.stileVelo === "flat" ? opacita : 1}
              />
              {c.verticale === "center" ? (
                <Rect x={0} y={0} width={LARGHEZZA} height={ALTEZZA} fill={coloreAppoggio} opacity={0.45} />
              ) : (
                <Rect x={0} y={0} width={LARGHEZZA} height={ALTEZZA} fill={c.verticale === "top" ? "url(#fondo-testo-alto)" : "url(#fondo-testo-basso)"} />
              )}
              {/* la scheda in fondo alla pagina ha sempre il suo appoggio */}
              {c.mostraScheda && c.verticale !== "bottom" ? (
                <Rect x={0} y={0} width={LARGHEZZA} height={ALTEZZA} fill="url(#fondo-testo-basso)" opacity={0.8} />
              ) : null}
            </G>
          ) : (
            <Rect x={0} y={0} width={LARGHEZZA} height={ALTEZZA} fill="url(#fondo-pieno)" />
          )}
        </Svg>
      </View>
      {!c.immagineUrl ? (
        <View style={{ position: "absolute", top: 0, left: 0 }}><TavolaDiProgetto colore={testo} conSegni={c.mostraDecorazione && c.decorazione !== "none"} /></View>
      ) : null}
      {c.immagineUrl && c.mostraDecorazione && c.decorazione !== "none" ? (
        <View style={{ position: "absolute", top: 40, right: 40 }}><Decorazione colore={testo} stile={c.decorazione} /></View>
      ) : null}

      <View style={{ position: "absolute", top: 0, left: 0, width: LARGHEZZA, height: ALTEZZA, paddingHorizontal: MARGINE, paddingTop: 46, paddingBottom: 44 }}>
        <View style={{ height: Math.max(62, altezzaLogo) + (veste.logoCopertinaAltezza != null ? 28 : 0), flexDirection: "row", justifyContent: giustificaLogo, alignItems: "flex-start" }}>
          {c.posizioneLogo === "hidden" ? null : logo ? (
            <View>
              {logoSuBianco
                ? <View style={{ backgroundColor: "#FFFFFF", padding: 6 }}><Image src={logo} style={{ height: altezzaLogo, maxWidth: larghezzaLogo, objectFit: "contain" }} /></View>
                : <Image src={logo} style={{ height: altezzaLogo, maxWidth: larghezzaLogo, objectFit: "contain" }} />}
              {dati.azienda.indirizzo ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8, color: testo, marginTop: 5 }}>{dati.azienda.indirizzo}</Text> : null}
            </View>
          ) : (
            <View>
              <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 13, color: testo, letterSpacing: 2.2 }}>{dati.azienda.nome.toUpperCase()}</Text>
              <View style={{ marginTop: 7, width: 40 }}><BarraSegmenti colore={evidenza} larghezza={40} spessore={2} /></View>
            </View>
          )}
        </View>

        <View style={{ flex: 1, justifyContent: giustificaTesto, alignItems: centro ? "center" : "flex-start", paddingTop: 30, paddingBottom: 34 }}>
          <Text style={{ fontFamily: tema.caratteri.forte, fontSize: corpoOcchiello, color: coloriTesti?.occhiello || evidenza, letterSpacing: 2.4, marginBottom: 14, textAlign: c.allineamento }}>{occhiello.toUpperCase()}</Text>
          <View style={{ maxWidth: 480 }}>
            <TitoloAccento tema={tema} testo={titolo} corpo={corpoTitolo} colore={coloriTesti?.titolo || testo} coloreAccento={evidenza} allineamento={c.allineamento} interlinea={1.2} />
          </View>
          <Text style={{ fontFamily: tema.caratteri.testo, fontSize: corpoSottotitolo, color: coloriTesti?.sottotitolo || testo, opacity: 0.86, marginTop: 14, lineHeight: 1.4, maxWidth: 400, textAlign: c.allineamento }}>{sottotitoloDaStampare}</Text>
          {avviso ? <Text style={{ fontSize: 10, color: testo, lineHeight: 1.4, marginTop: 16, maxWidth: 400 }}>{avviso}</Text> : null}
        </View>

        {c.mostraScheda ? (
          <View>
            <BarraSegmenti colore={testo} larghezza={UTILE} spessore={2} />
            <View style={{ flexDirection: "row", marginTop: 14 }}>
              {scheda.map((s, i) => (
                <View key={i} style={{ flex: i === 1 ? 1.5 : 1, paddingRight: 12 }}>
                  <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 7.5, color: evidenza, letterSpacing: 1.4, marginBottom: 4 }}>{s.etichetta.toUpperCase()}</Text>
                  <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10, color: testo, lineHeight: 1.3 }}>{s.valore}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
        {nota ? <Text style={{ fontSize: 8.5, color: testo, opacity: 0.8, lineHeight: 1.4, marginTop: 12 }}>{nota}</Text> : null}
      </View>
    </Page>
  );
}

const Copertina = CopertinaDocumento;

// ─── Il documento ────────────────────────────────────────────────────────────
/**
 * Una o due foto del blocco; sotto, la nota quando sono foto di serie. Con
 * `altezza` (il blocco ha una pagina sua) le foto sono alte quanto serve a
 * riempire la pagina. Non con flexGrow: accanto a un elemento che si allarga il
 * motore misura il titolo su una riga sola, e il sommario ci finisce sopra.
 */
function FotoBlocco({ tema, foto, nota, altezza }: { tema: TemaDocumento; foto: DocEdileFotoBlocco[]; nota: string | null; altezza?: number }) {
  if (!foto.length) return null;
  const due = foto.length > 1;
  const larga = (UTILE - 10) / 2;
  return (
    <View wrap={false} style={{ marginBottom: 16 }}>
      <View style={{ flexDirection: "row" }}>
        {foto.slice(0, 2).map((f, i) => (
          <Image key={i} src={f.src} style={{ width: due ? larga : UTILE, height: altezza ?? (due ? 156 : 236), objectFit: "cover", marginLeft: i === 0 ? 0 : 10 }} />
        ))}
      </View>
      {nota && foto.some((f) => f.diSerie) ? (
        <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8, color: tema.grigioChiaro, marginTop: 5 }}>{nota}</Text>
      ) : null}
    </View>
  );
}

/**
 * L'altezza delle foto di un blocco che ha una pagina sua: la pagina utile (649
 * punti) meno titolo, sommario, voci e nota, misurati coi caratteri veri
 * (misuraTesto), con un margine di sicurezza. Fino al 22/09/2026 si contavano i
 * caratteri, per eccesso: le foto uscivano più basse del posto che avevano.
 */
function altezzaFotoPiena(tema: TemaDocumento, blocco: DocEdileBlocco, conEscluse = false): number {
  const altezza = 649 - altezzaTestoBlocco(tema, blocco, conEscluse) - 16 - 16 - SICUREZZA_RIEMPIMENTO;
  return Math.max(150, Math.min(430, Math.floor(altezza)));
}

/** Titolo, sommario, voci e nota di un blocco, senza la foto: ricalca Capitolo e VociBlocco. */
function altezzaTestoBlocco(tema: TemaDocumento, blocco: DocEdileBlocco, conEscluse = false): number {
  const capitolo = stimaTesta(tema, blocco.titolo, blocco.intro);
  const altezzaVoci = (elenco: DocEdileBlocco["voci"]) => {
    const colonne = elenco.some((v) => v.testo) ? 2 : 3;
    // Il cerchio dell'icona (22) e lo stacco (8) tolgono 30 punti al testo.
    const larga = (UTILE - 14 * (colonne - 1)) / colonne - 30;
    let totale = 0;
    for (let i = 0; i < elenco.length; i += colonne) {
      const riga = elenco.slice(i, i + colonne);
      const alta = Math.max(22, ...riga.map((v) => (v.testo ? 1 : 5)
        + altezzaTesto(v.titolo, larga, fam(tema.caratteri.forte), 10, 1.3)
        + (v.testo ? 2 + altezzaTesto(v.testo, larga, fam(tema.caratteri.testo), 9.5, 1.45) : 0)));
      totale += alta + (colonne === 2 ? 12 : 9);
    }
    return totale;
  };
  // «Cosa è compreso»: due titolini (compreso, non compreso) e le escluse.
  const voci = (conEscluse ? STIMA_TITOLINO : 0) + altezzaVoci(blocco.voci)
    + (conEscluse && blocco.escluse.length > 0 ? 10 + STIMA_TITOLINO + altezzaVoci(blocco.escluse) : 0);
  // La nota «Immagini indicative» esce sotto le foto: senza foto non c'è.
  const nota = blocco.nota && blocco.foto.length > 0 ? 5 + 8 * 1.2 : 0;
  return capitolo + voci + nota;
}

/** Le voci di un blocco: icona in un cerchio di tinta, titolo, spiegazione. */
function VociBlocco({ tema, voci, variante="classico", attenuate = false, colonne: scelte, larghezzaTotale = UTILE }: {
  variante?:VistaDati["vista"]; tema: TemaDocumento; voci: DocEdileBlocco["voci"]; attenuate?: boolean;
  /** Accanto a una tavola le voci stanno in una colonna sola, larga `larghezzaTotale`. */
  colonne?: 1 | 2 | 3; larghezzaTotale?: number;
}) {
  // Con una spiegazione le voci stanno su due colonne; solo titoli, su tre.
  const colonne = scelte ?? (voci.some((x) => x.testo) ? 2 : 3);
  const righe: DocEdileBlocco["voci"][] = [];
  for (let i = 0; i < voci.length; i += colonne) righe.push(voci.slice(i, i + colonne));
  const spazio = 14;
  const larghezza = (larghezzaTotale - spazio * (colonne - 1)) / colonne;
  return (
    <View>
      {righe.map((riga, r) => (
        <View key={r} wrap={false} style={{ flexDirection: "row", marginBottom: colonne === 3 ? 9 : 12 }}>
          {riga.map((x, i) => (
            <View key={i} style={{ width: larghezza, marginLeft: i === 0 ? 0 : spazio, flexDirection: "row" }}>
              {variante==="cantiere"||variante==="architettura"?(
                <Text style={{ width:30,fontFamily:variante==="architettura"?"Times-Italic":tema.caratteri.forte,fontSize:variante==="architettura"?17:12,color:tema.inchiostroSecondario }}>{dueCifre(r*colonne+i+1)}</Text>
              ):variante==="interni"||variante==="esterni"?(
                <View style={{width:30}}><View style={{width:variante==="interni"?19:4,height:variante==="interni"?3:21,marginTop:5,backgroundColor:tema.fondo}}/></View>
              ):(              <View style={{ width: 22, height: 22, borderRadius: variante==="prodotto"?2:11, backgroundColor: attenuate ? tema.cartaCalda : tema.tinta, alignItems: "center", justifyContent: "center", marginRight: 8 }}>
                {x.icona ? <IconaPdf nome={x.icona} colore={attenuate ? tema.grigio : tema.inchiostroSecondario} lato={11} /> : null}
              </View>
)}
              <View style={{ flex: 1, paddingTop: x.testo ? 1 : 5 }}>
                <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10, color: attenuate ? tema.grigio : tema.inchiostro, lineHeight: 1.3 }}>{x.titolo}</Text>
                {x.testo ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9.5, color: tema.grigio, marginTop: 2, lineHeight: 1.45 }}>{x.testo}</Text> : null}
              </View>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

// ─── La tavola: una foto sola e verticale, intera, con le voci accanto ───────
// Le tavole del pacchetto bento (22/09/2026) hanno le scritte dentro: ritagliate
// per stare nella fascia delle foto perdevano i titoli. Si mostrano intere, grandi
// quanto la pagina permette, con le voci del blocco in una colonna al loro fianco.
const STACCO_TAVOLA = 16;
const COLONNA_VOCI_MINIMA = 100;

/** La tavola del blocco, se il blocco ha una foto sola e verticale (la proporzione, larghezza/altezza). */
function tavolaDelBlocco(blocco: DocEdileBlocco): number | null {
  return blocco.foto.length === 1 ? eTavola(blocco.foto[0].src) : null;
}

/** Quanto sono alte le voci nella colonna accanto alla tavola (ricalca VociColonna). */
function altezzaVociInColonna(tema: TemaDocumento, voci: DocEdileBlocco["voci"], larga: number): number {
  return voci.reduce((t, v) => t + 12
    + Math.max(16, altezzaTesto(v.titolo, larga - 22, fam(tema.caratteri.forte), 10, 1.3))
    + (v.testo ? 3 + altezzaTesto(v.testo, larga, fam(tema.caratteri.testo), 9.5, 1.45) : 0), 0);
}

/**
 * La tavola più larga che sta nella pagina sotto il titolo: la riga (la tavola e la
 * colonna delle voci accanto, la più alta delle due) non deve superare lo spazio
 * che resta. Con poche voci la tavola prende quasi tutta la larghezza; con tante si
 * stringe, e la colonna si allarga.
 */
function misuraTavola(tema: TemaDocumento, blocco: DocEdileBlocco, proporzione: number, riserva=0) {
  const nota = blocco.nota && blocco.foto.some((f) => f.diSerie) ? 5 + 8 * 1.2 : 0;
  const disponibile = ALTEZZA_UTILE - riserva - stimaTesta(tema, blocco.titolo, blocco.intro) - nota - SICUREZZA_RIEMPIMENTO;
  const massima = Math.floor(Math.min(disponibile * proporzione, UTILE - STACCO_TAVOLA - COLONNA_VOCI_MINIMA));
  let larghezza = massima;
  while (larghezza > 220 && Math.max(larghezza / proporzione, altezzaVociInColonna(tema, blocco.voci, UTILE - STACCO_TAVOLA - larghezza)) > disponibile) {
    larghezza -= 5;
  }
  return { larghezza, altezza: Math.floor(larghezza / proporzione), colonna: UTILE - STACCO_TAVOLA - larghezza };
}

/** Le voci accanto alla tavola: l'icona piccola accanto al titolo, la spiegazione sotto, a tutta colonna. */
function VociColonna({ tema, voci }: { tema: TemaDocumento; voci: DocEdileBlocco["voci"] }) {
  return (
    <View>
      {voci.map((x, i) => (
        <View key={i} wrap={false} style={{ marginBottom: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
            <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: tema.tinta, alignItems: "center", justifyContent: "center", marginRight: 6 }}>
              {x.icona ? <IconaPdf nome={x.icona} colore={tema.inchiostroSecondario} lato={9} /> : null}
            </View>
            <Text style={{ flex: 1, fontFamily: tema.caratteri.forte, fontSize: 10, color: tema.inchiostro, lineHeight: 1.3, paddingTop: 1.5 }}>{x.titolo}</Text>
          </View>
          {x.testo ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9.5, color: tema.grigio, marginTop: 3, lineHeight: 1.45 }}>{x.testo}</Text> : null}
        </View>
      ))}
    </View>
  );
}

function TavolaBlocco({
  tema,
  blocco,
  proporzione,
  studio,
}: {
  studio?: VistaDati | null;
  tema: TemaDocumento;
  blocco: DocEdileBlocco;
  proporzione: number;
}) {
  const campioni = studio?.vista === "interni" ? studio.campioni.filter((x) => x.nome.trim()) : [];
  const inversa = studio?.vista === "architettura" || studio?.vista === "tecnico";
  const { larghezza, altezza, colonna } = misuraTavola(tema, blocco, proporzione, campioni.length ? 82 : 0);
  return (
    <>
      <Campioni tema={tema} campioni={campioni} />
      <View
        wrap={false}
        style={{ flexDirection: inversa ? "row-reverse" : "row", justifyContent: "space-between", alignItems: "flex-start" }}
      >
        <View style={{ width: larghezza }}>
          <Image src={blocco.foto[0].src} style={{ width: larghezza, height: altezza, objectFit: "contain" }} />
          {blocco.nota && blocco.foto[0].diSerie ? (
            <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8, color: tema.grigioChiaro, marginTop: 5 }}>
              {blocco.nota}
            </Text>
          ) : null}
        </View>
        <View style={{ width: colonna, paddingTop: 2 }}>
          <VociColonna tema={tema} voci={blocco.voci} />
        </View>
      </View>
    </>
  );
}

/** Un blocco della libreria come capitolo del documento (con `riempi`, su una pagina sua). */
type VistaDati = NonNullable<DocEdileDati["vistaStudio"]>;
// Il contenuto rimane quello dell'impresa. Ogni composizione utilizza lo spazio
// riservato al blocco originale e conserva le foto e le relative didascalie.
function Campioni({ tema, campioni }: { tema: TemaDocumento; campioni: VistaDati["campioni"] }) {
  if (!campioni.length) return null;
  return (
    <View wrap={false} style={{ marginBottom: 12 }}>
      <Text style={{ fontSize: 8, letterSpacing: 1, color: tema.grigio, fontFamily: tema.caratteri.forte, marginBottom: 5 }}>
        FINITURE · COLORI INDICATIVI
      </Text>
      <View style={{ flexDirection: "row" }}>
        {campioni.map((c, k) => (
          <View key={k} style={{ flex: 1, marginRight: k === campioni.length - 1 ? 0 : 10 }}>
            <View style={{ height: 20, backgroundColor: c.colore, borderWidth: 0.5, borderColor: tema.filetto }} />
            <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 9, marginTop: 4, color: tema.inchiostro }}>{c.nome}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function DettagliSettore({
  tema,
  blocco,
  studio,
  altezza,
  dati,
}: {
  tema: TemaDocumento;
  blocco: DocEdileBlocco;
  studio: VistaDati;
  altezza: number;
  dati: DocEdileDati;
}) {
  const { vista } = studio;
  const campioni = vista === "interni" ? studio.campioni.filter((x) => x.nome.trim()) : [];
  const { voci } = blocco;
  const impianto =
    vista === "energia"
      ? dati.scheda
          .filter(
            (x) =>
              x.valore &&
              x.valore.length <= 22 &&
              x.etichetta.length <= 22 &&
              ["Superficie", "Generatore", "Terminali", "Tipologia di impianto", "Unità interne"].includes(x.etichetta),
          )
          .slice(0, 3)
      : [];
  const tecnico = vista === "tecnico" || vista === "essenziale";
  const sintetico = vista === "essenziale";
  const inversa = tecnico || vista === "cantiere";
  const spazioExtra = campioni.length ? 82 : impianto.length ? 72 : 0;
  const compatibile = voci.length <= 6 && voci.every((x) => x.titolo.length <= 54 && x.testo.length <= 145);
  const riduzione = spazioExtra + (tecnico ? 10 * voci.length : 0);
  if ((vista === "prodotto" || vista === "architettura") && blocco.foto.length === 1 && voci.length > 0) {
    const colonna = vista === "prodotto" ? 225 : 192;
    const larghezza = UTILE - colonna - STACCO_TAVOLA;
    const h = Math.floor(altezza + altezzaTestoBlocco(tema, blocco) - stimaTesta(tema, blocco.titolo, blocco.intro) - 28);
    if (h >= 190 && altezzaVociInColonna(tema, voci, colonna) <= h) {
      const elenco = (
        <View style={{ width: colonna }}>
          <VociColonna tema={tema} voci={voci} />
        </View>
      );
      return (
        <View wrap={false} style={{ flexDirection: "row", justifyContent: "space-between" }}>
          {vista === "architettura" && elenco}
          <View style={{ width: larghezza }}>
            <Image
              src={blocco.foto[0].src}
              style={{ width: larghezza, height: h, objectFit: blocco.foto[0].diSerie ? "cover" : "contain" }}
            />
            {blocco.nota && blocco.foto[0].diSerie ? (
              <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8, color: tema.grigio, marginTop: 5 }}>
                {blocco.nota}
              </Text>
            ) : null}
          </View>
          {vista === "prodotto" && elenco}
        </View>
      );
    }
  }
  const foto = <FotoBlocco tema={tema} foto={blocco.foto} nota={blocco.nota} altezza={Math.max(92, altezza - riduzione)} />;
  const griglia =
    tecnico && compatibile ? (
      <View style={{ marginBottom: 12 }}>
        {voci.map((v, i) => (
          <View
            key={i}
            wrap={false}
            style={{
              flexDirection: "row",
              backgroundColor: i % 2 ? tema.tinta : tema.bianco,
              paddingVertical: 6,
              borderBottomWidth: 0.6,
              borderBottomColor: tema.filetto,
            }}
          >
            {!sintetico && (
              <Text style={{ width: 32, fontSize: 9, color: tema.inchiostroSecondario, fontFamily: tema.caratteri.forte }}>
                {dueCifre(i + 1)}
              </Text>
            )}
            <Text
              style={{ width: 146, fontFamily: tema.caratteri.forte, fontSize: 10, lineHeight: 1.25, color: tema.inchiostro }}
            >
              {v.titolo}
            </Text>
            <Text style={{ flex: 1, fontSize: 9.5, lineHeight: 1.3, fontFamily: tema.caratteri.testo, color: tema.grigio }}>
              {v.testo}
            </Text>
          </View>
        ))}
      </View>
    ) : (
      <VociBlocco tema={tema} voci={voci} variante={vista} />
    );
  return (
    <>
      {impianto.length > 0 && (
        <View wrap={false} style={{ flexDirection: "row", marginBottom: 12 }}>
          {impianto.map((d, k) => (
            <View
              key={k}
              style={{ flex: 1, marginRight: k === impianto.length - 1 ? 0 : 6, padding: 10, backgroundColor: tema.fondo }}
            >
              <Text style={{ fontSize: 8, color: tema.bianco, fontFamily: tema.caratteri.testo }}>{d.etichetta}</Text>
              <Text style={{ fontSize: 12, marginTop: 4, fontFamily: tema.caratteri.forte, color: tema.bianco }}>{d.valore}</Text>
            </View>
          ))}
        </View>
      )}
      {inversa ? griglia : foto}
      <Campioni tema={tema} campioni={campioni} />
      {inversa ? foto : griglia}
    </>
  );
}

function CapitoloBlocco({
  tema,
  numero,
  chiave,
  blocco,
  riempi = false,
  altezzaFoto,
  dati,
}: {
  dati: DocEdileDati;
  tema: TemaDocumento;
  numero: number;
  chiave: ChiaveBlocco;
  blocco: DocEdileBlocco;
  riempi?: boolean;
  /** Sulla pagina divisa con un capitolo corto (vedi `sulBlocco`): la foto prende quello che resta. */
  altezzaFoto?: number;
}) {
  if (chiave === "compreso") {
    // Tutto insieme: segue il capitolo prima se ci sta, altrimenti va intero alla
    // pagina dopo. Diviso, il titolo restava da solo in fondo alla pagina del computo.
    // Con una foto (dal 22/09/2026 di serie per bagni e ristrutturazione) ha una
    // pagina sua, e la foto la riempie.
    return (
      <View wrap={false}>
        <Capitolo
          sectionKey={chiave}
          tema={tema}
          numero={numero}
          occhiello={blocco.occhiello}
          titolo={blocco.titolo}
          sommario={blocco.intro}
        />
        {riempi ? (
          <FotoBlocco
            tema={tema}
            foto={blocco.foto}
            nota={blocco.nota}
            altezza={altezzaFoto ?? altezzaFotoPiena(tema, blocco, true)}
          />
        ) : null}
        <TitolinoSezione tema={tema} testo="Compreso nel prezzo" />
        <VociBlocco tema={tema} voci={blocco.voci} />
        {blocco.escluse.length > 0 ? (
          <View style={{ marginTop: 10 }}>
            <TitolinoSezione tema={tema} testo="Non compreso" />
            <VociBlocco tema={tema} voci={blocco.escluse} attenuate />
          </View>
        ) : null}
      </View>
    );
  }
  const tavola = riempi ? tavolaDelBlocco(blocco) : null;
  const studio =
    dati.stile !== "sobrio" && chiave === "comeFunziona" && dati.vistaStudio?.vista !== "classico" ? dati.vistaStudio : null;
  return (
    <View>
      <Capitolo
        sectionKey={chiave}
        tema={tema}
        numero={numero}
        occhiello={blocco.occhiello}
        titolo={blocco.titolo}
        sommario={blocco.intro}
      />
      {studio && tavola == null ? (
        <DettagliSettore
          tema={tema}
          blocco={blocco}
          studio={studio}
          dati={dati}
          altezza={altezzaFoto ?? altezzaFotoPiena(tema, blocco)}
        />
      ) : tavola != null ? (
        <TavolaBlocco tema={tema} blocco={blocco} proporzione={tavola} studio={studio} />
      ) : (
        <>
          <FotoBlocco
            tema={tema}
            foto={blocco.foto}
            nota={blocco.nota}
            altezza={riempi ? (altezzaFoto ?? altezzaFotoPiena(tema, blocco)) : undefined}
          />
          <VociBlocco tema={tema} voci={blocco.voci} />
        </>
      )}
    </View>
  );
}

export function DocumentoEdilePDF({ dati }: { dati: DocEdileDati }) {
  const { modulo, totali, capitoli, opzioniComputo: oc } = dati;
  const sintetica = dati.stile !== "sobrio" && dati.vistaStudio?.presentazione === "rapida";
  const blocchiRapidi = { ...dati.modello.blocchi };
  if (sintetica) {
    for (const { chiave } of BLOCCHI) {
      const b = blocchiRapidi[chiave];
      // Le foto caricate, i disegni esplicativi e i blocchi di sole immagini rimangono.
      if (b.voci.length && chiave !== "comeFunziona" && !tavolaDelBlocco(b)) {
        blocchiRapidi[chiave] = { ...b, foto: b.foto.filter(f => !f.diSerie) };
      }
    }
  }
  const modello = sintetica ? { ...dati.modello, blocchi: blocchiRapidi } : dati.modello;
  const baseCapitoli = capitoli.reduce((somma,c) => somma + c.subtotale,0);
  const conQuote = dati.stile !== "sobrio" && dati.vistaStudio && dati.vistaStudio.vista !== "classico"
    && oc.mostraPrezzi && baseCapitoli > 0 && capitoli.every(c=>c.subtotale>=0)
    && Math.abs(baseCapitoli - (totali.mostraSconti === false ? totali.imponibile : totali.imponibileLordo)) < 0.03;
  // Le clausole che questo PDF fa approvare a parte: chi lo manda in firma le passa alla pagina di firma,
  // così il cliente approva le stesse (31/10/2026). Le condizioni si stampano solo fuori dalla bozza locale.
  segnaClausoleDelDocumento(clausoleStampateEdile(dati));
  const tema = creaTema({
    // Il secondario fa filetti, numeri, occhielli e totali; quale vale lo decide `secondarioDelDocumento`.
    primario: modello.colorePrimario, secondario: modello.coloreSecondario, accento: modello.coloreAccento,
    tipografia: modello.tipografia,
  });

  // L'ordine e la visibilità scelti dall'azienda (completati con quelli di serie).
  const ordine = ordineEffettivo(modello.ordineCapitoli, modello.pagineLibere);
  // L'anteprima delle condizioni stampa solo quelle: niente copertina, capitoli o chiusura.
  // Il documento sobrio del preventivo classico (07/11/2026): vedi `stile` in documentoEdileTipi.
  const sobrio = dati.stile === "sobrio";
  const visibile = (k: string) => !dati.bozzaLocale?.soloConfigurazione && ordine.some((v) => v.chiave === k && v.visibile);

  const haChiSiamo = modello.mostraChiSiamo && Boolean(modello.chiSiamoHtml);
  const haUsp = modello.usp.length > 0;
  const votiOnline = dati.azienda.votiOnline;
  const haRecensioni = modello.testimonianze.length > 0 || votiOnline.length > 0;
  const haLavori = modello.galleriaLavori.length > 0 && visibile("lavori");
  const haProgetto = (modello.esigenze.length > 0 || modello.soluzione.length > 0) && visibile("progetto");
  const haPercorso = modello.mostraPercorso && modello.percorso.length > 0;
  // La prima foto del progetto apre il capitolo «Il progetto»; le altre hanno il loro capitolo.
  const fotoApertura = haProgetto ? dati.fotoProgetto[0] ?? null : null;
  const fotoCapitolo = fotoApertura ? dati.fotoProgetto.slice(1) : dati.fotoProgetto;
  const haFoto = fotoCapitolo.length > 0;
  // Se le fasi sono già nel percorso, ripeterle senza una durata non aggiunge informazioni.
  const tempiRipetuti = modello.mostraPercorso && visibile("percorso")
    && modello.cronoprogramma.length === modello.percorso.length
    && modello.cronoprogramma.every((f, i) => f.durata === "Da concordare"
      && f.fase === modello.percorso[i].titolo && f.descrizione === modello.percorso[i].descrizione);
  const haTempi = modello.mostraCronoprogramma && modello.cronoprogramma.length > 0 && !tempiRipetuti;
  // Garanzie e domande sono due capitoli dal 22/09/2026: le domande stanno in fondo,
  // subito prima dei prossimi passi. L'interruttore del modello vale per entrambi.
  const haGaranzie = modello.mostraGaranzie && modello.garanzie.length > 0;
  const haDomande = modello.mostraGaranzie && modello.faq.length > 0;
  // Occhiello, titolo e introduzione delle pagine che raccontano l'azienda: di serie,
  // o riscritti dall'azienda nell'editor (vedi _shared/testatePagine.ts).
  const testata = (pagina: PaginaConTestata) => ({ ...modello.testate[pagina], titolo: modello.testate[pagina].titolo ?? "" });
  const [tLavori, tRecensioni, tGaranzie, tDomande] = [testata("lavori"), testata("recensioni"), testata("garanzie"), testata("domande")];
  const sommarioRecensioni = tRecensioni.intro ?? (votiOnline.length > 0 && modello.testimonianze.length > 0
    ? "Il nostro voto sulle piattaforme di recensioni e le parole di chi ha già lavorato con noi."
    : votiOnline.length > 0
      ? "Il nostro voto sulle piattaforme di recensioni: le recensioni si leggono tutte sulle nostre schede."
      : "Le parole di chi ha già lavorato con noi.");
  const colonneUsp: 2 | 3 = modello.usp.length % 3 === 0 || modello.usp.length > 4 ? 3 : 2;
  const colonneGaranzie: 2 | 3 = modello.garanzie.length === 2 || modello.garanzie.length === 4 ? 2 : 3;

  // Un capitolo esce se ha qualcosa da dire e se l'azienda non l'ha nascosto.
  const presente: Record<string, boolean> = {
    chiSiamo: haChiSiamo || haUsp,
    progetto: haProgetto,
    percorso: haPercorso,
    lavori: haLavori,
    recensioni: haRecensioni,
    foto: haFoto,
    // «Voce per voce» senza voci: a corpo il capitolo era una riga su una pagina
    // bianca. Il totale sta già nell'investimento.
    piano: oc.livello !== "corpo",
    investimento: true,
    garanzie: haGaranzie,
    tempi: haTempi,
    domande: haDomande,
    // I blocchi escono se hanno qualcosa: le voci (o le foto) del settore o dell'azienda.
    ...Object.fromEntries(BLOCCHI.map(({ chiave }) => [chiave, modello.blocchi[chiave].voci.length > 0 || modello.blocchi[chiave].foto.length > 0])),
  };
  const libere = new Map(modello.pagineLibere.map((pl) => [chiaveLibera(pl.id), pl]));
  const tecniche = new Map((dati.sezioniTecniche ?? []).map(s => [s.id, s]));
  const capitoliVisibili = dati.bozzaLocale?.soloConfigurazione ? [] : ordine.filter((v) => v.chiave !== "apertura" && v.visibile && (libere.has(v.chiave) || presente[v.chiave]));
  const tutteSezioni = [...capitoliVisibili, ...[...tecniche.keys()].map(chiave => ({ chiave, visibile: true }))];
  const posizioni = new Map((dati.ordineDocumento ?? []).map((chiave, i) => [chiave, i]));
  const sequenza = tutteSezioni.sort((a, b) => (posizioni.get(a.chiave) ?? posizioni.size) - (posizioni.get(b.chiave) ?? posizioni.size));
  // I numeri seguono i capitoli che escono davvero, nell'ordine scelto: nessun salto da 02 a 05.
  const numeroDi = new Map(sequenza.map((v, i) => [v.chiave, i + 1]));
  const numeroPassi = sequenza.length + 1;
  const TITOLI: Record<string, string> = {
    chiSiamo: "Chi siamo", progetto: "Il progetto", percorso: "Come lavoriamo", lavori: tLavori.occhiello,
    foto: "Foto e render", piano: modulo.titoloComputo.replace(/\*/g, ""), investimento: "Il tuo investimento",
    garanzie: tGaranzie.occhiello, tempi: "I tempi", recensioni: tRecensioni.occhiello, domande: tDomande.occhiello,
    ...Object.fromEntries(BLOCCHI.map((b) => [b.chiave, b.etichetta])),
    protezione: dati.settoreIntervento ? "Organizzazione e accessi" : dati.impiantoSportivo ? "Organizzazione e sicurezza" : "Protezione degli ambienti",
  };
  const sommario: Array<{ numero: number; titolo: string }> = [
    ...sequenza.map((v) => ({
      numero: numeroDi.get(v.chiave) ?? 0,
      titolo: libere.get(v.chiave)?.titolo.replace(/\*/g, "") || tecniche.get(v.chiave)?.titolo || TITOLI[v.chiave] || "",
    })),
    { numero: numeroPassi, titolo: "I prossimi passi" },
  ];
  // I capitoli che seguono il precedente sulla stessa pagina, interi, se c'è posto:
  // hanno un'altezza limitata (i blocchi, i passi, un cronoprogramma corto). Gli
  // altri (computo, progetto, gallerie, prezzo…) cominciano un foglio nuovo.
  const scorreIntero = (chiave: string): boolean =>
    ["comeFunziona", "percorso", "protezione", "controlli", "compreso", "documenti", "diario", "garanzie"].includes(chiave)
    // Il prezzo sotto la tabella, intero (preventivo classico, 07/11/2026): se non ci sta, va alla pagina dopo.
    || (chiave === "investimento" && (dati.prezzoSottoLaTabella === true || sobrio))
    // Le recensioni intere solo se stanno in una pagina: tante testimonianze si spezzano a righe.
    || (chiave === "recensioni" && (stimaCapitolo("recensioni") ?? ALTEZZA_UTILE) <= ALTEZZA_UTILE - 40)
    || (chiave === "tempi" && modello.cronoprogramma.length <= 8)
    // «Il progetto» senza foto sono due elenchi: segue il capitolo prima, se ci sta
    // intero. Da solo lasciava mezza pagina bianca.
    || (chiave === "progetto" && !fotoApertura && (stimaCapitolo("progetto") ?? ALTEZZA_UTILE) <= ALTEZZA_UTILE - 40);

  // Una foto non si ripete: quelle di riempimento e quella dei prossimi passi
  // escono solo se non sono già nel documento (foto del progetto, lavori, chi
  // siamo, blocchi). Le foto arrivano già convertite: la stessa immagine ha lo
  // stesso indirizzo. Prima, con le foto di serie, la stessa immagine poteva
  // uscire tre volte (il progetto, il diario, i prossimi passi).
  const fotoUsate = new Set<string>([
    ...dati.fotoProgetto.map((f) => f.url),
    ...(haLavori ? modello.galleriaLavori.map((f) => f.url) : []),
    ...(haChiSiamo && modello.chiSiamoFotoUrl ? [modello.chiSiamoFotoUrl] : []),
    ...sequenza.flatMap((v) => {
      const b = BLOCCHI.find((x) => x.chiave === v.chiave);
      return b ? modello.blocchi[b.chiave].foto.map((f) => f.src) : [];
    }),
  ]);
  const rapida = sintetica;
  const fotoChiusura = modello.fotoChiusura && !(rapida && modello.fotoChiusura.diSerie)
    && !fotoUsate.has(modello.fotoChiusura.src) ? modello.fotoChiusura : null;
  if (fotoChiusura) fotoUsate.add(fotoChiusura.src);

  // I segmenti: un blocco con le foto ha una pagina sua, il resto scorre. Le sezioni
  // del dettaglio hanno la pagina sua solo con la foto: dal 27/10/2026 l'avevano
  // tutte, e «Erogazione del contributo» (quattro righe) occupava un foglio intero.
  const conPaginaPropria = (chiave: string) => {
    const tecnica = tecniche.get(chiave);
    if (tecnica) return Boolean(tecnica.immagine);
    const b = BLOCCHI.find((x) => x.chiave === chiave);
    return Boolean(b && modello.blocchi[b.chiave].foto.length > 0);
  };
  const segmenti: Array<{ propria: boolean; chiavi: string[]; altezzaFoto?: number }> = [];
  for (const v of sequenza) {
    const ultimo = segmenti[segmenti.length - 1];
    if (conPaginaPropria(v.chiave)) segmenti.push({ propria: true, chiavi: [v.chiave] });
    else if (ultimo && !ultimo.propria) ultimo.chiavi.push(v.chiave);
    else segmenti.push({ propria: false, chiavi: [v.chiave] });
  }


  // I prossimi passi: la foto del lavoro finito, i passi, i contatti (o la firma).
  // La foto è alta 330 punti sulla pagina sua; meno, quando i passi salgono sull'ultima
  // pagina dei capitoli (vedi `fotoChiusuraInCoda`).
  const sommarioChiusura = fraseValiditaChiusura(modello.testoValidita, modello.giorniValidita);
  const passiChiusura = dati.bozzaLocale ? [
    { titolo: "Verifica della bozza", descrizione: "Confermare misure, lavorazioni, prezzi, imposte e fattibilità prima di preparare un’offerta definitiva." },
    { titolo: "Nessun invio eseguito", descrizione: "Documento generato soltanto in locale. Non contiene accettazione o firma e non certifica i dati tecnici." },
  ] : dati.passiChiusura?.length ? dati.passiChiusura : [
    { titolo: "Conferma", descrizione: "Controlla le voci e il totale. Per accettare, segui le modalità indicate nella proposta." },
    { titolo: "Programmazione", descrizione: "Segnalaci eventuali vincoli di orario o di accesso prima di fissare la data." },
  ];
  // `inCoda`: dopo l'ultimo capitolo, sulla stessa pagina. Lo stacco sta sopra i passi e
  // non sotto il capitolo: react-pdf conta il margine di sotto nella presenza di un
  // capitolo, e un capitolo che ci stava a filo, col margine, saltava intero alla pagina dopo.
  const chiusura = (altezzaFoto: number | null, inCoda = false) => (
    <View wrap={false} style={inCoda ? { marginTop: STACCO } : undefined}>
      <Capitolo sectionKey="chiusura" tema={tema} numero={numeroPassi} occhiello="I prossimi passi" titolo={dati.bozzaLocale ? 'Da *verificare* insieme.' : dati.titoloChiusura || 'Come *procedere*'} sommario={sommarioChiusura} />
      {!dati.bozzaLocale && dati.firmaOnlineUrl ? <Link src={dati.firmaOnlineUrl} style={{ fontSize: 10, color: tema.inchiostroSecondario, marginBottom: 12 }}>Apri la proposta e firma online</Link> : null}
      {fotoChiusura && altezzaFoto ? (
        <Image src={fotoChiusura.src} style={{ width: UTILE, height: altezzaFoto, objectFit: "cover", marginBottom: 18 }} />
      ) : null}
      <Passi tema={tema} voci={passiChiusura} />
      <View wrap={false} style={{ flexDirection: "row", width: UTILE, marginTop: 10 }}>
        <View style={{ width: (UTILE - 12) / 2.25, backgroundColor: tema.cartaCalda, padding: 14, marginRight: 12 }}>
          <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8, color: tema.inchiostroSecondario, letterSpacing: 1.4, marginBottom: 7 }}>I NOSTRI CONTATTI</Text>
          <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10.5, color: tema.inchiostro, marginBottom: 4 }}>{dati.azienda.nome}</Text>
          {[dati.azienda.telefono, emailACapo(dati.azienda.email), dati.azienda.indirizzo].filter(Boolean).map((r, i) => (
            <Text key={i} style={{ fontFamily: tema.caratteri.testo, fontSize: 10, color: tema.grigio, lineHeight: 1.5 }}>{r}</Text>
          ))}
        </View>
        {/* Senza condizioni non c'è la pagina della firma: allora si firma qui.
            Con le condizioni, la firma sta lì e due riquadri sarebbero uno di troppo. */}
        {dati.bozzaLocale ? <View style={{ flex: 1, backgroundColor: tema.cartaCalda, padding: 14 }}><Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10, color: tema.inchiostro }}>BOZZA LOCALE - NON SOTTOSCRIVIBILE</Text><Text style={{ fontSize: 9, color: tema.grigio, marginTop: 8 }}>Prezzi e dati richiedono verifica. Nessuna accettazione, emissione o trasmissione eseguita.</Text></View> : modello.condizioniLegali.length > 0 ? (
          <View style={{ width: (UTILE - 12) * 1.25 / 2.25, backgroundColor: tema.cartaCalda, padding: 14, justifyContent: "center" }}>
            <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8, color: tema.inchiostroSecondario, letterSpacing: 1.4, marginBottom: 6 }}>LA FIRMA</Text>
            <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 10, color: tema.grigio, lineHeight: 1.5 }}>
              Le condizioni generali e la pagina da firmare sono in fondo a questo documento.
            </Text>
          </View>
        ) : (
        <View style={{ width: (UTILE - 12) * 1.25 / 2.25, borderWidth: 0.8, borderColor: tema.inchiostro, padding: 14 }}>
          <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8, color: tema.inchiostro, letterSpacing: 1.4 }}>PER ACCETTAZIONE</Text>
          <View style={{ flexDirection: "row", marginTop: 44 }}>
            <View style={{ width: 86, borderTopWidth: 0.6, borderTopColor: tema.grigioChiaro, paddingTop: 4, marginRight: 14 }}>
              <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8, color: tema.grigioChiaro, letterSpacing: 0.8 }}>DATA</Text>
            </View>
            <View style={{ flex: 1, borderTopWidth: 0.6, borderTopColor: tema.grigioChiaro, paddingTop: 4 }}>
              <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8, color: tema.grigioChiaro, letterSpacing: 0.8 }}>FIRMA DEL CLIENTE</Text>
            </View>
          </View>
        </View>
        )}
      </View>
    </View>
  );

  // Il piano in numeri: fatti contabili del documento, niente che suoni da promessa.
  const giorniFasi = modello.cronoprogramma.map((f) => giorniDellaDurata(f.durata));
  const durataGiorni = haTempi && giorniFasi.every((g) => g != null) ? (giorniFasi as number[]).reduce((a, b) => a + b, 0) : 0;
  const nVoci = capitoli.reduce((a, c) => a + c.voci.length, 0);
  const inNumeri: Array<{ numero: string; etichetta: string }> = [
    ...(oc.livello !== "corpo" && capitoli.length > 0 ? [{ numero: String(capitoli.length), etichetta: capitoli.length === 1 ? "capitolo di lavoro" : "capitoli di lavoro" }] : []),
    ...(oc.livello === "dettagliato" && nVoci > 0 ? [{ numero: String(nVoci), etichetta: nVoci === 1 ? "lavorazione descritta" : "lavorazioni descritte, una per una" }] : []),
    ...(durataGiorni >= 7 ? [{ numero: String(Math.round(durataGiorni / 7)), etichetta: "settimane di cantiere, stimate" }] : []),
    ...(modello.giorniValidita && modello.giorniValidita > 0 ? [{ numero: String(modello.giorniValidita), etichetta: "giorni di validità dell'offerta" }] : []),
  ];

  // Il numero di rate lo sceglie il preventivo; il TAN è quello del modello, o della finanziaria scelta.
  const promo = dati.mostraFinanziamento ? promoDelPreventivo(modello.finanziamentoPromo, dati.finanziamentoRate, dati.finanziamentoScelta) : null;
  const rata = promo ? rataDelPreventivoPdf(totali.totale, promo, dati.finanziamentoScelta) : 0;
  // Col prezzo scritto a mano le righe possono essere a 0 €: il totale delle
  // lavorazioni è il prezzo scritto, e gli importi di righe e capitoli non si mostrano.
  const prezzoManuale = totali.prezzoManuale === true;
  const importoLordo = prezzoManuale
    ? Number(totali.imponibileLordo) || 0
    : capitoli.filter(c => !c.fuoriTotale).reduce((s, c) => s + (Number(c.subtotale) || 0), 0);
  const corpoTesto = { fontFamily: tema.caratteri.testo, fontSize: 10, color: tema.inchiostro, lineHeight: 1.55 } as const;
  // paddingBottom: il piè di pagina può arrivare a cinque righe (nome, recapiti, dati
  // fiscali, testo libero, versione). Sotto i 90 punti il testo gli finiva sopra.
  // Col logo grande la pagina scende quanto sale il fondo: l'altezza utile resta ALTEZZA_UTILE, e con lei tutte le
  // misure a mano dei capitoli. Il fondo non scende mai sotto quello che chiede il piè proprio (margineInferiorePiede).
  const vesteTestata = personalizzazioneDocumento(dati.azienda.companyId);
  const spostamento = vesteTestata.logoAltezza && dati.azienda.logoUrl ? SPOSTAMENTO_TESTATA_GRANDE : 0;
  const pagina = { paddingTop: 96 + spostamento, paddingBottom: margineInferiorePiede(dati.azienda.companyId, 96 - spostamento), paddingHorizontal: MARGINE, fontFamily: tema.caratteri.testo, backgroundColor: tema.carta } as const;
  const cornice = (<>{dati.filigrana ? <Text fixed style={{ position: "absolute", top: 380, left: MARGINE, width: UTILE, textAlign: "center", fontSize: 48, color: tema.grigioChiaro, opacity: 0.12, transform: "rotate(-35deg)" }}>{dati.filigrana}</Text> : null}<Intestazione tema={tema} dati={dati} /><PieDiPagina tema={tema} dati={dati} /></>);

  // Il foglio delle condizioni e della firma: niente intestazione (né logo, né «Piano dei lavori»), in fondo i dati societari.
  const paginaFoglio = { ...pagina, paddingTop: 48, paddingBottom: margineInferiorePiede(dati.azienda.companyId, 72) } as const;
  const corniceFoglio = (<>{dati.filigrana ? <Text fixed style={{ position: "absolute", top: 380, left: MARGINE, width: UTILE, textAlign: "center", fontSize: 48, color: tema.grigioChiaro, opacity: 0.12, transform: "rotate(-35deg)" }}>{dati.filigrana}</Text> : null}<PieSocietario righe={dati.azienda.righeSocietarie ?? []} font={tema.caratteri.testo} margine={MARGINE} companyId={dati.azienda.companyId} /></>);

  // Dopo il capitolo precedente, sulla stessa pagina: quelli di altezza limitata
  // (se ci stanno interi) e il piano dei lavori, che si spezza da sé. Il computo
  // cominciava sempre su un foglio nuovo, e sotto le foto del progetto restava
  // mezza pagina bianca.
  const seguePrecedente = (chiave: string) => scorreIntero(chiave) || chiave === "piano" || chiave === "domande"
    || (tecniche.has(chiave) && !tecniche.get(chiave)!.immagine);

  // Quanto occupa un capitolo che non si spezza (null: non si sa, o si spezza).
  const stimaGalleria = (foto: DocEdileFoto[]) => {
    if (!foto.length) return 0;
    const didascalia = (f: DocEdileFoto) => (f.didascalia || f.luogo ? 5 + 9 * 1.2 : 0);
    let h = 246 + didascalia(foto[0]) + 14;
    for (let i = 1; i < foto.length; i += 2) h += 150 + Math.max(...foto.slice(i, i + 2).map(didascalia)) + 14;
    return h;
  };
  // Le tabelle lunghe (più di dieci righe, come i dodici mesi) un po' più strette.
  const passoRigheTecniche = (tecnica: NonNullable<DocEdileDati["sezioniTecniche"]>[number]) => ((tecnica.righe?.length ?? 0) > 10 ? 6 : 9);
  // Quanto è alta una sezione del dettaglio senza la foto: intestazione, testo,
  // grafico (GraficoPreventivo: 18 + altezza + 12 e la legenda), righe e nota.
  const stimaTecnica = (tecnica: NonNullable<DocEdileDati["sezioniTecniche"]>[number], senzaGrafico = false): number => {
    const testo = fam(tema.caratteri.testo);
    let alta = 8 * 1.2 + 8 + righeDiTesto(senzaAsterischi(tecnica.titolo), UTILE - 64, fam(tema.caratteri.titolo), 23) * 23 * 1.2;
    if (tecnica.testo) alta += 14 + tecnica.testo.split(/\n+/).filter(Boolean).reduce((somma, t) => somma + altezzaTesto(t, UTILE, testo, 10, 1.55) + 7, 0);
    if (tecnica.grafico && !senzaGrafico) alta += 18 + altezzaGraficoTecnica(tecnica) + 12 + (tecnica.grafico.serie?.length ?? 0) * (8 * 1.2 + 3);
    for (const riga of tecnica.righe ?? []) {
      alta += 2 * passoRigheTecniche(tecnica) + 0.5 + Math.max(
        altezzaTesto(String(riga.etichetta ?? ""), UTILE * 0.48 - 12, testo, 10, 1.55),
        altezzaTesto(String(riga.valore ?? ""), UTILE * 0.52, fam(tema.caratteri.forte), 10, 1.55),
      );
    }
    if (tecnica.nota) alta += 10 + altezzaTesto(tecnica.nota, UTILE, testo, 9, 1.55);
    return alta;
  };
  // Il grafico di una sezione: 180 punti, meno (non sotto i 110) quando la sezione con
  // le sue righe altrimenti non sta su un foglio. «Energia mese per mese» (grafico e
  // dodici mesi) mandava i due ultimi mesi da soli sul foglio dopo.
  const altezzaGraficoTecnica = (tecnica: NonNullable<DocEdileDati["sezioniTecniche"]>[number]): number => {
    const legenda = (tecnica.grafico?.serie?.length ?? 0) * (8 * 1.2 + 3);
    return Math.max(110, Math.min(180, Math.floor(ALTEZZA_UTILE - stimaTecnica(tecnica, true) - 18 - 12 - legenda - MARGINE_PREVISIONE)));
  };
  // La foto di una sezione sta sul foglio con le sue righe: alta 280 punti se c'è
  // posto, più bassa (non sotto i 120) quando le righe sono tante. Alta fissa, con
  // molte righe, spingeva le ultime due o tre da sole sul foglio dopo.
  const altezzaFotoTecnica = (tecnica: NonNullable<DocEdileDati["sezioniTecniche"]>[number]): number =>
    Math.max(120, Math.min(280, Math.floor(ALTEZZA_UTILE - stimaTecnica(tecnica) - 18 - MARGINE_PREVISIONE)));
  const stimaCapitolo = (chiave: string): number | null => {
    // Una sezione del dettaglio senza foto (quella ha la pagina sua): vedi stimaTecnica.
    const tecnica = tecniche.get(chiave);
    if (tecnica) return tecnica.immagine ? null : stimaTecnica(tecnica);
    let h: number | null;
    switch (chiave) {
      case "chiSiamo": {
        const conFoto = Boolean(modello.chiSiamoFotoUrl);
        const testo = haChiSiamo
          ? Math.max(stimaTestoRicco(tema, modello.chiSiamoHtml, UTILE - (conFoto ? 210 + 18 : 60), 10, 1.55), conFoto ? 236 : 0) + 22
          : 0;
        const usp = haUsp ? STIMA_TITOLINO + stimaSchede(tema, modello.usp, colonneUsp) + 12 : 0;
        h = stimaTesta(tema, "La nostra impresa") + testo + usp;
        break;
      }
      case "progetto": {
        const due = modello.esigenze.length > 0 && modello.soluzione.length > 0;
        const larga = (due ? (UTILE - 24) / 2 : UTILE) - 26;
        const colonna = (voci: DocEdileVoceElenco[]) => (voci.length ? STIMA_TITOLINO + voci.reduce((t, v) => t + 14.6
          + altezzaTesto(senzaNumeroDavanti(v.titolo), larga, fam(tema.caratteri.forte), 10, 1.3)
          + (v.descrizione ? 2 + altezzaTesto(v.descrizione, larga, fam(tema.caratteri.testo), 9.5, 1.45) : 0), 0) : 0);
        h = stimaTesta(tema, "Le tue richieste, in ordine.")
          + (fotoApertura ? 230 + 18 + (fotoApertura.didascalia ? 5 + 9 * 1.2 : 0) : 0)
          + Math.max(colonna(modello.esigenze), colonna(modello.soluzione)) + 26;
        break;
      }
      case "percorso": h = stimaTesta(tema, "Le fasi previste") + stimaPassi(tema, modello.percorso); break;
      case "lavori": h = stimaTesta(tema, tLavori.titolo, tLavori.intro) + stimaGalleria(modello.galleriaLavori); break;
      case "recensioni":
        h = stimaTesta(tema, tRecensioni.titolo, sommarioRecensioni)
          + stimaVotiOnline(votiOnline) + stimaParoleDeiClienti(tema, modello.testimonianze, UTILE);
        break;
      case "foto": h = stimaTesta(tema, "Il tuo progetto, da vedere.", "Lo stato di oggi e come diventerà.") + stimaGalleria(fotoCapitolo); break;
      case "garanzie": h = stimaTesta(tema, tGaranzie.titolo, tGaranzie.intro) + stimaSchedeGaranzie(tema, modello.garanzie, colonneGaranzie, UTILE); break;
      case "tempi": h = modello.cronoprogramma.length > 8 ? null : stimaTesta(tema, "Fasi e tempistiche") + stimaTempi(tema, modello.cronoprogramma) + 30; break;
      case "investimento": {
        const tabella = oc.livello !== "corpo" && capitoli.length > 1 && !prezzoManuale
          ? 12 + 7.5 * 1.2 + capitoli.length * ((capitoli.length > 6 ? 10 : 16) + 10 * 1.2) + 14
          : 0;
        const totaliH = (totali.scontoPct > 0 ? 4 : 2) * (10 + 10 * 1.2 + 0.6);
        const pagamentoH = dati.pianoPagamento
          ? STIMA_TITOLINO + dati.pianoPagamento.righe.length * 16 + (dati.pianoPagamento.note ? 16 : 0)
          : modello.pagamentoHtml ? STIMA_TITOLINO + stimaTestoRicco(tema, modello.pagamentoHtml, UTILE - 250 - 28 - 12, 9, 1.45) : 0;
        const banda = 16 + 44 + 32 * 1.2;
        const finanziamento = promo && rata > 0 ? 14 + 22 + 10 * 1.2 + 2 + altezzaTesto("Simulazione indicativa in 120 rate mensili (TAN 9,9%), soggetta ad approvazione della finanziaria.", UTILE - 28 - 130, "Helvetica", 9, 1.4) : 0;
        const detrazione = totali.detrazionePct > 0 ? 14 + 22 + Math.max(8 * 1.2 + 4 + 17 * 1.2 + 1 + 8.5 * 1.2, altezzaTesto("Importo indicativo, calcolato sull'imponibile e ripartito come prevede la normativa. L'effettiva detraibilità dipende dai requisiti del tuo intervento e va verificata con il tuo consulente fiscale.", UTILE - 28 - 150, "Helvetica", 9, 1.45)) : 0;
        const margine = modello.mostraMargine ? 14 + 20 + 8.5 * 1.2 + 4 + 10 * 1.2 : 0;
        h = stimaTesta(tema, "Il tuo investimento.", "Un prezzo chiaro: quanto costa e che cosa comprende, senza giri di parole.")
          + tabella + Math.max(totaliH, pagamentoH) + banda + finanziamento + detrazione + margine;
        break;
      }
      default: {
        // Un blocco della libreria senza foto (con le foto ha una pagina sua).
        const b = BLOCCHI.find((x) => x.chiave === chiave);
        h = b && modello.blocchi[b.chiave].foto.length === 0 ? altezzaTestoBlocco(tema, modello.blocchi[b.chiave], b.chiave === "compreso") : null;
      }
    }
    // Più alto di una pagina: si spezza, e dopo non si sa più dove si è.
    return h != null && h <= ALTEZZA_UTILE ? h : null;
  };

  // Il piano dei lavori si spezza da sé: per sapere dove finisce se ne rifà
  // l'impaginazione riga per riga, come il motore. Le righe non si spezzano, il
  // titolo di ogni capitolo vuole sotto almeno 50 punti, quello del piano 130.
  // Restituisce quanto è pieno l'ultimo foglio, e se il titolo è passato a un foglio nuovo.
  const testaPiano = stimaTesta(tema, "Che cosa faremo, voce per voce.", "Le lavorazioni previste, raccolte per capitolo.");
  const codaDelPiano = (inizio: number): { coda: number; aCapo: boolean } => {
    let usato = inizio;
    let aCapo = false;
    const metti = (h: number, sotto = 0) => {
      if (usato > 0 && usato + h + sotto > ALTEZZA_UTILE) usato = 0;
      usato += h;
    };
    if (inizio > 0 && inizio + testaPiano + 130 > ALTEZZA_UTILE) { usato = 0; aCapo = true; }
    usato += testaPiano;
    if (oc.livello === "corpo") metti(6 + 11.5 * 1.2 + 1.2);
    else if (oc.livello === "sintetico") capitoli.forEach(() => metti(18 + 17 + 0.6));
    else {
      const larga = UTILE - 28 - 8 - (oc.mostraQta ? 84 : 0) - (oc.mostraPrezzi && !prezzoManuale ? 66 : 0) - (!prezzoManuale ? 74 : 0) - (modello.mostraMargine ? 58 : 0);
      for (const cap of capitoli) {
        metti(6 + 17 + 1.2 + 6 + 7.5 * 1.2 + 4, 50);
        for (const v of cap.voci) {
          // La miniatura toglie larghezza al testo e dà un'altezza minima alla riga; la descrizione del prodotto ne aggiunge.
          const toltaDallaFoto = v.foto ? FOTO_VOCE + STACCO_FOTO_VOCE : 0;
          const dettaglio = v.dettaglio ? 2 + altezzaTesto(v.dettaglio, larga - toltaDallaFoto, fam(tema.caratteri.testo), 9, 1.4) : 0;
          const testo = altezzaTesto(v.descrizione, larga - 3 - toltaDallaFoto, fam(tema.caratteri.testo), 10, 1.35) + dettaglio + (v.fonte ? 1.5 + 8 * 1.2 : 0);
          metti(12.6 + Math.max(10 * 1.2, v.foto ? FOTO_VOCE : 0, testo));
        }
        usato = Math.min(ALTEZZA_UTILE, usato + 16);
      }
    }
    metti(6 + 10 + 14 * 1.2);
    return { coda: usato, aCapo };
  };

  // Le domande si spezzano una per volta, come le righe del piano; il titolo resta
  // con la prima.
  const testaDomande = stimaTesta(tema, tDomande.titolo, tDomande.intro);
  const alteDomande = altezzeDomande(tema, modello.faq, UTILE);
  const altezzaDomandeIntere = testaDomande + alteDomande.reduce((sum, height) => sum + height, 0);
  // A short FAQ belongs on one readable page. Do not leave its final answers
  // alone on the next sheet just because a timeline preceded the chapter.
  // Row estimates already include padding and borders. Keep the standard
  // prediction margin: an additional 50pt reserve split fitting FAQs (Sanitari).
  // Longer chapters still wrap freely, one complete question at a time.
  const domandeIntere = altezzaDomandeIntere < ALTEZZA_UTILE - MARGINE_PREVISIONE;
  const codaDelleDomande = (inizio: number): { coda: number; aCapo: boolean } => {
    const alte = alteDomande;
    if (domandeIntere) {
      const aCapo = inizio > 0 && inizio + altezzaDomandeIntere > ALTEZZA_UTILE;
      return { coda: (aCapo ? 0 : inizio) + altezzaDomandeIntere, aCapo };
    }
    let usato = inizio;
    let aCapo = false;
    if (inizio > 0 && inizio + testaDomande + (alte[0] ?? 0) > ALTEZZA_UTILE) { usato = 0; aCapo = true; }
    usato += testaDomande + (alte[0] ?? 0);
    for (const h of alte.slice(1)) {
      if (usato + h > ALTEZZA_UTILE) usato = 0;
      usato += h;
    }
    return { coda: usato, aCapo };
  };
  const codaSpezzata: Record<string, (inizio: number) => { coda: number; aCapo: boolean }> = {
    piano: codaDelPiano, domande: codaDelleDomande,
  };

  // Le pagine che resterebbero mezze bianche: in fondo, una foto che le riempie.
  // Si ripercorre ogni foglio che scorre come lo impagina il motore (un capitolo
  // che segue il precedente sta sulla stessa pagina se ci sta intero, gli altri
  // cominciano una pagina nuova) e, dove l'ultimo capitolo di una pagina lascia
  // almeno una foto di bianco, la foto di quel capitolo la riempie. Chi viene dopo
  // comincia comunque una pagina nuova.
  const riempimento = new Map<string, number>();
  // I capitoli che cominciano una pagina nuova per scelta (vedi MARGINE_PREVISIONE).
  const aCapo = new Set<string>();
  // L'ultima pagina di ogni foglio che scorre: da quale capitolo comincia e quanto è
  // piena (null: non si sa). Serve a portare un capitolo corto sulla pagina del blocco dopo.
  const ultimaPagina = new Map<number, { da: number; usato: number | null; incerto: boolean; bilico: number | null }>();
  for (const [s, segmento] of segmenti.entries()) {
    if (segmento.propria) continue;
    let usato: number | null = null;
    let ultimo: string | null = null;
    let da = 0;
    // Un capitolo che si spezza e che, senza il margine della previsione, starebbe
    // tutto sulla pagina: dove finisce lo decide il motore, non la stima. Per la foto
    // che riempie vale allora la pagina più piena delle due.
    let incerto = false;
    let usatoPerFoto: number | null = null;
    // L'ultimo capitolo in bilico (lo decide il motore): se sta da solo, è alto così.
    let bilico: number | null = null;
    const chiudi = () => {
      const foto = ultimo ? modello.fotoRiempimento[ultimo] : null;
      if (!sobrio && foto?.diSerie && (rapida ||
        (ultimo==="percorso" && dati.vistaStudio && dati.vistaStudio.vista!=="classico"))) return;
      if (usato == null || usatoPerFoto == null || !ultimo || !foto || fotoUsate.has(foto.src)) return;
      const altezza = Math.min(380, Math.floor(ALTEZZA_UTILE - usatoPerFoto - CORNICE_RIEMPIMENTO - SICUREZZA_RIEMPIMENTO));
      if (altezza >= RIEMPIMENTO_MINIMO) {
        riempimento.set(ultimo, altezza);
        fotoUsate.add(foto.src);
      }
    };
    segmento.chiavi.forEach((chiave, i) => {
      const spezzata = codaSpezzata[chiave];
      if (spezzata) {
        // Comincia sotto il capitolo prima se il titolo ci sta con margine, altrimenti su un foglio nuovo.
        const sotto = i > 0 && usato != null && (usato as number) + STACCO + MARGINE_PREVISIONE < ALTEZZA_UTILE;
        const inizio = sotto ? (usato as number) + STACCO + MARGINE_PREVISIONE : 0;
        const { coda, aCapo: titoloACapo } = spezzata(inizio);
        const senzaMargine = sotto ? spezzata((usato as number) + STACCO) : null;
        incerto = senzaMargine != null && (senzaMargine.coda >= (usato as number) + STACCO) !== (coda >= inizio);
        if (i > 0 && (!sotto || titoloACapo)) {
          chiudi();
          aCapo.add(chiave);
        }
        // Un capitolo che passa su un'altra pagina fa cominciare lì l'ultima pagina.
        if (i === 0 || !sotto || titoloACapo || coda < inizio) da = i;
        usato = coda;
        usatoPerFoto = incerto && senzaMargine ? Math.max(coda, senzaMargine.coda) : coda;
        bilico = null;
        ultimo = chiave;
        return;
      }
      const h = stimaCapitolo(chiave);
      if (i > 0 && seguePrecedente(chiave) && usato != null && h != null) {
        const dopo = usato + STACCO + h;
        // Ci sta con margine: stessa pagina.
        if (dopo <= ALTEZZA_UTILE - MARGINE_PREVISIONE) {
          usato = dopo;
          usatoPerFoto = dopo;
          incerto = false;
          bilico = null;
          ultimo = chiave;
          return;
        }
        // In bilico: se la pagina prima non prende la foto, decide il motore, e da
        // qui in poi non si sa più dove si è (nessuna foto fino alla prossima pagina nuova).
        if (dopo <= ALTEZZA_UTILE + 60) {
          chiudi();
          if (!riempimento.has(ultimo as string)) {
            usato = null;
            usatoPerFoto = null;
            bilico = h;
            da = i;
            ultimo = chiave;
            return;
          }
          aCapo.add(chiave);
          usato = h;
          usatoPerFoto = h;
          incerto = false;
          bilico = null;
          ultimo = chiave;
          da = i;
          return;
        }
      }
      if (i > 0) {
        chiudi();
        aCapo.add(chiave);
      }
      usato = h;
      usatoPerFoto = h;
      incerto = false;
      bilico = null;
      ultimo = chiave;
      da = i;
    });
    ultimaPagina.set(s, { da, usato, incerto, bilico });
    // In fondo all'ultimo foglio seguono i prossimi passi (senza foto): lì non si riempie.
    if (!(s === segmenti.length - 1 && !fotoChiusura)) chiudi();
  }
  // L'ultima pagina dei capitoli, prima che qualcuno salga sulle pagine dei blocchi.
  const ultimoFoglio = segmenti.length > 0 && !segmenti[segmenti.length - 1].propria ? ultimaPagina.get(segmenti.length - 1) ?? null : null;

  // Un capitolo corto rimasto da solo sull'ultima pagina di un foglio che scorre
  // (le garanzie dopo un prezzo che riempie la pagina, un blocco senza foto) sale
  // sulla pagina del blocco con le foto che segue: la foto del blocco si accorcia e
  // prende quello che resta. Prima restava una pagina per tre quarti bianca e, dopo,
  // una pagina di foto. Mai sotto FOTO_BLOCCO_DIVISA: meglio la pagina bianca che una
  // foto a striscia. I capitoli che si spezzano da sé (piano, domande) restano dove sono.
  for (let s = segmenti.length - 2; s >= 0; s -= 1) {
    const flusso = segmenti[s];
    const blocco = segmenti[s + 1];
    if (flusso.propria || !blocco.propria || blocco.chiavi.length !== 1) continue;
    const pagina = ultimaPagina.get(s);
    // In bilico sotto il capitolo prima (lo decideva il motore): sale sul blocco, alto com'è.
    const usatoPagina = pagina?.usato ?? (pagina?.bilico != null && pagina.da === flusso.chiavi.length - 1 ? pagina.bilico : null);
    if (!pagina || usatoPagina == null) continue;
    const corti = flusso.chiavi.slice(pagina.da);
    if (!corti.length || corti.some((k) => codaSpezzata[k] || stimaCapitolo(k) == null)) continue;
    const b = BLOCCHI.find((x) => x.chiave === blocco.chiavi[0]);
    if (!b || (b.chiave !== "compreso" && tavolaDelBlocco(modello.blocchi[b.chiave]) != null)) continue;
    const foto = ALTEZZA_UTILE - usatoPagina - STACCO - altezzaTestoBlocco(tema, modello.blocchi[b.chiave], b.chiave === "compreso") - 16 - 16 - SICUREZZA_RIEMPIMENTO;
    const layout = !sobrio && b.chiave==="comeFunziona" ? dati.vistaStudio : null;
    if(layout?.presentazione==="premium") continue;
    const riservaVista=layout?.vista==="energia"||layout?.vista==="interni"&&layout.campioni.some(x=>x.nome.trim())?82:layout?.vista==="tecnico"||layout?.vista==="essenziale"?60:0;
    const minima=layout&&layout.vista!=="classico"?94:FOTO_BLOCCO_DIVISA;
    if (foto < minima+riservaVista) continue;
    // La foto di riempimento che l'ultimo capitolo aveva preso non serve più: c'è quella del blocco.
    riempimento.delete(corti[corti.length - 1]);
    corti.forEach((k) => aCapo.delete(k));
    segmenti[s + 1] = { propria: true, chiavi: [...corti, blocco.chiavi[0]], altezzaFoto: Math.min(430, Math.floor(foto)) };
    if (pagina.da === 0) segmenti.splice(s, 1);
    else segmenti[s] = { ...flusso, chiavi: flusso.chiavi.slice(0, pagina.da) };
  }

  // I prossimi passi con la foto hanno una pagina loro. Se però l'ultima pagina dei
  // capitoli lascia posto ai passi, ai contatti e a una foto non troppo bassa, salgono
  // lì e la foto si accorcia: prima un'ultima domanda poteva restare da sola su un
  // foglio, e i passi andavano su quello dopo.
  const altezzaChiusuraSenzaFoto = stimaTesta(tema, "Pronti a partire?", sommarioChiusura) + stimaPassi(tema, passiChiusura) + 10 + 120;
  let fotoChiusuraInCoda: number | null = null;
  if (fotoChiusura && ultimoFoglio?.usato != null && !ultimoFoglio.incerto && segmenti.length > 0 && !segmenti[segmenti.length - 1].propria) {
    const resto = ALTEZZA_UTILE - ultimoFoglio.usato - STACCO - altezzaChiusuraSenzaFoto - 18 - SICUREZZA_RIEMPIMENTO;
    if (resto >= FOTO_BLOCCO_DIVISA) {
      fotoChiusuraInCoda = Math.min(330, Math.floor(resto));
      const ultimi = segmenti[segmenti.length - 1].chiavi;
      riempimento.delete(ultimi[ultimi.length - 1]);
    }
  }
  const chiusuraInCoda = dati.mostraChiusura !== false && !dati.bozzaLocale?.soloConfigurazione && !dati.sezioniTecniche?.length && (!fotoChiusura || fotoChiusuraInCoda != null);

  // Il documento sobrio è un foglio solo che scorre (08/11/2026, Florin: «poco spazio vuoto»): tabella, totale,
  // accordi, condizioni e firma uno sotto l'altro; si va a pagina nuova solo quando la pagina è piena.
  const unFlussoSolo = sobrio && segmenti.length > 0;
  const segmentiStampati = unFlussoSolo ? [{ propria: false, chiavi: segmenti.flatMap((g) => g.chiavi) }] : segmenti;

  // Il contenuto di ogni capitolo, con il suo numero nella sequenza scelta.
  const contenutoTecnico = (sezione: NonNullable<DocEdileDati["sezioniTecniche"]>[number]) => (<>
          {sobrio ? (
            <View id={edileSectionDestination(sezione.id)} minPresenceAhead={60}>
              <TitolinoSezione tema={tema} testo={sezione.titolo} />
            </View>
          ) : (
          <View minPresenceAhead={72}>
            {/* Il colore del blocco collegato (scheda prodotto, sezione), se l'ha scelto. */}
            <Text id={edileSectionDestination(sezione.id)} style={{ fontFamily: tema.caratteri.forte, fontSize: 8, color: sezione.colore ?? tema.inchiostroSecondario, marginBottom: 8 }}>DETTAGLIO DELLA PROPOSTA</Text>
            <TitoloAccento tema={tema} testo={sezione.titolo} corpo={23} colore={sezione.colore ?? tema.inchiostro} coloreAccento={sezione.colore ?? tema.inchiostroSecondario} />
          </View>
          )}
          {sezione.testo ? <View>{sezione.testo.split(/\n+/).filter(Boolean).map((testo, i) => <Text key={i} style={[corpoTesto, sobrio ? { fontSize: 8.5, marginBottom: 3 } : { marginBottom: 7 }]}>{testo}</Text>)}</View> : null}
          {sezione.grafico ? <GraficoPreventivo dati={sezione.grafico} colore={tema.inchiostroSecondario} larghezza={UTILE} altezza={altezzaGraficoTecnica(sezione)} /> : null}
          {/* La foto sotto il titolo e le righe dopo: se il foglio non basta va avanti il
              testo, non la foto da sola su un foglio altrimenti vuoto. */}
          {sezione.immagine ? sezione.sovrapposizione ? (
            <View wrap={false} style={{ width: UTILE, height: UTILE * sezione.sovrapposizione.altezza / sezione.sovrapposizione.larghezza, marginTop: 18 }}>
              <Image src={sezione.immagine} style={{ position: "absolute", width: "100%", height: "100%" }} />
              <Svg viewBox={`0 0 ${sezione.sovrapposizione.larghezza} ${sezione.sovrapposizione.altezza}`} style={{ width: "100%", height: "100%" }}>
                {sezione.sovrapposizione.poligoni.map((points, i) => <Polygon key={i} points={points} fill="#2563EB" fillOpacity={0.7} stroke="#E0F2FE" strokeWidth={0.8} />)}
              </Svg>
            </View>
          ) : <Image src={sezione.immagine} style={{ width: UTILE, height: altezzaFotoTecnica(sezione), objectFit: "contain", marginTop: 18 }} /> : null}
          {sezione.righe?.map((riga, i) => (
            <View key={i} wrap={false} style={{ flexDirection: "row", paddingVertical: sobrio ? 3 : passoRigheTecniche(sezione), borderBottomWidth: sobrio ? 0.4 : 0.5, borderBottomColor: sezione.accento ?? tema.filetto }}>
              <Text style={[corpoTesto, sobrio ? { fontSize: 8.5 } : {}, { width: sobrio ? "30%" : "48%", paddingRight: 12 }]}>{riga.etichetta}</Text>
              <Text style={[corpoTesto, sobrio ? { fontSize: 8.5 } : {}, { width: sobrio ? "70%" : "52%", fontFamily: tema.caratteri.forte }]}>{riga.valore}</Text>
            </View>
          ))}
          {sezione.nota ? <Text style={[corpoTesto, { fontSize: sobrio ? 8 : 9, marginTop: sobrio ? 4 : 10, color: tema.grigio }]}>{sezione.nota}</Text> : null}
  </>);

  const percorsoIsolato = !rapida && !sobrio && dati.vistaStudio && dati.vistaStudio.vista!=="classico"
    && !riempimento.has("percorso") && segmenti.some(segmento=>!segmento.propria
      && segmento.chiavi.at(-1)==="percorso" && (segmento.chiavi.length===1 || aCapo.has("percorso") || segmento.chiavi.at(-2)==="progetto"));
  const contenutoCapitolo = (chiave: string, numero: number, riempi = false, altezzaFoto?: number): React.ReactNode => {
    const tecnica = tecniche.get(chiave);
    if (tecnica) return contenutoTecnico(tecnica);
    const libera = libere.get(chiave);
    if (libera) {
      return (
        <>
          <Capitolo sectionKey={chiave} tema={tema} numero={numero} occhiello={libera.occhiello ?? dati.azienda.nome} titolo={libera.titolo || "…"} />
          {libera.fotoUrl ? (
            <View wrap={false} style={{ marginBottom: 18 }}>
              <Image src={libera.fotoUrl} style={{ width: UTILE, height: 250, objectFit: "cover" }} />
              {libera.didascalia ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9, color: tema.grigioChiaro, marginTop: 5 }}>{libera.didascalia}</Text> : null}
            </View>
          ) : null}
          {libera.testoHtml ? <TestoRicco tema={tema} html={libera.testoHtml} stile={corpoTesto} /> : null}
        </>
      );
    }
    const blocco = BLOCCHI.find((b) => b.chiave === chiave);
    if (blocco) return <CapitoloBlocco dati={dati} tema={tema} numero={numero} chiave={blocco.chiave} blocco={modello.blocchi[blocco.chiave]} riempi={riempi} altezzaFoto={altezzaFoto} />;
    switch (chiave) {
      case "chiSiamo": return (<>
          <Capitolo sectionKey={chiave} tema={tema} numero={numero} occhiello="Chi siamo" titolo={`La nostra *impresa*`} />
          {haChiSiamo ? (
            <View style={{ flexDirection: "row", marginBottom: 22 }}>
              <View style={{ flex: 1, paddingRight: modello.chiSiamoFotoUrl ? 18 : 60 }}>
                <TestoRicco tema={tema} html={modello.chiSiamoHtml} stile={corpoTesto} />
              </View>
              {modello.chiSiamoFotoUrl ? (
                <Image src={modello.chiSiamoFotoUrl} style={{ width: 210, height: 236, objectFit: "cover" }} />
              ) : null}
            </View>
          ) : null}
          {haUsp ? (
            <View style={{ marginBottom: 12 }}>
              <TitolinoSezione tema={tema} testo="Perché sceglierci" />
              <Schede tema={tema} voci={modello.usp} colonne={colonneUsp} />
            </View>
          ) : null}
</>);
      case "progetto": return (            <View style={{ marginBottom: 26 }}>
              <Capitolo sectionKey={chiave} tema={tema} numero={numero} occhiello="Il progetto" titolo="Le tue *richieste*, in ordine." />
              {fotoApertura ? (
                <View wrap={false} style={{ marginBottom: 18 }}>
                  <Image src={fotoApertura.url} style={{ width: UTILE, height: 230, objectFit: "cover" }} />
                  {fotoApertura.didascalia ? <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9, color: tema.grigioChiaro, marginTop: 5 }}>{fotoApertura.didascalia}</Text> : null}
                </View>
              ) : null}
              <View style={{ flexDirection: "row" }}>
                {modello.esigenze.length > 0 ? (
                  <View style={{ flex: 1, paddingRight: modello.soluzione.length > 0 ? 12 : 0 }}>
                    <TitolinoSezione tema={tema} testo="Da dove partiamo" />
                    <ElencoInOrdine tema={tema} voci={modello.esigenze} />
                  </View>
                ) : null}
                {modello.soluzione.length > 0 ? (
                  <View style={{ flex: 1, paddingLeft: modello.esigenze.length > 0 ? 12 : 0 }}>
                    <TitolinoSezione tema={tema} testo="La nostra risposta" />
                    <ElencoInOrdine tema={tema} voci={modello.soluzione} />
                  </View>
                ) : null}
              </View>
            </View>);
      case "percorso": return (            <View>
              <Capitolo sectionKey={chiave} tema={tema} numero={numero} occhiello="Come lavoriamo" titolo="Le fasi *previste*" />
              <Passi tema={tema} voci={modello.percorso} verticale={percorsoIsolato} vista={sobrio?undefined:dati.vistaStudio?.vista} />
            </View>);
      case "lavori": return (<>
          <Capitolo sectionKey={chiave} tema={tema} numero={numero} occhiello={tLavori.occhiello} titolo={tLavori.titolo} sommario={tLavori.intro} />
          <Galleria tema={tema} foto={modello.galleriaLavori} />
</>);
      case "recensioni": return (
          <ParoleDeiClienti tema={tema} voci={modello.testimonianze} larghezza={UTILE} testa={<>
            <Capitolo sectionKey={chiave} tema={tema} numero={numero} occhiello={tRecensioni.occhiello} titolo={tRecensioni.titolo} sommario={sommarioRecensioni} />
            <VotiOnline tema={tema} voti={votiOnline} larghezza={UTILE} />
          </>} />
      );
      case "foto": return (<>
          <Capitolo sectionKey={chiave} tema={tema} numero={numero} occhiello="Foto e render" titolo="Il tuo progetto, *da vedere*." sommario="Lo stato di oggi e come diventerà." />
          <Galleria tema={tema} foto={fotoCapitolo} />
</>);
      case "piano": return (<>
        <Capitolo sobrio={sobrio} sectionKey={chiave} tema={tema} numero={numero} occhiello={modulo.titoloComputo.replace(/\*/g, "")} titolo="Che cosa *faremo*, voce per voce." sommario="Le lavorazioni previste, raccolte per capitolo." />
        {oc.livello === "corpo" ? (
          <View wrap={false} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", paddingBottom: 6, borderBottomWidth: 1.2, borderBottomColor: tema.fondoSecondario }}>
            <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 11.5, color: tema.inchiostro }}>Lavorazioni a corpo</Text>
            <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 11, color: tema.inchiostro }}>{formatCurrency(importoLordo)}</Text>
          </View>
        ) : oc.livello === "sintetico" ? (
          capitoli.map((cap, i) => (
            <View key={cap.nome} wrap={false} minPresenceAhead={i === capitoli.length - 1 ? 50 : 0} style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingVertical: 9, borderBottomWidth: 0.6, borderBottomColor: tema.filetto }}>
              <View style={{ flexDirection: "row", alignItems: "flex-end", flex: 1 }}>
                <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 17, color: tema.inchiostroSecondario, width: 28, lineHeight: 1 }}>{dueCifre(i + 1)}</Text>
                <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 11, color: tema.inchiostro, flex: 1 }}>{cap.nome}</Text>
              </View>
              {!prezzoManuale ? <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 11, color: tema.inchiostro }}>{formatCurrency(cap.subtotale)}</Text> : null}
            </View>
          ))
        ) : (
          capitoli.map((cap, i) => (
            <TabellaCapitolo
              key={cap.nome} tema={tema} cap={cap} indice={i + 1}
              mostraMargine={modello.mostraMargine} mostraPrezzi={oc.mostraPrezzi && !prezzoManuale} mostraQta={oc.mostraQta}
              mostraSubtotali={oc.mostraSubtotali && !prezzoManuale && (!sobrio || oc.mostraPrezzi)} mostraImporti={!prezzoManuale && (!sobrio || oc.mostraPrezzi)}
              mostraScontiRiga={totali.mostraScontiRiga}
              spazioDopo={i === capitoli.length - 1 ? 50 : 0}
              sobrio={sobrio}
              senzaFascia={sobrio && capitoli.length === 1}
            />
          ))
        )}
        {/* Nel documento sobrio il totale lo dice il riepilogo subito sotto: qui non si ripete. */}
        {sobrio ? null : (
        <View wrap={false} style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "flex-end", marginTop: 6, paddingTop: 10, borderTopWidth: 1.2, borderTopColor: tema.inchiostro }}>
          <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8, color: tema.grigio, letterSpacing: 1.3, marginRight: 16, marginBottom: 2 }}>TOTALE LAVORAZIONI · IVA ESCLUSA</Text>
          <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 14, color: tema.inchiostro, paddingRight: 3.5 }}>{formatCurrency(importoLordo)}</Text>
        </View>
        )}
</>);
      case "investimento": return (<>
        <Capitolo sobrio={sobrio} staccoSopra={sobrio ? 10 : 0} sectionKey={chiave} tema={tema} numero={numero} occhiello={sobrio ? "Totale e pagamento" : "L'investimento"} titolo="Il tuo *investimento*." sommario={prezzoManuale ? "Prezzo complessivo per le opere descritte nell’offerta." : conQuote && capitoli.length > 1 && oc.livello !== "corpo" ? "Le percentuali indicano la quota di ciascun capitolo sul totale dei lavori prima dell’IVA." : "Importi, imposte e condizioni di pagamento."} />

        {/* Nel documento sobrio i capitoli coi loro importi sono già nella tabella sopra. */}
        {!sobrio && oc.livello !== "corpo" && capitoli.length > 1 && !prezzoManuale ? (
          <View style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: "row", backgroundColor: tema.fondo, paddingVertical: 6, paddingHorizontal: 10 }}>
              <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 7.5, color: tema.bianco, letterSpacing: 1.2, width: 30 }}>N.</Text>
              <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 7.5, color: tema.bianco, letterSpacing: 1.2, flex: 1 }}>CAPITOLO</Text>
              {conQuote && <Text style={{width:95,fontFamily:tema.caratteri.forte,fontSize:7.5,color:tema.bianco,letterSpacing:1}}>QUOTA</Text>}
              <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 7.5, color: tema.bianco, letterSpacing: 1.2, width:conQuote?83:undefined, textAlign:"right" }}>IMPONIBILE</Text>
            </View>
            {capitoli.map((cap, i) => (
              <View key={cap.nome} wrap={false} style={{ flexDirection: "row", paddingVertical: capitoli.length > 6 ? 5 : 8, paddingHorizontal: 10, backgroundColor: i % 2 === 0 ? tema.tinta : tema.carta }}>
                <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10, color: tema.inchiostroSecondario, width: 30 }}>{dueCifre(i + 1)}</Text>
                <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 10, color: tema.inchiostro, flex: 1 }}>{cap.nome}</Text>
                {conQuote && <View style={{width:95,flexDirection:"row",alignItems:"center"}}>
                  <View style={{width:48,height:4,backgroundColor:tema.filetto,marginRight:5}}>
                    <View style={{height:4,width:48*cap.subtotale/baseCapitoli,backgroundColor:tema.fondoSecondario}}/>
                  </View>
                  <Text style={{fontFamily:tema.caratteri.forte,fontSize:8,color:tema.inchiostroSecondario}}>{percento(100*cap.subtotale/baseCapitoli)}</Text>
                </View>}
                <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10, color: tema.inchiostro, width:conQuote?83:undefined, textAlign:"right" }}>{formatCurrency(cap.subtotale)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <View wrap={false}>
          <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
          {/* Le modalità di pagamento accanto ai totali: prima stavano sotto, dopo la
              detrazione, e con un computo lungo finivano da sole su un foglio nuovo. */}
          <View style={{ flex: 1, paddingRight: 28 }}>
            {/* Le rate di QUESTO preventivo, se ci sono: nome, quando si paga e importo. Senza piano resta la
                frase scritta nel modello dell'azienda, com'era prima. */}
            {dati.pianoPagamento ? (
              <>
                <TitolinoSezione tema={tema} testo="Modalità di pagamento" />
                {dati.pianoPagamento.righe.map((r, i) => (
                  <View key={i} style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8, paddingVertical: 2.5, borderBottomWidth: i < dati.pianoPagamento!.righe.length - 1 ? 0.5 : 0, borderBottomColor: tema.filetto }}>
                    <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 9.5, color: tema.inchiostro, flex: 1 }}>
                      {r.nome}
                      <Text style={{ fontFamily: tema.caratteri.testo, color: tema.grigio }}>{`  ·  ${r.quando}`}</Text>
                    </Text>
                    <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9, color: tema.grigio }}>{r.aMisura ? "a misura" : percento(r.percent)}</Text>
                    <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10, color: tema.inchiostro }}>{r.aMisura ? `${formatCurrency(r.importo)} circa` : formatCurrency(r.importo)}</Text>
                  </View>
                ))}
                {dati.pianoPagamento.note ? (
                  <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9, color: tema.grigio, marginTop: 4 }}>{dati.pianoPagamento.note}</Text>
                ) : null}
              </>
            ) : modello.pagamentoHtml ? (
              <>
                <TitolinoSezione tema={tema} testo="Modalità di pagamento" />
                <TestoRicco tema={tema} html={modello.pagamentoHtml} stile={{ fontFamily: tema.caratteri.testo, fontSize: sobrio ? 8.5 : 10, color: tema.inchiostro, lineHeight: 1.45 }} />
              </>
            ) : null}
          </View>
          <View style={{ width: 250 }}>
            {[
              { e: "Imponibile lavori", v: formatCurrency(totali.mostraSconti === false ? totali.imponibile : totali.imponibileLordo) },
              ...(totali.mostraSconti !== false && totali.scontoEur > 0 ? [
                { e: totali.scontoPct > 0 ? `Sconto ${percento(totali.scontoPct)}` : "Sconto", v: `- ${formatCurrency(totali.scontoEur)}` },
                { e: "Imponibile netto", v: formatCurrency(totali.imponibile) },
              ] : []),
              // Beni significativi (DM 29/12/1999): l'IVA in due righe, 10% e 22%, ognuna con la sua base.
              ...(dati.bozzaLocale?.ivaDaDefinire ? [{ e: 'IVA', v: 'Da definire' }] : totali.aliquoteIva ? totali.aliquoteIva.map(r => ({ e: r.aliquota == null ? "IVA" : `IVA ${percento(r.aliquota)}`, v: formatCurrency(r.valore) })) : totali.ivaRipartita && totali.ivaRipartita.imponibile22 > 0 ? [
                { e: `IVA 10% su ${formatCurrency(totali.ivaRipartita.imponibile10)}`, v: formatCurrency(totali.ivaRipartita.iva10) },
                { e: `IVA 22% su ${formatCurrency(totali.ivaRipartita.imponibile22)} (beni significativi)`, v: formatCurrency(totali.ivaRipartita.iva22) },
              ] : [
                { e: `IVA ${percento(totali.ivaPct)}`, v: formatCurrency(totali.iva) },
              ]),
            ].map((r, i) => (
              <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: sobrio ? 3 : 5, borderBottomWidth: sobrio ? 0.4 : 0.6, borderBottomColor: tema.filetto }}>
                <Text style={{ fontFamily: tema.caratteri.testo, fontSize: sobrio ? 8.5 : 10, color: tema.grigio }}>{r.e}</Text>
                <Text style={{ fontFamily: tema.caratteri.forte, fontSize: sobrio ? 8.5 : 10, color: tema.inchiostro, paddingRight: 2.5 }}>{r.v}</Text>
              </View>
            ))}
          </View>
          </View>

          {totali.progressivo?.totaleCompleto===false && <View style={{marginVertical:8}}><Text style={{fontSize:9,color:tema.inchiostro}}>{`${totali.progressivo.vociEconomicheAperte} lavorazioni con importo da definire · ${totali.progressivo.indicativeIncluse} importi indicativi inclusi. L’importo non rappresenta il totale definitivo.`}</Text></View>}
          {/* La banda a tutta pagina: il numero che il cliente cerca, nel colore dell'azienda. Nel documento
              sobrio una riga del riepilogo: «Totale · IVA inclusa», in grassetto. */}
          {sobrio ? (
            <View style={{ flexDirection: "row", justifyContent: "flex-end", marginTop: 2 }}>
              <View style={{ width: 250 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", paddingVertical: 5, borderTopWidth: 1.2, borderTopColor: tema.inchiostro }}>
                  <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 9.5, color: tema.inchiostro }}>{totali.progressivo?.totaleCompleto===false?"Subtotale valorizzato":dati.bozzaLocale?.ivaDaDefinire ? "Totale netto" : "Totale"}</Text>
                  <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 12, color: tema.inchiostro, paddingRight: 2.5 }}>{formatCurrency(totali.totale)}</Text>
                </View>
                <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8, color: tema.grigio, textAlign: "right" }}>
                  {dati.bozzaLocale?.ivaDaDefinire ? "IVA da definire" : `${etichettaIvaInclusa(totali)}${modello.giorniValidita && modello.giorniValidita > 0 ? ` · offerta valida ${modello.giorniValidita} giorni` : ""}`}
                </Text>
              </View>
            </View>
          ) : (
          <View style={{ marginHorizontal: -MARGINE, marginTop: 16, backgroundColor: tema.fondoSecondario, paddingHorizontal: MARGINE, paddingVertical: 22, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <View>
              <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8.5, color: tema.bianco, letterSpacing: 1.8 }}>{totali.progressivo?.totaleCompleto===false?'SUBTOTALE VALORIZZATO':dati.bozzaLocale ? 'BOZZA - VOCI INCLUSE' : 'IL TUO INVESTIMENTO'}</Text>
              <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 10, color: tema.bianco, opacity: 0.82, marginTop: 4 }}>
                {dati.bozzaLocale?.ivaDaDefinire ? 'Importo netto - IVA da definire' : `${etichettaIvaInclusa(totali)}${modello.giorniValidita && modello.giorniValidita > 0 ? ` · offerta valida ${modello.giorniValidita} giorni` : ""}`}
              </Text>
            </View>
            <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 32, color: tema.bianco, letterSpacing: -0.6, paddingRight: 7 }}>{formatCurrency(totali.totale)}</Text>
          </View>
          )}
        </View>

        {promo && rata > 0 ? (
          <View wrap={false} style={{ marginTop: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: tema.cartaCalda, borderLeftWidth: 2, borderLeftColor: tema.fondoSecondario, paddingVertical: 11, paddingHorizontal: 14 }}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10, color: tema.inchiostro }}>Possibilità di finanziamento</Text>
              <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9, color: tema.grigio, marginTop: 2, lineHeight: 1.4 }}>
                {`Simulazione indicativa in ${promo.rate} rate mensili${promo.tan_pct > 0 ? ` (TAN ${percento(promo.tan_pct)})` : " a tasso zero"}, soggetta ad approvazione della finanziaria.`}
              </Text>
            </View>
            <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 15, color: tema.inchiostroSecondario }}>{`da ${formatCurrency(rata)}/mese`}</Text>
          </View>
        ) : null}

        {totali.detrazionePct > 0 ? (
          <View wrap={false} style={{ marginTop: 14, flexDirection: "row", backgroundColor: tema.cartaCalda, borderLeftWidth: 2, borderLeftColor: tema.fondoSecondario, paddingVertical: 11, paddingHorizontal: 14 }}>
            <View style={{ width: 150 }}>
              <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8, color: tema.inchiostroSecondario, letterSpacing: 1.3 }}>{`DETRAZIONE FISCALE ${percento(totali.detrazionePct)}`}</Text>
              <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 17, color: tema.inchiostro, marginTop: 4 }}>{formatCurrency(totali.detrazioneEur)}</Text>
              <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8.5, color: tema.grigio, marginTop: 1 }}>recuperabili, a norma vigente</Text>
            </View>
            <Text style={{ flex: 1, fontFamily: tema.caratteri.testo, fontSize: 9, color: tema.grigio, lineHeight: 1.45 }}>
              Importo indicativo, ripartito come prevede la normativa. L'effettiva detraibilità dipende dai requisiti del tuo intervento e va verificata con il tuo consulente fiscale.
            </Text>
          </View>
        ) : null}

        {modello.mostraMargine ? (
          <View wrap={false} style={{ marginTop: 14, borderWidth: 0.8, borderColor: "#B91C1C", borderStyle: "dashed", padding: 10 }}>
            <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8.5, color: "#B91C1C", letterSpacing: 0.8 }}>MARGINALITÀ · RISERVATO, DA NON CONSEGNARE AL CLIENTE</Text>
            <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 10, color: tema.inchiostro, marginTop: 4 }}>
              {/* Costi incompleti: niente margine (prima un 100% falso, poi «0 €»), 05/10/2026. */}
              {totali.margineEur == null || totali.marginePct == null
                ? `Costo totale ${formatCurrency(totali.costoTot)} · margine non calcolabile: costi incompleti`
                : `Costo totale ${formatCurrency(totali.costoTot)} · margine ${formatCurrency(totali.margineEur)} (${percento(totali.marginePct)})`}
            </Text>
          </View>
        ) : null}

</>);
      case "garanzie": return (<>
          <Capitolo sectionKey={chiave} tema={tema} numero={numero} occhiello={tGaranzie.occhiello} titolo={tGaranzie.titolo} sommario={tGaranzie.intro} />
          <SchedeGaranzie tema={tema} voci={modello.garanzie} colonne={colonneGaranzie} larghezza={UTILE} />
</>);
      case "domande": return (<View wrap={!domandeIntere}>
          <Capitolo sectionKey={chiave} tema={tema} numero={numero} occhiello={tDomande.occhiello} titolo={tDomande.titolo} sommario={tDomande.intro} />
          <Domande tema={tema} voci={modello.faq} />
      </View>);
      case "tempi": return (
          // Un cronoprogramma spezzato fra due pagine non si legge: fino a otto fasi resta intero.
          <View wrap={modello.cronoprogramma.length > 8} style={{ marginBottom: 30 }}>
            <Capitolo sectionKey={chiave} tema={tema} numero={numero} occhiello="I tempi" titolo="Fasi e *tempistiche*" />
            <Tempi tema={tema} cantiere={!sobrio&&dati.vistaStudio?.vista==="cantiere"} fasi={modello.cronoprogramma} />
          </View>
      );
      default: return null;
    }
  };

  // Le condizioni e l'accettazione: due pagine nel documento edile, una sola in quello sobrio (vedi sotto).
  const paginaCondizioni = (<>
          {/* Il foglio delle condizioni è semplice e uguale per tutti (09/11/2026): niente «Allegato» né titolo grande. */}
          {sobrio ? (
            <View id={edileSectionDestination("condizioni")}><TitolinoSezione tema={tema} testo="Condizioni contrattuali" /></View>
          ) : <View id={edileSectionDestination("condizioni")} />}
          <View style={{ marginTop: sobrio ? 0 : 14 }}>
            {/* Un articolo per volta: il titolo non resta mai in fondo a una pagina
                senza il suo testo, e l'elenco delle clausole da firmare non si spezza. */}
            {perArticoli(modello.condizioniLegali, { senzaClausoleDaFirmare: modello.clausoleDaApprovare.length > 0 }).map((gruppo, g) => (
              <View key={g} wrap minPresenceAhead={36}>
                {gruppo.map((r, i) => <TestoContrattoPdf key={i} riga={r} prima={g===0&&i===0} font={tema.caratteri.testo} colore={r.tipo==='h1'||r.tipo==='h2'?(modello.coloreCondizioni ?? tema.inchiostro):sobrio?tema.inchiostro:tema.grigio} compatto={sobrio} />)}
              </View>
            ))}
          </View>
  </>);
  const paginaAccettazione = (<>
          {/* «ACCETTAZIONE PROPOSTA»: lo stesso titolo in tutti i PDF dei preventivi (richiesta di Renova, 05/10/2026).
              Nel documento sobrio lo stesso titolo, piccolo. */}
          {sobrio ? (
            <View id={edileSectionDestination("firma")}><TitolinoSezione tema={tema} testo="Accettazione proposta" /></View>
          ) : (<>
          <Text id={edileSectionDestination("firma")} style={{ fontFamily: tema.caratteri.forte, fontSize: 8, color: tema.inchiostroSecondario, letterSpacing: 1.6, marginBottom: 6 }}>PER ACCETTAZIONE</Text>
          <TitoloAccento tema={tema} testo="ACCETTAZIONE PROPOSTA" corpo={21} colore={tema.inchiostro} coloreAccento={tema.inchiostroSecondario} />
          </>)}

          {sobrio ? (
            <>
              {[
                ["Impresa", [dati.azienda.nome, dati.azienda.partitaIva ? `P.IVA ${dati.azienda.partitaIva}` : null].filter(Boolean).join(" · ")],
                ["Committente", [dati.cliente, dati.datiFiscaliCliente].filter(Boolean).join(" · ")],
                ["Oggetto", [dati.tipoIntervento || modulo.etichetta, dati.cantiere].filter(Boolean).join(" · ")],
                ["Importo", `${formatCurrency(totali.totale)} · ${etichettaIvaInclusa(totali)}${modello.giorniValidita && modello.giorniValidita > 0 ? ` · offerta valida ${modello.giorniValidita} giorni` : ""}`],
              ].map(([etichetta, valore]) => (
                <View key={etichetta} style={{ flexDirection: "row", paddingVertical: 2.5, borderBottomWidth: 0.4, borderBottomColor: tema.filetto }}>
                  <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8.5, color: tema.grigio, width: 80 }}>{etichetta}</Text>
                  <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8.5, color: tema.inchiostro, flex: 1 }}>{valore}</Text>
                </View>
              ))}
              <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8.5, color: tema.inchiostro, lineHeight: 1.4, marginTop: 7 }}>
                {`Il Committente dichiara di aver ricevuto, letto e accettato il presente preventivo${dati.codice ? ` n. ${dati.codice}` : ""} e le condizioni contrattuali che lo accompagnano, e ne sottoscrive il contenuto.`}
              </Text>
            </>
          ) : (<>
          <View style={{ marginTop: 16, backgroundColor: tema.cartaCalda, padding: 16 }}>
            <RigaRiepilogo tema={tema} etichetta="Impresa" valore={[dati.azienda.nome, dati.azienda.partitaIva ? `P.IVA ${dati.azienda.partitaIva}` : null].filter(Boolean).join(" · ")} />
            <RigaRiepilogo tema={tema} etichetta="Committente" valore={[dati.cliente, dati.datiFiscaliCliente].filter(Boolean).join(" · ")} />
            <RigaRiepilogo tema={tema} etichetta="Oggetto" valore={dati.tipoIntervento || modulo.etichetta} />
            {dati.cantiere ? <RigaRiepilogo tema={tema} etichetta="Luogo dei lavori" valore={dati.cantiere} /> : null}
            <RigaRiepilogo tema={tema} etichetta="Documento" valore={[dati.codice ? `Preventivo ${dati.codice}` : "Preventivo", `del ${dati.dataDocumento || oggi()}`].join(" ")} />
            <RigaRiepilogo tema={tema} etichetta="Importo" valore={`${formatCurrency(totali.totale)} · ${etichettaIvaInclusa(totali)}`} forte />
            {modello.giorniValidita && modello.giorniValidita > 0 ? (
              <RigaRiepilogo tema={tema} etichetta="Validità" valore={`${modello.giorniValidita} giorni dalla data del documento`} />
            ) : null}
          </View>

          <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 10, color: tema.inchiostro, lineHeight: 1.55, marginTop: 14 }}>
            Il Committente dichiara di aver ricevuto, letto e accettato il presente documento in ogni sua parte — il piano
            dei lavori, l'investimento e le condizioni generali di contratto che lo accompagnano — e ne sottoscrive il
            contenuto.
          </Text>
          </>)}

          <View wrap={false} style={{ flexDirection: "row", marginTop: sobrio ? 4 : 18 }}>
            <LineaFirma tema={tema} etichetta="LUOGO E DATA" larghezza={150} />
            <View style={{ width: 16 }} />
            {/* Timbro e chi firma per l'impresa, scritti nel modello (25/09/2026). */}
            <LineaFirma tema={tema} etichetta="PER L'IMPRESA" chi={[dati.azienda.nome, dati.azienda.firmatario].map((v) => String(v ?? "").trim()).filter(Boolean).join(" — ")} timbro={dati.azienda.timbroUrl} />
            <View style={{ width: 16 }} />
            <LineaFirma tema={tema} etichetta="FIRMA DEL COMMITTENTE" chi={dati.cliente} />
          </View>
          {dati.cointestatario ? (
            <View wrap={false} style={{ flexDirection: "row", marginTop: 14 }}>
              <View style={{ width: 150 }} />
              <View style={{ width: 16 }} />
              <View style={{ flex: 1 }} />
              <View style={{ width: 16 }} />
              <LineaFirma tema={tema} etichetta="FIRMA DEL COINTESTATARIO" chi={dati.cointestatario} />
            </View>
          ) : null}

          {modello.clausoleDaApprovare.length > 0 ? (
            <View wrap={false} style={{ marginTop: 22, borderWidth: 0.8, borderColor: tema.inchiostro, padding: 14 }}>
              <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 8, color: tema.inchiostro, letterSpacing: 1.2, marginBottom: 6 }}>APPROVAZIONE SPECIFICA (ARTT. 1341 E 1342 C.C.)</Text>
              <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9.5, color: tema.grigio, lineHeight: 1.5, marginBottom: 6 }}>
                Il Committente, dopo averle rilette, approva specificamente le clausole seguenti:
              </Text>
              {modello.clausoleDaApprovare.map((c, i) => (
                <Text key={i} style={{ fontFamily: tema.caratteri.testo, fontSize: 9.5, color: tema.inchiostro, lineHeight: 1.45, marginBottom: 2 }}>{`- ${c}`}</Text>
              ))}
              <View style={{ flexDirection: "row", marginTop: 6 }}>
                <LineaFirma tema={tema} etichetta="LUOGO E DATA" larghezza={150} altezza={30} />
                <View style={{ width: 16 }} />
                <LineaFirma tema={tema} etichetta="SECONDA FIRMA DEL COMMITTENTE" altezza={30} />
                {dati.cointestatario ? (
                  <>
                    <View style={{ width: 16 }} />
                    <LineaFirma tema={tema} etichetta="SECONDA FIRMA DEL COINTESTATARIO" altezza={30} />
                  </>
                ) : null}
              </View>
            </View>
          ) : null}
  </>);

  return (
    <Document
      title={dati.titoloDocumento || `Piano dei lavori ${dati.codice ?? ""} - ${dati.cliente}`}
      author={dati.azienda.nome}
      subject={`${modulo.etichetta} per ${dati.cliente}`}
    >
      <Copertina tema={tema} dati={dati} />

      {/* ─── Apertura: lettera, intervento in breve, sommario ─────────────── */}
      {visibile("apertura") ? (
        <Page size="A4" style={pagina}>
          {cornice}
        <Text id={edileSectionDestination("apertura")} style={{ fontFamily: tema.caratteri.forte, fontSize: 8, color: tema.inchiostroSecondario, letterSpacing: 1.6, marginBottom: 8 }}>LA TUA PROPOSTA</Text>
        <TitoloAccento tema={tema} testo={dati.clienteNome ? `Per *${dati.clienteNome}*` : "Il tuo *preventivo*"} corpo={34} colore={tema.inchiostro} coloreAccento={tema.inchiostroSecondario} />
        <Text style={[corpoTesto, { fontSize: 11, marginTop: 14, maxWidth: 420, color: tema.grigio }]}>
          {dati.settoreIntervento
            ? `La proposta riguarda “${dati.settoreIntervento}”. Controlla le attività incluse e il totale. Se vuoi cambiare qualcosa, indicaci la voce interessata.`
            : dati.impiantoSportivo
              ? "Qui trovi gli interventi previsti per l’impianto sportivo. Controlla le aree interessate, le lavorazioni e il costo complessivo."
              : "Qui trovi le lavorazioni previste e il costo complessivo. Prima di confermare, verifica le quantità e le forniture incluse."}
        </Text>

        {dati.scheda.length > 0 ? (
          <View style={{ marginTop: 26 }}>
            <TitolinoSezione tema={tema} testo="L'intervento in breve" />
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {dati.scheda.map((s, i) => (
                <View key={i} style={{ width: "50%", paddingVertical: 6, paddingRight: 16, borderBottomWidth: 0.6, borderBottomColor: tema.filetto }}>
                  <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8.5, color: tema.grigioChiaro, marginBottom: 2 }}>{s.etichetta}</Text>
                  <Text style={{ fontFamily: tema.caratteri.forte, fontSize: 10.5, color: tema.inchiostro }}>{s.valore}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {inNumeri.length >= 2 ? (
          <View style={{ marginTop: 26 }} wrap={false}>
            <TitolinoSezione tema={tema} testo="Il piano in numeri" />
            <View style={{ flexDirection: "row" }}>
              {inNumeri.map((v, i) => (
                <View key={i} style={{ flex: 1, paddingTop: 4, paddingRight: 12, borderLeftWidth: i === 0 ? 0 : 0.6, borderLeftColor: tema.filetto, paddingLeft: i === 0 ? 0 : 14 }}>
                  <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 34, color: tema.inchiostroSecondario, lineHeight: 1.05, letterSpacing: -0.8 }}>{v.numero}</Text>
                  <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 9.5, color: tema.grigio, marginTop: 3, lineHeight: 1.35 }}>{v.etichetta}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {/* L'indice sta sotto la lettera: con più di dieci capitoli va su tre colonne.
            Fino al 22/09/2026 su due colonne larghe non ci stava, e si prendeva un
            foglio intero con un terzo di pagina scritta. */}
        <View style={{ marginTop: 24 }} wrap={false}>
          <TitolinoSezione tema={tema} testo="In questo documento" />
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {sommario.map((v) => (
              <View key={v.numero} style={{ width: sommario.length > 10 ? "33.33%" : "50%", flexDirection: "row", alignItems: "flex-end", paddingVertical: 5, paddingRight: 12, borderBottomWidth: 0.6, borderBottomColor: tema.filetto }}>
                <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 12, color: tema.inchiostroSecondario, width: 24, lineHeight: 1 }}>{dueCifre(v.numero)}</Text>
                <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 10, color: tema.inchiostro, flex: 1 }}>{v.titolo}</Text>
              </View>
            ))}
          </View>
        </View>
        </Page>
      ) : null}

      {/* ─── I capitoli, nell'ordine scelto dall'azienda ────────────────────
          A segmenti. Un blocco con le foto (come funziona, protezione, controlli,
          documenti, diario) ha una pagina sua, e le foto la riempiono fino in fondo.
          Gli altri capitoli stanno in fogli che scorrono: i capitoli di altezza
          limitata (come lavoriamo, cosa è compreso, i tempi brevi) seguono il
          precedente se ci stanno interi, gli altri cominciano un foglio nuovo.
          Fino al 22/09/2026 ogni capitolo cominciava un foglio nuovo, e quasi ogni
          pagina finiva con 7-12 cm bianchi. Una foto che si allarga (flexGrow)
          dentro un foglio che scorre sposta i calcoli di tutto il foglio, e il testo
          si sovrappone: per questo i blocchi con le foto stanno su pagine proprie. */}
      {segmentiStampati.map((segmento, s) => segmento.propria ? (
        <Page key={`blocco-${segmento.chiavi[segmento.chiavi.length - 1]}`} size="A4" style={pagina}>
          {cornice}
          {/* I capitoli corti saliti sulla pagina del blocco, interi, e poi il blocco con la foto accorciata. */}
          {segmento.chiavi.slice(0, -1).map((chiave) => (
            <View key={chiave} wrap={false} style={{ marginBottom: STACCO }}>
              {contenutoCapitolo(chiave, numeroDi.get(chiave) ?? 0)}
            </View>
          ))}
          {contenutoCapitolo(segmento.chiavi[segmento.chiavi.length - 1], numeroDi.get(segmento.chiavi[segmento.chiavi.length - 1]) ?? 0, true, segmento.altezzaFoto)}
        </Page>
      ) : (
        <Page key={`flusso-${s}`} size="A4" style={pagina}>
          {cornice}
          {/* Lo stacco sta in fondo al capitolo, e solo se quello dopo può continuare
              sulla stessa pagina. In cima a una pagina nuova un margine spingeva il
              titolo più in basso degli altri; in fondo a un capitolo che riempie la
              pagina, sbordava da solo su un foglio bianco. I prossimi passi in coda
              portano lo stacco sopra di sé (vedi `chiusura`). */}
          {segmento.chiavi.map((chiave, i) => {
            const scorre = i > 0 && ((rapida && chiave==="investimento" && capitoli.length<=6 && !dati.pianoPagamento && (modello.pagamentoHtml?.length??0)<220 && !promo && !totali.detrazionePct && !totali.aliquoteIva && capitoli.every(c=>c.nome.length<=45)) || scorreIntero(chiave) || (sobrio && chiave !== "piano"));
            // Nel documento sobrio il prezzo segue la tabella se ci sta davvero: lo decide il motore (wrap false),
            // non la stima, pensata per i titoli grandi e la banda del documento edile.
            const sobrioSegue = (k: string) => sobrio && k === "investimento";
            const segue = i > 0 && (sobrio || (rapida && (["percorso","progetto","garanzie","tempi"].includes(chiave) || (chiave==="investimento" && scorre))) || (seguePrecedente(chiave) && (!aCapo.has(chiave) || sobrioSegue(chiave))));
            const prossimo = segmento.chiavi[i + 1];
            const foto = riempimento.get(chiave);
            const fotoRiempimento = modello.fotoRiempimento[chiave];
            // I prossimi passi in coda portano lo stacco sopra di sé: dopo l'ultimo capitolo nessun margine.
            const continua = !foto && Boolean(prossimo) && (sobrio || (seguePrecedente(prossimo) && (!aCapo.has(prossimo) || sobrioSegue(prossimo))));
            return (
              <React.Fragment key={chiave}>
                {/* `wrap` si passa solo quando è false: react-pdf guarda se la chiave c'è
                    («'wrap' in props»), e `wrap={undefined}` vale «non spezzare». Così fino al
                    22/09/2026 un computo più lungo di un foglio finiva schiacciato in uno solo,
                    con le righe una sopra l'altra. */}
                <View break={i > 0 && !segue} {...(scorre ? { wrap: false } : {})} style={continua ? { marginBottom: sobrio ? 12 : 30 } : undefined}>
                  {contenutoCapitolo(chiave, numeroDi.get(chiave) ?? i + 1)}
                </View>
                {/* Fuori dal capitolo: se la stima sbagliasse, la foto passerebbe alla pagina
                    dopo senza trascinarsi dietro (e schiacciare) il capitolo. In fondo al
                    foglio la foto la misura il motore (FotoInFondo, qui sotto). */}
                {foto && fotoRiempimento && prossimo ? <FotoRiempimento tema={tema} foto={fotoRiempimento} altezza={foto} /> : null}
              </React.Fragment>
            );
          })}
          {(() => {
            const ultimo = segmento.chiavi[segmento.chiavi.length - 1];
            const fotoUltimo = modello.fotoRiempimento[ultimo];
            return riempimento.has(ultimo) && fotoUltimo ? <FotoInFondo tema={tema} foto={fotoUltimo} /> : null;
          })()}
          {/* Senza foto, o con la foto accorciata, i prossimi passi seguono l'ultimo capitolo. */}
          {s === segmenti.length - 1 && chiusuraInCoda ? chiusura(fotoChiusuraInCoda, true) : null}
          {unFlussoSolo && !dati.bozzaLocale && modello.condizioniLegali.length > 0 ? (<>
            <View style={{ marginTop: 12 }}>{paginaCondizioni}</View>
            <View wrap={false} style={{ marginTop: 12 }}>{paginaAccettazione}</View>
          </>) : null}
        </Page>
      ))}


      {/* ─── I prossimi passi: con la foto del lavoro finito, una pagina sua ───
          La foto è alta quanto lasciano titolo, passi e contatti (649 punti utili,
          ~270 per il resto, con margine per un indirizzo lungo). Senza foto la
          chiusura segue l'ultimo capitolo; dopo un blocco con pagina sua, ha la sua. */}
      {dati.mostraChiusura !== false && !dati.bozzaLocale?.soloConfigurazione && (!chiusuraInCoda || segmenti.length === 0 || segmenti[segmenti.length - 1].propria) ? (
        <Page size="A4" style={pagina}>
          {cornice}
          {chiusura(fotoChiusura ? 330 : null)}
        </Page>
      ) : null}

      {/* ─── Condizioni contrattuali e termini legali, poi firma e accettazione ───
          Il preventivo firmato è il contratto: la pagina dell'accettazione è quella che lo rende tale.
          Riepilogo di ciò che si firma, dichiarazione, firme delle due parti e — quando le condizioni le
          elencano — l'approvazione specifica delle clausole dell'art. 1341 c.c., con una seconda firma.
          Nel documento sobrio (preventivo classico, 07/11/2026) stanno sulla stessa pagina: l'accettazione
          passa al foglio dopo solo se non ci sta intera. */}
      {!dati.bozzaLocale && modello.condizioniLegali.length > 0 && !unFlussoSolo ? (sobrio ? (
        <Page size="A4" style={pagina}>
          {cornice}
          {paginaCondizioni}
          <View wrap={false} style={{ marginTop: 22 }}>{paginaAccettazione}</View>
        </Page>
      ) : (<>
        <Page size="A4" style={paginaFoglio}>
          {corniceFoglio}
          {paginaCondizioni}
        </Page>
        <Page size="A4" style={paginaFoglio}>
          {corniceFoglio}
          {paginaAccettazione}
        </Page>
      </>)) : null}

      {/* ─── Allegato: il modulo di recesso ────────────────────────────────
          Esce quando l'azienda lo accende nel modello (spento di serie): serve
          a chi firma con un privato a casa sua o a distanza (Allegato I, parte B,
          D.lgs. 206/2005), e allora va consegnato insieme al contratto. */}
      {!dati.bozzaLocale && modello.condizioniLegali.length > 0 && modello.conRecesso ? (
        <Page size="A4" style={pagina}>
          {cornice}
          <Text id={edileSectionDestination("recesso")} style={{ fontFamily: tema.caratteri.forte, fontSize: 8, color: tema.inchiostroSecondario, letterSpacing: 1.6, marginBottom: 6 }}>ALLEGATO</Text>
          <TitoloAccento tema={tema} testo="Modulo di *recesso*." corpo={21} colore={tema.inchiostro} coloreAccento={tema.inchiostroSecondario} />
          <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 10, color: tema.grigio, lineHeight: 1.55, marginTop: 12 }}>
            {MODULO_RECESSO.istruzioni}
          </Text>

          <View style={{ marginTop: 16, borderWidth: 0.8, borderColor: tema.inchiostro, padding: 18 }}>
            <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 10, color: tema.inchiostro, lineHeight: 1.6 }}>
              Destinatario: <Text style={{ fontFamily: tema.caratteri.forte }}>{dati.azienda.nome}</Text>
              {dati.azienda.indirizzo ? `, ${dati.azienda.indirizzo}` : ""}
              {dati.azienda.email ? ` — ${dati.azienda.email}` : ""}
            </Text>
            <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 10, color: tema.inchiostro, lineHeight: 1.6, marginTop: 10 }}>
              {MODULO_RECESSO.dichiarazione(dati.codice)}
            </Text>
            <View style={{ marginTop: 14 }}>
              {MODULO_RECESSO.campi.map((e) => (
                <View key={e} style={{ marginBottom: 16 }}>
                  <Text style={{ fontFamily: tema.caratteri.testo, fontSize: 8.5, color: tema.grigio, letterSpacing: 0.8, marginBottom: 14 }}>{e.toUpperCase()}</Text>
                  <View style={{ borderTopWidth: 0.6, borderTopColor: tema.grigioChiaro }} />
                </View>
              ))}
            </View>
            <View style={{ flexDirection: "row", marginTop: 6 }}>
              <LineaFirma tema={tema} etichetta={MODULO_RECESSO.firme[0].toUpperCase()} larghezza={150} altezza={28} />
              <View style={{ width: 16 }} />
              <LineaFirma tema={tema} etichetta={MODULO_RECESSO.firme[1].toUpperCase()} altezza={28} />
            </View>
          </View>
        </Page>
      ) : null}
    </Document>
  );
}

export default DocumentoEdilePDF;
