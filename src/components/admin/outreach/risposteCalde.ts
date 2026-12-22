/** Le risposte di chi è interessato, una per contatto (la più recente), pronte per l'elenco «Da fare». */
export interface RispostaCalda {
  id: string;
  brand_id: string | null;
  contact_id: string | null;
  from_email: string | null;
  subject: string | null;
  snippet: string | null;
  received_at: string;
  contatto: {
    first_name: string | null; last_name: string | null; company_name: string | null;
    phone: string | null; assigned_to: string | null; deleted_at: string | null;
  } | null;
}

export function risposteCalde(righe: RispostaCalda[]) {
  const viste = new Set<string>();
  return [...righe]
    .sort((a, b) => b.received_at.localeCompare(a.received_at))
    .filter((r) => {
      const chi = `${r.brand_id ?? ""}|${r.contact_id ?? r.from_email?.toLowerCase() ?? r.id}`;
      if (viste.has(chi)) return false;
      viste.add(chi);
      return true;
    })
    .map((r) => {
      const c = r.contatto && !r.contatto.deleted_at ? r.contatto : null;
      return {
        tipo: "email" as const,
        id: r.id,
        titolo: [c?.first_name, c?.last_name].filter(Boolean).join(" ").trim() || c?.company_name || r.from_email || "Contatto",
        descrizione: r.snippet?.replace(/\s+/g, " ").trim() || r.subject || "Risposta email",
        data: r.received_at,
        responsabile: c?.assigned_to ?? null,
        nome_responsabile: null as string | null,
        telefono: c?.phone?.trim() || null,
      };
    });
}
