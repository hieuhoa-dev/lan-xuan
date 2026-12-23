import * as THREE from "three";
import { CHAM, DAT, DIEP, HOE, HONG, INK, LUC, Shape, SON } from "./dongho";

const box = new THREE.BoxGeometry(1, 1, 1);
const cyl = new THREE.CylinderGeometry(1, 1, 1, 8);
const cone = new THREE.ConeGeometry(1, 1, 10);
const ball = new THREE.SphereGeometry(1, 8, 5);

function rand(i: number): number {
  const x = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Mái ngói cong hai đầu. */
function roof(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-3.1, 0.35);
  s.quadraticCurveTo(-2.2, 0.05, -2, 0);
  s.lineTo(2, 0);
  s.quadraticCurveTo(2.2, 0.05, 3.1, 0.35);
  s.quadraticCurveTo(1.4, 0.7, 0.9, 1.7);
  s.lineTo(-0.9, 1.7);
  s.quadraticCurveTo(-1.4, 0.7, -3.1, 0.35);
  return new THREE.ExtrudeGeometry(s, { depth: 3.6, bevelEnabled: false }).translate(0, 0, -1.8);
}

function house(): Shape {
  const s = new Shape();
  s.add(box, DIEP, { at: [0, 1.2, 0], scale: [4, 2.4, 3], ink: 0.05 });
  s.add(roof(), DAT, { at: [0, 2.35, 0], ink: 0.06 });
  s.add(box, DAT, { at: [0, 4.08, 0], scale: [2.1, 0.16, 3.7] });
  s.add(box, SON, { at: [0, 0.95, 1.5], scale: [1.1, 1.9, 0.1] });
  // Câu đối hai bên cửa.
  for (const x of [-0.95, 0.95]) s.add(box, SON, { at: [x, 1.2, 1.52], scale: [0.3, 1.5, 0.06], ink: 0.02 });
  for (const x of [-1.55, 1.55]) s.add(box, LUC, { at: [x, 1.25, 1.5], scale: [0.55, 0.9, 0.08] });
  return s;
}

function blossom(petal: number): Shape {
  const s = new Shape();
  s.add(cyl, DAT, { at: [0, 0.8, 0], scale: [0.11, 1.6, 0.11] });
  for (let k = 0; k < 5; k++) {
    const a = k * 1.3;
    s.add(cyl, DAT, { at: [Math.cos(a) * 0.35, 1.6 + k * 0.16, Math.sin(a) * 0.35], rot: [Math.sin(a) * 0.8, 0, -Math.cos(a) * 0.8], scale: [0.05, 1, 0.05], ink: 0.015 });
  }
  for (let k = 0; k < 13; k++) {
    const a = k * 2.4;
    const r = 0.35 + 0.65 * rand(k);
    s.add(ball, k % 4 === 3 ? 0x86ad45 : petal, { at: [Math.cos(a) * r, 1.8 + rand(k + 40) * 1.1, Math.sin(a) * r], scale: 0.2 + 0.13 * rand(k + 9), ink: 0.03 });
  }
  s.add(cyl, CHAM, { at: [0, 0.2, 0], scale: [0.42, 0.45, 0.42] });
  return s;
}

function person(hat: boolean): Shape {
  const s = new Shape();
  // Áo dài phẳng, màu do instance quyết định nên để trắng.
  s.add(cone, 0xffffff, { at: [0, 0.62, 0], scale: [0.36, 1.24, 0.28], ink: 0.03 });
  for (const x of [-1, 1]) s.add(cyl, 0xffffff, { at: [x * 0.24, 1.08, 0.05], rot: [0, 0, x * 2.5], scale: [0.065, 0.55, 0.065] });
  s.add(ball, 0xffe3bd, { at: [0, 1.36, 0], scale: 0.2, ink: 0.025 });
  if (hat) s.add(cone, 0xfff3cf, { at: [0, 1.6, 0], scale: [0.4, 0.26, 0.4], ink: 0.025 });
  else s.add(ball, INK, { at: [0, 1.44, -0.04], scale: [0.21, 0.17, 0.2], ink: 0 });
  return s;
}

