// @vitest-environment node
import { expect, it, vi } from "vitest";
import { originaleOpenApi } from "../../../supabase/functions/_shared/originaleSdi";
const d = {
  id: "doc",
  company_id: "az",
  tipo: "fattura",
  numero: "1/42",
  data_emissione: "2026-11-30",
  sdi_id_trasmissione: "tx",
  sdi_identificativo: "777",
};
const iva = "01234567890";
const nome = "IT01234567890_X123.xml";
const xml =
  "\ufeff<p:FatturaElettronica xmlns:p='urn:test'>\r\n<FatturaElettronicaHeader><CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdCodice>" +
  iva +
  "</IdCodice></IdFiscaleIVA></DatiAnagrafici></CedentePrestatore></FatturaElettronicaHeader><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD01</TipoDocumento><Numero>1/42</Numero><Data>2026-11-30</Data><Causale>città</Causale></DatiGeneraliDocumento></DatiGenerali></FatturaElettronicaBody></p:FatturaElettronica>";
function provider(changes = {}, body = xml) {
  const data = {
    id: "tx",
    direction: "outgoing",
    fiscal_id: iva,
    document_number: d.numero,
    issue_date: d.data_emissione,
    details: { sdi_filename: nome, sdi_id: 777 },
    ...changes,
  };
  return vi.fn<typeof fetch>().mockResolvedValueOnce(
    Response.json({ success: true, data }),
  ).mockResolvedValueOnce(new Response(body));
}
it("mantiene nome, BOM, accenti e CRLF senza ritrasmettere", async () => {
  const get = provider();
  const result = await originaleOpenApi(d, iva, "token", false, get);
  expect(result).toEqual({ nome, bytes: new TextEncoder().encode(xml) });
  expect(
    get.mock.calls.map((
      [url, opts],
    ) => [url, opts?.method, new Headers(opts?.headers).get("Content-Type")]),
  ).toEqual(
    ["application/json", "application/xml"].map(
      (m) => ["https://invoice.openapi.com/IT-invoices/tx", "GET", m],
    ),
  );
});
it.each([
  { id: "altro" },
  { direction: "incoming" },
  { fiscal_id: "altro" },
  { document_number: "2" },
  { details: { sdi_filename: nome, sdi_id: 778 } },
  { details: { sdi_filename: "../" + nome, sdi_id: 777 } },
])("blocca metadati errati %j", async (changes) => {
  const get = provider(changes);
  await expect(originaleOpenApi(d, iva, "token", false, get)).rejects.toThrow();
  expect(get).toHaveBeenCalledTimes(1);
});
it.each([
  xml.slice(0, -10),
  xml.replace(iva, "123"),
  xml.replace("1/42", "1/43"),
  "<html/>",
  "{}",
])("blocca una risposta non corrispondente", async (body) => {
  await expect(originaleOpenApi(d, iva, "token", false, provider({}, body)))
    .rejects.toThrow();
});
