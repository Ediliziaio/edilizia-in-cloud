import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";

type JsPdfDoc = InstanceType<typeof import("jspdf").jsPDF>;

export const RENDER_AI_DISCLAIMER =
  "Render generato con intelligenza artificiale a scopo esclusivamente dimostrativo e illustrativo. L'immagine non rappresenta il risultato finale dell'intervento, che potrà variare in base a rilievi tecnici, materiali scelti, misure reali, condizioni dell'ambiente e fattibilità esecutiva.";

export interface RenderPdfMetadataItem {
  label: string;
  value: string | number | null | undefined;
}

export interface DownloadRenderPdfArgs {
  beforeUrl?: string | null;
  beforeLabel?: string;
  afterUrl: string;
  title: string;
  subtitle?: string;
  filename: string;
  metadata?: RenderPdfMetadataItem[];
  companyLogoUrl?: string | null;
  includeAllMetadata?: boolean;
  quote?: File;
  proposals?: {url:string;name:string;amount:string;description:string}[];
  /** @deprecated The platform logo is intentionally not rendered in the PDF footer. */
  platformLogoUrl?: string | null;
}

async function imageUrlToDataUrl(url: string): Promise<string> {
  const response = await fetchWithTimeout(url, {
    timeoutMs: 15_000,
    context: "render-pdf.fetch-image",
  });
  if (!response.ok) {
    throw new Error(`Impossibile caricare immagine PDF (${response.status})`);
  }
  const blob = await response.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Conversione immagine PDF fallita"));
    reader.readAsDataURL(blob);
  });

  // FIX (audit 16/07) — jsPDF supporta SOLO PNG/JPEG: i risultati render di
  // alcuni verticali (bagno, stanza…) vengono salvati come .webp quando il
  // provider risponde webp → addImage lanciava e il download PDF falliva.
  // Ricodifichiamo via canvas qualunque formato non-PNG/JPEG.
  if (
    dataUrl.startsWith("data:image/png") ||
    dataUrl.startsWith("data:image/jpeg") ||
    dataUrl.startsWith("data:image/jpg")
  ) {
    return dataUrl;
  }
  return await reencodeToPng(dataUrl);
}

function reencodeToPng(dataUrl: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas non disponibile per la conversione PDF"));
        return;
      }
      ctx.drawImage(img, 0, 0);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("Formato immagine non convertibile per il PDF"));
    img.src = dataUrl;
  });
}

function imageFormat(dataUrl: string): "PNG" | "JPEG" {
  if (dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg")) return "JPEG";
  return "PNG";
}

function fitImage(
  doc: JsPdfDoc,
  dataUrl: string,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
) {
  const props = doc.getImageProperties(dataUrl);
  const ratio = Math.min(maxW / props.width, maxH / props.height);
  const w = props.width * ratio;
  const h = props.height * ratio;
  const centeredX = x + (maxW - w) / 2;
  const centeredY = y + (maxH - h) / 2;
  doc.addImage(dataUrl, imageFormat(dataUrl), centeredX, centeredY, w, h);
}

function addImageSafe(
  doc: JsPdfDoc,
  dataUrl: string,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
): boolean {
  try {
    fitImage(doc, dataUrl, x, y, maxW, maxH);
    return true;
  } catch {
    return false;
  }
}

function drawRoundedBox(
  doc: JsPdfDoc,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: [number, number, number],
  stroke?: [number, number, number],
  radius = 3,
) {
  doc.setFillColor(...fill);
  if (stroke) {
    doc.setDrawColor(...stroke);
    doc.setLineWidth(0.2);
    doc.roundedRect(x, y, w, h, radius, radius, "FD");
    return;
  }
  doc.roundedRect(x, y, w, h, radius, radius, "F");
}

async function optionalImage(url?: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    return await imageUrlToDataUrl(url);
  } catch {
    return null;
  }
}

function isPublicMetadata(item: RenderPdfMetadataItem): boolean {
  const value = item.value == null ? "" : String(item.value);
  if (!value.trim()) return false;
  return !/(?:^|[\s_·:])(provider|openai|gemini|model|modello|costo|cost|addebito|billing|token|api)(?:$|[\s_·:])/i.test(item.label);
}

