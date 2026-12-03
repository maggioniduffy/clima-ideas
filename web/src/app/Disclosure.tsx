import { createContext, useContext, type ReactNode } from "react";

const Selection = createContext("");

export function DisclosureScope({ selection, children }: { selection: string; children: ReactNode }) {
  return <Selection.Provider value={selection}>{children}</Selection.Provider>;
}

interface Props {
  label: string;
  children: ReactNode;
  className?: string;
  "data-testid"?: string;
}

/** Native, independent disclosure rows. Nest Disclosure children for one extra level. */
export function Disclosure({ label, children, className, "data-testid": testId }: Props) {
  const selection = useContext(Selection);
  return (
    <details key={selection} className={className ? `disclosure ${className}` : "disclosure"} data-testid={testId}>
      <summary>{label}</summary>
      <div className="disclosure-content">{children}</div>
    </details>
  );
}
