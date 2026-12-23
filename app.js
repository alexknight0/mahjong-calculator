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
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
// A session is one sitting of play. id/started/photos let it be kept, listed and tallied later.
function newHK(names, settings) {
  return { id: uid(), started: new Date().toISOString(), photos: [], names: names || defaultNames(), scores: [0, 0, 0, 0], history: [], settings: { ...HK_DEFAULTS, ...settings } };
}
function newRI(names, start = 25000) {
  return { id: uid(), started: new Date().toISOString(), photos: [], names: names || defaultNames(), start, scores: [start, start, start, start], idx: 0, honba: 0, sticks: 0, history: [] };
}

let state = load() || { mode: "hk", hk: newHK(), ri: newRI(), past: { hk: [], ri: [] } };

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.hk && s.ri) {
      // Saves from before sessions existed lack these fields.
      s.past = s.past || { hk: [], ri: [] };
      for (const m of ["hk", "ri"]) {
        for (const g of [s[m], ...s.past[m]]) {
          g.id = g.id || uid();
          g.started = g.started || new Date().toISOString();
          g.photos = g.photos || [];
          if (m === "hk") g.settings = { ...HK_DEFAULTS, ...g.settings };
        }
      }
      return s;
    }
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

  renderPhotos($("#photos"), g);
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
    // faan is what gets scored. It is typed in directly, or filled in by "Calculate together" (calc).
    h = { winner: 0, type: "discard", discarder: 1, faan: Math.max(1, game().settings.minFaan), calc: false, patterns: new Set(), other: 0 };
  } else if (k === "ri-win") {
    h = { winner: 0, type: "ron", discarder: 1, han: 1, fu: 30, riichi: new Set() };
  } else {
    h = { tenpai: new Set(), riichi: new Set() };
  }
  renderHand();
  dlg.showModal();
}

const hkFaan = () => h.faan;

// The hand chips, plus the optional all-pairs hand when it's switched on in Advanced settings.
function hkPatterns() {
  const s = game().settings;
  return s.allPairs ? [...HK_PATTERNS, ["All pairs 七對子", s.allPairsFaan]] : HK_PATTERNS;
}
const calcFaan = () => [...h.patterns].reduce((a, i) => a + hkPatterns()[i][1], 0) + h.other;
function recalc() {
  if (h.calc) h.faan = Math.min(99, calcFaan());
}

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

