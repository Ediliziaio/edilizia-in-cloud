/**
 * Permessi calcolati nati su main dopo le fotografie anonime dei profili.
 * Le fotografie restano come sono: qui c'è la regola esatta di ciascuno,
 * ricavata dalle colonne della riga, così il confronto resta senza deroghe.
 */
export const derivedAfterSnapshot = row => ({
  // main, 65798fcbb6: vedere le commesse E vedere i costi (non basta gestire gli acquisti).
  canViewOrderPayables: row.can_view_orders === true && row.can_view_costs === true,
});
