import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:()=>{}});
const api = vi.hoisted(() => ({ enabled: true, recordOnly: false }));
vi.mock('@/hooks/useCompanyWhatsappLocale', () => ({ useCompanyWhatsappLocale: () => ({ data: { enabled: api.enabled, record_only: api.recordOnly } }) }));
import { CompanyWhatsappProviderFilter } from '@/components/whatsapp-locale/CompanyWhatsappProviderFilter';
import { TriggerCatalogList } from '@/components/flow-builder/catalog/TriggerCatalogList';
import { ActionCatalogList } from '@/components/flow-builder/catalog/ActionCatalogList';
import { companyWhatsappInboxAccess } from '@/lib/companyWhatsappInboxAccess';
import { ACTION_CATALOG, TRIGGER_MAP } from '@/lib/flow-node-catalog';
const permissions = { isLoading: false, solaLettura: false, canViewCompanyWhatsappInbox: true, canSendCompanyWhatsapp: true };
const status = { enabled: true, suspended: false, history_allowed: true, record_only: false, sessions: [] as import("@/hooks/useCompanyWhatsappLocale").CompanyWaSession[] };
beforeEach(() => { api.enabled = true; api.recordOnly = false; localStorage.clear(); });
afterEach(cleanup);
describe('Distinct Meta and Locale providers', () => {
  it('keeps canonical triggers and actions separate while preserving the legacy contract', () => {
    const meta = TRIGGER_MAP.whatsapp_meta_ricevuto;
    const local = TRIGGER_MAP.whatsapp_locale_azienda_ricevuto;
    expect(meta.id).not.toBe(local.id);
    expect(meta.configSchema.find((f) => f.id === 'provider')?.defaultValue).toBe('meta');
    expect(local.configSchema.find((f) => f.id === 'provider')?.defaultValue).toBe('openwa');
    expect(local.configSchema.find((f) => f.id === 'sessione_locale')).toMatchObject({ required: false, type: 'company_whatsapp_locale_session_select' });
    expect(TRIGGER_MAP.whatsapp_ricevuto.configSchema[0].id).toBe('numero_whatsapp_id');
    expect(TRIGGER_MAP.whatsapp_ricevuto.description).toMatch(/compatibilità/);
    expect(ACTION_CATALOG.find((a) => a.id === 'invia_whatsapp')?.label).toBe('Invia WhatsApp Meta');
    expect(ACTION_CATALOG.find((a) => a.id === 'invia_whatsapp_locale_azienda')?.label).toBe('Invia WhatsApp QR Code aziendale');
  });
  it('offers provider-specific wait events while preserving the legacy wait value', () => {
    const choices = ACTION_CATALOG.find((a) => a.id === 'wait_for_event')!.configSchema.find((f) => f.id === 'await_event')!.options!;
    expect(ACTION_CATALOG.find((a) => a.id === 'wait_for_event')!.configSchema.find((f) => f.id === 'sessione_locale')).toMatchObject({type:'company_whatsapp_locale_session_select',required:false});
    expect(choices).toEqual(expect.arrayContaining([
      { value: 'whatsapp_message_received', label: 'Risposta WhatsApp ricevuta' },
      { value: 'company_whatsapp_locale_message_received', label: 'Risposta WhatsApp QR Code aziendale' },
      { value: 'company_whatsapp_meta_message_received', label: 'Risposta WhatsApp Meta' },
    ]));
  });
  it('offers both provider triggers and actions when Locale is enabled', () => {
    render(<TriggerCatalogList companyId="company-a" search="WhatsApp" onSelect={vi.fn()} onDragStart={vi.fn()}/>);
    expect(screen.getByText('Messaggio WhatsApp Meta ricevuto')).toBeInTheDocument();
    expect(screen.getByText('Messaggio WhatsApp QR Code aziendale ricevuto')).toBeInTheDocument();
    cleanup();
    render(<ActionCatalogList companyId="company-a" search="WhatsApp" onSelect={vi.fn()} onDragStart={vi.fn()}/>);
    expect(screen.getByText('Invia WhatsApp Meta')).toBeInTheDocument();
    expect(screen.getByText('Invia WhatsApp QR Code aziendale')).toBeInTheDocument();
  });
  it('retains Meta while excluding disabled company Locale from categories and recents', () => {
    api.enabled = false;
    localStorage.setItem('flow_recent_triggers', JSON.stringify(['whatsapp_locale_azienda_ricevuto']));
    render(<TriggerCatalogList companyId="company-a" search="WhatsApp" onSelect={vi.fn()} onDragStart={vi.fn()}/>);
    expect(screen.queryByText('Messaggio WhatsApp QR Code aziendale ricevuto')).toBeNull();
    expect(screen.getByText('Messaggio WhatsApp Meta ricevuto')).toBeInTheDocument();
    cleanup();
    render(<TriggerCatalogList companyId="company-a" search="" onSelect={vi.fn()} onDragStart={vi.fn()}/>);
    expect(screen.queryByText('Messaggio WhatsApp QR Code aziendale ricevuto')).toBeNull();
    cleanup();
    render(<ActionCatalogList companyId="company-a" search="WhatsApp" onSelect={vi.fn()} onDragStart={vi.fn()}/>);
    expect(screen.queryByText('Invia WhatsApp QR Code aziendale')).toBeNull();
    expect(screen.getByText('Invia WhatsApp Meta')).toBeInTheDocument();
  });
  it('excludes company-wide Local triggers and actions for row-scoped operators', () => {
    api.recordOnly = true;
    render(<TriggerCatalogList companyId="company-a" search="WhatsApp" onSelect={vi.fn()} onDragStart={vi.fn()}/>);
    expect(screen.queryByText('Messaggio WhatsApp QR Code aziendale ricevuto')).toBeNull();
    expect(screen.getByText('Messaggio WhatsApp Meta ricevuto')).toBeInTheDocument();
    cleanup();
    render(<ActionCatalogList companyId="company-a" search="WhatsApp" onSelect={vi.fn()} onDragStart={vi.fn()}/>);
    expect(screen.queryByText('Invia WhatsApp QR Code aziendale')).toBeNull();
    expect(screen.getByText('Invia WhatsApp Meta')).toBeInTheDocument();
  });
  it('lets the operator select a provider explicitly without choosing a fallback', async () => {
    const onChange = vi.fn();
    const view = render(<CompanyWhatsappProviderFilter value="other" allowLocal onChange={onChange}/>);
    fireEvent.keyDown(screen.getByRole('combobox',{name:'Canale o numero collegato'}),{key:'ArrowDown'});
    fireEvent.click(await screen.findByRole('option',{name:'WhatsApp QR Code aziendale'}));
    expect(onChange).toHaveBeenLastCalledWith('openwa');
    fireEvent.keyDown(screen.getByRole('combobox',{name:'Canale o numero collegato'}),{key:'ArrowDown'});
    fireEvent.click(await screen.findByRole('option',{name:'WhatsApp Meta'}));
    expect(onChange).toHaveBeenLastCalledWith('meta');
    view.rerender(<CompanyWhatsappProviderFilter value="meta" allowLocal onChange={onChange}/>);
    expect(screen.getByText(/Il filtro riguarda l’elenco/)).toBeInTheDocument();
    view.rerender(<CompanyWhatsappProviderFilter value="openwa" allowLocal={false} onChange={onChange}/>);
    expect(screen.queryByRole('option', {name:'WhatsApp QR Code aziendale'})).toBeNull();
    // Rendering a narrower permission does not trigger an automatic send/channel action.
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
describe('Company-wide inbox uses raw read/send capabilities', () => {
  it('permits a viewer to read disabled history but never to send', () => {
    expect(companyWhatsappInboxAccess('a', { ...status, enabled: false }, permissions)).toEqual({canRead:true,canSend:false});
    expect(companyWhatsappInboxAccess('a', status, { ...permissions, solaLettura: true })).toEqual({canRead:true,canSend:false});
    expect(companyWhatsappInboxAccess('a', status, { ...permissions, canSendCompanyWhatsapp: false })).toEqual({canRead:true,canSend:false});
  });
  it('hides generic Local access for row-only, unauthorized, loading, or platform scope', () => {
    expect(companyWhatsappInboxAccess('a', {...status,record_only:true},permissions).canRead).toBe(false);
    expect(companyWhatsappInboxAccess('a', status, {...permissions,canViewCompanyWhatsappInbox:false})).toEqual({canRead:false,canSend:false});
    expect(companyWhatsappInboxAccess('a', status, {...permissions,isLoading:true}).canRead).toBe(false);
    expect(companyWhatsappInboxAccess('00000000-0000-0000-0000-000000000001', status, permissions).canRead).toBe(false);
    expect(companyWhatsappInboxAccess('a', {...status,suspended:true},permissions)).toEqual({canRead:true,canSend:false});
  });
});
