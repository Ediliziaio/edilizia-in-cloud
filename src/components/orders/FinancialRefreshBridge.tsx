import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { shareSubscription } from "@/lib/realtime/shareSubscription";
import { ascoltaSalvataggi } from '@/lib/orders/financialRefresh';
import { useFinancialLive } from '@/hooks/useFinancialLive';

/**
 * Condivide i salvataggi fra schede e riceve i cambiamenti di altri utenti o
 * importazioni tramite il segnale aziendale Realtime. Il recupero periodico
 * controlla solo l'impronta del segnale: i dati finanziari vengono riletti
 * quando cambia, senza ripristinare il vecchio polling globale dei dati.
 */
export function FinancialRefreshBridge(): null {
  useFinancialLive();
  const client = useQueryClient();
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    return shareSubscription(client, 'eic-financial-commit', () => ascoltaSalvataggi(client));
  }, [client]);
  return null;
}
