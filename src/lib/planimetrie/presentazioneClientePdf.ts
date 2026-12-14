import { nomiAmbienti } from "./nomiAmbienti";
import { simboloElemento } from "./esporta/simboli";
import { PDFDocument, StandardFonts } from "pdf-lib";
import type { DatiFascicolo } from "./fascicoloPdf";
import { contenutoFascicolo } from "./fascicoloModello";
import { controlloPrimaDellUso, esigiVerificaDocumento } from "../../../shared/planimetrie/verificaDocumento";
import { areaPoligono, puntoNelPoligono } from "../../../shared/planimetrie/geometria";
import { eAmbienteInterno } from "../../../shared/planimetrie/modello";
import { misuraSuperficiFiniture } from "../../../shared/planimetrie/superficiFiniture";
import { esportaPdf, soloEdificio, vistaDaPlanimetria, caricaLogo } from "./esporta";
import { pianteDaPlanimetria } from "./tred";
import { preparaVistaCliente } from "./tred/vistaCliente";
import { ASPETTO_PREDEFINITO } from "./tred/aspettoOpzioni";
import { copertinaEditoriale, footerEditoriale, immagineEditoriale, righeTestoPdf, schedaFinituraEditoriale, testataEditoriale, testoSuRighe, COLORI_PDF } from "./pdfEditoriale";

