import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AffidaVociDialog } from '@/components/orders/AffidaVociDialog';
import { Button } from '@/components/ui/button';
import type { VoceDaAssegnare } from '@/lib/subappaltatori/assegnaRighe';
import { AuthContext } from '@/contexts/AuthContext';
import { supabase } from './supabase-locale';
import '@/index.css';
const grande = new URLSearchParams(location.search).get('dati') === 'grande';
const id = (n: number, g = 'a') => `00000000-0000-4000-${g}000-${String(n).padStart(12, '0')}`;
const fasi = grande ? Array.from({ length: 100 }, (_, i) => ({ id: id(i + 1, 'e'), name: `Fase ${i + 1}`, position: i }))
  : [{ id: id(70), name: 'Intonaci e rasature', position: 1 }, { id: id(71), name: 'Sottofondi e impianti', position: 2 }, { id: id(72), name: 'Opere accessorie', position: 3 }];
const ordine = id(grande ? 13 : 12);
function App() {
  const [aperto, setAperto] = useState(false), [richieste, setRichieste] = useState('');
  const voci = useQuery({ queryKey: ['voci'], queryFn: async () => {
    const { data, error } = await supabase.from('order_work_phase_voci').select('*').eq('order_id', ordine);
    if (error) throw error;
    return (data as unknown as VoceDaAssegnare[]).map((v) => ({ ...v, quantita: Number(v.quantita), importo: Number(v.importo), costo_materiali: Number(v.costo_materiali), costo_manodopera: v.costo_manodopera == null ? null : Number(v.costo_manodopera) }));
  } });
  return <main className="space-y-4 p-6"><h1 className="text-xl font-semibold">Commessa di prova</h1>
    <Button disabled={!voci.data} onClick={() => setAperto(true)}>Assegna lavorazioni</Button>
    <output data-testid="richieste">{richieste}</output>
    {aperto && <AffidaVociDialog orderId={ordine} companyId={id(1)} voci={voci.data!} fasi={fasi} onChiudi={() => setAperto(false)} onCambio={() => {}} titolo="C-2027-014 Villa Bianchi" onRichiediOfferte={(r) => { setRichieste(JSON.stringify(r)); setAperto(false); }} />}
    <Toaster richColors /></main>;
}
// Solo l'id: è quello che serve alla bozza.
const utente = { user: { id: 'collaudo' } } as unknown as React.ContextType<typeof AuthContext>;
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AuthContext.Provider value={utente}><App /></AuthContext.Provider></QueryClientProvider>);
