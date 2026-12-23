import * as THREE from "three";
import type { Jump } from "../bindings/Jump";
import type { Lion } from "../bindings/Lion";
import type { Pole } from "../bindings/Pole";
import type { Role } from "../bindings/Role";
import type { Rules } from "../bindings/Rules";
import type { Track } from "../bindings/Track";
import { disposeTree, SKY } from "./dongho";
import { Fx } from "./fx";
import { LionModel, type Pose } from "./lion";
import { poleTop, TRACK_GAP, trackLength, TrackView } from "./track";
import { Village } from "./village";

export interface Target {
  row: number;
  lane: number;
  on: boolean;
}

export interface Frame {
  t: number;
  dt: number;
  lions: Lion[];
  /** Cú nhảy của chính mình đang chờ máy chủ xác nhận. */
  predicted: Jump | null;
  crouch: number;
  targets: Target[];
  cheer: number;
}

const newPose = (): Pose => ({ at: new THREE.Vector3(), crouch: 0, air: false, fall: 0 });

export class World {
  readonly fx: Fx;
  readonly models: LionModel[] = [];
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  private stage = new THREE.Group();
  private track!: Track;
  private rules!: Rules;
  private view?: TrackView;
  private village?: Village;
  private own = 0;
  private myRole: Role | null = null;
  private idle = false;
  private focus = new THREE.Vector3();
  private poses: [Pose, Pose][] = [];
  private portrait = false;
  /** Cảnh vừa đổi: máy quay nhảy thẳng tới vị trí mới. */
  private snap = true;

