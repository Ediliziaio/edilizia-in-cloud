/**
 * Il link di firma del SAL arriva al committente: la finestra propone telefono e testo, l'email si
 * scrive nel compositore dell'app (oggetto e corpo HTML già pronti, modificabili) e non parte mai da
 * sola; WhatsApp si apre col testo pronto.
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
  const invoke = vi.fn(async (nome: string) => ({ data: nome === "fea-richiedi-firma" ? { firmatari: [{ link: "https://app.esempio.it/firma-fea/abc" }] } : { ok: true }, error: null as null }));
  const contesto: { current: Record<string, unknown> | null } = { current: null };
  return { da, invoke, contesto };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => finto.da(t), functions: { invoke: finto.invoke } } }));
vi.mock("@/pages/azienda/email/components/EmailComposeDialog", () => ({
  EmailComposeDialog: ({ context, onSent }: { context: { initialTo?: string[]; initialSubject?: string; initialBodyHtml?: string; mode: string }; onSent?: () => void }) => {
    finto.contesto.current = context;
    return (
      <div data-testid="compositore">
        A: {(context.initialTo ?? []).join(", ")} Oggetto: {context.initialSubject}
        <button type="button" onClick={onSent}>invia-finto</button>
      </div>
    );
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => {
  cleanup();
  finto.invoke.mockClear();
});

const LINK = "https://app.esempio.it/firma-fea/abc";

function apri() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <InviaLinkFirmaSal richiesta={{ salId: "sal-1", numeroSal: 3, riepilogo: { lavoriDelSal: 288840, netto: 230627.8 } }} onClose={() => {}} orderId="ord-1" companyId="az-1" />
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
    expect(oggetto).toBe("SAL n. 3 da firmare — C-12 — Facciata");
    expect(testo).toContain("Gentile Rossi,");
    expect(testo).toContain(LINK);
    expect(testo.trim().endsWith("Impresa")).toBe(true);
  });

  it("WhatsApp: prefisso italiano e testo codificato; senza numero niente link", () => {
    expect(linkWhatsAppConTesto("333 123 4567", "Ciao & firma")).toBe("https://wa.me/393331234567?text=Ciao%20%26%20firma");
    expect(linkWhatsAppConTesto("", "x")).toBeNull();
  });
});

/** Apre la finestra e crea il link di firma (nome ed email arrivano dalla scheda del cliente). */
async function apriECrea() {
  apri();
  const crea = await screen.findByRole("button", { name: /Crea il link di firma/ });
  await waitFor(() => expect(crea).toBeEnabled());
  fireEvent.click(crea);
  await screen.findByLabelText("Link per firmare il SAL");
}

describe("il dialogo del link", () => {
  it("prima chiede chi firma, poi congela il verbale e crea la richiesta senza mandare l'email", async () => {
    apri();
    const email = (await screen.findByLabelText("Email di chi firma")) as HTMLInputElement;
    await waitFor(() => expect(email.value).toBe("ufficio@rossi.it"));
    expect((screen.getByLabelText("Nome di chi firma") as HTMLInputElement).value).toBe("Rossi Costruzioni");
    expect(screen.queryByLabelText("Link per firmare il SAL")).toBeNull();
    await apriECrea();
    expect(finto.invoke).toHaveBeenNthCalledWith(1, "generate-sal-pdf", { body: { sal_id: "sal-1", company_id: "az-1", congela_fea: true } });
    expect(finto.invoke).toHaveBeenNthCalledWith(2, "fea-richiedi-firma", expect.objectContaining({
      body: expect.objectContaining({ tipo_documento: "sal", documento_id: "sal-1", signer_email: "ufficio@rossi.it", senza_email: true }),
    }));
  });

  it("un'email non valida tiene spento il pulsante", async () => {
    apri();
    fireEvent.change(await screen.findByLabelText("Email di chi firma"), { target: { value: "non-valida" } });
    expect(screen.getByRole("button", { name: /Crea il link di firma/ })).toBeDisabled();
  });

  it("propone il telefono e apre il compositore con oggetto e corpo pronti; niente parte da solo", async () => {
    await apriECrea();
    expect(((await screen.findByLabelText("Cellulare per WhatsApp")) as HTMLInputElement).value).toBe("333 1234567");
    expect((screen.getByLabelText("Link per firmare il SAL") as HTMLInputElement).value).toBe(LINK);

    const wa = screen.getByRole("link", { name: /Apri WhatsApp/ }) as HTMLAnchorElement;
    expect(wa.href).toMatch(/^https:\/\/wa\.me\/393331234567\?text=/);
    expect(decodeURIComponent(wa.href.split("text=")[1])).toContain(LINK);

    expect(screen.queryByTestId("compositore")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Scrivi l'email/ }));
    const compositore = await screen.findByTestId("compositore");
    expect(compositore).toHaveTextContent("A: ufficio@rossi.it");
    expect(compositore).toHaveTextContent("Oggetto: SAL n. 3 da firmare — C-12 — Rifacimento facciata | Impresa Prova srl");
    const corpo = finto.contesto.current?.initialBodyHtml ?? "";
    expect(corpo).toContain(`href="${LINK}"`);
    expect(corpo).toContain("Leggi e firma il SAL n. 3");
    expect(corpo).toContain("Netto da liquidare");
    expect(finto.contesto.current?.mode).toBe("new");
    // Dopo la creazione del link, nessun'altra chiamata: l'email parte solo dal compositore.
    expect(finto.invoke).toHaveBeenCalledTimes(2);
  });

  it("a email inviata dal compositore lo dice e torna alla finestra del link", async () => {
    await apriECrea();
    fireEvent.click(await screen.findByRole("button", { name: /Scrivi l'email/ }));
    fireEvent.click(await screen.findByRole("button", { name: "invia-finto" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Email inviata");
    expect(screen.queryByTestId("compositore")).toBeNull();
    expect(screen.getByRole("button", { name: /Scrivi un'altra email/ })).toBeInTheDocument();
  });

  it("senza telefono WhatsApp è spento, l'email resta possibile", async () => {
    await apriECrea();
    const tel = (await screen.findByLabelText("Cellulare per WhatsApp")) as HTMLInputElement;
    fireEvent.change(tel, { target: { value: "" } });
    expect(screen.getByRole("button", { name: /Apri WhatsApp/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Scrivi l'email/ })).toBeEnabled();
  });
});
