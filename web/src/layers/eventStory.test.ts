import { forecastModelsForEvent, sharedResponseEvents } from "./eventStory";
import type { HindcastCases } from "./hindcast";

const event = (event_id: string, start: string, end: string) => ({ event_id, start, end });

test("joins all overlapping UTC days in catalog order, excluding the focus event", () => {
  const focus = event("focus", "2023-07-02T15:00:00Z", "2023-07-04T00:00:00Z");
  const catalog = [
    event("before", "2023-07-01T01:00:00Z", "2023-07-02T00:00:00Z"),
    event("first", "2023-07-02T01:00:00Z", "2023-07-02T02:00:00Z"),
    focus,
    event("last", "2023-07-05T23:00:00Z", "2023-07-06T00:00:00Z"),
    event("after", "2023-07-06T00:00:00Z", "2023-07-07T00:00:00Z"),
    event("spans", "2023-07-01T01:00:00Z", "2023-07-02T00:00:00.000000001Z"),
    event("offset", "2023-07-01T23:00:00-03:00", "2023-07-02T01:00:00-03:00"),
  ];
  expect(sharedResponseEvents(focus, catalog, 2).map((e) => e.event_id))
    .toEqual(["first", "last", "spans", "offset"]);
  expect(sharedResponseEvents(focus, [focus], 2)).toEqual([]);
});

test("joins the June 2023 storms around the peak on June 26", () => {
  const catalog = [
    event("AR-2023-005", "2023-06-07T18:00Z", "2023-06-09T06:00Z"),
    event("AR-2023-006", "2023-06-22T00:00Z", "2023-06-22T12:00Z"),
    event("AR-2023-007", "2023-06-22T18:00Z", "2023-06-23T00:00Z"),
    event("AR-2023-008", "2023-06-23T06:00Z", "2023-06-25T12:00Z"),
  ] as const;
  const peaks = ["2023-06-26", "2023-06-26"];
  expect(sharedResponseEvents(catalog[3], catalog, 10, peaks).map((e) => e.event_id))
    .toEqual(["AR-2023-006", "AR-2023-007"]);
  expect(sharedResponseEvents(catalog[2], catalog, 10, peaks).map((e) => e.event_id))
    .toEqual(["AR-2023-006", "AR-2023-008"]);
  expect(sharedResponseEvents(catalog[1], catalog, 10, peaks).map((e) => e.event_id))
    .toEqual(["AR-2023-007", "AR-2023-008"]);
});

test.each([
  ["2023-07-09", []],
  ["2023-07-10", ["other"]],
  ["2023-07-22", ["other"]],
  ["2023-07-23", []],
] as const)("checks the inclusive peak-window edges for %s", (peak, expected) => {
  // Keep the catalog dates disjoint from the selected window to isolate the peak condition.
  const focus = event("focus", "2023-07-20T00:00:00Z", "2023-07-21T00:00:00Z");
  const other = event("other", "2023-07-10T02:00:00Z", "2023-07-14T00:00:00Z");
  expect(sharedResponseEvents(focus, [other], 9, [peak]).map((e) => e.event_id)).toEqual(expected);
});

test("uses any station peak and lists an event satisfying both conditions once", () => {
  const focus = event("focus", "2023-07-12T12:00:00Z", "2023-07-13T00:00:00Z");
  const catalog = [
    event("early", "2023-07-06T03:00:00Z", "2023-07-10T00:00:00Z"),
    focus,
    event("overlap", "2023-07-13T12:00:00Z", "2023-07-14T00:00:00Z"),
  ];
  expect(sharedResponseEvents(focus, catalog, 4, ["2023-07-15", "2023-07-13"]).map((e) => e.event_id))
    .toEqual(["early", "overlap"]);
  expect(sharedResponseEvents(focus, catalog, 4, ["2023-07-15"]).map((e) => e.event_id))
    .toEqual(["overlap"]);
});

test("selects only models with the event and returns each model's own record", () => {
  const first = { event_id: "storm", date: "2023-07-02", obs_mm: 20, mean: [8], min: [6], max: [10] };
  const second = { ...first, mean: [9] };
  const model = { label: "Model", source: "Source", license: "CC0", period: "2023", n_members: 1 };
  const cases: Pick<HindcastCases, "models"> = {
    models: {
      other: { ...model, events: [{ ...first, event_id: "other" }] },
      first: { ...model, events: [first] },
      second: { ...model, events: [second, { ...first, event_id: "other" }] },
    },
  };
  expect(forecastModelsForEvent(cases, "storm")).toEqual([
    { id: "first", model: cases.models.first, event: first },
    { id: "second", model: cases.models.second, event: second },
  ]);
  expect(forecastModelsForEvent(cases, "absent")).toEqual([]);
});