function lantern(): Shape {
  return new Shape()
    .add(ball, SON, { scale: [0.36, 0.3, 0.36], ink: 0.03 })
    .add(cyl, HOE, { at: [0, 0.29, 0], scale: [0.17, 0.08, 0.17] })
    .add(cyl, HOE, { at: [0, -0.29, 0], scale: [0.17, 0.08, 0.17] })
    .add(cyl, HOE, { at: [0, -0.55, 0], scale: [0.045, 0.42, 0.045], ink: 0.012 });
}

/** Cờ ngũ sắc hình vuông lồng nhau. */
function flag(): Shape {
  const s = new Shape();
  s.add(cyl, DAT, { at: [0, 2.6, 0], scale: [0.06, 5.2, 0.06] });
  [LUC, SON, DIEP, CHAM, HOE].forEach((c, k) => {
    const w = 1.7 - k * 0.32;
    s.add(box, c, { at: [0.95, 4.3, 0], scale: [w, w, 0.03 + k * 0.025], ink: k ? 0.008 : 0.03 });
  });
  return s;
}

export class Village {
  readonly group = new THREE.Group();
  /** Phông xa đi theo máy quay. */
  readonly far = new THREE.Group();
  private folk: { stamp: ReturnType<Shape["instanced"]>; coat: number; x: number; z: number; s: number; ry: number }[] = [];