/** Presentazione cliente generata dalle stesse geometrie e dagli stessi archivi del fascicolo tecnico. */
export async function esportaPresentazioneCliente(d: DatiFascicolo) {
  const bozza = d.modalita === "preliminare";
  const controllo = controlloPrimaDellUso(d.documento, "pdf");
  if (!bozza && !controllo.ok) esigiVerificaDocumento(d.documento, "pdf");
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const piani = contenutoFascicolo(d.documento, d.versione, d.ambito, d.renders, d.renderDaIncludere);
  const propostaId = d.ambito.startsWith("progetto:") ? d.ambito.slice(9) : undefined;
  const nomeAmbito = d.ambito === "fatto" ? "Stato di fatto" : d.documento.livelli.flatMap(l => l.proposte).find(p => p.id === propostaId)?.nome ?? "Progetto";
  const W = 841.89, H = 595.28, M = 40;
  const avvisi = new Set(d.avvisiIniziali), indice: { titolo: string; pagina: number }[] = [];
  let immaginiRender = 0, vistePiano3D = 0;
  doc.setTitle(`${d.titolo} - Presentazione cliente`); doc.setAuthor(d.cartiglio.azienda.nome); doc.setCreator("Edilizia in Cloud - Planimetrie");
  const pagina = (titolo: string, sotto = "") => {
    const p = doc.addPage([W, H]); indice.push({ titolo, pagina: doc.getPageCount() });
    const y = testataEditoriale(p, font, bold, titolo, sotto, "PRESENTAZIONE CLIENTE");
    return { p, y };
  };
  const risorsa = async (nome: string, carica: () => Promise<Uint8Array | null>) => {
    try { const bytes = await carica(); if (bytes?.length) return bytes; } catch { /* Risorsa mancante elencata nel PDF. */ }
    avvisi.add(nome); return null;
  };
  const nativo3D = async (livelloId: string, localeId?: string, tipo: "alto" | "spaccato" = "spaccato") => {
    if (bozza && d.viste3DPreliminari === false) return null;
    return risorsa(`Vista 3D - ${localeId ?? livelloId}`, async () => {
      const { catturaVistaProgetto } = await import("@/components/planimetrie/tred/fotogramma");
      const coppia = pianteDaPlanimetria(d.documento, { livelloId, propostaId, materialiAmbito: d.ambito });
      const vista = d.ambito === "fatto" ? "fatto" as const : "progetto" as const;
      const pianta = coppia[vista];
      if (!pianta.muri.length && !pianta.locali.length) return null;
      const preparata = preparaVistaCliente(pianta, { tipo, vista, localeId, aspetto: 1.5 });
      const foto = await catturaVistaProgetto({ ...preparata, vista, soffitto: false, elementi: true,
        larghezza: 1500, altezza: 1000, aspetto: { ...ASPETTO_PREDEFINITO, sfondoNeutro: true, effetti: false } });
      vistePiano3D++; return new Uint8Array(await foto.arrayBuffer());
    });
  };
  d.progresso?.("Copertina della presentazione");
  const archivio = [...(d.renderVisita ?? [])].sort((a, b) => b.data.localeCompare(a.data));
  const renderCopertina = archivio.find(r => r.presentazioneCliente !== "anteprima");
  const bytesCopertina = renderCopertina ? await risorsa("Render di copertina", async () => new Uint8Array(await renderCopertina.render.arrayBuffer())) : null;
  const spaccato = piani[0] ? await nativo3D(piani[0].livello.id) : null;
  await copertinaEditoriale(doc, doc.addPage([W, H]), font, bold, {
    titolo: d.titolo, sottotitolo: `${nomeAmbito} / Versione ${d.versione}`, tipo: "Presentazione cliente", cartiglio: d.cartiglio,
    dati: [`${piani.length} ${piani.length === 1 ? "piano" : "piani"} / ${piani.reduce((n, p) => n + p.stanze.length, 0)} ambienti`,
      `${piani.reduce((n, p) => n + p.stato.locali.filter(eAmbienteInterno).reduce((q, l) => q + areaPoligono(l.contorno) / 10000, 0), 0).toLocaleString("it-IT", { maximumFractionDigits: 2 })} m² interni dal disegno`,
      bozza ? "Studio preliminare" : "Progetto verificato",
      (d.cartiglio.data instanceof Date ? d.cartiglio.data : new Date(d.cartiglio.data ?? Date.now())).toLocaleDateString("it-IT")],
    immagine: bytesCopertina ?? spaccato,
    didascalia: bytesCopertina ? `${renderCopertina!.nome} / render dalla vista 3D` : "Spaccato arredato del modello / anteprima 3D",
  });
  for (const [i, piano] of piani.entries()) {
    d.progresso?.(`Presentazione - ${piano.livello.nome}`);
    const vista = soloEdificio(vistaDaPlanimetria(d.documento, { livelloId: piano.livello.id, modo: piano.geometria === "fatto" ? "fatto" : "progetto", propostaId }));
    const tavola = await esportaPdf(vista, { ...d.cartiglio, oggetto: `${piano.livello.nome} - distribuzione arredata` }, { formato: "A4", orientamento: "orizzontale", scala: "auto", stile: "presentazione", quoteAutomatiche: false });
    indice.push({ titolo: `Distribuzione - ${piano.livello.nome}`, pagina: doc.getPageCount() + 1 });
    const pdf = await PDFDocument.load(tavola.dati);
    for (const p of await doc.copyPages(pdf, pdf.getPageIndices())) doc.addPage(p);
    for (const tipo of ["spaccato", "alto"] as const) {
      const bytes = i === 0 && tipo === "spaccato" ? spaccato : await nativo3D(piano.livello.id, undefined, tipo);
      if (!bytes) continue;
      const { p, y } = pagina(`${piano.livello.nome} - ${tipo === "alto" ? "Pianta arredata" : "Spaccato arredato"}`, "Vista del modello della versione selezionata / anteprima 3D");
      await immagineEditoriale(doc, p, bytes, M, y, W - 2 * M, y - 52, true);
    }
    for (const stanza of piano.stanze) {
      const { pngDaSvg } = await import("./render/renderDallaPianta");
      const { svgPiantaStanza } = await import("../../../shared/render-planimetria/piantaStanza");
      const { p, y } = pagina(stanza.nome, `${piano.livello.nome} / ${nomeAmbito}`);
      const locale = piano.stato.locali.find(l => l.id === stanza.id);
      const ids = new Set(piano.stato.elementi.filter(e => e.stato !== "da_demolire" && (e.localeId === stanza.id || (!e.localeId && locale && puntoNelPoligono(e.posizione, locale.contorno)))).map(e => e.id));
      const arredi = vista.elementi.filter(e => ids.has(e.id)).flatMap(e => simboloElemento(e, "tecnico").flatMap(pr => pr.tipo === "poligono" ? [{ punti: pr.punti.map(q => ({ x: q.x, y: -q.y })), chiuso: pr.chiuso, pieno: pr.riempimento === "#333333" }] : []));
      const schema = await pngDaSvg(svgPiantaStanza(stanza.vincoli, { arredi }), 1200);
      await immagineEditoriale(doc, p, new Uint8Array(await schema.arrayBuffer()), M, y, 270, y - 67);
      let foto = await nativo3D(piano.livello.id, stanza.id);
      let etichetta = "Anteprima 3D del modello";
      const render = stanza.renders.at(-1);
      if (render?.result_urls?.[0]) {
        const bytes = await risorsa(`Render - ${stanza.nome}`, async () => (await caricaLogo(render.result_urls![0], 20000))?.dati ?? null);
        if (bytes) { foto = bytes; etichetta = "Render AI in archivio / versione selezionata"; immaginiRender++; }
      }
      const x = 335;
      p.drawText(`${stanza.pavimentoMq.toLocaleString("it-IT", { maximumFractionDigits: 2 })} m²`, { x, y: y - 15, size: 26, font: bold, color: COLORI_PDF.blu });
      let ky = testoSuRighe(p, `Altezza ${(stanza.altezzaCm / 100).toLocaleString("it-IT")} m / perimetro ${stanza.perimetroMl.toLocaleString("it-IT", { maximumFractionDigits: 2 })} m`, x, y - 40, 462, font, 11);
      ky = testoSuRighe(p, stanza.stimata ? "Misure stimate dal disegno, da verificare." : "Misure della versione selezionata.", x, ky - 3, 462, font, 10);
      if (stanza.finiture !== "—") ky = testoSuRighe(p, stanza.finiture, x, ky - 3, 462, font, 10);
      if (foto) { await immagineEditoriale(doc, p, foto, x, ky - 14, 467, ky - 88, true); testoSuRighe(p, etichetta, x, 56, 467, font, 9); }
      else testoSuRighe(p, "Nessun render disponibile per questo ambiente. La pianta riporta la geometria del modello.", x, ky - 20, 462, font, 11);
      // La selezione "tutti" conserva le alternative realmente archiviate, senza generare nuove immagini.
      for (const candidato of stanza.renders) for (const [i, url] of (candidato.result_urls ?? []).entries()) {
        if (candidato === render && i === 0) continue;
        const bytes = await risorsa(`Variante render - ${stanza.nome}`, async () => (await caricaLogo(url, 20000))?.dati ?? null);
        if (!bytes) continue;
        const { p: variante, y: ty } = pagina(`${stanza.nome} - variante render ${i + 1}`, `${piano.livello.nome} / ${new Date(candidato.created_at).toLocaleDateString("it-IT")} / render AI in archivio`);
        await immagineEditoriale(doc, variante, bytes, M, ty, W - 2 * M, ty - 52, true); immaginiRender++;
      }
    }
  }
  for (const visuale of archivio) {
    d.progresso?.(`Render - ${visuale.nome}`);
    const bytes = await risorsa(`Render - ${visuale.nome}`, async () => new Uint8Array(await visuale.render.arrayBuffer()));
    if (!bytes) continue;
    const { p, y } = pagina(visuale.nome, `${visuale.piano} / ${visuale.presentazioneCliente === "anteprima" ? "Anteprima 3D" : "Render fotorealistico dalla vista 3D"}`);
    await immagineEditoriale(doc, p, bytes, M, y, W - 2 * M, y - 52, true); immaginiRender++;
  }
  for (const piano of piani) {
    const superfici = piano.stato.superficiFiniture ?? [], misure = misuraSuperficiFiniture(superfici, piano.stato);
    for (const [i, s] of superfici.entries()) {
      indice.push({ titolo: `Finitura - ${s.nome}`, pagina: doc.getPageCount() + 1 });
      schedaFinituraEditoriale(doc, font, bold, s, misure[i], piano.livello.nome, Object.fromEntries([...piano.stato.locali, ...(piano.stato.aree ?? [])].map(l => [l.id, l.nome])));
    }
  }
  // Solo scelte esplicite della proposta. Le risposte rimangono nel PDF compilato.
  if (propostaId) {
    const scelte = piani.flatMap(({livello})=>{
      const proposta = livello.proposte.find(v=>v.id===propostaId);
      if (!proposta) return [];
      const nomi = nomiAmbienti(proposta.locali);
      return proposta.locali.flatMap(l=>{
        const f=l.finiture;
        if (!f) return [];
        return [["Pavimento",f.pavimento],["Pareti",f.pareti],["Soffitto",f.soffitto],
          ["Rivestimento",f.rivestimento?.materiale]].flatMap(([tipo,materiale])=>
            materiale?.trim() ? [{ambiente:livello.nome+" / "+nomi.get(l.id), voce:tipo+" · "+materiale}] : []);
      });
    });
    let foglio: ReturnType<typeof pagina> | undefined;
    let y=0;
    for (const [i,scelta] of scelte.entries()) {
      const righe = [...righeTestoPdf(scelta.ambiente,bold,10,275), ...righeTestoPdf(scelta.voce,font,10,275)];
      const altezza = Math.max(54,righe.length*14+16);
      if (!foglio || y-altezza<54) {
        foglio=pagina("Scelte delle finiture", "Versione "+d.versione+" / "+nomeAmbito);
        y=testoSuRighe(foglio.p,"Indica una preferenza per ogni finitura e salva una copia del PDF. Le risposte restano nel file e non modificano il progetto.",M,foglio.y,W-2*M,font,10);
        y-=18;
        for (const [titolo,x] of [["AMBIENTE E FINITURA",M],["PREFERENZA",340],["NOTE O ALTERNATIVA",505]] as const)
          foglio.p.drawText(titolo,{x,y,font:bold,size:9,color:COLORI_PDF.verde});
        y-=12;
      }
      const {p}=foglio;
      p.drawLine({start:{x:M,y},end:{x:W-M,y},color:COLORI_PDF.bordo,thickness:.6});
      const nome="v"+d.versione+"-finitura-"+(i+1);
      const top=testoSuRighe(p,scelta.ambiente,M,y-17,275,bold,10,COLORI_PDF.blu);
      testoSuRighe(p,scelta.voce,M,top,275,font,10);
      const opzioni=doc.getForm().createDropdown(nome);
      opzioni.addOptions(["Da decidere","Confermo","Chiedo modifica"]);
      opzioni.select("Da decidere");
      opzioni.addToPage(p,{x:340,y:y-37,width:144,height:24,font,borderColor:COLORI_PDF.bordo,backgroundColor:COLORI_PDF.fondo});
      opzioni.setFontSize(10);
      const note=doc.getForm().createTextField(nome+"-note");
      note.enableMultiline();
      note.addToPage(p,{x:505,y:y-43,width:295,height:34,font,borderColor:COLORI_PDF.bordo});
      note.setFontSize(10);
      y-=altezza;
    }
  }
  let { p: ultima, y: fy } = pagina("Scelte e verifiche del progetto", "Elementi da confermare prima di procedere");
  const scrivi = (s: string) => {
    for (const r of righeTestoPdf(s, font, 11, W - 2 * M - 24)) {
      if (fy < 65) { const prossima = pagina("Scelte e verifiche - continua"); ultima = prossima.p; fy = prossima.y; }
      ultima.drawText(r, { x: M + 12, y: fy, font, size: 11, color: COLORI_PDF.grigio }); fy -= 17;
    }
    fy -= 8;
  };
  scrivi(bozza ? "Presentazione preliminare. Geometrie, misure stimate e scelte non confermate sono da riscontrare sul posto." : "Presentazione della versione verificata del progetto.");
  for (const n of d.documento.letturaDocumento?.avvisiIniziali ?? []) scrivi(n);
  for (const n of controllo.problemi) scrivi(n);
  for (const n of controllo.daVerificare) scrivi(n.descrizione);
  for (const n of avvisi) scrivi(`Risorsa non disponibile: ${n}`);
  const nIndice = Math.max(1, Math.ceil(indice.length / 19));
  const fogliIndice = Array.from({ length: nIndice }, (_, i) => doc.insertPage(1 + i, [W, H]));
  for (let i = 0; i < nIndice; i++) {
    const p = fogliIndice[i];
    let y = testataEditoriale(p, font, bold, i ? "Indice - continua" : "Il progetto, pagina per pagina", "Rimandi cliccabili alle sezioni", "PRESENTAZIONE CLIENTE");
    // Distribuisce le voci fra tutti i fogli: 20 voci diventano 10 + 10,
    // mantenendo il massimo di 19 e al più una riga di differenza.
    const inizio = Math.floor(i * indice.length / nIndice), fine = Math.floor((i + 1) * indice.length / nIndice);
    for (const voce of indice.slice(inizio, fine)) {
      const max = W - 2 * M - 60;
      let titolo = voce.titolo;
      while (bold.widthOfTextAtSize(titolo, 10.5) > max && titolo.length) titolo = titolo.slice(0, -1);
      p.drawLine({ start: { x: M, y: y - 8 }, end: { x: W - M, y: y - 8 }, color: COLORI_PDF.bordo, thickness: .5 });
      p.drawText(titolo, { x: M, y, size: 10.5, font: bold, color: COLORI_PDF.blu });
      const num = voce.pagina + nIndice;
      p.drawText(String(num), { x: W - M - 22, y, size: 11, font: bold, color: COLORI_PDF.verde });
      p.node.addAnnot(doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [M, y - 8, W - M, y + 12], Border: [0, 0, 0], Dest: [doc.getPage(num - 1).ref, "Fit"] })));
      y -= 22;
    }
  }
  const pagine = doc.getPageCount();
  doc.getPages().forEach((p, i) => footerEditoriale(p, font, bold, { titolo: d.titolo, versione: d.versione, bozza, numero: `${i + 1} / ${pagine}` }));
  return { dati: await doc.save(), pagine, immaginiRender, vistePiano3D, avvisi: avvisi.size };
}
