import { expect, type Page, test } from "@playwright/test";

// A pin on a link in a `position: fixed` header (#574). The page scrolls and
// the header stays where it is on screen: the pin must stay on the link from
// the first frame, not travel with the page until the next reposition pass
// (debounced, ~300 ms) puts it back. Inside a transformed wrapper, the header
// is fixed to that wrapper and scrolls with the page: so must the pin. Real
// layout and real scrolling only: jsdom has neither.

const API = "http://localhost:3999/api/siteping";

/** A feedback pinned to the link in the header. */
function feedbackPayload(projectName: string) {
  return {
    projectName,
    type: "change",
    message: "Shorter label in the header",
    url: "/",
    viewport: "1280x720",
    userAgent: "Playwright",
    authorName: "Test",
    authorEmail: "test@test.com",
    annotations: [
      {
        anchor: {
          cssSelector: "#fixed-header-link",
          xpath: "/html/body/div/header/a",
          textSnippet: "Pricing",
          elementTag: "A",
          elementId: "fixed-header-link",
          textPrefix: "",
          textSuffix: "",
          fingerprint: "0:0:0",
          neighborText: "",
        },
        rect: { xPct: 0, yPct: 0, wPct: 1, hPct: 1 },
        scrollX: 0,
        scrollY: 0,
        viewportW: 1280,
        viewportH: 720,
        devicePixelRatio: 1,
      },
    ],
  };
}

/**
 * Adds a fixed header holding a link before the widget starts, in a wrapper
 * at the top of the page styled by `wrapperStyle`, and room to scroll below.
 */
async function addFixedHeader(page: Page, wrapperStyle: string) {
  await page.addInitScript((style) => {
    document.addEventListener("DOMContentLoaded", () => {
      const wrapper = document.createElement("div");
      wrapper.setAttribute("style", style);
      const header = document.createElement("header");
      header.style.cssText = "position:fixed;top:0;left:0;right:0;height:56px;padding:12px 24px;background:#fff;";
      const link = document.createElement("a");
      link.id = "fixed-header-link";
      link.href = "#pricing";
      link.textContent = "Pricing";
      link.style.cssText = "display:inline-block;padding:8px 16px;";
      header.appendChild(link);
      wrapper.appendChild(header);
      const room = document.createElement("div");
      room.style.height = "2000px";
      document.body.prepend(wrapper);
      document.body.append(room);
    });
  }, wrapperStyle);
}

/** The pin's centre and the link's top-right corner, one frame after scrolling to `y`. */
function afterScrollFrame(page: Page, y: number) {
  return page.evaluate(
    (top) =>
      new Promise<{ pin: { x: number; y: number }; corner: { x: number; y: number } }>((resolve) => {
        window.scrollTo(0, top);
        requestAnimationFrame(() => {
          const pin = document.querySelector("#siteping-markers [data-feedback-id]")!.getBoundingClientRect();
          const link = document.getElementById("fixed-header-link")!.getBoundingClientRect();
          resolve({
            pin: { x: pin.x + pin.width / 2, y: pin.y + pin.height / 2 },
            corner: { x: link.right, y: link.top },
          });
        });
      }),
    y,
  );
}

for (const [name, wrapperStyle] of [
  ["a fixed header", ""],
  ["a fixed header in a transformed wrapper", "transform:translateZ(0)"],
] as const) {
  test.describe(`Pin on a link in ${name}`, () => {
    test.beforeEach(async ({ page, browserName }, testInfo) => {
      const project = `e2e-fixed-${browserName}-${testInfo.parallelIndex}`;
      await page.request.get(`http://localhost:3999/api/reset?projectName=${project}`);
      await page.request.post(API, { data: feedbackPayload(project) });
      await addFixedHeader(page, wrapperStyle);
      await page.goto(`http://localhost:3999?project=${project}`);
      await expect(page.locator("#siteping-markers [data-feedback-id]")).toBeVisible();
    });

    test("stays on the link from the first frame of a scroll", async ({ page }) => {
      for (const y of [0, 500, 120]) {
        const { pin, corner } = await afterScrollFrame(page, y);
        // Centred on the link's top-right corner (within a pin's radius).
        expect(Math.abs(pin.x - corner.x)).toBeLessThan(13);
        expect(Math.abs(pin.y - corner.y)).toBeLessThan(13);
      }
    });
  });
}
