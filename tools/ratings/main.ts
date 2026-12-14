/**
 * Ratings explorer: every player's potential (y) against his current rating (x), or his rating
 * against his age, from the game's own world file and overall rating (src/engine/ratings.ts).
 */
import { ageOn, overall } from "../../src/engine/ratings";
import type { Player, Position } from "../../src/engine/types";

type Group = "GK" | "DEF" | "MID" | "ATT";
const GROUP: Record<Position, Group> = {
  GK: "GK", RB: "DEF", CB: "DEF", LB: "DEF", RWB: "DEF", LWB: "DEF",
  DM: "MID", CM: "MID", AM: "MID", RM: "MID", LM: "MID", RW: "ATT", LW: "ATT", ST: "ATT",
} as Record<Position, Group>;

interface Row {
  id: string; name: string; age: number; pos: Position; group: Group;
  club: string; league: string; nat: string;
  value: number;
  live: { ovr: number; pot: number };
  start: { ovr: number; pot: number } | null;
  jx: number; jy: number;
  band: number;
  // Filled per draw: rank is his place among the players shown of his age (1 = best).
  ovr: number; pot: number; px: number; py: number; rank: number; ageN: number;
}

/** Age bands: the colour of a dot. Potential depends on age above all. */
const BANDS = [
  { name: "21 and under", test: (a: number) => a <= 21, color: "--series-1" },
  { name: "22 to 28", test: (a: number) => a >= 22 && a <= 28, color: "--series-2" },
  { name: "29 and over", test: (a: number) => a >= 29, color: "--series-3" },
];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const css = (name: string) => getComputedStyle($("plot")).getPropertyValue(name).trim();
const money = (v: number) => (v >= 1e6 ? `€${(v / 1e6).toFixed(1)}M` : `€${Math.round(v / 1e3)}K`);

/** A fixed spread inside the cell for each player, from his id. */
function jitter(id: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) / 4294967295 - 0.5) * 0.76;
}

// ---------------------------------------------------------------------------- state

let rows: Row[] = [];
let shown: Row[] = [];
/** The views: potential against current, or current or potential against age. */
type View = "pot" | "age-ovr" | "age-pot";
let view: View = "pot";
const VIEWS: { id: View; label: string }[] = [
  { id: "pot", label: "Potential vs current" },
  { id: "age-ovr", label: "Best by age: current" },
  { id: "age-pot", label: "Best by age: potential" },
];
/** The rating the age views plot and rank by. */
const metric = (r: Row) => (view === "age-pot" ? r.pot : r.ovr);
/** A click on the chart lists the players in that spot. */
let cell: { test: (r: Row) => boolean; text: string } | null = null;
let selected: Row | null = null;
let hovered: Row | null = null;
let sortKey: keyof Row | "gap" = "pot";
let sortDir = -1;
let page = 0;
const PAGE = 100;
const hidden = new Set<number>();
let dom = { x0: 40, x1: 95, y0: 40, y1: 99 };
let domPot = dom;
let domAge = dom;
/** Fit the axes to the players shown (on), or keep them on the whole world (off). */
let fit = true;

const f = {
  q: "",
  league: new Set<string>(), club: new Set<string>(), pos: new Set<string>(), nat: new Set<string>(),
  ageMin: "", ageMax: "", ovrMin: "", ovrMax: "", potMin: "", potMax: "",
  set: "live" as "live" | "start",
};

// ---------------------------------------------------------------------------- data