/** Pagine aggiuntive per tutte le scelte: nessuna troncatura dei valori salvati. */
export function appendRenderMetadataPages(doc: JsPdfDoc, metadata: RenderPdfMetadataItem[], title: string) {
  const entries = metadata.filter(isPublicMetadata);
  if (!entries.length) return;
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  let y = 0;
  const newPage = () => {
    doc.addPage();
    doc.setFillColor(255, 255, 255); doc.rect(0, 0, width, height, "F");
    doc.setDrawColor(30, 58, 95); doc.setLineWidth(1); doc.line(12, 13, width - 12, 13);
    doc.setTextColor(25, 35, 50); doc.setFont("helvetica", "bold"); doc.setFontSize(14);
    doc.text("Scelte registrate con il render", 12, 24);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    const heading = doc.splitTextToSize(title, width - 24) as string[];
    doc.text(heading, 12, 32); y = 39 + Math.max(0, heading.length - 1) * 4;
  };
  newPage();
  for (const entry of entries) {
    doc.setFontSize(9);
    const labelLines = doc.splitTextToSize(entry.label, 75) as string[];
    const valueLines = doc.splitTextToSize(String(entry.value), width - 111) as string[];
    let offset = 0;
    while (offset < valueLines.length) {
      if (y + Math.max(labelLines.length, 2) * 4.5 + 5 > height - 16) newPage();
      const available = Math.max(1, Math.floor((height - 20 - y) / 4.5));
      const part = valueLines.slice(offset, offset + available);
      doc.setTextColor(80, 95, 115); doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.text(labelLines, 12, y);
      doc.setTextColor(25, 35, 50); doc.setFontSize(9); doc.text(part, 99, y);
      y += Math.max(labelLines.length, part.length) * 4.5 + 7;
      doc.setDrawColor(225, 230, 236); doc.setLineWidth(0.2); doc.line(12, y - 4, width - 12, y - 4);
      offset += part.length;
      if (offset < valueLines.length) newPage();
    }
  }
}

