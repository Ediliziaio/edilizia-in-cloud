import {act,render,screen} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import {CursoriPianta} from "@/components/planimetrie/editor/CursoriPianta";
import {SessionePianta} from "@/components/planimetrie/editor/sessionePianta";

const mock=vi.hoisted(()=>({channel:vi.fn(),on:vi.fn(),removeChannel:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:mock}));
it("scambia cursori solo nel canale privato e nella vista attiva, poi li rimuove",()=>{
  vi.useFakeTimers();
  try{
    mock.channel.mockReturnValue({on:mock.on});
    mock.on.mockReturnValue({subscribe:(f:(s:string)=>void)=>{f("SUBSCRIBED");return "canale";}});
    const ui=render(<SessionePianta.Provider value={JSON.stringify(["p","piano"])}>
      <svg><CursoriPianta scala={2}/></svg>
    </SessionePianta.Provider>);
    expect(mock.channel).toHaveBeenCalledWith("eic-pianta:p",{config:{private:true}});
    const invia=(vista:string,x:number)=>act(()=>{mock.on.mock.calls[0][2]({payload:{vista,sessione:"abcd0000-0000-0000-0000-000000000000",x,y:5}});});
    invia("altro",1);
    invia("piano",NaN);
    expect(screen.queryByText("Editor abcd")).toBeNull();
    invia("piano",20);
    expect(screen.getByText("Editor abcd").parentElement?.getAttribute("transform")).toBe("translate(20 5) scale(0.5)");
    act(()=>{vi.advanceTimersByTime(6000);});
    expect(screen.queryByText("Editor abcd")).toBeNull();
    ui.unmount();
    expect(mock.removeChannel).toHaveBeenCalledWith("canale");
  }finally{vi.useRealTimers();}
});