  constructor(private canvas: HTMLCanvasElement) {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 45, 120);
    const sun = new THREE.DirectionalLight(0xffffff, 1.9);
    sun.position.set(6, 12, 7);
    this.scene.add(sun, new THREE.AmbientLight(0xfff2dc, 1.75), this.stage);
    this.fx = new Fx(calm);
    this.scene.add(this.fx.mesh);
    addEventListener("resize", () => this.resize());
    this.resize();
  }

  private resize() {
    const w = innerWidth;
    const h = innerHeight;
    this.portrait = h > w;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.portrait || h < 500 ? 1.75 : 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = this.portrait ? 58 : 45;
    this.camera.updateProjectionMatrix();
  }

  /** Lân của mình luôn ở ngoài cùng bên phải, sát máy quay. */
  slotX = (i: number): number => {
    if (i === this.own) return 0;
    return -TRACK_GAP * (i < this.own ? i + 1 : i);
  };

  load(track: Track, rules: Rules, lions: number, own: number, role: Role | null, idle = false) {
    disposeTree(this.stage);
    this.stage.clear();
    this.models.length = 0;
    this.track = track;
    this.rules = rules;
    this.own = own;
    this.myRole = role;
    this.idle = idle;
    this.view = new TrackView(track, lions, this.slotX, !idle);
    this.village = new Village(trackLength(track), -TRACK_GAP * (lions - 1) - 4, 4);
    this.stage.add(this.view.group, this.village.group, this.village.far);
    this.poses = [];
    for (let i = 0; i < lions; i++) {
      const m = new LionModel(i);
      m.group.position.x = this.slotX(i);
      this.models.push(m);
      this.poses.push([newPose(), newPose()]);
      this.stage.add(m.group);
    }
    this.snap = true;
  }

  frame(f: Frame) {
    if (!this.view || !this.village) return;
    const beat = (((f.t % this.rules.beat_ms) + this.rules.beat_ms) % this.rules.beat_ms) / this.rules.beat_ms;
    f.lions.forEach((lion, i) => {
      const model = this.models[i];
      if (!model) return;
      const mine = i === this.own;
      const jump = mine && f.predicted ? f.predicted : lion.jump;
      const [head, tail] = this.poses[i];
      this.pose("head", lion, jump, f.t, mine && this.myRole === "head" ? f.crouch : +lion.charging[0], head);
      this.pose("tail", lion, jump, f.t, mine && this.myRole === "tail" ? f.crouch : +lion.charging[1], tail);
      const done = lion.phase === "finished";
      model.update(head, tail, f.t, beat, done ? 0.5 : this.lift(lion, f.t), done ? 1 : 0);
    });
    const swing = Math.sin((f.t / this.rules.swing_ms) * Math.PI * 2);
    this.view.update(f.t, f.lions, swing, f.targets);
    this.village.update(f.t, f.cheer, this.focus.z);
    this.fx.update(f.dt, this.focus);
    this.aim(f);
    this.renderer.render(this.scene, this.camera);
  }

  lift(lion: Lion, t: number): number {
    if (lion.lift_since === null) return 0;
    const held = t - lion.lift_since;
    return held > this.rules.lift_tired_ms ? 0 : THREE.MathUtils.clamp(held / this.rules.lift_ms, 0, 1);
  }

  /** Vị trí một diễn viên tại thời điểm t, suy ra hoàn toàn từ trạng thái. */
  private pose(role: Role, lion: Lion, j: Jump | null, t: number, crouch: number, out: Pose) {
    const base = lion[role];
    poleTop(this.track, base.row, base.lane, out.at);
    out.air = false;
    out.fall = 0;
    out.crouch += (crouch - out.crouch) * 0.35;
    if (!j || j.role !== role || t < j.start) return;
    poleTop(this.track, j.from.row, j.from.lane, from);
    poleTop(this.track, j.to_row, j.to_lane, to, from.y);
    if (j.miss === "short") to.lerpVectors(from, to, 0.74);
    if (j.miss === "long") to.lerpVectors(from, to, 1.24);
    if (j.miss === "wrong_lane") to.x += Math.sign(to.x - from.x || 1) * 0.6;
    const p = Math.min(1, (t - j.start) / (j.land - j.start));
    if (p < 1) {
      out.at.lerpVectors(from, to, p);
      out.at.y += Math.sin(p * Math.PI) * 1.15;
      out.air = true;
      out.crouch = 0;
      return;
    }
    if (!j.miss) {
      out.at.copy(to);
      out.crouch = Math.max(out.crouch, 1 - (t - j.land) / 160);
      return;
    }
    const back = j.end - 420;
    if (t < back) {
      const q = (t - j.land) / 1000;
      out.at.copy(to);
      out.at.y = Math.max(0.1, to.y - 14 * q * q);
      out.fall = Math.min(1, q * 3);
    } else {
      out.at.copy(from);
      const q = Math.max(0, (j.end - t) / 420);
      out.at.y += q * q * 2.6;
      out.air = q > 0.1;
    }
  }

  private aim(f: Frame) {
    const [head, tail] = this.poses[this.own];
    mid.addVectors(head.at, tail.at).multiplyScalar(0.5);
    const lion = f.lions[this.own];
    const ending = lion && lion.phase !== "racing";
    // Khi có người ngã, máy quay không lao theo xuống đất.
    mid.y = Math.max(mid.y, 1.4);
    if (this.snap) this.focus.copy(mid);
    else this.focus.lerp(mid, 1 - Math.exp(-f.dt * 4.5));
    const a = this.focus;
    if (this.idle) {
      const sway = Math.sin(f.t * 0.00025) * 0.7;
      if (this.portrait) {
        want.set(a.x + 3.4 + sway, a.y + 1.3, a.z - 7.8);
        look.set(a.x, a.y - 1.4, a.z);
      } else {
        want.set(a.x + 4.4 + sway, a.y + 1.3, a.z - 6.4);
        look.set(a.x + 2.2, a.y + 0.4, a.z + 1);
      }
    } else if (ending) {
      want.set(a.x + 4.6, a.y + 2.4, a.z - (this.portrait ? 7.5 : 5.5));
      look.set(a.x, a.y + 1.3, a.z - 1);
    } else if (this.portrait) {
      want.set(a.x + 2.7, a.y + 5.6, a.z + 7.6);
      look.set(a.x - 0.2, a.y - 0.4, a.z - 2.6);
    } else {
      want.set(a.x + 4.4, a.y + 4.3, a.z + 6.6);
      look.set(a.x - 0.8, a.y - 0.1, a.z - 2.4);
    }
    const k = this.snap ? 1 : 1 - Math.exp(-f.dt * 3.5);
    this.snap = false;
    this.camera.position.lerp(want, k);
    this.gaze.lerp(look, k);
    this.camera.lookAt(this.gaze);
    this.village!.far.position.set(this.camera.position.x, 0, this.camera.position.z);
    // Khi quay ngược về phía sau (sảnh, hái lộc), phông xa quay theo.
    this.village!.far.rotation.y = this.gaze.z > this.camera.position.z ? Math.PI : 0;
  }
  private gaze = new THREE.Vector3();

  /** Tọa độ màn hình của nhãn trên đầu lân i, hoặc null nếu khuất. */
  label(i: number): { x: number; y: number } | null {
    const m = this.models[i];
    if (!m) return null;
    screen.copy(m.anchor).project(this.camera);
    if (screen.z > 1 || Math.abs(screen.x) > 1.05 || Math.abs(screen.y) > 1.05) return null;
    return { x: ((screen.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - screen.y) / 2) * this.canvas.clientHeight };
  }

  headAt(i: number): THREE.Vector3 {
    return this.models[i].anchor.clone().setY(this.models[i].anchor.y - 1.6);
  }
}

const from = new THREE.Vector3();
const to = new THREE.Vector3();
const mid = new THREE.Vector3();
const want = new THREE.Vector3();
const look = new THREE.Vector3();
const screen = new THREE.Vector3();

/** Đường cọc nhỏ cho màn chào. */
export function paradeTrack(): Track {
  const pole = (z: number): Pole => ({ x: 0, y: 1.9, z, tolerance: 0.2, lixi: false, need: [null, 0.5, null] });
  return { rows: Array.from({ length: 12 }, (_, r) => [null, pole(r * 2.5), null]) };
}
