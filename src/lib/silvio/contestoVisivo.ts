import type { VoceArchivio } from "@/lib/guide/archivio";

// Solo voci già filtrate dai permessi. Nessun identificativo del cliente nell'URL di aiuto.
export function suggerimentiPagina(pagina: string, ammesse: VoceArchivio[]) {
  const parti = pagina.split(/[?#]/)[0].split("/").filter(Boolean);
  if (parti[0] !== "azienda" || parti.length < 2) return [];
  return ammesse.flatMap(voce => {
    const p = voce.percorso.split(/[?#]/)[0].split("/").filter(Boolean);
    if (!voce.verificata || p.length < 2 || p.length > parti.length ||
        !p.every((segmento, i) => segmento === parti[i] || (i > 1 && segmento.startsWith(":")))) return [];
    return [{ voce, ordine: p.length * 4 + Number(!!voce.principale) * 2 + Number(!!voce.video) }];
  }).sort((a,b) => b.ordine - a.ordine).slice(0, 3).map(r => r.voce);
}

export function campiDaCorreggere() {
  return Array.from(document.querySelectorAll<HTMLElement>(
    'main [aria-invalid="true"], [role="main"] [aria-invalid="true"]'
  )).filter(el => !el.closest('[hidden],[inert],[aria-hidden="true"],[data-silvio-ui],dialog,[role="dialog"]')
    && !el.matches(':disabled,[type="password"],[type="hidden"]') && el.getClientRects().length > 0);
}