async function load(): Promise<void> {
  $("plot").insertAdjacentHTML("beforebegin", `<p class="loading" id="loading">Loading the world file…</p>`);
  const w = await (await fetch("/data/world.json")).json();
  const leagues = new Map<string, string>(w.leagues.map((l: { id: string; name: string }) => [l.id, l.name]));
  const clubs = new Map<string, { name: string; league: string }>();
  for (const c of w.clubs) clubs.set(c.id, { name: c.name, league: leagues.get(c.leagueId) ?? "Rest of Europe (guests)" });
  for (const c of w.europe?.others ?? []) if (!clubs.has(c.id)) clubs.set(c.id, { name: c.name, league: "Rest of Europe (guests)" });
  const day = w.seasonStart as string;
  rows = (w.players as (Player & { seasonStart?: { attrs: Player["attrs"]; potential: number } })[])
    .filter((p) => !p.retired)
    .map((p) => {
      const c = p.clubId ? clubs.get(p.clubId) : undefined;
      const age = ageOn(p.birthDate, day);
      const s = p.seasonStart;
      return {
        id: p.id, name: p.name, age, pos: p.positions[0], group: GROUP[p.positions[0]] ?? "MID",
        club: c?.name ?? "Free agent", league: c?.league ?? "Free agents", nat: p.nationalityName ?? p.nationality,
        value: p.value ?? 0,
        live: { ovr: overall(p), pot: p.potential },
        start: s ? { ovr: overall({ ...p, attrs: s.attrs }), pot: s.potential } : null,
        jx: jitter(p.id, 1), jy: jitter(p.id, 2),
        band: Math.max(0, BANDS.findIndex((b) => b.test(age))),
        ovr: 0, pot: 0, px: 0, py: 0, rank: 0, ageN: 0,
      };
    });
  const all = rows.flatMap((r) => [r.live, ...(r.start ? [r.start] : [])]);
  domPot = {
    x0: Math.floor(Math.min(...all.map((v) => v.ovr)) / 5) * 5, x1: Math.ceil((Math.max(...all.map((v) => v.ovr)) + 1) / 5) * 5,
    y0: Math.floor(Math.min(...all.map((v) => v.pot)) / 5) * 5, y1: Math.ceil((Math.max(...all.map((v) => v.pot)) + 1) / 5) * 5,
  };
  const ages = rows.map((r) => r.age);
  domAge = { x0: Math.min(...ages) - 1, x1: Math.max(...ages) + 1, y0: Math.min(domPot.x0, domPot.y0), y1: domPot.y1 };
  buildViews();
  const zoom = $<HTMLInputElement>("fit");
  zoom.checked = fit;
  zoom.addEventListener("change", () => { fit = zoom.checked; draw(); });
  $("loading").remove();
  buildFilters();
  buildLegend();
  update();
}

// ---------------------------------------------------------------------------- filters

interface Option { value: string; label: string; group?: string; count: number }

/**
 * A dropdown of checkboxes: pick any number; none picked means all. A search box narrows long
 * lists, "Select shown" ticks what the search shows. Names come from the data, so they are set
 * with textContent.
 */
class Multi {
  readonly el = document.createElement("div");
  private btn = document.createElement("button");
  private pop = document.createElement("div");
  private search = document.createElement("input");
  private list = document.createElement("div");
  private options: Option[] = [];

  constructor(label: string, private all: string, private plural: string, readonly set: Set<string>, private changed: () => void) {
    this.el.className = "ms";
    const name = document.createElement("span");
    name.textContent = label;
    this.btn.className = "ms-btn";
    this.btn.type = "button";
    this.btn.setAttribute("aria-haspopup", "true");
    this.btn.addEventListener("click", () => this.toggle());
    this.pop.className = "ms-pop";
    this.pop.hidden = true;
    this.search.type = "search";
    this.search.placeholder = "Search";
    this.search.addEventListener("input", () => this.renderList());
    const actions = document.createElement("div");
    actions.className = "ms-actions";
    const pick = document.createElement("button");
    pick.type = "button";
    pick.textContent = "Select shown";
    pick.addEventListener("click", () => { for (const o of this.visible()) this.set.add(o.value); this.after(); });
    const clear = document.createElement("button");
    clear.type = "button";
    clear.textContent = "Clear";
    clear.addEventListener("click", () => { this.set.clear(); this.after(); });
    actions.append(pick, clear);
    this.list.className = "ms-list";
    this.pop.append(this.search, actions, this.list);
    this.el.append(name, this.btn, this.pop);
    document.addEventListener("pointerdown", (e) => { if (!this.el.contains(e.target as Node)) this.close(); });
    this.el.addEventListener("keydown", (e) => { if (e.key === "Escape") { this.close(); this.btn.focus(); } });
    this.label();
  }

  setOptions(options: Option[]): void {
    this.options = options;
    // Anything picked that is no longer offered (a club outside the leagues now picked) goes.
    const offered = new Set(options.map((o) => o.value));
    for (const v of [...this.set]) if (!offered.has(v)) this.set.delete(v);
    this.label();
    if (!this.pop.hidden) this.renderList();
  }

