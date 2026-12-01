/** Actual server PDF reader + shared parsers. Local files only; OCR callback refuses paid calls. */
import { extractPdfWithCoverage } from "../supabase/functions/_shared/pdfExtraction.ts";
import { eComputoPrimus, leggiComputoPrimus } from "../supabase/functions/_shared/computoPrimusPdf.ts";
import { leggiPdfTabellare } from "../supabase/functions/_shared/computoPdfTabellare.ts";
const dataset = Deno.args[0], output = Deno.args[1];
if (!dataset || !output) throw new Error("Specify the frozen public dataset and a local output directory.");
const fonti = JSON.parse(await Deno.readTextFile(`${dataset}/fonti.json`)) as Array<{id:string;file:string;status:string}>;
const results = [];
for (const fonte of fonti.filter(f=>f.status==="downloaded")) {
  const ocrRichiesto: number[]=[];
  const buffer=await Deno.readFile(fonte.file);
  const read=await extractPdfWithCoverage(buffer.buffer as ArrayBuffer,{
    keepPositions:true,maxChars:800_000,maxOcrPages:12,deadlineMs:100_000,
    ocrPage:(page:number)=>{ocrRichiesto.push(page);return Promise.reject(new Error("OCR/AI disabled in this local test."));},
  });
  const pages=read.pages.filter(p=>p.method==="native"&&p.positioned).map(p=>({page:p.page,items:p.positioned!}));
  const native=read.coverage.complete&&read.pages.every(p=>p.method==="native"||p.method==="blank");
  const computo=native?(eComputoPrimus(pages)?leggiComputoPrimus(pages):leggiPdfTabellare(pages)):null;
  const row={id:fonte.id,status:computo?"read":"needs-review-or-server",coverage:read.coverage,ocrRequestedButNotCalled:ocrRichiesto,
    rows:computo?.voci.length??0,total:computo?.totale_dichiarato??null,computo};
  results.push(row);console.log(JSON.stringify({id:row.id,status:row.status,rows:row.rows,ocrRequestedButNotCalled:ocrRichiesto}));
}
await Deno.writeTextFile(`${output}/backend-lettura.json`,JSON.stringify({runtime:"native server PDF.js 4 + shared parsers, local only",aiCalls:0,databaseWrites:0,results},null,2));
