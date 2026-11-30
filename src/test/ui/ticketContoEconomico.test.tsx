import { afterEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TicketContoEconomico } from "@/components/tickets/TicketContoEconomico";
afterEach(cleanup);
it("mostra soltanto un risultato parziale e apre i costi dell'assistenza", () => {
 const costi = vi.fn();
 render(<TicketContoEconomico ticket={{ a_pagamento: true, importo_preventivato: 200, ore_effettive: 2, costo_orario_applicato: 25, costo_materiale: 20 }} onCosti={costi} onPagamenti={vi.fn()} />);
 expect(screen.getByText("Non è il margine definitivo")).toBeVisible();
 expect(screen.getByText(/fatture non sono inclusi automaticamente/)).toBeVisible();
 const tabella = screen.getByRole("table");
 expect(within(tabella).getByText("70,00 €")).toBeVisible();
 fireEvent.click(screen.getByRole("button", { name: "Apri costi" }));
 expect(costi).toHaveBeenCalledOnce();
});
it("con dati mancanti non presenta un margine pari a zero", () => {
 render(<TicketContoEconomico ticket={{ a_pagamento: true }} onCosti={vi.fn()} onPagamenti={vi.fn()} />);
 expect(screen.getAllByText("Da definire").length).toBeGreaterThan(0);
 expect(screen.queryByText("0,00 €")).not.toBeInTheDocument();
});
it("mostra le quote contabilizzate senza calcolare un margine con IVA non definita", () => {
 render(<TicketContoEconomico ticket={{ a_pagamento: true, importo_finale: 200 }} fatture={{ totale: 85, contabilizzate: 2, daVerificare: 0, storniDaVerificare: 0 }} onCosti={vi.fn()} onPagamenti={vi.fn()} />);
 expect(within(screen.getByRole("table")).getByText("85,00 €")).toBeVisible();
 expect(screen.getByText(/senza IVA; altri costi esclusi/)).toBeVisible();
 expect(screen.queryByText("115,00 €")).not.toBeInTheDocument();
});
it("non somma automaticamente fatture e costi manuali potenzialmente duplicati", () => {
 render(<TicketContoEconomico ticket={{ a_pagamento: true, importo_finale: 200, costo_materiale: 30 }} fatture={{ totale: 85, contabilizzate: 2, daVerificare: 0, storniDaVerificare: 0 }} onCosti={vi.fn()} onPagamenti={vi.fn()} />);
 expect(screen.getByRole("alert")).toHaveTextContent("possono riferirsi alle stesse voci");
 expect(screen.queryByText("115,00 €")).not.toBeInTheDocument();
 expect(screen.queryByText("85,00 €")).not.toBeInTheDocument();
});
