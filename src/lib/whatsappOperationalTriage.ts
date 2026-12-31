import { classifyOperationalMessage, FALLBACK as INTENT_COPY, type OperationalIntent, type OperationalPriority } from "../../supabase/functions/whatsapp-ai-processor/operationalTriage";
import type { Json } from "@/integrations/supabase/types";

export type WhatsAppOperationalIntent = OperationalIntent;
export type WhatsAppOperationalPriority = OperationalPriority;

export interface WhatsAppOperationalTriage {
  intent: WhatsAppOperationalIntent;
  confidence: number;
  priority: WhatsAppOperationalPriority;
  requiresReview: boolean;
  route: string;
  title: string;
  summary: string;
  suggestedAction: string;
  signals: string[];
  source: "saved" | "local";
}

export interface WhatsAppOperationalMessageLike {
  ai_confidence?: number | null;
  ai_extracted_data?: Json | null;
  ai_intent?: string | null;
  content_text?: string | null;
  message_type?: string | null;
  processing_error?: string | null;
  processing_status?: string | null;
}

function asRecord(value: Json | null | undefined): Record<string, Json | undefined> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, Json | undefined>
    : null;
}

function clampConfidence(value: number) {
  return Math.max(0.1, Math.min(0.98, Number(value.toFixed(2))));
}

function safeIntent(value: string | null | undefined): WhatsAppOperationalIntent | null {
  return value && Object.hasOwn(INTENT_COPY, value) ? value as WhatsAppOperationalIntent : null;
}

function savedTriage(value: Json | null | undefined): WhatsAppOperationalTriage | null {
  const raw = asRecord(asRecord(value)?.operational_triage);
  const intent = safeIntent(typeof raw?.intent === "string" ? raw.intent : null);
  if (!raw || !intent) return null;

  const copy = INTENT_COPY[intent];
  const confidence = typeof raw.confidence === "number" ? raw.confidence : 0.6;
  const priority = raw.priority === "alta" || raw.priority === "media" || raw.priority === "bassa"
    ? raw.priority
    : copy.priority;

  return {
    intent,
    confidence: clampConfidence(confidence),
    priority,
    requiresReview: typeof raw.requires_review === "boolean" ? raw.requires_review : confidence < 0.72,
    route: typeof raw.route === "string" ? raw.route : copy.route,
    title: typeof raw.title === "string" ? raw.title : copy.title,
    summary: typeof raw.summary === "string" ? raw.summary : "Classificazione salvata da Silvio.",
    suggestedAction: typeof raw.suggested_action === "string" ? raw.suggested_action : copy.suggested_action,
    signals: Array.isArray(raw.signals) ? raw.signals.filter((s): s is string => typeof s === "string") : [],
    source: "saved",
  };
}

export function classifyWhatsAppOperationalMessage(
  message: WhatsAppOperationalMessageLike,
): WhatsAppOperationalTriage {
  const existing = savedTriage(message.ai_extracted_data);
  if (existing) return existing;

  const result = classifyOperationalMessage({
    contentText: message.content_text,
    processingError: message.processing_error,
    messageType: message.message_type,
  });
  // I vecchi messaggi possono avere solo ai_intent, senza la classificazione completa.
  const legacy = result.intent === "unknown" ? safeIntent(message.ai_intent) : null;
  const copy = legacy ? INTENT_COPY[legacy] : null;
  const confidence = legacy && typeof message.ai_confidence === "number"
    ? clampConfidence(message.ai_confidence) : result.confidence;
  const priority = copy?.priority ?? result.priority;
  return {
    intent: legacy ?? result.intent,
    confidence,
    priority,
    requiresReview: ["failed", "failed_max_retries", "requires_confirmation"].includes(message.processing_status ?? "")
      || (legacy ? confidence < 0.72 || priority === "alta" : result.requires_review),
    route: copy?.route ?? result.route,
    title: copy?.title ?? result.title,
    summary: result.summary,
    suggestedAction: copy?.suggested_action ?? result.suggested_action,
    signals: result.signals,
    source: "local",
  };
}

export function priorityClass(priority: WhatsAppOperationalPriority) {
  if (priority === "alta") return "border-rose-200 bg-rose-50 text-rose-900";
  if (priority === "media") return "border-amber-200 bg-amber-50 text-amber-900";
  return "border-sky-200 bg-sky-50 text-sky-900";
}
