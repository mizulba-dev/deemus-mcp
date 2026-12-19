import { z } from "zod";

const timestamp = z.string().refine((value) => {
  if (
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      value,
    )
  )
    return false;
  const day = value.slice(0, 10);
  const time = Date.parse(day);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(day);
});

function localized(limit: number) {
  const line = z
    .string()
    .refine(
      (value) =>
        value.length > 0 &&
        [...value].length <= limit &&
        !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(value),
    );
  return z.object({ ja: line, en: line });
}

const link = z.object({
  url: z.string().refine((value) => {
    if (
      [...value].length > 500 ||
      !/^https:\/\/[^/?#]+/i.test(value) ||
      /[\s\\\u0000-\u001f\u007f-\u009f]/u.test(value) ||
      /%(?![0-9a-f]{2})/i.test(value)
    )
      return false;
    const url = URL.parse(value);
    return (
      url !== null &&
      !url.username &&
      !url.password &&
      !/^https:\/\/[^/?#]*@/i.test(value)
    );
  }),
  label: localized(30),
});

const notice = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/),
    from: timestamp,
    until: timestamp,
    text: localized(120),
    link: link.nullish(),
  })
  .refine((n) => Date.parse(n.from) < Date.parse(n.until));

const upcoming = z
  .object({
    notice_from: timestamp,
    starts_at: timestamp,
    ends_at: timestamp,
  })
  .refine(
    (u) =>
      Date.parse(u.notice_from) <= Date.parse(u.starts_at) &&
      Date.parse(u.starts_at) < Date.parse(u.ends_at),
  );

const documentSchema = z.object({
  version: z.literal(1),
  maintenance: z.object({
    stopped: z.boolean(),
    ends_at: timestamp.nullable(),
  }),
  upcoming: upcoming.nullish(),
  notice: notice.nullish(),
});

export type ServiceStatus = z.infer<typeof documentSchema>;

export const normalStatus: ServiceStatus = {
  version: 1,
  maintenance: { stopped: false, ends_at: null },
};

export function parseStatus(raw: string): ServiceStatus | null {
  if (Buffer.byteLength(raw) > 8192) return null;
  try {
    return documentSchema.safeParse(JSON.parse(raw)).data ?? null;
  } catch {
    return null;
  }
}

export function evaluateStatus(status: ServiceStatus, now: number) {
  const {
    maintenance: { stopped, ends_at },
    upcoming,
    notice,
  } = status;
  return {
    stopped,
    overdue: stopped && ends_at !== null && now >= Date.parse(ends_at),
    ends_at,
    upcoming:
      !stopped &&
      upcoming &&
      Date.parse(upcoming.notice_from) <= now &&
      now < Date.parse(upcoming.ends_at)
        ? upcoming
        : null,
    notice:
      !stopped &&
      notice &&
      Date.parse(notice.from) <= now &&
      now < Date.parse(notice.until)
        ? notice
        : null,
  };
}
