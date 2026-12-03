import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { es } from "../../i18n/es";
import type { TourStep, TourStepId } from "./tourSteps";
import "./tour.css";

interface Props {
  app: RefObject<HTMLDivElement>;
  step: TourStep;
  steps: readonly TourStep[];
  index: number;
  ready: boolean;
  hasBasemap: boolean;
  onGo: (id: TourStepId, direction?: -1 | 1) => void;
  onClose: () => void;
}

type Edges = { top: number; right: number; bottom: number; left: number };
const GAP = 12;
const MOBILE = 800;

function clippedBox(target: HTMLElement, bounds: Edges, shell: HTMLElement, narrow: boolean): Edges {
  const rect = target.getBoundingClientRect();
  const box: Edges = {
    top: Math.max(rect.top, bounds.top),
    right: Math.min(rect.right, bounds.right),
    bottom: Math.min(rect.bottom, bounds.bottom),
    left: Math.max(rect.left, bounds.left),
  };
  if (!narrow && target.matches(".shell-canvas")) {
    // The canvas extends under the desktop overlays. Highlight the usable map above and beside them.
    const side = shell.querySelector(".shell-panels")?.getBoundingClientRect();
    const timeline = shell.querySelector(".timeline-slot")?.getBoundingClientRect();
    if (side?.width) box.right = Math.min(box.right, side.left);
    if (timeline?.height) box.bottom = Math.min(box.bottom, timeline.top);
  }
  const panels = target.closest(".shell-panels");
  if (panels && getComputedStyle(panels).overflowY === "auto") {
    const clip = panels.getBoundingClientRect();
    box.top = Math.max(box.top, clip.top + panels.clientTop);
    box.bottom = Math.min(box.bottom, clip.top + panels.clientTop + panels.clientHeight);
  }
  return box;
}

function position(card: DOMRect, bounds: Edges, target: Edges | null, narrow: boolean, intro: boolean) {
  const clampX = (x: number) => Math.max(GAP, Math.min(bounds.right - card.width - GAP, x));
  const clampY = (y: number) => Math.max(GAP, Math.min(bounds.bottom - card.height - GAP, y));
  const centerX = clampX((bounds.right - card.width) / 2);
  const centerY = clampY((bounds.bottom - card.height) / 2);
  const bottomY = clampY(bounds.bottom - card.height - GAP);
  if (narrow) return { x: centerX, y: bottomY };
  if (!target) return { x: centerX, y: intro ? centerY : bottomY };

  const x = clampX((target.left + target.right - card.width) / 2);
  const y = clampY((target.top + target.bottom - card.height) / 2);
  if (target.bottom + GAP + card.height <= bounds.bottom - GAP) return { x, y: target.bottom + GAP };
  if (target.top - GAP - card.height >= GAP) return { x, y: target.top - GAP - card.height };
  if (target.left - GAP - card.width >= GAP) return { x: target.left - GAP - card.width, y };
  if (target.right + GAP + card.width <= bounds.right - GAP) return { x: target.right + GAP, y };
  return { x: centerX, y: bottomY };
}

