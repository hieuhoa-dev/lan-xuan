import type { Difficulty } from "./bindings/Difficulty";
import type { Lion } from "./bindings/Lion";
import type { Miss } from "./bindings/Miss";
import type { Role } from "./bindings/Role";
import type { RoomView } from "./bindings/RoomView";
import { TEAMS } from "./scene/dongho";

export const $ = <T extends Element = HTMLElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`Thiếu phần tử ${sel}`);
  return el;
};

export function el(tag: string, cls = "", text = ""): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = text;
  return e;
}

export type Screen = "home" | "lobby" | "race" | "results";
export const show = (s: Screen) => void (document.body.dataset.screen = s);

export const EMOTES = ["Nhảy!", "Chờ chút!", "Hay quá!", "Ối!", "Chúc mừng năm mới!"];
const ROLE: Record<Role, string> = { head: "Đầu lân", tail: "Đuôi lân" };
const LEVELS: [Difficulty, string][] = [["easy", "Dễ"], ["normal", "Vừa"], ["hard", "Khó"]];
export const MISS: Record<Miss, string> = {
  short: "Hụt lực, giữ lâu hơn",
  long: "Quá đà, thả sớm hơn",
  no_pole: "Bên đó không có cọc",
  wrong_lane: "Đuôi phải theo đúng cọc của đầu",
};
const WISHES = ["Cung chúc tân xuân", "Tấn tài tấn lộc", "Vạn sự như ý", "An khang thịnh vượng"];

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
export function paint(e: HTMLElement, team: number) {
  e.style.setProperty("--team", hex(TEAMS[team].main));
  e.style.setProperty("--on", team === 1 ? "#1f1813" : "#fff");
}

export function seatName(room: RoomView, lion: number, role: Role): string {
  const p = room.players.find((q) => q.lion === lion && q.role === role);
  return p?.connected ? p.name : "Máy";
}

export function renderLobby(
  room: RoomView,
  me: number,
  solo: boolean,
  act: { seat(lion: number, role: Role): void; settings(lions: number, d: Difficulty): void },
) {
  const host = room.host === me;
  $("#lobby-title").textContent = solo ? "Chơi với máy" : `Phòng ${room.code}`;
  $("#share").hidden = solo;
  $("#start").hidden = !host;
  $("#waiting").hidden = host;

  const focused = document.activeElement?.getAttribute("data-key");
  const teams = Array.from({ length: room.lions }, (_, lion) => {
    const box = el("section", "team");
    paint(box, lion);
    box.append(el("h3", "", TEAMS[lion].name));
    for (const role of ["head", "tail"] as const) {
      const p = room.players.find((q) => q.lion === lion && q.role === role);
      const b = el("button", `seat${p ? "" : " bot"}${p?.id === me ? " me" : ""}`) as HTMLButtonElement;
      b.dataset.key = `${lion}${role}`;
      b.append(el("small", "", ROLE[role]), el("b", "", p ? p.name + (p.connected ? "" : " (mất mạng)") : "Máy"));
      b.disabled = !!p;
      b.onclick = () => act.seat(lion, role);
      box.append(b);
    }
    return box;
  });
  $("#seats").replaceChildren(...teams);

  const options = <T,>(id: string, items: [T, string][], now: T, pick: (v: T) => void) => {
    const field = $(id);
    field.querySelectorAll("button").forEach((b) => b.remove());
    for (const [value, text] of items) {
      const b = el("button", "", text) as HTMLButtonElement;
      b.type = "button";
      b.dataset.key = id + text;
      b.setAttribute("aria-pressed", String(value === now));
      b.disabled = !host;
      b.onclick = () => pick(value);
      field.append(b);
    }
  };
  options("#set-lions", [[2, "2"], [3, "3"], [4, "4"]], room.lions, (n) => act.settings(n, room.difficulty));
  options("#set-level", LEVELS, room.difficulty, (d) => act.settings(room.lions, d));
  // Vẽ lại không được làm mất vị trí bàn phím.
  if (focused) document.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus();
}

const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

export function renderResults(room: RoomView, lions: Lion[], me: number, own: number) {
  // Bảng cuối xếp theo tổng điểm.
  const order = lions.map((l, i) => ({ l, i })).sort((a, b) => b.l.score - a.l.score);
  const place = order.findIndex((o) => o.i === own);
  $("#scroll span").textContent = WISHES[place] ?? WISHES[0];
  $("#result-title").textContent = place === 0 ? "Lân của bạn đứng nhất" : `Lân của bạn đứng thứ ${["", "nhì", "ba", "tư"][place]}`;
  const rows = order.map(({ l, i }) => {
    const tr = el("tr", i === own ? "me" : "");
    paint(tr, i);
    const name = el("td", "", TEAMS[i].name);
    name.append(el("small", "", `${seatName(room, i, "head")} và ${seatName(room, i, "tail")}`));
    tr.append(
      name,
      el("td", "", l.finish === null ? "Chưa về" : clock(l.finish)),
      el("td", "", String(l.lixi.length)),
      el("td", "", String(l.synced)),
      el("td", "", String(l.score)),
    );
    return tr;
  });
  $("#results tbody").replaceChildren(...rows);
  const host = room.host === me;
  $("#again").hidden = $("#to-lobby").hidden = !host;
  $("#waiting2").hidden = host;
}

let toastTimer = 0;
export function toast(text: string, tone: "good" | "bad" | "" = "") {
  const t = $("#toast");
  t.textContent = text;
  t.className = `show ${tone}`;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.className = ""), 1300);
}

/** Mặt trống: đồng hồ lực, vùng đích và vòng nhịp nằm chung một chỗ nhìn. */
export class Drum {
  private root = $<SVGElement>("#drum");
  private zone = $<SVGPathElement>("#drum .zone");
  private fill = $<SVGPathElement>("#drum .fill");
  private needle = $<SVGPathElement>("#drum .needle");
  private pulse = $<SVGCircleElement>("#drum .pulse");
  private text = $<SVGTextElement>("#drum-text");

  constructor() {
    $("#drum .rail").setAttribute("d", arc(0, 1));
  }

  draw(o: { value: number; from: number; zone: [number, number] | null; beat: number; hot: boolean; active: boolean; text: string }) {
    this.zone.setAttribute("d", o.zone ? arc(o.zone[0], o.zone[1]) : "");
    this.fill.setAttribute("d", o.value > o.from ? arc(o.from, o.value) : "");
    this.needle.setAttribute("d", arc(o.value - 0.008, o.value + 0.008));
    // Vòng co lại và chạm mặt trống đúng lúc tiếng trống vang.
    this.pulse.setAttribute("r", String(62 - 40 * (1 - o.beat)));
    this.pulse.style.opacity = String(0.15 + 0.85 * o.beat);
    this.root.classList.toggle("hot", o.hot);
    this.root.classList.toggle("idle", !o.active);
    if (this.text.textContent !== o.text) this.text.textContent = o.text;
  }
}

const SWEEP = Math.PI * 1.5;
function arc(a: number, b: number): string {
  a = Math.max(0, Math.min(1, a));
  b = Math.max(a + 0.001, Math.min(1, b));
  const at = (u: number) => {
    const w = Math.PI * 0.75 + u * SWEEP;
    return `${(100 + 84 * Math.cos(w)).toFixed(2)} ${(100 + 84 * Math.sin(w)).toFixed(2)}`;
  };
  return `M${at(a)}A84 84 0 ${(b - a) * SWEEP > Math.PI ? 1 : 0} 1 ${at(b)}`;
}
