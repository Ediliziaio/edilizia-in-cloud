import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";

const auth = vi.hoisted(() => ({ value: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth.value }));
vi.mock("@/lib/auth/verificaInSospeso", () => ({ useVerificaInSospeso: () => false }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
afterEach(cleanup);

const profili = [
  ["company_admin", "A", "consenso"],
  ["company_admin", "B", "consenso"],
  ["company_staff", "A", "lettura"],
  ["company_staff", "B", "consenso"],
  ["company_staff", "B", "revocato"],
  ["company_staff", "A", "bloccato"],
] as const;

function apri(percorso: string) {
  render(
    <MemoryRouter initialEntries={[percorso]}>
      <Routes>
        <Route path="/cliente/*" element={
          <ProtectedRoute allowedRoles={["customer"]}><p>Area riservata</p></ProtectedRoute>
        } />
        <Route path="*" element={<p>Fuori dal portale</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

for (const [role, company, regola] of profili) {
  for (const destinazione of ["A", "B"]) {
    for (const pagina of ["ordini", "profilo", "documenti", "assistenza"]) {
      it(`${role} ${company} ${regola} non entra nel portale ${destinazione} da ${pagina}`, () => {
        auth.value = {
          role, user: regola === "bloccato" ? null : { id: "staff" },
          selectedMultiCompanyId: company,
          multiCompanyAccesses: regola === "revocato" ? [] : [{ company_id: company, access_role: role }],
          isLoading: false,
        };
        apri(`/cliente/${pagina}?azienda=${destinazione}`);
        expect(screen.getByText("Fuori dal portale")).toBeVisible();
        expect(screen.queryByText("Area riservata")).toBeNull();
      });
    }
  }
}

it("il cliente autenticato può aprire il proprio portale", () => {
  auth.value = { role: "customer", user: { id: "cliente" }, multiCompanyAccesses: [], isLoading: false };
  apri("/cliente/documenti");
  expect(screen.getByText("Area riservata")).toBeVisible();
});
