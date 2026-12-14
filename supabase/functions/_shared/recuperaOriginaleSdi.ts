import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { leggiImpostazionePiattaforma } from "./getPlatformSetting.ts";
import { sha256 } from "./recuperoInvioSdi.ts";
import {
  controllaXml,
  type DocumentoSdi,
  esigi,
  type FileSdi,
  nomeSicuro,
  originaleOpenApi,
} from "./originaleSdi.ts";

// L'ambiente e il provider devono essere quelli dell'invio, anche dopo un cambio di contratto.
export async function recuperaOriginaleSdi(
  db: SupabaseClient,
  d: DocumentoSdi,
  iva: string,
): Promise<FileSdi> {
  const tx = d.sdi_id_trasmissione;
  esigi(tx && !tx.startsWith("MAN-") && iva);
  const { data: log, error } = await db.from("sdi_log").select("errori").eq(
    "company_id",
    d.company_id,
  )
    .eq("documento_id", d.id).eq("sdi_id", tx).in("evento", [
      "invio_completato",
      "invio_accettato",
    ]).order("created_at", { ascending: false }).limit(1).maybeSingle();
  esigi(!error);
  const m = log?.errori;
  if (m?.provider === "aruba") {
    // Solo il payload identificato dall'impronta registrata prima della POST.
    const path = m.firmato ? m.p7m_path : m.xml_path;
    esigi(
      typeof path === "string" && path.startsWith(d.company_id + "/") &&
        nomeSicuro(m.filename) && m.numero === d.numero &&
        m.data === d.data_emissione && m.fiscal_id === iva,
    );
    esigi(Boolean(m.firmato) === /\.p7m$/i.test(m.filename));
    const { data, error } = await db.storage.from("fatture-xml").download(path);
    esigi(!error && data && data.size > 0);
    const bytes = new Uint8Array(await data.arrayBuffer());
    esigi(await sha256(bytes) === m.payload_sha256);
    if (!m.firmato) controllaXml(bytes, d, iva);
    return { nome: m.filename, bytes };
  }
  let endpoint = m?.endpoint;
  if (!endpoint) {
    const { data, error } = await db.from("sdi_provider_responses").select(
      "endpoint",
    )
      .eq("company_id", d.company_id).eq("documento_id", d.id).eq(
        "provider",
        "openapi",
      )
      .eq("response_json->data->>id", tx).order("created_at", {
        ascending: false,
      }).limit(1).maybeSingle();
    esigi(!error && data);
    endpoint = data.endpoint;
  }
  const sandbox = endpoint === "https://test.invoice.openapi.com/IT-invoices" ||
    endpoint === "https://test.invoice.openapi.com/IT-invoices/" + tx;
  esigi(
    sandbox || endpoint === "https://invoice.openapi.com/IT-invoices" ||
      endpoint === "https://invoice.openapi.com/IT-invoices/" + tx,
  );
  const key = sandbox ? "openapi_it_token_sandbox" : "openapi_it_token";
  const token = (await leggiImpostazionePiattaforma(key) ||
    Deno.env.get(key.toUpperCase()) || "").trim();
  return originaleOpenApi(d, iva, token, sandbox);
}
