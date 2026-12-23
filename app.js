import { VERSION } from "./version.js";
import {
  HK_TABLES, HK_DEFAULTS, HK_PATTERNS, hkValue, hkDeltas,
  HAN_CHOICES, FU_CHOICES, riichiBase, riichiLimitName, riichiWin, riichiDraw,
} from "./scoring.js";

// ---------------------------------------------------------------- state

// Keys are prefixed because every Alex site shares one origin (alexknight0.github.io).
const KEY = "mahjong-calculator.state.v1";
const WIND_ZH = ["東", "南", "西", "北"];
const WIND_EN = ["East", "South", "West", "North"];

const $ = (sel) => document.querySelector(sel);

function defaultNames() {
  return ["Player 1", "Player 2", "Player 3", "Player 4"];
}
function newHK(names, settings) {
  return { names: names || defaultNames(), scores: [0, 0, 0, 0], history: [], settings: { ...HK_DEFAULTS, ...settings } };
}
function newRI(names, start = 25000) {
  return { names: names || defaultNames(), start, scores: [start, start, start, start], idx: 0, honba: 0, sticks: 0, history: [] };
}

let state = load() || { mode: "hk", hk: newHK(), ri: newRI() };

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.hk && s.ri) return s;
  } catch {
    // Corrupt or missing save: start fresh.
  }
  return null;
}
function save() {
  localStorage.setItem(KEY, JSON.stringify(state));
}

const game = () => state[state.mode];
// What a hand changes (so Undo can put it back). Names, settings and history are not part of it.
const snap = (g) => JSON.stringify({ scores: g.scores, idx: g.idx, honba: g.honba, sticks: g.sticks });
const dealerSeat = (g) => g.idx % 4;

// ---------------------------------------------------------------- helpers

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (n) => String(Math.round(n * 100) / 100);
const fmtScore = (n) => (state.mode === "ri" ? Math.round(n).toLocaleString("en-US") : num(n));
const signed = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + fmtScore(Math.abs(n));
const nameOf = (g, i) => g.names[i].trim() || `Player ${i + 1}`;

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2200);
}

function seg(field, options, current, cls = "") {
  return `<div class="seg ${cls}">${options
    .map(([v, label]) => `<button type="button" data-set="${field}" data-val="${esc(v)}" aria-pressed="${String(v) === String(current)}">${esc(label)}</button>`)
    .join("")}</div>`;
}
function preview(g, deltas, extra = "") {
  return `<div class="preview"><div class="head"><span>Change</span><span></span></div>${deltas
    .map((d, i) => `<div><span>${esc(nameOf(g, i))}</span><span class="${d > 0 ? "pos" : d < 0 ? "neg" : ""}">${d === 0 ? "0" : signed(d)}</span></div>`)
    .join("")}${extra}</div>`;
}
const seatOptions = (g, skip = -1) => g.names.map((_, i) => [i, nameOf(g, i)]).filter(([i]) => i !== skip);

// ---------------------------------------------------------------- main screen

function render() {
  const g = game();
  for (const b of document.querySelectorAll("#tabs button")) b.setAttribute("aria-selected", String(b.dataset.mode === state.mode));
  $("#draw").hidden = state.mode !== "ri";
  $("#undo").disabled = g.history.length === 0;

  if (state.mode === "hk") {
    const s = g.settings;
    $("#info").innerHTML = `Hand <b>${g.history.length + 1}</b> · minimum <b>${s.minFaan}</b> faan · limit <b>${s.limit}</b> faan`;
  } else {
    $("#info").innerHTML = `<b>${WIND_EN[Math.floor(g.idx / 4) % 4]} ${(g.idx % 4) + 1}</b> · honba <b>${g.honba}</b> · riichi sticks <b>${g.sticks}</b>`;
  }

  $("#seats").innerHTML = g.names
    .map((n, i) => {
      const dealer = state.mode === "ri" && i === dealerSeat(g);
      const wind = state.mode === "ri" ? WIND_ZH[(i - dealerSeat(g) + 4) % 4] : "";
      return `<div class="seat${dealer ? " dealer" : ""}">
        ${wind ? `<span class="wind" title="${WIND_EN[(i - dealerSeat(g) + 4) % 4]}">${wind}</span>` : ""}
        <input type="text" data-seat="${i}" value="${esc(n)}" aria-label="Player ${i + 1} name" maxlength="20" enterkeyhint="done">
        <div class="score${g.scores[i] < 0 ? " neg" : ""}">${fmtScore(g.scores[i])}</div>
        ${dealer ? `<div class="tag">Dealer 莊</div>` : ""}
      </div>`;
    })
    .join("");

  $("#history-title").textContent = `Hands (${g.history.length})`;
  $("#history").innerHTML = g.history.length
    ? [...g.history].reverse().map((h) => `<li><span class="what">${esc(h.text)}</span><span class="moves">${h.deltas
        .map((d, i) => (d ? `${esc(nameOf(g, i))} ${signed(d)}` : ""))
        .filter(Boolean)
        .join(" · ")}</span></li>`).join("")
    : `<li class="empty">No hands yet. Tap “Add hand” when someone wins.</li>`;
}

