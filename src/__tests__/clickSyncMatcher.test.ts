import { describe, it, expect } from "vitest";
import {
  buildClickFingerprint,
  extractSemanticClasses,
  extractSvgSignature,
  findBestClickTarget,
  isElementVisible,
  shouldSkipDueToAriaExpanded,
} from "../utils/clickSyncMatcher";

interface MockRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface MockStyle {
  display?: string;
  visibility?: string;
  opacity?: string;
  position?: string;
  pointerEvents?: string;
  backgroundColor?: string;
}

class MockElement {
  nodeType = 1;
  tagName: string;
  id: string;
  attrs: Record<string, string>;
  children: MockElement[] = [];
  parentElement: MockElement | null = null;
  textContent: string;
  style: MockStyle;
  rect: MockRect;

  constructor(
    tag: string,
    opts: {
      id?: string;
      attrs?: Record<string, string>;
      text?: string;
      style?: MockStyle;
      rect?: Partial<MockRect>;
      children?: MockElement[];
    } = {}
  ) {
    this.tagName = tag.toUpperCase();
    this.id = opts.id ?? "";
    this.attrs = { ...(opts.attrs ?? {}) };
    if (this.id) this.attrs.id = this.id;
    this.textContent = opts.text ?? "";
    this.style = opts.style ?? {};
    const left = opts.rect?.left ?? 10;
    const top = opts.rect?.top ?? 10;
    const width = opts.rect?.width ?? 32;
    const height = opts.rect?.height ?? 32;
    this.rect = {
      left,
      top,
      width,
      height,
      right: opts.rect?.right ?? left + width,
      bottom: opts.rect?.bottom ?? top + height,
    };
    for (const child of opts.children ?? []) {
      this.append(child);
    }
  }