// The preview and Save button, which can be redrawn alone while a number is being typed.
function resultHtml(g, r) {
  return preview(g, r.deltas, r.note ? `<div class="head"><span>${esc(r.note)}</span><span></span></div>` : "") +
    (r.error ? `<p class="error">${esc(r.error)}</p>` : "") +
    `<div class="actions"><button type="button" data-act="cancel">Cancel</button><button type="button" data-act="save" class="primary"${r.error ? " disabled" : ""}>Save hand</button></div>`;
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
    body += `<div class="field"><label for="faan">Faan</label>
      <div class="stepper"><button type="button" data-step="faan" data-val="-1" aria-label="Fewer">−</button><input id="faan" type="number" inputmode="numeric" min="0" max="99" step="1" value="${h.faan}"><button type="button" data-step="faan" data-val="1" aria-label="More">+</button>
      <button type="button" class="ctl" data-act="calc">${h.calc ? "Hide calculator" : "Calculate together"}</button></div></div>`;
    if (h.calc) {
      body += `<div class="field"><span class="lbl">Hands (tap to add their faan)</span><div class="seg chips">${hkPatterns()
        .map(([n, f], i) => `<button type="button" data-toggle="pattern" data-val="${i}" aria-pressed="${h.patterns.has(i)}">${esc(n)} · ${f}</button>`)
        .join("")}</div></div>
        <div class="field"><span class="lbl">Other faan (flowers, dragon, seat and round wind pungs)</span>
          <div class="stepper"><button type="button" data-step="other" data-val="-1" aria-label="Fewer">−</button><output>${h.other}</output><button type="button" data-step="other" data-val="1" aria-label="More">+</button></div></div>`;
    }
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

  body += `<div id="hand-result">${resultHtml(g, r)}</div>`;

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
      if (kind === "hk-win" && h.calc) {
        const t = hkTsumoPatternIndex();
        if (v === "tsumo") h.patterns.add(t);
        else h.patterns.delete(t);
        recalc();
      }
    }
  } else if (b.dataset.toggle) {
    const set = b.dataset.toggle === "pattern" ? h.patterns : h[b.dataset.toggle];
    const k = +v;
    if (set.has(k)) set.delete(k);
    else set.add(k);
    if (b.dataset.toggle === "pattern") recalc();
  } else if (b.dataset.step) {
    if (b.dataset.step === "faan") h.faan = Math.max(0, Math.min(99, h.faan + +v));
    else {
      h.other = Math.max(0, Math.min(40, h.other + +v));
      recalc();
    }
  } else if (b.dataset.act === "calc") {
    h.calc = !h.calc;
    if (h.calc) {
      if (h.type === "tsumo") h.patterns.add(hkTsumoPatternIndex());
      recalc();
    }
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
// Typing a faan total only redraws the result, so the keyboard stays open.
form.addEventListener("input", (e) => {
  if (e.target.id !== "faan") return;
  h.faan = Math.max(0, Math.min(99, Math.floor(Number(e.target.value) || 0)));
  $("#hand-result").innerHTML = resultHtml(game(), compute());
});
form.addEventListener("submit", (e) => e.preventDefault());

function saveHand() {
  const g = game();
  const r = compute();
  if (r.error) return;
  const before = snap(g);
  if (!g.history.length) g.started = new Date().toISOString();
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

let advOpen = false;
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
      <details class="adv"${advOpen ? " open" : ""}><summary>Advanced</summary>
        <div class="field"><label><input type="checkbox" data-s="allPairs"${s.allPairs ? " checked" : ""}> Include the all pairs hand (七對子, seven pairs)</label></div>
        ${s.allPairs ? `<div class="field"><label for="s-pairs">Faan for all pairs</label><select id="s-pairs" data-s="allPairsFaan">${opts([2, 3, 4, 5, 6, 8].map((n) => [n, `${n} faan`]), s.allPairsFaan)}</select></div>` : ""}
        <div class="field"><label for="s-unit">Points per unit (stake)</label><input id="s-unit" data-s="unit" type="number" min="0.01" step="any" value="${s.unit}"></div>
      </details>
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
    if (k === "allPairs") g.settings[k] = e.target.checked;
    else if (k === "table" || k === "split") g.settings[k] = e.target.value;
    else if (k === "unit") g.settings[k] = Math.max(0.01, Number(e.target.value) || 1);
    else g.settings[k] = +e.target.value;
    renderSettings();
  } else {
    g.start = Math.max(0, Math.round(Number(e.target.value) || 0));
  }
  save();
  render();
});
$("#settings").addEventListener("toggle", (e) => {
  if (e.target.matches("details.adv")) advOpen = e.target.open;
}, true);
$("#menu").addEventListener("click", () => {
  renderSettings();
  menu.showModal();
});
$("#menu-close").addEventListener("click", () => menu.close());
$("#new-game").addEventListener("click", () => {
  const g = game();
  const used = g.history.length || g.photos.length;
  if (used && !confirm("Finish this session and start a new one? This one is kept under “Totals & past sessions”.")) return;
  archiveCurrent();
  state[state.mode] = state.mode === "hk" ? newHK(g.names, g.settings) : newRI(g.names, g.start);
  save();
  menu.close();
  render();
});

// ---------------------------------------------------------------- sessions and running totals

// Moves the current session into the kept list (empty ones are dropped).
function archiveCurrent() {
  const g = game();
  if (g.history.length || g.photos.length) state.past[state.mode].push(g);
}
const findSession = (id) => [game(), ...state.past[state.mode]].find((x) => x.id === id);
const isCurrent = (g) => g.id === game().id;
const dateLabel = (iso) => new Date(iso).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
// Riichi totals are points won or lost against the starting score.
const netScore = (g, i) => g.scores[i] - (state.mode === "ri" ? g.start : 0);

