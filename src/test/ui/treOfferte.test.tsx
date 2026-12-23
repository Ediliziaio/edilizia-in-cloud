import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  PreferenzaOfferte,
  SeTreOfferte,
} from "@/components/moduli/TreOfferte";
import {
  estrattiSerramenti,
  estrattoFotovoltaico,
} from "@/lib/preventivi/estrattiSettore";
const salvati = vi.hoisted(() => new Map<string, { attivo: boolean }>());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: async (_: string, k: string) => ({
            data: [{ contenuto: salvati.get(k) }],
          }),
        }),
      }),
      upsert: async (r: { chiave: string; contenuto: { attivo: boolean } }) => {
        salvati.set(r.chiave, r.contenuto);
        return { error: null as null };
      },
    }),
  },
}));
afterEach(() => {
  cleanup();
  salvati.clear();
});
function Esempio({ id, canEdit = true }: { id: string; canEdit?: boolean }) {
  return (
    <>
      <PreferenzaOfferte companyId={id} settore="sr" canEdit={canEdit} />
      <SeTreOfferte companyId={id} settore="sr">
        <span>Vedi Serramenti</span>
      </SeTreOfferte>
      <SeTreOfferte companyId={id} settore="fv">
        <span>Vedi FV</span>
      </SeTreOfferte>
    </>
  );
}
it("parte da una sola offerta, salva per azienda e settore e permette di disattivare", async () => {
  const v = render(<Esempio id="a" />);
  const pulsante = () => screen.getByRole("switch");
  await waitFor(() => expect(pulsante()).toBeEnabled());
  expect(pulsante()).not.toBeChecked();
  expect(screen.queryByText("Vedi Serramenti")).toBeNull();
  fireEvent.click(pulsante());
  expect(await screen.findByText("Vedi Serramenti")).toBeVisible();
  expect(screen.queryByText("Vedi FV")).toBeNull();
  v.rerender(<Esempio id="b" />);
  expect(screen.queryByText("Vedi Serramenti")).toBeNull();
  await waitFor(() => expect(pulsante()).toBeEnabled());
  expect(pulsante()).not.toBeChecked();
  v.rerender(<Esempio id="a" canEdit={false} />);
  await screen.findByText("Vedi Serramenti");
  expect(pulsante()).toBeDisabled();
  v.rerender(<Esempio id="a" />);
  fireEvent.click(pulsante());
  await waitFor(() => expect(screen.queryByText("Vedi Serramenti")).toBeNull());
});
it("include tutti i fogli dei disegni e dell'investimento", async () => {
  const pagine = await estrattiSerramenti({
    numPages: 12,
    getOutline: async () =>
      [
        "cover",
        "proposta",
        "allegato_tecnico",
        "investimento",
        "garanzie",
        "condizioni",
      ].map((id, i) => ({
        title: "sr-section:" + id,
        dest: [[0, 1, 3, 7, 9, 10][i]],
      })),
  });
  expect(pagine?.rapida).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(pagine?.tecnica).toEqual([1, 4, 5, 6, 7]);
  expect(pagine?.commerciale).toContain(10);
  expect(pagine?.premium).not.toContain(11);
});
it("conserva tutte le pagine componenti FV e rimuove la firma dall'estratto", () => {
  const html = ["cover", "componenti", "componenti", "investimento", "firma"]
    .map(
      (s) => '<div class="page"><div data-fv-section="' + s + '"></div></div>',
    )
    .join("");
  const r = estrattoFotovoltaico(html, "rapida");
  expect(r.match(/data-fv-section="componenti"/g)).toHaveLength(2);
  expect(r).not.toContain('"firma"');
  expect(r).toContain("4 / 4");
  expect(() => estrattoFotovoltaico("<html></html>", "rapida")).toThrow();
});

it("la versione tecnica del fotovoltaico elenca la fornitura senza il totale", () => {
  const pagina = (id: string, corpo = "") => `<div class="page"><div data-fv-section="${id}">${corpo}</div></div>`;
  const html = pagina("cover") + pagina("componenti", 'Inverter 6 kW<div class="forn-tot">9.768 €</div>') + pagina("investimento", "9.768 €");
  const tecnica = estrattoFotovoltaico(html, "tecnica");
  expect(tecnica).toContain("Inverter 6 kW");
  expect(tecnica).not.toContain("9.768");
  expect(estrattoFotovoltaico(html, "rapida")).toContain("9.768");
});