export async function joinRenderQuote(render:ArrayBuffer, quote:File) {
 if(quote.size>20*1024*1024)throw new Error("Il preventivo supera 20 MB")
 const {PDFDocument}=await import("pdf-lib")
 const result=await PDFDocument.load(render)
 const attachment=await PDFDocument.load(await quote.arrayBuffer()).catch(()=>{throw new Error("Scegli un preventivo PDF valido senza password")})
 if(!attachment.getPageCount())throw new Error("Preventivo senza pagine")
 const pages=await result.copyPages(attachment,attachment.getPageIndices())
 for(const page of pages)result.addPage(page)
 return result.save()
}
export async function addProposalFeedback(bytes:ArrayBuffer, names:string[]){
  const {PDFDocument,rgb}=await import("pdf-lib")
  const pdf=await PDFDocument.load(bytes)
  const page=pdf.addPage([842,595])
  const form=pdf.getForm()
  const navy=rgb(.08,.16,.29)
  page.drawText("La tua preferenza",{x:45,y:530,size:22,color:navy})
  page.drawText("Seleziona una soluzione, aggiungi le note e restituisci una copia salvata del PDF.",{x:45,y:496,size:12})
  const choices=form.createRadioGroup("preferenza")
  for(const [i,name] of names.entries()){
    const y=441-40*i
    choices.addOptionToPage(String(i+1),page,{x:46,y,width:18,height:18})
    page.drawText((i+1)+"   "+name.replace(/[^\x20-\x7e\xa0-\xff]/g," "),{x:80,y:y+4,size:14,color:navy})
  }
  page.drawText("Materiali, colori o dettagli da rivedere",{x:45,y:305,size:14,color:navy})
  const comments=form.createTextField("note_cliente")
  comments.enableMultiline()
  comments.setMaxLength(600)
  comments.addToPage(page,{x:45,y:100,width:750,height:180,borderColor:rgb(.75,.8,.85)})
  comments.setFontSize(12)
  page.drawText("Questa preferenza serve per la revisione del progetto e non costituisce accettazione del preventivo.",{x:45,y:53,size:11})
  return pdf.save()
}
export async function downloadRenderBeforeAfterPdf(args: DownloadRenderPdfArgs): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentW = pageW - margin * 2;
  const headerY = margin;
  const headerH = 27;
  const metaY = headerY + headerH + 5;
  const metaH = 10;
  const imageY = metaY + metaH + 7;
  const footerY = pageH - margin - 17;
  const imageCardH = footerY - imageY - 7;
  const imageLabelH = 11;
  const imageInnerTop = imageY + imageLabelH + 4;
  const imageInnerH = imageCardH - imageLabelH - 8;
  const gap = 8;
  const imageCardW = (contentW - gap) / 2;
  const imageInnerW = imageCardW - 10;

  const [beforeData, afterData, companyLogoData] = await Promise.all([
    optionalImage(args.beforeUrl),
    imageUrlToDataUrl(args.afterUrl),
    optionalImage(args.companyLogoUrl),
  ]);

  doc.setFillColor(236, 244, 253);
  doc.rect(0, 0, pageW, pageH, "F");

  drawRoundedBox(doc, margin, headerY, contentW, headerH, [255, 255, 255], [219, 229, 243], 4);

  const headerX = margin + 9;
  if (companyLogoData) {
    addImageSafe(doc, companyLogoData, pageW - margin - 42, headerY + 5, 34, 13);
  }

  doc.setTextColor(18, 28, 45);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text(args.title, headerX, headerY + 11);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(args.subtitle || "Confronto fotografico prima / dopo", headerX, headerY + 19);

  const visibleMeta = (args.metadata ?? []).filter(isPublicMetadata);
  let metaX = margin;
  doc.setFontSize(8);
  for (const item of visibleMeta.slice(0, 6)) {
    const text = `${item.label}: ${item.value}`;
    const chipW = Math.min(doc.getTextWidth(text) + 10, 66);
    drawRoundedBox(doc, metaX, metaY, chipW, metaH, [255, 255, 255], [219, 229, 243], 3);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(51, 65, 85);
    doc.text(text.substring(0, 50), metaX + 5, metaY + 6.3);
    metaX += chipW + 4;
    if (metaX > pageW - margin - 50) break;
  }

  const beforeX = margin;
  const afterX = beforeX + imageCardW + gap;

  for (const [x, label] of [[beforeX, args.beforeLabel || "PRIMA"], [afterX, "RISULTATO AI"]] as const) {
    drawRoundedBox(doc, x, imageY, imageCardW, imageCardH, [255, 255, 255], [219, 229, 243], 4);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(28, 52, 84);
    doc.text(label, x + 5, imageY + 7);
    doc.setDrawColor(226, 232, 240);
    doc.line(x + 5, imageY + imageLabelH, x + imageCardW - 5, imageY + imageLabelH);
  }

  if (beforeData) {
    fitImage(doc, beforeData, beforeX + 5, imageInnerTop, imageInnerW, imageInnerH);
  } else {
    doc.setTextColor(148, 163, 184);
    doc.setFontSize(11);
    doc.text("Originale non disponibile", beforeX + imageCardW / 2, imageY + imageCardH / 2, { align: "center" });
  }
  fitImage(doc, afterData, afterX + 5, imageInnerTop, imageInnerW, imageInnerH);

  drawRoundedBox(doc, margin, footerY, contentW, 17, [255, 255, 255], [219, 229, 243], 3);
  doc.setFont("helvetica", "normal");
  const disclaimerX = margin + 6;
  const creditReserveW = 62;
  const disclaimerLines = doc.splitTextToSize(
    RENDER_AI_DISCLAIMER,
    contentW - creditReserveW - 12,
  );
  doc.setFontSize(5.9);
  doc.setTextColor(86, 103, 130);
  doc.text(disclaimerLines.slice(0, 3), disclaimerX, footerY + 5.8);

  const creditX = pageW - margin - 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(5.7);
  doc.setTextColor(100, 116, 139);
  doc.text("Realizzato da", creditX, footerY + 6.2, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.2);
  doc.setTextColor(37, 99, 235);
  doc.text("Edilizia in Cloud", creditX, footerY + 11.2, { align: "right" });

  if (args.includeAllMetadata) appendRenderMetadataPages(doc, visibleMeta, args.title);
  if(args.proposals?.length){
    const options=args.proposals.slice(0,3)
    doc.addPage()
    doc.setFillColor(241,245,249)
    doc.rect(0,0,pageW,pageH,"F")
    doc.setFont("helvetica","bold")
    doc.setFontSize(18)
    doc.setTextColor(15,35,60)
    doc.text("Confronto delle soluzioni",margin,24)
    if(companyLogoData)addImageSafe(doc,companyLogoData,pageW-margin-42,12,40,16)
    const col=(contentW-(options.length-1)*gap)/options.length
    for(const [index,proposal] of options.entries()){
      const x=margin+(col+gap)*index
      drawRoundedBox(doc,x,34,col,138,[255,255,255],[215,226,240],4)
      fitImage(doc,await imageUrlToDataUrl(proposal.url),x+4,39,col-8,70)
      doc.setFont("helvetica","bold")
      doc.setFontSize(13)
      doc.setTextColor(15,35,60)
      doc.text(proposal.name,x+6,119)
      doc.setFontSize(10)
      doc.setFont("helvetica","normal")
      doc.text(doc.splitTextToSize(proposal.description,col-12).slice(0,5),x+6,128)
      doc.setFont("helvetica","bold")
      doc.setTextColor(30,85,155)
      doc.text(proposal.amount,x+6,162)
    }
    doc.setTextColor(71,85,105)
    doc.setFont("helvetica","normal")
    doc.setFontSize(8)
    doc.text("Importi indicativi, IVA esclusa. Per condizioni e prezzi definitivi fa fede il preventivo.",margin,182)
    doc.text(doc.splitTextToSize(RENDER_AI_DISCLAIMER,contentW),margin,190)
  }
  if(args.quote||args.proposals?.length){
    let render=doc.output("arraybuffer")
    if(args.proposals?.length)render=new Uint8Array(await addProposalFeedback(render,args.proposals.slice(0,3).map(p=>p.name))).buffer
    const bytes=args.quote?await joinRenderQuote(render,args.quote):new Uint8Array(render)
    const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:"application/pdf"}))
    const a=document.createElement("a")
    a.href=url
    a.download=args.filename.replace(/\.pdf$/i,"")+(args.quote?"-preventivo.pdf":".pdf")
    document.body.appendChild(a)
    try{a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
    return
  }
  doc.save(args.filename.endsWith(".pdf") ? args.filename : args.filename+".pdf");
}