function tallyRows() {
  const rows = new Map();
  for (const g of [...state.past[state.mode], game()]) {
    if (!g.history.length) continue;
    g.names.forEach((n, i) => {
      const name = n.trim() || `Player ${i + 1}`;
      const key = name.toLowerCase();
      const r = rows.get(key) || { name, sessions: 0, total: 0 };
      r.sessions++;
      r.total += netScore(g, i);
      rows.set(key, r);
    });
  }
  return [...rows.values()].sort((a, b) => b.total - a.total);
}

const sessions = $("#sessions-dialog");

function renderSessions() {
  const rows = tallyRows();
  const past = [...state.past[state.mode]].sort((a, b) => b.started.localeCompare(a.started));
  const all = [game(), ...past].filter((g, i) => i > 0 || g.history.length || g.photos.length);
  const title = state.mode === "hk" ? "Hong Kong" : "Riichi";
  $("#sessions-body").innerHTML = `<h2>${title} totals</h2>
    ${rows.length ? `<table class="tally"><thead><tr><th>Player</th><th>Sessions</th><th>${state.mode === "ri" ? "Net points" : "Total"}</th></tr></thead><tbody>${rows
      .map((r) => `<tr><td>${esc(r.name)}</td><td>${r.sessions}</td><td class="${r.total > 0 ? "pos" : r.total < 0 ? "neg" : ""}">${r.total === 0 ? "0" : signed(r.total)}</td></tr>`)
      .join("")}</tbody></table>
      <p class="note">Adds up every session with at least one hand, including the current one. Players are matched by name.</p>`
      : `<p class="note">No hands recorded yet.</p>`}
    <h2>Sessions</h2>
    <ol class="sessions">${all.length ? all
      .map((g) => `<li><button type="button" data-open="${g.id}"><b>${dateLabel(g.started)}${isCurrent(g) ? " · current" : ""}</b>
        <span>${g.history.length} hand${g.history.length === 1 ? "" : "s"}${g.photos.length ? ` · ${g.photos.length} photo${g.photos.length === 1 ? "" : "s"}` : ""}</span>
        <span class="moves">${g.names.map((n, i) => `${esc(n.trim() || `Player ${i + 1}`)} ${netScore(g, i) === 0 ? "0" : signed(netScore(g, i))}`).join(" · ")}</span></button></li>`)
      .join("") : `<li class="note">No sessions yet.</li>`}</ol>
    <div class="actions"><button type="button" id="sessions-close" class="primary">Done</button></div>`;
}
$("#open-sessions").addEventListener("click", () => {
  renderSessions();
  sessions.showModal();
});
$("#sessions-body").addEventListener("click", (e) => {
  if (e.target.closest("#sessions-close")) return sessions.close();
  const id = e.target.closest("[data-open]")?.dataset.open;
  if (id) openSession(id);
});

const sdlg = $("#session-dialog");
let openId = null;

function openSession(id) {
  openId = id;
  renderSession();
  if (!sdlg.open) sdlg.showModal();
}
function renderSession() {
  const g = findSession(openId);
  if (!g) return sdlg.close();
  const cur = isCurrent(g);
  $("#session-body").innerHTML = `<h2>${dateLabel(g.started)}${cur ? " · current" : ""}</h2>
    <div class="preview">${g.names.map((n, i) => `<div><span>${esc(n.trim() || `Player ${i + 1}`)}</span><span class="${netScore(g, i) > 0 ? "pos" : netScore(g, i) < 0 ? "neg" : ""}">${fmtScore(g.scores[i])}</span></div>`).join("")}</div>
    <h2>Photos</h2><div id="session-photos" class="photos"></div>
    <button type="button" class="ctl" id="session-add-photo">Add photos</button>
    <h2>Hands (${g.history.length})</h2>
    <ol class="hands">${g.history.length ? [...g.history].reverse().map((x) => `<li>${esc(x.text)}</li>`).join("") : `<li class="note">No hands.</li>`}</ol>
    <div class="actions">
      ${cur ? "" : `<button type="button" class="danger" id="session-delete">Delete</button><button type="button" id="session-continue">Continue this session</button>`}
      <button type="button" id="session-close" class="primary">Close</button>
    </div>`;
  renderPhotos($("#session-photos"), g);
}
$("#session-body").addEventListener("click", (e) => {
  const g = findSession(openId);
  const id = e.target.closest("button")?.id;
  if (id === "session-close") sdlg.close();
  else if (id === "session-add-photo") pickPhotos(g);
  else if (id === "session-delete") {
    if (!confirm("Delete this session and its photos for good?")) return;
    g.photos.forEach(deletePhoto);
    state.past[state.mode] = state.past[state.mode].filter((x) => x.id !== g.id);
    save();
    sdlg.close();
    renderSessions();
  } else if (id === "session-continue") {
    archiveCurrent();
    state.past[state.mode] = state.past[state.mode].filter((x) => x.id !== g.id);
    state[state.mode] = g;
    save();
    sdlg.close();
    sessions.close();
    render();
    toast("Continuing that session");
  }
});
sdlg.addEventListener("close", () => {
  if (sessions.open) renderSessions();
  render();
});

