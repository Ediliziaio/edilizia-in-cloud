import { z } from 'zod';
import type { QuoteChatReference } from '../../../supabase/functions/_shared/quoteConversation';

/** Documentary evidence, never authority to read a catalogue or an internal cost. */
export const riferimentoPrezzoSchema = z.object({
  sourceId: z.string().min(1).max(200), sourceName: z.string().min(1).max(300),
  edition: z.string().max(200).nullable(), id: z.string().min(1).max(200),
  code: z.string().min(1).max(200), description: z.string().min(1).max(6000),
  unit: z.string().max(24), price: z.number().finite().min(0).max(1e9).nullable(),
}).strict();
export const provenienzaPrezzoSchema = z.object({
  version: z.literal(1), origin: z.enum(['catalogue', 'estimate', 'manual', 'company', 'supplier', 'demo']),
  reference: riferimentoPrezzoSchema.nullable(), acquiredAt: z.string().datetime({ offset: true }).nullable(),
  manualOverride: z.boolean(), basis: z.string().max(1000).nullable(),
  estimate: z.object({low:z.number().finite().min(0).max(1e9),high:z.number().finite().min(0).max(1e9),unit:z.string().max(100),basis:z.string().max(1000)}).strict().refine(v=>v.high>=v.low).optional(),
}).strict().refine(v => v.origin !== 'catalogue' || v.reference !== null, 'Riferimento mancante');
export type ProvenienzaPrezzo = z.infer<typeof provenienzaPrezzoSchema>;
export function leggiProvenienzaPrezzo(raw: unknown): ProvenienzaPrezzo | null {
  if (raw == null) return null;
  const parsed = provenienzaPrezzoSchema.safeParse(raw);
  if (!parsed.success) throw new Error('Provenienza prezzo non valida.');
  return parsed.data;
}
type PriceLine = {
  reference: QuoteChatReference | null; price: number | null; unit?:string;
  provenienza_prezzo?: ProvenienzaPrezzo | null;
  pricing?: { origin: 'manual' | 'company' | 'supplier' | 'ai-estimate' | 'demo'; basis: string;low?:number;high?:number };
  estimate?: {low:number;high:number;unit:string;basis:string};
};
export function provenienzaDaChat(line: PriceLine, previous?: ProvenienzaPrezzo | null): ProvenienzaPrezzo | null {
  const prior = leggiProvenienzaPrezzo(line.provenienza_prezzo ?? previous);
  const ref = line.reference;
  const reference = ref ? { sourceId: ref.sourceId, sourceName: ref.sourceName, edition: ref.edition ?? null,
    id: ref.id, code: ref.code, description: ref.description, unit: ref.unit, price: ref.price } : prior?.reference ?? null;
  if (!reference && !line.pricing && !line.estimate && !prior) return null;
  const same = prior?.reference?.sourceId === reference?.sourceId && prior?.reference?.id === reference?.id;
  const estimate=line.estimate ? {low:line.estimate.low,high:line.estimate.high,unit:line.estimate.unit,basis:line.estimate.basis} : (line.pricing?.low != null && line.pricing.high != null ? {low:line.pricing.low,high:line.pricing.high,unit:line.unit ?? '',basis:line.pricing.basis} : (!ref || same ? prior?.estimate : undefined));
  return provenienzaPrezzoSchema.parse({ version: 1,
    origin: line.pricing ? line.pricing.origin === 'ai-estimate' ? 'estimate' : line.pricing.origin : reference ? 'catalogue' : estimate ? 'estimate' : prior!.origin,
    reference: same && prior?.reference ? structuredClone(prior.reference) : reference,
    acquiredAt: same ? prior?.acquiredAt ?? null : ref?.acquiredAt ?? null,
    manualOverride: line.pricing?.origin === 'manual' || !!reference && line.price !== reference.price || prior?.manualOverride === true,
    basis: line.pricing?.basis ?? estimate?.basis ?? prior?.basis ?? null,
    ...(estimate ? {estimate:structuredClone(estimate)} : {}),
  });
}
export function pricingDaProvenienza(raw:unknown):import('./quoteProposalReview').QuotePriceProvenance|undefined {
  const p=leggiProvenienzaPrezzo(raw);
  if(!p || p.origin==='catalogue'&&!p.manualOverride)return undefined;
  return {origin:p.manualOverride?'manual':p.origin==='estimate'?'ai-estimate':p.origin as 'manual'|'company'|'supplier'|'demo',basis:p.estimate ? `Intervallo netto: ${p.estimate.low.toLocaleString('it-IT',{minimumFractionDigits:2,useGrouping:true})} - ${p.estimate.high.toLocaleString('it-IT',{minimumFractionDigits:2,useGrouping:true})} / ${p.estimate.unit}. ${p.basis ?? p.estimate.basis}`.slice(0,1000) : p.basis || 'Provenienza conservata nel documento.',...(p.estimate ? {low:p.estimate.low,high:p.estimate.high}: {})};
}
export function riferimentoDaProvenienza(raw: unknown): QuoteChatReference | null {
  const snapshot = leggiProvenienzaPrezzo(raw);
  return snapshot?.reference ? { ...structuredClone(snapshot.reference), price:snapshot.reference.price ?? null, edition:snapshot.reference.edition ?? null, ...(snapshot.acquiredAt ? { acquiredAt: snapshot.acquiredAt } : {}) } : null;
}
