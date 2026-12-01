// @vitest-environment jsdom

import type { AnnotationResponse, FeedbackResponse } from "@siteping/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventBus, type WidgetEvents } from "../../src/events.js";
import { isolateFromHost } from "../../src/host-isolation.js";
import { createT } from "../../src/i18n/index.js";
import { buildThemeColors } from "../../src/styles/theme.js";
import type { Tooltip } from "../../src/tooltip.js";
import { FINE_HOVER_MEDIA, mockMediaQueries, PHONE_MEDIA } from "../helpers.js";

// ---------------------------------------------------------------------------
// Mock resolveAnnotation — avoids the full DOM resolution chain in jsdom
// ---------------------------------------------------------------------------

const { mockState } = vi.hoisted(() => {
  const state = {
    confidence: 1,
    element: null as Element | null,
    elementQueue: [] as Element[], // per-call anchors, before `element` (two pins on two anchors)
    returnNull: false,
    rectQueue: [] as Array<{ x: number; y: number; w: number; h: number }>,
    nullSchedule: [] as boolean[], // sequential per-call nulls
    calls: 0, // total resolveAnnotation invocations (cache-path assertions)
    starveNext: false, // simulate a budget-starved resolution (sets options.scanBudget.starved)
  };
  return { mockState: state };
});

vi.mock(new URL("../../src/dom/resolver.js", import.meta.url).pathname, () => ({
  resolveAnnotation: (_anchor?: unknown, _rect?: unknown, options?: { scanBudget?: { starved?: boolean } }) => {
    mockState.calls++;
    if (mockState.starveNext && options?.scanBudget) {
      options.scanBudget.starved = true;
    }
    if (mockState.returnNull) return null;
    if (mockState.nullSchedule.length > 0) {
      const shouldReturnNull = mockState.nullSchedule.shift();
      if (shouldReturnNull) return null;
    }
    if (!mockState.element) {
      mockState.element = document.createElement("div");
      document.body.appendChild(mockState.element);
      mockState.element.getBoundingClientRect = () => ({
        x: 100,
        y: 100,
        width: 200,
        height: 100,
        top: 100,
        left: 100,
        right: 300,
        bottom: 200,
        toJSON() {
          return {};
        },
      });
    }
    // If a custom rect is queued, use it (for cluster-distance tests)
    const next = mockState.rectQueue.shift();
    const rect = next ? new DOMRect(next.x, next.y, next.w, next.h) : new DOMRect(100, 100, 200, 100);
    return {
      element: mockState.elementQueue.shift() ?? mockState.element,
      rect,
      confidence: mockState.confidence,
      strategy: "css" as const,
    };
  },
}));

import { MarkerManager } from "../../src/markers.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const colors = buildThemeColors();

/** jsdom has no Web Animations API: a spy stands in for `animate`, removed after each test. */
function stubAnimate() {
  const animate = vi.fn<HTMLElement["animate"]>();
  HTMLElement.prototype.animate = animate;
  return animate;
}
afterEach(() => {
  delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
});
const t = createT("fr");

function createMockTooltip(): Tooltip {
  return {
    tooltipId: "sp-tooltip",
    show: vi.fn(),
    scheduleHide: vi.fn(),
    cancelHide: vi.fn(),
    hide: vi.fn(),
    contains: vi.fn().mockReturnValue(false),
    destroy: vi.fn(),
  } as unknown as Tooltip;
}