// ---------------------------------------------------------------- photos
// Photos are kept in this browser's IndexedDB (localStorage is too small), shrunk to at most
// 1600 px first. They are not synced to other devices.

const dbReady = new Promise((resolve, reject) => {
  const req = indexedDB.open("mahjong-calculator", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("photos");
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function idb(mode, fn) {
  const db = await dbReady;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("photos", mode);
    const req = fn(tx.objectStore("photos"));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}
const urls = new Map();
async function photoUrl(id) {
  if (urls.has(id)) return urls.get(id);
  const blob = await idb("readonly", (st) => st.get(id));
  if (!blob) return "";
  const u = URL.createObjectURL(blob);
  urls.set(id, u);
  return u;
}
function deletePhoto(id) {
  idb("readwrite", (st) => st.delete(id)).catch(() => {});
  if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
  urls.delete(id);
}
async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", 0.85));
}

let photoTarget = null;
function pickPhotos(g) {
  photoTarget = g;
  $("#photo-input").click();
}
$("#add-photo").addEventListener("click", () => pickPhotos(game()));
$("#photo-input").addEventListener("change", async (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  const g = photoTarget;
  let added = 0;
  for (const f of files) {
    try {
      const id = uid();
      const blob = await shrink(f);
      await idb("readwrite", (st) => st.put(blob, id));
      g.photos.push(id);
      added++;
    } catch (err) {
      console.warn("photo:", err);
      toast(`Couldn't add ${f.name || "that file"}`);
    }
  }
  if (!added) return;
  save();
  render();
  if (sdlg.open) renderSession();
  if (sessions.open) renderSessions();
  toast(`Added ${added} photo${added === 1 ? "" : "s"}`);
});

function renderPhotos(box, g) {
  box.innerHTML = g.photos.length ? g.photos.map((id) => `<button type="button" class="ph" data-photo="${id}" aria-label="Open photo"></button>`).join("") : `<p class="note">No photos yet.</p>`;
  for (const b of box.querySelectorAll("[data-photo]")) {
    photoUrl(b.dataset.photo).then((u) => {
      if (u) b.style.backgroundImage = `url(${u})`;
    });
  }
}
document.addEventListener("click", (e) => {
  const id = e.target.closest("[data-photo]")?.dataset.photo;
  if (!id) return;
  const g = [game(), ...state.past[state.mode]].find((x) => x.photos.includes(id));
  if (!g) return;
  openPhoto(g, id);
});

const pdlg = $("#photo-dialog");
async function openPhoto(g, id) {
  $("#photo-img").src = await photoUrl(id);
  pdlg.dataset.sid = g.id;
  pdlg.dataset.pid = id;
  pdlg.showModal();
}
$("#photo-close").addEventListener("click", () => pdlg.close());
$("#photo-delete").addEventListener("click", () => {
  if (!confirm("Delete this photo?")) return;
  const g = findSession(pdlg.dataset.sid);
  const id = pdlg.dataset.pid;
  if (g) g.photos = g.photos.filter((x) => x !== id);
  deletePhoto(id);
  save();
  pdlg.close();
  render();
  if (sdlg.open) renderSession();
  if (sessions.open) renderSessions();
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
