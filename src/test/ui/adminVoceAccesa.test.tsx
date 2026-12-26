import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { NavLink } from "@/components/NavLink";

/** Il menu superadmin decide da sé la voce aperta: «/admin» non deve risultare aperta su ogni sua pagina. */
describe("voce del menu con lo stato deciso da chi la usa", () => {
  it("segna aperta solo la voce indicata, anche se l'indirizzo dice altro", () => {
    render(
      <MemoryRouter initialEntries={["/admin/changelog"]}>
        <NavLink to="/admin" accesa={false} className="voce" activeClassName="attiva">Oggi</NavLink>
        <NavLink to="/admin/annunci" accesa className="voce" activeClassName="attiva">Avvisi ai clienti</NavLink>
        <NavLink to="/admin" className="voce" activeClassName="attiva">Come prima</NavLink>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Oggi" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Oggi" })).not.toHaveClass("attiva");
    expect(screen.getByRole("link", { name: "Avvisi ai clienti" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Avvisi ai clienti" })).toHaveClass("attiva");
    expect(screen.getByRole("link", { name: "Come prima" })).toHaveAttribute("aria-current", "page");
  });
});
