/**
 * Il link di firma del SAL arriva al committente (08/12/2026): destinatario e testo proposti dalla
 * commessa, l'email parte solo con «Invia email» e finisce nel diario (send-order-message),
 * WhatsApp si apre col testo pronto. Senza link nel testo, o senza indirizzo, non parte niente.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InviaLinkFirmaSal } from "@/components/orders/InviaLinkFirmaSal";
import { contattoDaOrdine, linkWhatsAppConTesto, testoInvitoFirma } from "@/lib/orders/salInvioLink";

const finto = vi.hoisted(() => {
  const righe: Record<string, unknown> = {
    orders: {
      order_code: "C-12",
      description: "Rifacimento facciata",
      client_name: "Vecchio nome",
      client_company: null,
      client_email: "vecchia@esempio.it",
      client_phone: null,
      cliente: { business_name: "Rossi Costruzioni", first_name: null, last_name: null, email: "ufficio@rossi.it", phone: "333 1234567" },
    },
    companies: { business_name: "Impresa Prova srl", name: "Impresa Prova" },
  };
  const da = (tabella: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c: any = {};
    for (const m of ["select", "eq"]) c[m] = () => c;
    c.maybeSingle = async () => ({ data: righe[tabella] ?? null, error: null as null });
    return c;
  };
  const invoke = vi.fn(async () => ({ data: { ok: true }, error: null as null }));
  return { da, invoke };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => finto.da(t), functions: { invoke: finto.invoke } } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => {
  cleanup();
  finto.invoke.mockClear();
});

const LINK = "https://app.esempio.it/firma-sal/abc";

function apri() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <InviaLinkFirmaSal link={{ url: LINK, numeroSal: 3 }} onClose={() => {}} orderId="ord-1" companyId="az-1" />
    </QueryClientProvider>,
  );
}

describe("testo e contatti proposti", () => {
  it("il cliente collegato vince sulle copie nella commessa", () => {
    const c = contattoDaOrdine(
      { client_name: "Copia", client_email: "copia@esempio.it", client_phone: "0612345", cliente: { business_name: "Ditta Vera", email: "vera@ditta.it", phone: "" } },
      "Impresa",
    );
    expect(c).toMatchObject({ nome: "Ditta Vera", email: "vera@ditta.it", telefono: "0612345" });
  });

  it("il testo contiene numero del SAL, commessa e link", () => {
    const { oggetto, testo } = testoInvitoFirma({ nome: "Rossi", commessa: "C-12 — Facciata", azienda: "Impresa" }, 3, LINK);
    expect(oggetto).toBe("SAL n. 3 da approvare — C-12 — Facciata");
    expect(testo).toContain("Gentile Rossi,");
    expect(testo).toContain(LINK);
    expect(testo.trim().endsWith("Impresa")).toBe(true);
  });

  it("WhatsApp: prefisso italiano e testo codificato; senza numero niente link", () => {
    expect(linkWhatsAppConTesto("333 123 4567", "Ciao & firma")).toBe("https://wa.me/393331234567?text=Ciao%20%26%20firma");
    expect(linkWhatsAppConTesto("", "x")).toBeNull();
  });
});

describe("il dialogo del link", () => {
  it("propone email, telefono e testo; «Invia email» manda al diario della commessa", async () => {
    apri();
    const email = (await screen.findByLabelText("Email del committente")) as HTMLInputElement;
    expect(email.value).toBe("ufficio@rossi.it");
    expect((screen.getByLabelText("Cellulare per WhatsApp") as HTMLInputElement).value).toBe("333 1234567");
    const testo = screen.getByLabelText("Testo") as HTMLTextAreaElement;
    expect(testo.value).toContain(LINK);
    expect(testo.value).toContain("Impresa Prova srl");

    const wa = screen.getByRole("link", { name: /Apri WhatsApp/ }) as HTMLAnchorElement;
    expect(wa.href).toMatch(/^https:\/\/wa\.me\/393331234567\?text=/);
    expect(decodeURIComponent(wa.href.split("text=")[1])).toContain(LINK);

    expect(finto.invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Invia email/ }));
    await waitFor(() => expect(finto.invoke).toHaveBeenCalledTimes(1));
    expect(finto.invoke).toHaveBeenCalledWith("send-order-message", {
      body: expect.objectContaining({
        order_id: "ord-1",
        channel: "email",
        to_email: "ufficio@rossi.it",
        subject: "SAL n. 3 da approvare — C-12 — Rifacimento facciata",
        body: expect.stringContaining(LINK),
      }),
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Email inviata a ufficio@rossi.it");
  });

  it("senza link nel testo, o con un indirizzo sbagliato, l'email non parte", async () => {
    apri();
    const email = await screen.findByLabelText("Email del committente");
    fireEvent.change(screen.getByLabelText("Testo"), { target: { value: "Firmi per favore" } });
    expect(screen.getByText(/Nel testo manca il link/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Invia email/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Apri WhatsApp/ })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Testo"), { target: { value: `Firmi qui ${LINK}` } });
    fireEvent.change(email, { target: { value: "ufficio@" } });
    expect(screen.getByRole("button", { name: /Invia email/ })).toBeDisabled();
  });
});
