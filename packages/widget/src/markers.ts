import {
  type AnchorData,
  type FeedbackResponse,
  type FeedbackStatus,
  isClosedStatus,
  type RectData,
} from "@siteping/core";
import { EASE_OUT, Z_INDEX_MAX } from "./constants.js";
import { type ResolvedAnnotation, resolveAnnotation } from "./dom/resolver.js";
import { classifyVisibility, isVisibilityHidden } from "./dom/visibility.js";
import { el, focusRing, setText } from "./dom-utils.js";
import type { EventBus, WidgetEvents } from "./events.js";
import { isolateFromHost } from "./host-isolation.js";
import { getStatusLabel, getTypeLabel, type TFunction, tWithParams } from "./i18n/index.js";
import { getTypeColor, SYSTEM_FONT, type ThemeColors } from "./styles/theme.js";
import type { Tooltip } from "./tooltip.js";
import { canHover, isCoarsePointer, isCompactViewport, prefersReducedMotion } from "./viewport.js";

type Annotation = FeedbackResponse["annotations"][number];

function toAnchorData(a: Annotation): AnchorData {
  return {
    cssSelector: a.cssSelector,
    xpath: a.xpath,
    textSnippet: a.textSnippet,
    elementTag: a.elementTag,
    elementId: a.elementId ?? undefined,
    textPrefix: a.textPrefix,
    textSuffix: a.textSuffix,
    fingerprint: a.fingerprint,
    neighborText: a.neighborText,
    anchorKey: a.anchorKey ?? null,
  };
}

function toRectData(a: Annotation): RectData {
  return { xPct: a.xPct, yPct: a.yPct, wPct: a.wPct, hPct: a.hPct };
}

/** Half of the 26px marker diameter — used for centering on anchor corner. */
const MARKER_OFFSET = 13;
const MARKER_SIZE = 26;
/** Extra hit area around a pin on touch screens (a finger needs ~44px). */
const HIT_SLOP = 9;

interface PinLook {
  bg: string;
  /** `border-color`: one value, or four for a partial ring. */
  ring: string;
  color: string;
  shadow: string;
  hoverShadow: string;
}

/** Lifted off the page: a hairline edge and a short drop, deeper under the hover zoom. */
const PIN_SHADOW = "0 0 0 0.5px rgba(0, 0, 0, 0.12), 0 3px 8px rgba(0, 0, 0, 0.22)";
const PIN_HOVER_SHADOW = "0 0 0 0.5px rgba(0, 0, 0, 0.12), 0 6px 16px rgba(0, 0, 0, 0.28)";

/**
 * An open pin's fill under its white numeral, per type, in the dark scheme.
 * The dark palette's type colours are pastels that read on dark grounds but
 * not under white text; these deeper tones (the light palette's) keep the
 * numeral at 4.5:1 or more in both schemes.
 */
const DARK_PIN_FILLS: Record<string, string> = {
  question: "#2563eb",
  change: "#b45309",
  bug: "#d01f1f",
  other: "#5b6778",
};

/**
 * Closed pins (resolved, wont_fix) are a quiet material disc with a grey
 * glyph, per scheme; the glyph tells them apart. The check is text and
 * reads 4.5:1; the slash is a 2px mark and needs 3:1, so it is lighter.
 */
const CLOSED_PINS = {
  light: { bg: "rgba(255, 255, 255, 0.94)", ring: "#ffffff", check: "#636366", slash: "#8e8e93" },
  dark: { bg: "rgba(44, 44, 46, 0.94)", ring: "#48484a", check: "#c7c7cc", slash: "#aeaeb2" },
} as const;
const CLOSED_SHADOW = "0 0 0 0.5px rgba(0, 0, 0, 0.12), 0 2px 6px rgba(0, 0, 0, 0.14)";
const CLOSED_HOVER_SHADOW = "0 0 0 0.5px rgba(0, 0, 0, 0.12), 0 4px 12px rgba(0, 0, 0, 0.18)";

/**
 * A pin's look per status, in the dashboard's status language: the shape, not
 * colour alone, tells the four apart (#302). Open pins are filled with their
 * type's colour under a white numeral and a white edge. In-progress pins keep
 * their number on a tint of their colour instead, and fade half their ring (the
 * dashboard's half-filled ◐). Closed pins are muted: a check for `resolved`, a
 * slash (⊘) for `wont_fix`, never a check, since a declined request isn't a fix.
 */
function pinLook(status: FeedbackStatus, type: string, colors: ThemeColors): PinLook {
  const dark = colors.scheme === "dark";
  if (isClosedStatus(status)) {
    const closed = CLOSED_PINS[colors.scheme];
    return {
      bg: closed.bg,
      ring: closed.ring,
      color: status === "wont_fix" ? closed.slash : closed.check,
      shadow: CLOSED_SHADOW,
      hoverShadow: CLOSED_HOVER_SHADOW,
    };
  }
  const typeColor = getTypeColor(type, colors);
  if (status === "in_progress") {
    // The tint sits on the scheme's row colour; the faded half of the ring
    // mixes toward it too, so it reads as the same disc, half drawn.
    const { row } = colors.surface;
    const faded = `color-mix(in srgb, ${typeColor} 35%, ${row})`;
    return {
      bg: `color-mix(in srgb, ${typeColor} ${dark ? 18 : 14}%, ${row})`,
      ring: `${typeColor} ${typeColor} ${faded} ${faded}`,
      // Light: the type colour pushed toward black reads 4.5:1 on its tint;
      // dark: the pastel itself does.
      color: dark ? typeColor : `color-mix(in srgb, ${typeColor} 80%, #000000)`,
      shadow: PIN_SHADOW,
      hoverShadow: PIN_HOVER_SHADOW,
    };
  }
  return {
    bg: dark ? (DARK_PIN_FILLS[type] ?? DARK_PIN_FILLS.other ?? typeColor) : typeColor,
    ring: "#ffffff",
    color: "#ffffff",
    shadow: PIN_SHADOW,
    hoverShadow: PIN_HOVER_SHADOW,
  };
}

