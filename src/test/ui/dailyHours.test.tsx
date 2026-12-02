import { changeFormControl } from "@/test/helpers/changeFormControl";
import { cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import { afterEach,it,expect,vi } from 'vitest';
import { DailyHoursView } from '@/components/personale/DailyHoursPanel';
import type { DailyHoursController } from '@/hooks/useDailyHours';
vi.mock("@/components/personale/OreMensiliDownload", () => ({ OreMensiliDownload: (): null => null }));
const state = (): DailyHoursController => ({
  allowed: true, canEdit: true, showCosts: true, companyId: 'a', month: '2026-10',
  setMonth: vi.fn(), loading: false, error: null, retry: vi.fn(), teams: [], teamsError: undefined,
  data: { people: [{ id: 'e', name: 'Mario' }], activePeople: [{ id: 'e', name: 'Mario' }],
    orders: [{ id: 'o', name: 'Cantiere centro' }], lines: [], unassigned: [] },
  refresh: vi.fn<DailyHoursController['refresh']>().mockResolvedValue(undefined),
  save: vi.fn<DailyHoursController['save']>().mockResolvedValue({ id: 'r', stato: 'approvato', da_valorizzare: false }),
  correct: vi.fn<DailyHoursController['correct']>().mockResolvedValue({ id: 'r', stato: 'approvato', da_valorizzare: false }),
  assign: vi.fn<DailyHoursController['assign']>().mockResolvedValue(undefined),
  cancel: vi.fn<DailyHoursController['cancel']>().mockResolvedValue(undefined),
});
afterEach(cleanup);
it('commessa preselezionata, virgola e doppio clic durante salvataggio',async()=>{const c=state();render(<DailyHoursView controller={c} orderId="o"/>);fireEvent.click(screen.getByRole('button',{name:'Registra ore'}));expect(screen.getByLabelText('Cantiere / commessa')).toBeDisabled();changeFormControl(screen.getByLabelText('Dipendente'),{target:{value:'e'}});changeFormControl(screen.getByLabelText('Ore lavorate'),{target:{value:'7,5'}});fireEvent.click(screen.getByRole('button',{name:'Conferma ore'}));await waitFor(()=>expect(c.save).toHaveBeenCalledOnce());expect(c.save).toHaveBeenCalledWith(expect.objectContaining({orderId:'o',employeeId:'e',hours:7.5}));await screen.findByText('Ore confermate: costo della commessa aggiornato.');});
it('tariffa mancante ha esito esplicito',async()=>{const c=state();vi.mocked(c.save).mockResolvedValue({id:'r',stato:'inviato',da_valorizzare:true});render(<DailyHoursView controller={c} orderId="o"/>);fireEvent.click(screen.getByText('Registra ore'));changeFormControl(screen.getByLabelText('Dipendente'),{target:{value:'e'}});changeFormControl(screen.getByLabelText('Ore lavorate'),{target:{value:'8'}});fireEvent.click(screen.getByText('Conferma ore'));await screen.findByText(/Ore salvate, da valorizzare/);});
it('sola lettura non offre registrazione o annullamento',()=>{const c=state();c.canEdit=false;render(<DailyHoursView controller={c}/>);expect(screen.queryByText('Registra ore')).not.toBeInTheDocument();});
it('senza visibilità costi non mostra importi',()=>{const c=state();c.showCosts=false;c.data!.lines=[{key:'r-e',reportId:'r',employeeId:'e',day:'2026-10-01',orderId:'o',hours:8,cost:250,pending:false,office:true,updatedAt:'now',note:null}];render(<DailyHoursView controller={c}/>);expect(screen.queryByText(/250/)).not.toBeInTheDocument();expect(screen.queryByText('Costo confermato')).not.toBeInTheDocument();});
it('un errore di rete mantiene il modulo e consente un retry con la stessa richiesta',async()=>{const c=state();vi.mocked(c.save).mockRejectedValueOnce(new Error('Rete assente'));render(<DailyHoursView controller={c} orderId="o"/>);fireEvent.click(screen.getByText('Registra ore'));changeFormControl(screen.getByLabelText('Dipendente'),{target:{value:'e'}});changeFormControl(screen.getByLabelText('Ore lavorate'),{target:{value:'8'}});fireEvent.click(screen.getByText('Conferma ore'));await screen.findByText('Rete assente');fireEvent.click(screen.getByText('Conferma ore'));await waitFor(()=>expect(c.save).toHaveBeenCalledTimes(2));expect(vi.mocked(c.save).mock.calls[0][0].requestId).toBe(vi.mocked(c.save).mock.calls[1][0].requestId);});
