import type { SectionDestinationDocument } from "@/components/preventivi/pdf/sectionDestinations";
type Segnalibro = { title: string; dest: unknown; items?: Segnalibro[] };
type Documento = SectionDestinationDocument & {
  getOutline?: () => Promise<Segnalibro[] | null>;
};

/** Intervalli interi: un allegato con molti serramenti può proseguire per più pagine. */
export async function estrattiSerramenti(doc: Documento) {
  if (!doc.getOutline) return null;
  const voci: Segnalibro[] = [];
  function visita(lista: Segnalibro[]) {
    for (const v of lista) {
      if (v.title.startsWith("sr-section:")) voci.push(v);
      if (v.items) visita(v.items);
    }
  }
  visita((await doc.getOutline()) ?? []);
  if (!voci.length) return null;
  const sezioni = await Promise.all(
    voci.map(async (v) => {
      const dest =
        typeof v.dest === "string"
          ? await doc.getDestination?.(v.dest)
          : v.dest;
      const ref = Array.isArray(dest) ? dest[0] : null;
      const pos =
        typeof ref === "number"
          ? ref
          : ref && doc.getPageIndex
            ? await doc.getPageIndex(ref)
            : -1;
      if (!Number.isInteger(pos) || pos < 0 || pos >= doc.numPages)
        throw Error("Segnalibro non valido");
      return { id: v.title.slice("sr-section:".length), pagina: pos + 1 };
    }),
  );
  if (
    !["allegato_tecnico", "investimento"].every((id) =>
      sezioni.some((s) => s.id === id),
    )
  )
    throw Error("Mancano sezioni del preventivo");
  const inizio = [...new Set(sezioni.map((s) => s.pagina))].sort(
    (a, b) => a - b,
  );
  const essenziali = [
    "cover",
    "proposta",
    "allegato_tecnico",
    "investimento",
    "ambito_offerta",
  ];
  function pagine(ids: string[]) {
    const incluse = new Set([1]);
    for (const s of sezioni)
      if (ids.includes(s.id)) {
        const fine = inizio.find((n) => n > s.pagina) ?? doc.numPages + 1;
        for (let n = s.pagina; n < fine; n++) incluse.add(n);
      }
    return [...incluse].sort((a, b) => a - b);
  }
  return {
    rapida: pagine(essenziali),
    commerciale: pagine([
      ...essenziali,
      "come_funziona",
      "garanzie",
      "render",
      "percorso",
    ]),
    premium: pagine(
      sezioni
        .map((s) => s.id)
        .filter((k) => !["firma", "recesso", "condizioni"].includes(k)),
    ),
    tecnica: pagine([
      "cover",
      "allegato_tecnico",
      "articoli_dedicati",
      "linee_dedicate",
      "macro_dedicate",
    ]),
  };
}

export type FormatoFv = "rapida" | "commerciale" | "tecnica";
export function estrattoFotovoltaico(html: string, formato: FormatoFv) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const pagine = Array.from(doc.querySelectorAll<HTMLElement>(".page"));
  const essenziali = [
    "cover",
    "kit",
    "piano_tetto",
    "componenti",
    "investimento",
    "ambito_offerta",
    "azienda_sintesi",
    "azienda_ipotesi",
    "piano_pagamento",
  ];
  const scelta = new Set(
    formato === "tecnica"
      ? [
          "cover",
          "kit",
          "anteprima",
          "piano_tetto",
          "componenti",
          "produzione",
          "flussi",
          "ambito_offerta",
        ]
      : formato === "commerciale"
        ? [
            ...essenziali,
            "produzione",
            "risparmio",
            "garanzie",
            "iter",
            "anteprima",
            "flussi",
          ]
        : essenziali,
  );
  const id = (p: HTMLElement) =>
    p.querySelector("[data-fv-section]")?.getAttribute("data-fv-section") ?? "";
  const presenti = pagine.map(id);
  if (
    !presenti.includes("cover") ||
    !(formato === "tecnica"
      ? presenti.some((k) => ["componenti", "piano_tetto", "kit"].includes(k))
      : presenti.some((k) => ["investimento", "azienda_sintesi"].includes(k)))
  )
    throw Error(
      "Sezioni insufficienti per l’estratto. Usa il documento completo.",
    );
  if (!presenti.includes("piano_tetto")) scelta.add("anteprima");
  const incluse = pagine.filter((p) => scelta.has(id(p)));
  for (const p of pagine) if (!incluse.includes(p)) p.remove();
  doc.querySelectorAll("script,.pdf-action-bar").forEach((e) => e.remove());
  // La tecnica va al posatore: la fornitura si legge, il suo totale no.
  if (formato === "tecnica") doc.querySelectorAll(".forn-tot").forEach((e) => e.remove());
  incluse.forEach((p, i) => {
    const etichetta =
      p.querySelector<HTMLElement>(".pnum") ??
      p.appendChild(doc.createElement("span"));
    if (!etichetta.classList.contains("pnum"))
      etichetta.style.cssText =
        "position:absolute;bottom:2mm;right:5mm;background:white;color:#16344b;padding:1mm;font:8pt Arial";
    etichetta.textContent = "Estratto · " + (i + 1) + " / " + incluse.length;
  });
  doc.title = "Estratto informativo · " + formato;
  return "<!doctype html>" + doc.documentElement.outerHTML;
}