interface MarkerPos {
  top: number;
  left: number;
  /** Screen coordinates and `position: fixed`, for an anchor the page's scroll leaves in place. */
  fixed: boolean;
}

/** `will-change` values that make an element the containing block of its fixed descendants. */
const FIXED_CONTAINER_HINTS = new Set([
  "transform",
  "translate",
  "rotate",
  "scale",
  "perspective",
  "filter",
  "backdrop-filter",
  "contain",
]);

/**
 * Whether an element is the containing block of its `position: fixed`
 * descendants, which then move with it rather than stay on the screen: a
 * transform, a filter, layout or paint containment, or `will-change` promising
 * one. The spec exempts a filter on the root element.
 */
function containsFixed(element: Element, style: CSSStyleDeclaration): boolean {
  const isSet = (property: string) => !["", "none"].includes(style.getPropertyValue(property));
  if (["transform", "translate", "rotate", "scale", "perspective"].some(isSet)) return true;
  // The prefixed name for Safari before 18.
  if (element !== document.documentElement && ["filter", "backdrop-filter", "-webkit-backdrop-filter"].some(isSet)) {
    return true;
  }
  if (/\b(?:layout|paint|strict|content)\b/.test(style.getPropertyValue("contain"))) return true;
  if (style.getPropertyValue("content-visibility") === "auto") return true;
  return style
    .getPropertyValue("will-change")
    .split(",")
    .some((hint) => FIXED_CONTAINER_HINTS.has(hint.trim()));
}

/**
 * Whether the page's scroll leaves an element where it is on the screen: it
 * sits in a `position: fixed` box (a header, a cookie bar, an open menu)
 * fixed to the viewport. A fixed box inside a transformed one moves with that
 * one instead, so the walk goes on up from there. It follows the flat tree,
 * as layout does: a slotted element's slot, a shadow root's host. One
 * `position` read per ancestor; the rest only above a fixed box.
 *
 * `position: sticky` does not count: it holds still only once stuck, and its
 * pin catches up on the next pass, as before.
 */
function isFixedOnScreen(element: Element): boolean {
  let fixed = false;
  for (let node: Element | null = element; node; ) {
    const style = getComputedStyle(node);
    if (fixed && containsFixed(node, style)) fixed = false;
    if (style.position === "fixed") fixed = true;
    const parent: ParentNode | null = node.parentNode;
    node = node.assignedSlot ?? (parent instanceof ShadowRoot ? parent.host : node.parentElement);
  }
  return fixed;
}

/**
 * Convert a resolved rect to a marker position: centred on the rect's
 * top-right corner, but kept inside the viewport's width when the rect
 * itself is, so a pin on an edge-to-edge element never widens the client's
 * page (a horizontal scrollbar on a phone). Document coordinates, or screen
 * ones for an anchor in a fixed box: a document position travels with the
 * page until the next pass puts the pin back on its anchor (#574).
 */
function markerPosition(rect: DOMRect, fixed: boolean): MarkerPos {
  const viewportRight = document.documentElement.clientWidth;
  // On touch screens the pin's widened hit area counts too.
  const reach = MARKER_SIZE + (isCoarsePointer() ? HIT_SLOP : 0);
  let left = rect.right - MARKER_OFFSET;
  if (rect.right <= viewportRight) left = Math.min(left, viewportRight - reach);
  return {
    top: Math.max(0, rect.top + (fixed ? 0 : window.scrollY) - MARKER_OFFSET),
    left: Math.max(0, left) + (fixed ? 0 : window.scrollX),
    fixed,
  };
}

/** An anchor that resolved to an element without a box (display:none) has no place for a pin. */
const hasBox = (rect: DOMRect): boolean => rect.width > 0 || rect.height > 0;

/**
 * Whether a resolved anchor has a place for a pin: it has a box, and
 * `visibility` does not hide it. A closed menu hidden with
 * `visibility: hidden` keeps its geometry, and a pin drawn from it would sit
 * on whatever the page shows there instead.
 */
const isPinnable = (resolved: Pick<ResolvedAnnotation, "element" | "rect">): boolean =>
  hasBox(resolved.rect) && !isVisibilityHidden(resolved.element);

/**
 * An anchor worth resolving again after a layout change: no box, or hidden
 * with `visibility`. A twin the page now shows may exist (#171), whichever
 * way the page hides the other one.
 */
const isOutOfSight = (element: Element): boolean =>
  classifyVisibility(element) === "hidden" || isVisibilityHidden(element);

/**
 * Events after which a host may show or hide an anchor without touching the
 * DOM tree: a class or attribute flipped by a click or a key (a menu opening,
 * Escape closing it), focus moving into a menu that opens on focus, and the
 * end of the fade that follows. A menu shown by `:hover` alone, with no
 * transition, sends none of these: its pin waits for the next pass.
 */
const PAINT_EVENTS = ["click", "keyup", "focusin", "transitionend", "animationend"] as const;

interface MarkerEntry {
  feedback: FeedbackResponse;
  /**
   * One marker per annotation, index-aligned with `feedback.annotations` —
   * hidden (display:none) while its anchor doesn't resolve, so an anchor that
   * appears later (SPA, lazy content) gets its marker on the next reposition.
   */
  elements: HTMLElement[];
  /** Document position of each marker (same index) — annotations can be far apart. */
  positions: MarkerPos[];
}