  append(child: MockElement): MockElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  getAttribute(name: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.attrs, name)
      ? this.attrs[name]
      : null;
  }

  getBoundingClientRect(): MockRect {
    return this.rect;
  }

  private matchesSimple(sel: string): boolean {
    const trimmed = sel.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith("#")) {
      return this.id === trimmed.slice(1).replace(/\\/g, "");
    }

    // Handle tag:nth-of-type(N)
    const nthMatch = trimmed.match(/^([a-z0-9-]+):nth-of-type\((\d+)\)$/i);
    if (nthMatch) {
      if (this.tagName.toLowerCase() !== nthMatch[1].toLowerCase()) return false;
      if (!this.parentElement) return false;
      const sameTag = this.parentElement.children.filter(
        (c) => c.tagName === this.tagName
      );
      return sameTag.indexOf(this) + 1 === Number(nthMatch[2]);
    }

    // Handle optional tag + [attr="val"] or [attr]
    const attrMatch = trimmed.match(/^([a-z0-9-]*)?\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i);
    if (attrMatch) {
      const [, tag, attr, val] = attrMatch;
      if (tag && this.tagName.toLowerCase() !== tag.toLowerCase()) return false;
      const actual = this.getAttribute(attr);
      if (actual === null) return false;
      if (val !== undefined) {
        return actual === val.replace(/\\/g, "");
      }
      return true;
    }

    return this.tagName.toLowerCase() === trimmed.toLowerCase();
  }

  matchesSelector(selector: string): boolean {
    const alternatives = selector.split(",").map((s) => s.trim());
    for (const alt of alternatives) {
      if (alt.includes(">")) {
        const parts = alt.split(">").map((p) => p.trim());
        let cur: MockElement | null = this;
        let ok = true;
        for (let i = parts.length - 1; i >= 0; i--) {
          if (!cur || !cur.matchesSimple(parts[i])) {
            ok = false;
            break;
          }
          cur = cur.parentElement;
        }
        if (ok) return true;
      } else if (this.matchesSimple(alt)) {
        return true;
      }
    }
    return false;
  }

  closest(selector: string): MockElement | null {
    let cur: MockElement | null = this;
    while (cur) {
      if (cur.matchesSelector(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selector: string): MockElement[] {
    const out: MockElement[] = [];
    const visit = (node: MockElement) => {
      for (const child of node.children) {
        if (child.matchesSelector(selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }

  contains(other: MockElement | null): boolean {
    let cur: MockElement | null = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  querySelector(selector: string): MockElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

function makeEnv(
  root: MockElement,
  innerWidth = 390,
  innerHeight = 844,
  elementFromPoint?: (x: number, y: number) => MockElement | null
) {
  const doc = {
    querySelector: (s: string) => root.querySelector(s),
    querySelectorAll: (s: string) => root.querySelectorAll(s),
    ...(elementFromPoint ? { elementFromPoint } : {}),
  } as unknown as Document;
  const win = {
    innerWidth,
    innerHeight,
    getComputedStyle: (el: MockElement) => ({
      display: el.style.display ?? "block",
      visibility: el.style.visibility ?? "visible",
      opacity: el.style.opacity ?? "1",
      position: el.style.position ?? "static",
      pointerEvents: el.style.pointerEvents ?? "auto",
      backgroundColor: el.style.backgroundColor ?? "rgba(0, 0, 0, 0)",
    }),
  } as unknown as Window;
  return { doc, win };
}

function makeMenuSvg() {
  return new MockElement("svg", {
    attrs: { class: "w-5 h-5 lucide-menu", viewBox: "0 0 24 24" },
    children: [
      new MockElement("path", { attrs: { d: "M4 6h16" } }),
      new MockElement("path", { attrs: { d: "M4 12h16" } }),
      new MockElement("path", { attrs: { d: "M4 18h16" } }),
    ],
  });
}

function makeCollapseSvg() {
  return new MockElement("svg", {
    attrs: { class: "w-5 h-5", viewBox: "0 0 24 24" },
    children: [
      new MockElement("path", { attrs: { d: "M13 19L7 12L13 5" } }),
      new MockElement("path", { attrs: { d: "M19 19L13 12L19 5" } }),
    ],
  });
}

describe("clickSyncMatcher — cross-breakpoint sidebar & icon button mirroring", () => {
  it("strips Tailwind utility classes while preserving semantic class names", () => {
    const btn = new MockElement("button", {
      attrs: {
        class: "flex lg:hidden items-center p-2 rounded-full bg-white/10 collapse-icon sidebar-toggle",
      },
    });
    expect(extractSemanticClasses(btn as unknown as Element)).toEqual([
      "collapse-icon",
      "sidebar-toggle",
    ]);
  });

  it("matches icon-only hamburger button across phone and tablet layouts with different DOM paths", () => {
    // Phone (360px): simple header with hamburger as 1st button
    const phoneBtn = new MockElement("button", {
      attrs: { class: "flex items-center p-2 rounded-full hover:bg-zinc-800" },
      children: [makeMenuSvg()],
    });
    const phoneRoot = new MockElement("body", {
      children: [
        new MockElement("div", {
          id: "root",
          children: [
            new MockElement("header", {
              children: [new MockElement("div", { children: [phoneBtn] })],
            }),
          ],
        }),
      ],
    });
    const phoneEnv = makeEnv(phoneRoot, 360, 800);
    const fp = buildClickFingerprint(
      phoneBtn as unknown as Element,
      phoneEnv.doc,
      phoneEnv.win
    );
    expect(fp.textHint).toBe("");
    expect(fp.svgSignature).toContain("lucide-menu");

    // Tablet (800px): extra wrapper divs + search button before hamburger, AND a hidden mobile duplicate
    const hiddenMobileDuplicate = new MockElement("button", {
      attrs: { class: "lg:hidden p-2" },
      style: { display: "none" },
      rect: { width: 0, height: 0 },
      children: [makeMenuSvg()],
    });
    const otherHeaderBtn = new MockElement("button", {
      attrs: { class: "p-2" },
      children: [
        new MockElement("svg", {
          attrs: { viewBox: "0 0 24 24" },
          children: [new MockElement("circle", { attrs: { cx: "12", cy: "12", r: "8" } })],
        }),
      ],
    });
    const tabletHamburger = new MockElement("button", {
      attrs: { class: "hidden md:flex items-center p-2" },
      children: [makeMenuSvg()],
    });
    const tabletRoot = new MockElement("body", {
      children: [
        new MockElement("div", {
          id: "root",
          children: [
            new MockElement("header", {
              children: [
                new MockElement("div", {
                  children: [hiddenMobileDuplicate, otherHeaderBtn],
                }),
                new MockElement("div", {
                  children: [new MockElement("div", { children: [tabletHamburger] })],
                }),
              ],
            }),
          ],
        }),
      ],
    });
    const tabletEnv = makeEnv(tabletRoot, 800, 1280);

    const matched = findBestClickTarget(tabletEnv.doc, tabletEnv.win, fp);
    expect(matched).toBe(tabletHamburger);
  });

  it("closes open sidebar via « icon button on other open devices without toggling already-closed off-screen drawers", () => {
    const phoneCloseBtn = new MockElement("button", {
      attrs: { class: "collapse-icon p-1.5" },
      rect: { left: 220, top: 16, width: 28, height: 28 },
      children: [makeCollapseSvg()],
    });
    const phoneRoot = new MockElement("body", {
      children: [
        new MockElement("aside", {
          style: { position: "fixed" },
          rect: { left: 0, top: 0, width: 260, height: 800 },
          children: [phoneCloseBtn],
        }),
      ],
    });
    const phoneEnv = makeEnv(phoneRoot, 360, 800);
    const fp = buildClickFingerprint(
      phoneCloseBtn as unknown as Element,
      phoneEnv.doc,
      phoneEnv.win
    );
    expect(extractSvgSignature(phoneCloseBtn as unknown as Element)).toContain("M13 19L7 12L13 5");

    // Device 2: Sidebar is OPEN -> should find and click the close button
    const openCloseBtn = new MockElement("button", {
      attrs: { class: "collapse-icon p-1.5" },
      rect: { left: 220, top: 16, width: 28, height: 28 },
      children: [makeCollapseSvg()],
    });
    const openRoot = new MockElement("body", {
      children: [
        new MockElement("aside", {
          style: { position: "fixed" },
          rect: { left: 0, top: 0, width: 260, height: 852 },
          children: [openCloseBtn],
        }),
      ],
    });
    const openEnv = makeEnv(openRoot, 393, 852);
    expect(findBestClickTarget(openEnv.doc, openEnv.win, fp)).toBe(openCloseBtn);

    // Device 3: Sidebar is ALREADY CLOSED off-screen (`fixed -translate-x-full`) -> MUST NOT click it!
    const closedCloseBtn = new MockElement("button", {
      attrs: { class: "collapse-icon p-1.5" },
      rect: { left: -40, top: 16, right: -12, width: 28, height: 28 },
      children: [makeCollapseSvg()],
    });
    const closedRoot = new MockElement("body", {
      children: [
        new MockElement("aside", {
          style: { position: "fixed" },
          rect: { left: -260, top: 0, right: 0, width: 260, height: 1280 },
          children: [closedCloseBtn],
        }),
      ],
    });
    const closedEnv = makeEnv(closedRoot, 800, 1280);
    expect(isElementVisible(closedCloseBtn as unknown as Element, closedEnv.win)).toBe(
      false
    );
    expect(findBestClickTarget(closedEnv.doc, closedEnv.win, fp)).toBeNull();
  });

  it("matches full-viewport sidebar backdrop overlay clicks to close drawers across devices", () => {
    const phoneBackdrop = new MockElement("div", {
      attrs: { class: "fixed inset-0 bg-black/60 z-40" },
      style: { position: "fixed" },
      rect: { left: 0, top: 0, width: 360, height: 800 },
    });
    const phoneRoot = new MockElement("body", { children: [phoneBackdrop] });
    const phoneEnv = makeEnv(phoneRoot, 360, 800);
    const fp = buildClickFingerprint(
      phoneBackdrop as unknown as Element,
      phoneEnv.doc,
      phoneEnv.win
    );
    expect(fp.isBackdropLike).toBe(true);

    // Tablet has different wrapper nesting for its backdrop
    const tabletBackdrop = new MockElement("div", {
      attrs: { class: "fixed inset-0 bg-black/60 z-40" },
      style: { position: "fixed" },
      rect: { left: 0, top: 0, width: 800, height: 1280 },
    });
    const tabletRoot = new MockElement("body", {
      children: [
        new MockElement("div", {
          children: [new MockElement("div", { children: [tabletBackdrop] })],
        }),
      ],
    });
    const tabletEnv = makeEnv(tabletRoot, 800, 1280);

    expect(findBestClickTarget(tabletEnv.doc, tabletEnv.win, fp)).toBe(tabletBackdrop);
  });

  it("skips clicking an aria-expanded toggle when the target device is already in the desired state", () => {
    const targetOpen = new MockElement("button", {
      attrs: { "aria-expanded": "true" },
    });
    const targetClosed = new MockElement("button", {
      attrs: { "aria-expanded": "false" },
    });

    // Source clicked while aria-expanded="false" (user wants to OPEN)
    expect(
      shouldSkipDueToAriaExpanded(targetOpen as unknown as Element, {
        ariaExpanded: "false",
      })
    ).toBe(true);
    expect(
      shouldSkipDueToAriaExpanded(targetClosed as unknown as Element, {
        ariaExpanded: "false",
      })
    ).toBe(false);
  });

  it("skips clicking a header hamburger button occluded behind an already-open sidebar drawer", () => {
    // 3rd device (closed): user clicks visible hamburger in header
    const closedHamburger = new MockElement("button", {
      attrs: { class: "collapse-icon p-2" },
      rect: { left: 160, top: 12, width: 32, height: 32 },
      children: [makeMenuSvg()],
    });
    const closedRoot = new MockElement("body", {
      children: [new MockElement("header", { children: [closedHamburger] })],
    });
    const closedEnv = makeEnv(closedRoot, 800, 1280, () => closedHamburger);
    const fp = buildClickFingerprint(
      closedHamburger as unknown as Element,
      closedEnv.doc,
      closedEnv.win
    );

    // Devices 1 & 2 (already OPEN): header hamburger is covered by z-50 sidebar/backdrop
    const openBackdrop = new MockElement("div", {
      attrs: { class: "fixed inset-0 bg-black/60 z-50" },
      style: { position: "fixed", backgroundColor: "rgba(0, 0, 0, 0.6)" },
      rect: { left: 0, top: 0, width: 360, height: 800 },
    });
    const occludedHamburger = new MockElement("button", {
      attrs: { class: "collapse-icon p-2" },
      rect: { left: 160, top: 12, width: 32, height: 32 },
      children: [makeMenuSvg()],
    });
    const openRoot = new MockElement("body", {
      children: [
        openBackdrop,
        new MockElement("header", { children: [occludedHamburger] }),
      ],
    });
    // elementFromPoint at (176, 28) returns the covering backdrop, NOT the hamburger
    const openEnv = makeEnv(openRoot, 360, 800, () => openBackdrop);

    expect(findBestClickTarget(openEnv.doc, openEnv.win, fp)).toBeNull();
  });

  it("ignores pointer-events-none toast containers when mirroring backdrop close clicks", () => {
    const phoneBackdrop = new MockElement("div", {
      attrs: { class: "fixed inset-0 bg-black/60 z-50" },
      style: { position: "fixed", backgroundColor: "rgba(0, 0, 0, 0.6)" },
      rect: { left: 0, top: 0, width: 360, height: 800 },
    });
    const phoneRoot = new MockElement("body", { children: [phoneBackdrop] });
    const phoneEnv = makeEnv(phoneRoot, 360, 800);
    const fp = buildClickFingerprint(
      phoneBackdrop as unknown as Element,
      phoneEnv.doc,
      phoneEnv.win
    );

    const realBackdrop = new MockElement("div", {
      attrs: { class: "fixed inset-0 bg-black/60 z-50" },
      style: { position: "fixed", backgroundColor: "rgba(0, 0, 0, 0.6)" },
      rect: { left: 0, top: 0, width: 393, height: 852 },
    });
    const toastPortal = new MockElement("div", {
      attrs: { class: "fixed inset-0 pointer-events-none z-50" },
      style: { position: "fixed", pointerEvents: "none" },
      rect: { left: 0, top: 0, width: 393, height: 852 },
    });
    const otherRoot = new MockElement("body", {
      children: [
        new MockElement("div", { children: [realBackdrop] }),
        toastPortal,
      ],
    });
    const otherEnv = makeEnv(otherRoot, 393, 852);

    expect(findBestClickTarget(otherEnv.doc, otherEnv.win, fp)).toBe(realBackdrop);
  });
});
