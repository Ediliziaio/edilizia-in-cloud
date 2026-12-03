import { describe, expect, it } from 'vitest';
import { quoteBudgetIntent } from '@/lib/preventivi/quoteProject';

describe('Budget complessivo distinto dai prezzi delle lavorazioni', () => {
  it.each([
    'Aggiungi soltanto tinteggiatura pareti bagno 30 mq a 8 euro/mq. Mantieni le tre lavorazioni precedenti.',
    'Ristrutturazione bagno: tinteggiatura a 8 €/m².',
    'Preventivo tinteggiatura a 8 euro al mq',
    'Bagno: posa gres a 25 euro per mq',
    'Bagno: massetto a 30 €/m2',
    'Ristrutturazione: getto a 130 €/m³',
    'Bagno: scavo a 70 euro al metro cubo',
    'Impianto elettrico a 35 €/h',
    "Impianto: elettricista a 35 euro l'ora",
    'Ristrutturazione a 240 euro per giornata',
    'Serramenti a 350 euro al pezzo',
    'Preventivo porte a 180 euro cadauna',
    'Bagno: tinteggiatura 30 mq a 8 euro',
    'Bagno: posa pavimento 6 m² x 80 euro',
    'Ristrutturazione: imbianchino 10 ore a 25 euro',
    'Preventivo: stuccatura 20 mq prezzo 12 euro',
  ])('non trasforma il prezzo in budget: %s', text => {
    expect(quoteBudgetIntent(text)).toBeNull();
  });
  it.each([
    ['Ho un budget di 8000 euro per un bagno di 30 mq', 8000],
    ['Budget 8.000 € per un bagno da 30 m²', 8000],
    ['Per il bagno di 30 mq posso spendere 8000 euro', 8000],
    ['Bagno 6 mq da 12.000 €', 12000],
    ['Preventivo serramenti da 8.500,50 € netti', 8500.5],
    ['Ristrutturazione appartamento 80 mq: budget 25000 euro IVA inclusa', 25000],
    ['Budget 8000 euro per 30 mq di bagno', 8000],
  ] as const)('conserva il budget del progetto anche se ci sono misure: %s', (text, amount) => {
    expect(quoteBudgetIntent(text)?.amount).toBe(amount);
  });
});
