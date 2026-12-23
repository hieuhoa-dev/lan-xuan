import "@fontsource/protest-strike/vietnamese-400.css";
import "@fontsource/protest-strike/latin-400.css";
import "@fontsource/be-vietnam-pro/vietnamese-500.css";
import "@fontsource/be-vietnam-pro/vietnamese-600.css";
import "@fontsource/be-vietnam-pro/vietnamese-700.css";
import "@fontsource/be-vietnam-pro/latin-500.css";
import "@fontsource/be-vietnam-pro/latin-600.css";
import "@fontsource/be-vietnam-pro/latin-700.css";
import "./style.css";
import { Sound } from "./audio";
import type { ErrorCode } from "./bindings/ErrorCode";
import type { Jump } from "./bindings/Jump";
import type { Lion } from "./bindings/Lion";
import type { Role } from "./bindings/Role";
import type { RoomView } from "./bindings/RoomView";
import type { Rules } from "./bindings/Rules";
import type { ServerMsg } from "./bindings/ServerMsg";
import type { Track } from "./bindings/Track";
import { Input } from "./input";
import { Net } from "./net";
import { DIEP, HOE, SON, TEAMS } from "./scene/dongho";
import { paradeTrack, type Target, World } from "./scene/world";
import { $, Drum, el, EMOTES, MISS, paint, renderLobby, renderResults, seatName, show, toast } from "./ui";

const net = new Net();
const sound = new Sound();
const world = new World($<HTMLCanvasElement>("#stage"));
const input = new Input($("#stage"));
const drum = new Drum();

interface Race {
  track: Track;
  rules: Rules;
  startAt: number;
  lions: Lion[];
}

let me = 0;
let room: RoomView | null = null;
let race: Race | null = null;
let solo = sessionStorage.getItem("lan-xuan-solo") === "1";
/** Hướng người chơi đã chọn; null = để mặc định. */
let chosen: -1 | 0 | 1 | null = null;
let predicted: Jump | null = null;
let lastCount = 0;
let celebrateUntil = 0;

const mine = () => room?.players.find((p) => p.id === me);
const now = () => (race ? net.now() - race.startAt : performance.now());

// ---------- Màn chào ----------

const parade = paradeTrack();
const paradeRules = { beat_ms: 600, swing_ms: 2000, lift_ms: 1000, lift_tired_ms: 3000 } as Rules;

function goHome() {
  room = race = null;
  predicted = null;
  input.enabled = false;
  show("home");
  world.load(parade, paradeRules, 1, 0, null, true);
}

const nameBox = $<HTMLInputElement>("#name");
const codeBox = $<HTMLInputElement>("#code");
nameBox.value = localStorage.getItem("lan-xuan-name") ?? "";
codeBox.value = new URLSearchParams(location.search).get("phong")?.slice(0, 5).toUpperCase() ?? "";

function enter(kind: "solo" | "create" | "join") {
  const name = nameBox.value.trim();
  localStorage.setItem("lan-xuan-name", name);
  sound.unlock();
  solo = kind === "solo";
  sessionStorage.setItem("lan-xuan-solo", solo ? "1" : "0");
  if (kind === "join") {
    const code = codeBox.value.trim().toUpperCase();
    if (code.length !== 5) {
      notice("Mã phòng gồm 5 ký tự.");
      codeBox.focus();
      return;
    }
    net.send({ type: "join", code, name });
  } else net.send({ type: "create", name });
}
$("#enter").addEventListener("submit", (e) => {
  e.preventDefault();
  // Mở từ link mời thì Enter là vào phòng đó.
  enter(codeBox.value && (e as SubmitEvent).submitter !== $("#solo") ? "join" : document.activeElement === codeBox ? "join" : "solo");
});
codeBox.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    enter("join");
  }
});
$("#create").onclick = () => enter("create");
$("#join").onclick = () => enter("join");

// ---------- Sảnh ----------

$("#start").onclick = $("#again").onclick = () => {
  sound.unlock();
  net.send({ type: "start" });
};
$("#to-lobby").onclick = () => net.send({ type: "to_lobby" });
$("#share").onclick = async () => {
  const url = `${location.origin}${location.pathname}?phong=${room?.code ?? ""}`;
  try {
    await navigator.clipboard.writeText(url);
    notice("Đã chép link mời.");
  } catch {
    // Trang http trong mạng nội bộ không có quyền ghi clipboard.
    prompt("Chép link này gửi bạn bè:", url);
  }
};
document.querySelectorAll<HTMLElement>("[data-leave]").forEach((b) => {
  b.onclick = () => {
    net.leave();
    goHome();
  };
});
const help = $<HTMLDialogElement>("#help");
document.querySelectorAll<HTMLElement>("[data-help]").forEach((b) => (b.onclick = () => help.showModal()));

