import {afterEach,expect,it,vi} from 'vitest';
const read=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/preventivi/quoteBrowserPlan',()=>({readPlanInBrowser:read}));
import {readPlanLocally} from '@/lib/preventivi/planReading';
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks();});
it('usa il testo digitale prima dell’OCR anche in localhost',async()=>{
 vi.stubGlobal('window',{location:{hostname:'127.0.0.1'}});const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
 const reading={version:1,engine:'Testo PDF nel browser',page:1,pages:1,width:600,height:800,lines:[{text:'SOMMANO mq 105,30',confidence:1,bbox:[0,0,.5,.1]}]};read.mockResolvedValue(reading);
 expect(await readPlanLocally(new Blob(['%PDF-1.7'],{type:'application/pdf'}),1,new AbortController().signal)).toEqual(reading);expect(fetch).not.toHaveBeenCalled();
});
it('non maschera un PDF protetto o troppo lungo con un altro motore',async()=>{
 const fetch=vi.fn();vi.stubGlobal('fetch',fetch);read.mockRejectedValue(new Error('Massimo 20 pagine'));
 await expect(readPlanLocally(new Blob(['%PDF-1.7']),1,new AbortController().signal)).rejects.toThrow('20');expect(fetch).not.toHaveBeenCalled();
});
