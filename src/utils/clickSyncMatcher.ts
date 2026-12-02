export interface ClickFingerprint {
  selector: string;
  fullPath: string;
  tagName: string;
  role: string | null;
  textHint: string;
  ariaLabel: string | null;
  ariaControls: string | null;
  ariaExpanded: string | null;
  title: string | null;
  href: string | null;
  dataAttrs: Array<[string, string]>;
  semanticClasses: string[];
  landmark: string | null;
  svgSignature: string | null;
  indexInLandmark: number;
  isBackdropLike: boolean;
}

const STABLE_DATA_ATTRS = [
  "data-testid",
  "data-test",
  "data-cy",
  "data-sidebar",
  "data-drawer-toggle",
  "data-drawer-hide",
  "data-collapse-toggle",
  "data-bs-toggle",
  "data-bs-target",
  "data-toggle",
  "data-action",
  "data-slot",
  "data-state",
] as const;

const STANDALONE_UTILITY_RE =
  /^(?:flex|inline-flex|grid|inline-grid|block|inline-block|inline|hidden|table|contents|relative|absolute|fixed|sticky|static|visible|invisible|collapse|sr-only|not-sr-only|truncate|antialiased|subpixel-antialiased|italic|not-italic|underline|no-underline|line-through|uppercase|lowercase|capitalize|normal-case|container|grow|shrink|box-border|box-content|isolate|resize|border|outline|ring|rounded|shadow|blur|grayscale|invert|sepia|transition|transform)$/;

const PREFIX_UTILITY_RE =
  /^-?(?:pointer-events-|select-|scroll-|snap-|touch-|will-change-|appearance-|cursor-|inset-|top-|right-|bottom-|left-|start-|end-|z-|order-|col-|row-|float-|clear-|object-|overflow-|overscroll-|w-|h-|size-|min-w-|max-w-|min-h-|max-h-|p-|px-|py-|pt-|pr-|pb-|pl-|ps-|pe-|m-|mx-|my-|mt-|mr-|mb-|ml-|ms-|me-|space-|gap-|flex-|basis-|grow-|shrink-|grid-|auto-cols-|auto-rows-|justify-|content-|items-|self-|place-|font-|text-|leading-|tracking-|indent-|align-|whitespace-|break-|hyphens-|bg-|from-|via-|to-|border-|divide-|outline-|ring-|rounded-|shadow-|opacity-|mix-blend-|blur-|brightness-|contrast-|drop-shadow-|hue-rotate-|saturate-|backdrop-|transition-|duration-|ease-|delay-|animate-|scale-|rotate-|translate-|skew-|origin-|fill-|stroke-|accent-|caret-|aspect-|columns-|line-clamp-)/;

const LANDMARK_SELECTOR =
  'aside, header, nav, footer, main, [role="dialog"], [role="navigation"], [role="banner"], [role="complementary"], [role="menu"], [role="menubar"]';

const INTERACTIVE_MATCH_SELECTOR =
  'button, a, [role="button"], [role="tab"], [role="menuitem"], [role="switch"], [role="checkbox"], [role="option"], summary, label, input, select, textarea, [aria-controls], [aria-expanded], [data-testid], [data-sidebar], [data-action], [data-toggle], [data-bs-toggle]';

