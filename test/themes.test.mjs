import test from "node:test";
import assert from "node:assert/strict";
import {palettes, fields, defaults, restore, isColor, contrast} from "../public/palettes.js";

for (const [name,pair] of Object.entries(palettes)) {
  for (const mode of ["light","dark"]) test(name + " / " + mode, () => {
    const colors = pair[mode];
    assert.deepEqual(Object.keys(colors), Object.keys(fields));
    assert.ok(Object.values(colors).every(isColor));
    for (const [a,b] of [
      ["ink","bg"], ["ink","panel"], ["muted","bg"], ["muted","panel"], ["muted","bar"],
      ["on","accent"], ["headline","bg"], ["headline","bar"], ["tape","bg"], ["price","panel"],
      ["accent","bg"], ["accent","panel"],
    ]) assert.ok(contrast(colors[a],colors[b]) >= 4.5, a + " on " + b);
  });
}

test("Stored custom colors survive the old flat format", () => {
  const theme = restore({bg:"#f6f5f0",ink:"#241827",radius:"12",motion:false});
  assert.equal(theme.palette,"Бумага");
  assert.equal(theme.mode,"light");
  assert.equal(theme.light.ink,"#241827");
  assert.equal(theme.radius,12);
  assert.equal(theme.motion,false);
  assert.deepEqual(restore(theme),theme);
});

test("Invalid preferences fall back to safe values", () => {
  assert.deepEqual(restore(null), defaults);
  assert.deepEqual(restore({mode:"foo",palette:"constructor",dark:{ink:"red"},image:"url(https://example.org)"}), defaults);
  assert.equal(restore({opacity:0}).opacity,10);
  assert.equal(restore({radius:900}).radius,44);
});
