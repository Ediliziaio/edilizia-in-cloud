import { render, screen, fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { OpportunityStatsStrip } from "@/components/opportunities/OpportunityStatsStrip";
import type { RiepilogoOpportunita } from "@/hooks/useOpportunitiesData";

it("mantiene visibili totale e perse anche con Aperte selezionato", () => {
  const onStato = vi.fn();
  const riepilogo = { totale: 217, aperte: 112, perse: 105 } as RiepilogoOpportunita;
  render(<OpportunityStatsStrip riepilogo={riepilogo} stati={["open"]} onStato={onStato} />);
  expect(screen.getByRole("button", { name: /112 Aperte/, pressed: true })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /105 Perse/, pressed: false }));
  fireEvent.click(screen.getByRole("button", { name: /217 Tutte/ }));
  expect(onStato.mock.calls).toEqual([["lost"], ["all"]]);
});
