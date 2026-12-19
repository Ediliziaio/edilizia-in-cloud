import { CAMPO_AUDIO_MAX_SECONDI, CAMPO_AUDIO_MIN_SECONDI } from "./dettaTesto";

/** Archivio del registratore canonico. Le vecchie chiavi order:day non identificano il proprietario. */
export interface ContestoVoce { companyId: string; userId: string; orderId: string; workDay: string }
export interface VoceInAttesa extends ContestoVoce { versione: 2; operationId?: string; blob: Blob; durata: number; tipo: string }
export const chiaveVoceInAttesa = (c: ContestoVoce) => `v2:${JSON.stringify([c.companyId, c.userId, c.orderId, c.workDay])}`;
export function voceDelContesto(value: unknown, contesto: ContestoVoce): value is VoceInAttesa {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<VoceInAttesa>;
  return v.versione === 2 && (v.operationId === undefined || /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v.operationId)) && v.companyId === contesto.companyId && v.userId === contesto.userId &&
    v.orderId === contesto.orderId && v.workDay === contesto.workDay && v.blob instanceof Blob &&
    v.blob.size > 0 && v.blob.size <= 10 * 1024 * 1024 && typeof v.durata === "number" && Number.isFinite(v.durata) &&
    v.durata >= CAMPO_AUDIO_MIN_SECONDI && v.durata <= CAMPO_AUDIO_MAX_SECONDI && typeof v.tipo === "string" && /^audio\//.test(v.tipo);
}
