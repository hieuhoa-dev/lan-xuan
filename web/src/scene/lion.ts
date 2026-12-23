import * as THREE from "three";
import { clothMaterial, DIEP, HONG, INK, inkMaterial, Shape, TEAMS } from "./dongho";

const sphere = new THREE.SphereGeometry(1, 16, 12);
const ball = new THREE.SphereGeometry(1, 10, 8);
const cone = new THREE.ConeGeometry(1, 1, 8);
const tube = new THREE.CylinderGeometry(1, 1, 1, 10);

const SEGMENTS = 13;
const ARC = 9;

export interface Pose {
  at: THREE.Vector3;
  /** 0 đứng, 1 nhún hết cỡ. */
  crouch: number;
  air: boolean;
  fall: number;
}

function headShape(main: number, trim: number): THREE.Group {
  const s = new Shape();
  // Diềm lông quanh gáy, vẽ trước để sọ đè lên.
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    s.add(cone, i % 2 ? DIEP : trim, {
      at: [Math.cos(a) * 0.62, 0.28 + Math.sin(a) * 0.55, 0.22],
      rot: [0.5 * Math.sin(a), 0, a - Math.PI / 2],
      scale: [0.13, 0.34, 0.08],
    });
  }
  s.add(sphere, main, { at: [0, 0.28, 0], scale: [0.64, 0.56, 0.6], ink: 0.035 });
  s.add(sphere, trim, { at: [0, 0.1, -0.46], scale: [0.52, 0.17, 0.36], ink: 0.03 });
  s.add(ball, main, { at: [0, 0.3, -0.78], scale: [0.17, 0.13, 0.12] });
  for (const x of [-1, 1]) {
    s.add(ball, trim, { at: [x * 0.3, 0.5, -0.4], scale: [0.24, 0.25, 0.18] });
    s.add(ball, 0xffffff, { at: [x * 0.31, 0.5, -0.5], scale: [0.18, 0.19, 0.14], ink: 0.018 });
    s.add(ball, INK, { at: [x * 0.31, 0.51, -0.62], scale: [0.085, 0.1, 0.05], ink: 0 });
    // Lông mày bay.
    for (let k = 0; k < 3; k++) {
      s.add(ball, DIEP, { at: [x * (0.2 + k * 0.14), 0.74 + k * 0.05, -0.38 + k * 0.06], scale: [0.11, 0.07, 0.08] });
    }
    s.add(cone, main, { at: [x * 0.68, 0.52, 0.02], rot: [0, 0, -x * 1.0], scale: [0.16, 0.4, 0.07] });
    s.add(ball, HONG, { at: [x * 0.88, 0.66, 0.02], scale: 0.085 });
  }
  s.add(tube, 0xffffff, { at: [0, 0.68, -0.44], rot: [Math.PI / 2 - 0.5, 0, 0], scale: [0.11, 0.05, 0.11] });
  s.add(cone, trim, { at: [0, 0.98, -0.05], rot: [0.25, 0, 0], scale: [0.12, 0.46, 0.12] });
  s.add(ball, DIEP, { at: [0, 1.22, 0.02], scale: 0.1 });
  return s.mesh();
}

function jawShape(main: number, trim: number): THREE.Group {
  const s = new Shape();
  s.add(sphere, 0x8d1f14, { at: [0, 0.02, -0.36], scale: [0.4, 0.06, 0.36], ink: 0 });
  s.add(sphere, main, { at: [0, -0.03, -0.36], scale: [0.46, 0.09, 0.4] });
  for (let i = -3; i <= 3; i++) {
    s.add(cone, i % 2 ? trim : DIEP, {
      at: [i * 0.12, -0.2, -0.6 + Math.abs(i) * 0.07],
      rot: [Math.PI, 0, 0],
      scale: [0.075, 0.3, 0.06],
      ink: 0.018,
    });
  }
  return s.mesh();
}

