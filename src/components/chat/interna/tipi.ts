/** Tipi e piccoli aiuti condivisi dai pezzi della chat tra colleghi (InternalChat). */
import type { ChatMarkdownSource } from "@/components/ui/ChatMarkdown";
import type { AiMeta } from "@/components/silvio/AiMessageMeta";

export type Traduci = (testo: string, valori?: Readonly<Record<string, string | number>>) => string;

export const SILVIO_SENDER_ID = "00000000-0000-0000-0000-000000000002";
/** Silvio del superadmin: stesso aspetto, mittente e funzione diversi. */
export const SILVIO_ADMIN_SENDER_ID = "00000000-0000-0000-0000-000000000003";
export const eSilvio = (senderId: string) => senderId === SILVIO_SENDER_ID || senderId === SILVIO_ADMIN_SENDER_ID;

export interface Channel {
  id: string;
  company_id: string;
  name: string;
  description: string | null;
  type: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  is_system?: boolean | null;
  is_dm?: boolean | null;
  is_private?: boolean | null;
  channel_emoji?: string | null;
  dm_user_ids?: string[] | null;
  order_id?: string | null;
}

export interface ChannelMember {
  id: string;
  channel_id: string;
  user_id: string;
  role: string;
  last_read_at: string | null;
  is_pinned?: boolean | null;
}

export interface Message {
  id: string;
  channel_id: string;
  sender_id: string;
  content: string;
  streaming?: boolean | null;
  reply_to_id: string | null;
  attachment_url: string | null;
  attachment_name: string | null;
  is_edited: boolean;
  created_at: string;
  reactions?: Record<string, string[]> | null;
  message_type?: string;
  is_pinned?: boolean | null;
  rag_sources?: ChatMarkdownSource[] | null;
  rag_min_similarity?: number | null;
  ai_confidence?: "high" | "medium" | "low" | null;
  ai_requires_human_review?: boolean | null;
  followup_suggestions?: string[] | null;
  council_data?: AiMeta["council_data"] | null;
  last_model_id?: string | null;
  last_provider?: string | null;
  last_cost_usd?: number | null;
  last_latency_ms?: number | null;
  last_input_tokens?: number | null;
  last_output_tokens?: number | null;
  last_generation_id?: string | null;
  requested_model_id?: string | null;
}

export interface Profile {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  avatar_url?: string | null;
  /** Solo quando arriva dalla funzione dei profili: serve a dire chi è una ditta esterna. */
  roles?: string[] | null;
}

/** La commessa collegata a una conversazione, per nome e collegamento. */
export interface CommessaCollegata {
  id: string;
  order_code: string | null;
  description: string | null;
  client_name: string | null;
}

export type GenereConversazione = "persona" | "gruppo" | "commessa" | "silvio";

export function genereConversazione(canale: Pick<Channel, "name" | "type" | "is_dm" | "order_id">): GenereConversazione {
  const nome = canale.name.toLowerCase();
  if (nome === "silvio-ai" || nome === "silvio-admin") return "silvio";
  if (canale.is_dm) return "persona";
  if (canale.order_id || canale.type === "cantiere" || canale.type === "order" || /^cantiere-/i.test(canale.name)) return "commessa";
  return "gruppo";
}

export function initials(p: Profile | undefined) {
  if (!p) return "?";
  return `${p.first_name?.[0] || ""}${p.last_name?.[0] || ""}`.toUpperCase() || (p.email?.[0] ?? "?").toUpperCase();
}

export function profileName(p: Profile | undefined) {
  if (!p) return "Sconosciuto";
  return `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || p.email || "Sconosciuto";
}

const COLORI = [
  "bg-tinta-blue-600", "bg-green-600", "bg-orange-600", "bg-tinta-purple-600", "bg-pink-600", "bg-teal-600",
  "bg-tinta-indigo-600", "bg-rose-600", "bg-amber-700", "bg-cyan-700", "bg-emerald-700", "bg-tinta-violet-600",
];

/** Lo stesso colore per la stessa persona, in ogni punto della chat. */
export function userColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) hash = userId.charCodeAt(i) + ((hash << 5) - hash);
  return COLORI[Math.abs(hash) % COLORI.length];
}

/** L'altra persona di una conversazione a due. */
export function altraPersona(canale: Channel | undefined, userId: string | undefined, profili: Map<string, Profile>): Profile | undefined {
  if (!canale?.is_dm || !canale.dm_user_ids) return undefined;
  const id = canale.dm_user_ids.find((x) => x !== userId);
  return id ? profili.get(id) : undefined;
}

/** Il testo di un messaggio su una riga: senza segni di formattazione e senza «📎 nome» quando c'è già l'allegato. */
export function testoInRiga(contenuto: string): string {
  return contenuto
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export const eImmagine = (nome: string | null | undefined) => /\.(jpe?g|png|gif|webp)$/i.test(nome ?? "");
export const soloAllegato = (m: Pick<Message, "content" | "attachment_url" | "attachment_name">) =>
  !!m.attachment_url && m.content === `📎 ${m.attachment_name}`;
