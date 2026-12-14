export interface Span {
  top: number;
  bottom: number;
}

export function scrollDelta(view: Span, hit: Span, contextTops: number[]): number {
  const room = view.bottom - view.top;
  const anchor = contextTops.find((top) => hit.bottom - top <= room) ?? hit.top - room / 3;
  return anchor - view.top;
}
