// Solo laboratorio: tutti i permessi, tranne quelli nell'indirizzo (?senza=canViewCosts,canEditOrders).
import type { Permissions } from '../../src/hooks/usePermissions';
export type { Permissions };
const senza = (new URLSearchParams(location.search).get('senza') ?? '').split(',');
const permessi = new Proxy({} as Record<string, unknown>, {
  get: (_, k) => {
    if (typeof k !== 'string') return undefined;
    if (k.startsWith('can')) return !senza.includes(k);
    if (k === 'isAdmin') return true;
    return k === 'solaLettura' || k === 'isLoading' ? false : undefined;
  },
});
export const usePermissions = () => permessi as unknown as Permissions & { isLoading: boolean; solaLettura: boolean };
