import { COLORI_PDF, copertinaEditoriale, footerEditoriale, schedaFinituraEditoriale, testataEditoriale } from "./pdfEditoriale";
import { tagliPerFascicolo } from "./tagliFascicolo";
import { misuraSuperficiFiniture } from "../../../shared/planimetrie/superficiFiniture";
import { completezzaInterventoEdilizio, computaInterventiEdilizi, schedaIntervento } from "../../../shared/planimetrie/interventiEdilizi";
import { tavolaBattiscopa } from "./tavolaBattiscopa";
import { risultatiCalcoliCasa } from "./dimensionamentoCasa";
import { righeInputDimensionamento } from "../../../shared/planimetrie/dimensionamentoCasa";
import { superficiDiConfronto } from "./fascicoloRilievo";
import { contaAperture } from "./abachi";
import { rispostaInParole } from "./calcoliInParole";
import { conPrezziProposti, FONTE_INDICATIVA, type FontiPrezzi } from "./prezziProposti";
import { previsioneLavori } from "./previsioneLavori";
import { controlloPrimaDellUso, esigiVerificaDocumento, verificheDelDocumento } from "../../../shared/planimetrie/verificaDocumento.ts";
import type { PDFImage, PDFPage } from "pdf-lib";
import { controlliDalDocumento } from "../../../shared/planimetrie/letturaDocumento.ts";
import { eAmbienteInterno, funzionePareteDaVerificare, origineMisura, originePeggiore, type Elemento, type Planimetria } from "../../../shared/planimetrie/modello.ts";
import { areaPoligono, puntoNelPoligono } from "../../../shared/planimetrie/geometria.ts";
import { modelloArredo } from "../../../shared/planimetrie/modelliArredo.ts";
import { nomeDelTipo, TIPI_ARREDO_3D } from "@/components/planimetrie/editor/catalogo";
import { coloriContraddittori } from "../../../shared/render-room/colours.ts";
import { COLORI_INFISSI_PROGETTO, PROFILI_PROGETTO, descrizionePavimento, statoConMateriali } from "../../../shared/planimetrie/materialiProgetto.ts";
import { svgPiantaStanza } from "../../../shared/render-planimetria/piantaStanza.ts";
import { NOMI_VERIFICA, verificaPianta, type Verifica } from "../../../shared/planimetrie/verifiche.ts";
import { FASI_FABBISOGNO, fabbisognoMateriali, stanzeFabbisogno } from "../../../shared/planimetrie/fabbisogno.ts";
import { DATI_URBANISTICI, firmaRiscontroTecnico, RISCONTRI_TECNICI, RUOLI_TAVOLA, valutaUrbanistica } from "../../../shared/planimetrie/urbanistica.ts";
import { selectedRoomVisuals } from "../../../shared/render-references/roomVisualCatalog.ts";
import { makeReferenceImage } from "../../../shared/render-references/referenceUrl.ts";
import { contenutoFascicolo, type RenderNelFascicolo } from "./fascicoloModello";
import { descriviScelteFascicolo, richiesteFascicolo } from "./fascicoloScelte";
import { caricaLogo, esportaPdf, soloEdificio, vistaDaPlanimetria, type DatiCartiglio } from "./esporta";
import { formeSimbolo, simboloElemento } from "./esporta/simboli";
import { inquadraturaEsterna, limitiCasa } from "./tred/telecamera";
import { preparaVistaCliente } from "./tred/vistaCliente";
import { ASPETTO_PREDEFINITO } from "./tred/aspettoOpzioni";
import type { PiantaPer3D } from "./tred/tipi";
import { pianteDaPlanimetria, pianiDaPlanimetria, costruisciScena, scenaEdificio, vistaGiroIntorno, vistaInternaArredata } from "./tred";
import { pianiProspetto, disegniDellaTavola } from "./prospetti";
import { accodaTavole, accodaFoglioImpianti, impaginaDisegni, TAVOLE_IMPIANTI } from "./tavole";
import type { RenderDellaPianta } from "./render/renderDallaPianta";
import type { RenderVisitaSalvato } from "./renderVisitaArchivio";
import { datiLotto, riepilogoProgetto } from "./riepilogoProgetto";
import { COLORI_ZONA, type ZonaLocale } from "./esporta/scena";

