import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { AIAssistantInterface } from "@/components/ui/ai-assistant-interface";
vi.mock("@/hooks/useVoiceInput", () => ({ useVoiceInput: () => ({ toggle: vi.fn(), recording: false, transcribing: false }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
afterEach(cleanup);
it("la descrizione dell’hero resta disponibile all’azione Crea computo della pagina", () => {
  const crea = vi.fn();
  function Pagina() {
    const [testo, setTesto] = useState("");
    return <><AIAssistantInterface onSend={vi.fn()} value={testo} onValueChange={setTesto} />
      <button onClick={() => crea(testo)}>Crea computo</button></>;
  }
  render(<Pagina />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Ristrutturazione bagno6mq, pavimento e rivestimento" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea computo" }));
  expect(crea).toHaveBeenCalledWith("Ristrutturazione bagno6mq, pavimento e rivestimento");
});
it("un invio controllato rifiutato dal chiamante non cancella la descrizione", () => {
  const invia = vi.fn(); const testo = "a".repeat(3001);
  function Pagina() {
    const [value, setValue] = useState(testo);
    return <AIAssistantInterface onSend={invia} value={value} onValueChange={setValue} />;
  }
  render(<Pagina />);
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
  expect(invia).toHaveBeenCalledWith(testo);
  expect(screen.getByRole("textbox")).toHaveValue(testo);
});
