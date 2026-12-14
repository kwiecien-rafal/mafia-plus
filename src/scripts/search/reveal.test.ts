import assert from "node:assert/strict";
import { test } from "node:test";
import { scrollDelta } from "./reveal";

const view = { top: 50, bottom: 350 };

test("keeps the section heading in view when the hit still fits below it", () => {
  assert.equal(scrollDelta(view, { top: 500, bottom: 520 }, [300, 400]), 250);
});

test("falls back to the block top when the section heading would push the hit out", () => {
  assert.equal(scrollDelta(view, { top: 650, bottom: 670 }, [300, 400]), 350);
});

test("places the hit a third of the way down when even the block top is too far above", () => {
  assert.equal(scrollDelta(view, { top: 1200, bottom: 1220 }, [300, 400]), 1050);
});

test("accepts a hit that ends exactly at the bottom edge", () => {
  assert.equal(scrollDelta(view, { top: 680, bottom: 700 }, [400]), 350);
});

test("scrolls up when the target sits above the view", () => {
  assert.equal(scrollDelta(view, { top: -180, bottom: -160 }, [-300, -200]), -350);
});

test("aligns a lone target with the top of the view", () => {
  assert.equal(scrollDelta(view, { top: 900, bottom: 960 }, [900]), 850);
});