  private visible(): Option[] {
    const q = this.search.value.trim().toLowerCase();
    return q ? this.options.filter((o) => o.label.toLowerCase().includes(q)) : this.options;
  }

  private renderList(): void {
    this.list.textContent = "";
    let group: string | undefined;
    for (const o of this.visible()) {
      if (o.group && o.group !== group) {
        group = o.group;
        const h = document.createElement("div");
        h.className = "ms-group";
        h.textContent = group;
        this.list.appendChild(h);
      }
      const row = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = this.set.has(o.value);
      box.addEventListener("change", () => { if (box.checked) this.set.add(o.value); else this.set.delete(o.value); this.after(false); });
      const text = document.createElement("span");
      text.textContent = o.label;
      const n = document.createElement("span");
      n.className = "ms-n";
      n.textContent = String(o.count);
      row.append(box, text, n);
      this.list.appendChild(row);
    }
    if (!this.list.childElementCount) {
      const none = document.createElement("div");
      none.className = "ms-group";
      none.textContent = "Nothing matches";
      this.list.appendChild(none);
    }
  }

  private after(redraw = true): void {
    this.label();
    if (redraw) this.renderList();
    this.changed();
  }

  private label(): void {
    const picked = this.options.filter((o) => this.set.has(o.value));
    this.btn.textContent = !this.set.size ? this.all : picked.length === 1 ? picked[0].label : `${this.set.size} ${this.plural}`;
    this.btn.title = picked.map((o) => o.label).join(", ");
  }

  private toggle(): void {
    if (this.pop.hidden) {
      for (const m of multis) if (m !== this) m.close();
      this.pop.hidden = false;
      this.search.value = "";
      this.renderList();
      this.search.focus();
    } else this.close();
  }

  close(): void {
    this.pop.hidden = true;
  }
}

const multis: Multi[] = [];

/** Options with their player counts, by name. */
function counted(values: string[]): Option[] {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([value, count]) => ({ value, label: value, count }));
}

const POSITIONS = ["GK", "RB", "CB", "LB", "RWB", "LWB", "DM", "CM", "AM", "RM", "LM", "RW", "LW", "ST"];
const GROUP_NAMES: Record<Group, string> = { GK: "Goalkeepers", DEF: "Defenders", MID: "Midfielders", ATT: "Attackers" };

let clubMulti: Multi;

function buildFilters(): void {
  const box = $("filters");
  box.textContent = "";
  multis.length = 0;
  const changed = () => { page = 0; cell = null; update(); };
  const leagueMulti = new Multi("League", "All leagues", "leagues", f.league, () => { fillClubs(); changed(); });
  clubMulti = new Multi("Club", "All clubs", "clubs", f.club, changed);
  const posMulti = new Multi("Position", "All positions", "positions", f.pos, changed);
  const natMulti = new Multi("Nationality", "All nationalities", "nationalities", f.nat, changed);
  multis.push(leagueMulti, clubMulti, posMulti, natMulti);
  leagueMulti.setOptions(counted(rows.map((r) => r.league)));
  natMulti.setOptions(counted(rows.map((r) => r.nat)));
  posMulti.setOptions([
    ...(Object.keys(GROUP_NAMES) as Group[]).map((g) => ({ value: `g:${g}`, label: GROUP_NAMES[g], group: "Groups", count: rows.filter((r) => r.group === g).length })),
    ...POSITIONS.map((p) => ({ value: `p:${p}`, label: p, group: "Positions", count: rows.filter((r) => r.pos === p).length })),
  ]);
  fillClubs();

  const search = document.createElement("label");
  search.innerHTML = `Name<input type="search" id="f-q" placeholder="Search a player">`;
  box.append(search, ...multis.map((m) => m.el));
  box.insertAdjacentHTML("beforeend", `
    <label>Age<span class="range"><input type="number" id="f-ageMin" placeholder="min">–<input type="number" id="f-ageMax" placeholder="max"></span></label>
    <label>Current<span class="range"><input type="number" id="f-ovrMin" placeholder="min">–<input type="number" id="f-ovrMax" placeholder="max"></span></label>
    <label>Potential<span class="range"><input type="number" id="f-potMin" placeholder="min">–<input type="number" id="f-potMax" placeholder="max"></span></label>
    <label>Ratings<select id="f-set"><option value="live">Today</option><option value="start">Start of season</option></select></label>
    <label><span>&nbsp;</span><button id="f-reset">Reset</button></label>`);
  const on = (id: string, ev: string, fn: (el: HTMLInputElement) => void) => $(id).addEventListener(ev, (e) => { fn(e.target as HTMLInputElement); changed(); });
  on("f-q", "input", (el) => (f.q = el.value.trim().toLowerCase()));
  for (const k of ["ageMin", "ageMax", "ovrMin", "ovrMax", "potMin", "potMax"] as const) on(`f-${k}`, "input", (el) => (f[k] = el.value));
  on("f-set", "change", (el) => (f.set = el.value as "live" | "start"));
  $("f-reset").addEventListener("click", () => {
    for (const set of [f.league, f.club, f.pos, f.nat]) set.clear();
    Object.assign(f, { q: "", ageMin: "", ageMax: "", ovrMin: "", ovrMax: "", potMin: "", potMax: "", set: "live" });
    hidden.clear();
    buildFilters();
    buildLegend();
    page = 0; cell = null; selected = null;
    update();
  });
}