$("#seats").addEventListener("change", (e) => {
  const i = e.target.dataset.seat;
  if (i === undefined) return;
  game().names[+i] = e.target.value;
  save();
  render();
});
$("#seats").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.dataset.seat !== undefined) e.target.blur();
});
$("#tabs").addEventListener("click", (e) => {
  const m = e.target.closest("button")?.dataset.mode;
  if (!m) return;
  state.mode = m;
  save();
  render();
});
$("#undo").addEventListener("click", () => {
  const g = game();
  const last = g.history.pop();
  if (!last) return;
  Object.assign(g, JSON.parse(last.before));
  save();
  render();
  toast("Undid the last hand");
});

// ---------------------------------------------------------------- hand dialog

const dlg = $("#hand-dialog");
const form = $("#hand-form");
let kind = null; // "hk-win" | "ri-win" | "ri-draw"
let h = null; // the hand being entered

function openHand(k) {
  kind = k;
  if (k === "hk-win") {
    h = { winner: 0, type: "discard", discarder: 1, patterns: new Set(), other: 0 };
  } else if (k === "ri-win") {
    h = { winner: 0, type: "ron", discarder: 1, han: 1, fu: 30, riichi: new Set() };
  } else {
    h = { tenpai: new Set(), riichi: new Set() };
  }
  renderHand();
  dlg.showModal();
}

const hkFaan = () => [...h.patterns].reduce((a, i) => a + HK_PATTERNS[i][1], 0) + h.other;

function hkTsumoPatternIndex() {
  return HK_PATTERNS.findIndex(([n]) => n.startsWith("Self-draw"));
}

// Computes the hand's result from the draft, or null when it can't be saved yet.
function compute() {
  const g = game();
  if (kind === "hk-win") {
    const s = g.settings;
    const faan = hkFaan();
    const deltas = hkDeltas({ winner: h.winner, type: h.type, discarder: h.discarder, faan }, s);
    const { value, faan: used } = hkValue(faan, s);
    const who = nameOf(g, h.winner);
    const how = h.type === "tsumo" ? "by self-draw" : `off ${nameOf(g, h.discarder)}`;
    return {
      deltas,
      error: faan < s.minFaan ? `Needs at least ${s.minFaan} faan to win (this hand has ${faan}).` : "",
      text: `${who} won ${how}, ${faan} faan${used < faan ? ` (limit ${used})` : ""}`,
      note: `${used} faan = ${num(value)} points${h.type === "tsumo" ? ", each player pays half" : s.split === "half" ? ", others pay half" : ""}`,
    };
  }
  if (kind === "ri-win") {
    const dealer = dealerSeat(g);
    const r = riichiWin({ ...h, dealer, riichi: [...h.riichi], honba: g.honba, sticks: g.sticks });
    const limit = riichiLimitName(h.han, h.fu);
    const how = h.type === "tsumo" ? "by tsumo" : `ron off ${nameOf(g, h.discarder)}`;
    const score = h.han >= 5 ? (limit || "") : `${h.han} han ${h.fu} fu`;
    return {
      deltas: r.deltas,
      error: "",
      text: `${nameOf(g, h.winner)} won ${how}, ${score}${h.han >= 5 && h.han < 13 ? ` (${h.han} han)` : ""}`,
      note: `${limit ? limit + ", " : ""}base ${r.base}${g.honba ? `, ${g.honba} honba` : ""}${r.riichiBonus ? `, ${r.riichiBonus / 1000} riichi stick${r.riichiBonus > 1000 ? "s" : ""} to winner` : ""}`,
    };
  }
  const tenpai = [...h.tenpai];
  return {
    deltas: riichiDraw({ tenpai, riichi: [...h.riichi] }),
    error: "",
    text: `Exhaustive draw, ${tenpai.length ? tenpai.map((i) => nameOf(g, i)).join(", ") + " tenpai" : "nobody tenpai"}`,
    note: "",
  };
}

function toggleBtns(g, field, set) {
  return `<div class="seg chips">${g.names
    .map((_, i) => `<button type="button" data-toggle="${field}" data-val="${i}" aria-pressed="${set.has(i)}">${esc(nameOf(g, i))}</button>`)
    .join("")}</div>`;
}

