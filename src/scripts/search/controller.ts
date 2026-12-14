import { scrollDelta } from "./reveal";
import { buildText, findAll, normalizeQuery, type SearchText, type TextSegment } from "./text";

type Lang = "pl" | "en";

interface SearchItem {
  el: HTMLElement;
  parts: HTMLElement[];
}

interface IndexedPart {
  side: string | undefined;
  nodes: Text[];
  search: SearchText;
}

const INLINE_TAGS = new Set(["STRONG", "EM", "U"]);
const REVEAL_MARGIN = 16;

const html = document.documentElement;
const header = document.querySelector<HTMLElement>("[data-site-header]")!;
const headerTop = header.querySelector<HTMLElement>("[data-header-top]")!;
const root = document.querySelector<HTMLElement>("[data-site-search]")!;
const input = root.querySelector<HTMLInputElement>("[data-search-input]")!;
const toggle = root.querySelector<HTMLButtonElement>("[data-search-toggle]")!;
const closeButton = root.querySelector<HTMLButtonElement>("[data-search-close]")!;
const clearButton = root.querySelector<HTMLButtonElement>("[data-search-clear]")!;
const count = root.querySelector<HTMLElement>("[data-search-count]")!;
const noResults = document.querySelector<HTMLElement>("[data-search-no-results]")!;
const noResultsQuery = noResults.querySelector<HTMLElement>("[data-search-query]")!;
const sections = [...document.querySelectorAll<HTMLElement>("[data-search-section]")];
const groups = [...document.querySelectorAll<HTMLElement>("[data-search-group]")];
const items: SearchItem[] = [...document.querySelectorAll<HTMLElement>("[data-search-item]")].map(
  (el) => {
    const parts = [...el.querySelectorAll<HTMLElement>("[data-search-part]")];
    return { el, parts: parts.length ? parts : [el] };
  },
);
const wide = window.matchMedia("(min-width: 40rem)");
const highlights = "highlights" in CSS ? CSS.highlights : null;
const indexes = new Map<Lang, IndexedPart[][]>();
const flippedBySearch = new Set<HTMLElement>();

let lang = currentLang();
let query = "";
let queryChanged = false;
let matchedKey = items.map((_, i) => i).join();
let wasActive = false;
let frame = 0;

function currentLang(): Lang {
  return html.dataset.lang === "pl" ? "pl" : "en";
}

function isActive() {
  return query !== "";
}

function textBlockOf(node: Node): Element {
  let el = node.parentElement!;
  while (INLINE_TAGS.has(el.tagName) || el.hasAttribute("data-l")) el = el.parentElement!;
  return el;
}

function indexPart(part: HTMLElement, partLang: Lang): IndexedPart {
  const walker = document.createTreeWalker(part, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT;
      const nodeLang = node.getAttribute("data-l");
      const excluded =
        node.hasAttribute("data-search-skip") || (nodeLang !== null && nodeLang !== partLang);
      return excluded ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    },
  });
  const nodes: Text[] = [];
  const segments: TextSegment[] = [];
  let previousBlock: Element | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const block = textBlockOf(node);
    nodes.push(node as Text);
    segments.push({ text: node.nodeValue ?? "", breakBefore: block !== previousBlock });
    previousBlock = block;
  }
  return { side: part.dataset.searchPart, nodes, search: buildText(segments) };
}

function indexFor(indexLang: Lang): IndexedPart[][] {
  let index = indexes.get(indexLang);
  if (!index) {
    index = items.map((item) => item.parts.map((part) => indexPart(part, indexLang)));
    indexes.set(indexLang, index);
  }
  return index;
}

function rangeOf({ nodes, search }: IndexedPart, from: number, to: number) {
  return new StaticRange({
    startContainer: nodes[search.segment[from]],
    startOffset: search.start[from],
    endContainer: nodes[search.segment[to - 1]],
    endOffset: search.end[to - 1],
  });
}

function syncFlip(card: HTMLElement, needsFlip: boolean) {
  if (!needsFlip) {
    if (flippedBySearch.delete(card) && card.dataset.flipped === "true") card.dataset.flipped = "false";
  } else if (!flippedBySearch.has(card) && card.dataset.flipped !== "true") {
    card.dataset.flipped = "true";
    flippedBySearch.add(card);
  }
}

function blockOnScreen() {
  const headerBottom = header.getBoundingClientRect().bottom;
  for (const { el } of items) {
    if (el.hidden) continue;
    const { top, bottom } = el.getBoundingClientRect();
    if (bottom > headerBottom && top < window.innerHeight) return { el, top };
  }
  return null;
}

function instantly(scroll: () => void) {
  html.style.scrollBehavior = "auto";
  scroll();
  html.style.removeProperty("scroll-behavior");
}

function visibleArea() {
  const visual = window.visualViewport!;
  return {
    top: Math.max(header.offsetHeight - headerTop.offsetHeight, visual.offsetTop) + REVEAL_MARGIN,
    bottom: visual.offsetTop + visual.height - REVEAL_MARGIN,
  };
}

function revealInsideBlock(block: HTMLElement, hit: Range) {
  for (let el = hit.startContainer.parentElement; el && el !== block; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight) continue;
    const box = el.getBoundingClientRect();
    const rect = hit.getBoundingClientRect();
    if (rect.top < box.top || rect.bottom > box.bottom) el.scrollTop += scrollDelta(box, rect, []);
  }
}