/** The clubs on offer: those in the leagues picked (all of them when none is). */
function fillClubs(): void {
  clubMulti.setOptions(counted(rows.filter((r) => !f.league.size || f.league.has(r.league)).map((r) => r.club)));
}

function buildViews(): void {
  const box = $("views");
  box.textContent = "";
  for (const v of VIEWS) {
    const btn = document.createElement("button");
    btn.textContent = v.label;
    btn.setAttribute("aria-pressed", String(view === v.id));
    btn.addEventListener("click", () => {
      if (view === v.id) return;
      view = v.id;
      for (const b of box.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b === btn));
      // The age views are about who is best: the table follows, best first.
      if (view !== "pot") { sortKey = view === "age-pot" ? "pot" : "ovr"; sortDir = -1; }
      cell = null; page = 0;
      update();
    });
    box.appendChild(btn);
  }
}

function buildLegend(): void {
  const box = $("legend");
  box.innerHTML = "";
  BANDS.forEach((b, i) => {
    const btn = document.createElement("button");
    btn.setAttribute("aria-pressed", String(!hidden.has(i)));
    btn.title = "Show or hide this age band";
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = `var(${b.color})`;
    btn.append(dot, document.createTextNode(b.name));
    btn.addEventListener("click", () => {
      if (hidden.has(i)) hidden.delete(i); else hidden.add(i);
      btn.setAttribute("aria-pressed", String(!hidden.has(i)));
      page = 0;
      update();
    });
    box.appendChild(btn);
  });
}

function passes(r: Row): boolean {
  const num = (s: string) => (s === "" ? null : Number(s));
  const within = (v: number, lo: string, hi: string) => (num(lo) === null || v >= num(lo)!) && (num(hi) === null || v <= num(hi)!);
  if (hidden.has(r.band)) return false;
  if (f.q && !r.name.toLowerCase().includes(f.q)) return false;
  if (f.league.size && !f.league.has(r.league)) return false;
  if (f.club.size && !f.club.has(r.club)) return false;
  if (f.nat.size && !f.nat.has(r.nat)) return false;
  if (f.pos.size && !f.pos.has(`g:${r.group}`) && !f.pos.has(`p:${r.pos}`)) return false;
  return within(r.age, f.ageMin, f.ageMax) && within(r.ovr, f.ovrMin, f.ovrMax) && within(r.pot, f.potMin, f.potMax);
}

// ---------------------------------------------------------------------------- update

function update(): void {
  for (const r of rows) {
    const v = f.set === "start" && r.start ? r.start : r.live;
    r.ovr = v.ovr;
    r.pot = v.pot;
  }
  shown = rows.filter(passes);
  if (selected && !shown.includes(selected)) selected = null;
  // Rank at his age among the players shown, by the rating that view is about (1 = best, ties share).
  const byAge = new Map<number, number[]>();
  for (const r of shown) (byAge.get(r.age) ?? byAge.set(r.age, []).get(r.age)!).push(metric(r));
  for (const list of byAge.values()) list.sort((a, b) => b - a);
  for (const r of shown) {
    const list = byAge.get(r.age)!;
    r.rank = list.indexOf(metric(r)) + 1;
    r.ageN = list.length;
  }
  const below = shown.filter((r) => r.pot < r.ovr).length;
  const st = $("stats");
  st.textContent = "";
  const b = document.createElement("b");
  b.textContent = shown.length.toLocaleString("en-GB");
  st.append(b, document.createTextNode(` of ${rows.length.toLocaleString("en-GB")} players`));
  if (below) st.append(document.createTextNode(` · ${below} with potential below current`));
  draw();
  table();
}

