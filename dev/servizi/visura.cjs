// Solo gateway di sviluppo. Nessun URL o token proviene dal browser.
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const { fromBuffer } = require("yauzl");
const base =
  "https://test.visurecamerali.openapi.it/ordinaria-societa-capitale";
const piva = "12485671007";
class Errore extends Error {}
const limite = 8 * 1024 * 1024;
const iban = "Verifica IBAN e intestatario";
const ipoteca = "Ispezione ipotecaria";
const trust = "https://test.trust.openapi.com/iban-vop";
const catasto = "https://test.catasto.openapi.it/ipotecarie";
const esiti = new Map([
  ["MATCH", "Corrispondenza esatta"],
  ["CLOSE_MATCH", "Corrispondenza parziale"],
  ["NO_MATCH", "Nessuna corrispondenza"],
  ["NOT_APPLICABLE", "Verifica non applicabile"],
]);
async function api(token, percorso = "", request = fetch, voce) {
  const documento = voce === ipoteca && percorso.endsWith("/documento");
  const url =
    voce === iban
      ? trust
      : voce === ipoteca
        ? catasto + (percorso ? "" : "-elenco-note")
        : base;
  // Solo esempi pubblici dei contratti di test. Non inoltrare mai dati della pratica.
  const body =
    voce === iban
      ? { iban: "IT60X0542811101000000123456", name: "Mario Openapi" }
      : voce === ipoteca
        ? {
            entita: "ispezione_immobile",
            comune: "ROMA",
            tipo_catasto: "F",
            conservatoria: "ROMA 1",
            foglio: 872,
            particella: 405,
            subalterno: 5,
            richiedente: "RSSMRA80A01H501U",
            motivo: "verifica preliminare per compravendita",
          }
        : { cf_piva_id: piva };
  const r = await request(url + percorso, {
    method: percorso ? "GET" : "POST",
    redirect: "error",
    // Il blocco SQL dura 100 s. Lascia margine per registrare la risposta.
    signal: AbortSignal.timeout(percorso ? 35000 : 75000),
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      Accept: documento ? "application/pdf" : "application/json",
    },
    body: percorso ? undefined : JSON.stringify(body),
  });
  if (!r.ok)
    throw new Errore(
      "Servizio di prova · HTTP " +
        r.status +
        ". Verifica abilitazione e stato della richiesta.",
    );
  let n = 0;
  const chunks = [];
  for await (const b of r.body) {
    n += b.length;
    if (n > 16 * 1024 * 1024) throw new Errore("Risposta troppo grande.");
    chunks.push(b);
  }
  if (documento) {
    const pdf = Buffer.concat(chunks);
    if (
      pdf.length > limite ||
      pdf.subarray(0, 5).toString() !== "%PDF-" ||
      !pdf.subarray(-2048).includes("%%EOF")
    )
      throw new Errore("PDF dell’ispezione non valido.");
    return pdf.toString("base64");
  }
  const json = JSON.parse(Buffer.concat(chunks).toString());
  if (!json.success || !json.data)
    throw new Errore("Risposta sandbox non valida. Verifica la pratica.");
  return json.data;
}
function estrai(zip) {
  return new Promise((ok, ko) =>
    fromBuffer(
      zip,
      { lazyEntries: true, autoClose: true, validateEntrySizes: true },
      (err, z) => {
        if (err) return ko(err);
        const fail = (e) => {
          z.close();
          ko(e);
        };
        z.on("error", fail);
        z.on("end", () =>
          ko(new Errore("PDF assente negli allegati della sandbox.")),
        );
        z.on("entry", (e) => {
          if (!/\.pdf$/i.test(e.fileName)) return z.readEntry();
          if (e.uncompressedSize > limite)
            return fail(new Errore("PDF superiore a 8 MB."));
          z.openReadStream(e, (error, s) => {
            if (error) return fail(error);
            let n = 0;
            const chunks = [];
            s.on("error", fail);
            s.on("data", (b) => {
              n += b.length;
              if (n > limite) return s.destroy(new Error("size"));
              chunks.push(b);
            });
            s.on("end", () => {
              z.close();
              const pdf = Buffer.concat(chunks);
              if (
                pdf.subarray(0, 5).toString() !== "%PDF-" ||
                !pdf.subarray(-2048).includes("%%EOF")
              )
                return ko(new Errore("Documento non valido."));
              ok(pdf);
            });
          });
        });
        z.readEntry();
      },
    ),
  );
}
async function facsimile(id, voce, esito) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(0.07, 0.16, 0.29),
    orange = rgb(0.85, 0.31, 0.04);
  const line = (text, y, size = 12, font, color = navy) =>
    page.drawText(text, { x: 46, y, size, font, color });
  line("EDILIZIA IN CLOUD    /    LABORATORIO LOCALE", 775, 12, bold, orange);
  line(
    voce === iban
      ? "Verifica IBAN e intestatario"
      : voce === ipoteca
        ? "Ispezione ipotecaria"
        : "Facsimile di visura camerale",
    708,
    26,
    bold,
  );
  line("DATI DI PROVA  -  SENZA VALORE UFFICIALE", 669, 14, bold, orange);
  line(
    esito
      ? "Riepilogo della verifica in ambiente di prova."
      : voce
        ? "Simulazione locale. Nessuna verifica esterna."
        : "Questo PDF è generato in locale. Non proviene dal Registro Imprese.",
    630,
    11,
  );
  for (const [i, [k, v]] of [
    ["Pratica", id],
    ...(voce === iban
      ? [
          ["IBAN di esempio", "IT60 X054 2811 1010 0000 0123 456"],
          ["Beneficiario", "Profilo di prova"],
          ["Esito", esito || "Corrispondenza simulata"],
        ]
      : voce === ipoteca
        ? [
            ["Conservatoria", "Roma 1 - Fabbricati"],
            ["Immobile", "Foglio 872 - Particella 405 - Subalterno 5"],
            ["Elenco note", "Esempio fittizio - nessuna ricerca eseguita"],
          ]
        : [
            ["Tipo di richiesta", "Visura ordinaria di società di capitali"],
            ["Impresa fittizia", "Edilizia Esempio S.r.l."],
            ["Attività simulata", "Ristrutturazioni e manutenzione di edifici"],
          ]),
    ["Data di generazione", new Date().toLocaleDateString("it-IT")],
  ].entries()) {
    const y = 561 - i * 78;
    line(k, y, 11, bold);
    line(v, y - 24, 14);
    page.drawLine({
      start: { x: 46, y: y - 38 },
      end: { x: 549, y: y - 38 },
      color: rgb(0.85, 0.88, 0.92),
    });
  }
  line(
    "Solo per verificare la consegna e il download nel gestionale.",
    70,
    11,
    bold,
  );
  return Buffer.from(await doc.save());
}
async function esegui(job, id, token, request = fetch) {
  const voce = job.voce;
  if (voce && ![iban, ipoteca, "Visura camerale ordinaria"].includes(voce))
    throw new Errore("Prestazione sconosciuta.");
  const demo = job.ambiente === "facsimile";
  if (!demo && (!token || job.ambiente !== "sandbox"))
    throw new Errore("Sandbox non disponibile. Nessun invio esterno.");
  if (!job.esterno) {
    const esterno = demo
      ? "demo-" + id
      : (await api(token, "", request, voce)).id;
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(esterno || ""))
      throw new Errore(
        "Identificativo sandbox assente. Verifica prima di ripetere.",
      );
    return ["inviata", { esterno }];
  }
  if (demo)
    return ["pronta", { pdf: (await facsimile(id, voce)).toString("base64") }];
  const path = "/" + encodeURIComponent(job.esterno);
  const stato = await api(token, path, request, voce);
  if (stato.id !== job.esterno)
    throw new Errore("Identificativo della richiesta non corrispondente.");
  if (voce === iban) {
    if (["NEW", "WAIT"].includes(stato.state)) return ["attendi", {}];
    const esito = esiti.get(stato.vopResult);
    if (stato.state !== "DONE" || !esito)
      throw new Errore("Esito IBAN non disponibile.");
    return [
      "pronta",
      { esito, pdf: (await facsimile(id, voce, esito)).toString("base64") },
    ];
  }
  if (voce === ipoteca) {
    if (["in_erogazione", "in_lavorazione"].includes(stato.stato))
      return ["attendi", {}];
    if (stato.stato !== "evasa" || !stato.documento)
      throw new Errore("Ispezione conclusa senza documento disponibile.");
    return [
      "pronta",
      { pdf: await api(token, path + "/documento", request, voce) },
    ];
  }
  if (/annull|errore|negativ|rifiutat|non evasa/i.test(stato.stato_richiesta))
    throw new Errore("Richiesta non evasa dalla sandbox.");
  if (
    !stato.allegati?.length &&
    !/dati disponibili|visura evasa/i.test(stato.stato_richiesta)
  )
    return ["attendi", {}];
  const dati = await api(token, path + "/allegati", request);
  const pdf = await estrai(Buffer.from(dati.file, "base64"));
  return ["pronta", { pdf: pdf.toString("base64") }];
}
const inCorso = new Set();
async function prosegui(
  passo,
  attendi = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  for (let i = 0; i < 24; i++) {
    await attendi(i === 0 ? 2700 : 6500);
    const v = await passo();
    if (v.stato !== "attendi") return;
  }
}
async function handler(req, res, read) {
  const send = (status, obj) => {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(obj));
  };
  if (
    !["http://127.0.0.1:58984", "http://127.0.0.1:58986"].includes(
      req.headers.origin,
    )
  )
    return send(403, {});
  const token = process.env.OPENAPI_IT_TOKEN_SANDBOX?.trim();
  if (req.method === "GET") return send(200, { sandbox: !!token });
  if (
    req.method !== "POST" ||
    !req.headers.authorization?.startsWith("Bearer ")
  )
    return send(401, {});
  try {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 256) return send(413, {});
    }
    const id = JSON.parse(raw).id;
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id))
      return send(400, {});
    const user = await fetch("http://127.0.0.1:58981/user", {
      headers: { authorization: req.headers.authorization },
      signal: AbortSignal.timeout(15000),
    });
    if (!user.ok) return send(401, {});
    const { id: utente } = await user.json();
    async function db(operazione, payload) {
      const r = await fetch("http://127.0.0.1:58982/rpc/servizi_visura_test", {
        method: "POST",
        signal: AbortSignal.timeout(20000),
        headers: {
          Authorization: "Bearer " + read("service_role"),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ utente, pratica_id: id, operazione, payload }),
      });
      if (!r.ok) {
        console.error(
          "Visura locale",
          operazione,
          r.status,
          (await r.json().catch(() => ({}))).code,
        );
        throw Error("db");
      }
      return r.json();
    }
    const key = utente + ":" + id;
    if (inCorso.has(key)) return send(200, { stato: "attendi" });
    const passo = async () => {
      const job = await db("prendi", {});
      if (!job.ticket) return job;
      let result;
      try {
        result = await esegui(job, id, token);
      } catch (e) {
        const errore =
          e instanceof Errore
            ? e.message
            : "Esito sandbox incerto. Controlla la richiesta prima di ripetere.";
        if (job.esterno && !(e instanceof Errore))
          return db("attendi", { ticket: job.ticket });
        result = ["errore", { errore }];
      }
      return db(result[0], { ...result[1], ticket: job.ticket });
    };
    inCorso.add(key);
    let risultato;
    try {
      risultato = await passo();
    } catch (e) {
      inCorso.delete(key);
      throw e;
    }
    if (risultato.stato === "attendi") {
      // Solo richieste già autorizzate. Il DB mantiene il blocco e l'ID anche dopo un riavvio.
      void prosegui(passo)
        .catch(() => console.warn("Controllo visura interrotto"))
        .finally(() => inCorso.delete(key));
    } else inCorso.delete(key);
    return send(200, risultato);
  } catch {
    return send(503, { errore: "Verifica della pratica non disponibile." });
  }
}
module.exports = { prosegui, handler, esegui, estrai, facsimile };