/** Una verifica nel riepilogo del fascicolo: piano, stanza, controllo, messaggio e misure. */
// Il simbolo davanti: nel carattere del PDF l'euro è stretto e, messo dopo la cifra, si attacca a quello che segue.
const euro = (n: number) => "€ " + n.toLocaleString("it-IT", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const giorni = (n: number) => `${n.toLocaleString("it-IT")} ${n === 1 ? "giorno" : "giorni"}`;

export function rigaVerificaFascicolo(v: Verifica): string {
  const misure = v.valore ? ` (${v.valore}${v.richiesto ? ` / richiesto ${v.richiesto}` : ""})` : "";
  return `${v.livello} - ${v.oggetto} · ${NOMI_VERIFICA[v.codice]}: ${v.messaggio}${misure}`;
}

function confrontoSchedaAuto(e: Elemento, assi: readonly ("larghezza" | "profondita" | "altezza")[]): string | undefined {
  if (e.tipo !== "auto") return;
  const modello = modelloArredo(e.tipo, e.modello);
  if (!modello?.schedaCostruttore || !modello.misure) return;
  const misure = modello.misure;
  return assi.filter(asse => e[asse] !== undefined).every(asse => Math.abs(e[asse]! - misure[asse]) < .005)
    ? "Come da scheda tecnica" : "Misure personalizzate";
}

export interface DatiFascicolo {
  documento: Planimetria; titolo: string; versione: number; ambito: string;
  profilo?: "tecnico" | "cliente";
  cartiglio: DatiCartiglio; renders: RenderDellaPianta[];
  modalita?: "preliminare" | "definitivo";
  viste3DPreliminari?: boolean;
  renderDaIncludere?: RenderNelFascicolo;
  renderVisita?: RenderVisitaSalvato[];
  avvisiIniziali?: string[];
  progresso?: (fase: string) => void;
  leggiSorgente?: (render: RenderDellaPianta) => Promise<Uint8Array | null>;
  leggiCampioniPersonali?: (render: RenderDellaPianta) => Promise<Uint8Array[]>;
  originaleDiRiferimento?: { nome: string };
  leggiDocumentoOriginale?: () => Promise<Uint8Array | null>;
  /** Solo per chi vede gli importi: le lavorazioni escono quotate e si aggiunge la previsione di costi e tempi. */
  fontiPrezzi?: FontiPrezzi;
}

async function comprimiFoto(dati: Uint8Array): Promise<Uint8Array> {
  if (dati.byteLength < 85_000 || typeof createImageBitmap !== "function") return dati;
  try {
    const foto = await createImageBitmap(new Blob([new Uint8Array(dati).buffer]));
    const canvas = document.createElement("canvas");
    try {
      const fattore = Math.min(1, 1440 / Math.max(foto.width, foto.height));
      canvas.width = Math.round(foto.width * fattore); canvas.height = Math.round(foto.height * fattore);
      const ctx = canvas.getContext("2d");
      if (!ctx) return dati;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(foto, 0, 0, canvas.width, canvas.height);
      const jpeg = await new Promise<Blob | null>(ok => canvas.toBlob(ok, "image/jpeg", .88));
      return jpeg && jpeg.size < dati.length ? new Uint8Array(await jpeg.arrayBuffer()) : dati;
    } finally { foto.close(); canvas.width = canvas.height = 1; }
  } catch { return dati; }
}

/** Geometrie della revisione scelta, viste del modello e render già generati. */
export async function esportaFascicolo(d: DatiFascicolo): Promise<{ dati: Uint8Array; pagine: number; immaginiRender: number; vistePiano3D: number; avvisi: number }> {
  if (d.profilo === "cliente") {
    const { esportaPresentazioneCliente } = await import("./presentazioneClientePdf");
    return esportaPresentazioneCliente(d);
  }
  const bozza = d.modalita === "preliminare";
  const includi3D = !bozza || d.viste3DPreliminari !== false;
  const controllo = controlloPrimaDellUso(d.documento, "pdf");
  if (!bozza && !controllo.ok) esigiVerificaDocumento(d.documento, "pdf");
  const { PDFDocument, PDFString, StandardFonts, rgb, clip, endPath, popGraphicsState, pushGraphicsState, rectangle } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 841.89, H = 595.28, M = 40, utile = W - M * 2;
  const { inchiostro: nero, grigio, blu, fondo, bordo: rigaChiara } = COLORI_PDF;
  const pulito = (s: string) => s.replace(/[\r\n\t]+/g, " ").replace(/[–—−]/g, "-")
    .replace(/[ΩφρηΔΣ√≤≥]/g,c=>({"Ω":"ohm","φ":"phi","ρ":"rho","η":"eta","Δ":"delta","Σ":"somma","√":"sqrt","≤":"<=","≥":">="})[c]!)
    .replace(/[^ -ÿ€’‘“”]/g, "");
  const num = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
  let pagina: PDFPage, y = H - M;
  let titoloInCorso = "", sottoInCorso = "";
  const indice: Array<{ titolo: string; pagina: number }> = [];
  const immagini = new Map<string, PDFImage>();
  const avvisi = new Set(d.avvisiIniziali);
  let immaginiRender = 0, vistePiano3D = 0;
  const fotoLette = new Map<string, ReturnType<typeof caricaLogo>>();
  const caricaFoto = (url: string, timeout: number) => {
    if (!fotoLette.has(url)) fotoLette.set(url, caricaLogo(url, timeout));
    return fotoLette.get(url)!;
  };
  const risorsa = async <T,>(nome: string, lavoro: () => Promise<T | null>): Promise<T | null> => {
    try {
      const risultato = await lavoro();
      if (risultato !== null) return risultato;
    } catch { /* Le tavole vettoriali restano disponibili e l'assenza è registrata nel riepilogo. */ }
    avvisi.add(nome);
    return null;
  };
  const testo = (s: string, size = 11, forte = false, max = utile, x = M) => {
    const f = forte ? bold : font;
    const righe: string[] = []; let riga = "";
    // Spezza anche un singolo nome molto lungo, senza uscire dal foglio.
    for (const parola of pulito(s).split(/\s+/)) {
      if (f.widthOfTextAtSize(`${riga} ${parola}`.trim(), size) <= max) { riga = `${riga} ${parola}`.trim(); continue; }
      if (riga) righe.push(riga); riga = "";
      for (const c of parola) { if (f.widthOfTextAtSize(riga + c, size) > max) { righe.push(riga); riga = ""; } riga += c; }
    }
    if (riga) righe.push(riga);
    // Due righe restano insieme; il corpo termina sopra il piè di pagina editoriale.
    if (righe.length > 1 && y - size * 1.5 < M + 16) nuovaPagina(`${titoloInCorso} (continua)`, sottoInCorso);
    for (const r of righe) {
      if (y < M + 16) nuovaPagina(`${titoloInCorso} (continua)`, sottoInCorso);
      pagina.drawText(r, { x, y, size, font: f, color: forte ? nero : grigio }); y -= size * 1.5;
    }
  };
  const ellissi = (s: string, max: number, size = 10) => {
    const t = pulito(s);
    if (font.widthOfTextAtSize(t, size) <= max) return t;
    let i = t.length;
    while (font.widthOfTextAtSize(`${t.slice(0, i)}...`, size) > max && i > 0) i--;
    return `${t.slice(0, i)}...`;
  };
  const nuovaPagina = (titolo: string, sotto = "", indicizza = false, verticale = false) => {
    const [larghezza, altezza] = verticale ? [H, W] : [W, H];
    pagina = doc.addPage([larghezza, altezza]); y = altezza - M;
    titoloInCorso = titolo.replace(/ \(continua\)$/, ""); sottoInCorso = sotto;
    if (indicizza) indice.push({ titolo, pagina: doc.getPageCount() });
    y = testataEditoriale(pagina, font, bold, titolo, sotto, "FASCICOLO TECNICO");
  };
  const incorporaImmagine = async (dati: Uint8Array, fotografia = false) => {
    const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(dati).buffer);
    const chiave = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("") + (fotografia ? "/foto" : "");
    let img = immagini.get(chiave);
    if (!img) {
      const bytes = fotografia ? await comprimiFoto(dati) : dati;
      img = bytes[0] === 0x89 ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      immagini.set(chiave, img);
    }
    return img;
  };
  const disegnaImmagine = (img: PDFImage, x: number, top: number, w: number, h: number) => {
    const k = Math.min(w / img.width, h / img.height);
    pagina.drawImage(img, { x: x + (w - img.width * k) / 2, y: top - img.height * k, width: img.width * k, height: img.height * k });
    return img.height * k;
  };
  const immagine = async (dati: Uint8Array, x: number, top: number, w: number, h: number, fotografia = false) =>
    disegnaImmagine(await incorporaImmagine(dati, fotografia), x, top, w, h);
  const disegnaSimboloAbaco = (foglio: PDFPage, e: Elemento, x: number, top: number, w: number, h: number) => {
    const forme = formeSimbolo(e.tipo, e.larghezza, e.profondita, e.trattiSimbolo, e.modello);
    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    for (const forma of forme) for (const q of forma.punti) {
      xMin = Math.min(xMin, q.x); xMax = Math.max(xMax, q.x);
      yMin = Math.min(yMin, q.y); yMax = Math.max(yMax, q.y);
    }
    if (!Number.isFinite(xMin)) return;
    const scala = Math.min(w / Math.max(xMax - xMin, 1), h / Math.max(yMax - yMin, 1));
    const cx = (xMin + xMax) / 2, cy = (yMin + yMax) / 2;
    for (const f of forme) {
      if (f.punti.length < 2) continue;
      const tracciato = f.punti.map((q, i) => `${i ? "L" : "M"}${((q.x - cx) * scala).toFixed(3)} ${((q.y - cy) * scala).toFixed(3)}`).join(" ");
      foglio.drawSvgPath(tracciato + (f.chiuso ? " Z" : ""), {
        x: x + w / 2, y: top - h / 2, borderColor: grigio, borderWidth: f.sottile ? .26 : .48,
        color: f.chiuso ? f.pieno ? grigio : rgb(1, 1, 1) : undefined,
      });
    }
  };
  const aggiungiPdf = async (bytes: Uint8Array) => {
    const p = await PDFDocument.load(bytes);
    for (const foglio of await doc.copyPages(p, p.getPageIndices())) doc.addPage(foglio);
  };
  const avanza = (fase: string) => d.progresso?.(fase);
  const aspettoPreliminare = { ...ASPETTO_PREDEFINITO, luce: "diffusa" as const, alberi: false, effetti: false, sfondoNeutro: true };
  const piani = contenutoFascicolo(d.documento, d.versione, d.ambito, d.renders, d.renderDaIncludere);
  const comuni = piani[0]?.materiali ?? {};
  const vista3D = d.ambito === "fatto" ? "fatto" as const : "progetto" as const;
  const propostaId = d.ambito.startsWith("progetto:") ? d.ambito.slice(9) : undefined;
  const edificio = pianiDaPlanimetria(d.documento, propostaId);
  const { catturaVistaProgetto } = await import("@/components/planimetrie/tred/fotogramma");
  const stanze = piani.flatMap((p) => p.stanze);
  const mqInterni = piani.reduce((n, p) => n + p.stato.locali.filter(eAmbienteInterno).reduce((m, l) => m + areaPoligono(l.contorno) / 10_000, 0), 0);
  let riscontri3D: string[] = [];
  const anteprimaEdificio = async () => {
    if (!edificio.length) return null;
    const scena = scenaEdificio(edificio, { vista: vista3D, soffitto: false, elementi: true, terreno: 1 });
    riscontri3D = scena.avvisi;
    if (!scena.mesh.length) return null;
    // La casa riempie l'inquadratura, con intorno un po' di lotto (non tutto il lotto: la casa spariva).
    const casa = limitiCasa(edificio[0].piante[vista3D], scena.limiti);
    const foto = await catturaVistaProgetto({ pianta: edificio[0].piante[vista3D], scena, telecamera: inquadraturaEsterna("volo", scena.limiti, 1.5, casa), vista: vista3D, larghezza: 1440, altezza: 960 });
    return new Uint8Array(await foto.arrayBuffer());
  };
  const nomeAmbito = d.ambito === "fatto" ? "Stato di fatto" : d.documento.livelli.flatMap((l) => l.proposte).find((p) => `progetto:${p.id}` === d.ambito)?.nome ?? "Progetto";
  doc.setTitle(`${d.titolo} - ${bozza ? "Bozza preliminare" : "Fascicolo di progetto"}`); doc.setAuthor(d.cartiglio.azienda.nome); doc.setCreator("Edilizia in Cloud - Planimetrie");
  avanza("Copertina e vista del progetto");
  const modello = includi3D ? await risorsa("Vista d’insieme 3D", anteprimaEdificio) : null;
  pagina = doc.addPage([W, H]);
  const rango = (id: string) => id === "esterno" ? 0 : id.startsWith("spaccato/") ? 1 : id.startsWith("piano/") ? 2 : 3;
  const visita = [...(d.renderVisita ?? [])].sort((a,b) => rango(a.id)-rango(b.id) ||
    a.piano.localeCompare(b.piano,"it",{numeric:true}) || a.nome.localeCompare(b.nome,"it",{numeric:true}));
  const renderCopertina = visita.find(r => r.id === "esterno" && r.presentazioneCliente !== "anteprima")
    ?? (!modello ? visita.find(r=>r.presentazioneCliente !== "anteprima") : undefined);
  const fotoCopertina = renderCopertina
    ? await risorsa("Render di copertina", async () => new Uint8Array(await renderCopertina.render.arrayBuffer())) : null;
  await copertinaEditoriale(doc, pagina, font, bold, {
    titolo: d.titolo, sottotitolo: `${nomeAmbito} / Versione ${d.versione}`,
    tipo: bozza ? "Studio preliminare" : "Fascicolo tecnico completo", cartiglio: d.cartiglio,
    dati: [
      `${piani.length} ${piani.length === 1 ? "piano" : "piani"} / ${stanze.length} ambienti`,
      `${num(mqInterni)} m² interni dal disegno`,
      (d.cartiglio.data instanceof Date ? d.cartiglio.data : new Date(d.cartiglio.data ?? Date.now())).toLocaleDateString("it-IT"),
    ], immagine: fotoCopertina ?? modello,
    didascalia: fotoCopertina ? `${renderCopertina!.nome} / render dalla vista 3D del progetto` : "Vista 3D del modello / geometrie e materiali della versione selezionata",
  });

  // I collegamenti puntano direttamente alle tavole, anche dopo l'inserimento dell'indice.
  const anteprimeSintesi: { foglio: PDFPage; immagine: PDFImage; titolo: string }[] = [];
  let sintesi: PDFPage | undefined;
  const rimandi = new Map<string, { pagina: PDFPage; base: number }>();
  const interni = piani.flatMap(p=>p.stato.locali.filter(eAmbienteInterno));
  for (let inizio=0; inizio<piani.length; inizio+=8) {
    nuovaPagina(inizio ? "Quadro dei piani (continua)" : "Il progetto in sintesi",
      bozza ? "Studio preliminare / Misure e superfici da verificare" : "Dati della versione selezionata / Superfici ricavate dai contorni interni", true);
    if (piani.length <= 2) sintesi = pagina;
    const indicatori = [
      ["SUPERFICIE INTERNA", num(mqInterni)+" m²"],
      ["PIANI", String(piani.length)],
      ["AMBIENTI INTERNI", String(interni.length)],
      ["RENDER SALVATI", String(visita.length+stanze.reduce((n,s)=>n+s.renders.length,0))],
    ];
    const larghezza = (utile-30)/4;
    indicatori.forEach(([etichetta,valore],i)=>{
      const x = M+i*(larghezza+10);
      pagina.drawRectangle({x,y:y-55,width:larghezza,height:65,color:i ? fondo : blu});
      pagina.drawText(etichetta,{x:x+12,y:y-8,font:bold,size:8,color:i ? blu : COLORI_PDF.bianco});
      pagina.drawText(valore,{x:x+12,y:y-39,font:bold,size:19,color:i ? nero : COLORI_PDF.bianco});
    });
    y-=90;
    const colonne=[0,255,390,500,630];
    ["PIANO","INTERNI","LOCALI INTERNI","APERTURE","TAVOLA"].forEach((titolo,i)=>
      pagina.drawText(titolo,{x:M+colonne[i]+8,y,font:bold,size:9,color:grigio}));
    for(const [i,p] of piani.slice(inizio,inizio+8).entries()){
      y-=30;
      const locali=p.stato.locali.filter(eAmbienteInterno);
      const mq=locali.reduce((a,l)=>a+areaPoligono(l.contorno)/10000,0);
      if(i%2===0) pagina.drawRectangle({x:M,y:y-8,width:utile,height:28,color:fondo});
      [ellissi(p.livello.nome,232,11),num(mq)+" m²",String(locali.length),String(contaAperture(p.stato).presenti),"Apri pianta  >"].forEach((v,j)=>
        pagina.drawText(v,{x:M+colonne[j]+8,y,font:j===4?bold:font,size:11,color:j===4?COLORI_PDF.verde:nero}));
      rimandi.set(p.livello.id,{pagina,base:y-8});
    }
    y-=38;
    testo("Seleziona un piano per aprire la tavola. Il pulsante Indice riporta alle sezioni del fascicolo.",10);
    testo("Le immagini sono indicative. Per le misure consulta le tavole quotate e il rilievo verificato.",10);
  }

  if (comuni.pavimento || comuni.infissi) {
    avanza("Materiali e campioni");
    nuovaPagina("Finiture e materiali comuni", nomeAmbito, true);
    if (comuni.pavimento) testo(`Pavimento comune - ${descrizionePavimento(comuni.pavimento)}`, 12, true);
    if (comuni.infissi) testo(`Infissi comuni - ${PROFILI_PROGETTO[comuni.infissi.profilo]} - ${COLORI_INFISSI_PROGETTO[comuni.infissi.colore].nome}`, 12, true);
    const campioni = selectedRoomVisuals({ pavimento: comuni.pavimento, infissi_progetto: comuni.infissi }).filter((s) => ["floor_type", "window_profile"].includes(s.group));
    for (const [i, s] of campioni.entries()) {
      const foto = makeReferenceImage(s.photo!.folder, s.photo!.filename, s.label);
      const img = await risorsa(`Campione ${s.label}`, () => caricaFoto(foto.url, 15_000));
      if (!img) continue;
      await immagine(img.dati, M + i * (utile / 2), y - 10, utile / 2 - 20, 260, true);
      pagina.drawText(ellissi(s.label, utile / 2 - 20, 11), { x: M + i * utile / 2, y: y - 290, size: 11, font: bold, color: nero });
    }
  }

  const progetto = riepilogoProgetto(d.documento, d.ambito);
  const lotto = datiLotto(d.documento, d.ambito);
  for (const piano of piani) {
    avanza(`Planimetria e 3D - ${piano.livello.nome}`);
    indice.push({ titolo: `Planimetria - ${piano.livello.nome}`, pagina: doc.getPageCount() + 1 });
    const docMateriali = { ...d.documento, livelli: d.documento.livelli.map((l) => l.id === piano.livello.id ? { ...l, fatto: statoConMateriali(l.fatto, comuni), proposte: l.proposte.map((pr) => ({ ...pr, ...statoConMateriali(pr, comuni) })) } : l) };
    const vistaIntera = vistaDaPlanimetria(docMateriali, { livelloId: piano.livello.id, modo: piano.geometria === "fatto" ? "fatto" : "progetto", propostaId });
    // Col lotto nella stessa tavola la casa finiva a 1:500, illeggibile (Callimaco, 25/11/2026): le
    // tavole del piano mostrano l'edificio, il lotto ha la sua tavola, la planimetria generale.
    const vista = soloEdificio(vistaIntera);
    await aggiungiPdf((await esportaPdf(vista, { ...d.cartiglio, oggetto: `${piano.livello.nome} - ${nomeAmbito}` }, {
      formato: "A4", orientamento: "orizzontale", scala: "auto", stile: "presentazione", quoteAutomatiche: "ingombri",
    })).dati);
    const tavolaDelPiano = doc.getPage(doc.getPageCount() - 1);
    const rimando = rimandi.get(piano.livello.id);
    if (rimando) rimando.pagina.node.addAnnot(doc.context.register(doc.context.obj({
      Type:"Annot", Subtype:"Link", Rect:[M,rimando.base,W-M,rimando.base+28],
      Border:[0,0,0], Dest:[tavolaDelPiano.ref,"Fit"],
    })));
    if (vista !== vistaIntera) {
      indice.push({ titolo: "Planimetria generale - lotto", pagina: doc.getPageCount() + 1 });
      await aggiungiPdf((await esportaPdf(vistaIntera, { ...d.cartiglio, oggetto: "Planimetria generale - lotto e sistemazioni esterne" }, {
        formato: "A4", orientamento: "orizzontale", scala: "auto", stile: "presentazione", quoteAutomatiche: false,
      })).dati);
    }
    const superfici = superficiDiConfronto(d.documento, piano.livello, piano.stato);
    const variante = piano.geometria !== "fatto";
    if ((variante && (superfici.length || piano.stato.muri.length || piano.stato.aperture.length))
      || (superfici.length && (bozza || superfici.some(s => s.scritta !== undefined || !s.interno)))) {
      const titolo = `Rilievo e confronto superfici - ${piano.livello.nome}`;
      const descrizione = "Metri quadrati al filo interno dei contorni. Lo scarto confronta la vista selezionata con il valore scritto sulla tavola.";
      nuovaPagina(titolo, descrizione, true);
      const intestazioni = ["Ambiente", "Contorno", "Scritta", "Stato di fatto", ...(variante ? ["Progetto"] : []), "Scarto"];
      const posizioni = [M, M + 237, M + 336, M + 423, M + 531, M + 634];
      const cella = (s: string, i: number, forte = false) => pagina.drawText(ellissi(s, (posizioni[i + 1] ?? W - M) - posizioni[i] - 8, 9), {
        x: posizioni[i], y, size: 9, font: forte ? bold : font, color: forte ? nero : grigio,
      });
      for (const interno of [true, false]) {
        const righe = superfici.filter(s => s.interno === interno);
        if (!righe.length) continue;
        const testata = () => {
          testo(interno ? "Ambienti interni" : "Affacci e ambienti esterni", 12, true);
          intestazioni.forEach((h, i) => cella(h, i, true)); y -= 19;
        };
        if (y < M + 85) nuovaPagina(titolo + " (continua)", descrizione);
        testata();
        const misura = (v?: number) => v === undefined ? "-" : num(v);
        for (const r of righe) {
          if (y < M + 42) { nuovaPagina(titolo + " (continua)", descrizione); testata(); }
          const scarto = r.differenza === undefined ? "-" : (r.differenza >= .005 ? "+" : "") + num(Math.round(r.differenza * 100) / 100 || 0);
          const fonte = { rilevata: "Rilevato", da_documento: "Da tavola", stimata: "Stimato" }[r.origine];
          [r.nome, fonte, misura(r.scritta), misura(r.fatto), ...(variante ? [misura(r.disegno)] : []), scarto].forEach((v, i) => cella(v, i));
          y -= 16;
        }
        const presenti = righe.filter(r => r.disegno !== undefined);
        if (presenti.length) testo(`Totale ${interno ? "interni" : "esterni"} nel disegno: ${num(presenti.reduce((tot, r) => tot + r.disegno!, 0))} m²`, 10, true);
        y -= 12;
      }
      if (variante) {
        const muri = piano.stato.muri;
        const demolizioni = muri.filter(m => m.stato === "da_demolire");
        const nuove = muri.filter(m => m.stato === "nuovo");
        testo("Opere indicate nella variante", 12, true);
        testo(`Pareti nuove: ${nuove.length}. Pareti indicate da demolire: ${demolizioni.length}. Aperture nuove: ${piano.stato.aperture.filter(a => a.stato === "nuovo").length}. Aperture da rimuovere: ${piano.stato.aperture.filter(a => a.stato === "da_demolire").length}.`);
        if (!demolizioni.length) testo("Ulteriori rimozioni richiedono un riscontro sulla distribuzione esistente.");
        const daVerificare = muri.filter(funzionePareteDaVerificare);
        if (daVerificare.length) testo(`Pareti con funzione strutturale da verificare: ${daVerificare.length}.`);
      }
    }
    // Tavola di vendita: le stanze colorate per zona, poi le unità del piano con la legenda del
    // progettista e, dove c'è il lotto, i suoi dati (come le tavole dei progettisti, 24/11/2026).
    const unitaPiano = progetto.unita.filter((u) => u.piani.includes(piano.livello.nome));
    const lottoQui = lotto && (piano.stato.aree ?? []).length > 0;
    if (unitaPiano.length || lottoQui) {
      indice.push({ titolo: `Zone e unità - ${piano.livello.nome}`, pagina: doc.getPageCount() + 1 });
      await aggiungiPdf((await esportaPdf(vista, { ...d.cartiglio, oggetto: `${piano.livello.nome} - zone e unità` }, {
        formato: "A4", orientamento: "orizzontale", scala: "auto", stile: "zone", quoteAutomatiche: false,
      })).dati);
      nuovaPagina(`${piano.livello.nome} - unità e superfici`, `${nomeAmbito} / quota ${num(piano.livello.quota / 100)} m`, true);
      const xLegenda = M;
      for (const [i, zona] of (Object.keys(COLORI_ZONA) as ZonaLocale[]).entries()) {
        const x = xLegenda + i * 140;
        const [r, g, b] = [1, 3, 5].map((k) => parseInt(COLORI_ZONA[zona].pieno.slice(k, k + 2), 16) / 255);
        pagina.drawRectangle({ x, y: y - 2, width: 14, height: 10, color: rgb(r, g, b), borderColor: rigaChiara, borderWidth: .5 });
        pagina.drawText(COLORI_ZONA[zona].nome, { x: x + 19, y, size: 9, font, color: grigio });
      }
      y -= 26;
      if (unitaPiano.length) {
        const colonne = [
          { t: "Alloggio", x: M }, { t: "Tipo", x: M + 90 }, { t: "Stanze", x: M + 200 }, { t: "S.U. misurata", x: M + 260 },
          { t: "S.U. legenda", x: M + 350 }, { t: "SUL legenda", x: M + 440 }, { t: "Pertinenze", x: M + 530 },
        ];
        for (const c of colonne) pagina.drawText(c.t, { x: c.x, y, size: 9, font: bold, color: blu });
        y -= 6;
        pagina.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: .6, color: rigaChiara });
        y -= 14;
        for (const u of unitaPiano) {
          if (y < M + 40) nuovaPagina(`${piano.livello.nome} - unità e superfici (continua)`, nomeAmbito);
          const valori = [
            u.nome, u.dichiarata?.tipo ?? u.tipo, `${u.stanze} (${u.bagni} ${u.bagni === 1 ? "bagno" : "bagni"})`, `${num(u.nettaMq)} m²`,
            u.dichiarata?.suMq !== undefined ? `${num(u.dichiarata.suMq)} m²` : "-", u.dichiarata?.sulMq !== undefined ? `${num(u.dichiarata.sulMq)} m²` : "-",
            ellissi((u.dichiarata?.pertinenze ?? []).join(", ") || "-", W - M - colonne[6].x, 9),
          ];
          valori.forEach((v, i) => pagina.drawText(pulito(v), { x: colonne[i].x, y, size: 9.5, font: i === 0 ? bold : font, color: i === 3 && u.torna === false ? rgb(.6, .33, .02) : nero }));
          y -= 16;
        }
        if (unitaPiano.some((u) => u.torna === false)) {
          y -= 4;
          testo("In arancio le unità la cui superficie misurata sulla pianta non torna con la legenda del progettista: manca qualche stanza o una stanza è assegnata a un'altra unità.", 8.5);
        }
        y -= 10;
      }
      if (lottoQui && lotto) {
        testo("DATI DEL LOTTO", 11, true);
        if (lotto.lottoMq) testo(`Superficie del lotto ${num(lotto.lottoMq)} m²  /  superficie coperta ${num(lotto.copertaMq)} m²${lotto.rapportoCopertura !== null ? `  /  rapporto di copertura ${num(lotto.rapportoCopertura * 100)}%` : ""}`, 10);
        for (const a of lotto.aree) testo(`${a.nome}: ${num(a.mq)} m²`, 10);
        if (lotto.piscine) testo(`${lotto.piscine === 1 ? "Una piscina" : `${lotto.piscine} piscine`}`, 10);
      }
    }
    const coppia = pianteDaPlanimetria(d.documento, { livelloId: piano.livello.id, propostaId, materialiAmbito: d.ambito });
    const pianta = d.ambito === "fatto" ? coppia.fatto : coppia.progetto;
    const geometriaPer3D = pianta.locali.length || pianta.muri.length || pianta.elementi.length || pianta.aree?.length;
    if (bozza && includi3D && geometriaPer3D) {
      for (const tipo of ["alto", "spaccato"] as const) {
        const titolo = tipo === "alto" ? "Pianta arredata dall’alto" : "Spaccato arredato";
        avanza(`${titolo} - ${piano.livello.nome}`);
        const foto = await risorsa(`${titolo} - ${piano.livello.nome}`, () => {
          const vista = preparaVistaCliente(pianta, { tipo, vista: vista3D, paretiBasse: true, aspetto: 1.5 });
          return catturaVistaProgetto({ ...vista, vista: vista3D, soffitto: false, elementi: true, larghezza: 1440, altezza: 960,
            aspetto: aspettoPreliminare });
        });
        if (foto) {
          vistePiano3D++;
          nuovaPagina(`${piano.livello.nome} - ${titolo}`, "Anteprima 3D locale stimata dalla geometria di questa versione", true);
          const vistaPdf = await incorporaImmagine(new Uint8Array(await foto.arrayBuffer()),true);
          disegnaImmagine(vistaPdf,M,y,utile,y-M);
          if (sintesi && (piani.length===1 || tipo==="spaccato")) anteprimeSintesi.push({
            foglio:pagina, immagine:vistaPdf, titolo:piani.length===1 ? titolo : piano.livello.nome,
          });
        }
      }
    } else if (!bozza && piano.stanze.length) {
      const scena = costruisciScena(pianta, { vista: vista3D, soffitto: false, elementi: true });
      const foto = await risorsa(`Vista 3D del piano ${piano.livello.nome}`, () =>
        catturaVistaProgetto({ pianta, scena, telecamera: vistaGiroIntorno(limitiCasa(pianta, scena.limiti), 1.5), vista: vista3D, larghezza: 1440, altezza: 960 }));
      if (foto) {
        vistePiano3D++;
        nuovaPagina(`${piano.livello.nome} - vista 3D aperta`, "Distribuzione degli ambienti e degli arredi", true);
        await immagine(new Uint8Array(await foto.arrayBuffer()), M, y, utile, y - M, true);
      }
    }
    if (includi3D && geometriaPer3D && pianta.tetto?.fotovoltaico) {
      for (const reti of [false, true]) {
        const titolo = reti ? "Percorsi impiantistici in 3D" : "Copertura e fotovoltaico in 3D";
        avanza(`${titolo} - ${piano.livello.nome}`);
        const foto = await risorsa(`${titolo} - ${piano.livello.nome}`, () => {
          const scena = costruisciScena(pianta, { vista: vista3D, soffitto: !reti, elementi: true, impianti: reti });
          return catturaVistaProgetto({ pianta, scena, vista: vista3D, soffitto: !reti,
            telecamera: vistaGiroIntorno(limitiCasa(pianta, scena.limiti), 1.5), larghezza: 1440, altezza: 960 });
        });
        if (foto) {
          vistePiano3D++;
          nuovaPagina(`${piano.livello.nome} - ${titolo}`, reti
            ? "Percorsi indicativi del modello: tracciati, calate e dimensionamento da verificare"
            : "Pannelli collocati sulla copertura del modello: disposizione e compatibilità da verificare", true);
          await immagine(new Uint8Array(await foto.arrayBuffer()), M, y, utile, y - M, true);
        }
      }
    }
    if(propostaId && piano.livello.proposte.some(p=>p.id===propostaId)){
      const calcoli=risultatiCalcoliCasa(d.documento,piano.livello.id,propostaId);
      if(calcoli.dati){
        nuovaPagina(`${piano.livello.nome} - Ipotesi e calcoli impianti`,nomeAmbito,true);
        testo("Fonte e ipotesi: "+calcoli.dati.fonte,10);
        testo("Dati salvati il "+calcoli.dati.aggiornatoIl,9);
        testo(calcoli.scaduti?"MODELLO MODIFICATO: riesaminare gli input prima di utilizzare i risultati.":
          "Risultati preliminari delle ipotesi dichiarate. Non attestano il dimensionamento esecutivo o la conformità dell’impianto.",9,true);
        const input=righeInputDimensionamento(calcoli.dati);
        for(const sezione of calcoli.sezioni.filter(s=>calcoli.dati![s.id]!==undefined)){
          y-=8;
          testo(sezione.nome+" - "+(calcoli.scaduti?"da riesaminare":sezione.stato==="calcolato"?"calcolo disponibile":sezione.stato==="incompleto"?"dati da completare":"scelte da rivedere"),12,true);
          const risposta=calcoli.scaduti?null:rispostaInParole(sezione);
          if(risposta)testo(risposta,10,true);
          for(const r of input.filter(r=>r.sezione===sezione.id))testo(`${r.nome}: ${typeof r.valore==="number"?r.valore.toLocaleString("it-IT",{maximumSignificantDigits:12}):r.valore}${r.unita?" "+r.unita:""}`,9);
          testo("Criterio: "+sezione.criterio,9);
          for(const r of sezione.risultati)testo(`${r.nome}: ${num(r.valore)} ${r.unita}`,10,true);
          if(sezione.mancanti.length)testo("Dati mancanti: "+sezione.mancanti.join(", "),9);
          for(const problema of sezione.problemi)testo("Da rivedere: "+problema,9,true);
        }
      }
    }
    nuovaPagina(`${piano.livello.nome} - abaco del piano`, `${contaAperture(piano.stato).frase} / quota ${num(piano.livello.quota / 100)} m`, true);
    testo("PORTE E FINESTRE", 12, true);
    for (const a of piano.serramenti) {
      testo(`${a.codice} - ${a.tipo} ${num(a.larghezza)} x ${num(a.altezza)} cm | ${a.stanze}`, 11, true);
      const rilievo = [
        a.superficieApribileMq !== undefined && `Apribile ${num(a.superficieApribileMq)} m²`,
        a.superficieIlluminanteMq !== undefined && `Illuminante ${num(a.superficieIlluminanteMq)} m²`,
        a.luceNettaCm !== undefined && `Luce netta ${num(a.luceNettaCm)} cm`,
      ].filter(Boolean);
      if (rilievo.length) testo(rilievo.join(" / "));
      testo(`${a.sistema}; ${a.ante} ante; davanzale ${num(a.davanzale)} cm; ${a.stato}${a.stimata ? "; misure stimate" : ""}. Oscurante: ${a.oscurante}. Cassonetto: ${a.cassonetto}. Zanzariera: ${a.zanzariera}.`);
      y -= 7;
    }
    if (!piano.serramenti.length) testo("Nessuna apertura disegnata in questo piano.");
    const muri = piano.stato.muri;
    if (muri.length) {
      if (y < M + 78) nuovaPagina(`${piano.livello.nome} - abaco del piano (continua)`, nomeAmbito);
      y -= 9;
      testo("MURI", 12, true);
      for (const [i, m] of muri.entries()) {
        const colonna = i % 2, larghezza = utile / 2 - 10, x = M + colonna * (utile / 2 + 10);
        if (colonna === 0 && y < M + 32) nuovaPagina(`${piano.livello.nome} - abaco muri (continua)`, nomeAmbito);
        if (Math.floor(i / 2) % 2 === 0) pagina.drawRectangle({ x, y: y - 5, width: larghezza, height: 15, color: fondo });
        const lunghezza = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y) / 100;
        const dati = [`Parete ${i + 1}`, `L ${num(lunghezza)} m`, `sp. ${num(m.spessore)} cm`, `h ${num(m.altezza / 100)} m`,
          funzionePareteDaVerificare(m) ? "funzione da verificare" : m.tipo, (m.stato ?? "esistente").replace(/_/g, " "), m.origine === "stimata" ? "stima" : ""].filter(Boolean).join(" / ");
        pagina.drawText(ellissi(dati, larghezza - 11, 8.5), { x: x + 5, y, size: 8.5, color: grigio, font });
        if (colonna || i === muri.length - 1) y -= 15.5;
      }
      y -= 10;
    }
    for (const a of piano.stato.aree ?? []) testo(`Area esterna: ${a.nome || a.tipo.replace(/_/g, " ")} - ${num(areaPoligono(a.contorno) / 10_000)} m².`);
    const esterni = piano.stato.elementi.filter((e) => !TIPI_ARREDO_3D.has(e.tipo) &&
      !piano.stato.locali.some(l => e.localeId === l.id || (!e.localeId && puntoNelPoligono(e.posizione, l.contorno))));
    for (const e of esterni) testo(`Elemento fuori dai locali: ${e.tipo.replace(/_/g, " ")} - ${num(e.larghezza)} x ${num(e.profondita)} cm${e.altezza ? `; h ${num(e.altezza)} cm` : ""}.`);
    const arredi = piano.stato.elementi.filter(e => e.stato !== "da_demolire" && TIPI_ARREDO_3D.has(e.tipo))
      .map(e => ({ e, ambiente: piano.stato.locali.find(l => l.id === e.localeId)?.nome ??
        piano.stato.locali.find(l => puntoNelPoligono(e.posizione, l.contorno))?.nome ?? "Fuori dai locali" }))
      .sort((a, b) => a.ambiente.localeCompare(b.ambiente, "it") || nomeDelTipo(a.e.tipo).localeCompare(nomeDelTipo(b.e.tipo), "it"));
    if (arredi.length) {
      avanza(`Abaco arredi - ${piano.livello.nome}`);
      const intestazione = (prima: boolean) => {
        nuovaPagina(`${piano.livello.nome} - arredi e sanitari${prima ? "" : " (continua)"}`, `${arredi.length} elementi nel modello / ${nomeAmbito}`, prima);
        pagina.drawRectangle({ x: M, y: y - 8, width: utile, height: 24, color: blu });
        for (const [x, nome] of [[55, "AMBIENTE"], [194, "ELEMENTO E MODELLO"], [493, "L x P x H (cm)"], [627, "STATO"], [714, "COLORE"]] as const) {
          pagina.drawText(nome, { x: M + x, y, size: 8, font: bold, color: rgb(1, 1, 1) });
        }
        y -= 26;
      };
      intestazione(true);
      for (const [i, { e, ambiente }] of arredi.entries()) {
        if (y < M + 38) intestazione(false);
        if (i % 2 === 0) pagina.drawRectangle({ x: M, y: y - 16, width: utile, height: 30, color: fondo });
        disegnaSimboloAbaco(pagina, e, M + 7, y + 12, 41, 25);
        pagina.drawText(ellissi(ambiente, 128), { x: M + 55, y, size: 10, font, color: grigio });
        const base = e.etichetta?.trim() || nomeDelTipo(e.tipo);
        const scheda = modelloArredo(e.tipo, e.modello);
        const modello = scheda?.nome;
        const linkScheda = scheda?.schedaCostruttore ?? scheda?.schedaModello;
        pagina.drawText(ellissi(base, 278), { x: M + 194, y: modello ? y + 4 : y, size: 10, font: bold, color: nero });
        if (modello && modello !== base) pagina.drawText(ellissi(modello, linkScheda ? 186 : 278, 8), { x: M + 194, y: y - 8, size: 8, font, color: grigio });
        if (linkScheda) {
          const x = M + 388;
          pagina.drawText("Scheda tecnica", { x, y: y - 8, size: 8, font, color: blu });
          pagina.drawLine({ start: { x, y: y - 10 }, end: { x: x + 54, y: y - 10 }, thickness: .4, color: blu });
          pagina.node.addAnnot(doc.context.register(doc.context.obj({
            Type: "Annot", Subtype: "Link", Rect: [x - 3, y - 13, x + 59, y + 2],
            Border: [0, 0, 0], A: { S: "URI", URI: PDFString.of(linkScheda) },
          })));
        }
        pagina.drawText(`${num(e.larghezza)} x ${num(e.profondita)} x ${e.altezza === undefined ? "-" : num(e.altezza)}`, { x: M + 493, y, size: 9, font, color: nero });
        const assiStimati = (["larghezza", "profondita", "altezza"] as const).filter(asse => e[asse] !== undefined && origineMisura(e, asse) === "stimata");
        const etichetteAssi = { larghezza: "L", profondita: "P", altezza: "H" };
        const fonte = confrontoSchedaAuto(e, ["larghezza", "profondita", "altezza"]) ??
          (assiStimati.length ? `Ingombro stimato: ${assiStimati.map(asse => etichetteAssi[asse]).join(", ")}` : undefined);
        if (fonte) pagina.drawText(fonte, { x: M + 493, y: y - 10, size: 7, font, color: grigio });
        pagina.drawText(e.stato === "nuovo" ? "Nuovo" : "Esistente", { x: M + 627, y, size: 9, font, color: grigio });
        if (e.colore && /^#[0-9a-f]{6}$/i.test(e.colore)) {
          const n = Number.parseInt(e.colore.slice(1), 16);
          pagina.drawRectangle({ x: M + 721, y: y - 3, width: 12, height: 12, color: rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255),
            borderColor: rigaChiara, borderWidth: .6 });
        }
        y -= 30;
      }
    }
    for (const stanza of piano.stanze) {
      avanza(`Scheda ambiente - ${stanza.nome}`);
      nuovaPagina(stanza.nome, `${piano.livello.nome} / ${nomeAmbito}`, true);
      testo(`${num(stanza.pavimentoMq)} m² | h ${num(stanza.altezzaCm / 100)} m | volume ${num(stanza.volumeMc)} m³ | perimetro ${num(stanza.perimetroMl)} m`, 12, true);
      testo(`${stanza.vincoli.locale.rettangolare ? "Dimensioni interne" : "Ingombro massimo"}: ${num(stanza.vincoli.locale.larghezza_cm / 100)} x ${num(stanza.vincoli.locale.profondita_cm / 100)} m.`);
      testo(`Pareti nette ${num(stanza.paretiNetteMq)} m²; soffitto ${num(stanza.soffittoMq)} m²; battiscopa ${num(stanza.battiscopaMl)} m.${stanza.stimata ? " Misure stimate: da verificare." : ""}`);
      if (stanza.finiture !== "—") testo(stanza.finiture);
      if (comuni.pavimento) testo(`Pavimento comune applicato: ${descrizionePavimento(comuni.pavimento)}.`);
      const locale = piano.stato.locali.find(l => l.id === stanza.id);
      const elementi = piano.stato.elementi.filter(e => e.stato !== "da_demolire" &&
        (e.localeId === stanza.id || (!e.localeId && locale && puntoNelPoligono(e.posizione, locale.contorno))));
      if (elementi.length) {
        const quantita = new Map<string, number>();
        for (const e of elementi) {
          const modello = modelloArredo(e.tipo, e.modello)?.nome;
          let nome = e.etichetta?.trim() || modello || nomeDelTipo(e.tipo);
          if (e.tipo === "auto") {
            if (modello && nome !== modello) nome += ` (${modello})`;
            const origine = originePeggiore(origineMisura(e, "larghezza"), origineMisura(e, "profondita"));
            const misura = origine === "stimata" ? "stima" : origine === "da_documento" ? "da documento" : "da rilievo";
            const fonte = confrontoSchedaAuto(e, ["larghezza", "profondita"])?.toLocaleLowerCase("it-IT") ?? misura;
            nome += ` · ${num(e.larghezza)} × ${num(e.profondita)} cm (${fonte})`;
          }
          quantita.set(nome, (quantita.get(nome) ?? 0) + 1);
        }
        testo(`Elementi nel disegno: ${Array.from(quantita, ([nome, n]) => n > 1 ? `${n} × ${nome}` : nome).join(", ")}.`);
      }
      const conVeicoli = elementi.some(e => e.tipo === "auto");
      if (conVeicoli) testo("Ingombri dei veicoli in larghezza × lunghezza. Altezza e finiture nella vista 3D sono indicative.", 9);
      if (stanza.renders.length) testo(`Render AI in archivio: ${stanza.renders.length}.`);
      y -= 6;
      const { pngDaSvg } = await import("./render/renderDallaPianta");
      const idElementi = new Set(elementi.map(e => e.id));
      const arrediStanza = vistaIntera.elementi.filter(e => idElementi.has(e.id)).flatMap(e =>
        simboloElemento(e, "tecnico").flatMap(p => p.tipo === "poligono" ? [{
          punti: p.punti.map(q => ({ x: q.x, y: -q.y })), chiuso: p.chiuso, pieno: p.riempimento === "#333333",
        }] : []));
      const schema = await pngDaSvg(svgPiantaStanza(stanza.vincoli, { arredi: arrediStanza }), 1024);
      const foto = includi3D ? await risorsa(`Vista 3D di ${stanza.nome} (${piano.livello.nome})`, () => {
        const ambiente = pianta.locali.find(l => l.id === stanza.id);
        if (conVeicoli && ambiente) {
          // In un box l'obiettivo ad altezza d'occhi può cadere a ridosso del cofano.
          // La vista aperta mostra entrambi i lati del posto auto e la distanza tra i mezzi.
          const piantaAmbiente: PiantaPer3D = { locali: [ambiente], muri: [], aperture: [], elementi: pianta.elementi.filter(e => idElementi.has(e.id)) };
          const scena = costruisciScena(piantaAmbiente, { vista: vista3D, soffitto: false, elementi: true });
          return catturaVistaProgetto({ pianta: piantaAmbiente, scena, telecamera: vistaGiroIntorno(scena.limiti, 1.5),
            vista: vista3D, soffitto: false, larghezza: 1200, altezza: 800 });
        }
        if (ambiente && ["disimpegno", "corridoio", "lavanderia", "ripostiglio"].includes(ambiente.destinazione)) {
          // In un andito o vano tecnico la camera interna può vedere soltanto
          // la parete di fronte. Lo spaccato mostra il vano e i suoi impianti
          // senza cambiare geometria del progetto o inquadrature dei render.
          const vista = preparaVistaCliente(pianta, {
            tipo: "spaccato", localeId: stanza.id, vista: vista3D, paretiBasse: true, aspetto: 1.5,
          });
          return catturaVistaProgetto({ ...vista, vista: vista3D, soffitto: false, larghezza: 1200, altezza: 800 });
        }
        return catturaVistaProgetto({ pianta, telecamera: vistaInternaArredata(pianta, stanza.id, { vista: vista3D }), vista: vista3D, larghezza: 1200, altezza: 800 });
      }) : null;
      if (y < M + 170) nuovaPagina(`${stanza.nome} - pianta e 3D`, piano.livello.nome);
      pagina.drawText("Pianta arredata", { x: M, y, size: 11, font: bold, color: blu });
      const xTavola = M + 106;
      pagina.drawText("Apri tavola in scala", { x: xTavola, y, size: 9, font, color: blu });
      pagina.drawLine({ start: { x: xTavola, y: y - 2 }, end: { x: xTavola + font.widthOfTextAtSize("Apri tavola in scala", 9), y: y - 2 }, thickness: .5, color: blu });
      pagina.node.addAnnot(doc.context.register(doc.context.obj({
        Type: "Annot", Subtype: "Link", Rect: [xTavola - 4, y - 5, xTavola + 86, y + 12],
        Border: [0, 0, 0], Dest: [tavolaDelPiano.ref, "Fit"],
      })));
      if (foto) pagina.drawText(bozza ? "Anteprima 3D stimata" : conVeicoli ? "Vista 3D del garage" : "Vista 3D dell’ambiente", { x: M + utile * .45, y, size: 11, font: bold, color: blu });
      y -= 12;
      const spazio = y - M;
      await immagine(new Uint8Array(await schema.arrayBuffer()), M, y, foto ? utile * .43 : utile, spazio);
      if (foto) await immagine(new Uint8Array(await foto.arrayBuffer()), M + utile * .45, y, utile * .55, spazio, true);
      if (includi3D && locale && eAmbienteInterno(locale)
        && ["soggiorno", "cucina", "camera", "bagno", "studio"].includes(locale.destinazione)
        && elementi.some(e => TIPI_ARREDO_3D.has(e.tipo))) {
        avanza(`Spaccato arredato - ${stanza.nome}`);
        const spaccato = await risorsa(`Spaccato arredato di ${stanza.nome}`, () => {
          const vista = preparaVistaCliente(pianta, {
            tipo: "spaccato", localeId: stanza.id, rotazione: locale.destinazione === "bagno" ? 95 : 0,
            vista: vista3D, paretiBasse: true, aspetto: 1.5,
          });
          return catturaVistaProgetto({ ...vista, vista: vista3D, soffitto: false,
            elementi: true, larghezza: 1440, altezza: 960, aspetto: aspettoPreliminare });
        });
        if (spaccato) {
          vistePiano3D++;
          nuovaPagina(`${stanza.nome} - spaccato arredato`,
            bozza ? "Anteprima 3D stimata degli arredi e dei sanitari nella versione selezionata"
              : "Arredi e sanitari della versione selezionata", true);
          await immagine(new Uint8Array(await spaccato.arrayBuffer()), M, y, utile, y - M, true);
        }
      }
      for (const [nRender, render] of stanza.renders.entries()) {
        if (render.scelte) {
          nuovaPagina(`${stanza.nome} - scelte del render ${nRender + 1}`, `${piano.livello.nome} / ${new Date(render.created_at).toLocaleDateString("it-IT")}`);
          const cfg = render.scelte;
          testo(`Qualità del render: ${cfg.qualita_render === "alta" ? "Alta" : "Standard"}.`, 10, true);
          if (coloriContraddittori(cfg).length) testo("Configurazione storica da verificare: il nome colore contiene un codice diverso dal selettore. I valori originali sono riportati sotto; questa incongruenza viene ora fermata prima di generare un nuovo render.", 10, true);
          const leggi = (k: string) => cfg[k] && typeof cfg[k] === "object" ? cfg[k] as Record<string, unknown> : {};
          const pavimento = leggi("pavimento"), infissi = leggi("infissi_progetto");
          const eccezione = leggi("eccezioni_materiali_progetto").pavimento === true;
          if (pavimento.attivo) testo(`${eccezione ? "Eccezione al pavimento comune per questo render" : "Pavimento"}: ${descrizionePavimento(pavimento as never)}.`, 11, true);
          if (infissi.profilo && infissi.colore) testo(`Infissi: ${PROFILI_PROGETTO[infissi.profilo as keyof typeof PROFILI_PROGETTO] ?? ""} - ${COLORI_INFISSI_PROGETTO[infissi.colore as keyof typeof COLORI_INFISSI_PROGETTO]?.nome ?? ""}.`);
          for (const riga of descriviScelteFascicolo(cfg)) testo(riga);
          const richieste = richiesteFascicolo(cfg.note_libere);
          if (richieste) testo(`Richieste: ${richieste}`);
          const campioni = selectedRoomVisuals(cfg).filter((s) => !["style", "floor_pattern", "floor_finish", "floor_skirting"].includes(s.group));
          const nomi: Record<string, string> = { floor_type: "Pavimento", window_profile: "Infissi", paint_finish: "Pittura", wallpaper_pattern: "Carta da parati", cladding_type: "Rivestimento", furniture_material: "Arredo", ceiling_type: "Soffitto", lighting_type: "Illuminazione", curtain_type: "Tende", kitchen_front: "Frontali cucina", kitchen_worktop: "Piano cucina", kitchen_handle: "Maniglie" };
          let topCampioni = y - 22, primaRiga = 0;
          for (let c = 0; c < campioni.length; c++) {
            if (c % 3 === 0 && topCampioni - Math.floor((c - primaRiga) / 3) * 200 < M + 185) {
              nuovaPagina(`${stanza.nome} - campioni del render ${nRender + 1}`, "Materiali scelti per questa immagine");
              topCampioni = y - 8; primaRiga = c;
            }
            const s = campioni[c], colonna = c % 3, riga = Math.floor((c - primaRiga) / 3);
            const foto = makeReferenceImage(s.photo!.folder, s.photo!.filename, s.label);
            const img = await risorsa(`Campione ${s.label} - ${stanza.nome}`, () => caricaFoto(foto.url, 15_000));
            if (!img) continue;
            const x = M + colonna * utile / 3, top = topCampioni - riga * 200;
            await immagine(img.dati, x, top, utile / 3 - 18, 155, true);
            pagina.drawText(pulito(`${nomi[s.group] ?? "Campione"}: ${s.label}`).slice(0, 40), { x, y: top - 176, size: 9, font: bold, color: nero });
          }
        }
        const sorgente = d.leggiSorgente && render.original_photo_url ? await risorsa(`Immagine di partenza - ${stanza.nome}`, () => d.leggiSorgente!(render)) : null;
        const personali = d.leggiCampioniPersonali ? await risorsa(`Campioni personali - ${stanza.nome}`, () => d.leggiCampioniPersonali!(render)) ?? [] : [];
        for (const [i, tavola] of personali.entries()) {
          nuovaPagina(`${stanza.nome} - prodotti selezionati`, `Campioni fotografici utilizzati per il render ${nRender + 1} / tavola ${i + 1}`);
          await immagine(tavola, M, y, utile, y - M, true);
        }
        for (const [i, url] of (render.result_urls ?? []).entries()) {
        avanza(`Render AI - ${stanza.nome}`);
        const img = await risorsa(`Render AI - ${stanza.nome} (${piano.livello.nome}), immagine ${i + 1}`, () => caricaFoto(url, 20_000));
        if (!img) continue;
        immaginiRender++;
        nuovaPagina(`${stanza.nome} - render AI`, `${piano.livello.nome} / ${nomeAmbito} / ${new Date(render.created_at).toLocaleDateString("it-IT")}${(render.result_urls?.length ?? 0) > 1 ? ` / Variante ${i + 1}` : ""}`, true);
        if (sorgente) {
          const colonna = 230, top = y - 22;
          pagina.drawText(render.planimetria?.partenza === "vista_3d" ? "MODELLO 3D DI PARTENZA" : "FOTO DI PARTENZA", { x: M, y, size: 9, font: bold, color: blu });
          pagina.drawText("RISULTATO AI", { x: M + colonna + 22, y, size: 9, font: bold, color: blu });
          await immagine(sorgente, M, top, colonna, 170, true);
          await immagine(img.dati, M + colonna + 22, top, utile - colonna - 22, top - M, true);
          y = top - 196;
          testo("La stessa inquadratura", 11, true, colonna);
          testo("La sorgente qui accanto è quella realmente usata per questo render. Puoi confrontare aperture, arredi e disposizione.", 10, false, colonna);
          testo(`${num(stanza.pavimentoMq)} m² | h ${num(stanza.altezzaCm / 100)} m`, 10, true, colonna);
        } else {
          await immagine(img.dati, M, y, utile, y - M, true);
        }
        }
      }
    }
    const finiturePiano = await tavolaBattiscopa(piano.stato, `${d.titolo} - ${piano.livello.nome}`);
    if (finiturePiano) {
      indice.push({ titolo: `Finiture e battiscopa - ${piano.livello.nome}`, pagina: doc.getPageCount() + 1 });
      await aggiungiPdf(finiturePiano);
    }
    for (const ambito of ["riscaldamento", "reti"] as const) {
      const impianti = await accodaFoglioImpianti(null, piano.stato, { formato: "A4", ambito, mostraNumeroFoglio: false, intestazione: `${d.titolo} - ${piano.livello.nome}` });
      if (!impianti) continue;
      indice.push({ titolo: `${TAVOLE_IMPIANTI[ambito]} - ${piano.livello.nome}`, pagina: doc.getPageCount() + 1 });
      await aggiungiPdf(impianti.dati);
    }
  }
  for (const visuale of visita) {
    avanza(`Render dalla vista 3D - ${visuale.nome}`);
    if (visuale.presentazioneCliente) {
      const qualita = visuale.presentazioneCliente === "render" ? "Render fotorealistico" : "Anteprima 3D";
      nuovaPagina(visuale.nome, [visuale.piano, nomeAmbito, qualita].join(" / "), true);
      await immagine(new Uint8Array(await visuale.render.arrayBuffer()), M, y, utile, y - M - 16, true);
      immaginiRender++;
      continue;
    }
    nuovaPagina(`${visuale.nome} - render dalla vista 3D`,
      [visuale.piano, nomeAmbito, new Date(visuale.data).toLocaleDateString("it-IT")].join(" / "), true);
    const intervallo = 20, colonna = (utile - intervallo) / 2, top = y - 15;
    const altezzaFoto = Math.min(310, top - M - 48);
    pagina.drawText("INQUADRATURA 3D", { x: M, y, size: 9, font: bold, color: blu });
    pagina.drawText("RENDER FOTOREALISTICO", { x: M + colonna + intervallo, y, size: 9, font: bold, color: blu });
    const h3d = await immagine(new Uint8Array(await visuale.anteprima.arrayBuffer()), M, top, colonna, altezzaFoto, true);
    const hRender = await immagine(new Uint8Array(await visuale.render.arrayBuffer()), M + colonna + intervallo, top, colonna, altezzaFoto, true);
    y = top - Math.max(h3d, hRender) - 19;
    testo("Confronto con il modello 3D dalla stessa inquadratura. Il render è indicativo.",10);
    if (visuale.riscontri?.length) {
      y-=8;
      testo("Misure e aperture del modello",11,true);
      for(const r of visuale.riscontri) {
        testo([r.nome,r.dato,r.avviso].filter(Boolean).join("  /  "),10,!!r.avviso);
      }
    }
    immaginiRender++;
  }
  {
    for (const piano of piani) {
      const superfici = piano.stato.superficiFiniture ?? [];
      if (superfici.length) {
        indice.push({ titolo: `Superfici e stratigrafie - ${piano.livello.nome}`, pagina: doc.getPageCount() + 1 });
        const misure = misuraSuperficiFiniture(superfici, piano.stato);
        for (const [idx, superficie] of superfici.entries())
          schedaFinituraEditoriale(doc, font, bold, superficie, misure[idx], piano.livello.nome, Object.fromEntries([...piano.stato.locali, ...(piano.stato.aree ?? [])].map(l => [l.id, l.nome])));
      }
      const interventi = piano.livello.proposte.find(p => p.id === propostaId)?.interventiEdilizi ?? [];
      for (const intervento of interventi) {
        const completo = completezzaInterventoEdilizio(intervento, piano.stato);
        nuovaPagina(intervento.titolo, `${piano.livello.nome} / ${schedaIntervento(intervento.famiglia).nome} / ${completo.stato}`, true);
        testo(`Stato esistente documentato: ${intervento.condizioneEsistente || "da rilevare"}`, 10);
        testo(`Oggetti collegati: ${intervento.oggetti.map(o => o.tipo + " " + o.id).join(", ") || "nessuno"}`, 9);
        testo(`Porzioni disegnate: ${intervento.geometrie.length}; nodi ${intervento.nodi.length}; tratti ${intervento.tratti.length}`, 9);
        for (const [nome, valore] of Object.entries(intervento.datiTecnici)) testo(`${nome}: ${String(valore)}`, 9);
        for (const r of computaInterventiEdilizi([intervento], piano.stato)) {
          testo(`${r.descrizione}: ${r.quantita === null ? "da quantificare" : num(r.quantita) + " " + r.unita}${r.quantitaIndicativa ? " (indicativa, da verificare)" : ""}`, 10, true);
          testo([r.formula, ...r.fonti, ...r.controlli].join(" / "), 9);
        }
        for (const l of intervento.lavorazioni.filter(l => l.scelta !== "prevista")) testo(`${l.scelta}: ${l.id}; ${l.motivazione || "motivazione da completare"}`, 9);
        for (const nodo of intervento.nodi) testo(`Nodo ${nodo.nome}: X ${num(nodo.posizione.x)} / Y ${num(nodo.posizione.y)} cm; quota ${nodo.quotaCm === undefined ? "da rilevare" : num(nodo.quotaCm) + " cm"}; ruolo ${nodo.ruolo || "da definire"}; origine ${nodo.origine}; fonte ${nodo.fonte || "da documentare"}`, 9);
        for (const tratto of intervento.tratti) testo(`Tratto ${tratto.id}: ${tratto.daId} - ${tratto.aId}; diametro ${tratto.diametroMm === undefined ? "da dimensionare" : num(tratto.diametroMm) + " mm"}; materiale ${tratto.materiale || "da definire"}; quote ${tratto.quotaInizioCm ?? "?"} - ${tratto.quotaFineCm ?? "?"} cm; scavo ${tratto.larghezzaScavoCm ?? "?"} x ${tratto.profonditaScavoCm ?? "?"} cm; ripristino ${tratto.larghezzaRipristinoCm ?? "?"} cm; origine ${tratto.origine}; fonte ${tratto.fonte || "da documentare"}`, 9);
        for (const v of intervento.verifiche) testo(`${v.nome}: ${v.esito}; ${v.fonte || "fonte mancante"}; data ${v.data ?? "da definire"}; scadenza ${v.scadenza ?? "da definire"}`, 9);
        for (const e of intervento.evidenze) testo(`${e.tipo}: ${e.titolo} / ${e.riferimento}`, 9);
        if (intervento.riscontro) testo(`Riscontro tecnico: ${intervento.riscontro.tecnico} / ${intervento.riscontro.riferimento} / ${intervento.riscontro.data}`, 9);
        if (intervento.installato) testo(`Installato: elemento ${intervento.installato.elementoId}, versione ${intervento.installato.versioneModello}; matricola ${intervento.installato.matricola}; impianto ${intervento.installato.impiantoId ?? "da collegare"}; verbale ${intervento.installato.verbaleId ?? "da collegare"}. Esistenza e permessi dei collegamenti si verificano aprendo l'archivio del gestionale.`, 9);
        for (const problema of completo.mancanti) testo(`Da completare prima dell'esecuzione: ${problema}`, 9, true);
        for (const problema of completo.chiusuraMancante) testo(`Consegna: ${problema}`, 9);
      }
    }
  }
  if (propostaId) {
    const { importiLavorazioni, studioVariante, vociNelTotale } = await import("./studioImmobiliare");
    const originali = studioVariante(d.documento, propostaId).righe;
    const righe = d.fontiPrezzi ? conPrezziProposti(originali, d.fontiPrezzi) : originali.map((r): typeof r => ({ ...r, prezzo: undefined }));
    if (righe.length) {
      avanza("Lavorazioni e quantità della variante");
      nuovaPagina("Lavorazioni e quantità", `${nomeAmbito} / Misure a partire dal progetto`, true);
      for (const riga of righe) {
        if (y < M + 64) nuovaPagina("Lavorazioni e quantità (continua)", nomeAmbito);
        const quantita = riga.quantita === null ? "Da quantificare" : `${num(riga.quantita)} ${riga.unita}${riga.stimata ? " (stima)" : ""}`;
        testo(`${riga.descrizione} · ${quantita}`, 11, true);
        testo([riga.piano, riga.fase, riga.criterio].filter(Boolean).join(" / "), 9);
        if (riga.prezzo) testo(`Prezzo unitario ${num(riga.prezzo.importo)} €/${riga.prezzo.unita}${riga.quantita === null ? "" : ` / importo ${euro(riga.quantita * riga.prezzo.importo)}`} / ${riga.prezzo.fonte}${riga.prezzo.tariffa && !riga.prezzo.fonte.includes(riga.prezzo.tariffa) ? ` ${riga.prezzo.tariffa}` : ""}`, 9);
        y -= 8;
      }
      const daFare = vociNelTotale(righe), opzioni = righe.filter((r) => r.aParte && r.prezzo && r.quantita !== null);
      const quotate = daFare.filter((r) => r.prezzo && r.quantita !== null);
      if (quotate.length) {
        if (y < M + 50) nuovaPagina("Lavorazioni e quantità (continua)", nomeAmbito);
        const fuori = daFare.length - quotate.length;
        testo(`Importo delle voci quotate: ${euro(quotate.reduce((s, r) => s + Math.round(r.quantita! * r.prezzo!.importo * 100) / 100, 0))}${fuori ? ` · ${fuori} ${fuori === 1 ? "voce" : "voci"} senza prezzo o senza quantità` : ""}`, 12, true);
        if (opzioni.length) testo(`Opere a parte, fuori dal totale: ${euro(importiLavorazioni(opzioni).importo ?? 0)}`, 10);
        if (quotate.some((r) => r.prezzo!.fonte === FONTE_INDICATIVA)) testo("I prezzi indicativi sono ordini di grandezza (fornitura e posa, 2026): vanno confermati prima di un preventivo.", 9);
      }
      const previsione = d.fontiPrezzi ? previsioneLavori(righe) : null;
      if (previsione?.lavori) {
        avanza("Previsione di costi e tempi");
        nuovaPagina("Previsione dei lavori", `${nomeAmbito} / Stima da rese tipiche di una squadra di due persone: un ordine di grandezza, non un consuntivo`, true);
        testo(`Spesa probabile ${euro(previsione.intervallo.probabile)} · da ${euro(previsione.intervallo.minimo)} a ${euro(previsione.intervallo.massimo)}`, 13, true);
        testo(`Durata ${giorni(previsione.giorniCalendario)} di calendario: ${giorni(previsione.giorniLavoro)} di squadra${previsione.giorniAttesa ? `, ${previsione.giorniAttesa} di attesa` : ""} · Manodopera ${euro(previsione.manodopera)}, materiali ${euro(previsione.materiali)}`, 10);
        y -= 10;
        testo("Per fase", 12, true);
        for (const f of previsione.fasi) {
          if (y < M + 45) nuovaPagina("Previsione dei lavori (continua)", nomeAmbito);
          testo(`${f.fase}: ${euro(f.importo)} · ${giorni(f.giorni)}`, 11, true);
          testo(`Manodopera ${euro(f.manodopera)}, materiali ${euro(f.materiali)}${f.attesa ? ` / parte dopo ${f.attesa} giorni: ${f.perche}` : ""}`, 9);
          y -= 3;
        }
        const altre = previsione.lavori - previsione.fasi.reduce((s, f) => s + f.importo, 0);
        if (altre > 0.5) testo(`Altre voci quotate, senza stima dei tempi: ${euro(altre)}`, 10);
        testo(`Lavori: ${euro(previsione.lavori)}`, 11, true);
        y -= 10;
        if (y < M + 90) nuovaPagina("Previsione dei lavori (continua)", nomeAmbito);
        testo("Costi in più", 12, true);
        for (const e of previsione.extra) { if (y < M + 45) nuovaPagina("Previsione dei lavori (continua)", nomeAmbito); testo(`${e.nome}: ${euro(e.importo)} (${e.regola})`, 11, true); testo(e.perche, 9); y -= 3; }
        if (y < M + 70) nuovaPagina("Previsione dei lavori (continua)", nomeAmbito);
        testo(`Totale previsto: ${euro(previsione.totale)}`, 13, true);
        const note = [
          previsione.indicativi ? `${previsione.indicativi} ${previsione.indicativi === 1 ? "voce ha" : "voci hanno"} un prezzo indicativo: l'intervallo tiene conto di un ±${previsione.intervallo.incertezzaPct}% sui lavori.` : "",
          previsione.fuori.senzaPrezzo + previsione.fuori.senzaQuantita ? `${previsione.fuori.senzaPrezzo + previsione.fuori.senzaQuantita} voci sono fuori dal conto perché senza prezzo o senza quantità.` : "",
          "Spese generali e utile sono già nei prezzi delle voci. Gli importi a corpo sono valori tipici, da correggere nel computo.",
        ].filter(Boolean);
        y -= 6;
        for (const n of note) testo(n, 9);
      }
    }
  }
  avanza("Prospetti, sezioni e riepilogo");
  const prospetti = pianiProspetto(d.documento, d.ambito);
  if (prospetti.some((p) => p.stato.muri.length)) {
    indice.push({ titolo: "Prospetti e sezioni", pagina: doc.getPageCount() + 1 });
    const disegni = disegniDellaTavola(piani[0]?.stato, undefined, prospetti, { nord: d.documento.nord, tagli: tagliPerFascicolo(piani) });
    const normale = impaginaDisegni(disegni, "A4"), compatto = impaginaDisegni(disegni, "A4", 100);
    const scala = normale.fogli - compatto.fogli >= 2 ? compatto.scala : normale.scala;
    await aggiungiPdf((await accodaTavole(null, disegni, { formato: "A4", scala, intestazione: d.titolo, mostraNumeroFoglio: false })).dati);
  }
  const sorgenteLetta = d.documento.letturaDocumento?.sorgente;
  const sorgente = sorgenteLetta ?? d.originaleDiRiferimento;
  if (sorgente) {
    const originale = await risorsa(`Documento originale - ${sorgente.nome}`, async () => {
      const bytes = await d.leggiDocumentoOriginale?.();
      return bytes?.length ? incorporaImmagine(bytes) : null;
    });
    if (originale) {
      const foglio = sorgenteLetta?.foglio ?? { x: 0, y: 0, larghezza: 1, altezza: 1 };
      const w = originale.width * foglio.larghezza, h = originale.height * foglio.altezza;
      nuovaPagina(sorgenteLetta ? "Documento originale della planimetria" : "Planimetria di riferimento", sorgente.nome, true, h > w);
      const scala = Math.min((pagina.getWidth() - 2 * M) / w, (y - M) / h);
      const sinistra = (pagina.getWidth() - w * scala) / 2;
      pagina.pushOperators(pushGraphicsState(), rectangle(sinistra, y - h * scala, w * scala, h * scala), clip(), endPath());
      pagina.drawImage(originale, {
        x: sinistra - foglio.x * originale.width * scala, y: y - (1 - foglio.y) * originale.height * scala,
        width: originale.width * scala, height: originale.height * scala,
      });
      pagina.pushOperators(popGraphicsState());
      const affacci = sorgenteLetta ? verificheDelDocumento(d.documento).filter(v => v.id.startsWith("affaccio-raster-") && v.zoneFoto?.length) : [];
      if (affacci.length) {
        nuovaPagina("Affacci da riscontrare sulla tavola", "I riquadri individuano i doppi tratti esterni. Destinazione, accessibilità e superfici richiedono un riscontro.", true, h > w);
        const k = Math.min((pagina.getWidth() - 2 * M) / w, (y - M) / h);
        const x = (pagina.getWidth() - w * k) / 2, top = y;
        const origineX = x - foglio.x * originale.width * k, origineY = top - (1 - foglio.y) * originale.height * k;
        pagina.pushOperators(pushGraphicsState(), rectangle(x, top - h * k, w * k, h * k), clip(), endPath());
        pagina.drawImage(originale, { x: origineX, y: origineY, width: originale.width * k, height: originale.height * k });
        for (const [i, v] of affacci.entries()) for (const z of v.zoneFoto!) {
          const zx = origineX + z.x * originale.width * k, zy = origineY + (1 - z.y - z.altezza) * originale.height * k;
          const zw = z.larghezza * originale.width * k, zh = z.altezza * originale.height * k;
          pagina.drawRectangle({ x: zx, y: zy, width: zw, height: zh, borderWidth: 1.8, borderColor: blu });
          pagina.drawRectangle({ x: zx, y: zy + zh - 13, width: 20, height: 13, color: blu });
          pagina.drawText(String(i + 1), { x: zx + 4, y: zy + zh - 10, size: 9, font: bold, color: rgb(1, 1, 1) });
        }
        pagina.pushOperators(popGraphicsState());
      }
    }
  }
  if (d.documento.letturaDocumento) {
    const aperte = new Set(controllo.daVerificare.map(v => v.id));
    nuovaPagina("Verifiche del documento", aperte.size ? `${aperte.size} controlli da completare su questa versione` : "Conferme riferite alla geometria di questa versione", true);
    for (const v of verificheDelDocumento(d.documento)) {
      testo(v.descrizione, 10, true);
      if (v.valoriLettiCm?.length) testo(`Letture iniziali (cm): ${v.valoriLettiCm.map(num).join(" / ")}.`);
      if (aperte.has(v.id)) { testo(v.conferma ? "Conferma da rinnovare dopo le modifiche." : "Da verificare."); y -= 8; continue; }
      if (v.conferma?.valoreCm !== undefined) testo(`Misura verificata: ${num(v.conferma.valoreCm)} cm.`);
      if (v.conferma?.nota) testo(`Verifica: ${v.conferma.nota}`);
      if (v.conferma?.quando) testo(`Confermata il ${new Date(v.conferma.quando).toLocaleDateString("it-IT")}.`, 8);
      y -= 8;
    }
  }
  const urbanistica = d.documento.urbanistica;
  if (urbanistica && (urbanistica.fonti.length || urbanistica.regole.length || urbanistica.riscontriTecnici?.length)) {
    const varianteId = d.ambito.startsWith("progetto:") ? d.ambito.slice(9) : "";
    nuovaPagina("Fonti e riscontri del fascicolo", `Versione ${d.versione} / ${nomeAmbito}`, true);
    for (const f of urbanistica.fonti) {
      testo([f.ruoloTavola && RUOLI_TAVOLA[f.ruoloTavola],f.titolo].filter(Boolean).join(" - "),11,true);
      testo([f.ente,f.versione,`Acquisito il ${f.acquisitaIl}`,f.efficaceDal && `Efficacia dichiarata dal ${f.efficaceDal}`,f.inquadramento && `Confronto con PDF, pagina ${f.inquadramento.pagina}`].filter(Boolean).join(" | "));
      if (f.url) testo(f.url,9);
      if (f.allegato) testo(`Allegato in archivio - ${f.allegato.nome}`,9);
      y -= 5;
    }
    if (varianteId) {
      const giorno = new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Rome"});
      for (const e of valutaUrbanistica(d.documento,varianteId,urbanistica,giorno)) {
        const regola = urbanistica.regole.find(r=>r.id===e.regolaId);
        if (!regola) continue;
        testo(`${DATI_URBANISTICI[regola.metrica]} - ${e.stato}`,11,true);
        testo(`${regola.riferimento} | ${regola.condizione}`);
        testo(e.dato);
      }
      for (const r of urbanistica.riscontriTecnici ?? []) {
        if (r.varianteId!==varianteId) continue;
        const titolo = RISCONTRI_TECNICI[r.criterio];
        const attuale = firmaRiscontroTecnico(d.documento,r)===r.firma;
        testo(`${titolo} - ${attuale ? r.esito==="criticita" ? "Criticità" : r.esodo?.simulazione ? "Collaudo registrato" : "Riscontro registrato" : "Da rinnovare"}`,11,true);
        testo([d.documento.livelli.find(l=>l.id===r.livelloId)?.nome,r.tecnico,r.data,urbanistica.fonti.find(f=>f.id===r.fonteId)?.titolo].filter(Boolean).join(" | "));
        testo(r.riferimento);
      }
    }
  }
  // La lista della spesa dalla pianta: quantità, confezioni e come sono calcolate (23/11/2026).
  // Come nel pannello: in una variante i materiali sono per le stanze che cambiano.
  const stanzeMateriali = stanzeFabbisogno(d.documento, d.ambito);
  const toccate = stanzeMateriali.filter((s) => s.toccata);
  const { riscontriPavimenti } = await import("./studioImmobiliare");
  const materiali = fabbisognoMateriali(d.documento, d.ambito, {}, {
    misurePavimenti: riscontriPavimenti(d.documento, d.ambito),
    stanze: toccate.length ? toccate.map(s=>s.id) : undefined,
  });
  if (materiali.length) {
    avanza("Materiali da comprare");
    nuovaPagina("Materiali da comprare", `${nomeAmbito} · ${toccate.length ? `stanze che cambiano: ${toccate.map((s) => s.nome).join(", ").slice(0, 90)}` : "tutta la casa"} · rese tipiche, da confermare`, true);
    for (const f of FASI_FABBISOGNO.filter((f) => materiali.some((r) => r.fase === f.id))) {
      if (y < M + 90) nuovaPagina("Materiali da comprare (continua)", nomeAmbito);
      testo(f.nome, 12, true);
      testo(f.posa);
      y -= 4;
      for (const r of materiali.filter((r) => r.fase === f.id)) {
        if (y < M + 45) nuovaPagina("Materiali da comprare (continua)", nomeAmbito);
        testo(`${r.materiale}: ${r.quantita.toLocaleString("it-IT")} ${r.unita}${r.confezioni ? ` · ${r.confezioni.nome}` : ""}`, 11, true);
        testo(r.come);
        y -= 4;
      }
      y -= 6;
    }
  }
  nuovaPagina("Riepilogo e punti da verificare", nomeAmbito, true);
  if (bozza && controllo.problemi.length) { testo("Correzioni aperte sul modello", 12, true); for (const problema of controllo.problemi) testo(problema); y -= 10; }
  const dalDocumento = controlliDalDocumento(d.documento);
  if (dalDocumento.length) { testo("Controlli dal documento originale", 12, true); for (const avviso of dalDocumento) testo(avviso); y -= 10; }
  for (const p of piani) {
    testo(`${p.livello.nome}: ${p.stanze.length} ambienti, ${num(p.stato.locali.filter(eAmbienteInterno).reduce((n, s) => n + areaPoligono(s.contorno) / 10000, 0))} m² interni, ${contaAperture(p.stato).frase}.`, 11, true);
    for (const a of p.stato.aree ?? []) testo(`Area esterna: ${a.nome || a.tipo.replace(/_/g, " ")}.`);
  }
  if (riscontri3D.length) {
    y -= 10;
    testo("Aperture e geometria 3D da confrontare con la tavola", 12, true);
    for (const avviso of new Set(riscontri3D)) testo(avviso);
    y -= 10;
  }
  // Con il nome del controllo e le misure: senza, «Soggiorno: la superficie risulta insufficiente»
  // sembrava parlare della stanza, mentre parlava delle finestre (23/11/2026).
  for (const v of verificaPianta(d.documento, d.ambito).filter((v) => v.esito !== "ok")) testo(rigaVerificaFascicolo(v));
  if (avvisi.size) {
    nuovaPagina("Immagini e allegati da recuperare", "Risorse che non è stato possibile leggere durante l’esportazione", true);
    for (const nome of avvisi) testo(nome, 11);
  }
  // L'indice si inserisce alla fine: i rimandi tengono conto di tutte le pagine reali, anche quelle paginate automaticamente.
  if (sintesi) {
    for(const [i,v] of anteprimeSintesi.slice(0,2).entries()){
      const x=M+i*(utile+16)/2, w=(utile-16)/2;
      const k=Math.min(w/v.immagine.width,146/v.immagine.height);
      sintesi.drawRectangle({x,y:66,width:w,height:146,color:fondo});
      sintesi.drawImage(v.immagine,{x:x+(w-v.immagine.width*k)/2,y:66+(146-v.immagine.height*k)/2,
        width:v.immagine.width*k,height:v.immagine.height*k});
      sintesi.drawText(ellissi(v.titolo,w-12,11),{x,y:50,font:bold,size:10,color:blu});
      sintesi.node.addAnnot(doc.context.register(doc.context.obj({
        Type:"Annot", Subtype:"Link", Rect:[x,46,x+w,212], Border:[0,0,0], Dest:[v.foglio.ref,"Fit"],
      })));
    }
  }
  const nIndice = Math.max(1, Math.ceil(indice.length / 42));
  const fogliIndice = Array.from({ length: nIndice }, (_, i) => doc.insertPage(1 + i, [W, H]));
  for (let i = 0; i < nIndice; i++) {
    pagina = fogliIndice[i];
    const top = testataEditoriale(pagina,font,bold,i ? "Indice - continua" : "Indice del fascicolo",
      "Seleziona una voce per aprire la relativa tavola.", "NAVIGAZIONE");
    const voci = indice.slice(i*42,(i+1)*42);
    const righe = voci.length > 21 ? Math.ceil(voci.length/2) : 21;
    const w = voci.length > 21 ? (utile-16)/2 : utile;
    for (const [r, voce] of voci.entries()) {
      const x = M + Math.floor(r/righe)*(w+16);
      y = top - (r%righe)*19;
      if ((r%righe)%2 === 0) pagina.drawRectangle({ x, y: y - 5, width:w, height:18, color:fondo });
      pagina.drawText(ellissi(voce.titolo, w - 52, 10), { x:x+8, y, size:10, font, color:blu });
      const numero = voce.pagina + nIndice;
      pagina.drawText(String(numero), { x:x+w-10-bold.widthOfTextAtSize(String(numero),10), y, size:10, font:bold, color:COLORI_PDF.verde });
      const link = doc.context.obj({ Type:"Annot", Subtype:"Link", Rect:[x,y-5,x+w,y+13],
        Border:[0,0,0], Dest:[doc.getPage(numero-1).ref,"Fit"] });
      pagina.node.addAnnot(doc.context.register(link));
    }
  }
  const pagine = doc.getPageCount();
  doc.getPages().forEach((p, i) => {
    footerEditoriale(p, font, bold, { titolo: d.titolo, versione: d.versione, bozza, numero: `${i + 1} / ${pagine}` });
    if (i === 0 || i > nIndice) {
      const x = p.getWidth() - M - 91;
      p.drawText("Indice", { x, y: 16, size: 8, font: bold, color: blu });
      p.node.addAnnot(doc.context.register(doc.context.obj({
        Type: "Annot", Subtype: "Link", Rect: [x - 7, 4, x + 34, 25], Border: [0, 0, 0], Dest: [fogliIndice[0].ref, "Fit"],
      })));
    }
  });
  return { dati: await doc.save(), pagine, immaginiRender, vistePiano3D, avvisi: avvisi.size };
}