// ---------------------------------------------------------------------------- chart

const M = { l: 48, r: 16, t: 12, b: 40 };
let W = 0;
let H = 0;

function sizeCanvas(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1;
  c.width = Math.round(W * dpr);
  c.height = Math.round(H * dpr);
  c.style.height = `${H}px`;
  const ctx = c.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

const sx = (v: number) => M.l + ((v - dom.x0) / (dom.x1 - dom.x0)) * (W - M.l - M.r);
const sy = (v: number) => H - M.b - ((v - dom.y0) / (dom.y1 - dom.y0)) * (H - M.t - M.b);

let index = new Map<string, Row[]>();
const CELL = 24;

function draw(): void {
  W = $("plot").clientWidth;
  H = Math.max(420, Math.min(720, Math.round(W * 0.62)));
  const ctx = sizeCanvas($<HTMLCanvasElement>("base"));
  sizeCanvas($<HTMLCanvasElement>("over"));
  const surface = css("--surface-1");
  ctx.fillStyle = surface;
  ctx.fillRect(0, 0, W, H);

  const ageView = view !== "pot";
  const xOf = (r: Row) => (ageView ? r.age : r.ovr);
  const yOf = (r: Row) => (view === "age-ovr" ? r.ovr : r.pot);
  const whole = ageView ? domAge : domPot;
  const xa = fit && shown.length ? axis(shown.map(xOf), whole.x0, whole.x1) : axis([whole.x0, whole.x1], whole.x0, whole.x1, ageView ? 2 : 5);
  const ya = fit && shown.length ? axis(shown.map(yOf), whole.y0, whole.y1) : axis([whole.y0, whole.y1], whole.y0, whole.y1, 5);
  dom = { x0: xa.lo, x1: xa.hi, y0: ya.lo, y1: ya.hi };
  const xStep = xa.step;
  // Grid: a round step that gives about ten lines across the players shown.
  ctx.font = "12px system-ui, -apple-system, 'Segoe UI', sans-serif";
  ctx.lineWidth = 1;
  ctx.fillStyle = css("--text-secondary");
  ctx.strokeStyle = css("--grid");
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (let v = Math.ceil(dom.x0 / xStep) * xStep; v <= dom.x1; v += xStep) {
    const x = Math.round(sx(v)) + 0.5;
    ctx.beginPath(); ctx.moveTo(x, M.t); ctx.lineTo(x, H - M.b); ctx.stroke();
    ctx.fillText(String(v), x, H - M.b + 6);
  }
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let v = Math.ceil(dom.y0 / ya.step) * ya.step; v <= dom.y1; v += ya.step) {
    const y = Math.round(sy(v)) + 0.5;
    ctx.beginPath(); ctx.moveTo(M.l, y); ctx.lineTo(W - M.r, y); ctx.stroke();
    ctx.fillText(String(v), M.l - 8, y);
  }
  ctx.strokeStyle = css("--axis");
  ctx.beginPath(); ctx.moveTo(M.l, H - M.b + 0.5); ctx.lineTo(W - M.r, H - M.b + 0.5); ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillText(ageView ? "Age" : "Current rating", M.l + (W - M.l - M.r) / 2, H - 2);
  ctx.save();
  ctx.translate(12, M.t + (H - M.t - M.b) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textBaseline = "middle";
  ctx.fillText(view === "age-ovr" ? "Current rating" : "Potential", 0, 0);
  ctx.restore();

  // The players: a 2px ring in the surface colour keeps overlapping dots apart.
  const colors = BANDS.map((b) => css(b.color));
  index = new Map();
  for (const r of shown) {
    r.px = sx(xOf(r) + r.jx);
    r.py = sy(yOf(r) + r.jy);
    const k = `${Math.floor(r.px / CELL)},${Math.floor(r.py / CELL)}`;
    (index.get(k) ?? index.set(k, []).get(k)!).push(r);
  }
  ctx.lineWidth = 2;
  ctx.strokeStyle = surface;
  // Youngest band first: the older ones sit near the line, under the rest otherwise.
  // Fewer players, bigger dots.
  const radius = shown.length <= 60 ? 6 : 4;
  for (const r of [...shown].sort((a, b) => a.band - b.band)) {
    ctx.beginPath();
    ctx.arc(r.px, r.py, radius, 0, Math.PI * 2);
    ctx.fillStyle = colors[r.band];
    ctx.fill();
    ctx.stroke();
  }

  $("note").textContent = ageView
    ? "Each column is one age, its players spread a little inside it. The line joins the best player at each age, named where there is room (everyone is named when 40 or fewer are shown). Click a player to list everyone his age with his rating."
    : "Ratings are whole numbers, so each player is spread a little inside his cell to keep players from hiding each other. The dashed line is potential = current: nobody should be below it. Players are named when 40 or fewer are shown.";
  const named: Row[] = [];
  if (ageView) named.push(...bestByAge(ctx));
  else potentialLine(ctx);
  // Few enough players to read: every one is named.
  if (shown.length <= 40) named.push(...shown.filter((r) => !named.includes(r)));
  nameDots(ctx, named, surface, radius, ageView);
  overlay();
}

/** An axis around these values: a round step for about ten grid lines, kept inside the whole world's range. */
function axis(values: number[], min: number, max: number, step?: number): { lo: number; hi: number; step: number } {
  let lo = Math.min(...values) - 1;
  let hi = Math.max(...values) + 1;
  // At least 6 points across, so one player does not fill the chart.
  if (hi - lo < 6) { const mid = (lo + hi) / 2; lo = mid - 3; hi = mid + 3; }
  const s = step ?? [1, 2, 5, 10].find((n) => (hi - lo) / n <= 12) ?? 10;
  lo = Math.max(Math.floor(min / s) * s, Math.floor(lo / s) * s);
  hi = Math.min(Math.ceil(max / s) * s, Math.ceil(hi / s) * s);
  return { lo, hi, step: s };
}

/**
 * Names beside dots, the highest first, each kept only where it has room (right of the dot,
 * then left, above, below); a surface halo keeps them readable over the grid and other dots.
 */
function nameDots(ctx: CanvasRenderingContext2D, list: Row[], surface: string, radius: number, withRating: boolean): void {
  ctx.font = "12px system-ui, -apple-system, 'Segoe UI', sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const taken: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const free = (b: { x0: number; x1: number; y0: number; y1: number }) =>
    b.x0 >= M.l && b.x1 <= W - M.r && b.y0 >= 0 && b.y1 <= H - M.b && !taken.some((t) => b.x0 < t.x1 && b.x1 > t.x0 && b.y0 < t.y1 && b.y1 > t.y0);
  for (const r of [...list].sort((a, b) => metric(b) - metric(a) || b.value - a.value)) {
    const text = withRating ? `${r.name} ${metric(r)}` : r.name;
    const w = ctx.measureText(text).width;
    const gap = radius + 4;
    const spots = [
      { x: r.px + gap, y: r.py },
      { x: r.px - gap - w, y: r.py },
      { x: r.px - w / 2, y: r.py - gap - 6 },
      { x: r.px - w / 2, y: r.py + gap + 6 },
    ];
    const spot = spots.find((p) => free({ x0: p.x - 2, x1: p.x + w + 2, y0: p.y - 8, y1: p.y + 8 }));
    if (!spot) continue;
    taken.push({ x0: spot.x - 2, x1: spot.x + w + 2, y0: spot.y - 8, y1: spot.y + 8 });
    ctx.lineWidth = 3;
    ctx.strokeStyle = surface;
    ctx.strokeText(text, spot.x, spot.y);
    ctx.fillStyle = css("--text-primary");
    ctx.fillText(text, spot.x, spot.y);
  }
}

/** The line through the best player at each age; returns those players, to be named. */
function bestByAge(ctx: CanvasRenderingContext2D): Row[] {
  const best = new Map<number, Row>();
  for (const r of shown) {
    const b = best.get(r.age);
    if (!b || metric(r) > metric(b) || (metric(r) === metric(b) && r.value > b.value)) best.set(r.age, r);
  }
  const tops = [...best.values()].sort((a, b) => a.age - b.age);
  if (tops.length < 2) return tops;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = css("--text-primary");
  ctx.beginPath();
  tops.forEach((r, i) => (i ? ctx.lineTo(r.px, r.py) : ctx.moveTo(r.px, r.py)));
  ctx.stroke();
  return tops;
}

/** Reference line: potential = current, over the dots so it stays readable. */
function potentialLine(ctx: CanvasRenderingContext2D): void {
  const lo = Math.max(dom.x0, dom.y0);
  const hi = Math.min(dom.x1, dom.y1);
  if (hi <= lo) return;
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = css("--text-secondary");
  ctx.beginPath(); ctx.moveTo(sx(lo), sy(lo)); ctx.lineTo(sx(hi), sy(hi)); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = css("--text-secondary");
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText("Potential = current", sx(hi) - 4, sy(hi) + 6);
}

function overlay(): void {
  const c = $<HTMLCanvasElement>("over");
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, W, H);
  for (const r of [selected, hovered]) {
    if (!r) continue;
    ctx.beginPath();
    ctx.arc(r.px, r.py, 7, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = css("--text-primary");
    ctx.stroke();
  }
}

function nearest(x: number, y: number): Row | null {
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  let best: Row | null = null;
  let bd = CELL * CELL;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const r of index.get(`${cx + i},${cy + j}`) ?? []) {
        const d = (r.px - x) ** 2 + (r.py - y) ** 2;
        if (d < bd) { bd = d; best = r; }
      }
    }
  }
  return best;
}

