import { leggiXml } from "./xmlMinimo.ts";

export type DocumentoSdi = {
  id: string;
  company_id: string;
  numero: string;
  data_emissione: string;
  sdi_id_trasmissione: string | null;
  sdi_identificativo: string | null;
  tipo: string;
};
export type FileSdi = { nome: string; bytes: Uint8Array };
export const indisponibile =
  "Originale SdI non verificabile. Nessuna copia rigenerata. Riprova o recupera il file dal cassetto fiscale.";
export function esigi(ok: unknown): asserts ok {
  if (!ok) throw new Error(indisponibile);
}
export const nomeSicuro = (s: unknown): s is string =>
  typeof s === "string" &&
  /^[A-Za-z]{2}[a-zA-Z0-9]{2,28}_[a-zA-Z0-9]{1,5}\.xml(?:\.p7m)?$/i.test(s);
export function controllaXml(bytes: Uint8Array, d: DocumentoSdi, iva: string) {
  const testo = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  esigi(!/<!DOCTYPE|<!ENTITY/i.test(testo));
  const root = leggiXml(testo)?.figli[0];
  esigi(root?.tagName === "FatturaElettronica");
  function campo(...path: string[]) {
    let nodo = root!;
    for (const name of path) {
      const figli = nodo.figli.filter((f) => f.tagName === name);
      esigi(figli.length === 1);
      nodo = figli[0];
    }
    return nodo.textContent.trim();
  }
  const dati = [
    "FatturaElettronicaBody",
    "DatiGenerali",
    "DatiGeneraliDocumento",
  ];
  esigi(
    campo(...dati, "Numero") === d.numero &&
      campo(...dati, "Data") === d.data_emissione,
  );
  const parte =
    ["TD16", "TD17", "TD18", "TD19"].includes(campo(...dati, "TipoDocumento"))
      ? "CessionarioCommittente"
      : "CedentePrestatore";
  esigi(
    campo(
      "FatturaElettronicaHeader",
      parte,
      "DatiAnagrafici",
      "IdFiscaleIVA",
      "IdCodice",
    ) === iva,
  );
}
export async function leggiLimitato(r: Response) {
  const max = 16 * 1024 * 1024;
  esigi(
    r.status === 200 && r.body &&
      Number(r.headers.get("content-length") || 0) <= max,
  );
  const reader = r.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      esigi(size <= max);
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  esigi(size > 0);
  return bytes;
}
export async function originaleOpenApi(
  d: DocumentoSdi,
  iva: string,
  token: string,
  sandbox: boolean,
  request: typeof fetch = fetch,
): Promise<FileSdi> {
  const id = d.sdi_id_trasmissione;
  esigi(token && id && /^[A-Za-z0-9_-]+$/.test(id));
  const url = "https://" + (sandbox ? "test." : "") +
    "invoice.openapi.com/IT-invoices/" + id;
  const signal = AbortSignal.timeout(20000);
  const get = async (mime: string) =>
    leggiLimitato(
      await request(url, {
        method: "GET",
        signal,
        redirect: "error",
        headers: {
          Authorization: "Bearer " + token,
          Accept: mime,
          "Content-Type": mime,
        },
      }),
    );
  const res = JSON.parse(
    new TextDecoder().decode(await get("application/json")),
  );
  const f = res?.data;
  esigi(
    res.success === true && f?.id === id && f.direction === "outgoing" &&
      f.fiscal_id === iva && f.document_number === d.numero &&
      String(f.issue_date).slice(0, 10) === d.data_emissione,
  );
  const nome = f.details?.sdi_filename;
  esigi(
    nomeSicuro(nome) && !nome.toLowerCase().endsWith(".p7m") &&
      f.details.sdi_id &&
      (!d.sdi_identificativo ||
        String(f.details.sdi_id) === d.sdi_identificativo),
  );
  const bytes = await get("application/xml");
  controllaXml(bytes, d, iva);
  return { nome, bytes };
}
