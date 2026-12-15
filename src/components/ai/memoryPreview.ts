import { selezionaRicordi } from "../../../supabase/functions/_shared/memorySelection";

export interface PreviewRow {
  id: string;
  user_id: string | null;
  company_id: string;
  persona_key: string;
  content: string;
  confidence: number | null;
  created_at: string;
  expires_at?: string | null;
  memory_type: string;
  source: string | null;
  enabled: boolean;
  shared_with_assistants?: boolean;
  isDemoPreview?: boolean;
}

// Only preview the current administrator's loaded records. Never request another actor's data.
export function previewMemory<T extends PreviewRow>(
  rows: T[], company: string, user: string, persona: string, question: string, now: number,
) {
  const relevant = rows.filter(r => company && user && persona && r.company_id === company &&
    (r.user_id === null || r.user_id === user) && !r.isDemoPreview &&
    !["demo_preview", "demo_coverage", "demo_fallback"].includes(r.source ?? "") &&
    (r.persona_key === persona || (r.shared_with_assistants && r.source === "user_explicit" && r.memory_type === "preference")));
  const eligible = relevant.filter(r => r.enabled && (r.confidence ?? 0) >= 0.5 &&
    (!r.expires_at || Date.parse(r.expires_at) > now))
    .sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at) ||
      (b.confidence ?? 0) - (a.confidence ?? 0) || a.id.localeCompare(b.id));
  const candidates = eligible.slice(0,20);
  const selected = selezionaRicordi(candidates.map(r => ({...r, source:r.source ?? undefined})), question);
  return { selected, eligible: eligible.length, excluded: relevant.length - eligible.length };
}

// A popular but unrelated memory must never appear as an answer to a search.
export function memoryTerms(query: string) {
  const ignored = new Set(["chi","che","come","cosa","quale","quali","sono","nostri","nostre","della","delle","dell","degli","azienda","sai","per","hai","dei","del","negli","nei"]);
  return [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])]
    .filter(word => word.length >= 3 && !ignored.has(word));
}
