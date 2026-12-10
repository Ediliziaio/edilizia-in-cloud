import {describe,it,expect} from 'vitest';
import {matchesAutomationTriggerConfig} from '../../../supabase/functions/_shared/automationFilters';
describe('Provider-specific company WhatsApp triggers',()=>{
 it('matches Locale only with its declared provider and selected company session',()=>{const cfg={item_id:'whatsapp_locale_azienda_ricevuto',sessione_locale:'locale-a'};expect(matchesAutomationTriggerConfig(cfg,{provider:'openwa',session_id:'locale-a'})).toBe(true);expect(matchesAutomationTriggerConfig(cfg,{provider:'meta',session_id:'locale-a'})).toBe(false);expect(matchesAutomationTriggerConfig(cfg,{provider:'openwa',session_id:'locale-b'})).toBe(false);});
 it('keeps new Meta events and legacy trigger matching separate',()=>{expect(matchesAutomationTriggerConfig({item_id:'whatsapp_meta_ricevuto'},{provider:'meta'})).toBe(true);expect(matchesAutomationTriggerConfig({item_id:'whatsapp_meta_ricevuto'},{provider:'openwa'})).toBe(false);expect(matchesAutomationTriggerConfig({item_id:'whatsapp_ricevuto'},{})).toBe(true);});
});
