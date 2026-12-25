/**
 * Il preventivo bagno collegato al sopralluogo e alla pianta: lettura, salvataggio e le foto
 * che passano da una parte all'altra senza ricaricarle a mano (18/12/2026).
 *
 * Le colonne `survey_id`, `survey_area_id`, `planimetria_id`, `planimetria_locale_id` di
 * `bgn_progetti` arrivano con la migrazione 20291220203100. Finché non c'è, il collegamento
 * resta nel browser di chi ha creato il preventivo e si riprova a salvarlo a ogni apertura:
 * il wizard funziona comunque, e nessun salvataggio del preventivo dipende da quelle colonne.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getSurvey } from "@/lib/api/surveys";
import { caricaPlanimetria } from "@/lib/planimetrie/archivio";
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
import { BUCKET_MEDIA_PROGETTI, riferimentoFile } from "@/lib/storage/fileRiservati";
import {
  datiBagnoDalRilievo, leggiCollegamentoBagno, misureDelLocale, piantaDellArea,
  type CollegamentoBagno, type DatiBagnoDalRilievo, type MisureBagno,
} from "@/lib/bagni/catenaSopralluogo";
import type { BgnProgettoMedia } from "@/types/bagni";
import type { SurveyMediaRow } from "@/types/surveys";

const chiave = (progettoId: string) => `bgn-collegamento:${progettoId}`;

function dalBrowser(progettoId: string): CollegamentoBagno | null {
  try {
    const salvato = localStorage.getItem(chiave(progettoId));
    return salvato ? leggiCollegamentoBagno(JSON.parse(salvato) as Record<string, unknown>) : null;
  } catch { return null; }
}

/** Dalla riga del progetto se le colonne ci sono, altrimenti da quello che il browser ricorda. */
export function collegamentoDelProgetto(progetto: { id: string } & Record<string, unknown> | null | undefined): CollegamentoBagno | null {
  if (!progetto?.id) return null;
  return leggiCollegamentoBagno(progetto) ?? dalBrowser(progetto.id);
}

/** Colonna non ancora nel database (migrazione da applicare) o non ancora nota a PostgREST. */
const colonnaMancante = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42703" || e.code === "PGRST204" || /survey_id|survey_area_id|planimetria_id|planimetria_locale_id/.test(e.message ?? ""));

/** Salva il collegamento: nel database se può, altrimenti nel browser. Non lancia mai. */
export async function salvaCollegamentoBagno(progettoId: string, companyId: string, c: CollegamentoBagno): Promise<"database" | "browser"> {
  try { localStorage.setItem(chiave(progettoId), JSON.stringify(c)); } catch { /* navigazione privata */ }
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).from("bgn_progetti").update(c).eq("id", progettoId).eq("company_id", companyId).select("id").maybeSingle();
    if (!error) { try { localStorage.removeItem(chiave(progettoId)); } catch { /* resta */ } return "database"; }
    if (!colonnaMancante(error)) console.warn("[bagni] collegamento al sopralluogo non salvato", error.message);
  } catch { /* rete */ }
  return "browser";
}

export interface RilievoDelBagno {
  codice: string | null;
  titoloPianta: string | null;
  misure: MisureBagno | null;
  dati: DatiBagnoDalRilievo;
  /** Foto dello stato di fatto: quelle dell'ambiente, o tutte se il sopralluogo non ha ambienti. */
  foto: SurveyMediaRow[];
  collegamento: CollegamentoBagno;
}

/** Tutto quello che il wizard prende dal sopralluogo e dalla pianta. Quello che non si può leggere resta vuoto. */
export async function leggiRilievoDelBagno(c: CollegamentoBagno): Promise<RilievoDelBagno> {
  const detail = c.survey_id ? await getSurvey(c.survey_id).catch((): null => null) : null;
  const area = detail?.areas.find((a) => a.id === c.survey_area_id) ?? (detail?.areas.length === 1 ? detail.areas[0] : null);
  const dellArea = piantaDellArea(area?.area_data);
  const planimetriaId = c.planimetria_id ?? dellArea?.id ?? null;
  const pianta = planimetriaId ? await caricaPlanimetria(planimetriaId).catch((): null => null) : null;
  const misure = pianta ? misureDelLocale(pianta.versione.documento, { localeId: c.planimetria_locale_id ?? dellArea?.localeId, livelloId: dellArea?.livelloId, nome: area?.name }) : null;
  const immagini = (detail?.media ?? []).filter((m) => ["photo", "annotated_photo"].includes(m.type) && !!m.url && (!m.mime_type || m.mime_type.startsWith("image/")));
  const foto = area && immagini.some((m) => m.area_id === area.id) ? immagini.filter((m) => m.area_id === area.id) : immagini;
  const bagni = detail ? detail.areas.filter((a) => /bagn|wc/i.test(a.name)).length || (detail.template.category === "bagno" ? detail.areas.length : 1) : 1;
  return {
    codice: detail?.survey.code ?? null,
    titoloPianta: pianta?.riga.titolo ?? null,
    misure,
    dati: datiBagnoDalRilievo({ planimetriaId, survey: detail?.survey ?? {}, area, numeroAree: bagni, campi: detail?.template.schema.area_definition?.fields ?? [],
      // Col modello nuovo le misure del locale stanno negli elementi dell'ambiente, non nei suoi campi.
      elementi: area ? (detail?.elements ?? []).filter((e) => e.area_id === area.id) : [], tipi: detail?.template.schema.element_types ?? [] }, misure),
    foto,
    collegamento: { survey_id: c.survey_id, survey_area_id: area?.id ?? c.survey_area_id, planimetria_id: pianta ? planimetriaId : c.planimetria_id, planimetria_locale_id: misure?.localeId ?? c.planimetria_locale_id },
  };
}