const mute = $("#mute");
const paintMute = () => {
  mute.classList.toggle("off", sound.muted);
  mute.setAttribute("aria-pressed", String(sound.muted));
};
mute.onclick = () => {
  sound.unlock();
  sound.toggle();
  paintMute();
  mute.blur();
};
paintMute();
addEventListener("pointerdown", () => sound.unlock());

// ---------- Mạng ----------

const ERRORS: Record<ErrorCode, string> = {
  no_room: "Không tìm thấy phòng này. Kiểm tra lại mã.",
  room_full: "Phòng đã đủ người.",
  server_full: "Máy chủ đang đầy, thử lại sau ít phút.",
  expired: "Phòng cũ đã đóng. Tạo phòng mới để chơi tiếp.",
  bad_message: "Trang đã cũ. Tải lại để chơi tiếp.",
  seat_taken: "Chỗ này vừa có người ngồi.",
};

let noticeTimer = 0;
let offline = false;
function notice(text: string, sticky = false) {
  clearTimeout(noticeTimer);
  $("#net").textContent = text;
  if (!sticky) noticeTimer = window.setTimeout(() => ($("#net").textContent = ""), 3500);
}
net.onStatus = (s) => {
  if (s === "offline") {
    offline = true;
    notice(room ? "Mất kết nối. Máy đang múa thay bạn, đang vào lại…" : "Chưa nối được máy chủ, đang thử lại…", true);
  } else if (s === "online" && offline) {
    offline = false;
    notice("Đã nối lại.");
  }
};

net.onMessage = (m: ServerMsg) => {
  switch (m.type) {
    case "welcome":
      me = m.id;
      break;
    case "room":
      onRoom(m.room);
      break;
    case "race":
      race = { track: m.track, rules: m.rules, startAt: m.start_at, lions: m.lions };
      beginRace();
      break;
    case "lion":
      onLion(m.index, m.lion);
      break;
    case "rejected":
      predicted = null;
      if (now() < 0) break;
      if (race?.lions[mine()?.lion ?? 0].jump === null) toast("Chưa tới lượt bạn");
      break;
    case "emote":
      say(m.lion, `${EMOTES[m.id]}`);
      break;
    case "error":
      notice(ERRORS[m.code]);
      if (m.code === "expired" && room) goHome();
      break;
  }
};

function onRoom(r: RoomView) {
  const before = room?.stage;
  room = r;
  if (r.stage === "lobby") {
    if (before !== "lobby") {
      race = null;
      input.enabled = false;
      world.load(parade, paradeRules, 1, 0, null, true);
    }
    renderLobby(r, me, solo, {
      seat: (lion, role) => net.send({ type: "seat", lion, role }),
      settings: (lions, difficulty) => net.send({ type: "settings", lions, difficulty }),
    });
    show("lobby");
  } else if (r.stage === "results") {
    if (race) finish(before === "racing");
  } else if (race) renderNames();
}

let resultTimer = 0;
function finish(wait: boolean) {
  input.enabled = false;
  clearTimeout(resultTimer);
  const go = () => {
    if (room?.stage !== "results" || !race) return;
    renderResults(room, race.lions, me, mine()?.lion ?? 0);
    show("results");
  };
  // Để người chơi thấy lân ngoạm lộc trước khi mở bảng.
  if (wait) resultTimer = window.setTimeout(go, 2600);
  else go();
}

// ---------- Trận đấu ----------

const labels: { name: HTMLElement; say: HTMLElement; until: number }[] = [];
let lanes: { root: HTMLElement; score: HTMLElement }[] = [];

function beginRace() {
  if (!race || !room) return;
  clearTimeout(resultTimer);
  const seat = mine();
  world.load(race.track, race.rules, race.lions.length, seat?.lion ?? 0, seat?.role ?? null);
  predicted = null;
  chosen = null;
  lastCount = 0;
  celebrateUntil = 0;
  sound.resetBeat();

  labels.length = 0;
  $("#labels").replaceChildren();
  lanes = race.lions.map((_, i) => {
    const name = el("div");
    const bubble = el("div", "say");
    $("#labels").append(name, bubble);
    labels.push({ name, say: bubble, until: 0 });
    const root = el("div", `lane${i === seat?.lion ? " me" : ""}`);
    paint(root, i);
    const score = el("span", "", "0");
    root.append(el("span", "", TEAMS[i].name), el("i"), score);
    return { root, score };
  });
  $("#progress").replaceChildren(...lanes.map((l) => l.root));
  renderNames();
  race.lions.forEach((_, i) => renderLane(i));
  input.enabled = room.stage === "racing";
  (document.activeElement as HTMLElement | null)?.blur();
  if (room.stage === "racing") show("race");
  else finish(false);
}