export function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/([!"#$%&'()*+,./:;<=>?@[\\\]^`{|}~\s])/g, "\\$1");
}

export function extractSemanticClasses(el: Element): string[] {
  const raw = el.getAttribute("class") ?? "";
  if (!raw.trim()) return [];
  const tokens = raw.trim().split(/\s+/);
  const semantic: string[] = [];
  for (const token of tokens) {
    if (!token || token.length < 2 || token.length > 48) continue;
    if (token.includes("[") || token.includes("]") || token.includes(":")) continue;
    const normalized = token.startsWith("!") ? token.slice(1) : token;
    if (STANDALONE_UTILITY_RE.test(normalized) || PREFIX_UTILITY_RE.test(normalized)) continue;
    if (!semantic.includes(token)) {
      semantic.push(token);
      if (semantic.length >= 6) break;
    }
  }
  return semantic;
}

export function extractSvgSignature(el: Element): string | null {
  const svg =
    el.tagName.toLowerCase() === "svg"
      ? el
      : el.querySelector("svg");
  if (!svg) return null;

  const shapes = Array.from(
    svg.querySelectorAll("path, line, polyline, polygon, rect, circle")
  );
  // Skip large illustrations/charts; only fingerprint compact UI icons
  if (shapes.length === 0 || shapes.length > 20) return null;

  const iconClasses = extractSemanticClasses(svg)
    .filter((c) => c !== "svg" && c !== "icon")
    .slice(0, 3);

  const shapeParts: string[] = [];
  for (const shape of shapes.slice(0, 4)) {
    const tag = shape.tagName.toLowerCase();
    if (tag === "path") {
      const d = (shape.getAttribute("d") ?? "").replace(/\s+/g, " ").trim().slice(0, 48);
      if (d) shapeParts.push(`p:${d}`);
    } else if (tag === "line") {
      shapeParts.push(
        `l:${shape.getAttribute("x1") ?? ""},${shape.getAttribute("y1") ?? ""},${shape.getAttribute("x2") ?? ""},${shape.getAttribute("y2") ?? ""}`
      );
    } else if (tag === "polyline" || tag === "polygon") {
      const pts = (shape.getAttribute("points") ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 36);
      if (pts) shapeParts.push(`pl:${pts}`);
    } else if (tag === "rect") {
      shapeParts.push(
        `r:${shape.getAttribute("x") ?? ""},${shape.getAttribute("y") ?? ""},${shape.getAttribute("width") ?? ""},${shape.getAttribute("height") ?? ""}`
      );
    } else if (tag === "circle") {
      shapeParts.push(
        `c:${shape.getAttribute("cx") ?? ""},${shape.getAttribute("cy") ?? ""},${shape.getAttribute("r") ?? ""}`
      );
    }
  }

  if (shapeParts.length === 0 && iconClasses.length === 0) return null;

  const viewBox = (svg.getAttribute("viewBox") ?? "").replace(/\s+/g, " ").trim();
  return `${iconClasses.join(",")}|${viewBox}|${shapeParts.join(";")}`;
}

export function getLandmark(el: Element): string | null {
  const host = el.closest(LANDMARK_SELECTOR);
  if (!host) return null;
  const tag = host.tagName.toLowerCase();
  if (["aside", "header", "nav", "footer", "main"].includes(tag)) {
    return tag;
  }
  return host.getAttribute("role")?.toLowerCase() ?? tag;
}

export function buildFullPath(el: Element): string {
  const parts: string[] = [];
  let current: Element | null = el;
  while (current && current.nodeType === 1) {
    const currTag = current.tagName.toLowerCase();
    if (currTag === "html") break;
    if (currTag === "body") {
      parts.unshift("body");
      break;
    }
    if (current.id) {
      parts.unshift(`#${cssEscape(current.id)}`);
      break;
    }
    const parent: Element | null = current.parentElement;
    if (!parent) {
      parts.unshift(currTag);
      break;
    }
    const siblings = Array.from(parent.children).filter(
      (c) => c.tagName === current!.tagName
    );
    const index = siblings.indexOf(current) + 1;
    parts.unshift(
      siblings.length > 1 ? `${currTag}:nth-of-type(${index})` : currTag
    );
    current = parent;
  }
  return parts.join(" > ");
}

export function isElementVisible(el: Element, win: Window): boolean {
  if (el.getAttribute("aria-hidden") === "true") return false;
  if (el.closest("[hidden], [inert]")) return false;

  // Walk up ancestors to catch hidden containers (e.g. Tailwind `hidden lg:flex`)
  // and track whether the element lives inside a `position: fixed` layer (e.g. slide-out drawer).
  let cur: Element | null = el;
  let inFixedLayer = false;
  while (cur && cur.nodeType === 1) {
    const cs = win.getComputedStyle(cur);
    if (cs.display === "none" || cs.visibility === "hidden") {
      return false;
    }
    if (cur === el && (Number.parseFloat(cs.opacity) === 0 || cs.pointerEvents === "none")) {
      return false;
    }
    if (cs.position === "fixed") {
      inFixedLayer = true;
    }
    if (cur.tagName.toLowerCase() === "body") break;
    cur = cur.parentElement;
  }

  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;

  // Reject buttons hidden off-screen inside closed slide-over drawers (`fixed -translate-x-full` / `translate-x-full`)
  if (inFixedLayer) {
    const vw = win.innerWidth || 0;
    const vh = win.innerHeight || 0;
    if (vw > 0 && (rect.right <= 0 || rect.left >= vw)) return false;
    if (vh > 0 && (rect.bottom <= 0 || rect.top >= vh)) return false;
  }

  return true;
}

/**
 * Checks whether an in-viewport element is actually on top (not occluded behind
 * an already-open sidebar drawer, modal, or backdrop overlay). Elements scrolled
 * outside the viewport vertically are not rejected.
 */
export function isElementUnoccluded(
  el: Element,
  doc: Document,
  win: Window
): boolean {
  if (typeof doc.elementFromPoint !== "function") return true;
  const rect = el.getBoundingClientRect();
  const vw = win.innerWidth || 0;
  const vh = win.innerHeight || 0;
  if (vw <= 0 || vh <= 0) return true;

  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  if (cx < 0 || cx >= vw || cy < 0 || cy >= vh) return true;

  const topEl = doc.elementFromPoint(cx, cy);
  if (!topEl) return true;
  return el === topEl || el.contains(topEl) || topEl.contains(el);
}

export function isBackdropElement(el: Element, win: Window): boolean {
  const tag = el.tagName.toLowerCase();
  if (["button", "a", "input", "select", "textarea", "label"].includes(tag)) {
    return false;
  }
  const text = (el.textContent ?? "").trim();
  if (text.length > 0) return false;
  const cs = win.getComputedStyle(el);
  if (cs.pointerEvents === "none") return false;
  if (cs.position !== "fixed" && cs.position !== "absolute") return false;
  const rect = el.getBoundingClientRect();
  const vw = win.innerWidth || 1;
  const vh = win.innerHeight || 1;
  return rect.width >= vw * 0.6 && rect.height >= vh * 0.6;
}

export function buildPrimarySelector(el: Element): string {
  if (el.id) {
    return `#${cssEscape(el.id)}`;
  }

  const testId = el.getAttribute("data-testid");
  if (testId) {
    return `[data-testid="${cssEscape(testId)}"]`;
  }

  const tag = el.tagName.toLowerCase();
  if (tag === "a") {
    const href = el.getAttribute("href");
    if (href && href !== "#" && !href.startsWith("javascript:")) {
      return `a[href="${cssEscape(href)}"]`;
    }
  }

  if (tag === "input" || tag === "textarea" || tag === "select") {
    const name = el.getAttribute("name");
    if (name) return `${tag}[name="${cssEscape(name)}"]`;
    const placeholder = el.getAttribute("placeholder");
    if (placeholder) return `${tag}[placeholder="${cssEscape(placeholder)}"]`;
  }

  const ariaControls = el.getAttribute("aria-controls");
  if (ariaControls) {
    return `${tag}[aria-controls="${cssEscape(ariaControls)}"]`;
  }

  const ariaLabel = el.getAttribute("aria-label");
  if (ariaLabel) {
    return `${tag}[aria-label="${cssEscape(ariaLabel)}"]`;
  }

  const title = el.getAttribute("title");
  if (title) {
    return `${tag}[title="${cssEscape(title)}"]`;
  }

  return buildFullPath(el);
}

export function buildClickFingerprint(
  el: Element,
  doc: Document,
  win: Window
): ClickFingerprint {
  const tagName = el.tagName.toLowerCase();
  const landmarkHost = el.closest(LANDMARK_SELECTOR);
  const landmark = getLandmark(el);

  const dataAttrs: Array<[string, string]> = [];
  for (const attr of STABLE_DATA_ATTRS) {
    const val = el.getAttribute(attr);
    if (val !== null && val.trim() !== "") {
      dataAttrs.push([attr, val.trim()]);
    }
  }

  let indexInLandmark = -1;
  if (landmarkHost) {
    const sameTagVisible = Array.from(landmarkHost.querySelectorAll(tagName)).filter(
      (candidate) => isElementVisible(candidate, win)
    );
    indexInLandmark = sameTagVisible.indexOf(el);
  } else {
    const sameTagVisible = Array.from(doc.querySelectorAll(tagName)).filter(
      (candidate) => isElementVisible(candidate, win)
    );
    indexInLandmark = sameTagVisible.indexOf(el);
  }

  const hrefRaw = tagName === "a" ? el.getAttribute("href") : null;
  const href =
    hrefRaw && hrefRaw !== "#" && !hrefRaw.startsWith("javascript:")
      ? hrefRaw
      : null;

  return {
    selector: buildPrimarySelector(el),
    fullPath: buildFullPath(el),
    tagName,
    role: el.getAttribute("role"),
    textHint: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60),
    ariaLabel: el.getAttribute("aria-label"),
    ariaControls: el.getAttribute("aria-controls"),
    ariaExpanded: el.getAttribute("aria-expanded"),
    title: el.getAttribute("title"),
    href,
    dataAttrs,
    semanticClasses: extractSemanticClasses(el),
    landmark,
    svgSignature: extractSvgSignature(el),
    indexInLandmark,
    isBackdropLike: isBackdropElement(el, win),
  };
}

