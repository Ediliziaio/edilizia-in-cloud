import { render,screen,cleanup } from '@testing-library/react';
import { beforeEach,afterEach,describe,it,expect,vi } from 'vitest';
const api=vi.hoisted(()=>({enabled:false}));
vi.mock('@/hooks/useCompanyWhatsappLocale',()=>({useCompanyWhatsappLocale:()=>({data:{enabled:api.enabled}})}));
vi.mock('@/lib/campo/lingua/LinguaCampo',()=>({useT:()=>((s:string)=>s)}));
import { ActionCatalogList } from '@/components/flow-builder/catalog/ActionCatalogList';
beforeEach(()=>{api.enabled=false;localStorage.clear();});afterEach(cleanup);
describe('Company WhatsApp automation catalog scope',()=>{
 it('does not advertise the company channel for a disabled company',()=>{render(<ActionCatalogList companyId="a" search="WhatsApp" onSelect={()=>{}} onDragStart={()=>{}}/>);expect(screen.queryByText('Invia WhatsApp QR Code aziendale')).toBeNull();});
 it('offers the company node only after the backend feature status is enabled',()=>{api.enabled=true;render(<ActionCatalogList companyId="a" search="WhatsApp" onSelect={()=>{}} onDragStart={()=>{}}/>);expect(screen.getByText('Invia WhatsApp QR Code aziendale')).toBeInTheDocument();});
 it('does not show the tenant node inside the platform catalog',()=>{api.enabled=true;render(<ActionCatalogList companyId="platform" isAdmin search="WhatsApp" onSelect={()=>{}} onDragStart={()=>{}}/>);expect(screen.queryByText('Invia WhatsApp QR Code aziendale')).toBeNull();});
});
