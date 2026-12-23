import * as THREE from "three";
import { DIEP, HOE, HONG, LUC, SON } from "./dongho";

const MAX = 700;
const PETALS = 70;

interface Bit {
  p: THREE.Vector3;
  v: THREE.Vector3;
  life: number;
  max: number;
  size: number;
  gravity: number;
  spin: number;
}

/** Cánh hoa rơi, xác pháo và pháo hoa: chung một InstancedMesh. */
export class Fx {
  readonly mesh: THREE.InstancedMesh;
  private bits: Bit[] = [];
  private next = PETALS;
  private dummy = new THREE.Object3D();

  constructor(private calm: boolean) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.CircleGeometry(1, 6),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      MAX,
    );
    this.mesh.frustumCulled = false;
    for (let i = 0; i < MAX; i++) {
      this.bits.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, size: 0, gravity: 0, spin: 0 });
      this.mesh.setColorAt(i, new THREE.Color(i % 3 ? HONG : HOE));
    }
  }

  private spawn(color: number, p: THREE.Vector3, v: THREE.Vector3, life: number, size: number, gravity: number) {
    const i = this.next;
    this.next = this.next + 1 >= MAX ? PETALS : this.next + 1;
    const b = this.bits[i];
    b.p.copy(p);
    b.v.copy(v);
    b.life = b.max = life;
    b.size = size;
    b.gravity = gravity;
    b.spin = Math.random() * 6;
    this.mesh.setColorAt(i, new THREE.Color(color));
    this.mesh.instanceColor!.needsUpdate = true;
  }

  burst(at: THREE.Vector3, colors: number[], n: number, speed: number, life = 0.7, size = 0.07, gravity = 9) {
    if (this.calm) n = Math.ceil(n / 4);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(speed * (0.6 + Math.random() * 0.5));
      this.spawn(colors[i % colors.length], at, v, life * (0.7 + Math.random() * 0.6), size, gravity);
    }
  }

  firework(near: THREE.Vector3) {
    const at = near.clone().add(new THREE.Vector3((Math.random() - 0.5) * 26, 9 + Math.random() * 7, -14 - Math.random() * 12));
    const pick = [[SON, HOE], [DIEP, HONG], [LUC, DIEP], [SON, DIEP]][Math.floor(Math.random() * 4)];
    this.burst(at, pick, 80, 9, 1.4, 0.2, 5);
  }

  update(dt: number, focus: THREE.Vector3) {
    for (let i = 0; i < MAX; i++) {
      const b = this.bits[i];
      if (i < PETALS) {
        if (b.p.y <= 0 || Math.abs(b.p.z - focus.z) > 26) {
          b.p.set(focus.x + (Math.random() - 0.5) * 26, b.life ? 9 + Math.random() * 3 : Math.random() * 11, focus.z + 6 - Math.random() * 26);
          b.v.set(0.5 + Math.random() * 0.5, -0.8 - Math.random() * 0.6, 0.2);
          b.life = b.max = 1;
          b.size = this.calm && i % 4 ? 0 : 0.07 + Math.random() * 0.05;
          b.spin = Math.random() * 6;
        }
      } else if (b.life > 0) {
        b.life = Math.max(0, b.life - dt);
        b.v.y -= b.gravity * dt;
        b.v.multiplyScalar(1 - 1.4 * dt);
      }
      b.p.addScaledVector(b.v, dt);
      b.spin += dt * 3;
      this.dummy.position.copy(b.p);
      this.dummy.rotation.set(b.spin, b.spin * 0.7, 0);
      const s = i < PETALS ? 1 : Math.min(1, (b.life / b.max) * 2);
      this.dummy.scale.set(b.size * s, b.size * s * 1.4, 1);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
