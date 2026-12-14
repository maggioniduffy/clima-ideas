import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode, type ReactNode } from "react";
import { vi } from "vitest";
import { useHindcast } from "./useHindcast";

const layer = {
  id: "hindcast-verification", title: "Forecast", kind: "series" as const, source: "Source",
  period: "2023", license: "CC0", updated_at: "2026-01-01T00:00:00Z",
  files: ["cases.json", "skill.json"],
};
const analogsLayer = { ...layer, id: "hindcast-analogs", files: ["analogs.json"] };
const cases = { models: {} };
const ok = (data: object) => ({ ok: true, json: async () => data });
const failed = { ok: false, status: 500 };
const strict = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;

afterEach(() => vi.unstubAllGlobals());

test("loads cases only on demand and shares the in-flight request with the hindcast layer", async () => {
  let resolveCases!: (value: ReturnType<typeof ok>) => void;
  const pending = new Promise<ReturnType<typeof ok>>((resolve) => { resolveCases = resolve; });
  const fetcher = vi.fn((url: string) => url.endsWith("cases.json") ? pending : Promise.resolve(failed));
  vi.stubGlobal("fetch", fetcher);
  const { result, rerender } = renderHook(
    ({ active, story }) => useHindcast(layer, analogsLayer, active, story),
    { initialProps: { active: false, story: false }, wrapper: strict },
  );
  expect(result.current.casesStatus).toBe("none");
  expect(fetcher).not.toHaveBeenCalled();
  rerender({ active: false, story: true });
  expect(result.current.casesStatus).toBe("loading");
  expect(fetcher).toHaveBeenCalledTimes(1);
  rerender({ active: true, story: true });
  await waitFor(() => expect(result.current.status).toBe("error"));
  await act(async () => resolveCases(ok(cases)));
  expect(result.current.casesStatus).toBe("ready");
  expect(result.current.cases).toEqual(cases);
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith("cases.json"))).toHaveLength(1);
});

test("reopening the story and reactivating the verification panel retry their failed requests", async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(failed)
    .mockResolvedValueOnce(ok(cases))
    .mockResolvedValueOnce(failed)
    .mockResolvedValueOnce(failed)
    .mockResolvedValueOnce(ok({ models: {} }))
    .mockResolvedValueOnce(failed);
  vi.stubGlobal("fetch", fetcher);
  const { result, rerender } = renderHook(
    ({ active, story }) => useHindcast(layer, analogsLayer, active, story),
    { initialProps: { active: false, story: true }, wrapper: strict },
  );
  await waitFor(() => expect(result.current.casesStatus).toBe("error"));
  rerender({ active: false, story: false });
  rerender({ active: false, story: true });
  await waitFor(() => expect(result.current.casesStatus).toBe("ready"));
  rerender({ active: true, story: true });
  await waitFor(() => expect(result.current.status).toBe("error"));
  rerender({ active: false, story: true });
  rerender({ active: true, story: true });
  await waitFor(() => expect(result.current.status).toBe("ready"));
  expect(result.current.analogs).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(6);
});

test("missing skill or analogs metadata does not prevent story cases", async () => {
  const fetcher = vi.fn().mockResolvedValue(ok(cases));
  vi.stubGlobal("fetch", fetcher);
  const { result } = renderHook(() => useHindcast({ ...layer, files: ["cases.json"] }, undefined, true, true));
  await waitFor(() => expect(result.current.casesStatus).toBe("ready"));
  expect(result.current.status).toBe("idle");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
