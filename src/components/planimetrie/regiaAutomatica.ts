import { supabase } from "@/integrations/supabase/client";
import {
  configPerApertureInquadrate,
  riferimentiFotogramma,
} from "@/lib/planimetrie/render/configFotogramma";
import { esitoSessione } from "@/lib/planimetrie/render/esitoSessione";
import { tipoStanzaDaDestinazione, pngDaSvg } from "@/lib/planimetrie/render/renderDallaPianta";
import { uploadRenderOriginal } from "@/lib/render/renderStorage";
import { preparaMaterialiStanza } from "@/lib/render/roomMaterialsBoard";
import { getEdgeFunctionAuthHeaders } from "@/modules/render/lib/edgeFunctionClient";
import { DEFAULT_STANZA_CONFIG } from "@/components/render-stanza/StanzaConfigForm";
import { esigiVerificaDocumento } from "../../../shared/planimetrie/verificaDocumento";
import {
  applicaMaterialiProgetto,
  materialiDellaStanza,
} from "../../../shared/planimetrie/materialiProgetto";
import { vincoliDellaStanza } from "../../../shared/render-planimetria/vincoli";
import { svgPiantaStanza } from "../../../shared/render-planimetria/piantaStanza";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { movimentoValido, type MovimentoTour } from "../../../shared/planimetrie/direzioneTour";
import type { ScenaCasa } from "@/lib/planimetrie/regiaCasa";
import { vistaInternaArredata, localeAllaPosizione, passoLibero } from "@/lib/planimetrie/tred";
import { leggiAspetto } from "@/lib/planimetrie/tred/aspettoOpzioni";
import { catturaFotogramma, descriviFotogramma, type Fotogramma } from "./tred/fotogramma";
import { preparaFoto } from "./preparaFotoTour";
import { type PianoFoto } from "./StudioFotografico";

