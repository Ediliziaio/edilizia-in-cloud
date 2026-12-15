import {fireEvent,render,screen} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {it,expect,vi} from "vitest";
import {dossier0033} from "@/test/fixtures/generaleRendiconto";
import {VerificaAppalto} from "@/components/orders/generali/contratto/VerificaAppalto";
vi.mock("@/hooks/useGeneralePiano",()=>({
 useGeneralePianoNumeri:()=>({piano:dossier0033().piano}),
 useFotografieGenerale:()=>({data:[{mese:"2026-11",ricaviReali:300,costiReali:100,ricaviStima:57000,costiStima:48500}]}),
}));
it("responsabile · riepilogo mensile e scenari",async()=>{
 const d=dossier0033();
 render(<MemoryRouter><VerificaAppalto riepilogo={d.riepilogo} contratto={d.contratto!} sub={[]}/></MemoryRouter>);
 fireEvent.click(screen.getByText(/Report mensile/));
 fireEvent.change(await screen.findByLabelText(/Mese del report/),{target:{value:"2026-11"}});
 expect(screen.getByText(/Chiusura 11/)).toBeVisible();
 expect(screen.getAllByText(/919,09/).length).toBeGreaterThan(0);
 fireEvent.change(screen.getByRole("combobox"),{target:{value:"0"}});
 expect(screen.getByRole("combobox")).toHaveValue("0");
});
it("nessun margine per chi non ha il permesso",()=>{
 const d=dossier0033();
 const r={...d.riepilogo,permessi:{...d.riepilogo.permessi,margini:false}};
 render(<MemoryRouter><VerificaAppalto riepilogo={r} contratto={d.contratto!} sub={null}/></MemoryRouter>);
 expect(screen.queryByText(/Report mensile/)).toBeNull();
});
