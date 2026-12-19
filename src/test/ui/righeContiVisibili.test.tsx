import { act, cleanup, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { RigheContiVisibili } from "@/components/fatturazione/RigheContiVisibili";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  rpc.mockReset();
});

function prova(n: number) {
  const eventi = new Map<Element, (visibile: boolean) => void>();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private callback: (v: { isIntersecting: boolean }[]) => void) {}
    observe(e: Element) { eventi.set(e, v => this.callback([{ isIntersecting: v }])); }
    disconnect() {}
  });
  rpc.mockResolvedValue({ data: [], error: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tabella = (azienda: string, attivo: boolean) =>
    <QueryClientProvider client={client}><table>
      <RigheContiVisibili azienda={azienda} abilitato={attivo}
        righe={Array.from({ length: n }, (_, i) => String(i))}
        fonti={ricevute => ({ ricevute: [...ricevute] })}>
        {(id, i) => <tr key={id}><td>{i}</td></tr>}
      </RigheContiVisibili>
    </table></QueryClientProvider>;
  const vista = render(tabella("a", true));
  const mostra = (i: number, si = true) => act(() => {
    eventi.get(vista.container.querySelectorAll("tbody")[i])!(si);
  });
  return { ...vista, mostra, tabella };
}

it("mantiene tutte le righe e carica soltanto i gruppi visibili, compreso l'ultimo parziale", async () => {
  const v = prova(1745);
  expect(v.container.querySelectorAll("tr")).toHaveLength(1745);
  expect(v.container.querySelectorAll("tbody")).toHaveLength(18);
  expect(rpc).not.toHaveBeenCalled();
  v.mostra(0);
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
  expect(rpc.mock.calls[0][1].p_ricevute).toHaveLength(100);
  v.mostra(0, false);
  v.mostra(17);
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
  expect(rpc.mock.calls[1][1].p_ricevute).toHaveLength(45);
  expect(v.container.querySelector("tbody:last-child td")?.textContent).toBe("1700");
  v.mostra(0);
  expect(rpc).toHaveBeenCalledTimes(2);
});

it("non rilegge una colonna spenta e separa le cache delle aziende", async () => {
  const v = prova(101);
  v.mostra(0);
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
  v.rerender(v.tabella("b", false));
  expect(v.container.querySelectorAll("tr")).toHaveLength(101);
  expect(rpc).toHaveBeenCalledTimes(1);
  v.rerender(v.tabella("b", true));
  v.mostra(1);
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
  expect(rpc.mock.calls[1][1]).toMatchObject({ p_company: "b", p_ricevute: ["100"] });
});
