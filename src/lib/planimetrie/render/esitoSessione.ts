/** Risposta del gateway e fine del lavoro sono due eventi distinti. */
export function presaInCarico(r: unknown, id: string): boolean {
  if (!r || typeof r !== "object") return false;
  const x = r as Record<string, unknown>;
  return (
    x.success === true &&
    !x.error &&
    x.session_id === id &&
    (x.accepted === true ||
      (typeof x.result_url === "string" && !!x.result_url.trim()))
  );
}

export function esitoSessione(r: {
  status: string;
  result_urls: unknown;
  error_message?: string | null;
}) {
  if (r.status === "completed") {
    const url =
      Array.isArray(r.result_urls) &&
      r.result_urls.find((u) => typeof u === "string" && !!u.trim());
    return url
      ? { stato: "pronto" as const, url: String(url) }
      : {
          stato: "fallito" as const,
          errore:
            "Sessione conclusa senza immagine. Controlla la galleria e i crediti.",
        };
  }
  if (r.status === "cancelled" || r.status === "canceled")
    return { stato: "fallito" as const, errore: "Render annullato" };
  if (r.status === "failed")
    return {
      stato: "fallito" as const,
      errore: r.error_message?.includes("insufficient_credits")
        ? "Crediti finiti"
        : "Render non riuscito. Verifica il saldo crediti.",
    };
  return { stato: "in_corso" as const };
}
