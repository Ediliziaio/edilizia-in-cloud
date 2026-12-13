import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { it, expect, afterEach } from "vitest";
import {
  ModificaPreventivoStorico,
  NuovoPreventivoUnificato,
} from "@/routes/company/PreventiviStorici";
afterEach(cleanup);
function Destinazione() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}
it.each(["classico/nuovo", "nuovo/modifica", "classico/modifica"])(
  "il collegamento %s apre solo il computo e conserva il contatto",
  (path) => {
    const base = "/azienda/marketing/preventivi/";
    render(
      <MemoryRouter initialEntries={[base + path + "?contact_id=c1"]}>
        <Routes>
          <Route
            path={base + "classico/nuovo"}
            element={<NuovoPreventivoUnificato />}
          />
          <Route
            path={base + ":id/modifica"}
            element={<ModificaPreventivoStorico />}
          />
          <Route path={base + "nuovo"} element={<Destinazione />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("status").textContent).toBe(
      base + "nuovo?contact_id=c1",
    );
  },
);
