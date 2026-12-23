import type { ClientMsg } from "./bindings/ClientMsg";
import type { ServerMsg } from "./bindings/ServerMsg";

const TOKEN = "lan-xuan-token";

export type NetStatus = "connecting" | "online" | "offline";

/** WebSocket có đồng bộ đồng hồ và tự vào lại phòng khi rớt mạng. */
export class Net {
  onMessage: (m: ServerMsg) => void = () => {};
  onStatus: (s: NetStatus) => void = () => {};
  /** Độ trễ khứ hồi gần nhất, ms. */
  rtt = 0;

  private ws?: WebSocket;
  private samples: { rtt: number; offset: number }[] = [];
  private offset = 0;
  private retry = 0;
  private pending: ClientMsg[] = [];

  constructor() {
    this.connect();
    setInterval(() => this.ping(), 2000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) this.ping();
    });
  }

  /** Đồng hồ máy chủ ước lượng, ms. */
  now(): number {
    return performance.now() + this.offset;
  }

  get hasToken(): boolean {
    return sessionStorage.getItem(TOKEN) !== null;
  }

  send(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
    // Chỉ giữ lại yêu cầu vào phòng; thao tác trong trận gửi trễ là vô nghĩa.
    else if (m.type === "create" || m.type === "join") this.pending = [m];
  }

  leave() {
    this.send({ type: "leave" });
    sessionStorage.removeItem(TOKEN);
  }

  private connect() {
    this.onStatus("connecting");
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.samples = [];
      this.onStatus("online");
      for (let i = 0; i < 4; i++) setTimeout(() => this.ping(), i * 120);
      const token = sessionStorage.getItem(TOKEN);
      if (token) this.send({ type: "resume", token });
      this.pending.splice(0).forEach((m) => this.send(m));
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data as string) as ServerMsg;
      if (m.type === "pong") return this.onPong(m.t, m.server);
      if (m.type === "welcome") sessionStorage.setItem(TOKEN, m.token);
      if (m.type === "error" && m.code === "expired") sessionStorage.removeItem(TOKEN);
      this.onMessage(m);
    };
    ws.onclose = () => {
      this.onStatus("offline");
      setTimeout(() => this.connect(), Math.min(500 * 2 ** this.retry++, 8000));
    };
  }

  private ping() {
    this.send({ type: "ping", t: performance.now() });
  }

  private onPong(t: number, server: number) {
    const now = performance.now();
    this.rtt = now - t;
    this.samples.push({ rtt: this.rtt, offset: server - (t + now) / 2 });
    if (this.samples.length > 10) this.samples.shift();
    // Mẫu có độ trễ thấp nhất cho ước lượng chính xác nhất.
    this.offset = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
  }
}