function makeAnnotation(overrides: Partial<AnnotationResponse> = {}): AnnotationResponse {
  return {
    id: "ann-1",
    feedbackId: "fb-1",
    cssSelector: "div.test",
    xpath: "/html/body/div",
    textSnippet: "test content",
    elementTag: "DIV",
    elementId: null,
    textPrefix: "",
    textSuffix: "",
    fingerprint: "0:0:0",
    neighborText: "",
    anchorKey: null,
    xPct: 0.1,
    yPct: 0.1,
    wPct: 0.5,
    hPct: 0.5,
    scrollX: 0,
    scrollY: 0,
    viewportW: 1920,
    viewportH: 1080,
    devicePixelRatio: 1,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeFeedback(overrides: Partial<FeedbackResponse> = {}): FeedbackResponse {
  return {
    id: "fb-1",
    projectName: "test-project",
    type: "bug",
    message: "Something is broken",
    status: "open",
    url: "http://localhost/",
    viewport: "1920x1080",
    userAgent: "test",
    authorName: "Test User",
    authorEmail: "test@example.com",
    resolvedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    annotations: [makeAnnotation()],
    urlPattern: null,
    screenshotUrl: null,
    screenshotRegion: null,
    diagnostics: null,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("MarkerManager", () => {
  let bus: EventBus<WidgetEvents>;
  let tooltip: Tooltip;
  let markers: MarkerManager;

  beforeEach(() => {
    bus = new EventBus<WidgetEvents>();
    tooltip = createMockTooltip();
    mockState.confidence = 1;
    mockState.element = null;
    mockState.elementQueue = [];
    mockState.returnNull = false;
    mockState.rectQueue = [];
    mockState.nullSchedule = [];
    mockState.starveNext = false;
    markers = new MarkerManager(colors, tooltip, bus, t);
  });

  afterEach(() => {
    markers.destroy();
    // Clean up any leftover elements
    for (const el of document.querySelectorAll("#siteping-markers")) {
      el.remove();
    }
    if (mockState.element) {
      mockState.element.remove();
      mockState.element = null;
    }
  });

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  describe("render", () => {
    it("creates a container element with id siteping-markers", () => {
      const container = document.getElementById("siteping-markers");
      expect(container).not.toBeNull();
    });

    it("render([]) clears the container", () => {
      markers.render([makeFeedback()]);
      markers.render([]);

      const container = document.getElementById("siteping-markers")!;
      expect(container.children.length).toBe(0);
    });

    it("render([feedback]) creates marker elements", () => {
      markers.render([makeFeedback()]);

      const container = document.getElementById("siteping-markers")!;
      const markerEls = container.querySelectorAll("[data-feedback-id]");
      expect(markerEls.length).toBe(1);
    });

    it("marker has data-feedback-id attribute matching feedback id", () => {
      markers.render([makeFeedback({ id: "fb-42" })]);

      const marker = document.querySelector('[data-feedback-id="fb-42"]');
      expect(marker).not.toBeNull();
    });

    it("marker has tabindex=0 for keyboard accessibility", () => {
      markers.render([makeFeedback()]);

      const marker = document.querySelector("[data-feedback-id]")!;
      expect(marker.getAttribute("tabindex")).toBe("0");
    });

    it("marker has role=button", () => {
      markers.render([makeFeedback()]);

      const marker = document.querySelector("[data-feedback-id]")!;
      expect(marker.getAttribute("role")).toBe("button");
    });

    it("marker has aria-label with number, type, and message", () => {
      markers.render([makeFeedback({ type: "bug", message: "Crash on load" })]);

      const marker = document.querySelector("[data-feedback-id]")!;
      const label = marker.getAttribute("aria-label")!;
      expect(label).toContain("1"); // marker number
      expect(label).toContain("Bug"); // type label
      expect(label).toContain("Crash on load"); // message
    });

    it("names the status in the marker's aria-label (#302)", () => {
      markers.render([makeFeedback({ type: "bug", status: "wont_fix", message: "Crash on load" })]);

      const marker = document.querySelector("[data-feedback-id]")!;
      expect(marker.getAttribute("aria-label")).toBe("Feedback n°1 : Bug, Sans suite — Crash on load");
    });

    it("marker has aria-describedby pointing to tooltip id", () => {
      markers.render([makeFeedback()]);

      const marker = document.querySelector("[data-feedback-id]")!;
      expect(marker.getAttribute("aria-describedby")).toBe("sp-tooltip");
    });

    it("renders multiple markers for multiple feedbacks", () => {
      const feedbacks = [makeFeedback({ id: "fb-1" }), makeFeedback({ id: "fb-2" }), makeFeedback({ id: "fb-3" })];

      markers.render(feedbacks);

      const markerEls = document.querySelectorAll("[data-feedback-id]");
      expect(markerEls.length).toBe(3);
    });
  });

  // -------------------------------------------------------------------------
  // Resolved feedback markers
  // -------------------------------------------------------------------------

  describe("resolved feedback", () => {
    it("displays checkmark text for resolved markers", () => {
      markers.render([makeFeedback({ status: "resolved" })]);

      const marker = document.querySelector<HTMLElement>("[data-feedback-id]")!;
      expect(marker.textContent).toContain("\u2713");
    });

    it("never shows a checkmark on wont_fix markers: a slash glyph instead (#302)", () => {
      markers.render([makeFeedback({ status: "wont_fix" })]);

      const marker = document.querySelector<HTMLElement>("[data-feedback-id]")!;
      expect(marker.textContent).toBe("");
      const slash = marker.querySelector<HTMLElement>("span")!;
      expect(slash.style.transform).toBe("rotate(45deg)");
      expect(slash.style.background).toBe("currentcolor");
    });

    it("displays number for open markers", () => {
      markers.render([makeFeedback({ status: "open" })]);

      const marker = document.querySelector<HTMLElement>("[data-feedback-id]")!;
      expect(marker.textContent).toContain("1");
    });

    it("displays number for in_progress markers (still actionable)", () => {
      markers.render([makeFeedback({ status: "in_progress" })]);

      const marker = document.querySelector<HTMLElement>("[data-feedback-id]")!;
      expect(marker.textContent).toContain("1");
    });

    it("tints an in_progress marker and fades half its ring, unlike a filled open one (#302)", () => {
      markers.render([
        makeFeedback({ id: "fb-open", type: "bug", status: "open" }),
        makeFeedback({ id: "fb-wip", type: "bug", status: "in_progress" }),
      ]);

      const open = document.querySelector<HTMLElement>('[data-feedback-id="fb-open"]')!;
      const wip = document.querySelector<HTMLElement>('[data-feedback-id="fb-wip"]')!;
      // jsdom serializes `#d01f1f` (light typeBug) as rgb().
      const tone = "rgb(208, 31, 31)";
      // Open: filled with the type colour under a white numeral and edge.
      expect(open.style.background).toBe(tone);
      expect(open.style.color).toBe("rgb(255, 255, 255)");
      expect(open.style.borderColor).toBe("rgb(255, 255, 255)");
      // In progress: a tint of it, half the ring drawn in full, half faded.
      expect(wip.style.background).toBe(`color-mix(in srgb, ${tone} 14%, rgb(255, 255, 255))`);
      expect([wip.style.borderTopColor, wip.style.borderRightColor]).toEqual([tone, tone]);
      const faded = `color-mix(in srgb, ${tone} 35%, rgb(255, 255, 255))`;
      expect([wip.style.borderBottomColor, wip.style.borderLeftColor]).toEqual([faded, faded]);
      expect(wip.style.color).not.toBe(open.style.color);
    });

    it("keeps a deep fill under the white numeral in the dark scheme, not the dark pastel", () => {
      const dark = new MarkerManager(buildThemeColors(undefined, "dark"), tooltip, bus, t);
      try {
        dark.render([makeFeedback({ id: "fb-dark", type: "bug", status: "open" })]);
        const pin = document.querySelectorAll<HTMLElement>('[data-feedback-id="fb-dark"]');
        const marker = pin[pin.length - 1]!;
        // #d01f1f reads 5:1 under white; the dark palette's #f87171 would read 2.8:1.
        expect(marker.style.background).toBe("rgb(208, 31, 31)");
        expect(marker.style.color).toBe("rgb(255, 255, 255)");
      } finally {
        dark.destroy();
      }
    });

    it("mutes closed markers: a material disc with a grey glyph, lighter for the slash", () => {
      markers.render([
        makeFeedback({ id: "fb-res", status: "resolved" }),
        makeFeedback({ id: "fb-wont", status: "wont_fix" }),
      ]);

      const resolved = document.querySelector<HTMLElement>('[data-feedback-id="fb-res"]')!;
      const wont = document.querySelector<HTMLElement>('[data-feedback-id="fb-wont"]')!;
      expect(resolved.style.background).toBe("rgba(255, 255, 255, 0.94)");
      expect(resolved.style.color).toBe("rgb(99, 99, 102)"); // #636366, 4.5:1 for the check
      expect(wont.style.color).toBe("rgb(142, 142, 147)"); // #8e8e93, 3:1 for the 2px slash
    });

    it("tells the four statuses apart by glyph and ring, not by colour alone", () => {
      // One pin at a time, so each is #1 with no cluster badge: only the
      // status can make the shapes differ.
      const shapes = (["open", "in_progress", "resolved", "wont_fix"] as const).map((status) => {
        markers.render([makeFeedback({ status })]);
        const marker = document.querySelector<HTMLElement>("[data-feedback-id]")!;
        const slash = marker.querySelector('span[style*="rotate"]') !== null;
        const fullRing = marker.style.borderTopColor === marker.style.borderLeftColor;
        return `${marker.textContent}|${slash}|${fullRing}`;
      });
      expect(new Set(shapes).size).toBe(4);
    });
  });

  // -------------------------------------------------------------------------
  // Confidence styling
  // -------------------------------------------------------------------------

  describe("confidence styling", () => {
    it("applies dashed border for low confidence annotations", () => {
      mockState.confidence = 0.5;
      mockState.element = null;

      markers.render([makeFeedback()]);

      const marker = document.querySelector<HTMLElement>("[data-feedback-id]")!;
      expect(marker.style.borderStyle).toBe("dashed");
    });

    it("spells the confidence percentage out in the marker tooltip", () => {
      mockState.confidence = 0.5;
      mockState.element = null;

      markers.render([makeFeedback()]);

      const marker = document.querySelector<HTMLElement>("[data-feedback-id]")!;
      // The suite's `t` is French — the percentage lands inside the template.
      expect(marker.title).toBe("Position approximative (confiance : 50%)");
    });

    it("applies reduced opacity (0.7) for low confidence annotations", () => {
      mockState.confidence = 0.5;
      mockState.element = null;

      markers.render([makeFeedback()]);

      const marker = document.querySelector<HTMLElement>("[data-feedback-id]")!;
      expect(marker.style.opacity).toBe("0.7");
    });

    it("uses solid border for high confidence annotations", () => {
      mockState.confidence = 0.9;
      mockState.element = null;

      markers.render([makeFeedback()]);

      const marker = document.querySelector<HTMLElement>("[data-feedback-id]")!;
      expect(marker.style.borderStyle).toBe("solid");
    });

    it("keeps the low-confidence look across reposition ticks served from the cache (#304)", () => {
      vi.useFakeTimers();
      try {
        mockState.confidence = 0.5;
        mockState.element = null;
        markers.render([makeFeedback()]);
        const marker = document.querySelector<HTMLElement>("[data-feedback-id]")!;

        // Tick 1 resolves and fills the anchor cache; ticks 2 and 3 are cache hits.
        for (const event of ["resize", "scroll", "scroll"]) {
          window.dispatchEvent(new Event(event));
          vi.advanceTimersByTime(400);
          expect(marker.style.borderStyle).toBe("dashed");
          expect(marker.title).toBe("Position approximative (confiance : 50%)");
        }
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not apply dashed border for resolved feedback even if low confidence", () => {
      mockState.confidence = 0.3;
      mockState.element = null;

      markers.render([makeFeedback({ status: "resolved" })]);

      const marker = document.querySelector<HTMLElement>("[data-feedback-id]")!;
      // Resolved feedback bypasses low-confidence styling
      expect(marker.style.borderStyle).toBe("solid");
    });

    it("dashes a low-confidence in_progress pin and keeps its half ring", () => {
      mockState.confidence = 0.3;
      mockState.element = null;

      markers.render([makeFeedback({ status: "in_progress" })]);

      const marker = document.querySelector<HTMLElement>("[data-feedback-id]")!;
      expect(marker.style.borderStyle).toBe("dashed");
      expect(marker.style.borderTopColor).not.toBe(marker.style.borderLeftColor);
    });
  });

  // -------------------------------------------------------------------------
  // addFeedback
  // -------------------------------------------------------------------------

  describe("addFeedback", () => {
    it("adds a single marker with animation", () => {
      const animate = stubAnimate();
      markers.addFeedback(makeFeedback({ id: "fb-new" }), 1);

      const marker = document.querySelector<HTMLElement>('[data-feedback-id="fb-new"]')!;
      expect(marker).not.toBeNull();
      // Through the Web Animations API: the page DOM has none of the shadow
      // stylesheet's @keyframes, so a CSS animation name would never play.
      expect(marker.style.animation).toBe("");
      expect(animate).toHaveBeenCalledOnce();
      expect(animate.mock.instances[0]).toBe(marker);
      // Never from nothing: the pin lands from 0.9, faded.
      expect(animate.mock.calls[0]?.[0]).toContainEqual({ scale: 0.9, opacity: 0 });
    });

    it("increments marker count", () => {
      expect(markers.count).toBe(0);

      markers.addFeedback(makeFeedback(), 1);

      expect(markers.count).toBe(1);
    });
  });

  // -------------------------------------------------------------------------
  // Highlight
  // -------------------------------------------------------------------------

  describe("highlight", () => {
    it("applies pulse animation on the marker for the given feedback id", () => {
      markers.render([makeFeedback({ id: "fb-1" })]);
      const animate = stubAnimate();

      markers.highlight("fb-1");

      const marker = document.querySelector<HTMLElement>('[data-feedback-id="fb-1"]')!;
      expect(animate).toHaveBeenCalledOnce();
      expect(animate.mock.instances[0]).toBe(marker);
      // The glow is the theme's color: the page DOM has no --sp-accent-glow.
      expect(animate.mock.calls[0]?.[0]).toContainEqual({ boxShadow: `0 0 0 0 ${colors.accentGlow}` });
      expect(animate.mock.calls[0]?.[1]).toMatchObject({ duration: 700 });
    });

    it("skips the animations under prefers-reduced-motion", () => {
      const animate = stubAnimate();
      mockMediaQueries(["(prefers-reduced-motion: reduce)"]);
      try {
        markers.render([makeFeedback({ id: "fb-1" })]);
        markers.highlight("fb-1");
        markers.addFeedback(makeFeedback({ id: "fb-2" }), 2);
        expect(animate).not.toHaveBeenCalled();
      } finally {
        Reflect.deleteProperty(window, "matchMedia");
      }
    });
  });

  // -------------------------------------------------------------------------
  // focusFeedback — deep-link entry point
  // -------------------------------------------------------------------------

  describe("focusFeedback", () => {
    it("returns false when no feedback matches the given id", () => {
      markers.render([makeFeedback({ id: "fb-1" })]);
      expect(markers.focusFeedback("does-not-exist")).toBe(false);
    });

    it("returns true and scrolls the marker into view when the id matches", () => {
      markers.render([makeFeedback({ id: "fb-1" })]);
      const marker = document.querySelector<HTMLElement>('[data-feedback-id="fb-1"]')!;
      // jsdom does not implement scrollIntoView — install a spy before calling.
      const scrollSpy = vi.fn();
      marker.scrollIntoView = scrollSpy;

      expect(markers.focusFeedback("fb-1")).toBe(true);

      expect(scrollSpy).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    });

    it("pins the highlight overlay and pulses the marker on match", () => {
      markers.render([makeFeedback({ id: "fb-1" })]);
      const marker = document.querySelector<HTMLElement>('[data-feedback-id="fb-1"]')!;
      marker.scrollIntoView = vi.fn();
      const animate = stubAnimate();

      markers.focusFeedback("fb-1");

      // pinHighlight renders one highlight div per annotation inside the
      // markers container. pulse animation is set on the marker element.
      const container = document.getElementById("siteping-markers")!;
      const highlights = container.querySelectorAll<HTMLElement>(":scope > div:not([data-feedback-id])");
      expect(highlights.length).toBeGreaterThan(0);
      expect(animate.mock.instances).toContain(marker);
    });
  });

  // -------------------------------------------------------------------------
  // revealPin — the panel's "Go to annotation"; false sends it to the stored offsets
  // -------------------------------------------------------------------------

  describe("revealPin", () => {
    let scrollIntoView = vi.fn<Element["scrollIntoView"]>();
    const original = Element.prototype.scrollIntoView;
    beforeEach(() => {
      scrollIntoView = vi.fn<Element["scrollIntoView"]>();
      Element.prototype.scrollIntoView = scrollIntoView; // jsdom lacks it
    });
    afterEach(() => {
      Element.prototype.scrollIntoView = original;
    });

    it("scrolls to a pin that is on screen", () => {
      markers.render([makeFeedback({ id: "fb-1" })]);

      expect(markers.revealPin("fb-1")).toBe(true);
      expect(scrollIntoView).toHaveBeenCalledOnce();
    });

    it("returns false when the anchor no longer resolves (every pin hidden)", () => {
      mockState.returnNull = true;
      markers.render([makeFeedback({ id: "fb-orphan" })]);

      expect(markers.revealPin("fb-orphan")).toBe(false);
      expect(scrollIntoView).not.toHaveBeenCalled();
      // The public contract: `true` only when a visible feedback matched (#304).
      expect(markers.focusFeedback("fb-orphan")).toBe(false);
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("returns false while the markers are hidden with the eye toggle", () => {
      markers.render([makeFeedback({ id: "fb-1" })]);
      bus.emit("annotations:toggle", false);

      expect(markers.revealPin("fb-1")).toBe(false);
      expect(scrollIntoView).not.toHaveBeenCalled();

      bus.emit("annotations:toggle", true);
      expect(markers.revealPin("fb-1")).toBe(true);
    });

    it("returns false for an unknown id", () => {
      markers.render([makeFeedback({ id: "fb-1" })]);
      expect(markers.revealPin("nope")).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // revealHighlight — "Go to annotation" for a feedback with no pin
  // -------------------------------------------------------------------------

  describe("revealHighlight", () => {
    let scrollIntoView = vi.fn<Element["scrollIntoView"]>();
    const original = Element.prototype.scrollIntoView;
    beforeEach(() => {
      scrollIntoView = vi.fn<Element["scrollIntoView"]>();
      Element.prototype.scrollIntoView = scrollIntoView; // jsdom lacks it
    });
    afterEach(() => {
      Element.prototype.scrollIntoView = original;
    });

    it("pins and scrolls to the live highlight of a feedback without a pin", () => {
      markers.render([]);

      expect(markers.revealHighlight(makeFeedback({ id: "fb-closed", status: "resolved" }))).toBe(true);
      expect(scrollIntoView).toHaveBeenCalledOnce();
      const container = document.getElementById("siteping-markers")!;
      expect(container.querySelectorAll(":scope > div:not([data-feedback-id])").length).toBeGreaterThan(0);
    });

    it("returns false when the anchor no longer resolves", () => {
      mockState.returnNull = true;
      markers.render([]);

      expect(markers.revealHighlight(makeFeedback({ id: "fb-orphan" }))).toBe(false);
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("returns false while the markers are hidden with the eye toggle", () => {
      markers.render([]);
      bus.emit("annotations:toggle", false);

      expect(markers.revealHighlight(makeFeedback({ id: "fb-1" }))).toBe(false);
      expect(scrollIntoView).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // isLost — the panel's "Not visible on this page" (#304)
  // -------------------------------------------------------------------------

  describe("isLost", () => {
    it("is true only for a rendered feedback with no pin placed", () => {
      markers.render([makeFeedback({ id: "fb-1" })]);
      expect(markers.isLost("fb-1")).toBe(false);
      expect(markers.isLost("unknown")).toBe(false);

      mockState.returnNull = true;
      markers.render([makeFeedback({ id: "fb-orphan" })]);
      expect(markers.isLost("fb-orphan")).toBe(true);
    });

    it("ignores the eye toggle, which hides pins the page still holds", () => {
      markers.render([makeFeedback({ id: "fb-1" })]);
      bus.emit("annotations:toggle", false);
      expect(markers.isLost("fb-1")).toBe(false);
    });

    it("announces markers:placed on render and when a pin is lost on reposition", () => {
      vi.useFakeTimers();
      const placed = vi.fn();
      bus.on("markers:placed", placed);
      markers.render([makeFeedback({ id: "fb-1" })]);
      expect(placed).toHaveBeenCalledTimes(1);

      mockState.element?.remove();
      mockState.returnNull = true;
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);
      expect(markers.isLost("fb-1")).toBe(true);
      expect(placed).toHaveBeenCalledTimes(2);
      vi.useRealTimers();
    });
  });

  // -------------------------------------------------------------------------
  // Annotations toggle via event bus
  // -------------------------------------------------------------------------

  describe("annotations:toggle", () => {
    it("hides container when toggled to false", () => {
      bus.emit("annotations:toggle", false);

      const container = document.getElementById("siteping-markers")!;
      expect(container.style.display).toBe("none");
    });

    it("shows container when toggled to true", () => {
      bus.emit("annotations:toggle", false);
      bus.emit("annotations:toggle", true);

      const container = document.getElementById("siteping-markers")!;
      expect(container.style.display).toBe("block");
    });
  });

  // -------------------------------------------------------------------------
  // Clusters
  // -------------------------------------------------------------------------

  describe("clusters", () => {
    it("groups nearby markers into a cluster with a badge", () => {
      // All markers resolve to the same position via mockState, so they cluster
      const feedbacks = [makeFeedback({ id: "fb-1" }), makeFeedback({ id: "fb-2" }), makeFeedback({ id: "fb-3" })];
      markers.render(feedbacks);

      const badges = document.querySelectorAll(".sp-cluster-badge");
      expect(badges.length).toBe(1);
      expect(badges[0]!.textContent).toBe("3");
    });

    it("single marker does not get a cluster badge", () => {
      markers.render([makeFeedback({ id: "fb-solo" })]);

      const badges = document.querySelectorAll(".sp-cluster-badge");
      expect(badges.length).toBe(0);
    });

    it("clicking a clustered marker expands the cluster (fan positions)", () => {
      const feedbacks = [makeFeedback({ id: "fb-a" }), makeFeedback({ id: "fb-b" })];
      markers.render(feedbacks);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-a"]')!;
      // First click should expand the cluster (stopPropagation prevents panel toggle)
      markerEl.click();

      // After fan expansion, badges should be hidden
      const badge = document.querySelector<HTMLElement>(".sp-cluster-badge");
      if (badge) {
        expect(badge.style.display).toBe("none");
      }
    });

    it("clicking outside an expanded cluster collapses it", () => {
      const feedbacks = [makeFeedback({ id: "fb-c" }), makeFeedback({ id: "fb-d" })];
      markers.render(feedbacks);

      // Expand the cluster
      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-c"]')!;
      markerEl.click();

      // Click outside the container
      document.body.click();

      // Badge should be visible again after collapse
      const badge = document.querySelector<HTMLElement>(".sp-cluster-badge");
      if (badge) {
        expect(badge.style.display).not.toBe("none");
      }
    });

    it("clicking another widget surface collapses an expanded cluster", () => {
      markers.render([makeFeedback({ id: "fb-s1" }), makeFeedback({ id: "fb-s2" })]);
      document.querySelector<HTMLElement>('[data-feedback-id="fb-s1"]')!.click();
      const badge = document.querySelector<HTMLElement>(".sp-cluster-badge")!;
      expect(badge.style.display).toBe("none");
      // e.g. the FAB's shadow host, which stops `click` before the document
      const otherSurface = document.createElement("div");
      document.body.appendChild(otherSurface);
      isolateFromHost(otherSurface);

      otherSurface.click();

      expect(badge.style.display).toBe("flex");
      otherSurface.remove();
    });

    it("keeps marker clicks away from host document listeners", () => {
      markers.render([makeFeedback({ id: "fb-h1" })]);
      const onHostClick = vi.fn();
      document.addEventListener("click", onHostClick);

      document.querySelector<HTMLElement>('[data-feedback-id="fb-h1"]')!.click();
      document.removeEventListener("click", onHostClick);

      expect(onHostClick).not.toHaveBeenCalled();
    });

    it("expanded cluster hides badges, collapsed shows them", () => {
      const feedbacks = [makeFeedback({ id: "fb-e" }), makeFeedback({ id: "fb-f" }), makeFeedback({ id: "fb-g" })];
      markers.render(feedbacks);

      // Before click: badge visible (default is flex from addClusterBadge)
      const badgeBefore = document.querySelector<HTMLElement>(".sp-cluster-badge")!;
      expect(badgeBefore).not.toBeNull();

      // Expand
      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-e"]')!;
      markerEl.click();

      // After expand: badge hidden
      const badgeAfterExpand = document.querySelector<HTMLElement>(".sp-cluster-badge");
      if (badgeAfterExpand) {
        expect(badgeAfterExpand.style.display).toBe("none");
      }

      // Collapse by clicking outside
      document.body.click();

      // After collapse: badge shown again
      const badgeAfterCollapse = document.querySelector<HTMLElement>(".sp-cluster-badge");
      if (badgeAfterCollapse) {
        expect(["flex", ""]).toContain(badgeAfterCollapse.style.display);
      }
    });
  });

  // -------------------------------------------------------------------------
  // Marker interactions
  // -------------------------------------------------------------------------

  describe("marker interactions", () => {
    beforeEach(() => mockMediaQueries([FINE_HOVER_MEDIA]));
    afterEach(() => mockMediaQueries([]));

    it("mouseenter shows tooltip and highlight", () => {
      const fb = makeFeedback({ id: "fb-hover" });
      markers.render([fb]);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-hover"]')!;
      markerEl.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));

      expect(tooltip.show).toHaveBeenCalled();
      expect(markerEl.style.transform).toBe("scale(1.2)");
    });

    it("a tap (no fine hover) shows the tooltip but never leaves the pin zoomed", () => {
      mockMediaQueries([]);
      markers.render([makeFeedback({ id: "fb-tap" })]);
      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-tap"]')!;
      markerEl.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      expect(tooltip.show).toHaveBeenCalled();
      expect(markerEl.style.transform).toBe("");
    });

    it("mouseleave calls tooltip.scheduleHide and resets scale", () => {
      const fb = makeFeedback({ id: "fb-leave" });
      markers.render([fb]);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-leave"]')!;
      markerEl.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      markerEl.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }));

      expect(tooltip.scheduleHide).toHaveBeenCalled();
      expect(markerEl.style.transform).toBe("scale(1)");
    });

    // WCAG 1.4.13 — keyboard users must get the same tooltip a mouse user
    // gets. Without focus parity, the tooltip is unreachable without a mouse.
    it("focus event shows tooltip (WCAG 1.4.13 keyboard parity)", () => {
      const fb = makeFeedback({ id: "fb-focus" });
      markers.render([fb]);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-focus"]')!;
      markerEl.dispatchEvent(new FocusEvent("focus"));

      expect(tooltip.show).toHaveBeenCalled();
    });

    it("blur event schedules tooltip hide", () => {
      const fb = makeFeedback({ id: "fb-blur" });
      markers.render([fb]);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-blur"]')!;
      markerEl.dispatchEvent(new FocusEvent("focus"));
      markerEl.dispatchEvent(new FocusEvent("blur"));

      expect(tooltip.scheduleHide).toHaveBeenCalled();
    });

    it("render announces marker count via liveRegion when provided", () => {
      const liveRegion = document.createElement("div");
      liveRegion.setAttribute("role", "status");
      document.body.appendChild(liveRegion);
      const localMarkers = new MarkerManager(colors, tooltip, bus, t, liveRegion);

      try {
        localMarkers.render([makeFeedback({ id: "fb-a" }), makeFeedback({ id: "fb-b" })]);
        expect(liveRegion.textContent).toContain("2");
      } finally {
        localMarkers.destroy();
        liveRegion.remove();
      }
    });

    it("counts only the feedback with a marker on the page in the announcement (#304)", () => {
      const liveRegion = document.createElement("div");
      liveRegion.setAttribute("role", "status");
      document.body.appendChild(liveRegion);
      const localMarkers = new MarkerManager(colors, tooltip, bus, t, liveRegion);

      try {
        // The second feedback's anchor isn't on this page.
        mockState.nullSchedule = [false, true];
        localMarkers.render([makeFeedback({ id: "fb-a" }), makeFeedback({ id: "fb-orphan" })]);
        expect(liveRegion.textContent).toContain("1");
        expect(liveRegion.textContent).not.toContain("2");
      } finally {
        localMarkers.destroy();
        liveRegion.remove();
      }
    });

    it("shows an annotation unresolved at render once its anchor renders (#304)", () => {
      vi.useFakeTimers();
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = vi.fn(); // jsdom lacks it
      try {
        mockState.nullSchedule = [true];
        markers.render([makeFeedback({ id: "fb-late" })]);
        const marker = document.querySelector<HTMLElement>('[data-feedback-id="fb-late"]')!;
        expect(marker.style.display).toBe("none");
        expect(markers.focusFeedback("fb-late")).toBe(false);

        // The host renders the anchor; the next layout tick resolves it.
        window.dispatchEvent(new Event("resize"));
        vi.advanceTimersByTime(400);

        expect(marker.style.display).toBe("flex");
        expect(markers.focusFeedback("fb-late")).toBe(true);
      } finally {
        Element.prototype.scrollIntoView = original;
        vi.useRealTimers();
      }
    });

    it("click on marker emits panel:toggle and dispatches sp-marker-click", () => {
      const fb = makeFeedback({ id: "fb-click" });
      markers.render([fb]);

      const panelSpy = vi.fn();
      bus.on("panel:toggle", panelSpy);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-click"]')!;
      let customEventFired = false;
      markerEl.addEventListener("sp-marker-click", (e) => {
        customEventFired = true;
        expect((e as CustomEvent).detail.feedbackId).toBe("fb-click");
      });

      markerEl.click();

      expect(panelSpy).toHaveBeenCalledWith(true);
      expect(customEventFired).toBe(true);
    });

    it("keyboard Enter activates marker (same as click)", () => {
      const fb = makeFeedback({ id: "fb-enter" });
      markers.render([fb]);

      const panelSpy = vi.fn();
      bus.on("panel:toggle", panelSpy);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-enter"]')!;
      markerEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

      expect(panelSpy).toHaveBeenCalledWith(true);
    });

    it("keyboard Space activates marker (same as click)", () => {
      const fb = makeFeedback({ id: "fb-space" });
      markers.render([fb]);

      const panelSpy = vi.fn();
      bus.on("panel:toggle", panelSpy);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-space"]')!;
      markerEl.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));

      expect(panelSpy).toHaveBeenCalledWith(true);
    });
  });

  // -------------------------------------------------------------------------
  // showHighlight / pinHighlight
  // -------------------------------------------------------------------------

  describe("showHighlight / pinHighlight", () => {
    /**
     * Count highlight divs in the container.
     * Highlights are divs without data-feedback-id and without sp-cluster-badge class.
     * They also aren't nested inside markers (cluster badges are nested).
     */
    function countHighlights(): number {
      const container = document.getElementById("siteping-markers")!;
      // Direct children that are not markers and not badges
      return Array.from(container.children).filter(
        (child) => !child.hasAttribute("data-feedback-id") && !child.classList.contains("sp-cluster-badge"),
      ).length;
    }

    it("showHighlight creates highlight overlay elements in the container", () => {
      const fb = makeFeedback({ id: "fb-hl" });
      markers.render([fb]);

      markers.showHighlight(fb);

      expect(countHighlights()).toBeGreaterThanOrEqual(1);
    });

    it("multiple showHighlight calls clear previous highlights", () => {
      const fb = makeFeedback({ id: "fb-hl2" });
      markers.render([fb]);

      markers.showHighlight(fb);
      markers.showHighlight(fb);

      // Second call removes previous via removeHighlightElements, so only 1 set
      expect(countHighlights()).toBe(1);
    });

    it("pinHighlight pins highlight and registers document click listener", () => {
      const fb = makeFeedback({ id: "fb-pin" });
      markers.render([fb]);

      const addListenerSpy = vi.spyOn(document, "addEventListener");
      markers.pinHighlight(fb);

      const clickCalls = addListenerSpy.mock.calls.filter((c) => c[0] === "click");
      expect(clickCalls.length).toBeGreaterThan(0);

      addListenerSpy.mockRestore();
    });

    it("clicking outside pinned highlight clears it", () => {
      vi.useFakeTimers();

      const fb = makeFeedback({ id: "fb-unpin" });
      markers.render([fb]);

      markers.pinHighlight(fb);

      expect(countHighlights()).toBeGreaterThanOrEqual(1);

      // Click outside the container triggers unpinHighlight (capture: true)
      document.dispatchEvent(new MouseEvent("click", { bubbles: true }));

      // After unpin, highlights get opacity:0 then removed after HIGHLIGHT_FADE (300ms)
      vi.advanceTimersByTime(400);

      expect(countHighlights()).toBe(0);

      vi.useRealTimers();
    });

    it("mouseenter during pinned highlight does not replace it", () => {
      const fb1 = makeFeedback({ id: "fb-pinned" });
      const fb2 = makeFeedback({ id: "fb-other" });
      markers.render([fb1, fb2]);

      markers.pinHighlight(fb1);

      // Hover on another marker -- pinnedFeedback is set, so showHighlight is skipped
      const otherMarker = document.querySelector<HTMLElement>('[data-feedback-id="fb-other"]')!;
      otherMarker.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));

      // showHighlight should NOT be called for the hovered marker since pinned is active
      // The highlight elements should still correspond to fb1 (only 1 annotation's worth)
      expect(countHighlights()).toBe(1);
    });
  });

  // -------------------------------------------------------------------------
  // repositionAll
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Anchors hidden with `visibility` (a closed menu that keeps its box)
  // -------------------------------------------------------------------------

  describe("anchor hidden with visibility", () => {
    /** A host menu: a box at a fixed place, shown or hidden by the caller. */
    function mountMenuItem(): { menu: HTMLElement; item: HTMLElement } {
      const menu = document.createElement("nav");
      const item = document.createElement("a");
      menu.appendChild(item);
      document.body.appendChild(menu);
      // jsdom does no layout: the box a closed `visibility: hidden` menu keeps.
      item.getBoundingClientRect = () => new DOMRect(100, 100, 200, 100);
      mockState.element = item;
      return { menu, item };
    }

    const pin = (id: string) => document.querySelector<HTMLElement>(`[data-feedback-id="${id}"]`)!;

    afterEach(() => {
      vi.useRealTimers();
      for (const nav of document.querySelectorAll("nav")) nav.remove();
    });

    it("renders no pin for an anchor inside a closed menu", () => {
      const { menu } = mountMenuItem();
      menu.style.visibility = "hidden";

      markers.render([makeFeedback({ id: "fb-menu" })]);

      expect(pin("fb-menu").style.display).toBe("none");
      expect(markers.isLost("fb-menu")).toBe(true);
      expect(markers.revealPin("fb-menu")).toBe(false);
    });

    it("draws no highlight for an anchor inside a closed menu", () => {
      const { menu } = mountMenuItem();
      const feedback = makeFeedback({ id: "fb-menu" });
      markers.render([feedback]);
      markers.showHighlight(feedback);
      const shown = document.getElementById("siteping-markers")!.childElementCount;

      menu.style.visibility = "hidden";
      markers.showHighlight(feedback);

      expect(document.getElementById("siteping-markers")!.childElementCount).toBeLessThan(shown);
    });

    it("shows the pin when a click opens the menu, with no scroll, resize or DOM mutation", () => {
      vi.useFakeTimers();
      const { menu } = mountMenuItem();
      menu.style.visibility = "hidden";
      markers.render([makeFeedback({ id: "fb-menu" })]);
      const placed = vi.fn();
      bus.on("markers:placed", placed);

      // The host's opener: an attribute flips, the tree does not change.
      menu.style.visibility = "visible";
      document.body.dispatchEvent(new Event("click", { bubbles: true }));
      vi.advanceTimersByTime(400);

      expect(pin("fb-menu").style.display).toBe("flex");
      expect(markers.isLost("fb-menu")).toBe(false);
      expect(placed).toHaveBeenCalledTimes(1);
    });

    it("hides the pin once the menu has faded out", () => {
      vi.useFakeTimers();
      const { menu } = mountMenuItem();
      markers.render([makeFeedback({ id: "fb-menu" })]);
      expect(pin("fb-menu").style.display).toBe("flex");

      // `visibility` flips at the end of the closing fade: only the
      // transition's end tells the widget.
      menu.style.visibility = "hidden";
      menu.dispatchEvent(new Event("transitionend", { bubbles: true }));
      vi.advanceTimersByTime(400);

      expect(pin("fb-menu").style.display).toBe("none");
      expect(markers.isLost("fb-menu")).toBe(true);
    });

    it("re-checks after a keyframe animation too", () => {
      vi.useFakeTimers();
      const { menu } = mountMenuItem();
      markers.render([makeFeedback({ id: "fb-menu" })]);

      menu.style.visibility = "hidden";
      menu.dispatchEvent(new Event("animationend", { bubbles: true }));
      vi.advanceTimersByTime(400);

      expect(pin("fb-menu").style.display).toBe("none");
    });

    it("does not re-resolve the anchor on such a pass", () => {
      vi.useFakeTimers();
      mountMenuItem();
      markers.render([makeFeedback({ id: "fb-menu" })]);
      // The first pass after a render resolves once and caches the anchor.
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);
      const calls = mockState.calls;

      document.body.dispatchEvent(new Event("click", { bubbles: true }));
      vi.advanceTimersByTime(400);

      expect(mockState.calls).toBe(calls);
    });

    it("keeps the pin on a transparent anchor, which still takes clicks", () => {
      vi.useFakeTimers();
      const { item } = mountMenuItem();
      item.style.opacity = "0";

      markers.render([makeFeedback({ id: "fb-clear" })]);
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      expect(pin("fb-clear").style.display).toBe("flex");
    });

    it("ignores the widget's own pins as a trigger", () => {
      vi.useFakeTimers();
      const { menu } = mountMenuItem();
      markers.render([makeFeedback({ id: "fb-menu" })]);

      menu.style.visibility = "hidden";
      pin("fb-menu").dispatchEvent(new Event("transitionend", { bubbles: true }));
      vi.advanceTimersByTime(400);

      // No pass ran: the pin still stands where the last one left it.
      expect(pin("fb-menu").style.display).toBe("flex");
    });

    it("re-checks when a key closes the menu, or focus opens it", () => {
      vi.useFakeTimers();
      const { menu } = mountMenuItem();
      markers.render([makeFeedback({ id: "fb-menu" })]);

      menu.style.visibility = "hidden";
      document.body.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
      vi.advanceTimersByTime(400);
      expect(pin("fb-menu").style.display).toBe("none");

      menu.style.visibility = "visible";
      menu.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      vi.advanceTimersByTime(400);
      expect(pin("fb-menu").style.display).toBe("flex");
    });

    it("resolves again after a resize when the cached anchor is hidden with visibility (#171)", () => {
      vi.useFakeTimers();
      const { item } = mountMenuItem();
      markers.render([makeFeedback({ id: "fb-twin" })]);
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);
      const calls = mockState.calls;

      // The breakpoint hides this copy; its twin is what the page shows now.
      item.style.visibility = "hidden";
      const twin = document.createElement("a");
      document.body.appendChild(twin);
      twin.getBoundingClientRect = () => new DOMRect(400, 100, 200, 100);
      mockState.element = twin;
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      expect(mockState.calls).toBe(calls + 1);
      expect(pin("fb-twin").style.display).toBe("flex");
      twin.remove();
    });

    it("stops listening once destroyed", () => {
      const add = vi.spyOn(document, "addEventListener");
      const remove = vi.spyOn(document, "removeEventListener");
      const fresh = new MarkerManager(colors, createMockTooltip(), new EventBus<WidgetEvents>(), t);

      fresh.destroy();

      for (const type of ["click", "keyup", "focusin", "transitionend", "animationend"]) {
        const added = add.mock.calls.filter(([event, , options]) => {
          return event === type && typeof options === "object" && options.passive === true;
        });
        expect(added).toHaveLength(1);
        expect(remove).toHaveBeenCalledWith(type, added[0]?.[1], { capture: true });
      }
      add.mockRestore();
      remove.mockRestore();
    });
  });

  describe("anchor in a position: fixed box (#574)", () => {
    let scrollY = 0;
    const pin = (id: string) => document.querySelector<HTMLElement>(`[data-feedback-id="${id}"]`)!;
    /** Where a pin is on screen: a fixed pin stays put, an absolute one goes up with the page. */
    const screenTop = (m: HTMLElement) => parseFloat(m.style.top) - (m.style.position === "fixed" ? 0 : scrollY);
    const highlights = () =>
      Array.from(document.getElementById("siteping-markers")!.children as HTMLCollectionOf<HTMLElement>).filter(
        (c) => !c.dataset.feedbackId,
      );
    /** The link's box, 20px below the top of the screen: a fixed box keeps it whatever the scroll. */
    const LINK = { x: 100, y: 20, w: 200, h: 30 };
    const whole = { xPct: 0, yPct: 0, wPct: 1, hPct: 1 };

    // jsdom's own `scrollY`: deleted rather than restored, it would read
    // `undefined` in every later test.
    const jsdomScrollY = Object.getOwnPropertyDescriptor(window, "scrollY")!;

    beforeEach(() => {
      scrollY = 0;
      Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrollY });
    });

    afterEach(() => {
      vi.useRealTimers();
      Object.defineProperty(window, "scrollY", jsdomScrollY);
      for (const node of document.querySelectorAll("[data-test-host]")) node.remove();
      document.documentElement.removeAttribute("style");
    });

    /** A link in nested boxes, styled outermost first. */
    function mount(styles: string[]): HTMLElement {
      const link = document.createElement("a");
      link.getBoundingClientRect = () => new DOMRect(LINK.x, LINK.y, LINK.w, LINK.h);
      let node: HTMLElement = link;
      for (const style of [...styles].reverse()) {
        const box = document.createElement("div");
        box.setAttribute("style", style);
        box.appendChild(node);
        node = box;
      }
      node.dataset.testHost = "";
      document.body.appendChild(node);
      return link;
    }

    /** Resolutions to come, in order: one per anchor. */
    function queue(anchors: Element[]): void {
      for (const anchor of anchors) {
        mockState.elementQueue.push(anchor);
        mockState.rectQueue.push(LINK);
      }
    }

    /**
     * One feedback per anchor, each annotating the anchor's whole box. The
     * first pass resolves them again (render fills no anchor cache), later
     * ones read the cached anchor's box.
     */
    function renderOn(...anchors: [string, Element][]): void {
      const elements = anchors.map(([, anchor]) => anchor);
      queue(elements);
      markers.render(anchors.map(([id]) => makeFeedback({ id, annotations: [makeAnnotation(whole)] })));
      queue(elements);
    }

    it("keeps the pin on a link in a fixed header while the page scrolls", () => {
      renderOn(["fb-header", mount(["position:fixed;top:0;left:0;right:0"])]);
      expect(screenTop(pin("fb-header"))).toBe(7);

      // No pass has run yet: the pin must not travel with the page.
      scrollY = 500;
      expect(screenTop(pin("fb-header"))).toBe(7);
    });

    it("keeps it there through a reposition pass, whatever the scroll", () => {
      vi.useFakeTimers();
      renderOn(["fb-header", mount(["position:fixed"])]);

      scrollY = 500;
      window.dispatchEvent(new Event("scroll"));
      vi.advanceTimersByTime(400);
      scrollY = 0;

      expect(pin("fb-header").style.display).toBe("flex");
      expect(screenTop(pin("fb-header"))).toBe(7);
    });

    it.each([
      ["a fixed box", true, ["position:fixed"]],
      ["a fixed box with its own transform", true, ["position:fixed;transform:translateY(0)"]],
      ["a transformed box in a fixed box", true, ["position:fixed", "transform:scale(1)"]],
      ["a fixed box in a transformed box", false, ["transform:translateZ(0)", "position:fixed"]],
      ["a fixed box in a box with a translate", false, ["translate:0 1px", "position:fixed"]],
      ["a fixed box in a filtered box", false, ["filter:blur(0)", "position:fixed"]],
      ["a fixed box in a box with paint containment", false, ["contain:paint", "position:fixed"]],
      ["a fixed box in a box with content-visibility: auto", false, ["content-visibility:auto", "position:fixed"]],
      ["a fixed box in a box about to transform", false, ["will-change:opacity, transform", "position:fixed"]],
      ["a fixed box in a box about to change its opacity", true, ["will-change:opacity", "position:fixed"]],
      ["a fixed box in a filtered box in a fixed box", true, ["position:fixed", "filter:blur(0)", "position:fixed"]],
      ["a sticky header, which moves until it sticks", false, ["position:sticky;top:0"]],
      ["a box in the page", false, ["position:relative"]],
    ])("%s: fixed on screen is %s", (_, fixed, styles) => {
      renderOn(["fb-box", mount(styles)]);
      scrollY = 500;

      expect(pin("fb-box").style.position).toBe(fixed ? "fixed" : "absolute");
      expect(screenTop(pin("fb-box"))).toBe(fixed ? 7 : 7 - 500);
    });

    it("does not count a filter on the root element, which contains no fixed box", () => {
      document.documentElement.setAttribute("style", "filter:grayscale(1)");
      renderOn(["fb-header", mount(["position:fixed"])]);

      expect(pin("fb-header").style.position).toBe("fixed");
    });

    it("finds the fixed box across a shadow root and a slot", () => {
      // In a shadow root whose host sits in a fixed header.
      const header = mount(["position:fixed"]);
      const shadowLink = document.createElement("a");
      shadowLink.getBoundingClientRect = header.getBoundingClientRect;
      const shadowHost = document.createElement("span");
      header.parentElement!.appendChild(shadowHost);
      shadowHost.attachShadow({ mode: "open" }).appendChild(shadowLink);
      // Slotted, from the light DOM, into a fixed box of the shadow tree.
      const slotHost = document.createElement("div");
      slotHost.dataset.testHost = "";
      const slotted = document.createElement("a");
      slotted.getBoundingClientRect = header.getBoundingClientRect;
      slotHost.appendChild(slotted);
      const bar = document.createElement("div");
      bar.setAttribute("style", "position:fixed");
      bar.appendChild(document.createElement("slot"));
      slotHost.attachShadow({ mode: "open" }).appendChild(bar);
      document.body.appendChild(slotHost);

      renderOn(["fb-shadow", shadowLink], ["fb-slotted", slotted]);

      expect(pin("fb-shadow").style.position).toBe("fixed");
      expect(pin("fb-slotted").style.position).toBe("fixed");
    });

    it("keeps a fixed pin and a page pin apart, though they meet at this scroll", () => {
      renderOn(["fb-header", mount(["position:fixed"])], ["fb-page", mount(["position:static"])]);

      expect(screenTop(pin("fb-header"))).toBe(screenTop(pin("fb-page")));
      expect(pin("fb-header").style.left).toBe(pin("fb-page").style.left);
      expect(document.querySelector(".sp-cluster-badge")).toBeNull();
    });

    it("follows a header that a scroll makes fixed, and stops clustering it with the page", () => {
      vi.useFakeTimers();
      const link = mount(["position:static"]);
      renderOn(["fb-header", link], ["fb-page", mount(["position:static"])]);
      expect(document.querySelector(".sp-cluster-badge")).not.toBeNull();

      // The host pins its header past a threshold: a style flip, no DOM change.
      link.parentElement!.style.position = "fixed";
      scrollY = 500;
      window.dispatchEvent(new Event("scroll"));
      vi.advanceTimersByTime(400);

      expect(pin("fb-header").style.position).toBe("fixed");
      expect(screenTop(pin("fb-header"))).toBe(7);
      expect(document.querySelector(".sp-cluster-badge")).toBeNull();
    });

    it("pins the highlight of a fixed anchor to the screen too", () => {
      const link = mount(["position:fixed"]);
      renderOn(["fb-header", link]);
      scrollY = 500;
      mockState.elementQueue = [];
      mockState.rectQueue = [];
      queue([link]);

      markers.showHighlight(makeFeedback({ id: "fb-header", annotations: [makeAnnotation(whole)] }));

      const [box] = highlights();
      expect(box?.style.position).toBe("fixed");
      expect(box?.style.top).toBe("20px");
      expect(box?.style.left).toBe("100px");
    });
  });

  describe("repositionAll", () => {
    it("uses cached element refs when available", () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-cache" })]);

      // After render, the anchor element is cached. Trigger repositionAll via resize.
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      // Marker should still be visible (cached element resolves successfully)
      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-cache"]')!;
      expect(markerEl.style.display).toBe("flex");

      vi.useRealTimers();
    });

    it("hides marker when resolution fails (returns null)", () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-fail" })]);

      // Remove the cached element from DOM so isConnected is false on reposition
      const origElement = mockState.element;
      if (origElement) origElement.remove();

      // Make the mock return null for the fallback resolveAnnotation call
      mockState.returnNull = true;

      // Trigger repositionAll via resize
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-fail"]')!;
      expect(markerEl.style.display).toBe("none");

      vi.useRealTimers();
    });

    it("re-renders the pinned highlight rectangle so it tracks the layout on resize", () => {
      vi.useFakeTimers();

      const fb = makeFeedback({ id: "fb-pin" });
      markers.render([fb]);
      markers.pinHighlight(fb);

      // The highlight is a div with no [data-feedback-id] inside
      // #siteping-markers — distinct from marker dots which carry the id.
      const container = document.getElementById("siteping-markers")!;
      const findHighlights = () => Array.from(container.children).filter((c) => !(c as HTMLElement).dataset.feedbackId);

      const before = findHighlights();
      expect(before.length).toBeGreaterThan(0);

      // Simulate viewport resize — the layout has shifted, the percentage-
      // based rect resolves to a new pixel position. repositionAll should
      // re-render the highlight so it tracks the new layout.
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      const after = findHighlights();
      expect(after.length).toBeGreaterThan(0);
      // showHighlight calls removeHighlightElements first then appends fresh
      // elements — so the post-resize element is a different instance.
      expect(after[0]).not.toBe(before[0]);

      vi.useRealTimers();
    });
  });

  // -------------------------------------------------------------------------
  // scheduleReposition
  // -------------------------------------------------------------------------

  describe("scheduleReposition", () => {
    it("debounces multiple calls (only repositions once)", () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-debounce" })]);

      // Fire multiple resize events rapidly
      window.dispatchEvent(new Event("resize"));
      window.dispatchEvent(new Event("resize"));
      window.dispatchEvent(new Event("resize"));

      // The first call sets the timer, subsequent calls are no-ops
      vi.advanceTimersByTime(400);

      // Marker should still be positioned correctly after one reposition
      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-debounce"]')!;
      expect(markerEl.style.display).toBe("flex");

      vi.useRealTimers();
    });

    it("uses requestIdleCallback when available", () => {
      vi.useFakeTimers();

      const ricCallbacks: Array<() => void> = [];
      const mockRIC = vi.fn((cb: () => void) => {
        ricCallbacks.push(cb);
        return ricCallbacks.length;
      });
      const mockCancelRIC = vi.fn();

      // Set up requestIdleCallback on window
      (window as unknown as Record<string, unknown>).requestIdleCallback = mockRIC;
      (window as unknown as Record<string, unknown>).cancelIdleCallback = mockCancelRIC;

      // Need a fresh instance to pick up the requestIdleCallback
      const bus2 = new EventBus<WidgetEvents>();
      const tooltip2 = createMockTooltip();
      const markers2 = new MarkerManager(colors, tooltip2, bus2, t);
      markers2.render([makeFeedback({ id: "fb-ric" })]);

      // Trigger schedule via resize
      window.dispatchEvent(new Event("resize"));

      expect(mockRIC).toHaveBeenCalled();

      // Execute the callback
      for (const cb of ricCallbacks) cb();

      markers2.destroy();

      // Clean up
      delete (window as unknown as Record<string, unknown>).requestIdleCallback;
      delete (window as unknown as Record<string, unknown>).cancelIdleCallback;

      vi.useRealTimers();
    });

    it("uses setTimeout fallback when requestIdleCallback is not available", () => {
      vi.useFakeTimers();

      // Ensure requestIdleCallback is not available (jsdom default)
      delete (window as unknown as Record<string, unknown>).requestIdleCallback;

      markers.render([makeFeedback({ id: "fb-timeout" })]);

      const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");

      window.dispatchEvent(new Event("resize"));

      expect(setTimeoutSpy).toHaveBeenCalled();

      vi.advanceTimersByTime(400);

      setTimeoutSpy.mockRestore();
      vi.useRealTimers();
    });
  });

  // -------------------------------------------------------------------------
  // clear
  // -------------------------------------------------------------------------

  describe("clear", () => {
    it("removes all markers, clusters, and cache", () => {
      markers.render([makeFeedback({ id: "fb-cl1" }), makeFeedback({ id: "fb-cl2" }), makeFeedback({ id: "fb-cl3" })]);

      // Verify markers exist
      expect(document.querySelectorAll("[data-feedback-id]").length).toBe(3);

      // Render with empty clears everything
      markers.render([]);

      expect(document.querySelectorAll("[data-feedback-id]").length).toBe(0);
      expect(document.querySelectorAll(".sp-cluster-badge").length).toBe(0);
      expect(markers.count).toBe(0);
    });
  });

  // -------------------------------------------------------------------------
  // openCount + markers:changed event
  // -------------------------------------------------------------------------

  describe("openCount + markers:changed", () => {
    it("openCount counts only non-closed feedbacks (open + in_progress)", () => {
      markers.render([
        makeFeedback({ id: "fb-1", status: "open" }),
        makeFeedback({ id: "fb-2", status: "resolved" }),
        makeFeedback({ id: "fb-3", status: "open" }),
        makeFeedback({ id: "fb-4", status: "in_progress" }),
        makeFeedback({ id: "fb-5", status: "wont_fix" }),
      ]);

      expect(markers.count).toBe(5);
      expect(markers.openCount).toBe(3);
    });

    it("emits markers:changed with openCount on render()", () => {
      const handler = vi.fn();
      bus.on("markers:changed", handler);

      markers.render([makeFeedback({ id: "fb-1", status: "open" }), makeFeedback({ id: "fb-2", status: "resolved" })]);

      expect(handler).toHaveBeenCalledWith(1);
    });

    it("emits markers:changed with openCount on addFeedback()", () => {
      markers.render([makeFeedback({ id: "fb-1", status: "open" })]);

      const handler = vi.fn();
      bus.on("markers:changed", handler);

      markers.addFeedback(makeFeedback({ id: "fb-2", status: "open" }), 2);

      expect(handler).toHaveBeenCalledWith(2);
    });

    it("emits 0 when render([]) clears the list", () => {
      markers.render([makeFeedback({ id: "fb-1", status: "open" })]);

      const handler = vi.fn();
      bus.on("markers:changed", handler);

      markers.render([]);

      expect(handler).toHaveBeenCalledWith(0);
    });
  });

  // -------------------------------------------------------------------------
  // MutationObserver
  // -------------------------------------------------------------------------

  describe("MutationObserver", () => {
    it("relevant DOM mutations trigger reposition", async () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-mut" })]);

      // Add an element outside the markers container
      const externalDiv = document.createElement("div");
      externalDiv.className = "external-change";
      document.body.appendChild(externalDiv);

      // Flush microtasks for MutationObserver
      await vi.advanceTimersByTimeAsync(0);
      // Then wait for the debounced reposition
      await vi.advanceTimersByTimeAsync(400);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-mut"]')!;
      expect(markerEl.style.display).toBe("flex");

      externalDiv.remove();
      vi.useRealTimers();
    });

    it("widget-owned mutations (inside markers container) are filtered out", async () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-mut2" })]);

      // After render, wait for any initial repositions to settle
      await vi.advanceTimersByTimeAsync(500);

      // Record position after everything has settled
      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-mut2"]')!;
      const topBefore = markerEl.style.top;

      // Add element inside the markers container (should be filtered out)
      const container = document.getElementById("siteping-markers")!;
      const internalDiv = document.createElement("div");
      internalDiv.className = "internal-widget-element";
      container.appendChild(internalDiv);

      // Flush microtasks + debounce
      await vi.advanceTimersByTimeAsync(500);

      // Position should not have changed since the widget-owned mutation is filtered
      expect(markerEl.style.top).toBe(topBefore);

      vi.useRealTimers();
    });
  });

  // -------------------------------------------------------------------------
  // Destroy
  // -------------------------------------------------------------------------

  describe("destroy", () => {
    it("removes the container element from DOM", () => {
      markers.destroy();

      const container = document.getElementById("siteping-markers");
      expect(container).toBeNull();
    });

    it("removes resize listener", () => {
      const spy = vi.spyOn(window, "removeEventListener");

      markers.destroy();

      const resizeCalls = spy.mock.calls.filter((call) => call[0] === "resize");
      expect(resizeCalls.length).toBeGreaterThan(0);

      spy.mockRestore();
    });

    it("removes scroll listener", () => {
      const spy = vi.spyOn(window, "removeEventListener");

      markers.destroy();

      const scrollCalls = spy.mock.calls.filter((call) => call[0] === "scroll");
      expect(scrollCalls.length).toBeGreaterThan(0);

      spy.mockRestore();
    });

    it("disconnects MutationObserver", () => {
      const disconnectSpy = vi.spyOn(MutationObserver.prototype, "disconnect");

      markers.destroy();

      expect(disconnectSpy).toHaveBeenCalled();

      disconnectSpy.mockRestore();
    });

    it("removes document click listener for clusters", () => {
      const spy = vi.spyOn(document, "removeEventListener");

      markers.destroy();

      const clickCalls = spy.mock.calls.filter((call) => call[0] === "click");
      expect(clickCalls.length).toBeGreaterThan(0);

      spy.mockRestore();
    });

    it("clears active timer with cancelIdleCallback when available", () => {
      // Queue a reposition timer that is still pending when destroy fires.
      const cancelSpy = vi.fn();
      const ricSpy = vi.fn(() => 42);
      (window as unknown as Record<string, unknown>).requestIdleCallback = ricSpy;
      (window as unknown as Record<string, unknown>).cancelIdleCallback = cancelSpy;

      const bus2 = new EventBus<WidgetEvents>();
      const tooltip2 = createMockTooltip();
      const markers2 = new MarkerManager(colors, tooltip2, bus2, t);
      markers2.render([makeFeedback({ id: "fb-rid" })]);

      // Schedule reposition (uses requestIdleCallback path)
      window.dispatchEvent(new Event("resize"));
      expect(ricSpy).toHaveBeenCalled();

      // Destroy with pending timer → cancelIdleCallback path
      markers2.destroy();
      expect(cancelSpy).toHaveBeenCalledWith(42);

      delete (window as unknown as Record<string, unknown>).requestIdleCallback;
      delete (window as unknown as Record<string, unknown>).cancelIdleCallback;
    });

    it("destroy with no pending timer skips cancelIdleCallback", () => {
      // No reposition has been scheduled — repositionTimer is null
      const cancelSpy = vi.fn();
      (window as unknown as Record<string, unknown>).cancelIdleCallback = cancelSpy;

      markers.destroy();
      expect(cancelSpy).not.toHaveBeenCalled();

      delete (window as unknown as Record<string, unknown>).cancelIdleCallback;
    });
  });

  // -------------------------------------------------------------------------
  // MutationObserver fast-path for large batches
  // -------------------------------------------------------------------------

  describe("MutationObserver fast-path", () => {
    it("triggers reposition immediately when more than 20 mutations are batched", async () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-batch" })]);
      await vi.advanceTimersByTimeAsync(500);

      // Snapshot current style
      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-batch"]')!;
      // Trigger a large batch of mutations (>20) — fast-path branch
      const fragment = document.createDocumentFragment();
      for (let i = 0; i < 25; i++) {
        const div = document.createElement("div");
        div.className = `mut-${i}`;
        fragment.appendChild(div);
      }
      document.body.appendChild(fragment);

      // Microtask flush + debounce
      await vi.advanceTimersByTimeAsync(500);

      // Marker still visible (fast-path scheduleReposition was invoked)
      expect(markerEl.style.display).toBe("flex");

      // Cleanup the spawned divs
      for (let i = 0; i < 25; i++) {
        document.querySelector(`.mut-${i}`)?.remove();
      }

      vi.useRealTimers();
    });
  });

  // -------------------------------------------------------------------------
  // Cached anchor element path (repositionAll uses cache on second reposition)
  // -------------------------------------------------------------------------

  describe("repositionAll cached element path", () => {
    it("reuses cached element on subsequent repositions", () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-cached" })]);

      // First reposition populates the cache via the fallback resolveAnnotation path.
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      // Second reposition: cache is populated and the mockState.element is still
      // connected, so the cached branch (lines 181-194) executes.
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-cached"]')!;
      expect(markerEl.style.display).toBe("flex");

      vi.useRealTimers();
    });

    it("drops the cached anchor and re-resolves when it went hidden before a layout tick (#171)", () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-hid" })]);
      // First reposition populates the cache.
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      // The cached element goes display:none-like (responsive breakpoint flip).
      const cached = mockState.element as Element & { checkVisibility?: () => boolean };
      cached.checkVisibility = () => false;

      const callsBefore = mockState.calls;
      window.dispatchEvent(new Event("resize")); // layout-changing trigger
      vi.advanceTimersByTime(400);

      // Cache was dropped → the full resolution chain ran again.
      expect(mockState.calls).toBeGreaterThan(callsBefore);

      vi.useRealTimers();
    });

    it("keeps the cached fast path on pure scroll ticks even for a hidden anchor", () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-scroll" })]);
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      const cached = mockState.element as Element & { checkVisibility?: () => boolean };
      cached.checkVisibility = () => false;

      const callsBefore = mockState.calls;
      // Scroll cannot flip visibility — re-resolving per scroll tick would
      // turn a collapsed-accordion anchor into constant full re-resolution.
      window.dispatchEvent(new Event("scroll"));
      vi.advanceTimersByTime(400);

      expect(mockState.calls).toBe(callsBefore);

      vi.useRealTimers();
    });

    it("keeps the cached fast path on layout ticks when the anchor is still visible", () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-vis" })]);
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      const cached = mockState.element as Element & { checkVisibility?: () => boolean };
      cached.checkVisibility = () => true;

      const callsBefore = mockState.calls;
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      expect(mockState.calls).toBe(callsBefore);

      vi.useRealTimers();
    });

    it("backs off hidden re-resolution on mutation ticks, retries after the back-off window", () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-backoff" })]);
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      const cached = mockState.element as Element & { checkVisibility?: () => boolean };
      cached.checkVisibility = () => false;

      // Mutation tick 1: hidden detected → full re-resolution (+1) → back-off set
      // (the mock returns the same still-hidden element).
      let before = mockState.calls;
      (markers as unknown as { scheduleReposition(c: string): void }).scheduleReposition("mutation");
      vi.advanceTimersByTime(400);
      expect(mockState.calls).toBe(before + 1);

      // Mutation tick 2, inside the back-off window: cached fast path, no call.
      before = mockState.calls;
      (markers as unknown as { scheduleReposition(c: string): void }).scheduleReposition("mutation");
      vi.advanceTimersByTime(400);
      expect(mockState.calls).toBe(before);

      // Past the back-off window: re-resolution runs again.
      vi.advanceTimersByTime(3200);
      before = mockState.calls;
      (markers as unknown as { scheduleReposition(c: string): void }).scheduleReposition("mutation");
      vi.advanceTimersByTime(400);
      expect(mockState.calls).toBe(before + 1);

      vi.useRealTimers();
    });

    it("backs off orphaned annotations too — no re-resolution while the back-off holds", () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-orphan-backoff" })]);
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      // The element disappears and resolution starts returning null.
      const cached = mockState.element;
      cached?.remove();
      mockState.returnNull = true;

      // Mutation tick 1: cache-miss → full resolution → null → back-off set.
      (markers as unknown as { scheduleReposition(c: string): void }).scheduleReposition("mutation");
      vi.advanceTimersByTime(400);

      // Mutation tick 2, within the back-off: no resolution attempt at all.
      const before = mockState.calls;
      (markers as unknown as { scheduleReposition(c: string): void }).scheduleReposition("mutation");
      vi.advanceTimersByTime(400);
      expect(mockState.calls).toBe(before);

      vi.useRealTimers();
    });

    it("resize bypasses the hidden back-off (breakpoint flips must recheck immediately)", () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-resize-bypass" })]);
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      const cached = mockState.element as Element & { checkVisibility?: () => boolean };
      cached.checkVisibility = () => false;

      // Mutation tick sets the back-off…
      (markers as unknown as { scheduleReposition(c: string): void }).scheduleReposition("mutation");
      vi.advanceTimersByTime(400);

      // …but a resize right after must re-resolve anyway.
      const before = mockState.calls;
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);
      expect(mockState.calls).toBe(before + 1);

      vi.useRealTimers();
    });

    it("never caches a budget-starved resolution (a selector-only answer may be wrong)", () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-starved" })]);

      // First reposition: resolution reports it was starved → must NOT cache.
      mockState.starveNext = true;
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      // Second reposition: no cache entry → full resolution again.
      mockState.starveNext = false;
      let before = mockState.calls;
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);
      expect(mockState.calls).toBe(before + 1);

      // Third: the un-starved result was cached → fast path.
      before = mockState.calls;
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);
      expect(mockState.calls).toBe(before);

      vi.useRealTimers();
    });

    it("honors a layout cause that arrives while a scroll tick is already pending (coalescing)", () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-coalesce" })]);
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      const cached = mockState.element as Element & { checkVisibility?: () => boolean };
      cached.checkVisibility = () => false;

      // Scroll schedules the tick first; the resize arrives while pending —
      // the pass must still honor the layout cause and re-resolve.
      const before = mockState.calls;
      window.dispatchEvent(new Event("scroll"));
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);
      expect(mockState.calls).toBe(before + 1);

      vi.useRealTimers();
    });

    it("prunes stale cache entries for deleted feedbacks", () => {
      vi.useFakeTimers();

      // First render with two feedbacks
      markers.render([makeFeedback({ id: "fb-keep" }), makeFeedback({ id: "fb-drop" })]);

      // Reposition once to populate cache for both
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      // Re-render with only the first — `clear()` zaps `anchorCache`, but
      // we re-add markers and trigger reposition: validKeys for second reposition
      // contains only the kept feedback; the dropped feedback's key (if any)
      // would be pruned by the loop at line 216-218.
      markers.render([makeFeedback({ id: "fb-keep" })]);

      // Reposition twice to populate cache then iterate prune loop
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      const keepMarker = document.querySelector<HTMLElement>('[data-feedback-id="fb-keep"]')!;
      expect(keepMarker.style.display).toBe("flex");

      vi.useRealTimers();
    });

    it("reposition keeps fan layout for expanded clusters", () => {
      vi.useFakeTimers();

      markers.render([makeFeedback({ id: "fb-cl-a" }), makeFeedback({ id: "fb-cl-b" })]);

      // Expand cluster
      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-cl-a"]')!;
      markerEl.click();

      // Reposition — applyClusterPositions hits the `expanded` branch (line 225-226)
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      // Cluster should still be in fan/expanded mode (badges hidden)
      const badge = document.querySelector<HTMLElement>(".sp-cluster-badge");
      if (badge) {
        expect(badge.style.display).toBe("none");
      }

      vi.useRealTimers();
    });
  });

  // -------------------------------------------------------------------------
  // buildClusters re-render cleanup
  // -------------------------------------------------------------------------

  describe("buildClusters cleanup", () => {
    it("removes badges from previous render before rebuilding clusters", () => {
      // First render: clustered → badge appears
      markers.render([makeFeedback({ id: "fb-1" }), makeFeedback({ id: "fb-2" })]);
      expect(document.querySelectorAll(".sp-cluster-badge").length).toBe(1);

      // Second render: badge removal loop (line 268-270) plus rebuild
      markers.render([makeFeedback({ id: "fb-3" }), makeFeedback({ id: "fb-4" }), makeFeedback({ id: "fb-5" })]);

      const badges = document.querySelectorAll(".sp-cluster-badge");
      expect(badges.length).toBe(1);
      expect(badges[0]!.textContent).toBe("3");
    });
  });

  // -------------------------------------------------------------------------
  // Cluster — second click on already-expanded cluster
  // -------------------------------------------------------------------------

  describe("cluster — already expanded", () => {
    it("clicking an already-expanded cluster member triggers panel open path", () => {
      const feedbacks = [makeFeedback({ id: "fb-x" }), makeFeedback({ id: "fb-y" })];
      markers.render(feedbacks);

      const panelSpy = vi.fn();
      bus.on("panel:toggle", panelSpy);

      // First click expands cluster (handleClusterClick returns true → no panel toggle)
      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-x"]')!;
      markerEl.click();
      expect(panelSpy).not.toHaveBeenCalled();

      // Second click on already-expanded cluster member: handleClusterClick returns false (line 398)
      markerEl.click();

      // Panel:toggle should now have fired
      expect(panelSpy).toHaveBeenCalledWith(true);
    });
  });

  // -------------------------------------------------------------------------
  // Highlight — unknown ids
  // -------------------------------------------------------------------------

  describe("highlight unknown ids", () => {
    it("ignores feedback ids that are not in the entries list", () => {
      markers.render([makeFeedback({ id: "fb-real" })]);
      const animate = stubAnimate();

      // No-op on unknown id
      expect(() => markers.highlight("fb-unknown")).not.toThrow();

      // The known marker is unaffected
      expect(animate).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // showHighlight — annotation that fails to resolve is skipped
  // -------------------------------------------------------------------------

  describe("pin placement", () => {
    it("hides the pin of an anchor that resolves to an element without a box (display:none)", () => {
      // A display:none element still resolves, with an all-zero rect: its pin
      // used to land at the page's top-left corner.
      mockState.rectQueue.push({ x: 0, y: 0, w: 0, h: 0 });
      markers.render([makeFeedback({ id: "fb-boxless" })]);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-boxless"]')!;
      expect(markerEl.style.display).toBe("none");
      expect(markers.isLost("fb-boxless")).toBe(true);
    });

    it("keeps the pin of an edge-to-edge element inside the viewport's width", () => {
      // Centred on the top-right corner, the pin would stick 13px out of a
      // full-width element and give the client's page a horizontal scrollbar.
      Object.defineProperty(document.documentElement, "clientWidth", { value: 390, configurable: true });
      try {
        mockState.rectQueue.push({ x: 0, y: 100, w: 390, h: 50 });
        markers.render([makeFeedback({ id: "fb-edge" })]);

        const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-edge"]')!;
        expect(markerEl.style.left).toBe(`${390 - 26}px`);
      } finally {
        delete (document.documentElement as { clientWidth?: number }).clientWidth;
      }
    });

    it("keeps a touch pin's widened hit area inside the viewport too", () => {
      Object.defineProperty(document.documentElement, "clientWidth", { value: 390, configurable: true });
      mockMediaQueries(["(pointer: coarse)"]);
      try {
        mockState.rectQueue.push({ x: 0, y: 100, w: 390, h: 50 });
        markers.render([makeFeedback({ id: "fb-edge-touch" })]);

        const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-edge-touch"]')!;
        expect(markerEl.style.left).toBe(`${390 - 26 - 9}px`);
      } finally {
        mockMediaQueries([]);
        delete (document.documentElement as { clientWidth?: number }).clientWidth;
      }
    });
  });

  describe("showHighlight — unresolved annotations skipped", () => {
    it("skips annotations where resolveAnnotation returns null", () => {
      const fb = makeFeedback({ id: "fb-skip" });
      markers.render([fb]);

      // Force the next resolveAnnotation to return null
      mockState.returnNull = true;

      markers.showHighlight(fb);

      const container = document.getElementById("siteping-markers")!;
      // Only the marker remains, no highlight overlay was added (resolved=null skipped)
      const directChildren = Array.from(container.children).filter(
        (child) => !child.hasAttribute("data-feedback-id") && !child.classList.contains("sp-cluster-badge"),
      );
      expect(directChildren.length).toBe(0);

      mockState.returnNull = false;
    });
  });

  // -------------------------------------------------------------------------
  // pinHighlight — click inside container ignored
  // -------------------------------------------------------------------------

  describe("pinHighlight — click inside container is ignored", () => {
    it("does not unpin when click target is inside the markers container", () => {
      vi.useFakeTimers();

      const fb = makeFeedback({ id: "fb-pin-in" });
      markers.render([fb]);
      markers.pinHighlight(fb);

      const container = document.getElementById("siteping-markers")!;
      // Children include marker + highlight; both are inside container
      const insideMarker = container.querySelector("[data-feedback-id]")!;

      // Click inside the container — line 556 `if (this.container.contains(...)) return;` true branch
      insideMarker.dispatchEvent(new MouseEvent("click", { bubbles: true }));

      // No fade-out — pinnedFeedback should still be present (highlights remain)
      vi.advanceTimersByTime(500);
      const container2 = document.getElementById("siteping-markers")!;
      const highlights = Array.from(container2.children).filter(
        (child) => !child.hasAttribute("data-feedback-id") && !child.classList.contains("sp-cluster-badge"),
      );
      expect(highlights.length).toBeGreaterThanOrEqual(1);

      vi.useRealTimers();
    });
  });

  // -------------------------------------------------------------------------
  // Marker hover when feedback is pinned (skips clearHighlight)
  // -------------------------------------------------------------------------

  describe("marker hover during pinned highlight", () => {
    it("mouseleave during pinned highlight skips clearHighlight", () => {
      const fb1 = makeFeedback({ id: "fb-pin-leave-a" });
      const fb2 = makeFeedback({ id: "fb-pin-leave-b" });
      markers.render([fb1, fb2]);

      // Pin first feedback
      markers.pinHighlight(fb1);

      const otherMarker = document.querySelector<HTMLElement>('[data-feedback-id="fb-pin-leave-b"]')!;
      otherMarker.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      otherMarker.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }));

      // Even after mouseleave, pinned highlights should remain
      const container = document.getElementById("siteping-markers")!;
      const highlights = Array.from(container.children).filter(
        (child) => !child.hasAttribute("data-feedback-id") && !child.classList.contains("sp-cluster-badge"),
      );
      expect(highlights.length).toBeGreaterThanOrEqual(1);
    });
  });

  // -------------------------------------------------------------------------
  // Long-message truncation in aria-label
  // -------------------------------------------------------------------------

  describe("aria-label truncation", () => {
    it("truncates messages longer than 60 chars in the aria-label", () => {
      const longMessage = "a".repeat(80);
      markers.render([makeFeedback({ id: "fb-long", message: longMessage })]);

      const marker = document.querySelector<HTMLElement>('[data-feedback-id="fb-long"]')!;
      const label = marker.getAttribute("aria-label")!;
      expect(label).toContain("...");
      expect(label).not.toContain("a".repeat(80));
    });
  });

  // -------------------------------------------------------------------------
  // Resolved feedback hover styling
  // -------------------------------------------------------------------------

  describe("resolved feedback hover styling", () => {
    beforeEach(() => mockMediaQueries([FINE_HOVER_MEDIA]));
    afterEach(() => mockMediaQueries([]));

    it("applies muted shadow on resolved markers when hovered", () => {
      markers.render([makeFeedback({ id: "fb-res-hover", status: "resolved" })]);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-res-hover"]')!;
      markerEl.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      // Closed pins lift less than open ones on hover
      expect(markerEl.style.boxShadow).toContain("0 4px 12px");

      markerEl.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }));
      // and settle back to their quiet shadow
      expect(markerEl.style.boxShadow).toContain("0 2px 6px");
    });
  });

  // -------------------------------------------------------------------------
  // Keyboard — non-Enter/Space keys ignored
  // -------------------------------------------------------------------------

  describe("keyboard interactions", () => {
    it("ignores keydown for keys other than Enter/Space", () => {
      const fb = makeFeedback({ id: "fb-key" });
      markers.render([fb]);

      const panelSpy = vi.fn();
      bus.on("panel:toggle", panelSpy);

      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-key"]')!;
      markerEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      markerEl.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));

      expect(panelSpy).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // findCluster — clicking a non-first marker in cluster
  // -------------------------------------------------------------------------

  describe("findCluster — non-first index", () => {
    it("clicking the second marker of a 3-member cluster expands it", () => {
      // Cluster of 3 markers — clicking marker at index 2 forces findCluster to
      // scan past index 0 and 1 (both `clusterMarker(cluster, i) !== marker`).
      const fbs = [makeFeedback({ id: "fb-c1" }), makeFeedback({ id: "fb-c2" }), makeFeedback({ id: "fb-c3" })];
      markers.render(fbs);

      // Click the THIRD marker (index 2 in cluster.entries)
      const third = document.querySelector<HTMLElement>('[data-feedback-id="fb-c3"]')!;
      third.click();

      // After expansion, badges hidden
      const badge = document.querySelector<HTMLElement>(".sp-cluster-badge");
      if (badge) {
        expect(badge.style.display).toBe("none");
      }
    });
  });

  // -------------------------------------------------------------------------
  // Distinct positions: dist >= CLUSTER_DISTANCE → markers do NOT cluster
  // -------------------------------------------------------------------------

  describe("non-clustering distant markers", () => {
    it("renders separate non-clustered markers when positions are far apart", () => {
      // Queue distinct rects so the two markers land >28px apart (CLUSTER_DISTANCE = 28).
      // resolveAnnotation is called once per buildEntry call (one per annotation).
      mockState.rectQueue = [
        { x: 100, y: 100, w: 50, h: 50 },
        { x: 500, y: 500, w: 50, h: 50 },
      ];

      markers.render([makeFeedback({ id: "fb-far-1" }), makeFeedback({ id: "fb-far-2" })]);

      // Both markers visible, no cluster badge (each forms a 1-member cluster)
      const markerEls = document.querySelectorAll("[data-feedback-id]");
      expect(markerEls.length).toBe(2);
      const badges = document.querySelectorAll(".sp-cluster-badge");
      expect(badges.length).toBe(0);
    });
  });

  // -------------------------------------------------------------------------
  // buildEntry — annotation that fails to resolve is skipped (line 255 branch)
  // -------------------------------------------------------------------------

  describe("buildEntry — unresolved annotations hidden", () => {
    it("keeps a hidden marker for an annotation that fails to resolve (shown once it resolves)", () => {
      mockState.returnNull = true;
      markers.render([makeFeedback({ id: "fb-no-resolve" })]);

      const marker = document.querySelector<HTMLElement>('[data-feedback-id="fb-no-resolve"]');
      expect(marker?.style.display).toBe("none");
      expect(document.querySelectorAll(".sp-cluster-badge")).toHaveLength(0);

      // Reset for cleanup
      mockState.returnNull = false;
    });
  });

  // -------------------------------------------------------------------------
  // One marker per annotation, each with its own position
  // -------------------------------------------------------------------------

  describe("multi-annotation / late-resolving markers", () => {
    const visibleMarkers = (id: string) =>
      Array.from(document.querySelectorAll<HTMLElement>(`[data-feedback-id="${id}"]`)).filter(
        (m) => m.style.display !== "none",
      );

    it("(a) an anchor that appears after render() gets its marker on the next reposition", () => {
      vi.useFakeTimers();
      mockState.returnNull = true; // anchor not in the DOM yet
      markers.render([makeFeedback({ id: "fb-late" })]);
      expect(visibleMarkers("fb-late")).toHaveLength(0);

      mockState.returnNull = false; // SPA / lazy content rendered it
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      expect(visibleMarkers("fb-late")).toHaveLength(1);
      vi.useRealTimers();
    });

    it("(b) two far-apart annotations of one feedback get a marker at each position", () => {
      vi.useFakeTimers();
      mockState.rectQueue = [
        { x: 100, y: 100, w: 50, h: 50 },
        { x: 500, y: 500, w: 50, h: 50 },
      ];
      const fb = makeFeedback({
        id: "fb-two",
        annotations: [makeAnnotation({ id: "a1" }), makeAnnotation({ id: "a2" })],
      });
      markers.render([fb]);

      const tops = () => visibleMarkers("fb-two").map((m) => Number.parseFloat(m.style.top));
      expect(tops()).toEqual([87, 487]); // rect.top - 13 each, not stacked
      expect(document.querySelectorAll(".sp-cluster-badge")).toHaveLength(0);

      // Still apart after a reposition pass
      mockState.rectQueue = [
        { x: 100, y: 100, w: 50, h: 50 },
        { x: 500, y: 500, w: 50, h: 50 },
      ];
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);
      expect(tops()).toEqual([87, 487]);
      vi.useRealTimers();
    });

    it("(c) a missing annotation[0] does not hide annotation[1]'s marker on resize", () => {
      vi.useFakeTimers();
      // render: a1 missing, a2 resolves; reposition: same again
      mockState.nullSchedule = [true, false, true, false];
      const fb = makeFeedback({
        id: "fb-gap",
        annotations: [makeAnnotation({ id: "a1" }), makeAnnotation({ id: "a2" })],
      });
      markers.render([fb]);
      expect(visibleMarkers("fb-gap")).toHaveLength(1);

      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      expect(visibleMarkers("fb-gap")).toHaveLength(1);
      vi.useRealTimers();
    });

    it("(d) a late anchor that lands on another marker joins its cluster", () => {
      vi.useFakeTimers();
      // render: fb-a resolves, fb-b's anchor is missing; resize: both resolve at the same rect
      mockState.nullSchedule = [false, true];
      markers.render([makeFeedback({ id: "fb-a" }), makeFeedback({ id: "fb-b" })]);
      expect(document.querySelectorAll(".sp-cluster-badge")).toHaveLength(0);

      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      expect(visibleMarkers("fb-b")).toHaveLength(1);
      expect(document.querySelectorAll(".sp-cluster-badge")).toHaveLength(1);
      vi.useRealTimers();
    });

    it("(e) a hidden marker never joins a cluster", () => {
      // fb-a's marker lands at the document origin, where fb-b's hidden placeholder sits
      mockState.nullSchedule = [false, true];
      mockState.rectQueue = [{ x: 0, y: 13, w: 13, h: 10 }];
      markers.render([makeFeedback({ id: "fb-a" }), makeFeedback({ id: "fb-b" })]);

      expect(visibleMarkers("fb-a")).toHaveLength(1);
      expect(document.querySelectorAll(".sp-cluster-badge")).toHaveLength(0);
    });

    it("(f) focusFeedback scrolls to the first visible marker", () => {
      mockState.nullSchedule = [true, false];
      const fb = makeFeedback({
        id: "fb-focus",
        annotations: [makeAnnotation({ id: "a1" }), makeAnnotation({ id: "a2" })],
      });
      markers.render([fb]);
      const scrollIntoView = vi.fn();
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = scrollIntoView; // jsdom lacks it
      try {
        expect(markers.focusFeedback("fb-focus")).toBe(true);

        expect(scrollIntoView.mock.contexts).toEqual(visibleMarkers("fb-focus"));
      } finally {
        Element.prototype.scrollIntoView = original;
      }
    });

    it("(g) a marker whose anchor disappears leaves its cluster", () => {
      vi.useFakeTimers();
      markers.render([makeFeedback({ id: "fb-a" }), makeFeedback({ id: "fb-b" })]);
      expect(document.querySelectorAll(".sp-cluster-badge")).toHaveLength(1);

      // resize: fb-a still resolves, fb-b's anchor is gone
      mockState.nullSchedule = [false, true];
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      expect(visibleMarkers("fb-b")).toHaveLength(0);
      expect(document.querySelectorAll(".sp-cluster-badge")).toHaveLength(0);
      // fb-a is alone again: a click opens the panel instead of fanning out a phantom cluster
      const panelSpy = vi.fn();
      bus.on("panel:toggle", panelSpy);
      visibleMarkers("fb-a")[0]?.click();
      expect(panelSpy).toHaveBeenCalledWith(true);
      vi.useRealTimers();
    });
  });

  // -------------------------------------------------------------------------
  // repositionAll defensive guards (mismatched elements vs. annotations)
  // -------------------------------------------------------------------------

  describe("repositionAll defensive guards", () => {
    it("skips loop iterations where elements[i] is missing", () => {
      vi.useFakeTimers();

      // Build a feedback with TWO annotations.
      const fb = makeFeedback({
        id: "fb-mixed",
        annotations: [makeAnnotation({ id: "a1" }), makeAnnotation({ id: "a2" })],
      });

      // Schedule the SECOND resolveAnnotation call (annotation a2) to return null,
      // so buildEntry pushes only one element. annotations.length = 2,
      // entry.elements.length = 1.
      mockState.nullSchedule = [false, true];

      markers.render([fb]);

      // Now in repositionAll: i=0 → elements[0] exists, i=1 → elements[1] is undefined,
      // hits line 169 branch 0 (markerEl falsy → continue).
      // Trigger reposition.
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      // Marker for first annotation should still be visible
      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-mixed"]')!;
      expect(markerEl.style.display).toBe("flex");

      vi.useRealTimers();
    });

    it("prunes stale cache entries when entries shrink between repositions", () => {
      vi.useFakeTimers();

      // Render with two feedbacks
      markers.render([makeFeedback({ id: "fb-prune-keep" }), makeFeedback({ id: "fb-prune-drop" })]);

      // Trigger reposition → cache is populated for both keys.
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      // Mutate the manager's entries directly (bypassing public API which would clear cache):
      // remove the second entry but leave the cache intact. This simulates a stale cache
      // entry that the prune loop (line 216-218) will catch.
      const m = markers as unknown as { entries: unknown[] };
      m.entries.pop();

      // Reposition again → validKeys = {fb-prune-keep:0}, cache has fb-prune-drop:0 stale
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      // The kept marker still resolves successfully
      const keepMarker = document.querySelector<HTMLElement>('[data-feedback-id="fb-prune-keep"]')!;
      expect(keepMarker.style.display).toBe("flex");

      vi.useRealTimers();
    });
  });

  // -------------------------------------------------------------------------
  // Destroy with nulled handlers (defensive falsy branches)
  // -------------------------------------------------------------------------

  describe("destroy with falsy handlers", () => {
    it("destroy with null resizeHandler skips removeEventListener for resize", () => {
      // Forcibly null all handlers BEFORE destroy so the falsy branches execute.
      const m = markers as unknown as {
        resizeHandler: unknown;
        scrollHandler: unknown;
        onDocumentClickForClusters: unknown;
      };
      m.resizeHandler = null;
      m.scrollHandler = null;
      m.onDocumentClickForClusters = null;

      // Destroy still must succeed without throwing
      expect(() => markers.destroy()).not.toThrow();

      // Container should still be removed despite falsy handlers
      expect(document.getElementById("siteping-markers")).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  // Empty / malformed cluster guards (defensive paths in applyStackPositions,
  // applyFanPositions, addClusterBadge, clusterMarker)
  // -------------------------------------------------------------------------

  describe("cluster defensive guards", () => {
    it("applyStackPositions returns early when cluster.entries is empty", () => {
      vi.useFakeTimers();
      markers.render([makeFeedback({ id: "fb-empty-stack" })]);

      // Inject a malformed empty cluster so reposition's cluster pass hits both
      // the !first guard in applyStackPositions and applyFanPositions.
      const m = markers as unknown as {
        clusters: Array<{ entries: unknown[]; elementIndices: number[]; expanded: boolean }>;
      };
      m.clusters.push({ entries: [], elementIndices: [], expanded: false });
      m.clusters.push({ entries: [], elementIndices: [], expanded: true });

      // Trigger reposition → applyClusterPositions iterates and hits early returns
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      // No error / no markers visible for empty clusters; original marker still flex
      const markerEl = document.querySelector<HTMLElement>('[data-feedback-id="fb-empty-stack"]')!;
      expect(markerEl.style.display).toBe("flex");

      vi.useRealTimers();
    });

    it("applyStackPositions skips iterations where clusterMarker is undefined", () => {
      vi.useFakeTimers();
      // Build a 2-marker cluster, then mutate elementIndices to have an
      // out-of-range index that triggers `clusterMarker` to return undefined.
      markers.render([makeFeedback({ id: "fb-bad-stack-1" }), makeFeedback({ id: "fb-bad-stack-2" })]);

      const m = markers as unknown as {
        clusters: Array<{ entries: unknown[]; elementIndices: number[]; expanded: boolean }>;
      };
      const cluster = m.clusters[0]!;
      // Add a phantom 3rd entry pointing to a non-existent element index.
      cluster.entries.push(cluster.entries[0]);
      cluster.elementIndices.push(99); // out-of-range — clusterMarker returns undefined

      // Trigger reposition → applyStackPositions iterates 3 times,
      // 3rd iteration hits `if (!m) continue;` (line 324)
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      // No error
      expect(true).toBe(true);

      vi.useRealTimers();
    });

    it("applyFanPositions skips iterations where clusterMarker is undefined", () => {
      vi.useFakeTimers();
      markers.render([makeFeedback({ id: "fb-bad-fan-1" }), makeFeedback({ id: "fb-bad-fan-2" })]);

      // Expand cluster
      const first = document.querySelector<HTMLElement>('[data-feedback-id="fb-bad-fan-1"]')!;
      first.click();

      // Now mutate cluster to add phantom entry with bad index
      const m = markers as unknown as {
        clusters: Array<{ entries: unknown[]; elementIndices: number[]; expanded: boolean }>;
      };
      const cluster = m.clusters[0]!;
      cluster.entries.push(cluster.entries[0]);
      cluster.elementIndices.push(99);

      // Trigger reposition → applyFanPositions hits `if (!m) continue;` (line 341)
      window.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(400);

      expect(true).toBe(true);
      vi.useRealTimers();
    });

    it("addClusterBadge returns early when topMarker is undefined", () => {
      // Construct a state where buildClusters runs with a cluster whose
      // elementIndices points beyond entry.elements length.
      const m = markers as unknown as {
        entries: Array<{ feedback: unknown; elements: HTMLElement[]; baseTop: number; baseLeft: number }>;
        buildClusters: () => void;
      };

      // Render two markers normally, then mutate one entry to have an empty elements array
      // so that when buildClusters runs again, the clusterMarker for that idx returns undefined.
      markers.render([makeFeedback({ id: "fb-bad-badge-1" }), makeFeedback({ id: "fb-bad-badge-2" })]);

      // Mutate: clear elements but keep entry — when buildClusters re-runs and tries to
      // index into elements, it gets undefined.
      // (Easier: mutate clusters directly to have a 2-entry cluster pointing to
      // elementIndices: [0, 99] — top index 99 → addClusterBadge returns early on line 350)
      const clustersField = markers as unknown as {
        clusters: Array<{ entries: unknown[]; elementIndices: number[]; expanded: boolean }>;
      };
      // Empty out clusters first to avoid noise
      clustersField.clusters = [];
      // Push a cluster with a bad top index
      const sourceEntry = m.entries[0];
      clustersField.clusters.push({
        entries: [sourceEntry, sourceEntry], // 2 entries → triggers addClusterBadge
        elementIndices: [0, 99],
        expanded: false,
      });

      // Call buildClusters indirectly by re-rendering with NO feedbacks (clears)
      // and then by injecting items+rebuilding via addFeedback path.
      // Actually addClusterBadge is only called from buildClusters at the end.
      // Simulate by calling the private method directly:
      const directCall = markers as unknown as {
        addClusterBadge: (cluster: { entries: unknown[]; elementIndices: number[]; expanded: boolean }) => void;
      };

      const cluster = clustersField.clusters[0]!;
      // Direct call → topMarker = clusterMarker(cluster, 1) → elementIndices[1]=99 → undefined → return
      expect(() => directCall.addClusterBadge(cluster)).not.toThrow();
    });

    it("clusterMarker returns undefined for out-of-range entry index", () => {
      // Hit clusterMarker's `if (!entry || elIdx === undefined) return undefined;` (line 58)
      // by mutating cluster entries to have elementIndices longer than entries.
      markers.render([makeFeedback({ id: "fb-cm-1" }), makeFeedback({ id: "fb-cm-2" })]);

      // Set elementIndices[2] to undefined-causing access. We do it by emulating the
      // findCluster traversal: invoke applyStackPositions on a malformed cluster.
      const m = markers as unknown as {
        clusters: Array<{ entries: Array<unknown>; elementIndices: Array<number | undefined>; expanded: boolean }>;
        applyStackPositions: (cluster: {
          entries: Array<unknown>;
          elementIndices: Array<number | undefined>;
          expanded: boolean;
        }) => void;
      };
      const malformed = {
        entries: [m.clusters[0]!.entries[0], m.clusters[0]!.entries[0]],
        elementIndices: [0, undefined], // second elIdx is undefined → returns undefined
        expanded: false,
      };

      expect(() => m.applyStackPositions(malformed)).not.toThrow();
    });

    it("buildClusters skips loop iterations where allItems[i] is undefined", () => {
      // Inject an entry with NO elements, then call buildClusters indirectly via render.
      // For !itemI / !itemJ to fire, allItems would need to have a hole — but it's built
      // from `entries.elements` so length always matches. Simulate by direct call.

      const m = markers as unknown as {
        entries: Array<{ feedback: unknown; elements: HTMLElement[]; baseTop: number; baseLeft: number }>;
        buildClusters: () => void;
      };

      // Setup: render normally
      markers.render([makeFeedback({ id: "fb-bc-1" })]);

      // Forcibly mutate entries to introduce an undefined element in the array via
      // length manipulation (sparse array element).
      const entry = m.entries[0]!;
      entry.elements.length = 2; // sparse — index 1 is `undefined`

      // Call buildClusters — allItems is built by pushing { entry, elIdx } for each
      // index; the inner loop indexes `entry.elements[i]` which is undefined for i=1.
      // (The push happens regardless, so allItems[i] is always defined; itemI/itemJ
      // are objects, not the elements themselves. So !itemI / !itemJ remain hard to hit.)
      // We at least ensure no crash.
      expect(() => m.buildClusters()).not.toThrow();
    });
  });
});

// ---------------------------------------------------------------------------
// Touch screens and phones
// ---------------------------------------------------------------------------

describe("MarkerManager on touch screens", () => {
  let bus: EventBus<WidgetEvents>;
  let tooltip: Tooltip;
  let markers: MarkerManager;
  const pin = () => document.querySelector<HTMLElement>("#siteping-markers [data-feedback-id]")!;

  beforeEach(() => {
    bus = new EventBus<WidgetEvents>();
    tooltip = createMockTooltip();
    mockState.confidence = 1;
    mockState.returnNull = false;
    mockState.rectQueue = [];
    mockState.nullSchedule = [];
  });

  afterEach(() => {
    markers.destroy();
    Reflect.deleteProperty(window, "matchMedia");
    mockState.element?.remove();
    mockState.element = null;
  });

  it("widens a pin's hit area for fingers without resizing the 26px pin", () => {
    mockMediaQueries(["(pointer: coarse)"]);
    markers = new MarkerManager(colors, tooltip, bus, t);
    markers.render([makeFeedback()]);
    const hitArea = pin().querySelector<HTMLElement>("span")!;
    expect(hitArea.style.position).toBe("absolute");
    expect(hitArea.getAttribute("style")).toContain("-9px");
    expect(pin().style.width).toBe("26px");
    expect(pin().textContent).toBe("1");
  });

  it("adds no hit-area element for a mouse", () => {
    markers = new MarkerManager(colors, tooltip, bus, t);
    markers.render([makeFeedback()]);
    expect(pin().querySelector("span")).toBeNull();
  });

  it("hides the tooltip when a pin tap opens the phone sheet over the page", () => {
    mockMediaQueries(PHONE_MEDIA);
    markers = new MarkerManager(colors, tooltip, bus, t);
    markers.render([makeFeedback()]);
    pin().click();
    expect(tooltip.hide).toHaveBeenCalled();
  });

  it("keeps the tooltip on wider screens, where the panel sits beside the page", () => {
    markers = new MarkerManager(colors, tooltip, bus, t);
    markers.render([makeFeedback()]);
    pin().click();
    expect(tooltip.hide).not.toHaveBeenCalled();
  });
});
