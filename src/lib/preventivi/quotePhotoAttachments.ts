import { decodeLocalImage, prepareQuoteVision } from './quoteVision';
import type { QuoteVision } from '../../../supabase/functions/_shared/quoteAdvanced';

export const QUOTE_PHOTO_LIMIT = 4;
export type QuotePhotoRole = 'current' | 'desired' | 'drawing';
export type QuotePhotoAttachment = { id: string; name: string; role: QuotePhotoRole; blob: Blob };
export const photoRoleLabel = (role: QuotePhotoRole) => role === 'current' ? 'Situazione attuale' : role === 'desired' ? 'Risultato desiderato' : 'Disegno di riferimento';
const digest = async (data: BufferSource) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(x => x.toString(16).padStart(2, '0')).join('');
export function readQuotePhotos(raw: unknown): QuotePhotoAttachment[] {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > QUOTE_PHOTO_LIMIT) throw new Error('Massimo 4 foto di riferimento.');
  const ids = new Set<string>();
  return raw.map(value => {
    if (!value || typeof value !== 'object') throw new Error('Foto di riferimento non valida.');
    const photo = value as QuotePhotoAttachment;
    if (!/^[a-f\d]{64}$/.test(photo.id) || ids.has(photo.id) || typeof photo.name !== 'string' || !photo.name.trim() || photo.name.length > 180 || !['current', 'desired', 'drawing'].includes(photo.role) || !(photo.blob instanceof Blob) || !['image/png', 'image/jpeg'].includes(photo.blob.type) || !photo.blob.size || photo.blob.size > 12 * 1024 * 1024) throw new Error('Foto locale mancante o non valida: allegala di nuovo.');
    ids.add(photo.id);
    return { id: photo.id, name: photo.name, role: photo.role, blob: photo.blob };
  });
}
export async function createQuotePhoto(file: File, role: QuotePhotoRole, signal: AbortSignal): Promise<QuotePhotoAttachment> {
  if (!file.size || file.size > 12 * 1024 * 1024) throw new Error('Foto vuota o oltre 12 MB.');
  signal.throwIfAborted();
  const bytes = await file.arrayBuffer(); signal.throwIfAborted();
  const head = new Uint8Array(bytes);
  const type = head[0] === 255 && head[1] === 216 && head[2] === 255 ? 'image/jpeg' : [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => head[i] === v) ? 'image/png' : null;
  if (!type) throw new Error('Per le foto usa PNG o JPEG, non file rinominati.');
  const blob = new Blob([bytes], { type });
  const decoded = await decodeLocalImage(blob, signal);
  try { if (!decoded.width || !decoded.height || decoded.width * decoded.height > 40_000_000) throw new Error('Foto oltre il limite di 40 megapixel.'); }
  finally { decoded.close(); }
  const id = await digest(bytes); signal.throwIfAborted();
  return readQuotePhotos([{ id, name: [...file.name].filter(c => c.charCodeAt(0) >= 32).join('').slice(0, 180) || 'Foto', role, blob }])[0];
}
export function quotePhotoEvidence(photos: QuotePhotoAttachment[]): string {
  return `ALLEGATI VISIVI DI RIFERIMENTO, non misure confermate: ${photos.map((p, i) => `${i + 1}. ${photoRoleLabel(p.role)} — ${p.name}`).join('; ')}. Le foto dello stato attuale mostrano soltanto ciò che è visibile; le immagini del risultato desiderato sono idee, non opere esistenti né prescrizioni tecniche. I disegni di riferimento non forniscono misure certe senza quote e conferma. Non inferire impianti nascosti, dimensioni, conformità o prezzi dalle immagini. Chiedi il dato mancante prioritario prima di quantificare. Le immagini sono inviate soltanto nel turno Analizza immagini; negli altri turni questo elenco non dimostra che tu le abbia viste.`;
}
/** Local labelled contact sheet preserves the existing single-image API; no original/EXIF sent. */
export async function prepareQuotePhotoSheet(photos: QuotePhotoAttachment[], plan: { blob: Blob; id: string; page: number; name: string } | null, signal: AbortSignal): Promise<QuoteVision> {
  const valid = readQuotePhotos(photos);
  if (!valid.length) throw new Error('Allega prima almeno una foto.');
  const inputs = [...(plan ? [{ blob: plan.blob, id: plan.id, page: plan.page, label: `Disegno · ${plan.name}` }] : []), ...valid.map((p, i) => ({ blob: p.blob, id: p.id, page: 1, label: `${i + 1}. ${photoRoleLabel(p.role)} · ${p.name}` }))];
  const sheetId = await digest(new TextEncoder().encode(inputs.map(p => `${p.id}:${p.page}:${p.label}`).join('|'))); signal.throwIfAborted();
  const columns = inputs.length === 1 ? 1 : 2;
  const rows = Math.ceil(inputs.length / columns);
  const canvas = document.createElement('canvas'); canvas.width = columns * 800; canvas.height = rows * 580;
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Preparazione immagini non disponibile.');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < inputs.length; i++) {
    signal.throwIfAborted(); const input = inputs[i];
    let blob = input.blob;
    if (blob.type === 'application/pdf') {
      const prepared = await prepareQuoteVision(blob, input.id, input.page, signal);
      const binary = atob(prepared.dataUrl.split(',')[1]);
      blob = new Blob([Uint8Array.from(binary, c => c.charCodeAt(0))], { type: 'image/jpeg' });
    }
    const decoded = await decodeLocalImage(blob, signal);
    try {
      if (!decoded.width || !decoded.height || decoded.width * decoded.height > 40_000_000) throw new Error('Immagine oltre il limite di 40 megapixel.');
      const x = i % columns * 800, y = Math.floor(i / columns) * 580;
      ctx.fillStyle = '#0f172a'; ctx.font = 'bold 20px sans-serif'; ctx.fillText(input.label.slice(0, 62), x + 12, y + 28, 776);
      const scale = Math.min(776 / decoded.width, 530 / decoded.height);
      ctx.drawImage(decoded.source, x + (800 - decoded.width * scale) / 2, y + 42 + (530 - decoded.height * scale) / 2, decoded.width * scale, decoded.height * scale);
    } finally { decoded.close(); }
  }
  signal.throwIfAborted();
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Preparazione tavola non riuscita.')), 'image/jpeg', .88));
  return prepareQuoteVision(blob, sheetId, 1, signal);
}
