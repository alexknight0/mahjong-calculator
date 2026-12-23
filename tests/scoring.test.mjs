import assert from "node:assert/strict";
import { hkDeltas, HK_DEFAULTS, riichiWin, riichiDraw, riichiBase } from "../scoring.js";

const sum = (a) => a.reduce((x, y) => x + y, 0);
// Hong Kong
let d = hkDeltas({ winner: 0, type: "discard", discarder: 2, faan: 3 }, HK_DEFAULTS);
assert.deepEqual(d, [8, 0, -8, 0]);
d = hkDeltas({ winner: 1, type: "discard", discarder: 0, faan: 3 }, { ...HK_DEFAULTS, split: "half" });
assert.deepEqual(d, [-8, 16, -4, -4]);
d = hkDeltas({ winner: 3, type: "tsumo", faan: 5 }, HK_DEFAULTS);
assert.deepEqual(d, [-12, -12, -12, 36]);
d = hkDeltas({ winner: 0, type: "tsumo", faan: 13 }, HK_DEFAULTS); // capped at limit 10 = 128
assert.deepEqual(d, [192, -64, -64, -64]);

// Riichi: known values
assert.equal(riichiBase(1, 30), 240);
assert.equal(riichiBase(4, 40), 2000);
assert.equal(riichiBase(3, 70), 2000);
const w = (o) => riichiWin({ honba: 0, sticks: 0, riichi: [], dealer: 0, ...o });
assert.deepEqual(w({ winner: 1, type: "ron", discarder: 2, han: 1, fu: 30 }).deltas, [0, 1000, -1000, 0]);
assert.deepEqual(w({ winner: 0, type: "ron", discarder: 3, han: 3, fu: 30 }).deltas, [5800, 0, 0, -5800]);
// non-dealer 3han30fu tsumo: 1000/2000
assert.deepEqual(w({ winner: 1, type: "tsumo", han: 3, fu: 30 }).deltas, [-2000, 4000, -1000, -1000]);
assert.deepEqual(w({ winner: 0, type: "tsumo", han: 5, fu: 30 }).deltas, [12000, -4000, -4000, -4000]);
assert.deepEqual(w({ winner: 2, type: "ron", discarder: 1, han: 13, fu: 30 }).deltas, [0, -32000, 32000, 0]);
// honba and sticks and riichi
let r = riichiWin({ winner: 1, type: "ron", discarder: 2, dealer: 0, han: 2, fu: 30, honba: 2, sticks: 1, riichi: [1, 3] });
assert.deepEqual(r.deltas, [0, 2000 - 1000 + 3000 + 600 + 0, -(2000 + 600), -1000].map((x, i) => i === 1 ? 2000 + 600 + 3000 - 1000 : x));
assert.equal(sum(r.deltas), 1000); // the stick already on the table
assert.equal(sum(riichiWin({ winner: 3, type: "tsumo", han: 4, fu: 30, honba: 3, sticks: 2, riichi: [0], dealer: 1 }).deltas), 2000);
// draws
assert.deepEqual(riichiDraw({ tenpai: [0], riichi: [] }), [3000, -1000, -1000, -1000]);
assert.deepEqual(riichiDraw({ tenpai: [0, 1], riichi: [0] }), [500, 1500, -1500, -1500]);
assert.deepEqual(riichiDraw({ tenpai: [], riichi: [] }), [0, 0, 0, 0]);
console.log("scoring ok");
