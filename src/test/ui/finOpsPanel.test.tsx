import { expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import FinOpsPanel from "@/components/admin/FinOpsPanel";

it("legge aggregati e scarta il prospetto se contiene testo SQL", async () => {
  render(<MemoryRouter><FinOpsPanel /></MemoryRouter>);
  const input = screen.getByLabelText(/Prospetto JSON/);
  const load = (fields: Record<string, string>) => {
    const data = JSON.stringify({ misure: {
      dal: "2026-12-10T00:00:00Z", al: "2026-12-11T00:00:00Z",
      connessioni: 4, massimo: 50, attese: 0, cpuP95: null, ramLiberaMB: null,
      query: [{ id: "-7", modulo: "demo.elenco", ms: 56, chiamate: 2,
        letture: 1, temporanei: 0, ...fields }],
    } });
    fireEvent.change(input, {target: {files: [{size: data.length, text: async () => data}]}});
  };
  load({});
  await screen.findByText("demo.elenco");
  load({sql: "select 1"});
  await screen.findByRole("alert");
  expect(screen.queryByText("demo.elenco")).toBeNull();
});
