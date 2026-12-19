import { normalStatus, parseStatus, type ServiceStatus } from "./parse.js";

export class StatusSource {
  private current = normalStatus;
  private pending?: Promise<boolean>;

  constructor(private readonly url = "") {
    if (!url) return;
    const parsed = URL.parse(url);
    if (
      !parsed ||
      !/^https?:\/\/[^/?#]+/i.test(url) ||
      /^https?:\/\/[^/?#]*@/i.test(url) ||
      /[\s\\]/.test(url) ||
      (parsed.protocol !== "https:" &&
        !(
          parsed.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)
        ))
    ) {
      throw new Error("SERVICE_STATUS_URL requires HTTPS or local HTTP.");
    }
  }

  snapshot(): ServiceStatus {
    return this.current;
  }

  async start() {
    if (!this.url) return;
    if (!(await this.refresh())) await this.refresh();
  }

  poll() {
    if (!this.url) return;
    return setInterval(() => void this.refresh(), 10_000).unref();
  }

  async maintenanceFromApi(): Promise<ServiceStatus> {
    await this.refresh();
    return this.current.maintenance.stopped
      ? this.current
      : { version: 1, maintenance: { stopped: true, ends_at: null } };
  }

  private refresh(): Promise<boolean> {
    return (this.pending ??= this.load().finally(() => {
      this.pending = undefined;
    }));
  }

  private async load(): Promise<boolean> {
    if (!this.url) return false;
    try {
      const response = await fetch(this.url, {
        redirect: "manual",
        signal: AbortSignal.timeout(1500),
      });
      if (response.status !== 200) {
        await response.body?.cancel();
        if (response.status !== 404) return false;
        this.current = normalStatus;
        return true;
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (!response.body) return false;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 8192) return false;
        chunks.push(chunk);
      }
      const status = parseStatus(
        new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
          Buffer.concat(chunks),
        ),
      );
      if (!status) return false;
      this.current = status;
      return true;
    } catch {
      return false;
    }
  }
}
