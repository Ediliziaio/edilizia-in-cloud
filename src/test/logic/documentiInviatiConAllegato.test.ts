import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import ts from "typescript";

/**
 * Quando l'app manda un documento a qualcuno, deve mandare IL documento.
 *
 * Il 30/11/2026 si è scoperto che l'email della fattura partiva senza il PDF: andava avanti
 * da mesi e nessuno poteva vederlo, perché `email_delivery_log.metadata.allegati` lo scriveva
 * una funzione sola. Il censimento (`docs/pdf-unico-per-documento.md`) ha poi mostrato che il
 * caso non era isolato.
 *
 * Qui due cose:
 *   1. il mittente comune scrive da sé i nomi degli allegati su OGNI riga di registro, così
 *      «quali invii hanno davvero un allegato» torna a essere una query;
 *   2. per ogni invio di un documento al destinatario esterno, o c'è l'allegato, o c'è qui
 *      scritto il motivo per cui non c'è. Un invio che cambia stato fa cadere il test e
 *      obbliga ad aggiornare il censimento, invece di scivolare via in silenzio.
 *
 * Controlli sul sorgente, come `allarmeAIAgganci`: le funzioni edge girano su Deno e qui non
 * si eseguono.
 */
const sorgente = (percorso: string) => readFileSync(resolve(process.cwd(), percorso), "utf8");

describe("Il registro degli invii dice se c'era un allegato", () => {
  const s = sorgente("supabase/functions/_shared/sendEmailUnified.ts");

  it("il mittente comune ricava i nomi degli allegati e li mette nei metadati", () => {
    expect(s).toMatch(/export function metadatiRegistro\(/);
    // I nomi prima, i metadati del chiamante dopo: chi passa già un `allegati` suo vince.
    expect(s).toMatch(/return \{ \.\.\.\(nomi\.length \? \{ allegati: nomi \} : \{\}\), \.\.\.args\.metadata \};/);
    expect(s).toMatch(/const metaRegistro = metadatiRegistro\(args\);/);
  });

  it("ogni riga di registro passa da lì, anche quelle degli invii non riusciti", () => {
    // Indirizzo non valido, destinatario soppresso, crediti finiti, errore del provider e
    // invio riuscito: cinque strade, un solo insieme di metadati.
    const righe = s.match(/\.\.\.metaRegistro/g) ?? [];
    expect(righe.length).toBeGreaterThanOrEqual(7);
    // L'arricchimento commerciale dell'input precede il formatter. Controlliamo
    // gli effettivi punti di scrittura del registro, senza confonderli con input.
    const ast=ts.createSourceFile("sendEmailUnified.ts",s,ts.ScriptTarget.Latest,true);
    const calls:ts.CallExpression[]=[];
    const visit=(node:ts.Node)=>{
      if(ts.isCallExpression(node)&&ts.isIdentifier(node.expression)&&node.expression.text==="logEmailDelivery")calls.push(node);
      ts.forEachChild(node,visit);
    };
    visit(ast);expect(calls.length).toBeGreaterThanOrEqual(5);
    for(const call of calls){
      const payload=call.arguments[1];
      if(!payload||!ts.isObjectLiteralExpression(payload))throw Error("Registro email senza payload verificabile");
      const metadata=payload.properties.find((p):p is ts.PropertyAssignment=>ts.isPropertyAssignment(p)&&p.name.getText(ast)==="metadata");
      expect(metadata,"Ogni riga deve dichiarare i metadati del registro").toBeDefined();
      expect(metadata!.initializer.getText(ast)).toContain("metaRegistro");
      expect(metadata!.initializer.getText(ast)).not.toContain("args.metadata");
    }
  });
});

/**
 * I documenti che escono dall'azienda, uno per uno.
 *
 * `allega` — la funzione passa `attachments` a `sendEmailUnified`.
 * `soloLink` — manda un link o un riepilogo, col motivo scritto: è una scelta da rivedere
 * (lotto 2 del piano), non una dimenticanza da ignorare.
 */
const INVII_CON_ALLEGATO: Array<{ funzione: string; cosa: string; prova: RegExp }> = [
  {
    funzione: "send-documento-email",
    cosa: "fattura e documenti fiscali: il PDF del documento, più l'XML mandato allo SDI",
    prova: /attachments:\s*allegati/,
  },
  {
    funzione: "send-invoice-email",
    cosa: "fattura importata: lo stesso PDF che si scarica dal dettaglio",
    prova: /attachments:\s*allegati/,
  },
  {
    funzione: "send-quote-signature",
    cosa: "preventivo mandato in PDF senza firma (modo «solo_pdf»)",
    prova: /attachments:\s*\[\{\s*\n?\s*filename: `Preventivo_/,
  },
  {
    funzione: "generale-rendiconto-invia",
    cosa: "rendiconto all'investitore: il PDF che l'app ha appena archiviato",
    prova: /attachments:\s*\[\{ filename, content: pdf, type: "application\/pdf" \}\]/,
  },
  {
    funzione: "generale-dossier-invia",
    cosa: "dossier dell'operazione: il PDF e, se c'è, l'Excel",
    prova: /attachments:\s*allegati/,
  },
  {
    funzione: "fea-completa-firma",
    cosa: "copia firmata al firmatario, col timbro e il certificato",
    prova: /attachments:\s+(allegato \? \[allegato\] : undefined|\[allegato\])/,
  },
];

/** Invii che oggi NON portano il documento: ognuno col suo perché. */
const INVII_SENZA_ALLEGATO: Array<{ funzione: string; perche: string }> = [
  {
    funzione: "invia-odv",
    perche:
      "lavori extra: manda il link di firma. Il PDF esiste già, immutabile e con impronta, "
      + "in order-variation-documents: allegarlo è il lotto 2 del piano.",
  },
  {
    funzione: "giornale-invia-dl",
    perche:
      "giornale dei lavori: manda un link a scadenza alla direzione lavori. Il documento è una "
      + "pagina HTML (generate-giornale-pdf), quindi oggi non esiste alcun file da allegare: "
      + "serve prima il renderer HTML→PDF del lotto 3.",
  },
];

describe("Chi manda un documento al cliente manda il documento", () => {
  it.each(INVII_CON_ALLEGATO)("$funzione allega $cosa", ({ funzione, prova }) => {
    const s = sorgente(`supabase/functions/${funzione}/index.ts`);
    expect(s).toMatch(/attachments:/);
    expect(s).toMatch(prova);
  });

  it.each(INVII_SENZA_ALLEGATO)(
    "$funzione manda solo il link, e il motivo è scritto qui: $perche",
    ({ funzione, perche }) => {
      const s = sorgente(`supabase/functions/${funzione}/index.ts`);
      // Il giorno in cui questa funzione impara ad allegare, il test cade: si sposta la voce
      // fra quelle con l'allegato e si aggiorna docs/pdf-unico-per-documento.md.
      expect(s).not.toMatch(/attachments:/);
      expect(perche.length).toBeGreaterThan(40);
    },
  );
});
