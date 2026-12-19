type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAt?: string;

  constructor(
    message: string,
    status: number,
    code = "api_error",
    retryAt?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryAt = retryAt;
  }
}

export function isMaintenance(error?: { status?: number; code?: string }) {
  return error?.status === 503 && error.code === "maintenance";
}

function requireHttps(url: string): void {
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" &&
    parsed.hostname !== "localhost" &&
    parsed.hostname !== "127.0.0.1" &&
    parsed.hostname !== "::1" &&
    parsed.hostname !== "[::1]"
  ) {
    throw new Error(
      `Refusing to send access token over plain HTTP to non-local host: ${url}`,
    );
  }
}

// 絶対 URL は apiUrl と同一オリジンのみ許可（SSRF / トークン漏洩防止）。
function resolveEndpointUrl(apiUrl: string, endpoint: string): string {
  if (!/^https?:\/\//i.test(endpoint)) {
    return `${apiUrl}${endpoint}`;
  }

  const apiOrigin = new URL(apiUrl).origin;
  const endpointOrigin = new URL(endpoint).origin;
  if (endpointOrigin !== apiOrigin) {
    throw new Error(`Refusing to send request to untrusted host: ${endpoint}`);
  }

  return endpoint;
}

interface ApiConfig {
  apiUrl: string;
  accessToken?: string;
}

const RFC3339 =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(\.\d+)?([Zz]|[+-](\d{2}):(\d{2}))$/;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = "(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)";
const TIME = "(\\d{2}):(\\d{2}):(\\d{2})";
const IMF_FIXDATE = new RegExp(
  `^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), (\\d{2}) ${MONTH} (\\d{4}) ${TIME} GMT$`,
);
const RFC850_DATE = new RegExp(
  `^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\\d{2})-${MONTH}-(\\d{2}) ${TIME} GMT$`,
);
const ASCTIME_DATE = new RegExp(
  `^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ${MONTH} ([ \\d]\\d) ${TIME} (\\d{4})$`,
);
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const MIN_TIME = new Date(0).setUTCFullYear(0, 0, 1);
const MAX_TIME = new Date(0).setUTCFullYear(9999, 11, 31) + 86_399_999;

// うるう秒（秒の 60）は受けない。
function utcTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  weekday?: string,
): number | undefined {
  if (hour > 23 || minute > 59 || second > 59) return undefined;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    (weekday !== undefined && DAYS[date.getUTCDay()] !== weekday.slice(0, 3))
  ) {
    return undefined;
  }
  return date.setUTCHours(hour, minute, second);
}

function rfc3339Time(value: string): number | undefined {
  const m = RFC3339.exec(value);
  if (!m) return undefined;
  if (m[9] && (Number(m[9]) > 23 || Number(m[10]) > 59)) return undefined;
  const local = utcTime(
    Number(m[1]),
    Number(m[2]),
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6]),
  );
  if (local === undefined || !m[9]) return local;
  const offset = (Number(m[9]) * 60 + Number(m[10])) * 60_000;
  return m[8].startsWith("-") ? local + offset : local - offset;
}

// RFC 9110 §5.6.7: rfc850-date の 2 桁の年は、時刻が 50 年より先に見えたら 1 世紀前と読む。
function rfc850Year(
  twoDigits: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  now: number,
): number {
  const current = new Date(now);
  const year =
    current.getUTCFullYear() - (current.getUTCFullYear() % 100) + twoDigits;
  const stamp = [year, month, day, hour, minute, second, 0];
  const limit = [
    current.getUTCFullYear() + 50,
    current.getUTCMonth() + 1,
    current.getUTCDate(),
    current.getUTCHours(),
    current.getUTCMinutes(),
    current.getUTCSeconds(),
    current.getUTCMilliseconds(),
  ];
  const i = stamp.findIndex((v, k) => v !== limit[k]);
  return i >= 0 && stamp[i] > limit[i] ? year - 100 : year;
}

