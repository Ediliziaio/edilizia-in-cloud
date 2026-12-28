import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const s = vi.hoisted(() => ({ update: vi.fn(), upload: vi.fn(async () => ({ error: null as null })) }));
vi.mock("@/hooks/useNativeEmailAction", () => ({ useNativeEmailAction: () => true }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "a1" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { storage: { from: () => ({ upload: s.upload, getPublicUrl: (p: string) => ({ data: { publicUrl: `https://file.it/${p}` } }) }) }, from: (tabella: string) => ({
  select: () => ({ eq: () => ({ maybeSingle: async () => ({ error: null as null, data: tabella === "companies"
    ? { name: "Rossi", business_name: "Rossi Srl", phone: "02 1", website: "www.rossi.it", logo_url: "https://rossi.it/logo.png" }
    : { first_name: "Mario", last_name: "Rossi", phone: "333 1" } }) }) }),
  update: (v: unknown) => { s.update(v); return { eq: async () => ({ error: null as null }) }; },
}) } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { EmailSignatureEditor } from "@/components/integrations/EmailSignatureEditor";

const monta = (testo?: string) => render(<QueryClientProvider client={new QueryClient()}>
  <EmailSignatureEditor connectionId="c1" emailAddress="mario@rossi.it" initialText={testo} /></QueryClientProvider>);
beforeEach(() => vi.stubGlobal("Image", class { naturalWidth = 500; naturalHeight = 100; onload = () => {}; set src(_: string) { queueMicrotask(() => this.onload()); } }));
afterEach(() => { vi.unstubAllGlobals(); cleanup(); s.update.mockClear(); });

it("prepara la firma coi dati già presenti, mostra il logo e salva", async () => {
  monta();
  fireEvent.click(await screen.findByRole("button", { name: "Usa i dati dell'azienda" }));
  expect(screen.getByRole("textbox")).toHaveValue("Mario Rossi\nRossi Srl\nTel. 333 1\nmario@rossi.it\nwww.rossi.it");
  expect(screen.getByRole("group", { name: "Anteprima" }).querySelector("img")).toHaveAttribute("src", "https://rossi.it/logo.png");
  fireEvent.click(screen.getByRole("button", { name: "Salva ora" }));
  await waitFor(() => expect(s.update).toHaveBeenCalledWith(expect.objectContaining({ signature_html: expect.stringContaining("logo.png") })));
});

it("su una firma già scritta toglie i segni di Outlook e lascia accendere il logo", async () => {
  monta("Geom. Rossi\n¬¬Rossi Srl");
  expect(screen.getByRole("textbox")).toHaveValue("Geom. Rossi\nRossi Srl");
  fireEvent.click(await screen.findByRole("button", { name: "Logo dell'azienda" }));
  await waitFor(() => expect(s.update).toHaveBeenCalledWith(expect.objectContaining({ signature_text: "Geom. Rossi\nRossi Srl", signature_html: expect.stringContaining("logo.png") })));
});

it("il formato e un'immagine propria si salvano nella firma", async () => {
  const { container } = monta("Geom. Rossi\nRossi Srl");
  fireEvent.click(await screen.findByRole("button", { name: "Classica" }));
  await waitFor(() => expect(s.update).toHaveBeenLastCalledWith(expect.objectContaining({ signature_html: expect.stringContaining('data-formato="classica"') })));
  await waitFor(() => expect(screen.getByRole("button", { name: "Carica immagine" })).toBeEnabled());
  fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "marchi.png", { type: "image/png" })] } });
  await waitFor(() => expect(s.update).toHaveBeenLastCalledWith(expect.objectContaining({ signature_html: expect.stringMatching(/classica.*file\.it\/a1\/firme\/.*width="240"/) })));
});