function useSpotlight(
  app: RefObject<HTMLDivElement>,
  card: RefObject<HTMLElement>,
  outline: RefObject<HTMLDivElement>,
  stepId: TourStepId,
  targetId: string | undefined,
) {
  useLayoutEffect(() => {
    const shell = app.current;
    const dialog = card.current;
    const ring = outline.current;
    if (!shell || !dialog || !ring) return;

    let frame = 0;
    let previousTarget: HTMLElement | null = null;
    let previousWidth = 0;
    let previousHeight = 0;
    let previousCardHeight = 0;
    let previousGeometry = "";

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);

    const measure = () => {
      frame = 0;
      const width = document.documentElement.clientWidth;
      const height = window.innerHeight;
      const bounds = { left: 0, top: 0, right: width, bottom: height };
      const narrow = window.innerWidth <= MOBILE;
      const cardBox = dialog.getBoundingClientRect();
      const target = targetId ? shell.querySelector<HTMLElement>(`[data-testid="${targetId}"]`) : null;
      if (narrow && previousCardHeight !== cardBox.height) {
        shell.style.setProperty("--tour-card-height", `${cardBox.height + GAP * 2}px`);
        previousCardHeight = cardBox.height;
      }
      if (target && (target !== previousTarget || width !== previousWidth || height !== previousHeight)) {
        if (narrow) {
          const area = target.getBoundingClientRect();
          if (area.top < 0 || area.bottom > height - cardBox.height - GAP * 2) {
            target.scrollIntoView?.({ block: "start", inline: "nearest", behavior: "instant" });
          }
        } else {
          const panels = target.closest(".shell-panels");
          if (panels) {
            const container = panels.getBoundingClientRect();
            const area = target.getBoundingClientRect();
            if (area.top < container.top || area.bottom > container.bottom) {
              panels.scrollTop += area.top - container.top - panels.clientTop;
            }
          }
        }
      }
      if (target !== previousTarget) {
        if (previousTarget) resize?.unobserve(previousTarget);
        if (target) resize?.observe(target);
      }
      previousTarget = target;
      previousWidth = width;
      previousHeight = height;

      const box = target ? clippedBox(target, bounds, shell, narrow) : null;
      const visible = box && box.right > box.left && box.bottom > box.top ? box : null;
      const { x, y } = position(cardBox, bounds, visible, narrow, stepId === "intro");
      if (visible && visible.left < x + cardBox.width && visible.right > x &&
          visible.top < y + cardBox.height && visible.bottom > y - GAP) {
        visible.bottom = Math.min(visible.bottom, y - GAP);
      }
      const hole = visible && visible.bottom > visible.top ? visible : null;
      const geometry = JSON.stringify([x, y, hole]);
      if (geometry !== previousGeometry) {
        dialog.style.left = `${x}px`;
        dialog.style.top = `${y}px`;
        ring.hidden = !hole;
        if (hole) {
          ring.style.left = `${hole.left}px`;
          ring.style.top = `${hole.top}px`;
          ring.style.width = `${hole.right - hole.left}px`;
          ring.style.height = `${hole.bottom - hole.top}px`;
        }
        previousGeometry = geometry;
      }
    };

    // The card can resize and the target can move inside the panel column or mount after data loads.
    resize?.observe(dialog);
    resize?.observe(shell);
    const mutations = new MutationObserver(schedule);
    mutations.observe(shell, {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: ["class", "hidden", "style"],
    });
    document.fonts?.addEventListener("loadingdone", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    measure();

    return () => {
      cancelAnimationFrame(frame);
      resize?.disconnect();
      mutations.disconnect();
      document.fonts?.removeEventListener("loadingdone", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, [app, card, outline, stepId, targetId]);
}

export function Tour({ app, step, steps, index, ready, hasBasemap, onGo, onClose }: Props) {
  const card = useRef<HTMLElement>(null);
  const outline = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [showSections, setShowSections] = useState(false);
  const copy = es.tour.steps[step.id];
  const intro = step.id === "intro";
  const previous = steps[index - 1];
  const next = steps[index + 1];
  const go = (id: TourStepId, direction?: -1 | 1) => {
    setShowSections(false);
    onGo(id, direction);
  };

  useLayoutEffect(() => {
    const shell = app.current;
    if (!shell) return;
    const panels = shell.querySelector(".shell-panels");
    const panelScroll = panels?.scrollTop ?? 0;
    const { scrollX, scrollY } = window;
    shell.setAttribute("inert", "");
    return () => {
      shell.removeAttribute("inert");
      shell.style.removeProperty("--tour-card-height");
      if (panels) panels.scrollTop = panelScroll;
      if (window.scrollX !== scrollX || window.scrollY !== scrollY) window.scrollTo({ left: scrollX, top: scrollY, behavior: "instant" });
      shell.querySelector<HTMLElement>('[data-testid="tour-toggle"]')?.focus({ preventScroll: true });
    };
  }, [app]);

  useSpotlight(app, card, outline, step.id, ready ? step.target : undefined);

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [step.id]);

  useLayoutEffect(() => {
    const focusInside = (event: FocusEvent) => {
      if (app.current?.hasAttribute("inert") && !card.current?.contains(event.target as Node)) {
        heading.current?.focus({ preventScroll: true });
      }
    };
    const onKey = (event: KeyboardEvent) => {
      switch (event.key) {
        case "Escape":
          event.preventDefault();
          event.stopPropagation();
          onClose();
          return;
        case "ArrowLeft":
        case "ArrowRight": {
          event.preventDefault();
          const step = event.key === "ArrowLeft" ? previous : next;
          if (step) go(step.id, event.key === "ArrowLeft" ? -1 : 1);
          return;
        }
        case "Tab": {
          const buttons = Array.from(card.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
          const active = document.activeElement as HTMLButtonElement | null;
          if (active && buttons.includes(active) && active !== buttons[event.shiftKey ? 0 : buttons.length - 1]) return;
          event.preventDefault();
          buttons[event.shiftKey ? buttons.length - 1 : 0]?.focus();
        }
      }
    };
    document.addEventListener("focusin", focusInside);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("focusin", focusInside);
      window.removeEventListener("keydown", onKey, true);
    };
  });

  return createPortal(
    <div className="tour-overlay">
      <div className="tour-spotlight" ref={outline} aria-hidden="true" hidden data-testid="tour-outline" />
      <section className="tour-card" ref={card} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-description">
        <div className="tour-header">
          <span>{es.tour.progress(index + 1, steps.length)}</span>
          <button type="button" aria-expanded={showSections} aria-controls="tour-sections" onClick={() => setShowSections((open) => !open)}>
            {es.tour.sections}
          </button>
        </div>
        {showSections && (
          <ul className="tour-sections" id="tour-sections">
            {steps.map(({ id }) => (
              <li key={id}>
                <button type="button" aria-current={id === step.id ? "step" : undefined} onClick={() => {
                  go(id);
                  heading.current?.focus({ preventScroll: true });
                }}>
                  {es.tour.steps[id].title}
                </button>
              </li>
            ))}
          </ul>
        )}
        <h2 id="tour-title" tabIndex={-1} ref={heading}>{copy.title}</h2>
        <p id="tour-description">{step.id === "background" && !hasBasemap ? es.tour.reliefOnly : copy.text}</p>
        <div className="tour-actions">
          {!intro && previous && <button type="button" onClick={() => go(previous.id, -1)}>{es.tour.back}</button>}
          {(intro || next) && <button type="button" onClick={onClose}>{intro ? es.tour.dismiss : es.tour.close}</button>}
          <button className="tour-primary" type="button" onClick={next ? () => go(next.id) : onClose}>
            {intro ? es.tour.start : next ? es.tour.next : es.tour.close}
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