function renderNames() {
  labels.forEach((l, i) => {
    if (room) l.name.textContent = `${seatName(room, i, "head")} và ${seatName(room, i, "tail")}`;
  });
}

function renderLane(i: number) {
  if (!race || !lanes[i]) return;
  const l = race.lions[i];
  const total = race.track.rows.length * 2 - 3;
  lanes[i].root.style.setProperty("--p", String(l.phase === "finished" ? 1 : ((l.head.row + l.tail.row) / total) * 0.97));
  lanes[i].score.textContent = String(l.score);
}

function onLion(i: number, lion: Lion) {
  if (!race) return;
  const old = race.lions[i];
  race.lions[i] = lion;
  renderLane(i);
  const seat = mine();
  const own = i === seat?.lion;
  const fresh = lion.jump && lion.jump.start !== old.jump?.start ? lion.jump : null;

  if (own && fresh) {
    if (fresh.role === seat.role) predicted = null;
    else sound.jump();
    if (fresh.miss) {
      const who = fresh.role === seat.role ? "" : fresh.role === "head" ? "Đầu: " : "Đuôi: ";
      toast(who + MISS[fresh.miss], "bad");
      setTimeout(() => sound.fall(), Math.max(0, fresh.land - now()));
    } else if (fresh.on_beat) {
      const boost = race.rules.boost_streak;
      toast(lion.streak === boost ? "Đồng điệu!" : lion.streak > boost ? `Đồng điệu ×${lion.streak}` : "Đúng nhịp", "good");
    }
  }
  if (own && old.jump && !old.jump.miss && lion.jump?.start !== old.jump.start) {
    sound.land(old.jump.on_beat);
    const at = world.headAt(i);
    if (old.jump.role === "head") world.fx.burst(at.setY(at.y - 1), [DIEP, HOE], 6, 1.8, 0.4, 0.06);
  }
  if (own && lion.lixi.length > old.lixi.length) {
    sound.lixi();
    toast("Được lì xì!", "good");
    world.fx.burst(world.headAt(i), [SON, HOE], 22, 3.5, 0.7, 0.08);
  }
  if (own && old.phase === "racing" && lion.phase === "loc") {
    chosen = null;
    toast(seat.role === "tail" ? "Giữ để nâng đầu lân" : "Chờ đuôi nâng rồi ngoạm lộc", "good");
  }
  if (own && lion.phase === "loc" && lion.bite_ready > old.bite_ready) {
    toast(world.lift(old, now()) < race.rules.lift_needed ? "Chưa với tới, chờ đuôi nâng" : "Trượt rồi, đợi lộc vào giữa", "bad");
  }
  if (old.phase !== "finished" && lion.phase === "finished") {
    world.fx.burst(world.headAt(i), [SON, HOE, DIEP], 60, 6, 1.1, 0.12);
    sound.firecracker();
    if (own) {
      input.enabled = false;
      celebrateUntil = performance.now() + 9000;
      toast("Hái được lộc rồi!", "good");
    }
  }
}

function say(lion: number, text: string) {
  const l = labels[lion];
  if (!l) return;
  l.say.textContent = text;
  l.until = performance.now() + 2200;
}
EMOTES.forEach((text, id) => {
  const b = el("button", "", text) as HTMLButtonElement;
  b.type = "button";
  b.onclick = () => {
    net.send({ type: "emote", id });
    $<HTMLDetailsElement>("#emotes").open = false;
    b.blur();
  };
  $("#emotes div").append(b);
});
document.querySelectorAll<HTMLElement>(".dir").forEach((b) => {
  b.onclick = () => {
    const d = Number(b.dataset.dir) as -1 | 1;
    pick(chosen === d ? 0 : d);
    b.blur();
  };
});

function pick(dir: -1 | 0 | 1) {
  chosen = dir;
}
input.onDir = pick;

