import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DgueAnswerInput } from "@/modules/gare-appalti/journey/DgueAnswerInput";

it("mantiene gli altri lotti quando cambia la selezione e rispetta la sola lettura", () => {
  const change = vi.fn();
  const props = {
    question: { id: "q", label: "Gara", criterion: "c", criterion_id: "c", group_key: "g", type: "LOT_IDENTIFIER", supported: true, conditions: [] },
    lots: ["A", "B"],
    onChange: change,
  };
  const { rerender } = render(<DgueAnswerInput {...props} value={{ values: "A" }} />);
  const lot = (name: string) => screen.getByRole("checkbox", { name });
  fireEvent.click(lot("B"));
  expect(change).toHaveBeenLastCalledWith({ values: "A,B" });
  rerender(<DgueAnswerInput {...props} value={{ values: "A,B" }} />);
  fireEvent.click(lot("A"));
  expect(change).toHaveBeenLastCalledWith({ values: "B" });
  rerender(<DgueAnswerInput {...props} disabled value={{ values: "B" }} />);
  expect(lot("B")).toBeChecked();
  expect(lot("A")).toBeDisabled();
});
