import { useRef, useState } from "react";
import type { TourStep, TourStepId } from "./tourSteps";

const SEEN = "tour-seen";

interface Session {
  id: TourStepId;
  direction: -1 | 1;
  omitted: readonly TourStepId[];
}

export function useTour(published: readonly TourStep[]) {
  const [session, setSession] = useState<Session | null>(null);
  const attempted = useRef(false);
  const steps = published.filter(({ id }) => !session?.omitted.includes(id));
  const index = session ? steps.findIndex(({ id }) => id === session.id) : -1;

  const shouldOpenAutomatically = () => {
    if (attempted.current) return false;
    attempted.current = true;
    try {
      return localStorage.getItem(SEEN) === null;
    } catch {
      return false;
    }
  };

  const open = () => {
    attempted.current = true;
    setSession({ id: "intro", direction: 1, omitted: [] });
  };

  const close = () => {
    setSession(null);
    try {
      localStorage.setItem(SEEN, "1");
    } catch {
      // The tour still closes when storage is blocked.
    }
  };

  const go = (id: TourStepId, direction: -1 | 1 = 1) => {
    setSession((current) => (current ? { ...current, id, direction } : current));
  };

  const omit = (omitted: readonly TourStepId[]) => {
    if (!session) return;
    const excluded = [...session.omitted, ...omitted];
    const position = published.findIndex(({ id }) => id === session.id);
    const following = published.slice(position + 1);
    const preceding = published.slice(0, position).reverse();
    const neighbors = session.direction === 1 ? [...following, ...preceding] : [...preceding, ...following];
    const next = neighbors.find(({ id }) => !excluded.includes(id));
    if (next) setSession((current) => current === session ? { ...session, id: next.id, omitted: excluded } : current);
    return next;
  };

  return { step: steps[index], steps, index, shouldOpenAutomatically, open, close, go, omit };
}