export function useRilievoDelBagno(c: CollegamentoBagno | null) {
  return useQuery({
    queryKey: ["bgn-rilievo", c?.survey_id ?? null, c?.survey_area_id ?? null, c?.planimetria_id ?? null, c?.planimetria_locale_id ?? null],
    enabled: !!c,
    staleTime: 30_000,
    queryFn: () => leggiRilievoDelBagno(c!),
  });
}

/** Il nome del file dice da dove viene: la stessa foto o lo stesso render non entra due volte. */
export const nomeMediaCollegato = (origine: "sop" | "render", id: string) => `${origine}-${id.replace(/[^A-Za-z0-9_-]/g, "")}`;
export const giaTraIMedia = (media: ReadonlyArray<Pick<BgnProgettoMedia, "url">>, origine: "sop" | "render", id: string) =>
  media.some((m) => m.url.includes(`/${nomeMediaCollegato(origine, id)}.`));

/** I preventivi che ricevono le foto del sopralluogo: dove stanno i loro file e le loro righe. */
export type ModuloConRilievo = "bgn" | "rst";
const DOVE: Record<ModuloConRilievo, { cartella: string; tabella: string }> = {
  bgn: { cartella: "bagni", tabella: "bgn_progetti_media" },
  rst: { cartella: "ristrutturazione", tabella: "rst_progetti_media" },
};

const ESTENSIONI: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/**
 * Copia un'immagine (foto del sopralluogo o render della pianta) tra i media del preventivo.
 * Una copia, non un link: i link firmati scadono e il PDF perderebbe la foto.
 * Restituisce null se era già stata aggiunta.
 */
export async function copiaInMediaProgetto(input: {
  companyId: string; progettoId: string; url: string; origine: "sop" | "render"; origineId: string;
  tipo: "situazione" | "render"; caption?: string | null; ordine?: number; modulo?: ModuloConRilievo;
}): Promise<BgnProgettoMedia | null> {
  const { cartella, tabella } = DOVE[input.modulo ?? "bgn"];
  const risposta = await fetch(input.url);
  if (!risposta.ok) throw new Error("Immagine non più disponibile: riapri la scheda e riprova.");
  const blob = await risposta.blob();
  const est = ESTENSIONI[blob.type] ?? "jpg";
  const percorso = `${input.companyId}/${cartella}/${input.progettoId}/${nomeMediaCollegato(input.origine, input.origineId)}.${est}`;
  const { error: errFile } = await supabase.storage.from(BUCKET_MEDIA_PROGETTI).upload(percorso, blob, { contentType: blob.type || "image/jpeg", upsert: false });
  if (errFile) {
    if (/exist|duplicate/i.test(errFile.message)) return null;
    throw new Error(errFile.message);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any;
  let ordine = input.ordine;
  if (ordine === undefined) {
    const { data: ultimo } = await sb.from(tabella).select("ordine").eq("progetto_id", input.progettoId).eq("company_id", input.companyId).order("ordine", { ascending: false }).limit(1).maybeSingle();
    ordine = ((ultimo as { ordine?: number } | null)?.ordine ?? -1) + 1;
  }
  const { data, error } = await sb.from(tabella)
    .insert({ progetto_id: input.progettoId, company_id: input.companyId, tipo: input.tipo, url: riferimentoFile(BUCKET_MEDIA_PROGETTI, percorso), caption: input.caption?.trim() || null, ordine })
    .select("id, progetto_id, company_id, tipo, url, caption, ordine").single();
  if (error) {
    void supabase.storage.from(BUCKET_MEDIA_PROGETTI).remove([percorso]);
    throw new Error(error.message);
  }
  return data as BgnProgettoMedia;
}

/** Il render dal progetto aperto dal preventivo: porta con sé il preventivo, così il risultato torna tra i suoi media. */
export function percorsoRenderDalPreventivo(planimetriaId: string, localeId: string, livelloId: string, progettoId: string): string {
  return `${percorsiPlanimetrie.renderStanza(planimetriaId, localeId, { livelloId, ambito: "fatto" })}&bagno=${encodeURIComponent(progettoId)}`;
}
export const percorsoMediaDelPreventivo = (progettoId: string) => `/azienda/bagni/${progettoId}/modifica?step=media`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** `?bagno=<id>` sulla pagina del render: solo un uuid, mai un testo qualsiasi finito nell'indirizzo. */
export const preventivoDelRender = (params: URLSearchParams): string | null => {
  const v = params.get("bagno");
  return v && UUID.test(v) ? v : null;
};
