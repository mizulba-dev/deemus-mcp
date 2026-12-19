import { evaluateStatus, type ServiceStatus } from "./parse.js";

const date = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  month: "long",
  day: "numeric",
});
const time = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function dateTime(at: number) {
  return `${date.format(at)} ${time.format(at)}`;
}

export function maintenanceMessage(status: ServiceStatus) {
  const { ends_at, overdue } = evaluateStatus(status, Date.now());
  const end = ends_at && `${dateTime(Date.parse(ends_at))} 日本時間`;
  if (overdue) {
    return `現在メンテナンス中です。終了予定（${end}）より時間がかかっています。この操作は実行されていません。`;
  }
  return `現在メンテナンス中です${end ? `（終了予定: ${end}）` : ""}。この操作は実行されていません。終了後にもう一度実行してください。`;
}

export function maintenanceNotice(status: ServiceStatus) {
  const { upcoming } = evaluateStatus(status, Date.now());
  if (!upcoming) return;
  const start = Date.parse(upcoming.starts_at);
  const end = Date.parse(upcoming.ends_at);
  const until =
    date.format(start) === date.format(end) ? time.format(end) : dateTime(end);
  return `予告: ${dateTime(start)}〜${until}（日本時間）にメンテナンスがあり、その間は記録できません。`;
}
