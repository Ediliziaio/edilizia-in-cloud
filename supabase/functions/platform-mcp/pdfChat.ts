import { type KeyCtx, ToolError } from "./lib.ts";
import { clienteUtente, funzioneComeUtente } from "./aziendaTools.ts";
import { caricaArchivioDelDocumento } from "../_shared/condizioniArchivio.ts";
import { signBathroomProjectMedia } from "../_shared/scopedProjectMedia.ts";
import { fotovoltaicoPdfOriginale } from "../_shared/fotovoltaicoPdfOriginale.ts";
import { fvSchedeFirma } from "../_shared/fvSchedeFirma.ts";

type DB = ReturnType<typeof clienteUtente>;
type ModelloChat = { modulo: string; id: string; chiave: string; nome: string };

export async function generaPdfChat(
  admin: DB,
  ctx: KeyCtx,
  i: ModelloChat,
  pref: string,
  id: string,
  incorpora: boolean,
) {
  const cid = ctx.company_id!;
  const db = clienteUtente(ctx);
  const fv = pref === "fv";
  const leggi = async () => {
    const query = db.from(pref + "_progetti").select("*").eq("company_id", cid)
      .eq("id", id);
    const { data: p, error } =
      await (fv ? query.eq("annullato", false) : query.is("deleted_at", null))
        .maybeSingle();
    const s = p?.modello_snapshot;
    if (
      error || p?.company_id !== cid || p.id !== id || s?.version !== 1 ||
      s.companyId !== cid || s.modelId !== i.id ||
      (!fv && s.modulo !== i.modulo) ||
      s.template?.company_id !== cid ||
      s.template.pdf_blocchi?.modulo_intervento !== i.id ||
      !Number.isFinite(Date.parse(s.capturedAt))
    ) {
      throw new ToolError(
        "Progetto o modello salvato non disponibile. Controlla la chiave e la bozza.",
      );
    }
    if (p.firmato_il || p.stato === "accettato") {
      throw new ToolError(
        "Per documenti accettati consulta l’originale archiviato nel gestionale.",
      );
    }
    if (fv) return { progetto: p };
    const sr = pref === "sr";
    const righe = (table: string) =>
      db.from(table).select("*").eq("company_id", cid).eq("progetto_id", id)
        .order("position").order("id").limit(201);
    const [accessori, servizi, risparmio] = sr
      ? await Promise.all([
        righe("sr_accessori_progetto"),
        righe("sr_servizi_progetto"),
        db.from("sr_calcolo_risparmio").select("*").eq("company_id", cid).eq(
          "progetto_id",
          id,
        ).maybeSingle(),
      ])
      : [];
    if (
      sr &&
      (accessori?.error || servizi?.error || risparmio?.error ||
        !accessori?.data || !servizi?.data || accessori.data.length > 200 ||
        servizi.data.length > 200)
    ) {
      throw new ToolError("Dati dei serramenti incompleti.");
    }
    const [v, f, c, condizioni_archivio] = await Promise.all([
      sr
        ? righe("sr_serramenti_progetto")
        : db.from(pref + "_computo_voci").select("*").eq("company_id", cid).eq(
          "progetto_id",
          id,
        ).order("ordine").order("id").limit(201),
      sr
        ? righe("sr_progetti_media")
        : db.from(pref + "_progetti_media").select("*").eq("company_id", cid)
          .eq(
            "progetto_id",
            id,
          ).order("ordine").order("id").limit(101),
      db.from("companies").select(
        "name,business_name,legal_address,legal_city,legal_postal_code,legal_province,phone,email,vat_number,website,logo_url,brand_primary_color,brand_logo_dark_url",
      ).eq("id", cid).maybeSingle(),
      caricaArchivioDelDocumento(db, cid, {
        associatoId: s.template.condizioni_modello_id,
        origine: p.condizioni_origine,
      }),
    ]);
    const a = c.data;
    if (
      !a || c.error || v.error || f.error || !v.data?.length ||
      v.data.length > 200 || !f.data || f.data.length > 100
    ) {
      throw new ToolError(
        "Dati incompleti o progetto oltre 200 voci o 100 foto. Verifica nel gestionale.",
      );
    }
    return {
      progetto: p,
      computo: v.data,
      detail: sr
        ? {
          serramenti: v.data,
          accessori: accessori?.data,
          servizi: servizi?.data,
          risparmio: risparmio?.data,
        }
        : undefined,
      media: f.data,
      condizioni_archivio,
      company: {
        name: a.name,
        ragione_sociale: a.business_name ?? a.name,
        indirizzo: [
          a.legal_address,
          a.legal_postal_code,
          a.legal_city,
          a.legal_province,
        ].filter(Boolean).join(", "),
        telefono: a.phone,
        email: a.email,
        partita_iva: a.vat_number,
        website: a.website,
        logo_url: a.logo_url,
        colore_marca: a.brand_primary_color,
        brand_primary_color: a.brand_primary_color,
        brand_logo_dark_url: a.brand_logo_dark_url,
        logo_chiaro_url: a.brand_logo_dark_url,
      },
    };
  };
  const input = await leggi();
  const prima = JSON.stringify(input);
  const p = input.progetto;
  let bytes: Uint8Array;
  if (fv) {
    if (
      (!(p.prezzo_vendita_iva_inclusa > 0) ||
        (p.cliente_tipo === "azienda" && !p.economia_azienda))
    ) {
      throw new ToolError(
        "Completa il calcolo con documento_fotovoltaico e conferma l'eventuale prospetto aziendale.",
      );
    }
    const doc = await funzioneComeUtente(ctx, pref + "-genera-pdf", {
      progetto_id: id,
      solo_anteprima: true,
      verifica_documento: true,
      tipo: "vendita",
    });
    if (
      doc.documento_verificato !== true || typeof doc.html !== "string" ||
      !doc.html
    ) {
      throw new ToolError("Anteprima del progetto non disponibile.");
    }
    try {
      bytes = await fotovoltaicoPdfOriginale(
        new TextEncoder().encode(doc.html),
        await fvSchedeFirma(db, cid, id),
      );
    } catch {
      throw new ToolError(
        "Conversione o schede tecniche non disponibili. Verifica il servizio PDF del gestionale.",
      );
    }
  } else {
    try {
      const media = await signBathroomProjectMedia(
        db,
        cid,
        id,
        input.media!,
        Deno.env.get("SUPABASE_URL")!,
        i.modulo,
      );
      const { renderConSessione } = await import("./renderModelli.mjs");
      bytes = await renderConSessione(db, i.modulo, { ...input, media });
    } catch {
      throw new ToolError(
        "PDF non generato. Verifica immagini, modello e totali salvati nel gestionale.",
      );
    }
  }
  if (
    bytes.length > 20971520 ||
    new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-"
  ) throw new ToolError("PDF non valido o oltre 20 MB.");
  if (prima !== JSON.stringify(await leggi())) {
    throw new ToolError(
      "Il progetto è cambiato. Controllalo prima di rigenerare il PDF.",
    );
  }
  const path = cid + "/" + id + "/" + crypto.randomUUID() + ".pdf";
  const bucket = admin.storage.from("mcp-pdf-chat");
  const { error } = await bucket.upload(path, bytes, {
    contentType: "application/pdf",
    cacheControl: "0",
    upsert: false,
  });
  if (error) throw new ToolError("Salvataggio del PDF non riuscito.");
  const { data, error: err } = await bucket.createSignedUrl(path, 900);
  if (err || !data?.signedUrl) {
    await bucket.remove([path]);
    throw new ToolError("Link privato non disponibile.");
  }
  // Il link scade indipendentemente dalla pulizia dei file. Non toccare gli originali.
  const runtime =
    (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } })
      .EdgeRuntime;
  runtime?.waitUntil(
    pulisciCopieChat(admin).catch(() =>
      console.warn("Pulizia copie PDF da riprovare")
    ),
  );
  const blob = incorpora ? codificaPdf(bytes) : undefined;
  return {
    link_pdf: data.signedUrl,
    valido_per: "15 minuti",
    modello: i.nome,
    chiave: i.chiave,
    progetto_id: id,
    blob,
  };
}