function legShape(main: number, trim: number): THREE.Group {
  const s = new Shape();
  s.add(tube, main, { at: [0, -0.28, 0], scale: [0.13, 0.56, 0.13] });
  s.add(cone, trim, { at: [0, -0.34, 0], scale: [0.2, 0.2, 0.2], ink: 0.018 });
  s.add(cone, DIEP, { at: [0, -0.52, 0], scale: [0.2, 0.2, 0.2], ink: 0.018 });
  s.add(tube, main, { at: [0, -0.66, 0], scale: [0.09, 0.16, 0.09] });
  s.add(sphere, INK, { at: [0, -0.75, -0.06], scale: [0.11, 0.07, 0.19], ink: 0 });
  return s.mesh();
}

function rumpShape(main: number, trim: number): THREE.Group {
  const s = new Shape();
  s.add(sphere, main, { at: [0, 0.12, 0.05], scale: [0.47, 0.42, 0.5], ink: 0.035 });
  for (let k = 0; k < 5; k++) {
    s.add(ball, k % 2 ? DIEP : trim, {
      at: [0, 0.35 + k * 0.15, 0.5 + Math.sin(k * 0.7) * 0.16],
      scale: [0.15 - k * 0.012, 0.13, 0.15 - k * 0.012],
    });
  }
  return s.mesh();
}

/** Tấm vải thân lân, uốn lại mỗi khung hình theo vị trí đầu và đuôi. */
class Cloth {
  readonly group = new THREE.Group();
  private pos: THREE.BufferAttribute;
  private nor: THREE.BufferAttribute;
  private geo = new THREE.BufferGeometry();
  private curve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(),
  );

  constructor(main: number, trim: number) {
    // Mỗi đoạn có hai vòng riêng để sọc màu sắc nét.
    const n = SEGMENTS * 2 * ARC;
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.nor = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const col = new Float32Array(n * 3);
    const index: number[] = [];
    const palette = [main, main, trim, DIEP].map((c) => new THREE.Color(c));
    for (let s = 0; s < SEGMENTS; s++) {
      for (let r = 0; r < 2; r++) {
        for (let a = 0; a < ARC; a++) {
          const i = (s * 2 + r) * ARC + a;
          // Viền dưới tấm vải khác màu.
          (a === 0 || a === ARC - 1 ? palette[2] : palette[s % 4]).toArray(col, i * 3);
          if (r === 0 && a < ARC - 1) index.push(i, i + ARC, i + 1, i + 1, i + ARC, i + ARC + 1);
        }
      }
    }
    this.geo.setAttribute("position", this.pos);
    this.geo.setAttribute("normal", this.nor);
    this.geo.setAttribute("smoothNormal", this.nor);
    this.geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    this.geo.setAttribute("ink", new THREE.BufferAttribute(new Float32Array(n).fill(0.035), 1));
    this.geo.setIndex(index);
    const fill = new THREE.Mesh(this.geo, clothMaterial);
    const line = new THREE.Mesh(this.geo, inkMaterial);
    fill.frustumCulled = line.frustumCulled = false;
    this.group.add(fill, line);
  }

  update(head: THREE.Vector3, tail: THREE.Vector3, t: number) {
    const span = head.distanceTo(tail);
    const c = this.curve;
    // Gần nhau thì vải phồng lên, xa nhau thì căng thẳng.
    const slack = THREE.MathUtils.clamp(1.3 - span * 0.24, -0.1, 0.9);
    c.v0.copy(head).add(tmp.set(0, 0.02, 0.2));
    c.v3.copy(tail);
    c.v1.lerpVectors(head, tail, 0.33).add(tmp.set(0, slack * 0.5, 0));
    c.v2.lerpVectors(head, tail, 0.66).add(tmp.set(0, slack * 0.55, 0));
    for (let s = 0; s < SEGMENTS; s++) {
      for (let r = 0; r < 2; r++) {
        const u = (s + r) / SEGMENTS;
        c.getPoint(u, center);
        c.getTangent(u, tangent);
        side.crossVectors(tangent, up).normalize();
        normalUp.crossVectors(side, tangent).normalize();
        const ripple = 1 + 0.05 * Math.sin(u * 22 + t * 0.006);
        const radius = (0.44 + 0.05 * Math.sin(u * Math.PI)) * ripple * Math.min(1, 1.25 - span * 0.045);
        for (let a = 0; a < ARC; a++) {
          const ang = -0.45 + (a / (ARC - 1)) * (Math.PI + 0.9);
          dir.copy(side).multiplyScalar(Math.cos(ang)).addScaledVector(normalUp, Math.sin(ang));
          const i = (s * 2 + r) * ARC + a;
          this.nor.setXYZ(i, dir.x, dir.y, dir.z);
          this.pos.setXYZ(i, center.x + dir.x * radius, center.y + dir.y * radius, center.z + dir.z * radius);
        }
      }
    }
    this.pos.needsUpdate = this.nor.needsUpdate = true;
  }
}

