// Pure scoring functions for Hong Kong and Riichi mahjong. No DOM access, so they can be
// tested with node (tests/scoring.test.mjs).

// ---------------------------------------------------------------- Hong Kong

// Points for a hand of N faan (index = faan). "standard" is the common Hong Kong table
// (3 faan = 8, 5 = 24, 7 = 48, 10 = 128); "doubling" doubles for every faan.
export const HK_TABLES = {
  standard: {
    name: "Standard (3 = 8, 5 = 24, 7 = 48, 10 = 128)",
    values: [1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384],
  },
  doubling: {
    name: "Doubling (each faan doubles)",
    values: Array.from({ length: 14 }, (_, i) => 2 ** i),
  },
};

export const HK_DEFAULTS = { table: "standard", limit: 10, minFaan: 3, split: "full", unit: 1, allPairs: false, allPairsFaan: 4 };

// Returns { value, faan } where value is what a discarder pays for a winning hand.
export function hkValue(faan, s) {
  const f = Math.max(0, Math.min(faan, s.limit));
  return { value: HK_TABLES[s.table].values[f] * s.unit, faan: f };
}

// Seat-indexed change in points for one hand.
//   type "discard": discarder pays the full value. split "half" (半銃): the other two pay half.
//   type "tsumo": every other player pays half the value.
export function hkDeltas({ winner, type, discarder, faan }, s) {
  const { value } = hkValue(faan, s);
  const d = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    if (i === winner) continue;
    let pay = 0;
    if (type === "tsumo") pay = value / 2;
    else if (i === discarder) pay = value;
    else if (s.split === "half") pay = value / 2;
    d[i] -= pay;
    d[winner] += pay;
  }
  return d;
}

// Common hands, with their faan. Dragon, wind and flower faan go in the "other" stepper.
export const HK_PATTERNS = [
  ["Self-draw 自摸", 1],
  ["Concealed 門前清", 1],
  ["All chows 平糊", 1],
  ["Last tile 海底撈月", 1],
  ["After a kong 槓上開花", 1],
  ["No flowers 無花", 1],
  ["All pungs 對對糊", 3],
  ["Mixed one suit 混一色", 3],
  ["Small three dragons 小三元", 5],
  ["Full flush 清一色", 7],
  ["Mixed terminals 混么九", 7],
  ["Big three dragons 大三元", 8],
  ["All concealed pungs 坎坎糊", 8],
  ["Small four winds 小四喜", 10],
  ["All honours 字一色", 10],
  ["Big four winds 大四喜", 13],
  ["All terminals 清么九", 13],
  ["Thirteen orphans 十三么", 13],
  ["Four kongs 十八羅漢", 13],
  ["Nine gates 九子連環", 13],
];

// ---------------------------------------------------------------- Riichi

export const HAN_CHOICES = [
  ...Array.from({ length: 12 }, (_, i) => [i + 1, `${i + 1} han`]),
  [13, "Yakuman"],
  [26, "Double yakuman"],
  [39, "Triple yakuman"],
];
export const FU_CHOICES = [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110];

const up100 = (n) => Math.ceil(n / 100) * 100;

export function riichiBase(han, fu) {
  if (han >= 13) return 8000 * Math.floor(han / 13);
  if (han >= 11) return 6000;
  if (han >= 8) return 4000;
  if (han >= 6) return 3000;
  const b = fu * 2 ** (han + 2);
  return han >= 5 || b > 2000 ? 2000 : b;
}

export function riichiLimitName(han, fu) {
  if (han >= 13) return han >= 39 ? "Triple yakuman" : han >= 26 ? "Double yakuman" : "Yakuman";
  if (han >= 11) return "Sanbaiman";
  if (han >= 8) return "Baiman";
  if (han >= 6) return "Haneman";
  if (riichiBase(han, fu) === 2000) return "Mangan";
  return "";
}

// A won hand. riichi = seats that declared riichi this hand (each puts 1000 on the table).
// sticks = 1000-point sticks already on the table. Returns seat-indexed deltas and a breakdown.
export function riichiWin({ winner, type, discarder, dealer, han, fu, honba, sticks, riichi }) {
  const base = riichiBase(han, fu);
  const d = [0, 0, 0, 0];
  const pays = [0, 0, 0, 0];
  if (type === "ron") {
    pays[discarder] = up100(base * (winner === dealer ? 6 : 4)) + 300 * honba;
  } else {
    for (let i = 0; i < 4; i++) {
      if (i === winner) continue;
      pays[i] = up100(base * (winner === dealer || i === dealer ? 2 : 1)) + 100 * honba;
    }
  }
  for (let i = 0; i < 4; i++) {
    d[i] -= pays[i];
    d[winner] += pays[i];
  }
  for (const r of riichi) d[r] -= 1000;
  const bonus = (sticks + riichi.length) * 1000;
  d[winner] += bonus;
  return { deltas: d, base, pays, riichiBonus: bonus };
}

// An exhaustive draw. tenpai = seats that were ready. Noten players pay 3000 in total.
export function riichiDraw({ tenpai, riichi }) {
  const d = [0, 0, 0, 0];
  const n = tenpai.length;
  if (n > 0 && n < 4) {
    for (let i = 0; i < 4; i++) d[i] += tenpai.includes(i) ? 3000 / n : -3000 / (4 - n);
  }
  for (const r of riichi) d[r] -= 1000;
  return d;
}