function showTip(r: Row | null, cx: number, cy: number): void {
  const tip = $("tip");
  if (!r) { tip.style.display = "none"; return; }
  tip.textContent = "";
  const v = document.createElement("div");
  v.className = "v";
  v.textContent = `${r.ovr} → ${r.pot}`;
  const n = document.createElement("div");
  const key = document.createElement("span");
  key.className = "k";
  key.style.background = css(BANDS[r.band].color);
  n.append(key, document.createTextNode(r.name));
  const m1 = document.createElement("div");
  m1.className = "m";
  m1.textContent = `${r.pos} · ${r.age} · ${r.nat}`;
  const m2 = document.createElement("div");
  m2.className = "m";
  m2.textContent = `${r.club} · ${r.league}`;
  const m3 = document.createElement("div");
  m3.className = "m";
  m3.textContent = `Value ${money(r.value)} · potential ${r.pot - r.ovr >= 0 ? "+" : ""}${r.pot - r.ovr}`;
  const m4 = document.createElement("div");
  m4.className = "m";
  m4.textContent = `#${r.rank} of ${r.ageN} aged ${r.age} shown, by ${view === "age-pot" ? "potential" : "current rating"}`;
  tip.append(v, n, m1, m2, m3, m4);
  tip.style.display = "block";
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  tip.style.left = `${Math.min(window.innerWidth - w - 8, cx + 14)}px`;
  tip.style.top = `${Math.max(8, cy - h - 10)}px`;
}