function scoreCandidate(
  candidate: Element,
  fp: Partial<ClickFingerprint>,
  win: Window
): number {
  let score = 0;

  const candTag = candidate.tagName.toLowerCase();
  if (fp.tagName && candTag === fp.tagName) {
    score += 15;
  }

  if (fp.role && candidate.getAttribute("role") === fp.role) {
    score += 15;
  }

  if (fp.ariaLabel && candidate.getAttribute("aria-label") === fp.ariaLabel) {
    score += 100;
  }

  if (
    fp.ariaControls &&
    candidate.getAttribute("aria-controls") === fp.ariaControls
  ) {
    score += 95;
  }

  if (fp.title && candidate.getAttribute("title") === fp.title) {
    score += 90;
  }

  if (fp.href && candTag === "a" && candidate.getAttribute("href") === fp.href) {
    score += 95;
  }

  if (fp.dataAttrs && fp.dataAttrs.length > 0) {
    let matchedData = 0;
    for (const [k, v] of fp.dataAttrs) {
      if (candidate.getAttribute(k) === v) {
        matchedData++;
      }
    }
    if (matchedData > 0) {
      score += 90 + (matchedData - 1) * 20;
    }
  }

  if (fp.svgSignature) {
    const candSvg = extractSvgSignature(candidate);
    if (candSvg && candSvg === fp.svgSignature) {
      score += 85;
    }
  }

  if (fp.textHint && fp.textHint.length > 0) {
    const candText = (candidate.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
    if (candText === fp.textHint) {
      score += 75;
    }
  }

  if (fp.semanticClasses && fp.semanticClasses.length > 0) {
    const candClasses = new Set(extractSemanticClasses(candidate));
    let overlap = 0;
    for (const cls of fp.semanticClasses) {
      if (candClasses.has(cls)) overlap++;
    }
    if (overlap > 0) {
      score += Math.min(80, overlap * 40);
    }
  }

  const candLandmark = getLandmark(candidate);
  if (fp.landmark && candLandmark === fp.landmark) {
    score += 25;
    if (typeof fp.indexInLandmark === "number" && fp.indexInLandmark >= 0) {
      const host = candidate.closest(LANDMARK_SELECTOR);
      if (host) {
        const siblings = Array.from(host.querySelectorAll(candTag)).filter((c) =>
          isElementVisible(c, win)
        );
        if (siblings.indexOf(candidate) === fp.indexInLandmark) {
          score += 10;
        }
      }
    }
  }

  return score;
}

function isHighSpecificitySelector(selector: string): boolean {
  if (selector.includes(" > ")) return false;
  return (
    selector.startsWith("#") ||
    selector.includes("[data-testid=") ||
    selector.includes("[href=") ||
    selector.includes("[aria-controls=") ||
    selector.includes("[aria-label=") ||
    selector.includes("[title=")
  );
}

/**
 * Finds the best matching visible element on the receiving device even when
 * mobile/tablet/desktop breakpoints render different DOM wrappers or hide
 * breakpoint-specific duplicates (e.g. `lg:hidden` vs `hidden lg:flex`).
 */
export function findBestClickTarget(
  doc: Document,
  win: Window,
  fp: Partial<ClickFingerprint>
): Element | null {
  const isClickable = (el: Element) =>
    isElementVisible(el, win) && isElementUnoccluded(el, doc, win);

  // 1. High-specificity direct attribute selector (prefer visible & unoccluded matches!)
  if (fp.selector && isHighSpecificitySelector(fp.selector)) {
    try {
      const matches = Array.from(doc.querySelectorAll(fp.selector));
      const clickableMatches = matches.filter(isClickable);
      if (clickableMatches.length === 1) {
        return clickableMatches[0];
      }
      if (clickableMatches.length > 1) {
        return clickableMatches.sort(
          (a, b) => scoreCandidate(b, fp, win) - scoreCandidate(a, fp, win)
        )[0];
      }
    } catch {
      // ignore invalid selector
    }
  }

  // 2. Full-viewport modal/sidebar backdrop overlay click (clicking outside to close drawer)
  if (fp.isBackdropLike) {
    // Prefer exact fullPath backdrop match first when DOM structure matches
    if (fp.fullPath) {
      try {
        const directBackdrop = doc.querySelector(fp.fullPath);
        if (
          directBackdrop &&
          isElementVisible(directBackdrop, win) &&
          isBackdropElement(directBackdrop, win)
        ) {
          return directBackdrop;
        }
      } catch {
        // ignore invalid fullPath
      }
    }

    const overlays = Array.from(doc.querySelectorAll("div, section, aside")).filter(
      (el) => isElementVisible(el, win) && isBackdropElement(el, win)
    );
    if (overlays.length > 0) {
      // Prefer dimmed/tinted backdrops over transparent wrapper divs
      const dimmed = overlays.filter((el) => {
        const bg = win.getComputedStyle(el).backgroundColor ?? "";
        return (
          bg !== "" &&
          bg !== "transparent" &&
          bg !== "rgba(0, 0, 0, 0)" &&
          bg !== "rgba(0,0,0,0)"
        );
      });
      const pool = dimmed.length > 0 ? dimmed : overlays;
      return pool[pool.length - 1];
    }
    return null;
  }

  // 3. Exact anchored fullPath (verify element is visible, unoccluded, and consistent)
  if (fp.fullPath) {
    try {
      const match = doc.querySelector(fp.fullPath);
      if (match && isClickable(match)) {
        const sameTag = !fp.tagName || match.tagName.toLowerCase() === fp.tagName;
        const svgOk =
          !fp.svgSignature ||
          extractSvgSignature(match) === fp.svgSignature ||
          Boolean(fp.ariaControls || fp.ariaLabel || fp.title);
        const textOk =
          !fp.textHint ||
          (match.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60) ===
            fp.textHint ||
          Boolean(fp.ariaControls || fp.ariaExpanded);
        if (sameTag && svgOk && textOk) {
          return match;
        }
      }
    } catch {
      // ignore invalid fullPath
    }
  }

  // 4. Breakpoint-resilient scoring across visible & unoccluded interactive candidates
  const candidateSelector =
    fp.tagName && !INTERACTIVE_MATCH_SELECTOR.includes(fp.tagName)
      ? `${INTERACTIVE_MATCH_SELECTOR}, ${fp.tagName}`
      : INTERACTIVE_MATCH_SELECTOR;

  let candidates: Element[] = [];
  try {
    candidates = Array.from(doc.querySelectorAll(candidateSelector)).filter(
      isClickable
    );
  } catch {
    candidates = [];
  }

  let bestEl: Element | null = null;
  let bestScore = 0;
  for (const candidate of candidates) {
    const s = scoreCandidate(candidate, fp, win);
    if (s > bestScore) {
      bestScore = s;
      bestEl = candidate;
    }
  }

  if (bestEl && bestScore >= 65) {
    return bestEl;
  }

  // 5. Legacy selector fallback (only if visible, unoccluded, and consistent with SVG/text)
  if (fp.selector && !isHighSpecificitySelector(fp.selector)) {
    try {
      const matches = Array.from(doc.querySelectorAll(fp.selector)).filter(
        isClickable
      );
      if (matches.length === 1) {
        const m = matches[0];
        const svgOk = !fp.svgSignature || extractSvgSignature(m) === fp.svgSignature;
        const textOk =
          !fp.textHint ||
          (m.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60) === fp.textHint;
        if (svgOk && textOk) {
          return m;
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * Prevents flipping an out-of-sync toggle (sidebar, accordion, dropdown) into
 * the opposite state when both source and target declare `aria-expanded`.
 */
export function shouldSkipDueToAriaExpanded(
  targetEl: Element,
  fp: Partial<ClickFingerprint>
): boolean {
  const srcState = fp.ariaExpanded;
  if (srcState !== "true" && srcState !== "false") return false;
  const targetState = targetEl.getAttribute("aria-expanded");
  if (targetState !== "true" && targetState !== "false") return false;
  return targetState !== srcState;
}