/** Điều người chơi cần biết ngay lúc này. */
function situation() {
  const seat = mine();
  if (!race || !seat) return null;
  const lion = race.lions[seat.lion];
  const role: Role = seat.role;
  const j = predicted ?? lion.jump;
  const t = now();
  const flying = j !== null && t < j.end;
  let from = lion[role];
  let head = lion.head;
  let tail = lion.tail;
  // Tính theo vị trí sau cú nhảy đang diễn ra để lấy đà trước được.
  if (j && !j.miss) {
    const to = { row: j.to_row, lane: j.to_lane };
    if (j.role === "head") head = to;
    else tail = to;
    if (j.role === role) from = to;
  }
  const next: Role = head.row - tail.row <= 1 ? "head" : "tail";
  const needs = race.track.rows[from.row]?.[from.lane]?.need ?? [null, null, null];
  let want: number | null = null;
  if (role === "tail") {
    // Đuôi bước vào cọc giữa: nơi đầu vừa rời đi, hoặc nơi đầu đang đứng.
    const vacated = head.row - tail.row >= 2 ? (j?.role === "head" && !j.miss ? j.from.lane : lion.vacated) : lion.head.row === from.row + 1 ? lion.head.lane : null;
    want = vacated === null ? null : vacated - from.lane;
  }
  const fallback = role === "head" ? ([0, -1, 1].find((d) => needs[d + 1] !== null) ?? 0) : 0;
  const dir = chosen ?? fallback;
  return { seat, lion, role, t, flying, from, needs, dir, want, myTurn: next === role && !(j?.miss && flying), jump: j };
}

input.onPress = () => {
  sound.unlock();
  if (race) net.send({ type: "press", at: net.now() });
};
input.onRelease = (hold, ago) => {
  const s = situation();
  if (!s || !race) return;
  const at = net.now() - ago;
  net.send({ type: "release", hold, at, dir: s.dir });
  if (s.lion.phase !== "racing" || s.t < 0) return;
  const ready = !s.flying || (s.jump!.role !== s.role && s.jump!.land - s.t <= 100);
  if (!s.myTurn || !ready) return;
  // Bật lên ngay, không chờ máy chủ; kết quả thật sẽ thay thế giữa chừng.
  const start = Math.max(s.t, s.flying ? s.jump!.land : 0);
  const flight = s.lion.streak >= race.rules.boost_streak ? race.rules.flight_boost_ms : race.rules.flight_ms;
  predicted = {
    role: s.role,
    from: s.from,
    to_row: s.from.row + 1,
    to_lane: s.from.lane + s.dir,
    start,
    land: start + flight,
    end: start + flight,
    miss: null,
    on_beat: false,
  };
  sound.jump();
  chosen = null;
};

const turnBox = $("#turn");
const dirButtons = [...document.querySelectorAll<HTMLElement>(".dir")];

function drawControls(): Target[] {
  const s = situation();
  if (!s || !race) return [];
  const { rules } = race;
  const beat = (((s.t % rules.beat_ms) + rules.beat_ms) % rules.beat_ms) / rules.beat_ms;
  const hot = s.lion.streak >= rules.boost_streak;
  const held = input.held();
  const targets: Target[] = [];
  let text = "";
  let active = s.myTurn;

  if (s.lion.phase === "racing") {
    const need = s.needs[s.dir + 1];
    const pole = race.track.rows[s.from.row + 1]?.[s.from.lane + s.dir];
    const tol = (pole?.tolerance ?? 0) * (hot ? rules.boost_tolerance : 1);
    const power = held === null ? 0 : Math.min(1, held / rules.charge_ms);
    drum.draw({ value: power, from: 0, zone: need !== null && pole ? [need - tol, need + tol] : null, beat, hot, active, text: s.role === "head" ? "Đầu" : "Đuôi" });
    if (s.t < 0) text = s.role === "head" ? "Bạn múa đầu lân" : "Bạn múa đuôi lân";
    else if (s.jump?.miss && s.flying) text = "Đang leo lại cọc";
    else if (!s.myTurn) text = s.role === "head" ? "Chờ đuôi theo" : "Chờ đầu nhảy";
    else if (s.want !== null && s.want !== s.dir) text = s.want < 0 ? "Chọn trái" : s.want > 0 ? "Chọn phải" : "Đi thẳng";
    else text = held === null ? "Tới lượt bạn, giữ để nhảy" : "Thả trong vùng xanh";
    for (const d of [-1, 0, 1]) {
      if (s.needs[d + 1] !== null && (s.role === "head" || d === s.want)) {
        targets.push({ row: s.from.row + 1, lane: s.from.lane + d, on: d === s.dir });
      }
    }
  } else {
    const lift = world.lift(s.lion, s.t);
    if (s.role === "tail") {
      drum.draw({ value: lift, from: 0, zone: [rules.lift_needed, 1], beat, hot, active: true, text: "Nâng" });
      text = lift >= rules.lift_needed ? "Giữ yên, chờ đầu ngoạm" : held === null ? "Giữ để nâng đầu lân" : lift > 0 ? "Đang nâng" : "Mỏi rồi, thả ra giữ lại";
    } else {
      const swing = Math.sin((s.t / rules.swing_ms) * Math.PI * 2);
      const w = rules.swing_window / 2;
      drum.draw({ value: (swing + 1) / 2, from: 2, zone: [0.5 - w, 0.5 + w], beat, hot, active: lift >= rules.lift_needed, text: "Ngoạm" });
      text = lift >= rules.lift_needed ? "Chạm khi vạch vào vùng xanh" : "Chờ đuôi nâng lên";
      active = lift >= rules.lift_needed;
    }
  }
  $("#controls").hidden = s.lion.phase === "finished";
  if (turnBox.textContent !== text) turnBox.textContent = text;
  turnBox.classList.toggle("go", active && s.t >= 0);
  for (const b of dirButtons) {
    const d = Number(b.dataset.dir);
    b.hidden = s.lion.phase !== "racing";
    b.classList.toggle("on", s.dir === d);
    b.classList.toggle("want", s.want === d && s.dir !== d);
    b.classList.toggle("off", s.needs[d + 1] === null);
  }
  return targets;
}