function wireChart(): void {
  const over = $<HTMLCanvasElement>("over");
  over.addEventListener("pointermove", (e) => {
    const b = over.getBoundingClientRect();
    hovered = nearest(e.clientX - b.left, e.clientY - b.top);
    showTip(hovered, e.clientX, e.clientY);
    overlay();
  });
  over.addEventListener("pointerleave", () => { hovered = null; showTip(null, 0, 0); overlay(); });
  over.addEventListener("click", (e) => {
    const b = over.getBoundingClientRect();
    const r = nearest(e.clientX - b.left, e.clientY - b.top);
    if (!r) return;
    selected = r;
    const { age, ovr, pot } = r;
    cell = view === "pot"
      ? { test: (x) => x.ovr === ovr && x.pot === pot, text: `Players rated ${ovr} with potential ${pot}` }
      : view === "age-ovr"
        ? { test: (x) => x.age === age && x.ovr === ovr, text: `Players aged ${age} rated ${ovr}` }
        : { test: (x) => x.age === age && x.pot === pot, text: `Players aged ${age} with potential ${pot}` };
    page = 0;
    table();
    overlay();
  });
  let t = 0;
  window.addEventListener("resize", () => { clearTimeout(t); t = window.setTimeout(draw, 100); });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { draw(); });
}

