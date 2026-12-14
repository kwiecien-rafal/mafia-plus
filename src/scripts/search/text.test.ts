import assert from "node:assert/strict";
import { test } from "node:test";
import { buildText, findAll, normalizeQuery, type SearchText, type TextSegment } from "./text";

const line = (text: string): TextSegment => ({ text, breakBefore: true });
const inline = (text: string): TextSegment => ({ text, breakBefore: false });

function locate(built: SearchText, [from, to]: [number, number]) {
  return {
    startSegment: built.segment[from],
    startOffset: built.start[from],
    endSegment: built.segment[to - 1],
    endOffset: built.end[to - 1],
  };
}

test("ignores case and Polish accents", () => {
  const built = buildText([line("Żołnierz ZAŻÓŁĆ gęślą jaźń")]);
  assert.equal(built.text, "zolnierz zazolc gesla jazn");
  assert.deepEqual(findAll(built.text, normalizeQuery("ZOLNIERZ")), [[0, 8]]);
  assert.deepEqual(findAll(built.text, normalizeQuery("Gęślą")), [[16, 21]]);
  assert.deepEqual(findAll(buildText([line("Lekarza")]).text, normalizeQuery("lekarz")), [[0, 6]]);
});

test("matches a phrase across bold markup", () => {
  const built = buildText([line("Every Night, the "), inline("Doctor"), inline(" heals.")]);
  const hits = findAll(built.text, normalizeQuery("the doctor heals"));
  assert.equal(hits.length, 1);
  assert.deepEqual(locate(built, hits[0]), {
    startSegment: 0,
    startOffset: 13,
    endSegment: 2,
    endOffset: 6,
  });
});

test("does not match a phrase across separate blocks", () => {
  const built = buildText([line("Doctor"), line("Every Night")]);
  assert.equal(built.text, "doctor\nevery night");
  assert.deepEqual(findAll(built.text, normalizeQuery("doctor every")), []);
  assert.deepEqual(findAll(built.text, normalizeQuery("every night")), [[7, 18]]);
});

test("collapses whitespace and newlines", () => {
  assert.equal(buildText([line("  one \n\t two  ")]).text, "one two");
  assert.equal(buildText([line("one "), inline(" two")]).text, "one two");
  assert.equal(buildText([line("one "), line(" two")]).text, "one\ntwo");
  assert.equal(buildText([line("one two")]).text, "one two");
  assert.equal(normalizeQuery("  One \n  TWO "), "one two");
});

test("maps positions back past emoji", () => {
  const built = buildText([line("👍 thumbs up")]);
  const [word] = findAll(built.text, normalizeQuery("thumbs"));
  assert.deepEqual(locate(built, word), {
    startSegment: 0,
    startOffset: 3,
    endSegment: 0,
    endOffset: 9,
  });
  const [emoji] = findAll(built.text, normalizeQuery("👍"));
  assert.deepEqual(locate(built, emoji), {
    startSegment: 0,
    startOffset: 0,
    endSegment: 0,
    endOffset: 2,
  });
});

test("finds every non-overlapping hit", () => {
  assert.deepEqual(findAll("aaaa", "aa"), [
    [0, 2],
    [2, 4],
  ]);
  const built = buildText([line("Doctor heals. The Doctor sleeps.")]);
  assert.deepEqual(findAll(built.text, normalizeQuery("doctor")), [
    [0, 6],
    [18, 24],
  ]);
});

test("treats a whitespace-only query as empty", () => {
  assert.equal(normalizeQuery(" \n\t "), "");
  assert.deepEqual(findAll("anything", normalizeQuery("   ")), []);
});

test("matches typographic quotes typed as plain ones", () => {
  const built = buildText([line("The GM's call")]);
  assert.deepEqual(findAll(built.text, normalizeQuery("GM’s")), [[4, 8]]);
  assert.deepEqual(findAll(buildText([line("„Gotcha!”")]).text, normalizeQuery('"gotcha!"')), [[0, 9]]);
});

test("keeps a decomposed accent inside the match", () => {
  const built = buildText([line("Café noir")]);
  assert.equal(built.text, "cafe noir");
  const [hit] = findAll(built.text, normalizeQuery("café"));
  assert.deepEqual(locate(built, hit), {
    startSegment: 0,
    startOffset: 0,
    endSegment: 0,
    endOffset: 5,
  });
});
