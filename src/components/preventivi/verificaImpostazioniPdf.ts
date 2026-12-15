type Pagina = { chiave?: string; visibile?: boolean; id?: string; visible?: boolean };

function pagine(value: unknown): Pagina[] {
  return Array.isArray(value) ? value.filter(p => p && typeof p === "object") : [];
}

export function verificaModello(modello: object) {
  const campi = modello as Record<string, unknown>;
  const ordine = [...pagine(campi.pdf_ordine_capitoli), ...pagine(campi.pdf_pages_order)];
  const attiva = (id: string) => ordine.some(p => (p.chiave ?? p.id) === id && (p.visibile ?? p.visible) === true);
  const testo = String(campi.condizioni_legali_testo ?? "").replace(/<[^>]*>|&nbsp;|\s/gi, "");
  const condizioni = ordine.find(p => (p.chiave ?? p.id) === "condizioni");
  return {
    documenti: attiva("documenti"),
    diario: attiva("diario"),
    condizioni: campi.condizioni_legali_attivo === true && !testo &&
      (condizioni?.visibile ?? condizioni?.visible) !== false,
  };
}
