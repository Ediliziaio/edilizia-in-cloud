import { type KeyCtx, ToolError } from "./lib.ts";
import { type clienteUtente } from "./aziendaTools.ts";
import { quoteStorageForActor } from "../generate-quote-pdf/actorStorage.ts";
type ClientFirma = ReturnType<typeof clienteUtente>;

export async function leggiFirma(
  db: ClientFirma,
  cid: string,
  pref: string,
  progetto: string,
) {
  const fv = pref === "fv";
  let documento = progetto;
  if (!fv && pref !== "quote") {
    const modulo = pref === "bgn" ? "bagni" : pref === "tet" ? "tetti" : pref;
    const { data, error } = await db.from("quotes").select("id").eq(
      "company_id",
      cid,
    ).eq("source", "modulo:" + modulo + ":" + progetto).maybeSingle();
    if (error) throw new ToolError("Riferimento alla firma non verificabile.");
    if (!data) return null;
    documento = data.id;
  }
  const colonna = fv ? "fv_progetto_id" : "quote_id";
  const { data, error } = await db.from("signature_requests").select(
    "id,company_id,status,signed_at,gruppo_firma_id,firmatari_richiesti,signed_pdf_path,signed_pdf_hash",
  )
    .eq("company_id", cid).eq("tipo_documento", fv ? "fv" : "quote").eq(
      colonna,
      documento,
    ).eq("status", "signed")
    .order("signed_at", { ascending: false }).order("id").limit(1)
    .maybeSingle();
  if (error) throw new ToolError("Impossibile controllare le firme.");
  if (!data) return null;
  const gruppo = Number(data.firmatari_richiesti) > 1;
  const id = gruppo ? data.gruppo_firma_id : data.id;
  const path = cid + "/firmati/" + (gruppo ? "gruppo-" : "") + id +
    (fv ? "-completo" : "") + ".pdf";
  if (
    !data.signed_at ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) ||
    data.signed_pdf_path !== path ||
    !/^[a-f0-9]{64}$/i.test(data.signed_pdf_hash ?? "")
  ) {
    throw new ToolError(
      "Originale firmato incompleto o in attesa di altre firme. Nessun PDF rigenerato.",
    );
  }
  if (gruppo) {
    const firme = await db.from("signature_requests").select(
      "id,signed_at,signed_pdf_path,signed_pdf_hash",
    )
      .eq("company_id", cid).eq("gruppo_firma_id", id).eq(colonna, documento)
      .eq("status", "signed");
    if (
      firme.error || !firme.data ||
      firme.data.length < Number(data.firmatari_richiesti) ||
      firme.data.some((r) =>
        !r.signed_at || r.signed_pdf_path !== path ||
        r.signed_pdf_hash !== data.signed_pdf_hash
      )
    ) {
      throw new ToolError("Firme congiunte non verificabili.");
    }
  }
  return {
    documento,
    fv,
    path,
    hash: String(data.signed_pdf_hash).toLowerCase(),
  };
}

export async function scaricaOriginale(
  admin: ClientFirma,
  db: ClientFirma,
  ctx: KeyCtx,
  firma: NonNullable<Awaited<ReturnType<typeof leggiFirma>>>,
) {
  const client = firma.fv ? db : quoteStorageForActor(
    db,
    ctx.created_by,
    () => ({ id: firma.documento, company_id: ctx.company_id! }),
    admin,
  );
  const storage = client.storage.from("quote-pdfs");
  const file = await storage.download(firma.path);
  if (file.error || !file.data || file.data.size > 20971520) {
    throw new ToolError("Originale firmato non accessibile o oltre 20 MiB.");
  }
  const buffer = await file.data.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
  const hash = Array.from(digest, (x) => x.toString(16).padStart(2, "0")).join(
    "",
  );
  if (
    hash !== firma.hash ||
    new TextDecoder().decode(buffer.slice(0, 5)) !== "%PDF-"
  ) {
    throw new ToolError(
      "Impronta del PDF firmato non corrispondente. Nessun documento consegnato.",
    );
  }
  const link = await storage.createSignedUrl(firma.path, 900);
  if (link.error || !link.data?.signedUrl) {
    throw new ToolError("Link all’originale non disponibile.");
  }
  return {
    link_pdf: link.data.signedUrl,
    valido_per: "15 minuti",
    firmato: true,
    sha256: hash,
    bytes: new Uint8Array(buffer),
  };
}

export function codificaPdf(bytes: Uint8Array) {
  if (
    bytes.length > 2 * 1024 * 1024 ||
    new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-"
  ) return undefined;
  let binary = "";
  for (let n = 0; n < bytes.length; n += 8192) {
    binary += String.fromCharCode(...bytes.subarray(n, n + 8192));
  }
  return btoa(binary);
}