export const orari = {
  giorno: "Soft diffused morning daylight",
  tramonto: "Warm golden hour light, natural shadows",
  sera: "Dusk outside, warm 2700 K practical lights",
};
export const stili = {
  moderno: "warm ivory, natural oak and taupe linen",
  scandinavo: "chalk white, pale ash and oatmeal linen",
  mediterraneo: "lime plaster, terracotta and woven linen",
};
export type Profilo = { ora: keyof typeof orari; stile: keyof typeof stili };
export type Contesto = {
  piano: PianoFoto;
  documento: Planimetria;
  azienda: string;
  utente: string;
  profilo: Profilo;
};
export type PianoScena = {
  s: ScenaCasa;
  vista: Fotogramma;
  mossa: MovimentoTour;
  sid?: string;
  foto?: Blob;
  ai?: boolean;
  clip?: Blob;
  inviata?: boolean;
  reinvio?: boolean;
  panoramica?: boolean;
};
export function firma(p: Profilo) {
  return [
    orari[p.ora],
    stili[p.stile],
    "Same house throughout. Match white balance, shadow softness, door trim, hardware and floor seams. Project materials override palette. Retain every opening and object at its measured position. Photographic indirect light, pore-scale wood grain, fabric fibres, subtle edge wear, realistic glass reflection. No new furnishings or decoration.",
  ].join(". ");
}
// Il generatore fotografico lavora in 3:2. Ritagliamo a 16:9 solo dopo la verifica.
const fotogramma = { larghezza: 1536, altezza: 1024 };
export class RenderRespinto extends Error {}
export function scegliVista(
  s: ScenaCasa,
  vista: "progetto" | "fatto",
  ora: Profilo["ora"],
  panoramica = true,
) {
  const base = {
    pianta: s.pianta,
    localeId: s.locale,
    vista,
    ...fotogramma,
    aspetto: {
      ...leggiAspetto(),
      dentro: true,
      realistico: true,
      effetti: false,
      ora: ora === "giorno" ? 10 : ora === "sera" ? 20 : 18.5,
      luce: ora === "sera" ? ("sera" as const) : ("giorno" as const),
    },
  };
  const opzioni = [62, 70, 78]
    .map((fov) => {
      const telecamera = vistaInternaArredata(s.pianta, s.locale, {
        vista,
        aspetto: fotogramma.larghezza / fotogramma.altezza,
        fov,
        panoramica: panoramica && !s.arredoId,
        arredoId: s.arredoId,
      });
      const r = { ...base, telecamera };
      const m = descriviFotogramma(r);
      const punti =
        (m.arredi_inquadrati?.length ?? 0) * 3 +
        m.aperture_visibili.reduce((a, b) => a + (b.ritagliata ? -2 : 2), 0) -
        fov / 30;
      return { r, punti };
    })
    .filter(
      ({ r }) =>
        localeAllaPosizione(s.pianta, r.telecamera.posizione) === s.locale &&
        passoLibero(s.pianta, vista, r.telecamera.posizione, r.telecamera.posizione),
    );
  const scelta = opzioni.sort((a, b) => b.punti - a.punti)[0];
  if (!scelta) throw Error("Nessuna inquadratura libera per " + s.nome);
  return scelta.r;
}
export async function inquadra(s: ScenaCasa, c: Contesto, i: number, panoramica = true): Promise<PianoScena> {
  esigiVerificaDocumento(c.documento, "render");
  const vista = await catturaFotogramma(
    scegliVista(s, c.piano.ambito === "fatto" ? "fatto" : "progetto", c.profilo.ora, panoramica),
  );
  const m = vista.metadati;
  return {
    s,
    vista,
    panoramica,
    mossa: m.locale.superficie_mq < 6 ? "dettaglio" : i === 0 ? "carrello" : i % 2 ? "sinistra" : "destra",
  };
}
export async function fotografa(
  c: Contesto,
  r: PianoScena,
  signal: AbortSignal,
  salva: (id: string) => void,
) {
  const { azienda, utente, piano, documento, profilo } = c;
  const { vista, s } = r;
  esigiVerificaDocumento(documento, "render");
  const ref = { livello_id: s.piano, locale_id: s.locale, ambito: piano.ambito };
  const vincoli = vincoliDellaStanza(documento, ref);
  if (!vincoli) throw Error("Stanza mancante");
  const base = configPerApertureInquadrate(
    {
      ...structuredClone(DEFAULT_STANZA_CONFIG),
      tipo_stanza: tipoStanzaDaDestinazione(vincoli.locale.destinazione),
      qualita_render: "alta",
      stile_target: profilo.stile,
      intensita: "leggero",
      note_libere: firma(profilo),
    },
    vista.metadati,
  );
  const cfg = await preparaMaterialiStanza(
    applicaMaterialiProgetto(base, materialiDellaStanza(documento, piano.ambito, vincoli.locale.finiture)),
    azienda,
  );
  const path = azienda + "/" + crypto.randomUUID();
  const bucket = "stanza-originals";
  const { storagePath } = await uploadRenderOriginal({
    bucket,
    path: path + "_original.png",
    file: new File([vista.png], "vista.png", { type: "image/png" }),
  });
  const pianta_path = path + "_pianta.png";
  const png = await pngDaSvg(svgPiantaStanza(vincoli, { lingua: "en" }));
  const { error } = await supabase.storage
    .from(bucket)
    .upload(pianta_path, png, { contentType: "image/png" });
  if (error) throw Error("Pianta non caricata");
  const config = {
    ...cfg,
    regia_tour: true,
    planimetria: {
      ...ref,
      planimetria_id: piano.pianta,
      versione: piano.versione,
      locale_nome: s.nome,
      partenza: "vista_3d",
      pianta_path,
      ...riferimentiFotogramma(vista.metadati),
    },
  };
  const headers = await getEdgeFunctionAuthHeaders();
  signal.throwIfAborted();
  const { data } = await supabase
    .from("render_stanza_sessions")
    .insert({
      company_id: azienda,
      created_by: utente,
      status: "pending",
      original_photo_url: storagePath,
      config: config as never,
    })
    .select("id")
    .single();
  if (!data) throw Error("Sessione non creata");
  salva(data.id);
  signal.throwIfAborted();
  void supabase.functions
    .invoke("generate-room-render", {
      headers,
      body: {
        session_id: data.id,
        config,
        target_width: vista.metadati.telecamera.larghezza_px,
        target_height: vista.metadati.telecamera.altezza_px,
      },
    })
    .catch((): void => {});
  return data.id;
}
function pausa(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((ok, ko) => {
    const stop = () => {
      clearTimeout(timer);
      ko(Error("Interrotto"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      ok();
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}
export async function leggiFoto(c: Contesto, s: ScenaCasa, sid: string, signal: AbortSignal) {
  for (let i = 0; i < 85; i++) {
    signal.throwIfAborted();
    const { data } = await supabase
      .from("render_stanza_sessions")
      .select("status,result_urls,error_message,config_snapshot,config")
      .eq("company_id", c.azienda)
      .eq("created_by", c.utente)
      .eq("id", sid)
      .single();
    if (!data) throw Error("Esito render non disponibile");
    const ref = (
      data.config as {
        planimetria?: {
          locale_id: string;
          livello_id: string;
          ambito: string;
          versione: number;
          planimetria_id: string;
        };
      }
    )?.planimetria;
    if (
      !ref ||
      ref.locale_id !== s.locale ||
      ref.livello_id !== s.piano ||
      ref.ambito !== c.piano.ambito ||
      ref.versione !== c.piano.versione ||
      ref.planimetria_id !== c.piano.pianta
    )
      throw Error("Il render non corrisponde alla stanza.");
    const esito = esitoSessione(data);
    if (esito.stato === "fallito") {
      if (data.status === "failed") {
        const messaggio = data.error_message ?? "";
        throw new RenderRespinto(
          /^(Il render ha un.inquadratura|Il render non rispetta la pianta|Il controllo di porte, finestre)/.test(
            messaggio,
          )
            ? messaggio
            : messaggio.includes("insufficient_credits")
              ? "Crediti finiti"
              : "Render non riuscito. Controlla la galleria prima di riprovare.",
        );
      }
      throw Error(esito.errore);
    }
    if (esito.stato === "pronto") {
      const url = new URL(esito.url);
      if (url.protocol !== "https:" || !url.pathname.includes("/stanza-results/" + c.azienda + "/"))
        throw Error("Origine del render inattesa");
      const res = await fetch(url, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
      if (!res.ok) throw Error("Render non disponibile");
      const immagine = await preparaFoto(await res.blob());
      if (immagine.formato !== "16:9") throw Error("Inquadratura verticale inattesa");
      const shot = (data.config_snapshot as { movimento_tour?: unknown } | null)?.movimento_tour;
      return { foto: immagine.blob, ...(movimentoValido(shot) ? { mossa: shot, ai: true } : {}) };
    }
    await pausa(5000, signal);
  }
  throw Error("Render in attesa. Riprendi il controllo senza riordinare.");
}
export type Tariffa = { crediti: number; prova: boolean };
async function invoca(c: Contesto, r: PianoScena, azione: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await supabase.functions.invoke("planimetria-video", {
    body: {
      pianta: c.piano.pianta,
      versione: c.piano.versione,
      locale: r.s.locale,
      richiesta: r.sid,
      formato: "16:9",
      studio: true,
      tour: true,
      modello: "seedance-2.6-foto",
      azione,
      ...extra,
    },
  });
  if (error || !data) throw Error("Esito video non disponibile. Controlla prima di riprovare.");
  return data;
}
export async function tariffa(c: Contesto, righe: PianoScena[]): Promise<Tariffa> {
  const valori = await Promise.all(righe.map((r) => invoca(c, r, "tariffa")));
  const t = valori[0];
  if (
    !t ||
    !Number.isInteger(t.crediti) ||
    t.crediti < 0 ||
    typeof t.prova !== "boolean" ||
    valori.some((v) => v.crediti !== t.crediti || v.prova !== t.prova)
  )
    throw Error("Tariffa video non configurata per questa sequenza");
  return { crediti: t.crediti, prova: t.prova };
}
export class ClipRespinta extends Error {
  constructor(
    message: string,
    readonly retry = false,
  ) {
    super(message);
  }
}
export function azioneClip(stato: string, r: Pick<PianoScena, "inviata" | "reinvio">) {
  if (stato === "rifiutato") return r.reinvio && !r.inviata ? "reinvio" : "conferma";
  if (stato === "assente" && !r.inviata && !r.reinvio) return "crea";
  return "recupera";
}
export async function anima(
  c: Contesto,
  r: PianoScena,
  t: Tariffa,
  vita: boolean,
  signal: AbortSignal,
  inviata: () => void,
): Promise<Blob> {
  if (!r.foto || !r.sid) throw Error("Render mancante");
  let stato = (await invoca(c, r, "stato")).stato;
  const azione = azioneClip(stato, r);
  if (azione === "conferma")
    throw new ClipRespinta("Invio respinto. Conferma di nuovo per riprovare una volta.", true);
  if (azione === "crea" || azione === "reinvio") {
    const foto = (await preparaFoto(r.foto, t.prova)).src;
    signal.throwIfAborted();
    inviata();
    stato = (
      await invoca(c, r, "crea", {
        ...t,
        foto,
        reinvio: azione === "reinvio",
        conferma: true,
        ripresa: r.mossa,
        vita,
      })
    ).stato;
  }
  for (let i = 0; i < 52; i++) {
    signal.throwIfAborted();
    if (stato === "completato") {
      const blob = await invoca(c, r, "scarica");
      if (!(blob instanceof Blob) || !blob.size) throw Error("Clip non disponibile");
      return new Blob([blob], { type: "video/mp4" });
    }
    if (stato === "saldo_provider")
      throw Error(
        "OpenRouter ha rifiutato il pagamento (402). Controlla saldo e limite della chiave. Le scene successive sono in pausa. Puoi montare le foto senza crediti.",
      );
    if (stato === "fallito") throw new ClipRespinta("Clip fallita. Puoi montare le altre scene.");
    if (!["attesa", "prenotato", "riprova"].includes(stato))
      throw Error("Esito video: " + String(stato) + ". Controlla la richiesta prima di riprovare.");
    await pausa(12000, signal);
    stato = (await invoca(c, r, "stato")).stato;
  }
  throw Error("Video ancora in elaborazione. Riprendi il controllo.");
}
