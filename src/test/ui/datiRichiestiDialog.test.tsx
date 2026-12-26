import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DatiRichiestiDialog } from "@/components/hr/DatiRichiestiDialog";
import type { useDatiRichiesti } from "@/hooks/useDatiRichiesti";

afterEach(cleanup);

it("l'azienda sceglie anche i documenti, e si legge a chi si chiedono", async () => {
  const mutateAsync = vi.fn().mockResolvedValue(undefined);
  const regola = { richiesti: ["iban", "doc:documento_identita"], disponibile: true, salva: { mutateAsync, isPending: false } } as unknown as ReturnType<typeof useDatiRichiesti>;
  const onAperto = vi.fn();
  const { rerender } = render(<DatiRichiestiDialog aperto={false} onAperto={onAperto} regola={regola} />);
  rerender(<DatiRichiestiDialog aperto onAperto={onAperto} regola={regola} />);
  expect(screen.getByRole("checkbox", { name: "Documento d'identità" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Visita medica (chi lavora in cantiere)" })).not.toBeChecked();
  fireEvent.click(screen.getByRole("checkbox", { name: "Documento d'identità" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "DURC (solo partite IVA)" }));
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(onAperto).toHaveBeenCalledWith(false));
  expect(mutateAsync).toHaveBeenCalledWith(["iban", "doc:durc"]);
});
