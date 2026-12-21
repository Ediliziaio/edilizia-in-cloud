import { leggiProgetto, revisionePreventivo } from "./revisionePreventivo.ts";
import {
  codificaPdf,
  leggiFirma,
  scaricaOriginale,
} from "./originaleFirmato.ts";
import { type KeyCtx, ToolError } from "./lib.ts";
import { clienteUtente, funzioneComeUtente } from "./aziendaTools.ts";
import { caricaArchivioDelDocumento } from "../_shared/condizioniArchivio.ts";
import { signBathroomProjectMedia } from "../_shared/scopedProjectMedia.ts";
import { fotovoltaicoPdfOriginale } from "../_shared/fotovoltaicoPdfOriginale.ts";
import { fvSchedeFirma } from "../_shared/fvSchedeFirma.ts";

type DB = ReturnType<typeof clienteUtente>;
type ModelloChat = { modulo: string; id: string; chiave: string; nome: string };

export async function preparaPdfIntervento(
  admin: DB,
  ctx: KeyCtx,
  i: ModelloChat,
  pref: string,
  id: string,
  soloFirmato: boolean,
  revisione?: string,
) {
  const cid = ctx.company_id!;
  const db = clienteUtente(ctx);
  const fv = pref === "fv";
  const leggi = async () => {
    const p = await leggiProgetto(db, cid, pref, id, i);
    const s = p.modello_snapshot;
    if (
      revisione &&
      (await revisionePreventivo(db, cid, pref, id, i, 0, p)).revisione !==
        revisione
    ) {
      throw new ToolError(
        "Prezzi, righe o versione modificati. Rileggi dettaglio_preventivo_intervento prima del PDF.",
      );
    }
    const firma = await leggiFirma(db, cid, pref, id);
    if (firma) return { progetto: p, firma };
    if (
      soloFirmato || p.firmato_il ||
      ["accettato", "firmato", "accettata", "firmata"].includes(p.stato)
    ) {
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
        "name,business_name,legal_address,legal_city,legal_postal_code,legal_province,phone,email,vat_number,website,logo_url,brand_primary_color,brand_secondary_color,brand_logo_dark_url",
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
        colore_secondario: a.brand_secondary_color,
        brand_primary_color: a.brand_primary_color,
        brand_secondary_color: a.brand_secondary_color,
        brand_logo_dark_url: a.brand_logo_dark_url,
        logo_chiaro_url: a.brand_logo_dark_url,
      },
    };
  };
  const input = await leggi();
  const prima = JSON.stringify(input);
  const p = input.progetto;
  if (input.firma) {
    const { bytes, ...originale } = await scaricaOriginale(
      admin,
      db,
      ctx,
      input.firma,
    );
    if (prima !== JSON.stringify(await leggi())) {
      throw new ToolError("Firma modificata, rileggi il documento.");
    }
    return { bytes, originale };
  }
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
  return { bytes, originale: null };
}

export async function generaPdfChat(
  admin: DB,
  ctx: KeyCtx,
  i: ModelloChat,
  pref: string,
  id: string,
  incorpora: boolean,
  soloFirmato: boolean,
  revisione?: string,
) {
  const cid = ctx.company_id!;
  const { bytes, originale } = await preparaPdfIntervento(
    admin,
    ctx,
    i,
    pref,
    id,
    soloFirmato,
    revisione,
  );
  if (originale) {
    return {
      ...originale,
      chiave: i.chiave,
      progetto_id: id,
      modello: i.nome,
      blob: incorpora ? codificaPdf(bytes) : undefined,
    };
  }
  return {
    ...await copiaPdfTemporanea(admin, cid, id, bytes, incorpora),
    modello: i.nome, chiave: i.chiave, progetto_id: id,
  };
}

export async function copiaPdfTemporanea(admin: DB, cid: string, id: string, bytes: Uint8Array, incorpora: boolean) {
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
  return { link_pdf: data.signedUrl, valido_per: "15 minuti", blob: incorpora ? codificaPdf(bytes) : undefined };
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
