import { fold } from "../../data/fold";

export interface TextSegment {
  text: string;
  breakBefore: boolean;
}

export interface SearchText {
  text: string;
  segment: Int32Array;
  start: Int32Array;
  end: Int32Array;
}

const foldedChars = new Map<string, string>();

function foldChar(char: string): string {
  let folded = foldedChars.get(char);
  if (folded === undefined) {
    folded = /\s/.test(char) ? " " : fold(char);
    foldedChars.set(char, folded);
  }
  return folded;
}

export function normalizeQuery(raw: string): string {
  return Array.from(raw, foldChar).join("").replace(/ +/g, " ").trim();
}

export function buildText(segments: TextSegment[]): SearchText {
  let text = "";
  const segment: number[] = [];
  const start: number[] = [];
  const end: number[] = [];
  let pendingGap = "";

  segments.forEach((current, index) => {
    if (current.breakBefore) pendingGap = "\n";
    let offset = 0;
    for (const char of current.text) {
      const charStart = offset;
      offset += char.length;
      const folded = foldChar(char);
      if (folded === " ") {
        pendingGap ||= " ";
      } else if (!folded) {
        if (!pendingGap && segment[segment.length - 1] === index) end[end.length - 1] = offset;
      } else {
        if (pendingGap && text) {
          text += pendingGap;
          segment.push(index);
          start.push(charStart);
          end.push(charStart);
        }
        pendingGap = "";
        text += folded;
        for (let unit = 0; unit < folded.length; unit++) {
          segment.push(index);
          start.push(charStart);
          end.push(offset);
        }
      }
    }
  });

  return {
    text,
    segment: Int32Array.from(segment),
    start: Int32Array.from(start),
    end: Int32Array.from(end),
  };
}

export function findAll(text: string, query: string): [number, number][] {
  const hits: [number, number][] = [];
  if (!query) return hits;
  for (let at = text.indexOf(query); at !== -1; at = text.indexOf(query, at + query.length)) {
    hits.push([at, at + query.length]);
  }
  return hits;
}
