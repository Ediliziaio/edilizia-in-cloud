import { describe, it, expect } from 'vitest';
import { GareApi } from './api';
import { localIntent } from './ai/search-intent';
import { calculateEconomics, sustainableDiscount, type EconomicInput } from './economics';
import { marketSummary, type MarketRecord } from './dossier/market';
import { watchedTenders, watchDifference } from './dossier/search-watch';
import { preparation, relevance } from './assessment';
import { todayPriorities } from './operations';
import type { Participation, Tender, Workspace } from './types';
import { createClient } from '@supabase/supabase-js';

const input: EconomicInput = {
  discount: '10',
  rounding: 'half_up',
  round_per_line: false,
  rule_source: 'Simulazione',
  travel: '0',
  guarantees: '0',
  preparation: '0',
  other_costs: '0',
  items: [{ label: 'Opere', amount: '500000', industrial_cost: '390000', discountable: true }],
};
const tender = {
  id: 'a',
  title: 'Rifacimento tetti',
  territory: 'Brescia, Lombardia',
  deadline_date: '2027-01-05',
  deadline_time: '12:00',
  timezone: 'Europe/Rome',
  base_amount: 400000,
} as Tender;
const p = { id: 'p', tender_id: 'a', stage: 'in_preparazione' } as Participation;
const now = new Date('2026-12-01T10:00:00Z');
const workspace = () =>
  ({
    tenders: [tender],
    participations: [p],
    lots: [],
    tasks: [],
    evidence: [],
    requirements: [],
    documentRequests: [],
    documents: [],
    preferences: [],
  }) as unknown as Workspace;
