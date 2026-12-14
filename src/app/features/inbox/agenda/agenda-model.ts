import type { PlannerItem } from '../../../core/api/planner-api';
import type { InboxTask } from '../../../core/api/inbox-api';

export interface DayLine {
  key:string;
  type:'EVENT'|'TASK'|'MAIL';
  title:string;
  day:string|null;
  time:string|null;
  done:boolean;
  pinned:boolean;
  task?:InboxTask;
  point?:PlannerItem;
}
export interface Advice {
  kind:'EVENT'|'TASK'|'BRIEF';
  title:string;
  onDate:string|null;
  atTime:string|null;
  note:string;
  review:string;
}

export function calendarLines(planner:readonly PlannerItem[],mail:readonly InboxTask[]):DayLine[] {
  const values:DayLine[] = [];
  for (const point of planner) {
    if (!point.id) continue;
    values.push({key:'erp-'+point.id,type:point.kind,title:point.title,day:point.onDate,
      time:point.atTime?.slice(0,5) || null,done:point.done,pinned:!!point.pinned,point});
  }
  for (const task of mail) {
    if (task.doneAt) continue;
    values.push({key:'mail-'+task.id,type:'MAIL',title:task.title,day:task.dueOn,
      time:task.dueTime?.slice(0,5) || null,done:false,pinned:false,task});
  }
  return values.sort((a,b)=>(a.day ?? '9999').localeCompare(b.day ?? '9999')
    || (a.time ?? '24:00').localeCompare(b.time ?? '24:00') || Number(b.pinned)-Number(a.pinned)
    || a.title.localeCompare(b.title,'nl'));
}

/** Only user-visible titles and times are proposed for a brief. */
export function briefText(lines:readonly DayLine[],day:string):string {
  return lines.filter(line => !line.done && line.day===day)
    .map(line=>[line.time || 'Geen uur',line.type==='EVENT'?'Afspraak':'Taak',line.title].join(' · ')).join('\n');
}

export function samePoint(before:PlannerItem,current?:PlannerItem):boolean {
  return !!current && before.id===current.id && before.title===current.title && before.kind===current.kind
    && before.onDate===current.onDate && before.atTime===current.atTime && before.note===current.note
    && before.done===current.done && !!before.pinned===!!current.pinned && before.parentId===current.parentId;
}

export function collisions(value:PlannerItem,items:readonly DayLine[]):DayLine[] {
  if (!value.onDate || !value.atTime || value.done) return [];
  return items.filter(line=>!line.done && line.day===value.onDate && line.time===value.atTime?.slice(0,5)
    && (line.type==='MAIL' || line.point?.id!==value.id));
}
