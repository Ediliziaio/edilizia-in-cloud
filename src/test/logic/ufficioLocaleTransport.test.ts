import { afterEach,expect,it,vi } from 'vitest';
import { fetchCopiaLocale } from '../../../dev/ufficio-locale/trasporto';
const base='https://demo.invalid';
afterEach(()=>vi.unstubAllGlobals());
it('dev-copy routes business reads/writes only to localhost, preserving auth headers',async()=>{
 const chiamate=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>new Response('[]'));vi.stubGlobal('fetch',chiamate);
 vi.stubGlobal('location',{hostname:'127.0.0.1',origin:'http://127.0.0.1:8120'});
 await fetchCopiaLocale(`${base}/rest/v1/quote_builder_drafts?id=eq.demo`,{method:'PATCH',headers:{authorization:'Bearer synthetic-only','content-type':'application/json'},body:'{"data":{"title":"locale"}}'},base);
 expect(String(chiamate.mock.calls[0][0])).toBe('http://127.0.0.1:8120/__ufficio-locale/rest/v1/quote_builder_drafts?id=eq.demo');
 const opzioni=chiamate.mock.calls[0][1] as RequestInit;expect(opzioni.method).toBe('PATCH');expect(new Headers(opzioni.headers).get('authorization')).toBe('Bearer synthetic-only');
});
it('auth stays on its actual provider and never writes a local credential store',async()=>{
 const chiamate=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>new Response('{}'));vi.stubGlobal('fetch',chiamate);
 await fetchCopiaLocale(`${base}/auth/v1/user`,{method:'GET'},base);
 expect((chiamate.mock.calls[0][0] as unknown as Request).url).toBe(`${base}/auth/v1/user`);
});
it('local copy cannot be activated on an online host',async()=>{
 const chiamate=vi.fn();vi.stubGlobal('fetch',chiamate);vi.stubGlobal('location',{hostname:'app.ediliziaincloud.com',origin:'https://app.ediliziaincloud.com'});
 await expect(fetchCopiaLocale(`${base}/rest/v1/suppliers`,{},base)).rejects.toThrow('localhost');expect(chiamate).not.toHaveBeenCalled();
});