function parseRetryAfter(value: string, now: number): number | undefined {
  if (/^\d+$/.test(value)) return now + Number(value) * 1000;
  let m = IMF_FIXDATE.exec(value);
  if (m) {
    return utcTime(
      Number(m[4]),
      MONTHS.indexOf(m[3]) + 1,
      Number(m[2]),
      Number(m[5]),
      Number(m[6]),
      Number(m[7]),
      m[1],
    );
  }
  m = RFC850_DATE.exec(value);
  if (m) {
    const [month, day, hour, minute, second] = [
      MONTHS.indexOf(m[3]) + 1,
      Number(m[2]),
      Number(m[5]),
      Number(m[6]),
      Number(m[7]),
    ];
    return utcTime(
      rfc850Year(Number(m[4]), month, day, hour, minute, second, now),
      month,
      day,
      hour,
      minute,
      second,
      m[1],
    );
  }
  m = ASCTIME_DATE.exec(value);
  if (m) {
    return utcTime(
      Number(m[7]),
      MONTHS.indexOf(m[2]) + 1,
      Number(m[3].trim()),
      Number(m[4]),
      Number(m[5]),
      Number(m[6]),
      m[1],
    );
  }
  return undefined;
}

function inRange(time: number | undefined): time is number {
  return time !== undefined && time >= MIN_TIME && time <= MAX_TIME;
}

// retryAtFrom は 429 の次に送れる時刻（RFC 3339）。本文の retry_at（RFC 3339 のみ）を優先し、無ければ Retry-After
// （RFC 9110 の delay-seconds か HTTP-date）から求める。UTC で 0000〜9999 年に収まらない値は undefined（429 の誤りそのものは落とさない）。
function retryAtFrom(
  bodyRetryAt: string | undefined,
  retryAfter: string | null,
  now: number,
): string | undefined {
  if (bodyRetryAt && inRange(rfc3339Time(bodyRetryAt))) {
    return bodyRetryAt;
  }
  if (!retryAfter) return undefined;
  // 前後の OWS は SP と HTAB だけ（RFC 9110 §5.6.3）。
  const time = parseRetryAfter(retryAfter.replace(/^[ \t]+|[ \t]+$/g, ""), now);
  return inRange(time) ? new Date(time).toISOString() : undefined;
}

function parseErrorBody(
  text: string,
  status: number,
): { code: string; message: string; retryAt?: string } {
  const fallback = {
    code: `http_${status}`,
    message: `HTTP error! status: ${status}`,
  };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return text ? { code: fallback.code, message: text } : fallback;
  }
  if (typeof data !== "object" || data === null) return fallback;
  const record = data as Record<string, unknown>;
  const nested =
    typeof record.error === "object" && record.error !== null
      ? (record.error as Record<string, unknown>)
      : record;
  const code = typeof nested.code === "string" ? nested.code : fallback.code;
  const message =
    typeof nested.message === "string"
      ? nested.message
      : typeof record.error === "string"
        ? record.error
        : fallback.message;
  const retryAt =
    typeof record.retry_at === "string" ? record.retry_at : undefined;
  return { code, message, ...(retryAt ? { retryAt } : {}) };
}

export async function apiRequest<T = unknown>(
  config: ApiConfig,
  endpoint: string,
  method: HttpMethod,
  body?: unknown,
): Promise<T> {
  const accessToken = config.accessToken;

  if (!accessToken) {
    throw new Error(
      "Deemus authentication is not configured for this MCP request.",
    );
  }

  const url = resolveEndpointUrl(config.apiUrl, endpoint);
  requireHttps(url);

  const hasBody = body !== undefined && method !== "GET" && method !== "DELETE";
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(hasBody ? { "Content-Type": "application/json" } : {}),
    },
    ...(hasBody ? { body: JSON.stringify(body) } : {}),
  });

  if (!response.ok) {
    const { code, message, retryAt } = parseErrorBody(
      await response.text(),
      response.status,
    );
    throw new ApiError(
      message,
      response.status,
      code,
      response.status === 429
        ? retryAtFrom(retryAt, response.headers.get("retry-after"), Date.now())
        : undefined,
    );
  }

  if (response.status === 204) {
    return {} as T;
  }

  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}

export function createApiClient(apiUrl: string, accessToken?: string) {
  const config: ApiConfig = { apiUrl, accessToken };

  return {
    get: <T = unknown>(endpoint: string) =>
      apiRequest<T>(config, endpoint, "GET"),
    post: <T = unknown>(endpoint: string, body?: unknown) =>
      apiRequest<T>(config, endpoint, "POST", body),
    put: <T = unknown>(endpoint: string, body?: unknown) =>
      apiRequest<T>(config, endpoint, "PUT", body),
    patch: <T = unknown>(endpoint: string, body?: unknown) =>
      apiRequest<T>(config, endpoint, "PATCH", body),
    delete: <T = unknown>(endpoint: string) =>
      apiRequest<T>(config, endpoint, "DELETE"),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