function reveal(hit: StaticRange | undefined) {
  let delta: number;
  if (hit) {
    const block = hit.startContainer.parentElement!.closest<HTMLElement>("[data-search-item]")!;
    const range = document.createRange();
    range.setStart(hit.startContainer, hit.startOffset);
    range.setEnd(hit.endContainer, hit.endOffset);
    revealInsideBlock(block, range);
    const heading = block.closest("[data-search-section]")!.firstElementChild!;
    const contextTops = [heading.getBoundingClientRect().top, block.getBoundingClientRect().top];
    delta = scrollDelta(visibleArea(), range.getBoundingClientRect(), contextTops);
  } else {
    const section = sections.find((s) => !s.hasAttribute("data-search-empty"));
    delta = (section?.firstElementChild ?? noResults).getBoundingClientRect().top - visibleArea().top;
  }
  instantly(() => window.scrollBy(0, delta));
}

function apply() {
  frame = 0;
  const active = isActive();
  const index = query ? indexFor(lang) : null;
  const anchor = wasActive !== active ? blockOnScreen() : null;
  const ranges: StaticRange[] = [];
  const matched: number[] = [];
  let shownCount = 0;

  items.forEach((item, i) => {
    const hitParts = (index?.[i] ?? []).filter((part) => part.search.text.includes(query));
    const isMatch = !active || hitParts.length > 0;
    item.el.hidden = !isMatch;
    syncFlip(
      item.el,
      isMatch &&
        hitParts.some((part) => part.side === "back") &&
        !hitParts.some((part) => part.side === "front"),
    );
    if (!isMatch) return;
    matched.push(i);
    if (item.el.hasAttribute("data-filtered-out")) return;
    shownCount++;
    for (const part of hitParts) {
      for (const [from, to] of findAll(part.search.text, query)) ranges.push(rangeOf(part, from, to));
    }
  });

  for (const group of groups) group.hidden = !group.querySelector("[data-search-item]:not([hidden])");
  for (const section of sections) {
    section.toggleAttribute(
      "data-search-empty",
      !section.querySelector("[data-search-item]:not([hidden])"),
    );
  }
  html.toggleAttribute("data-search", active);
  if (active) header.setAttribute("data-search-open", "");
  count.textContent = String(shownCount);
  noResults.hidden = !active || matched.length > 0;
  noResultsQuery.textContent = input.value.trim() || "…";

  const key = matched.join();
  const revealing = active && queryChanged && key !== matchedKey;
  if (key !== matchedKey) {
    matchedKey = key;
    document.dispatchEvent(new Event("search-change"));
  }
  queryChanged = false;
  if (revealing) {
    reveal(ranges[0]);
  } else if (anchor) {
    const shift = anchor.el.getBoundingClientRect().top - anchor.top;
    if (shift) instantly(() => window.scrollBy(0, shift));
  }

  if (highlights) {
    if (ranges.length) {
      const highlight = new Highlight();
      for (const range of ranges) highlight.add(range);
      highlights.set("search", highlight);
    } else {
      highlights.delete("search");
    }
  }

  wasActive = active;
  settle();
}

function schedule() {
  frame ||= requestAnimationFrame(apply);
}

function settle(focusTarget: EventTarget | null = document.activeElement) {
  if (isActive() || (focusTarget instanceof Node && root.contains(focusTarget))) return;
  header.removeAttribute("data-search-open");
}

function reset() {
  query = "";
  input.value = "";
  schedule();
}

function open() {
  header.setAttribute("data-search-open", "");
  input.focus();
}

function close(returnFocus: boolean) {
  reset();
  header.removeAttribute("data-search-open");
  if (returnFocus) toggle.focus();
  else input.blur();
}

function syncPlaceholder() {
  input.placeholder = (lang === "pl" ? input.dataset.phPl : input.dataset.phEn) ?? "";
}

syncPlaceholder();

input.addEventListener("focus", () => indexFor(lang));

input.addEventListener("input", () => {
  query = normalizeQuery(input.value);
  queryChanged = true;
  schedule();
});

input.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.isComposing) return;
  event.preventDefault();
  input.blur();
});

root.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.isComposing) return;
  event.preventDefault();
  if (!wide.matches) {
    close(true);
  } else if (isActive()) {
    reset();
    input.focus();
  } else {
    input.blur();
  }
});

root.addEventListener("focusout", (event) => settle(event.relatedTarget));

toggle.addEventListener("click", open);

closeButton.addEventListener("click", (event) => close(event.detail === 0));

clearButton.addEventListener("click", () => {
  reset();
  input.focus();
});

document.addEventListener("click", (event) => {
  const link = (event.target as Element).closest<HTMLElement>("[data-edge-filter]");
  if (!link || !isActive()) return;
  flippedBySearch.delete(link.closest<HTMLElement>("[data-search-item]")!);
  query = "";
  input.value = "";
  cancelAnimationFrame(frame);
  apply();
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) {
    return;
  }
  const target = event.target as HTMLElement;
  if (target.isContentEditable || target.closest("input, textarea, select")) return;
  event.preventDefault();
  open();
  input.select();
});

document.addEventListener(
  "touchmove",
  (event) => {
    if (document.activeElement === input && !root.contains(event.target as Node)) input.blur();
  },
  { passive: true },
);

wide.addEventListener("change", () => settle());

document.addEventListener("edge-filter-change", () => {
  if (isActive()) schedule();
});

new MutationObserver(() => {
  if (currentLang() === lang) return;
  lang = currentLang();
  syncPlaceholder();
  reset();
}).observe(html, { attributes: true, attributeFilter: ["data-lang"] });
