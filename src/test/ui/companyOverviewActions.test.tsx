import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { addDays } from "date-fns";
import { CompanyNextActions, getNextActions } from "@/components/admin/company/CompanyNextActions";

const base = { status: "trial", onboardingPct: null, paymentMethod: "stripe", daysSinceLastOrder: null, trialEndsAt: null };
it.each([[-2,"scaduto"], [0,"oggi"], [1,"domani"], [5,"5 giorni"]] as const)("scadenza della prova a %i giorni", (days, label) => {
  const actions = getNextActions({...base, trialEndsAt: addDays(new Date(), days).toISOString()});
  expect(actions).toHaveLength(1);
  expect(actions[0].message).toContain(label);
  expect(actions[0].tab).toBe("abbonamento");
});
it("senza dati non segnala configurazione incompleta", () => {
  expect(getNextActions(base)).toEqual([]);
});
it("il suggerimento sugli ordini apre le attività", () => {
  const navigate = vi.fn();
  render(<CompanyNextActions {...base} status="active" daysSinceLastOrder={21} onNavigateToTab={navigate}/>);
  fireEvent.click(screen.getByRole("button",{name:/Nessun nuovo ordine da 21 giorni/}));
  expect(navigate).toHaveBeenCalledWith("attivita");
});
