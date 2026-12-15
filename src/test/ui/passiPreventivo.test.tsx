import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PassiPreventivo } from "@/components/serramenti/PassiPreventivo";

afterEach(cleanup);

it("preserva spazi e invio mentre si scrive e invia al modello solo i passi compilati", () => {
  function Example() {
    const [value, setValue] = useState<string[] | null>(null);
    return <><PassiPreventivo value={value} onChange={setValue} /><output>{JSON.stringify(value)}</output></>;
  }
  render(<Example />);
  const field = screen.getByRole("textbox");
  for (const value of ["Prima ", "Prima fase\n", "Prima fase\n\nSeconda fase "]) {
    fireEvent.change(field, { target: { value } });
    expect(field).toHaveValue(value);
  }
  expect(screen.getByRole("status")).toHaveTextContent('["Prima fase","Seconda fase"]');
  fireEvent.blur(field);
  expect(field).toHaveValue("Prima fase\nSeconda fase");
  fireEvent.change(field, { target: { value: "" } });
  expect(screen.getByRole("status")).toHaveTextContent("null");
});