function drawCount(t: number) {
  const n = t < 0 ? Math.ceil(-t / 1000) : 0;
  const key = n > 3 ? 0 : n > 0 ? n : t < 800 ? -1 : -2;
  if (key === lastCount) return;
  lastCount = key;
  $("#count").textContent = key > 0 ? String(key) : key === -1 ? "Nhảy!" : "";
  if (key !== 0 && key !== -2) sound.count(key === -1);
}

function drawLabels() {
  const own = mine()?.lion;
  const racing = race?.lions[own ?? 0].phase === "racing";
  const t = performance.now();
  labels.forEach((l, i) => {
    const p = world.label(i);
    // Tên của chính mình không cần hiện, tránh che cọc phía trước.
    l.name.style.display = p && i !== own && racing ? "block" : "none";
    l.say.style.display = p && l.until > t ? "block" : "none";
    if (!p) return;
    p.y = Math.max(p.y, 124);
    const place = (e: HTMLElement, dy: number) => (e.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y + dy).toFixed(1)}px) translate(-50%, -100%)`);
    place(l.name, 0);
    place(l.say, -30);
  });
}

// ---------- Vòng lặp ----------

const idleLion: Lion = {
  head: { row: 5, lane: 1 }, tail: { row: 4, lane: 1 }, vacated: null, jump: null, phase: "racing",
  charging: [false, false], streak: 0, best_streak: 0, synced: 0, falls: 0, lixi: [], lift_since: null,
  bite_ready: 0, finish: null, rank: null, score: 0,
};

let last = performance.now();
let nextFirework = 0;
function loop() {
  requestAnimationFrame(loop);
  const clockNow = performance.now();
  const dt = Math.min(0.25, (clockNow - last) / 1000);
  last = clockNow;
  if (!race || !room || room.stage === "lobby") {
    // Lân ở màn chào nhún theo nhịp trống.
    const bob = clockNow % 2400 < 1200;
    idleLion.charging = [bob, !bob];
    world.frame({ t: clockNow, dt, lions: [idleLion], predicted: null, crouch: +bob, targets: [], cheer: 0 });
    return;
  }
  const t = now();
  if (predicted && t > predicted.land + 700) predicted = null;
  const racing = document.body.dataset.screen === "race";
  const targets = racing ? drawControls() : [];
  const own = race.lions[mine()?.lion ?? 0];
  const crouch = input.held() !== null && !predicted ? Math.min(1, input.held()! / race.rules.charge_ms) : 0;
  if (racing) {
    drawCount(t);
    sound.drum(t, race.rules.beat_ms, own.streak >= race.rules.boost_streak);
  }
  const party = clockNow < celebrateUntil;
  if (party && clockNow > nextFirework) {
    nextFirework = clockNow + 420;
    world.fx.firework(world.headAt(mine()?.lion ?? 0));
  }
  world.frame({ t, dt, lions: race.lions, predicted, crouch, targets: own.phase === "racing" ? targets : [], cheer: party ? 1 : 0 });
  if (racing) drawLabels();
}

goHome();
requestAnimationFrame(loop);

// Cửa sổ chẩn đoán cho kiểm thử tự động: mở trang với ?debug.
if (new URLSearchParams(location.search).has("debug")) {
  Object.assign(window, { lanXuan: { net, situation, get race() { return race; }, get room() { return room; }, get predicted() { return predicted; } } });
}
