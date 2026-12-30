export interface VoceStorico {
  id: string;
  ticket_id: string | null;
  created_at: string;
  stato: string | null;
  stato_chiusura: string | null;
  note_chiusura: string | null;
  ore_lavoro: number | null;
  ore_lavoro_effettive: number | null;
  firma_tecnico_url: string | null;
  firma_cliente?: string | null;
  foto_chiusura: string[] | null;
  foto_urls: string[] | null;
  ticket?: { subject: string; id: string } | null;
}
type Richiesta = { id: string; subject: string; status: string; created_at: string };
export function ricostruisciStorico(tickets: Richiesta[], rapporti: VoceStorico[]): VoceStorico[] {
  const indice = new Map(tickets.map(t => [t.id,t]));
  const coperti = new Set(rapporti.map(r => r.ticket_id));
  const righe: VoceStorico[] = [...new Map(rapporti.map(r => [r.id,r])).values()]
    .map(r => ({ ...r, ticket: r.ticket_id ? indice.get(r.ticket_id) ?? null : null }));
  for (const t of tickets) if (!coperti.has(t.id)) {
    righe.push({ id: "ticket-"+t.id, ticket_id:t.id, ticket:t, created_at:t.created_at,
      stato:t.status, stato_chiusura:null, note_chiusura:null, ore_lavoro:null,
      ore_lavoro_effettive:null, firma_tecnico_url:null, foto_chiusura:null, foto_urls:null });
  }
  return righe.sort((a,b) => Date.parse(b.created_at)-Date.parse(a.created_at) || a.id.localeCompare(b.id));
}

export async function leggiPagine<T>(carica: (inizio:number,fine:number)=>PromiseLike<{data:T[] | null;error:unknown}>) {
  const righe:T[]=[];
  for (;;) {
    const {data,error}=await carica(righe.length,righe.length+249);
    if(error) throw error;
    if(!data?.length) return righe;
    righe.push(...data);
    if(data.length<250) return righe;
  }
}
