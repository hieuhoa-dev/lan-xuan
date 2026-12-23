import * as THREE from "three";
import type { Lion } from "../bindings/Lion";
import type { Track } from "../bindings/Track";
import { DAT, DIEP, HOE, LUC, Shape, SON, Stamp } from "./dongho";

export const TRACK_GAP = 7;

/** Tọa độ mặt cọc; `lane` có thể trỏ ra chỗ trống. Hướng đua là -z. */
export function poleTop(track: Track, row: number, lane: number, out: THREE.Vector3, fallbackY = 1.6): THREE.Vector3 {
  const poles = track.rows[Math.min(row, track.rows.length - 1)];
  const p = poles[lane];
  if (p) return out.set(p.x, p.y, -p.z);
  const any = poles.find((q) => q !== null)!;
  return out.set((lane - 1) * 1.8, fallbackY, -any.z);
}

export function trackLength(track: Track): number {
  return track.rows.at(-1)!.find((p) => p !== null)!.z;
}

export class TrackView {
  readonly group = new THREE.Group();
  private envelopes?: Stamp;
  private spots: { lion: number; row: number; lane: number; x: number; y: number; z: number }[] = [];
  private bundles: THREE.Group[] = [];
  private rings: THREE.Mesh[] = [];
  private finishY: number;

  constructor(private track: Track, lions: number, slotX: (i: number) => number, withLoc: boolean) {
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 10);
    const poles = track.rows.flatMap((r, row) => r.flatMap((p, lane) => (p ? [{ p, row, lane }] : [])));
    const stem = new Shape()
      .add(cyl, SON, { at: [0, 0.5, 0], scale: [0.62, 1, 0.62], ink: 0.05 })
      .add(cyl, HOE, { at: [0, 0.62, 0], scale: [0.68, 0.05, 0.68], ink: 0 })
      .add(cyl, HOE, { at: [0, 0.3, 0], scale: [0.68, 0.05, 0.68], ink: 0 })
      .instanced(poles.length * lions);
    const cap = new Shape()
      .add(cyl, DIEP, { at: [0, -0.05, 0], scale: [1, 0.1, 1], ink: 0.07 })
      .add(cyl, DAT, { at: [0, -0.14, 0], scale: [0.86, 0.1, 0.86], ink: 0.05 })
      .instanced(poles.length * lions);
    let i = 0;
    for (let l = 0; l < lions; l++) {
      for (const { p, row, lane } of poles) {
        const r = p.tolerance < 0.115 || p.lixi ? 0.36 : 0.48;
        stem.put(i, slotX(l) + p.x, 0, -p.z, [r, p.y - 0.12, r]);
        cap.put(i, slotX(l) + p.x, p.y, -p.z, [r, 1, r]);
        i++;
        if (p.lixi) this.spots.push({ lion: l, row, lane, x: slotX(l) + p.x, y: p.y, z: -p.z });
      }
    }
    this.group.add(stem.fixed(), cap.fixed());

    if (this.spots.length) {
      const box = new THREE.BoxGeometry(1, 1, 1);
      this.envelopes = new Shape()
        .add(box, SON, { scale: [0.36, 0.52, 0.05], ink: 0.03 })
        .add(box, HOE, { at: [0, 0.18, 0], scale: [0.37, 0.05, 0.07], ink: 0 })
        .add(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 10), HOE, { at: [0, -0.04, 0], rot: [Math.PI / 2, 0, 0], ink: 0.012 })
        .instanced(this.spots.length);
      this.group.add(this.envelopes);
    }

    const end = poleTop(track, track.rows.length - 1, 1, new THREE.Vector3());
    this.finishY = end.y;
    if (withLoc) {
      for (let l = 0; l < lions; l++) this.addGate(slotX(l), end);
    }

    for (let k = 0; k < 3; k++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.56, 0.74, 28).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: LUC, transparent: true, depthWrite: false, depthTest: false }),
      );
      ring.renderOrder = 5;
      ring.visible = false;
      this.rings.push(ring);
      this.group.add(ring);
    }
  }

  private addGate(x: number, end: THREE.Vector3) {
    const top = end.y + 4.3;
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 8);
    const s = new Shape();
    // Cần treo một bên, để cột không che lân khỏi máy quay bên phải.
    s.add(cyl, LUC, { at: [-2.1, top / 2, 0], scale: [0.13, top, 0.13] });
    s.add(new THREE.SphereGeometry(0.24, 10, 8), HOE, { at: [-2.1, top + 0.15, 0] });
    s.add(cyl, LUC, { at: [-0.9, top, 0], rot: [0, 0, Math.PI / 2], scale: [0.1, 2.5, 0.1] });
    s.add(cyl, LUC, { at: [-1.6, top - 0.5, 0], rot: [0, 0, -Math.PI / 4], scale: [0.07, 1.4, 0.07] });
    const gate = s.mesh();
    gate.position.set(x, 0, end.z - 0.95);
    this.group.add(gate);

    // Chùm lộc: bẹ cải xanh buộc phong bao đỏ.
    const loc = new Shape();
    const ball = new THREE.SphereGeometry(1, 10, 8);
    loc.add(cyl, DAT, { at: [0, -0.55, 0], scale: [0.025, 1.1, 0.025], ink: 0 });
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      loc.add(ball, k % 2 ? LUC : 0x7fa83a, {
        at: [Math.cos(a) * 0.2, -1.25, Math.sin(a) * 0.2],
        rot: [Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4],
        scale: [0.17, 0.32, 0.17],
      });
    }
    loc.add(new THREE.BoxGeometry(0.26, 0.42, 0.05), SON, { at: [0, -1.62, 0] });
    const bundle = loc.mesh();
    bundle.position.set(x, top, end.z - 0.95);
    this.bundles.push(bundle);
    this.group.add(bundle);
  }

  update(t: number, lions: Lion[], swing: number, targets: { row: number; lane: number; on: boolean }[]) {
    this.spots.forEach((s, i) => {
      const lion = lions[s.lion];
      const taken = !lion || lion.lixi.includes(s.row) || lion.head.row > s.row;
      this.envelopes!.put(i, s.x, s.y + 0.55 + Math.sin(t * 0.004 + s.row) * 0.07, s.z, taken ? 0 : 1, Math.sin(t * 0.002 + s.row) * 0.7);
    });
    this.bundles.forEach((b, i) => {
      b.visible = lions[i]?.phase !== "finished";
      b.rotation.z = swing * 0.55;
    });
    this.rings.forEach((ring, k) => {
      const target = targets[k];
      ring.visible = !!target;
      if (!target) return;
      poleTop(this.track, target.row, target.lane, ring.position, this.finishY);
      ring.position.y += 0.04;
      const m = ring.material as THREE.MeshBasicMaterial;
      m.color.set(target.on ? LUC : DIEP);
      m.opacity = target.on ? 1 : 0.75;
      ring.scale.setScalar(target.on ? 1 + Math.sin(t * 0.012) * 0.07 : 0.85);
    });
  }
}
