import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { LegacyAccountantCompanyRedirect } from "@/components/routing/LegacyAccountantCompanyRedirect";

afterEach(cleanup);

function Destination() {
  return <p>{useParams().companyId}</p>;
}

it.each([
  ["11111111-2222-4333-8444-555555555555", "11111111-2222-4333-8444-555555555555"],
  [":companyId", "Elenco clienti"],
])("il vecchio link dello studio rimane nel portale per %s", async (id, expected) => {
  render(
    <MemoryRouter initialEntries={[`/commercialista/azienda/${id}`]}>
      <Routes>
        <Route path="/commercialista/azienda/:companyId" element={<LegacyAccountantCompanyRedirect />} />
        <Route path="/commercialista/aziende/:companyId" element={<Destination />} />
        <Route path="/commercialista/clienti" element={<p>Elenco clienti</p>} />
      </Routes>
    </MemoryRouter>,
  );
  expect(await screen.findByText(expected)).toBeInTheDocument();
});