const tmp = new THREE.Vector3();
const center = new THREE.Vector3();
const tangent = new THREE.Vector3();
const side = new THREE.Vector3();
const normalUp = new THREE.Vector3();
const dir = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);

const HIP = 0.82;

export class LionModel {
  readonly group = new THREE.Group();
  /** Điểm neo nhãn tên, trong hệ tọa độ thế giới. */
  readonly anchor = new THREE.Vector3();
  private head: THREE.Group;
  private jaw: THREE.Group;
  private rump: THREE.Group;
  private legs: THREE.Group[];
  private cloth: Cloth;
  private neck = new THREE.Vector3();
  private hip = new THREE.Vector3();

  constructor(team: number) {
    const { main, trim } = TEAMS[team];
    this.head = headShape(main, trim);
    this.jaw = jawShape(main, trim);
    this.head.add(this.jaw);
    this.head.scale.setScalar(1.18);
    this.rump = rumpShape(main, trim);
    this.legs = [0, 1, 2, 3].map(() => legShape(main, trim));
    this.cloth = new Cloth(main, trim);
    this.group.add(this.head, this.rump, ...this.legs, this.cloth.group);
  }

  update(head: Pose, tail: Pose, t: number, beat: number, lift: number, joy: number) {
    const nod = Math.exp(-beat * 5);
    this.hang(head, 0, this.hip.copy(head.at).setY(head.at.y + HIP - head.crouch * 0.24 + lift * 0.95), t);
    this.neck.copy(this.hip);
    this.head.position.copy(this.neck).add(tmp.set(0, 0.22 + nod * 0.05, -0.12));
    this.head.rotation.set(
      0.12 + head.crouch * 0.25 - lift * 0.45 - (head.air ? 0.3 : 0) + head.fall * 1.2,
      Math.sin(t * 0.0021) * 0.16,
      Math.sin(t * 0.0052) * (0.05 + joy * 0.25),
    );
    this.jaw.rotation.x = -(0.12 + (head.air ? 0.45 : 0) + nod * 0.2 + lift * 0.3 + joy * 0.3);

    this.hang(tail, 2, this.hip.copy(tail.at).setY(tail.at.y + HIP - tail.crouch * 0.24 + lift * 0.1), t);
    this.rump.position.copy(this.hip);
    this.rump.rotation.set(tail.fall * -0.8, Math.sin(t * 0.009) * (0.12 + joy * 0.3), 0);
    this.cloth.update(tmp2.copy(this.neck).add(tmp.set(0, 0.32, 0.12)), tmp3.copy(this.hip).add(tmp.set(0, 0.12, 0)), t);
    this.group.localToWorld(this.anchor.copy(this.head.position).add(tmp.set(0, 1.7, 0)));
  }

  /** Đặt hai chân dưới hông: đứng trên cọc, hoặc co lên khi đang bay. */
  private hang(p: Pose, first: number, hip: THREE.Vector3, t: number) {
    for (const k of [0, 1]) {
      const leg = this.legs[first + k];
      const x = k ? 0.17 : -0.17;
      leg.position.set(hip.x + x, hip.y, hip.z);
      leg.scale.set(1, Math.max(0.4, 1 - p.crouch * 0.3), 1);
      leg.rotation.set(p.air ? (k ? -0.9 : 0.7) : p.fall ? Math.sin(t * 0.03 + k * 3) : 0, 0, p.air ? 0 : (k ? 1 : -1) * p.crouch * 0.22);
    }
  }
}
const tmp2 = new THREE.Vector3();
const tmp3 = new THREE.Vector3();
