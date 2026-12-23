/** Trống, chập chõa, pháo: tổng hợp hoàn toàn bằng WebAudio. */
export class Sound {
  muted = localStorage.getItem("lan-xuan-muted") === "1";
  private ctx?: AudioContext;
  private master?: GainNode;
  private noise?: AudioBuffer;
  private nextBeat = 0;

  /** Trình duyệt chỉ cho phát tiếng sau một thao tác của người dùng. */
  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.7;
      const limiter = this.ctx.createDynamicsCompressor();
      this.master.connect(limiter).connect(this.ctx.destination);
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  toggle(): boolean {
    this.muted = !this.muted;
    localStorage.setItem("lan-xuan-muted", this.muted ? "1" : "0");
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.7;
    return this.muted;
  }

  resetBeat() {
    this.nextBeat = -1;
  }

  /** Gọi mỗi khung hình: lên lịch trước các nhịp trống theo giờ trận `t` (ms). */
  drum(t: number, beatMs: number, hot: boolean) {
    if (!this.ctx) return;
    const half = beatMs / 2;
    if (this.nextBeat < 0 || this.nextBeat * half < t - 200) this.nextBeat = Math.ceil(t / half);
    while (this.nextBeat * half < t + 120) {
      const when = this.ctx.currentTime + (this.nextBeat * half - t) / 1000;
      const step = ((this.nextBeat % 8) + 8) % 8;
      if (step % 2 === 0) this.hit(when, step === 0 ? 92 : 112, step === 0 ? 0.95 : 0.7, 0.32);
      else if (hot || step === 5) this.hit(when, 190, 0.3, 0.09);
      if (step === 4 || (hot && step % 2 === 0)) this.burst(when, 6500, 0.14, 0.18);
      this.nextBeat++;
    }
  }

  jump() {
    this.play((t) => this.hit(t, 240, 0.25, 0.1));
  }
  land(sync: boolean) {
    this.play((t) => {
      this.hit(t, 150, 0.4, 0.1);
      if (sync) this.tone(t, 988, 0.12, 0.18);
    });
  }
  fall() {
    this.play((t) => this.tone(t, 300, 0.25, 0.5, 70));
  }
  lixi() {
    this.play((t) => [784, 988, 1319].forEach((f, i) => this.tone(t + i * 0.07, f, 0.14, 0.2)));
  }
  count(last: boolean) {
    this.play((t) => this.hit(t, last ? 110 : 170, 0.8, last ? 0.5 : 0.15));
  }
  firecracker() {
    this.play((t) => {
      for (let i = 0; i < 26; i++) {
        this.burst(t + i * 0.055 + Math.random() * 0.03, 900 + Math.random() * 2500, 0.3, 0.05);
      }
    });
  }

  private play(f: (t: number) => void) {
    if (this.ctx) f(this.ctx.currentTime);
  }

  private env(t: number, vol: number, len: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    g.connect(this.master!);
    return g;
  }

  private hit(t: number, freq: number, vol: number, len: number) {
    t = Math.max(t, this.ctx!.currentTime);
    const o = this.ctx!.createOscillator();
    o.frequency.setValueAtTime(freq * 1.7, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.05);
    o.connect(this.env(t, vol, len));
    o.start(t);
    o.stop(t + len);
    this.burst(t, 1800, vol * 0.25, 0.03);
  }

  private tone(t: number, freq: number, vol: number, len: number, to = freq) {
    const o = this.ctx!.createOscillator();
    o.type = "triangle";
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + len);
    o.connect(this.env(t, vol, len));
    o.start(t);
    o.stop(t + len);
  }

  private burst(t: number, freq: number, vol: number, len: number) {
    t = Math.max(t, this.ctx!.currentTime);
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise!;
    const f = this.ctx!.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = 0.8;
    s.connect(f).connect(this.env(t, vol, len));
    s.start(t, Math.random() * 0.8, len);
  }
}
