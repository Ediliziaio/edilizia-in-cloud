/**
 * Il post che si sta scrivendo, conservato nel browser a ogni modifica (25/12/2026). Prima si salvava dopo 30 secondi e
 * solo il testo: foto, canali, data e il resto si perdevano. Una bozza per azienda, più una per ogni post in modifica.
 */
import type { SocialPostMedia } from "./types";

const DURATA_MS = 7 * 86_400_000;
const chiave = (companyId: string, postId?: string) => `social-bozza-v2:${companyId}${postId ? `:${postId}` : ""}`;

export interface BozzaLocale {
  tipo: string;
  piattaforme: string[] | null;
  argomento: string | null;
  testo: string;
  perPiattaforma: Record<string, string> | null;
  hashtags: string[];
  primoCommento: string;
  mediaUrl: string | null;
  extraMedia: SocialPostMedia[];
  destinazioni: Record<string, string>;
  subito: boolean;
  data: string;
  ora: string;
}

/** C'è qualcosa che dispiacerebbe perdere? Un canale o una data da soli no. */
export const bozzaVuota = (b: BozzaLocale) =>
  !b.testo.trim() && !b.mediaUrl && !b.extraMedia.length && !b.hashtags.length && !b.primoCommento.trim() && !Object.values(b.perPiattaforma ?? {}).some((x) => x.trim());

export function leggiBozza(companyId: string | undefined, postId?: string, adesso = Date.now()): BozzaLocale | null {
  if (!companyId) return null;
  try {
    const x = JSON.parse(window.localStorage.getItem(chiave(companyId, postId)) ?? "null") as { bozza?: BozzaLocale; salvata?: number } | null;
    if (!x?.bozza || !x.salvata || adesso - x.salvata > DURATA_MS) return null;
    const b = x.bozza;
    if (typeof b.testo !== "string" || !Array.isArray(b.hashtags) || !Array.isArray(b.extraMedia) || bozzaVuota(b)) return null;
    return b;
  } catch { return null; }
}

export function salvaBozzaLocale(companyId: string | undefined, bozza: BozzaLocale, postId?: string, adesso = Date.now()) {
  if (!companyId) return;
  try {
    // Una foto incorporata pesa troppo per il browser: si tiene tutto il resto.
    const leggera = bozza.mediaUrl?.startsWith("data:") ? { ...bozza, mediaUrl: null } : bozza;
    if (bozzaVuota(leggera)) window.localStorage.removeItem(chiave(companyId, postId));
    else window.localStorage.setItem(chiave(companyId, postId), JSON.stringify({ bozza: leggera, salvata: adesso }));
  } catch { /* browser pieno o in incognito: resta quello che si vede */ }
}

export function togliBozza(companyId: string | undefined, postId?: string) {
  if (!companyId) return;
  try { window.localStorage.removeItem(chiave(companyId, postId)); } catch { /* niente da togliere */ }
}
