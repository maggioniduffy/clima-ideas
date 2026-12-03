import { render, screen } from "@testing-library/react";
import { Disclosure } from "./Disclosure";

test("renders independent, initially closed disclosures with a second level of detail", () => {
  render(
    <>
      <Disclosure label="Fuentes y notas">
        <Disclosure label="Fuente de lluvia">IMERG</Disclosure>
        <Disclosure label="Fuente de caudal">AIC</Disclosure>
      </Disclosure>
      <Disclosure label="Otra nota">Método</Disclosure>
    </>,
  );
  const outer = screen.getByText("Fuentes y notas").closest("details")!;
  const rain = screen.getByText("Fuente de lluvia").closest("details")!;
  const flow = screen.getByText("Fuente de caudal").closest("details")!;
  const other = screen.getByText("Otra nota").closest("details")!;
  for (const details of [outer, rain, flow, other]) expect(details.open).toBe(false);
  expect(outer).toContainElement(rain);
  expect(outer).toContainElement(flow);
  expect(outer).not.toContainElement(other);
  expect(rain).toHaveTextContent("IMERG");
});
