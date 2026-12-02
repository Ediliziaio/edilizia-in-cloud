import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RipartisciIncasso } from "@/components/fatturazione/RipartisciIncasso";

describe("scelta delle quote di incasso", () => {
  it("mostra il residuo di ogni commessa e conserva la scelta esplicita", () => {
    const onChange = vi.fn();
    render(<RipartisciIncasso
      commesse={[
        { ordine_id: "a", nome: "Commessa A", totale: 60, incassato: 10 },
        { ordine_id: "b", nome: "Commessa B", totale: 40, incassato: 0 },
      ]}
      importi={{ a: "20" }} totaleCentesimi={3000} onChange={onChange}
    />);
    expect(screen.getByLabelText("Commessa A")).toHaveValue("20");
    fireEvent.change(screen.getByLabelText("Commessa B"), { target: { value: "10,00" } });
    expect(onChange).toHaveBeenCalledWith({ a: "20", b: "10,00" });
  });
});