export function rispostaPdf(result: Record<string, unknown>) {
  const { blob, ...info } = result;
  const uri = String(info.link_pdf);
  const url = new URL(uri);
  if (
    url.origin !== new URL(Deno.env.get("SUPABASE_URL")!).origin ||
    !url.pathname.startsWith("/storage/v1/object/sign/") ||
    !url.searchParams.get("token")
  ) {
    throw new ToolError("Link PDF non verificato.");
  }
  const mimeType = "application/pdf";
  const name = "preventivo.pdf";
  return {
    content: [
      { type: "text", text: JSON.stringify(info, null, 2) },
      {
        type: "text",
        text: "[Scarica il preventivo PDF](<" + uri + ">) · link valido per " +
          info.valido_per,
      },
      typeof blob === "string"
        ? { type: "resource", resource: { uri, mimeType, blob } }
        : { type: "resource_link", uri, name, mimeType },
    ],
  };
}

async function pulisciCopieChat(admin: DB) {
  const bucket = "mcp-pdf-chat";
  const { data, error } = await admin.rpc("storage_oggetti_scaduti", {
    p_bucket: bucket,
    p_giorni: 1,
  });
  if (error) throw error;
  const paths = (data ?? []).map((r: { nome: string }) => r.nome).filter((
    name: string,
  ) => /^[a-f0-9-]{36}\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.pdf$/i.test(name));
  if (paths.length) {
    const removed = await admin.storage.from(bucket).remove(paths);
    if (removed.error) throw removed.error;
  }
}

function codificaPdf(bytes: Uint8Array) {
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

// Si usa esclusivamente il link firmato prodotto dal generatore interno, senza privilegi aggiuntivi.
export async function incorporaClassico(result: Record<string, unknown>) {
  const link = new URL(String(result.link_pdf));
  if (
    link.origin !== new URL(Deno.env.get("SUPABASE_URL")!).origin ||
    !link.pathname.startsWith("/storage/v1/object/sign/") ||
    !link.searchParams.get("token")
  ) return result;
  try {
    const response = await fetch(link, {
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    const size = Number(response.headers.get("content-length"));
    if (!response.ok || !(size > 0 && size <= 2097152)) {
      await response.body?.cancel();
      return result;
    }
    return {
      ...result,
      blob: codificaPdf(new Uint8Array(await response.arrayBuffer())),
    };
  } catch {
    return result;
  }
}
