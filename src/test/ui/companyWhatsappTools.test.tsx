import { setupRadixMenus, scegliNelMenu } from "../helpers/radixMenus";
setupRadixMenus();
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {it,expect,vi,afterEach} from "vitest";
import {ChatComposerTools} from "@/components/whatsapp-locale/ChatComposerTools";
import {voiceWav} from "@/components/whatsapp-locale/VoiceDraft";
const invoke=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{functions:{invoke}}}));
afterEach(()=>{cleanup();vi.clearAllMocks()});
const args={companyId:"test",setMode:vi.fn(),busy:false,text:"Bozza",last:"Messaggio privato",apply:vi.fn(),schedule:vi.fn(),canSchedule:true,to:"+39000000000"};
it("presenta una proposta AI senza trasmettere la chat quando esiste una bozza",async()=>{
 invoke.mockResolvedValue({data:{body:"Risposta"}});const v=render(<ChatComposerTools {...args} mode="ai"/>);
 fireEvent.click(screen.getByText("Genera proposta"));
 await screen.findByText("Usa nella bozza");
 expect(invoke.mock.calls[0][1].body.context).toBe("");
 expect(args.apply).not.toHaveBeenCalled();
 v.rerender(<ChatComposerTools {...args} text="Modifica" mode="ai"/>);
 expect(screen.queryByText("Usa nella bozza")).toBeNull();
 expect(args.schedule).not.toHaveBeenCalled();
});
it("richiede una data futura e una finalità",async ()=>{
 render(<ChatComposerTools {...args} mode="schedule"/>);
 const save=screen.getByText("Conferma programmazione");
 expect(save).toBeDisabled();
 fireEvent.change(screen.getByLabelText("Data e ora"),{target:{value:"2001-01-01T10:00"}});
 await scegliNelMenu("Finalità", /Marketing/);
 fireEvent.click(save);
 expect(screen.getByRole("alert")).toBeVisible();
 expect(args.schedule).not.toHaveBeenCalled();
});
it("codifica PCM mono a 16 kHz e limita la durata a due minuti nel registratore",async()=>{
 const file=voiceWav(new Float32Array(1920000));
 expect(file.type).toBe("audio/wav");
 expect(file.size).toBe(3840044);
 const reader=new FileReader();
 const raw=await new Promise<ArrayBuffer>(resolve=>{reader.onload=()=>resolve(reader.result as ArrayBuffer);reader.readAsArrayBuffer(file)});
 expect(new DataView(raw).getUint32(24,true)).toBe(16000);
});
