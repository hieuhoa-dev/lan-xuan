import * as THREE from "three";

/** Màu tranh Đông Hồ: son, hoa hòe, lá chàm, than tre, giấy điệp. */
export const INK = 0x1f1813;
export const SON = 0xcf3520;
export const HOE = 0xf0ad1e;
export const LUC = 0x2c7a55;
export const CHAM = 0x2f5d8a;
export const DIEP = 0xfbeccb;
export const HONG = 0xef8f86;
export const DAT = 0x9c5a2c;
export const SKY = 0xf4c552;

export const TEAMS = [
  { name: "Lân Son", main: SON, trim: HOE },
  { name: "Lân Hòe", main: HOE, trim: SON },
  { name: "Lân Lục", main: LUC, trim: HOE },
  { name: "Lân Chàm", main: CHAM, trim: HONG },
];

const tones = new THREE.DataTexture(new Uint8Array([165, 255]), 2, 1, THREE.RedFormat);
tones.minFilter = tones.magFilter = THREE.NearestFilter;
tones.needsUpdate = true;

/** Màu phẳng hai sắc độ, lấm tấm như in trên giấy dó. */
function printed(side: THREE.Side): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: tones, side });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <dithering_fragment>",
      `#include <dithering_fragment>
      vec2 cell = mod(floor(gl_FragCoord.xy / 2.0), 289.0);
      float grain = fract(52.9829189 * fract(dot(cell, vec2(0.06711056, 0.00583715))));
      gl_FragColor.rgb *= 0.95 + 0.07 * grain;`,
    );
  };
  return m;
}

export const fillMaterial = printed(THREE.FrontSide);
export const clothMaterial = printed(THREE.DoubleSide);

/** Nét than: mặt sau phồng ra, lệch nhẹ như bản khắc in không khít. */
export const inkMaterial = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
inkMaterial.onBeforeCompile = (s) => {
  s.vertexShader = s.vertexShader
    .replace("#include <common>", "#include <common>\nattribute vec3 smoothNormal;\nattribute float ink;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed += smoothNormal * ink;")
    .replace(
      "#include <project_vertex>",
      "#include <project_vertex>\ngl_Position.xy += vec2(0.0016, -0.0022) * min(gl_Position.w, 14.0);",
    );
};

export interface Place {
  at?: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number] | number;
  ink?: number;
}

/** Gộp nhiều khối màu thành một geometry: mỗi vật chỉ tốn hai lệnh vẽ (màu + nét). */
export class Shape {
  private pos: number[] = [];
  private nor: number[] = [];
  private smooth: number[] = [];
  private col: number[] = [];
  private ink: number[] = [];

  add(geo: THREE.BufferGeometry, color: number, p: Place = {}): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const s = p.scale ?? 1;
    const scale = typeof s === "number" ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s);
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(...(p.at ?? [0, 0, 0])),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot ?? [0, 0, 0]))),
        scale,
      ),
    );
    const pos = g.getAttribute("position");
    const nor = g.getAttribute("normal");
    const sums = new Map<string, THREE.Vector3>();
    const key = (i: number) =>
      `${Math.round(pos.getX(i) * 500)},${Math.round(pos.getY(i) * 500)},${Math.round(pos.getZ(i) * 500)}`;
    for (let i = 0; i < pos.count; i++) {
      const k = key(i);
      const v = sums.get(k) ?? new THREE.Vector3();
      sums.set(k, v.add(new THREE.Vector3().fromBufferAttribute(nor, i)));
    }
    sums.forEach((v) => v.normalize());
    const c = new THREE.Color(color);
    for (let i = 0; i < pos.count; i++) {
      const n = sums.get(key(i))!;
      this.pos.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      this.nor.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      this.smooth.push(n.x, n.y, n.z);
      this.col.push(c.r, c.g, c.b);
      this.ink.push(p.ink ?? 0.025);
    }
    return this;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const set = (name: string, data: number[], n: number) =>
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(data), n));
    set("position", this.pos, 3);
    set("normal", this.nor, 3);
    set("smoothNormal", this.smooth, 3);
    set("color", this.col, 3);
    set("ink", this.ink, 1);
    return g;
  }

  /** Bản cho nét viền: bỏ các khối không có viền. */
  outline(): THREE.BufferGeometry {
    const s = new Shape();
    this.ink.forEach((w, i) => {
      if (w === 0) return;
      s.pos.push(...this.pos.slice(i * 3, i * 3 + 3));
      s.nor.push(...this.nor.slice(i * 3, i * 3 + 3));
      s.smooth.push(...this.smooth.slice(i * 3, i * 3 + 3));
      s.col.push(0, 0, 0);
      s.ink.push(w);
    });
    return s.geometry();
  }

  mesh(): THREE.Group {
    return new THREE.Group().add(new THREE.Mesh(this.geometry(), fillMaterial), new THREE.Mesh(this.outline(), inkMaterial));
  }

  instanced(count: number): Stamp {
    return new Stamp(this.geometry(), this.outline(), count);
  }
}

/** Một hình khắc đóng nhiều lần. */
export class Stamp extends THREE.Group {
  private fill: THREE.InstancedMesh;
  private line: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();

  constructor(geo: THREE.BufferGeometry, line: THREE.BufferGeometry, readonly count: number) {
    super();
    this.fill = new THREE.InstancedMesh(geo, fillMaterial, count);
    this.line = new THREE.InstancedMesh(line, inkMaterial, count);
    this.line.instanceMatrix = this.fill.instanceMatrix;
    this.fill.frustumCulled = this.line.frustumCulled = false;
    this.add(this.fill, this.line);
  }

  put(i: number, x: number, y: number, z: number, scale: [number, number, number] | number = 1, ry = 0, rz = 0) {
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(0, ry, rz);
    if (typeof scale === "number") this.dummy.scale.setScalar(scale);
    else this.dummy.scale.set(...scale);
    this.dummy.updateMatrix();
    this.fill.setMatrixAt(i, this.dummy.matrix);
    this.fill.instanceMatrix.needsUpdate = true;
  }

  tint(i: number, color: number) {
    this.fill.setColorAt(i, new THREE.Color(color));
    this.fill.instanceColor!.needsUpdate = true;
  }

  /** Chỉ vẽ `n` bản đầu tiên. */
  limit(n: number) {
    this.fill.count = this.line.count = n;
  }

  /** Vật đứng yên: chia thành từng khúc dọc đường để bỏ qua khúc ngoài khung hình. */
  fixed(size = 14): THREE.Group {
    const chunks = new Map<number, number[]>();
    const m = new THREE.Matrix4();
    for (let i = 0; i < this.count; i++) {
      this.fill.getMatrixAt(i, m);
      const k = Math.floor(m.elements[14] / size);
      chunks.set(k, [...(chunks.get(k) ?? []), i]);
    }
    const out = new THREE.Group();
    for (const ids of chunks.values()) {
      for (const layer of [this.fill, this.line]) {
        const mesh = new THREE.InstancedMesh(layer.geometry, layer.material, ids.length);
        ids.forEach((id, n) => {
          this.fill.getMatrixAt(id, m);
          mesh.setMatrixAt(n, m);
        });
        mesh.computeBoundingSphere();
        out.add(mesh);
      }
    }
    this.fill.dispose();
    this.line.dispose();
    return out;
  }
}

export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
    if (o instanceof THREE.InstancedMesh) o.dispose();
  });
}
