import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PresenzeAutomaticheDialog } from "@/components/personale/PresenzeAutomaticheDialog";
import { changeFormControl } from "@/test/helpers/changeFormControl";
import type { useRegolePersonale } from "@/hooks/useRegolePersonale";

afterEach(cleanup);
it("il rapportino segna la presenza di partenza, e l'azienda può spegnerlo", () => {
  const mutate = vi.fn();
  const regola = { disponibile: true, salva: { mutate, isPending: false }, regole: { presenze_da_orario_dal: null, presenze_esclusi: [], contratti_giorni_preavviso: 30, presenze_da_rapportini: true, rapportino_vale_su_timbratura: false } } as unknown as ReturnType<typeof useRegolePersonale>;
  render(<MemoryRouter><PresenzeAutomaticheDialog regola={regola} profili={[]} onClose={vi.fn()} /></MemoryRouter>);
  const scelta = screen.getByRole("switch", { name: "Il rapportino approvato segna la presenza" });
  expect(scelta.getAttribute("aria-checked")).toBe("true");
  // Chi timbra solo per dire «ci sono» può far contare le ore del rapportino.
  changeFormControl(screen.getByLabelText("Se la persona ha anche timbrato"), { target: { value: "rapportino" } });
  expect(screen.getByText("Vale dal mese scorso in poi. I mesi chiusi non cambiano.")).toBeTruthy();
  fireEvent.click(scelta);
  expect(screen.queryByLabelText("Se la persona ha anche timbrato")).toBeNull();
  expect(screen.getByText("Spento: contano solo le timbrature e quello che scrivi a mano.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  expect(mutate.mock.calls[0][0]).toEqual({ presenze_da_orario_dal: null, presenze_esclusi: [], presenze_da_rapportini: false, rapportino_vale_su_timbratura: true });
});
