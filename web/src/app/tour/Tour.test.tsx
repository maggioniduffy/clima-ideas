import { StrictMode } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { Shell } from "../Shell";

vi.mock("@deck.gl/react", () => ({ default: () => <div /> }));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => [] })));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

test("opens only after the catalogue settles and marks the tour seen only on close", async () => {
  const view = render(<StrictMode><Shell /></StrictMode>);
  expect(screen.queryByRole("dialog")).toBeNull();
  const dialog = await screen.findByRole("dialog", { name: "Conocé el visor" });
  expect(localStorage.getItem("tour-seen")).toBeNull();
  fireEvent.click(within(dialog).getByRole("button", { name: "Empezar" }));
  expect(screen.getByRole("dialog", { name: "El mapa" })).toBeInTheDocument();
  fireEvent.keyDown(within(dialog).getByRole("button", { name: "Siguiente" }), { key: "ArrowRight" });
  expect(screen.getByRole("dialog", { name: "El menú de capas" })).toBeInTheDocument();
  view.unmount();
  expect(localStorage.getItem("tour-seen")).toBeNull();

  render(<Shell />);
  fireEvent.click(await screen.findByRole("button", { name: "Ahora no" }));
  expect(localStorage.getItem("tour-seen")).toBe("1");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByTestId("tour-toggle")).toHaveFocus();
});

test("handles a failed catalogue and omits thematic steps", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Unavailable"); }));
  render(<Shell />);
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Secciones" }));
  expect(screen.queryByRole("button", { name: "Crecidas" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Listo para explorar" }));
  expect(screen.getByRole("dialog", { name: "Listo para explorar" })).toBeInTheDocument();
});

test("blocked storage prevents automatic display and the help button still opens the tour", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Blocked"); });
  render(<Shell />);
  await screen.findByTestId("tour-toggle");
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByTestId("tour-toggle"));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
});
