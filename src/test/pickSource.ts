import { fireEvent, screen } from "@testing-library/react";

/** Picks a music source in the add-song dialog; goes back to the first step if the form is open. */
export async function pickSource(name: string) {
  const back = screen.queryByRole("button", { name: "Zurück" });
  if (back) fireEvent.click(back);
  fireEvent.click(await screen.findByRole("button", { name }));
}
