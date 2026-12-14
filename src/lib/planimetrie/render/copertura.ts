import { isRenderStale } from "@/lib/render/renderStatus";
import { ambitoGeometriaDelPiano } from "../../../../shared/planimetrie/materialiProgetto";
import type { Planimetria } from "../../../../shared/planimetrie/modello";
import type { RenderDellaPianta } from "./renderDallaPianta";

export function chiaveStanza(livelloId: string, localeId: string) {
  return JSON.stringify([livelloId, localeId]);
}

export function coperturaRender(
  documento: Planimetria,
  versione: number,
  ambito: string,
  renders: readonly RenderDellaPianta[],
) {
  const piani = new Map(
    documento.livelli.map((p) => [
      p.id,
      ambitoGeometriaDelPiano(documento, p.id, ambito),
    ]),
  );
  const attuali = new Map<string, string>();
  const inCorso = new Set<string>();
  const gallerie = new Map<
    string,
    Array<{ id: string; url: string; salvato: boolean; creato: string }>
  >();
  for (const r of [...renders].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  )) {
    const p = r.planimetria;
    if (!p?.livello_id || !p.locale_id || !piani.has(p.livello_id)) continue;
    const key = chiaveStanza(p.livello_id, p.locale_id);
    const corrente =
      p.versione === versione &&
      p.ambito === piani.get(p.livello_id) &&
      (p.materiali_ambito ?? p.ambito) === ambito;
    if (
      corrente &&
      [
        "pending",
        "processing",
        "generating",
        "in_progress",
        "queued",
        "running",
      ].includes(r.status) &&
      !isRenderStale(r.status, r.created_at)
    )
      inCorso.add(key);
    const url = r.result_urls?.[0];
    if (r.status !== "completed" || !url) continue;
    const items = gallerie.get(key) ?? [];
    items.push({
      id: r.id,
      url,
      salvato: !!r.saved_to_gallery,
      creato: r.created_at,
    });
    gallerie.set(key, items);
    if (corrente && !attuali.has(key)) attuali.set(key, url);
  }
  return { attuali, inCorso, gallerie };
}