interface Cluster {
  entries: MarkerEntry[];
  elementIndices: number[];
  expanded: boolean;
}

/** Get the i-th marker element from a cluster. */
function clusterMarker(cluster: Cluster, i: number): HTMLElement | undefined {
  const entry = cluster.entries[i];
  const elIdx = cluster.elementIndices[i];
  if (!entry || elIdx === undefined) return undefined;
  return entry.elements[elIdx];
}

/** Position of a cluster's first marker — the anchor point for stack/fan layout. */
function clusterBase(cluster: Cluster): MarkerPos | undefined {
  const elIdx = cluster.elementIndices[0];
  return elIdx === undefined ? undefined : cluster.entries[0]?.positions[elIdx];
}

/** Whether a marker is on the page — an unresolved anchor's marker stays `display:none`. */
const isShown = (marker: HTMLElement): boolean => marker.style.display !== "none";

/**
 * Play a marker animation through the Web Animations API. Markers live in the
 * page's DOM, outside the Shadow root whose stylesheet defines the widget's
 * `@keyframes` (and `--sp-*` variables), so a CSS `animation` naming them never
 * played; keyframes passed to `animate()` need no stylesheet, which a strict
 * CSP would block anyway. Skipped under `prefers-reduced-motion`, and where
 * `animate` is missing (jsdom).
 */
function play(element: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions): void {
  if (!prefersReducedMotion() && typeof element.animate === "function") element.animate(keyframes, options);
}

const HIGHLIGHT_FADE = 200;
const REPOSITION_DEBOUNCE = 200;
/** Back-off between full re-resolutions of an anchor that resolved hidden or
 * orphaned, on mutation ticks (resize bypasses it — see hiddenRecheckAt). */
const HIDDEN_RECHECK_MS = 3000;
const LOW_CONFIDENCE_THRESHOLD = 0.7;
const CLUSTER_DISTANCE = 28;
const FAN_SPACING = 32;

/**
 * Numbered markers on the page for each feedback annotation.
 *
 * Cluster system: click-to-expand (same pattern as Google Maps / Spiderfier).
 * Hover is only used for tooltip/scale on individual markers — never for expansion.
 */
export class MarkerManager {
  private container: HTMLElement;
  private entries: MarkerEntry[] = [];
  private highlightElements: HTMLElement[] = [];
  private pinnedFeedback: FeedbackResponse | null = null;
  private onDocumentClick: ((e: MouseEvent) => void) | null = null;
  private repositionTimer: number | null = null;
  private mutationObserver: MutationObserver | null = null;
  private scrollHandler: (() => void) | null = null;
  private paintHandler: ((e: Event) => void) | null = null;
  private resizeHandler: (() => void) | null = null;
  /**
   * The element each annotation last resolved to, with that resolution's
   * confidence and strategy: the fast path recomputes the rect from the live
   * element and keeps the verdict, so a low-confidence pin keeps its
   * "approximate position" warning past the first cache hit (#304).
   */
  private anchorCache = new Map<string, Omit<ResolvedAnnotation, "element" | "rect"> & { ref: WeakRef<Element> }>();
  /** Whether a resize/mutation happened since the last reposition pass —
   * the only triggers that can flip an anchor's visibility (responsive
   * breakpoint, SPA re-render). Pure scroll ticks keep the fast path. */
  private pendingLayoutChange = false;
  /** Resize specifically — the breakpoint-flip event: it bypasses the
   * hidden-anchor re-resolution throttle below. */
  private pendingResize = false;
  /** Per-annotation back-off after a resolution concluded "hidden" or
   * "orphaned": mutation ticks recur every ~200ms on busy SPAs, and
   * re-resolving an annotation in a collapsed accordion each tick is
   * provably-redundant sweep work. Resize clears the back-off. */
  private hiddenRecheckAt = new Map<string, number>();
  private clusters: Cluster[] = [];
  private onDocumentClickForClusters: ((e: MouseEvent) => void) | null = null;
  /** Last `openCount` broadcast via `markers:changed` (-1 = never emitted). */
  private lastOpenCount = -1;

  get count(): number {
    return this.entries.length;
  }

  get openCount(): number {
    let count = 0;
    for (const entry of this.entries) {
      // Anything not closed (open, in_progress) still needs attention.
      if (!isClosedStatus(entry.feedback.status)) count++;
    }
    return count;
  }