  constructor(length: number, left: number, right: number) {
    const flat = (color: number, w: number, d: number, x: number, z: number, y: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color }));
      m.position.set(x, y, z);
      return m;
    };
    const mid = -length / 2;
    this.group.add(flat(0x9fb557, 500, length + 400, 0, mid, -0.03));
    this.group.add(flat(0xe9bf74, right - left, length + 26, (left + right) / 2, mid, 0));
    for (const x of [left, right]) this.group.add(flat(INK, 0.14, length + 26, x, mid, 0.01));

    const span = length + 24;
    const houses = Math.ceil(span / 7.5);
    const home = house().instanced(houses * 2);
    for (let i = 0; i < houses; i++) {
      const z = 10 - i * 7.5;
      home.put(i, left - 7.5 - rand(i) * 2, 0, z, 1 + rand(i + 5) * 0.25, Math.PI / 2 - 0.15 + rand(i + 3) * 0.3);
      home.put(houses + i, right + 9 + rand(i + 70) * 2, 0, z - 3, 1 + rand(i + 75) * 0.25, -Math.PI / 2 - 0.15 + rand(i + 73) * 0.3);
    }
    this.group.add(home.fixed(22));

    const trees = Math.ceil(span / 5);
    [HONG, HOE].forEach((petal, k) => {
      const tree = blossom(petal).instanced(trees);
      for (let i = 0; i < trees; i++) {
        const onLeft = (i + k) % 2 === 0;
        tree.put(i, onLeft ? left - 3.4 - rand(i + k * 30) : right + 4.5 + rand(i + k * 30), 0, 9 - i * 5 - k * 2, 1 + rand(i + k * 9) * 0.4, rand(i) * 6);
      }
      this.group.add(tree.fixed());
    });

    const count = Math.min(110, Math.ceil(span * 0.95));
    const coats = [SON, HOE, LUC, CHAM, HONG, DIEP];
    [true, false].forEach((hat, k) => {
      const stamp = person(hat).instanced(count);
      for (let i = 0; i < count; i++) {
        const n = i + k * 200;
        const onLeft = rand(n) < 0.6;
        const spot = { stamp, coat: coats[n % coats.length], x: onLeft ? left - 0.7 - rand(n + 1) * 1.7 : right + 0.8 + rand(n + 1) * 1.8, z: 8 - rand(n + 2) * span, s: 0.8 + rand(n + 3) * 0.35, ry: onLeft ? 1.5 : -1.5 };
        this.folk.push(spot);
      }
      this.group.add(stamp);
    });

    const flags = Math.ceil(span / 13);
    const banner = flag().instanced(flags);
    for (let i = 0; i < flags; i++) banner.put(i, left - 2.6, 0, 4 - i * 13);
    this.group.add(banner.fixed(26));

    // Dây đèn lồng vắt ngang đường, đủ cao để không che lân.
    const ropes = Math.ceil(span / 16);
    const per = 9;
    const lamps = lantern().instanced(ropes * per);
    const rope: number[] = [];
    for (let r = 0; r < ropes; r++) {
      const z = -8 - r * 16;
      for (let k = 0; k < per; k++) {
        const u = k / (per - 1);
        const sag = (v: number) => 9.6 - Math.sin(v * Math.PI) * 1.5;
        const x = left - 1 + (right - left + 2) * u;
        lamps.put(r * per + k, x, sag(u) - 0.45, z);
        if (k) rope.push(left - 1 + (right - left + 2) * ((k - 1) / (per - 1)), sag((k - 1) / (per - 1)), z, x, sag(u), z);
      }
    }
    const lines = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(rope, 3)),
      new THREE.LineBasicMaterial({ color: INK }),
    );
    this.group.add(lamps.fixed(16), lines);
    this.buildFar();
    this.update(0, 0, 0);
  }

  private buildFar() {
    const card = (shape: THREE.Shape, color: number, x: number, y: number, z: number, line = 1.012) => {
      const g = new THREE.ShapeGeometry(shape, 24);
      const ink = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: INK, fog: false }));
      ink.scale.setScalar(line);
      ink.position.set(x + 0.25, y - 0.1, z - 0.3);
      const fill = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, fog: false }));
      fill.position.set(x, y, z);
      this.far.add(ink, fill);
    };
    const disc = new THREE.Shape().absarc(0, 0, 9, 0, Math.PI * 2, false);
    card(disc, SON, -22, 26, -140, 1.05);
    const hill = (w: number, h: number) => {
      const s = new THREE.Shape().moveTo(-w, -8);
      s.quadraticCurveTo(-w * 0.45, h * 1.5, 0, h * 0.75);
      s.quadraticCurveTo(w * 0.5, h * 1.3, w, -8);
      return s;
    };
    card(hill(75, 17), 0x6d9a5b, -62, 0, -128);
    card(hill(70, 13), LUC, 55, 0, -122);
    card(hill(52, 9), 0x8db04e, -5, 0, -116);
    const cloud = (k: number) => {
      const s = new THREE.Shape().moveTo(-6 * k, 0);
      s.absarc(-3.4 * k, 0.6 * k, 1.9 * k, Math.PI, 0.6, true);
      s.absarc(0, 1.5 * k, 2.4 * k, 2.6, 0.3, true);
      s.absarc(3.6 * k, 0.6 * k, 1.8 * k, 2.2, 0, true);
      s.lineTo(6 * k, 0);
      return s;
    };
    card(cloud(1.5), DIEP, 24, 33, -135, 1.05);
    card(cloud(1), DIEP, -52, 38, -135, 1.05);
    card(cloud(0.9), DIEP, 58, 25, -135, 1.05);
  }

  /** Khán giả nhún theo nhịp trống. */
  update(t: number, cheer: number, focusZ: number) {
    const drawn = new Map(this.folk.map((f) => [f.stamp, 0]));
    for (const [n, f] of this.folk.entries()) {
      // Người ở xa quá thì đã chìm trong sương màu nền.
      if (Math.abs(f.z - focusZ + 14) > 34) continue;
      const i = drawn.get(f.stamp)!;
      drawn.set(f.stamp, i + 1);
      f.stamp.tint(i, f.coat);
      const hop = Math.abs(Math.sin(t * 0.0052 + n)) * (0.05 + cheer * 0.35);
      f.stamp.put(i, f.x, hop, f.z, f.s, f.ry);
    }
    drawn.forEach((n, stamp) => stamp.limit(n));
  }
}
