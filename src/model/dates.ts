// Datas locais sem fuso. Nunca usar new Date("YYYY-MM-DD").

const pad = (n: number) => String(n).padStart(2, "0");

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export function formatDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatStamp(d: Date): string {
  return `${formatDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** "YYYY-MM-DD" (ou prefixo de datetime) → Date local à meia-noite. */
export function parseDate(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s: string, n: number): string {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return formatDate(d);
}

/** Dias entre duas datas (b - a), ignorando horário. */
export function diffDays(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000);
}

export function dayOf(s: string): string {
  return s.slice(0, 10);
}

export function timeOf(s: string): string | null {
  return s.length > 10 ? s.slice(11, 16) : null;
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const NEAR: Record<string, string> = { "-1": "ontem", "0": "hoje", "1": "amanhã" };
/** Mais longe que isto, o mês sozinho deixaria dúvida sobre o ano. */
const SAME_YEAR_DAYS = 180;

/** "hoje", "13 jan", "31 ago 2025". */
export function shortDay(date: string, today: string): string {
  const n = diffDays(today, date);
  const [y, m, d] = dayOf(date).split("-").map(Number);
  return NEAR[n] ?? `${d} ${MONTHS[m - 1]}${Math.abs(n) > SAME_YEAR_DAYS ? ` ${y}` : ""}`;
}

/** Período curto, para cartões: "4 → 13 jan", "até 25 dez", "hoje 09:00–10:00". */
export function shortRange(start: string | null, end: string | null, today: string): string {
  const one = (s: string) => [shortDay(s, today), timeOf(s)].filter(Boolean).join(" ");
  if (!start || !end) return end ? `até ${one(end)}` : start ? `início ${one(start)}` : "";
  if (dayOf(start) === dayOf(end)) return timeOf(end) && start !== end ? `${one(start)}–${timeOf(end)}` : one(start);
  const [a, b] = [one(start), one(end)];
  // mesmo mês: o nome dele só no fim
  const [day, ...month] = a.split(" ");
  const same = /^\d/.test(a) && /^\d/.test(b) && !timeOf(start) && month.join(" ") === b.split(" ").slice(1).join(" ");
  return `${same ? day : a} → ${b}`;
}
