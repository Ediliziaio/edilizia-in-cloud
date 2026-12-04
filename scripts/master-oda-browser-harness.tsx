import React from 'react';
import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {Toaster} from 'sonner';
import {OdaScontoFinale} from '@/components/orders/OdaScontoFinale';
import {qa} from 'virtual:master-oda-boundary';
import '@/index.css';
Object.assign(window,{odaQa:qa});
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={new QueryClient()}><main className="mx-auto mt-10 max-w-5xl rounded-xl border bg-white"><h1 className="px-4 pt-4 text-xl font-semibold">Ordine sintetico — verifica desktop</h1><OdaScontoFinale order={{id:'qa',updated_at:'2026-12-04T10:00:00Z',order_discount_type:'none',order_discount_value:0} as never} items={[{quantity:1,unit_price:100,vat_rate:22,quantity_received:0}]as never} editable={!location.search.includes('readonly')}/></main><Toaster/></QueryClientProvider>);