function renderHand() {
  const g = game();
  const r = compute();
  const scroll = dlg.scrollTop;
  let body = "";

  if (kind === "hk-win" || kind === "ri-win") {
    body += `<h2>${kind === "hk-win" ? "Hong Kong hand" : "Riichi hand"}</h2>
      <div class="field"><span class="lbl">Winner</span>${seg("winner", seatOptions(g), h.winner)}</div>
      <div class="field"><span class="lbl">Won by</span>${seg("type", [["discard", kind === "ri-win" ? "Ron" : "Discard"], ["tsumo", kind === "ri-win" ? "Tsumo" : "Self-draw"]], h.type === "ron" ? "discard" : h.type)}</div>`;
    if (h.type === "discard" || h.type === "ron") {
      body += `<div class="field"><span class="lbl">Discarded by</span>${seg("discarder", seatOptions(g, h.winner), h.discarder)}</div>`;
    }
  }

  if (kind === "hk-win") {
    body += `<div class="field"><span class="lbl">Hands (tap to add their faan)</span><div class="seg chips">${HK_PATTERNS
      .map(([n, f], i) => `<button type="button" data-toggle="pattern" data-val="${i}" aria-pressed="${h.patterns.has(i)}">${esc(n)} · ${f}</button>`)
      .join("")}</div></div>
      <div class="field"><span class="lbl">Other faan (flowers, dragon, seat and round wind pungs)</span>
        <div class="stepper"><button type="button" data-step="other" data-val="-1" aria-label="Fewer">−</button><output>${h.other}</output><button type="button" data-step="other" data-val="1" aria-label="More">+</button></div></div>
      <div class="field"><span class="lbl">Total</span><span class="big">${hkFaan()} faan</span></div>`;
  }

  if (kind === "ri-win") {
    body += `<div class="field"><label for="han">Han</label><select id="han" data-select="han">${HAN_CHOICES
      .map(([v, l]) => `<option value="${v}"${v === h.han ? " selected" : ""}>${l}</option>`)
      .join("")}</select></div>`;
    if (h.han < 5) {
      body += `<div class="field"><label for="fu">Fu</label><select id="fu" data-select="fu">${FU_CHOICES
        .map((v) => `<option value="${v}"${v === h.fu ? " selected" : ""}>${v} fu</option>`)
        .join("")}</select></div>`;
    }
  }

  if (kind === "ri-win" || kind === "ri-draw") {
    if (kind === "ri-draw") body += `<h2>Exhaustive draw</h2><div class="field"><span class="lbl">Tenpai at the end</span>${toggleBtns(g, "tenpai", h.tenpai)}</div>`;
    body += `<div class="field"><span class="lbl">Declared riichi this hand (pays 1,000)</span>${toggleBtns(g, "riichi", h.riichi)}</div>`;
  }

  body += preview(g, r.deltas, r.note ? `<div class="head"><span>${esc(r.note)}</span><span></span></div>` : "");
  if (r.error) body += `<p class="error">${esc(r.error)}</p>`;
  body += `<div class="actions"><button type="button" data-act="cancel">Cancel</button><button type="button" data-act="save" class="primary"${r.error ? " disabled" : ""}>Save hand</button></div>`;

  form.innerHTML = body;
  dlg.scrollTop = scroll;
}

form.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const v = b.dataset.val;
  if (b.dataset.set) {
    const f = b.dataset.set;
    if (f === "winner") {
      h.winner = +v;
      if (h.discarder === h.winner) h.discarder = [0, 1, 2, 3].find((i) => i !== h.winner);
    } else if (f === "discarder") {
      h.discarder = +v;
    } else if (f === "type") {
      // Ron/Discard are stored as "discard" for Hong Kong and "ron" for riichi.
      h.type = v === "tsumo" ? "tsumo" : kind === "ri-win" ? "ron" : "discard";
      if (kind === "hk-win") {
        const t = hkTsumoPatternIndex();
        if (v === "tsumo") h.patterns.add(t);
        else h.patterns.delete(t);
      }
    }
  } else if (b.dataset.toggle) {
    const set = b.dataset.toggle === "pattern" ? h.patterns : h[b.dataset.toggle];
    const k = +v;
    if (set.has(k)) set.delete(k);
    else set.add(k);
  } else if (b.dataset.step) {
    h.other = Math.max(0, Math.min(40, h.other + +v));
  } else if (b.dataset.act === "cancel") {
    dlg.close();
    return;
  } else if (b.dataset.act === "save") {
    saveHand();
    return;
  }
  renderHand();
});
form.addEventListener("change", (e) => {
  const f = e.target.dataset.select;
  if (!f) return;
  h[f] = +e.target.value;
  renderHand();
});
form.addEventListener("submit", (e) => e.preventDefault());

