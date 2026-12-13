import { act,cleanup,renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach,expect,it } from 'vitest';
import { usePortfolioQuery } from './usePortfolioQuery';
afterEach(cleanup);
it('conserva ricerca, fase e vista anche con modifiche consecutive prima del nuovo render',()=>{
 const {result}=renderHook(()=>usePortfolioQuery(),{wrapper:({children})=><MemoryRouter initialEntries={['/azienda/gare/lavorazione?vista_opportunita=pipeline']}>{children}</MemoryRouter>});
 act(()=>{result.current.set('q','scuola');result.current.set('fase_opportunita','in_preparazione');});
 expect(result.current.params.get('q')).toBe('scuola');expect(result.current.params.get('fase_opportunita')).toBe('in_preparazione');expect(result.current.params.get('vista_opportunita')).toBe('pipeline');
 act(()=>result.current.clear(['q','fase_opportunita']));
 expect(result.current.params.has('q')).toBe(false);expect(result.current.params.has('fase_opportunita')).toBe(false);expect(result.current.params.get('vista_opportunita')).toBe('pipeline');
});
