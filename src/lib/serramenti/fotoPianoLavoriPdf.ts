import { SR_PERCORSO_DEFAULT } from "@/types/serramenti";
import type { SrPercorsoFase, SrTemplatePdfRow } from "@/types/serramenti";
import { conOrigine } from "@/lib/pdf/fotoBlocchi";
import { toDataUrl } from "./pdfImageUtils";
import {
  eFotoDiSerie,
  leggiFotoPagina,
} from "../../../supabase/functions/_shared/blocchiPreventivo";

export interface FotoPianoLavoriPdf {
  fasi: Array<string | null>;
  personalizzata?: string | null;
  illustrativa: boolean;
}

export function scenaFase(fase: Pick<SrPercorsoFase, "nome">): string | null {
  const nome = fase.nome.toLocaleLowerCase("it-IT");
  if (/riliev|misur|sopralluog/.test(nome)) return "rilievo";
  if (/consegn|collaud/.test(nome)) return "consegna";
  if (/conferm|approv|ordine/.test(nome)) return "conferma";
  if (/analisi|scelt|configur|finitur|material/.test(nome)) return "scelte";
  if (/posa|montagg|install/.test(nome)) return "posa";
  return null;
}

export async function caricaFotoPianoLavori(
  template: Partial<SrTemplatePdfRow> | null | undefined,
): Promise<FotoPianoLavoriPdf | null> {
  const percorso = template?.percorso_cliente ?? SR_PERCORSO_DEFAULT;
  if (
    !percorso.attivo ||
    percorso.immagini_illustrative === false ||
    template?.pdf_pages_order?.some((p) => p.id === "percorso" && !p.visible)
  )
    return null;
  const modulo = template?.pdf_blocchi?.modulo_intervento;
  const scelta = leggiFotoPagina(
    "percorso",
    "serramenti",
    template?.pdf_blocchi,
  );
  const carica = async (url: string) => {
    try {
      return await toDataUrl(conOrigine(url));
    } catch {
      return null;
    }
  };
  if (scelta && !eFotoDiSerie(scelta))
    return {
      fasi: [],
      personalizzata: await carica(scelta),
      illustrativa: false,
    };
  if (template?.pdf_blocchi?.studio_immagini === "essenziale") return null;
  const pagina = template?.pdf_blocchi?.pagina_percorso as
    { senzaFoto?: boolean; foto?: string[] } | undefined;
  const defaults = template?.pdf_blocchi?.modulo_defaults as
    Record<string, unknown> | undefined;
  const fabbrica = defaults?.pagina_percorso as typeof pagina;
  if (
    pagina?.senzaFoto &&
    !fabbrica?.senzaFoto &&
    percorso.immagini_illustrative !== true
  )
    return null;
  if (
    scelta &&
    pagina?.foto?.[0] === scelta &&
    fabbrica?.foto?.[0] !== scelta
  ) {
    return {
      fasi: [],
      personalizzata: await carica(scelta),
      illustrativa: true,
    };
  }
  const altre = !!modulo && modulo !== "finestre";
  if (altre && template?.pdf_blocchi?.modulo_edizione !== 2) return null;
  const scene = percorso.fasi.map(scenaFase);
  // Nei modelli diversi da Finestre usare scene neutre, senza associare un infisso alla voce.
  const generiche: Record<string, string> = {
    rilievo: "/pdf-stock/comune/controllo-finale.jpg",
    scelte: "/pdf-stock/comune/domande.jpg",
    conferma: "/pdf-stock/comune/consegna-documenti.jpg",
    consegna: "/pdf-stock/comune/giro-consegna.jpg",
  };
  const immagini = new Map(
    await Promise.all(
      [...new Set(scene.filter((s): s is string => s !== null))].map(
        async (scena) => {
          const url = altre
            ? generiche[scena]
            : `/pdf-stock/serramenti/piano-${scena}-v3.jpg`;
          return [scena, url ? await carica(url) : null] as const;
        },
      ),
    ),
  );
  return {
    fasi: scene.map((scena) => (scena ? (immagini.get(scena) ?? null) : null)),
    illustrativa: true,
  };
}

export type FotoStudioSr = {
  campioni?: string | null;
  fascicolo?: string | null;
  assistenza?: string | null;
};
export async function caricaFotoStudioSr(
  t: Partial<SrTemplatePdfRow> | null | undefined,
): Promise<FotoStudioSr> {
  const blocchi = t?.pdf_blocchi;
  if (blocchi?.studio_immagini === "essenziale") return {};
  const modulo = blocchi?.modulo_intervento;
  const finestre = !modulo || modulo === "finestre";
  const visibile = (id: string) =>
    !t?.pdf_pages_order?.some((p) => p.id === id && !p.visible);
  const leggi = async (nome: string) => {
    try {
      return await toDataUrl(
        conOrigine("/pdf-stock/serramenti/studio-" + nome + ".jpg"),
      );
    } catch {
      return null;
    }
  };
  const [campioni, fascicolo, assistenza] = await Promise.all([
    finestre && visibile("come_funziona") ? leggi("campioni") : null,
    finestre && visibile("documenti") ? leggi("fascicolo") : null,
    visibile("garanzie")
      ? finestre
        ? leggi("assistenza")
        : toDataUrl(
            conOrigine("/pdf-stock/comune/storia-assistenza.jpg"),
          ).catch((): null => null)
      : null,
  ]);
  return { campioni, fascicolo, assistenza };
}
