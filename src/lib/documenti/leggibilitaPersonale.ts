/** Readability is separate from document expiry and occupational fitness. */
export async function verificaLeggibilitaPersonale(file:Blob&{name:string}):Promise<'leggibile'|'protetto'|'da_verificare'>{
 if(!file.name.toLowerCase().endsWith('.pdf'))return 'da_verificare';
 const {PDFDocument}=await import('pdf-lib');
 try{const pdf=await PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false});if(pdf.getPageCount()<1)throw new Error('Nessuna pagina');return 'leggibile';}
 catch(e){if(e instanceof Error&&/encrypted|password/i.test(e.message))return 'protetto';throw new Error('Il PDF non è leggibile o è danneggiato. Scegli un altro file.',{cause:e});}
}