function saveHand() {
  const g = game();
  const r = compute();
  if (r.error) return;
  const before = snap(g);
  r.deltas.forEach((d, i) => (g.scores[i] += d));

  if (kind === "ri-win") {
    g.sticks = 0;
    if (h.winner === dealerSeat(g)) g.honba++;
    else {
      g.honba = 0;
      g.idx++;
    }
  } else if (kind === "ri-draw") {
    g.sticks += h.riichi.size;
    g.honba++;
    if (!h.tenpai.has(dealerSeat(g))) g.idx++;
  }
  g.history.push({ text: r.text, deltas: r.deltas, before });
  save();
  dlg.close();
  render();
}

$("#add").addEventListener("click", () => openHand(state.mode === "hk" ? "hk-win" : "ri-win"));
$("#draw").addEventListener("click", () => openHand("ri-draw"));

// ---------------------------------------------------------------- game menu

const menu = $("#menu-dialog");

function renderSettings() {
  const g = game();
  let html = "";
  if (state.mode === "hk") {
    const s = g.settings;
    const opts = (list, cur) => list.map(([v, l]) => `<option value="${v}"${String(v) === String(cur) ? " selected" : ""}>${l}</option>`).join("");
    html = `<div class="field"><label for="s-table">Points table</label><select id="s-table" data-s="table">${opts(Object.entries(HK_TABLES).map(([k, t]) => [k, t.name]), s.table)}</select></div>
      <div class="field"><label for="s-limit">Limit (most faan counted)</label><select id="s-limit" data-s="limit">${opts([3, 5, 7, 8, 10, 13].map((n) => [n, `${n} faan`]), s.limit)}</select></div>
      <div class="field"><label for="s-min">Minimum faan to win</label><select id="s-min" data-s="minFaan">${opts([0, 1, 2, 3, 4].map((n) => [n, `${n} faan`]), s.minFaan)}</select></div>
      <div class="field"><label for="s-split">Paying for a discard win</label><select id="s-split" data-s="split">${opts([["full", "Discarder pays everything (全銃)"], ["half", "Discarder pays full, others pay half (半銃)"]], s.split)}</select></div>
      <div class="field"><label for="s-unit">Points per unit (stake)</label><input id="s-unit" data-s="unit" type="number" min="0.01" step="any" value="${s.unit}"></div>
      <p class="note">Self-draw: every other player pays half of the table value. Changing these affects hands you add from now on.</p>`;
  } else {
    html = `<div class="field"><label for="s-start">Starting points (used by New game)</label><input id="s-start" data-s="start" type="number" min="0" step="1000" value="${g.start}"></div>
      <p class="note">Dealer rotates when the dealer doesn't win or isn't tenpai at a draw. Honba and riichi sticks are tracked for you. Two players winning off the same discard: add the two wins as separate hands, the nearer player to the discarder first.</p>`;
  }
  $("#settings").innerHTML = html;
}
$("#settings").addEventListener("change", (e) => {
  const k = e.target.dataset.s;
  if (!k) return;
  const g = game();
  if (state.mode === "hk") {
    const v = k === "table" || k === "split" ? e.target.value : Math.max(0.01, Number(e.target.value) || 1);
    g.settings[k] = v;
    if (k === "limit" || k === "minFaan") g.settings[k] = +v;
  } else {
    g.start = Math.max(0, Math.round(Number(e.target.value) || 0));
  }
  save();
  render();
});
$("#menu").addEventListener("click", () => {
  renderSettings();
  menu.showModal();
});
$("#menu-close").addEventListener("click", () => menu.close());
$("#new-game").addEventListener("click", () => {
  const g = game();
  if (!confirm("Start a new game? Scores and hands are cleared (names are kept).")) return;
  state[state.mode] = state.mode === "hk" ? newHK(g.names, g.settings) : newRI(g.names, g.start);
  save();
  menu.close();
  render();
});

// ---------------------------------------------------------------- version check
// The update light is shared by Alex's Pages sites (github.com/alexknight0/pages-common).
// Everything is saved after each change, so updating (which reloads the page) loses nothing.
// Loaded dynamically so the calculator still works if jsDelivr is unreachable.

import("https://cdn.jsdelivr.net/gh/alexknight0/pages-common@1.0.0/update.js")
  .then(({ initUpdateLight }) => initUpdateLight({
    version: VERSION,
    buttons: "#version",
    report: toast,
  }))
  .catch((e) => {
    console.warn("update light:", e);
    for (const b of document.querySelectorAll(".version")) {
      b.dataset.state = "unknown";
      b.title = "Couldn't load the update check (offline?).";
    }
  });

render();
