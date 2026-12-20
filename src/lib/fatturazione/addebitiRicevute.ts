import type { SaldoRicevuta } from "@/hooks/useSaldiRicevute";
export type MetodoAddebito = "rid" | "carta";
export type RataAddebito = { fattura_ricevuta_id: string | null; scadenza: string | null; importo: number; stato: string };

// Il comando in blocco salda l'intero documento, anche se il filtro mostra solo alcune rate.
export function verificaAddebito(rate: RataAddebito[], saldo: SaldoRicevuta | undefined, dataStorica?: string | null) {
  if (!saldo || saldo.stornata || !rate.length || rate.length !== saldo.rate_totali)
    return "Controlla le rate e il periodo";
  if (dataStorica || saldo.pagata_il || saldo.rate_pagate || saldo.segnata_non_registrata ||
      saldo.pagato !== 0 || rate.some(r => r.stato !== "da_pagare"))
    return "Verifica i pagamenti già presenti";
  const centesimi = rate.reduce((n,r) => n + Math.round(Number(r.importo)*100),0);
  if (!saldo.residuo || centesimi <= 0 || centesimi !== Math.round(saldo.residuo*100) ||
      saldo.dovuto !== saldo.residuo) return "Verifica il residuo";
  if (new Set(rate.map(r => r.scadenza)).size !== 1 || !rate[0].scadenza)
    return "Gestisci le singole scadenze";
  return null;
}