// ---------------------------------------------------------------------------- table

const COLS: { key: keyof Row | "gap"; label: string; num?: boolean; asc?: boolean }[] = [
  { key: "name", label: "Player" }, { key: "age", label: "Age", num: true }, { key: "pos", label: "Pos" },
  { key: "club", label: "Club" }, { key: "league", label: "League" }, { key: "nat", label: "Nationality" },
  { key: "ovr", label: "Current", num: true }, { key: "pot", label: "Potential", num: true },
  { key: "gap", label: "Gap", num: true }, { key: "rank", label: "Rank at age", num: true, asc: true },
  { key: "value", label: "Value", num: true },
];

function table(): void {
  const list = cell ? shown.filter(cell.test) : shown;
  const val = (r: Row) => (sortKey === "gap" ? r.pot - r.ovr : r[sortKey]);
  const sorted = [...list].sort((a, b) => {
    const x = val(a), y = val(b);
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return c * sortDir || a.name.localeCompare(b.name);
  });

  const cb = $("cell");
  cb.textContent = "";
  cb.style.display = cell ? "flex" : "none";
  if (cell) {
    const btn = document.createElement("button");
    btn.textContent = "Show all";
    btn.addEventListener("click", () => { cell = null; page = 0; table(); });
    cb.append(document.createTextNode(`${cell.text}: ${list.length}`), btn);
  }

  const head = $("thead");
  head.textContent = "";
  const tr = document.createElement("tr");
  for (const c of COLS) {
    const th = document.createElement("th");
    if (c.num) th.className = "num";
    th.textContent = c.label + (sortKey === c.key ? (sortDir < 0 ? " ↓" : " ↑") : "");
    if (c.key === "rank") th.title = `Place among the players shown of his age, by ${view === "age-pot" ? "potential" : "current rating"}`;
    th.addEventListener("click", () => {
      if (sortKey === c.key) sortDir = -sortDir; else { sortKey = c.key; sortDir = c.num && !c.asc ? -1 : 1; }
      page = 0;
      table();
    });
    tr.appendChild(th);
  }
  head.appendChild(tr);

  const pages = Math.max(1, Math.ceil(sorted.length / PAGE));
  page = Math.min(page, pages - 1);
  const body = $("tbody");
  body.textContent = "";
  for (const r of sorted.slice(page * PAGE, page * PAGE + PAGE)) {
    const row = document.createElement("tr");
    row.tabIndex = 0;
    if (r === selected) row.className = "sel";
    const cells = [r.name, r.age, r.pos, r.club, r.league, r.nat, r.ovr, r.pot, `${r.pot - r.ovr >= 0 ? "+" : ""}${r.pot - r.ovr}`, `#${r.rank} of ${r.ageN}`, money(r.value)];
    cells.forEach((v, i) => {
      const td = document.createElement("td");
      if (COLS[i].num) td.className = "num";
      td.textContent = String(v);
      row.appendChild(td);
    });
    const pick = () => { selected = r; overlay(); table(); };
    row.addEventListener("click", pick);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter") pick(); });
    row.addEventListener("focus", () => { hovered = r; overlay(); });
    row.addEventListener("blur", () => { hovered = null; overlay(); });
    body.appendChild(row);
  }

  const pager = $("pager");
  pager.textContent = "";
  const from = sorted.length ? page * PAGE + 1 : 0;
  const to = Math.min(sorted.length, (page + 1) * PAGE);
  const prev = document.createElement("button");
  prev.textContent = "Previous";
  prev.disabled = page === 0;
  prev.addEventListener("click", () => { page--; table(); });
  const nextBtn = document.createElement("button");
  nextBtn.textContent = "Next";
  nextBtn.disabled = page >= pages - 1;
  nextBtn.addEventListener("click", () => { page++; table(); });
  pager.append(document.createTextNode(`${from.toLocaleString("en-GB")}–${to.toLocaleString("en-GB")} of ${sorted.length.toLocaleString("en-GB")}`), prev, nextBtn);
}

wireChart();
load();
