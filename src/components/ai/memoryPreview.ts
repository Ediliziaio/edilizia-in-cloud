import { correzioni, selezionaRicordi } from "../../../supabase/functions/_shared/memorySelection";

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
    !r.source?.startsWith("demo_") &&
    (r.persona_key === persona || (r.shared_with_assistants && r.source === "user_explicit" && r.memory_type === "preference")));
  const eligible = relevant.filter(r => r.enabled && (r.confidence ?? 0) >= 0.5 &&
    (!r.expires_at || Date.parse(r.expires_at) > now))
    .sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at) ||
      (b.confidence ?? 0) - (a.confidence ?? 0) || a.id.localeCompare(b.id));
  const candidates = eligible.slice(0,20);
  const selected = selezionaRicordi(candidates.map(r => ({...r, source:r.source ?? undefined})), question, correzioni([{role:"user",content:question}]));
  return { selected, eligible: eligible.length, excluded: relevant.length - eligible.length };
}

// A popular but unrelated memory must never appear as an answer to a search.
export function memoryTerms(query: string) {
  const ignored = new Set(["chi","che","come","cosa","quale","quali","sono","nostri","nostre","della","delle","dell","degli","azienda","sai","per","hai","dei","del","negli","nei"]);
  return [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])]
    .filter(word => word.length >= 3 && !ignored.has(word));
}

// Extractive answers use only current records. Never fall back to popular unrelated text.
export function memoryAnswer<T extends PreviewRow>(rows:T[], company:string, user:string, persona:string, question:string, now:number) {
  const clean = (s:string) => s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
  const tokens = (s:string) => new Set(clean(s).match(/[\p{L}\p{N}]+/gu) ?? []);
  const q = clean(question);
  const recent = /\b(recenti|recente|ultimamente|imparato|novita)\b/.test(q);
  const prefs = /\b(preferenze|preferenza|preferisco)\b/.test(q);
  const terms = memoryTerms(q).filter(w => !/^(quando|quanto|dove|recenti|recente|ultimamente|imparato|novita|preferenze|preferenza|preferisco|ricordi|ricordo|conosci|indicazioni|abbiamo|puoi|dirmi|sulla|sulle|dalle|ultime|questo|quali|degli|fai|hai|usare)$/.test(w));
  const overview = /\b(cosa sai|cosa ricordi|cosa conosci)\b/.test(q);
  if (!company || !user || !q.trim() || (!terms.length && !recent && !prefs && !overview)) return [];
  return rows.flatMap(r => {
    if (r.company_id !== company || (r.user_id !== null && r.user_id !== user) ||
        !r.enabled || (r.confidence ?? 0)<0.5 || r.isDemoPreview || r.source?.startsWith("demo_") ||
        (r.expires_at && !(Date.parse(r.expires_at)>now)) ||
        (persona && r.persona_key !== persona && !(r.shared_with_assistants && r.memory_type==="preference" && r.source==="user_explicit")) ||
        (prefs && r.memory_type !== "preference") || (recent && now-Date.parse(r.created_at)>30*86400000)) return [];
    const words=tokens(r.content);
    const matches=terms.filter(t=>words.has(t));
    if (matches.length < terms.length) return [];
    return [{row:r, matches}];
  }).sort((a,b)=>b.matches.length-a.matches.length || Date.parse(b.row.created_at)-Date.parse(a.row.created_at)).slice(0,5);
}
