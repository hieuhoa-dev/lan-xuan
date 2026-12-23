const SWIPE_PX = 28;

/**
 * Giữ / thả từ bàn phím hoặc chạm vào bất kỳ đâu trên màn chơi.
 * Khi đang giữ, vuốt ngang (hoặc bấm A/D) để đổi hướng.
 */
export class Input {
  enabled = false;
  onPress: () => void = () => {};
  /** `ago`: sự kiện đã xảy ra bao lâu trước khi trang kịp xử lý. */
  onRelease: (holdMs: number, ago: number) => void = () => {};
  onDir: (dir: -1 | 0 | 1) => void = () => {};

  private since: number | null = null;
  private pointer: { id: number; x: number } | null = null;

  constructor(surface: HTMLElement) {
    addEventListener("keydown", (e) => {
      if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) this.press(e.timeStamp);
      } else if (e.code === "KeyA" || e.code === "ArrowLeft") this.onDir(-1);
      else if (e.code === "KeyD" || e.code === "ArrowRight") this.onDir(1);
      else if (e.code === "KeyW" || e.code === "ArrowUp") this.onDir(0);
    });
    addEventListener("keyup", (e) => {
      if (e.code === "Space") this.release(e.timeStamp);
    });
    surface.addEventListener("pointerdown", (e) => {
      if (!this.enabled || this.pointer || e.button !== 0) return;
      e.preventDefault();
      surface.setPointerCapture(e.pointerId);
      this.pointer = { id: e.pointerId, x: e.clientX };
      this.press(e.timeStamp);
    });
    surface.addEventListener("pointermove", (e) => {
      if (this.pointer?.id !== e.pointerId) return;
      const dx = e.clientX - this.pointer.x;
      if (Math.abs(dx) > SWIPE_PX) this.onDir(dx < 0 ? -1 : 1);
    });
    const up = (e: PointerEvent) => {
      if (this.pointer?.id !== e.pointerId) return;
      this.pointer = null;
      this.release(e.timeStamp);
    };
    surface.addEventListener("pointerup", up);
    surface.addEventListener("pointercancel", up);
    surface.addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("blur", (e) => this.release(e.timeStamp));
  }

  /** Đã giữ bao lâu, hoặc null nếu không giữ. */
  held(): number | null {
    return this.since === null ? null : performance.now() - this.since;
  }

  // Dùng mốc của sự kiện thay vì lúc xử lý, để máy yếu vẽ chậm không làm lệch lực và nhịp.
  private press(at: number) {
    if (this.since !== null) return;
    this.since = at;
    this.onPress();
  }

  private release(at: number) {
    if (this.since === null) return;
    const hold = at - this.since;
    this.since = null;
    if (this.enabled) this.onRelease(hold, performance.now() - at);
  }
}
