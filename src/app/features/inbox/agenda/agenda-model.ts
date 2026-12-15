import type { PlannerItem } from '../../../core/api/planner-api';
import type { InboxTask } from '../../../core/api/inbox-api';
import type { AgendaEntry } from '../../dashboard/agenda-entries';

/*
 * The Mail agenda's lines (CONTRACT-AGENDA §1-3): the ERP agenda's own entries (HomeData.agenda(), the same
 * entries, order, markers and muted/late rules), each with the planner point or mail follow-up behind it, plus
 * what has no day (tasks and follow-ups without a date) for Taken. Mail keeps its own calm layout around them.
 */

export type LineType = 'EVENT' | 'TASK' | 'MAIL' | 'CONTAINER' | 'MONEY';

export interface DayLine {
  key: string;
  type: LineType;
  title: string;
  /** The entry's sub line (a note's first line, "Mail opvolgen", a supplier, "uiterste dag"), or a money term. */
  sub: string | null;
  day: string | null;
  time: string | null;
  done: boolean;
  pinned: boolean;
  late: boolean;
  past: boolean;
  /** Signed amount of a money moment. */
  eur: number | null;
  entry?: AgendaEntry;
  task?: InboxTask;
  point?: PlannerItem;
}

export interface Advice {
  kind: 'EVENT' | 'TASK' | 'BRIEF';
  title: string;
  onDate: string | null;
  atTime: string | null;
  note: string;
  review: string;
}

const TYPE_OF: Record<AgendaEntry['type'], LineType> = { afspraak: 'EVENT', taak: 'TASK', container: 'CONTAINER', geld: 'MONEY' };

/** The agenda's entries (in the model's order: by day, then appointments, tasks, containers, money) and the undated tasks after them. */
export function agendaLines(entries: readonly AgendaEntry[], planner: readonly PlannerItem[], mail: readonly InboxTask[]): DayLine[] {
  const points = new Map(planner.flatMap((point) => (point.id === null ? [] : [[point.id, point] as const])));
  const tasks = new Map(mail.map((task) => [task.id, task] as const));
  const lines: DayLine[] = entries.map((entry) => {
    const mailTask = entry.key.startsWith('mail:') ? tasks.get(Number(entry.key.slice(5))) : undefined;
    const money = entry.type === 'geld';
    return {
      key: entry.key, type: entry.key.startsWith('mail:') ? 'MAIL' : TYPE_OF[entry.type], title: entry.title,
      sub: money ? [entry.term, entry.sub].filter(Boolean).join(' · ') || null : entry.sub,
      day: entry.date, time: entry.atTime ? entry.atTime.slice(0, 5) : null, done: entry.done, pinned: entry.pinned,
      late: entry.late, past: entry.past, eur: entry.eur, entry,
      point: entry.plannerId !== null ? points.get(entry.plannerId) : undefined, task: mailTask,
    };
  });
  for (const point of planner) {
    if (point.id === null || point.onDate) continue;
    lines.push({ key: `undated:${point.id}`, type: point.kind === 'EVENT' ? 'EVENT' : 'TASK', title: point.title, sub: null, day: null, time: null,
      done: point.done, pinned: !!point.pinned, late: false, past: false, eur: null, point });
  }
  for (const task of mail) {
    if (task.doneAt || task.dueOn) continue;
    lines.push({ key: `mail:${task.id}`, type: 'MAIL', title: task.title, sub: 'Mail opvolgen', day: null, time: null, done: false, pinned: false,
      late: false, past: false, eur: null, task });
  }
  return lines;
}

/** Appointments, tasks and follow-ups: what Dagplan, Taken and the collision check read (never containers or money). */
export const isPlanned = (line: DayLine): boolean => line.type === 'EVENT' || line.type === 'TASK' || line.type === 'MAIL';

/** Dagplan: only the titles and hours of the day's open appointments, tasks and follow-ups go along; never money. */
export function briefText(lines: readonly DayLine[], day: string): string {
  return lines.filter((line) => isPlanned(line) && !line.done && line.day === day)
    .map((line) => [line.time || 'Geen uur', line.type === 'EVENT' ? 'Afspraak' : 'Taak', line.title].join(' · ')).join('\n');
}

export function samePoint(before: PlannerItem, current?: PlannerItem): boolean {
  return !!current && before.id === current.id && before.title === current.title && before.kind === current.kind
    && before.onDate === current.onDate && before.atTime === current.atTime && before.note === current.note
    && before.done === current.done && !!before.pinned === !!current.pinned && before.parentId === current.parentId;
}

export function collisions(value: PlannerItem, items: readonly DayLine[]): DayLine[] {
  if (!value.onDate || !value.atTime || value.done) return [];
  return items.filter((line) => isPlanned(line) && !line.done && line.day === value.onDate && line.time === value.atTime?.slice(0, 5)
    && (line.type === 'MAIL' || line.point?.id !== value.id));
}