describe('Valutazione economica', () => {
  it.each([
    ['5', '475000.00', '85000.00'],
    ['10', '450000.00', '60000.00'],
    ['15', '425000.00', '35000.00'],
    ['20', '400000.00', '10000.00'],
    ['22', '390000.00', '0.00'],
  ])('ribasso %s', (discount, offered, margin) => {
    expect(calculateEconomics({ ...input, discount })).toMatchObject({ offered, margin });
  });
  it('rispetta la quota fissa e non supera la soglia desiderata', () => {
    expect(sustainableDiscount(input, '0')?.discount).toBe('22.0000');
    expect(sustainableDiscount(input, '15')?.discount).toBe('8.2352');
    const fixed = {
      ...input,
      items: [
        ...input.items,
        { label: 'Fissa', amount: '50000', industrial_cost: '10000', discountable: false },
      ],
    };
    expect(sustainableDiscount(fixed, '0')?.discount).toBe('30.0000');
    expect(sustainableDiscount({ ...input, travel: '' }, '0')).toBeNull();
    expect(sustainableDiscount({ ...input, travel: '200000' }, '0')).toBeNull();
    expect(() => sustainableDiscount(input, '100')).toThrow();
  });
  it.each(['up', 'down', 'half_up'] as const)(
    'verifica il passo successivo per riga · %s',
    (rounding) => {
      const budget = {
        ...input,
        rounding,
        round_per_line: true,
        items: ['7.12', '4.92'].map((amount) => ({ ...input.items[0], amount, industrial_cost: '4' })),
      };
      const limit = sustainableDiscount(budget, '10')!;
      expect(Number(limit.margin)).toBeGreaterThanOrEqual(Number(limit.price) * 0.1);
      const next = calculateEconomics({
        ...budget,
        discount: (Number(limit.discount) + 0.0001).toFixed(4),
      });
      expect(Number(next.margin)).toBeLessThan(Number(next.offered) * 0.1);
    },
  );
});
it('A · ricerca locale con soglia stretta, accenti e importo sconosciuto', () => {
  const filters = localIntent('Trovami gare per rifacimento tetti in Lombardia sotto 500.000 euro')!;
  expect(filters.max_amount).toBe(499999.99);
  const data = workspace();
  data.tenders.push({ ...tender, id: 'b', base_amount: 0 }, { ...tender, id: 'c', base_amount: 500000 });
  expect(
    watchedTenders(
      data,
      new URLSearchParams({
        q: filters.q,
        territorio: 'lombardìa',
        importo_max: String(filters.max_amount),
      }),
    ),
  ).toEqual([tender]);
  expect(localIntent('Cerca gare compatibili in RTI entro 100 km')).toBeNull();
});
it('B e C · pertinenza commerciale separata dai requisiti', () => {
  expect(relevance(tender, {}).score).toBeNull();
  expect(
    relevance(tender, { gare_worktags: 'impianti elettrici', gare_territories: 'Lombardia' }).score,
  ).toBe(50);
  expect(
    relevance({ ...tender, title: 'Impianti elettrici' }, { gare_worktags: 'impianti elettrici' }).score,
  ).toBe(100);
});
it('D · 20 gare, solo attività aperte di partecipazioni in corso', () => {
  const data = workspace();
  data.tenders = Array.from({ length: 20 }, (_, i) => ({ ...tender, id: String(i) }));
  data.participations = data.tenders.map((t, i) => ({
    ...p,
    id: t.id,
    tender_id: t.id,
    stage: i % 2 ? 'presentata' : 'in_preparazione',
  }));
  data.tasks = data.tenders.map((t) => ({
    id: t.id,
    title: 'Controllo',
    due_date: '2026-12-02',
    participation_id: t.id,
  })) as Workspace['tasks'];
  expect(todayPriorities(data, now).filter((r) => r.kind === 'attivita')).toHaveLength(10);
  expect(watchDifference(['a', 'a'], ['b', 'b'])).toEqual({ added: ['b'], removed: ['a'] });
});
it('E e F · la rettifica riapre il requisito e una incompatibilità non è nascosta', () => {
  const data = workspace();
  data.documents = [{ id: 'd', category: 'fonte', tender_id: 'a' }] as Workspace['documents'];
  data.requirements = [
    {
      participation_id: 'p',
      source_document_id: 'd',
      mandatory: true,
      reviewed_by: 'u',
      status: 'compatibile',
    },
  ] as Workspace['requirements'];
  expect(preparation(data, tender, p, now).incomplete).toBe(true);
  data.documents.push({ ...data.documents[0], id: 'v2', previous_id: 'd' });
  expect(preparation(data, tender, p, now).progress).toBe(0);
  data.requirements[0].status = 'incompatibilita';
  expect(preparation(data, tender, p, now).incompatible).toBe(true);
});
it('H · file approvato privo di firma richiesta resta da preparare', () => {
  const data = workspace();
  data.documents = [
    { id: 'd', category: 'tecnica', tender_id: 'a', participation_id: 'p', status: 'approvato' },
  ] as Workspace['documents'];
  data.documentRequests = [
    {
      id: 'x',
      category: 'tecnica',
      mandatory: true,
      participation_id: 'p',
      signature_required: true,
      fulfilled_by: 'd',
    },
  ] as Workspace['documentRequests'];
  expect(preparation(data, tender, p, now).missing).toHaveLength(1);
  expect(todayPriorities(data, now).map((x) => x.id)).toContain('richiesta:x');
});
it('separa verifiche pendenti e valori fuori scala', () => {
  const sample = [0, 5, 25, 100, -1].map((discount) => ({
    discount,
    status: 'confermato',
    reviewed_by: 'u',
  })) as MarketRecord[];
  expect(marketSummary(sample)).toMatchObject({ mean: 10, median: 5, count: 3 });
});
it('interroga 19 collezioni in panoramica e solo 5 aggiuntive nel dettaglio, tutte per azienda', async () => {
  const urls: URL[] = [];
  const client = createClient('https://localhost.invalid', 'test', {
    global: {
      fetch: async (url) => {
        urls.push(new URL(String(url)));
        return Response.json([]);
      },
    },
  });
  const api = new GareApi(client, 'company');
  await api.workspacePart(false);
  expect(urls).toHaveLength(19);
  expect(urls.some((u) => u.pathname.includes('economic_scenarios'))).toBe(false);
  await api.workspacePart(true);
  expect(new Set(urls.map((u) => u.pathname)).size).toBe(24);
  expect(urls.every((u) => u.searchParams.get('company_id') === 'eq.company')).toBe(true);
});

it('rifiuta un piano incompleto o appartenente a un’altra azienda', async () => {
  const client = createClient('https://localhost.invalid', 'test');
  const api = new GareApi(client, 'company');
  const { vi } = await import('vitest');
  const auth = vi
    .spyOn(client.auth, 'getSession')
    .mockResolvedValue({ data: { session: { access_token: 'local' } }, error: null } as Awaited<
      ReturnType<typeof client.auth.getSession>
    >);
  const http = vi.spyOn(globalThis, 'fetch');
  try {
    const valid: Record<string, unknown> = {
      participation: { id: 'p', company_id: 'company' },
      subjects: [],
      models: [],
      cases: [],
      source_coverage: [],
      updates: [],
      blockers: [],
      measurements: [],
    };
    const get = () => api.local('office', 'plan', { participation_id: 'p' });
    http
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(
        Response.json({ ...valid, participation: { id: 'p', company_id: 'different' } }),
      )
      .mockResolvedValueOnce(Response.json(valid));
    await expect(get()).rejects.toThrow('incompleto');
    await expect(get()).rejects.toThrow('incompleto');
    await expect(get()).resolves.toEqual(valid);
  } finally {
    auth.mockRestore();
    http.mockRestore();
  }
});