  constructor(
    private readonly colors: ThemeColors,
    private readonly tooltip: Tooltip,
    private readonly bus: EventBus<WidgetEvents>,
    private readonly t: TFunction,
    private readonly liveRegion: HTMLElement | null = null,
  ) {
    this.container = el("div", {
      style: `position:absolute;top:0;left:0;pointer-events:none;z-index:${Z_INDEX_MAX - 1};`,
    });
    this.container.id = "siteping-markers";
    isolateFromHost(this.container);
    document.body.appendChild(this.container);

    this.bus.on("annotations:toggle", (visible) => {
      this.container.style.display = visible ? "block" : "none";
    });

    this.resizeHandler = () => this.scheduleReposition("resize");
    window.addEventListener("resize", this.resizeHandler, { passive: true });

    this.scrollHandler = () => this.scheduleReposition("scroll");
    window.addEventListener("scroll", this.scrollHandler, { passive: true, capture: true });

    // A host that opens a menu flips a class or an attribute: no scroll, no
    // resize, no child-list mutation. Without this pass a pin inside the menu
    // would wait for the next scroll to appear, and to go away again. It is a
    // scroll-grade pass: boxes and `visibility` are read from the cached
    // anchors, nothing is re-resolved. Capture phase, as a host modal may stop
    // these events from bubbling. Pins and tooltip are skipped, as a pass moves
    // them; the popup and the annotation overlay cost one harmless pass.
    this.paintHandler = (e) => {
      const target = e.target;
      if (target instanceof Node && (this.container.contains(target) || this.tooltip.contains(target))) return;
      this.scheduleReposition("scroll");
    };
    for (const type of PAINT_EVENTS) {
      document.addEventListener(type, this.paintHandler, { passive: true, capture: true });
    }

    // Re-resolve after DOM changes (SPA, lazy-load).
    // Filter out widget-owned mutations and skip batches with only irrelevant
    // changes. Filtering short-circuits at the first non-widget mutation, so
    // even large batches stop after one DOM walk.
    //
    // The filter is applied unconditionally — earlier versions had a >20-batch
    // fast-path that skipped filtering, but that lets reposition self-trigger
    // when `repositionAll` re-renders the pinned highlight (showHighlight
    // appends N elements to `this.container`); a host page churning lots of
    // DOM (infinite scroll) would then loop at the 200ms debounce interval.
    this.mutationObserver = new MutationObserver((mutations) => {
      let hasRelevantMutation = false;
      for (const m of mutations) {
        if (this.container.contains(m.target) || this.tooltip.contains(m.target)) continue;
        hasRelevantMutation = true;
        break;
      }
      if (hasRelevantMutation) this.scheduleReposition("mutation");
    });
    this.mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: false,
      characterData: false,
    });

    // Capture phase: the widget's other surfaces (FAB, panel, popup) stop
    // `click` from bubbling to the document, and must still collapse clusters.
    this.onDocumentClickForClusters = (e: MouseEvent) => {
      if (this.container.contains(e.target as Node)) return;
      this.collapseAllClusters();
    };
    document.addEventListener("click", this.onDocumentClickForClusters, true);
  }

  private scheduleReposition(cause: "scroll" | "mutation" | "resize" = "mutation"): void {
    // Record the cause even when a tick is already pending — the pending
    // pass must honor the strongest cause seen since it was scheduled.
    if (cause !== "scroll") this.pendingLayoutChange = true;
    if (cause === "resize") this.pendingResize = true;
    if (this.repositionTimer) return;
    if ("requestIdleCallback" in window) {
      this.repositionTimer = window.requestIdleCallback(
        () => {
          this.repositionTimer = null;
          this.repositionAll();
        },
        { timeout: REPOSITION_DEBOUNCE + 100 },
      );
    } else {
      this.repositionTimer = +setTimeout(() => {
        this.repositionTimer = null;
        this.repositionAll();
      }, REPOSITION_DEBOUNCE);
    }
  }

  private repositionAll(): void {
    // Only resize/mutation ticks re-check cached anchors' visibility: a
    // responsive breakpoint flip can leave the cached element display:none
    // while its twin became the rendered copy (#171) — but re-checking on
    // every scroll tick would turn a legitimately-hidden anchor (collapsed
    // accordion) into a full re-resolution per scroll event.
    const recheckVisibility = this.pendingLayoutChange;
    const resizeTick = this.pendingResize;
    this.pendingLayoutChange = false;
    this.pendingResize = false;
    // A resize is the responsive breakpoint flip — every hidden-anchor
    // back-off is void, the visible twin may exist right now.
    if (resizeTick) this.hiddenRecheckAt.clear();
    const now = Date.now();

    // Reposition ticks recur every ~200ms on mutation-heavy pages; several
    // drifted/hidden anchors must not each pay a full tag sweep per tick.
    // Budget-starved annotations simply retry on the next natural tick.
    const scanBudget = { remaining: 2, starved: false };

    // Build set of valid keys to prune stale cache entries afterwards.
    const validKeys = new Set<string>();
    // A marker appearing or disappearing changes which markers cluster.
    let visibilityChanged = false;
    // So does one turning fixed on screen or back (a header pinned on scroll).
    let regroup = false;

    for (const entry of this.entries) {
      for (let i = 0; i < entry.feedback.annotations.length; i++) {
        const markerEl = entry.elements[i];
        if (!markerEl) continue;

        const annotation = entry.feedback.annotations[i];
        if (!annotation) continue;
        const cacheKey = `${entry.feedback.id}:${i}`;
        validKeys.add(cacheKey);

        // Try cached element first to avoid full resolution chain.
        const cached = this.anchorCache.get(cacheKey);
        const cachedEl = cached?.ref.deref();
        let resolved: ReturnType<typeof resolveAnnotation>;

        const backedOff = (this.hiddenRecheckAt.get(cacheKey) ?? 0) > now;
        const cacheUsable = cachedEl?.isConnected && (backedOff || !(recheckVisibility && isOutOfSight(cachedEl)));

        if (cached && cachedEl && cacheUsable) {
          const anchorRect = cachedEl.getBoundingClientRect();
          const r = toRectData(annotation);
          resolved = {
            element: cachedEl,
            rect: new DOMRect(
              anchorRect.left + r.xPct * anchorRect.width,
              anchorRect.top + r.yPct * anchorRect.height,
              r.wPct * anchorRect.width,
              r.hPct * anchorRect.height,
            ),
            confidence: cached.confidence,
            strategy: cached.strategy,
          };
        } else if (backedOff) {
          // A recent full resolution concluded hidden/orphaned and the anchor
          // is gone from the cache — don't burn another sweep this tick.
          resolved = null;
        } else {
          scanBudget.starved = false;
          resolved = resolveAnnotation(toAnchorData(annotation), toRectData(annotation), { scanBudget });
          if (scanBudget.starved) {
            // Selector-only answer under an exhausted budget — may be worse
            // than what the sweep would find; never cache it, retry next tick.
          } else {
            if (resolved?.element) {
              const { confidence, strategy } = resolved;
              this.anchorCache.set(cacheKey, { ref: new WeakRef(resolved.element), confidence, strategy });
            }
            if (!resolved || isOutOfSight(resolved.element)) {
              this.hiddenRecheckAt.set(cacheKey, now + HIDDEN_RECHECK_MS);
            } else {
              this.hiddenRecheckAt.delete(cacheKey);
            }
          }
        }

        const wasVisible = markerEl.style.display !== "none";
        if (!resolved || !isPinnable(resolved)) {
          if (wasVisible) visibilityChanged = true;
          markerEl.style.display = "none";
          continue;
        }

        if (!wasVisible) visibilityChanged = true;
        const pos = markerPosition(resolved.rect, isFixedOnScreen(resolved.element));
        if (entry.positions[i]?.fixed !== pos.fixed) regroup = true;
        entry.positions[i] = pos;
        markerEl.style.display = "flex";
        this.applyConfidenceStyle(markerEl, resolved.confidence, entry.feedback);
      }
    }

    // Prune cache keys from deleted feedbacks to prevent memory leak.
    for (const key of this.anchorCache.keys()) {
      if (!validKeys.has(key)) this.anchorCache.delete(key);
    }
    for (const key of this.hiddenRecheckAt.keys()) {
      if (!validKeys.has(key)) this.hiddenRecheckAt.delete(key);
    }

    if (visibilityChanged || regroup) this.buildClusters();
    if (visibilityChanged) this.bus.emit("markers:placed");
    this.applyClusterPositions();

    // Re-render the pinned highlight rectangle so it tracks the layout after
    // resize / SPA mutation. Marker dots reposition above; without this,
    // the highlight rect keeps its old pixel position and visibly drifts
    // away from the underlying content.
    if (this.pinnedFeedback) {
      this.showHighlight(this.pinnedFeedback, false);
    }
  }

  private applyClusterPositions(): void {
    for (const cluster of this.clusters) {
      if (cluster.expanded) {
        this.applyFanPositions(cluster);
      } else {
        this.applyStackPositions(cluster);
      }
    }
  }

  /**
   * Emit `markers:changed` only when the open count actually moved.
   *
   * Mutations that re-render the same set (panel search keystrokes, filter
   * toggles, "load more") all call `render()` without changing the page's
   * open count — emitting unconditionally would rebuild the FAB badge DOM on
   * every keystroke. The `-1` sentinel guarantees the first render still
   * emits, even when the page has zero open feedbacks.
   */
  private emitMarkersChanged(): void {
    const openCount = this.openCount;
    if (openCount === this.lastOpenCount) return;
    this.lastOpenCount = openCount;
    this.bus.emit("markers:changed", openCount);
  }

  render(feedbacks: FeedbackResponse[]): void {
    this.clear();
    feedbacks.forEach((feedback, i) => {
      const entry = this.buildEntry(feedback, i + 1);
      this.entries.push(entry);
    });
    this.buildClusters();
    // Announce the number of visible markers to assistive tech (WCAG 4.1.3):
    // a feedback whose anchor isn't on the page has none to point at (#304).
    // Skip the announcement when the host page has not provided a live
    // region (tests, embedded use cases) and when no marker is visible to
    // avoid noisy "0 markers" updates on every navigation.
    const visible = this.entries.filter((entry) => entry.elements.some(isShown)).length;
    if (this.liveRegion && visible > 0) {
      this.liveRegion.textContent = tWithParams(this.t, "marker.count", { count: visible });
    }
    this.emitMarkersChanged();
    this.bus.emit("markers:placed");
  }

  addFeedback(feedback: FeedbackResponse, index: number): void {
    const entry = this.buildEntry(feedback, index);
    for (const m of entry.elements) {
      // `scale`, not `transform`: the marker's position and hover zoom own transform.
      play(
        m,
        [
          { scale: 0.9, opacity: 0 },
          { scale: 1, opacity: 1 },
        ],
        { duration: 250, easing: EASE_OUT },
      );
    }
    this.entries.push(entry);
    this.buildClusters();
    this.emitMarkersChanged();
    this.bus.emit("markers:placed");
  }

  private buildEntry(feedback: FeedbackResponse, index: number): MarkerEntry {
    const entry: MarkerEntry = { feedback, elements: [], positions: [] };
    for (const annotation of feedback.annotations) {
      const found = resolveAnnotation(toAnchorData(annotation), toRectData(annotation));
      const resolved = found && isPinnable(found) ? found : null;
      const pos = resolved
        ? markerPosition(resolved.rect, isFixedOnScreen(resolved.element))
        : { top: 0, left: 0, fixed: false };
      const marker = this.createMarker(index, feedback, pos);
      if (resolved) this.applyConfidenceStyle(marker, resolved.confidence, feedback);
      else marker.style.display = "none";
      this.container.appendChild(marker);
      entry.elements.push(marker);
      entry.positions.push(pos);
    }
    return entry;
  }

  private buildClusters(): void {
    for (const badge of this.container.querySelectorAll<HTMLElement>(".sp-cluster-badge")) {
      badge.remove();
    }

    // Hidden (unresolved) markers have no meaningful position — skip them.
    const allItems: { entry: MarkerEntry; elIdx: number; pos: MarkerPos }[] = [];
    for (const entry of this.entries) {
      for (let i = 0; i < entry.elements.length; i++) {
        const pos = entry.positions[i];
        if (!pos || entry.elements[i]?.style.display === "none") continue;
        allItems.push({ entry, elIdx: i, pos });
      }
    }

    const used = new Set<number>();
    this.clusters = [];

    for (let i = 0; i < allItems.length; i++) {
      if (used.has(i)) continue;
      const itemI = allItems[i];
      if (!itemI) continue;
      const cluster: Cluster = {
        entries: [itemI.entry],
        elementIndices: [itemI.elIdx],
        expanded: false,
      };
      used.add(i);

      for (let j = i + 1; j < allItems.length; j++) {
        if (used.has(j)) continue;
        const a = itemI.pos;
        const itemJ = allItems[j];
        if (!itemJ) continue;
        const b = itemJ.pos;
        // A pin fixed on screen meets a page pin at one scroll offset only.
        if (a.fixed !== b.fixed) continue;
        const dist = Math.sqrt((a.left - b.left) ** 2 + (a.top - b.top) ** 2);
        if (dist < CLUSTER_DISTANCE) {
          cluster.entries.push(itemJ.entry);
          cluster.elementIndices.push(itemJ.elIdx);
          used.add(j);
        }
      }

      this.clusters.push(cluster);
    }

    for (const cluster of this.clusters) {
      if (cluster.entries.length <= 1) continue;
      this.applyStackPositions(cluster);
      this.addClusterBadge(cluster);
    }
  }

  private applyStackPositions(cluster: Cluster): void {
    const base = clusterBase(cluster);
    if (!base) return;
    const { top: baseTop, left: baseLeft } = base;
    const isSolo = cluster.entries.length <= 1;
    for (let i = 0; i < cluster.entries.length; i++) {
      const m = clusterMarker(cluster, i);
      if (!m) continue;
      // The fan keeps this mode: a cluster only fans out of a stack, and a pin
      // changing mode regroups the pins into new, folded clusters.
      m.style.position = base.fixed ? "fixed" : "absolute";
      m.style.top = `${baseTop + (isSolo ? 0 : i * 3)}px`;
      m.style.left = `${baseLeft + (isSolo ? 0 : i * 3)}px`;
      m.style.zIndex = String(i + 1);
    }
  }

  private applyFanPositions(cluster: Cluster): void {
    const base = clusterBase(cluster);
    if (!base) return;
    const { top: baseTop, left: baseLeft } = base;
    const count = cluster.entries.length;
    const totalWidth = (count - 1) * FAN_SPACING;
    const startLeft = baseLeft - totalWidth / 2;

    for (let i = 0; i < count; i++) {
      const m = clusterMarker(cluster, i);
      if (!m) continue;
      m.style.top = `${baseTop}px`;
      m.style.left = `${startLeft + i * FAN_SPACING}px`;
      m.style.zIndex = String(10 + i);
    }
  }

  private addClusterBadge(cluster: Cluster): void {
    const topMarker = clusterMarker(cluster, cluster.entries.length - 1);
    if (!topMarker) return;
    const badge = el("div", {
      class: "sp-cluster-badge",
      style: /* css */ `
        position:absolute;top:-6px;right:-6px;
        min-width:16px;height:16px;padding:0 4px;
        border-radius:9999px;
        background:#1d1d1f;color:#fff;
        font-size:10px;font-weight:700;
        display:flex;align-items:center;justify-content:center;
        border:1.5px solid #fff;
        pointer-events:none;
        font-family:${SYSTEM_FONT};
        line-height:1;
      `,
    });
    setText(badge, String(cluster.entries.length));
    topMarker.appendChild(badge);
  }

  private setBadgesVisible(cluster: Cluster, visible: boolean): void {
    for (let i = 0; i < cluster.entries.length; i++) {
      const badge = clusterMarker(cluster, i)?.querySelector(".sp-cluster-badge") as HTMLElement | null;
      if (badge) badge.style.display = visible ? "flex" : "none";
    }
  }

  private findCluster(marker: HTMLElement): Cluster | null {
    for (const cluster of this.clusters) {
      if (cluster.entries.length <= 1) continue;
      for (let i = 0; i < cluster.entries.length; i++) {
        if (clusterMarker(cluster, i) === marker) return cluster;
      }
    }
    return null;
  }

  private handleClusterClick(marker: HTMLElement, e: MouseEvent): boolean {
    const cluster = this.findCluster(marker);
    if (!cluster) return false;
    if (!cluster.expanded) {
      e.stopPropagation();
      this.collapseAllClusters();
      cluster.expanded = true;
      this.glide(cluster, () => this.applyFanPositions(cluster));
      this.setBadgesVisible(cluster, false);
      return true;
    }
    return false;
  }

  private collapseCluster(cluster: Cluster): void {
    if (!cluster.expanded) return;
    cluster.expanded = false;
    this.glide(cluster, () => this.applyStackPositions(cluster));
    this.setBadgesVisible(cluster, true);
  }

  /**
   * Re-place a cluster's pins, and let them travel from where they were
   * (FLIP on the `translate` property, which leaves `transform` to the hover
   * zoom). Only a click fans or folds a cluster; reposition ticks jump.
   */
  private glide(cluster: Cluster, place: () => void): void {
    const pins = cluster.entries.map((_, i) => clusterMarker(cluster, i));
    const before = pins.map((m) => m && { top: parseFloat(m.style.top), left: parseFloat(m.style.left) });
    place();
    pins.forEach((m, i) => {
      const from = before[i];
      if (!m || !from) return;
      const dx = from.left - parseFloat(m.style.left);
      const dy = from.top - parseFloat(m.style.top);
      if (dx || dy)
        play(m, [{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], { duration: 200, easing: EASE_OUT });
    });
  }

  private collapseAllClusters(): void {
    for (const cluster of this.clusters) {
      this.collapseCluster(cluster);
    }
  }

  private applyConfidenceStyle(marker: HTMLElement, confidence: number, feedback: FeedbackResponse): void {
    const isResolved = isClosedStatus(feedback.status);
    if (confidence < LOW_CONFIDENCE_THRESHOLD && !isResolved) {
      marker.style.borderStyle = "dashed";
      marker.style.opacity = "0.7";
      marker.title = tWithParams(this.t, "marker.approximate", { confidence: Math.round(confidence * 100) });
    } else {
      marker.style.borderStyle = "solid";
      marker.style.opacity = "1";
      marker.title = "";
    }
  }

  private createMarker(number: number, feedback: FeedbackResponse, pos: MarkerPos): HTMLElement {
    const { status } = feedback;
    const look = pinLook(status, feedback.type, this.colors);

    const marker = el("div", {
      style: /* css */ `
        position:${pos.fixed ? "fixed" : "absolute"};
        top:${pos.top}px;
        left:${pos.left}px;
        width:26px;height:26px;
        border-radius:50%;
        background:${look.bg};
        border:2px solid;
        border-color:${look.ring};
        display:flex;align-items:center;justify-content:center;
        font-family:${SYSTEM_FONT};
        font-size:12px;font-weight:700;letter-spacing:-0.01em;
        color:${look.color};
        cursor:pointer;pointer-events:auto;
        box-shadow:${look.shadow};
        transition:${prefersReducedMotion() ? "box-shadow 0.15s ease" : `transform 0.15s ${EASE_OUT}, box-shadow 0.15s ease`};
        touch-action:manipulation;
        user-select:none;
        -webkit-font-smoothing:antialiased;
      `,
    });
    marker.dataset.feedbackId = feedback.id;
    marker.setAttribute("tabindex", "0");
    marker.setAttribute("role", "button");
    const truncatedMessage = feedback.message.length > 60 ? `${feedback.message.slice(0, 60)}...` : feedback.message;
    const ariaLabel = tWithParams(this.t, "marker.aria", {
      number,
      type: getTypeLabel(feedback.type, this.t),
      status: getStatusLabel(status, this.t),
      message: truncatedMessage,
    });
    marker.setAttribute("aria-label", ariaLabel);
    marker.setAttribute("aria-describedby", this.tooltip.tooltipId);
    focusRing(marker, this.colors.accent);
    if (status === "wont_fix") {
      marker.appendChild(
        el("span", {
          style: "width:2px;height:16px;border-radius:1px;background:currentColor;transform:rotate(45deg);",
        }),
      );
    } else {
      setText(marker, status === "resolved" ? "\u2713" : String(number));
    }
    // Fingers need ~44px: widen the hit area, not the 26px pin.
    if (isCoarsePointer())
      marker.appendChild(el("span", { style: /* css */ `position:absolute;inset:-${HIT_SLOP}px;border-radius:50%;` }));

    marker.addEventListener("mouseenter", () => {
      // A tap fires mouseenter too, and nothing would ever shrink the pin back.
      if (canHover()) {
        marker.style.transform = "scale(1.2)";
        marker.style.boxShadow = look.hoverShadow;
      }
      this.tooltip.show(feedback, marker.getBoundingClientRect());
      if (!this.pinnedFeedback) this.showHighlight(feedback);
    });

    marker.addEventListener("mouseleave", () => {
      marker.style.transform = "scale(1)";
      marker.style.boxShadow = look.shadow;
      this.tooltip.scheduleHide();
      if (!this.pinnedFeedback) this.clearHighlight();
    });

    // WCAG 1.4.13 — tooltip must be reachable via keyboard (focus), not only
    // hover. Mirror mouseenter/mouseleave behaviour for focus/blur so a sighted
    // keyboard user gets the same affordance as a mouse user.
    marker.addEventListener("focus", () => {
      this.tooltip.show(feedback, marker.getBoundingClientRect());
      if (!this.pinnedFeedback) this.showHighlight(feedback);
    });

    marker.addEventListener("blur", () => {
      this.tooltip.scheduleHide();
      if (!this.pinnedFeedback) this.clearHighlight();
    });

    const activateMarker = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof MouseEvent && this.handleClusterClick(marker, e)) return;
      // Phones: the panel sheet is about to cover the page — a tap's
      // tooltip would be left floating on top of it.
      if (isCompactViewport()) this.tooltip.hide();
      this.pinHighlight(feedback);
      this.bus.emit("panel:toggle", true);
      marker.dispatchEvent(
        new CustomEvent("sp-marker-click", {
          detail: { feedbackId: feedback.id },
          bubbles: true,
        }),
      );
    };

    marker.addEventListener("click", (e) => activateMarker(e));
    marker.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activateMarker(e);
      }
    });

    return marker;
  }

  /**
   * Scroll the annotation into view, pin its highlight, and pulse its marker.
   *
   * Powers the `deepLink` config option and the public
   * `instance.focusFeedback(id)` method. Returns `false` when no marker of
   * that feedback is on the page — none matches, or its anchor doesn't
   * resolve here (#304), as the public contract says — and then does
   * nothing; the caller logs that case, the manager stays silent.
   *
   * Scrolling uses the marker element's current document position via
   * `scrollIntoView`, not the original `scrollX/scrollY` captured at
   * annotation time. That keeps the focus correct after layout changes
   * (responsive breakpoints, lazy-loaded content) because the marker has
   * already been re-positioned to track the live anchor.
   */
  focusFeedback(feedbackId: string): boolean {
    const entry = this.entries.find((e) => e.feedback.id === feedbackId);
    const markerEl = entry?.elements.find(isShown);
    if (!entry || !markerEl) return false;
    markerEl.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
    this.pinHighlight(entry.feedback);
    this.highlight(feedbackId);
    return true;
  }

  /**
   * `focusFeedback`, but only when the feedback has a pin on screen. Returns
   * false (and does nothing) when its anchor no longer resolves (every pin is
   * display:none) or the markers are hidden with the eye toggle: a pin with
   * no box cannot be scrolled to, so the caller falls back to the stored
   * scroll offsets.
   */
  revealPin(feedbackId: string): boolean {
    return this.container.style.display !== "none" && this.focusFeedback(feedbackId);
  }

  /**
   * Pin a feedback's highlight and scroll to it: "Go to annotation" for a
   * feedback with no pin on the page, a closed one under
   * `showClosedMarkers: false`. Returns false, the highlight pinned all the
   * same, when its anchor doesn't resolve here or the markers are hidden
   * with the eye toggle: the caller then falls back to the stored offsets.
   */
  revealHighlight(feedback: FeedbackResponse): boolean {
    this.pinHighlight(feedback);
    const highlight = this.highlightElements[0];
    if (this.container.style.display === "none" || !highlight) return false;
    highlight.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
    return true;
  }

  /**
   * Whether a feedback rendered on this page has no pin on it: every anchor
   * failed to resolve, or resolved to a hidden element. Independent of the
   * eye toggle, which hides pins the page still holds. `markers:placed`
   * announces when the answer may have changed.
   */
  isLost(feedbackId: string): boolean {
    const entries = this.entries.filter((e) => e.feedback.id === feedbackId);
    return entries.length > 0 && entries.every((e) => e.elements.every((m) => m.style.display === "none"));
  }

  highlight(feedbackId: string): void {
    for (const entry of this.entries) {
      if (entry.feedback.id === feedbackId) {
        for (const markerEl of entry.elements) {
          play(
            markerEl,
            [
              { boxShadow: `0 0 0 0 ${this.colors.accentGlow}` },
              { boxShadow: "0 0 0 8px transparent", offset: 0.7 },
              { boxShadow: "0 0 0 0 transparent" },
            ],
            { duration: 700, easing: "ease-out" },
          );
        }
      }
    }
  }

  /** `fade` is off when a reposition re-places an already visible highlight: it must not blink. */
  showHighlight(feedback: FeedbackResponse, fade = true): void {
    this.removeHighlightElements();
    for (const annotation of feedback.annotations) {
      const resolved = resolveAnnotation(toAnchorData(annotation), toRectData(annotation));
      if (!resolved || !isPinnable(resolved)) continue;

      const typeColor = getTypeColor(feedback.type, this.colors);
      const rect = resolved.rect;
      // On the screen with its anchor, as the pin (#574).
      const fixed = isFixedOnScreen(resolved.element);
      const highlight = el("div", {
        style: /* css */ `
          position:${fixed ? "fixed" : "absolute"};
          top:${rect.top + (fixed ? 0 : window.scrollY)}px;
          left:${rect.left + (fixed ? 0 : window.scrollX)}px;
          width:${rect.width}px;height:${rect.height}px;
          border:2px solid ${typeColor};
          background:${typeColor}0c;
          border-radius:12px;
          pointer-events:none;z-index:-1;
          opacity:${fade ? 0 : 1};
          box-shadow:0 0 16px ${typeColor}20;
          transition:opacity ${HIGHLIGHT_FADE}ms ease;
        `,
      });
      this.container.appendChild(highlight);
      this.highlightElements.push(highlight);
      if (!fade) continue;
      void highlight.offsetHeight; // Force reflow for CSS transition
      highlight.style.opacity = "1";
    }
  }

  pinHighlight(feedback: FeedbackResponse): void {
    this.unpinHighlight();
    this.showHighlight(feedback);
    this.pinnedFeedback = feedback;
    this.onDocumentClick = (e: MouseEvent) => {
      if (this.container.contains(e.target as Node)) return;
      this.unpinHighlight();
    };
    document.addEventListener("click", this.onDocumentClick, { capture: true });
  }

  private unpinHighlight(): void {
    if (this.onDocumentClick) {
      document.removeEventListener("click", this.onDocumentClick, { capture: true });
      this.onDocumentClick = null;
    }
    this.pinnedFeedback = null;
    this.clearHighlight();
  }

  private clearHighlight(): void {
    for (const h of this.highlightElements) {
      h.style.opacity = "0";
      setTimeout(() => h.remove(), HIGHLIGHT_FADE);
    }
    this.highlightElements = [];
  }

  private removeHighlightElements(): void {
    for (const h of this.highlightElements) h.remove();
    this.highlightElements = [];
  }

  clear(): void {
    this.unpinHighlight();
    this.container.replaceChildren();
    this.entries = [];
    this.clusters = [];
    this.anchorCache.clear();
  }

  destroy(): void {
    this.unpinHighlight();
    if (this.repositionTimer) {
      if ("cancelIdleCallback" in window) {
        window.cancelIdleCallback(this.repositionTimer);
      }
      clearTimeout(this.repositionTimer);
    }
    if (this.resizeHandler) window.removeEventListener("resize", this.resizeHandler);
    if (this.scrollHandler) window.removeEventListener("scroll", this.scrollHandler, { capture: true });
    if (this.paintHandler) {
      for (const type of PAINT_EVENTS) document.removeEventListener(type, this.paintHandler, { capture: true });
    }
    if (this.onDocumentClickForClusters) document.removeEventListener("click", this.onDocumentClickForClusters, true);
    this.mutationObserver?.disconnect();
    this.container.remove();
  }
}
