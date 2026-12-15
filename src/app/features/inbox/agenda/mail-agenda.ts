import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, ViewEncapsulation, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { api } from '../../../core/api/api.config';
import { CrmApi } from '../../../core/api/crm-api';
import { messageOf } from '../../../core/api/errors';
import type { InboxTask } from '../../../core/api/inbox-api';
import { PlannerApi, type PlannerItem, type PlannerKind } from '../../../core/api/planner-api';
import { PushSetup } from '../../../core/platform/push';
import { DateField } from '../../../shared/date-field';
import { TimeField } from '../../../shared/time-field';
import { Sheet } from '../../../shared/ui';
import { addDaysIso, monthCells, shiftMonthIso, weekdayMon0 } from '../../dashboard/agenda-days';
import { enterHome, keepAgendaFresh } from '../../dashboard/home-data';
import { MonthPicker } from '../../dashboard/month-picker';
import { PlannerCards } from '../../dashboard/planner-cards';
import { amount } from '../../dashboard/widgets/home-w';
import { MailFrame } from '../ui/mail-frame';
import { MailIcon } from '../ui/mail-icon';
import { brusselsClock } from '../ui/mail-kit';
import { MailStore } from '../mail-store';
import { MailPush } from '../mail-push';
import { MailLayout } from '../mail-layout';
import { agendaLines, briefText, collisions, isPlanned, samePoint, type Advice, type DayLine } from './agenda-model';

type Mode = 'day'|'week'|'tasks'|'finished';
type Panel = 'edit'|'brief'|'reminders'|'task'|'create';
const dayFormat = new Intl.DateTimeFormat('nl-BE',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
const monthFormat = new Intl.DateTimeFormat('nl-BE',{month:'long',year:'numeric',timeZone:'UTC'});
const MARK_WORD:Record<string,string> = {afspraak:'afspraak',taak:'taak',container:'container',geld:'geld'};
const blank = (kind:PlannerKind,day:string):PlannerItem => ({
  id:null,kind,title:'',onDate:day,atTime:null,note:null,done:false,pinned:false,parentId:null,
});

@Component({
  selector:'app-mail-agenda',standalone:true,imports:[FormsModule,RouterLink,MailFrame,MailIcon,Sheet,DateField,TimeField,PlannerCards,MonthPicker],
  templateUrl:'./mail-agenda.html',styleUrl:'./mail-agenda.scss',
  changeDetection:ChangeDetectionStrategy.OnPush,encapsulation:ViewEncapsulation.None,
})
export class MailAgenda implements OnInit {
  readonly layout = inject(MailLayout);
  readonly inbox = inject(MailStore);
  /**
   * The ERP's own agenda (CONTRACT-AGENDA §2): HomeData.agenda() - the same entries, markers and muted/late rules
   * as the ERP home, the mail follow-ups among them. Appointments and tasks show as soon as the planner answered;
   * containers and money fill in after them (they sort after them within a day); a failed source keeps its last data.
   */
  readonly home = enterHome();
  private readonly fresh = keepAgendaFresh(this.home);
  readonly planner = this.home.planner;
  /** The ERP's view and edit sheets (notes, sub-tasks, attachments, delete) for existing points. */
  private readonly sheets = viewChild(PlannerCards);
  readonly push = inject(PushSetup);
  readonly mailPush = inject(MailPush);
  private readonly plannerApi = inject(PlannerApi);
  private readonly crm = inject(CrmApi);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly source = this.router.currentNavigation()?.extras.info as {mailPlan?:{text:string;title:string}} | undefined;
  private readonly destroy = inject(DestroyRef);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('search');
  readonly tasks = this.home.mailTasks;
  readonly problem = signal('');
  readonly loadedAt = signal('');
  readonly refreshing = signal(false);
  readonly today = this.home.today;
  readonly day = signal(this.today());
  readonly monthOpen = signal(false);
  /** The year and month picker under the month title (month-picker.ts). */
  readonly picking = signal(false);
  readonly showSearch = signal(false);
  readonly query = signal('');
  readonly mode = signal<Mode>('day');
  readonly panel = signal<Panel|null>(null);
  readonly selectedTask = signal<InboxTask|null>(null);
  readonly writing = signal(false);
  readonly advising = signal(false);
  readonly problemForm = signal('');
  /** "Wat wil je inplannen?" (the sparkle's one field above the form). */
  readonly ask = signal('');
  readonly assist = signal(false);
  /** The form holds what Claude read: "Ingevuld door Claude". */
  readonly filled = signal(false);
  /** Dagplan: Claude's text, one line per item. */
  readonly plan = signal('');
  readonly copied = signal(false);
  readonly caution = signal('');
  readonly blocked = signal(false);
  readonly confirming = signal(false);
  readonly notice = signal('');
  readonly dayNames = ['ma','di','wo','do','vr','za','zo'];
  readonly modes = [{key:'day',label:'Dag'},{key:'week',label:'7 dagen'},{key:'tasks',label:'Taken'},{key:'finished',label:'Afgerond'}] as const;
  readonly all = computed(()=>{
    const model=this.home.agenda();
    const entries=[...model.byDay.keys()].sort().flatMap(day=>model.byDay.get(day) ?? []);
    return agendaLines(entries,this.planner.items(),this.tasks());
  });
  readonly active = computed(()=>this.all().filter(row=>!row.done));
  /** The chosen day as the ERP shows it: every entry, done tasks struck through, history muted. */
  readonly current = computed(()=>this.all().filter(row=>row.day===this.day()));
  readonly meetings = computed(()=>this.current().filter(row=>row.type==='EVENT').length);
  readonly dayTasks = computed(()=>this.current().filter(row=>(row.type==='TASK'||row.type==='MAIL')&&!row.done).length);
  readonly openTasks = computed(()=>this.active().filter(row=>row.type==='TASK'||row.type==='MAIL'));
  /** Dagplan only when the day holds an open appointment, task or follow-up (never for money alone). */
  readonly plannable = computed(()=>this.current().some(row=>isPlanned(row)&&!row.done));
  readonly waiting = computed(()=>this.openTasks().filter(row=>!row.day || row.day<this.today()));
  readonly results = computed(()=>{
    const word = this.query().trim().toLowerCase();
    if(word) return this.all().filter(row=>row.title.toLowerCase().includes(word));
    switch(this.mode()){
      case 'finished':return this.all().filter(row=>row.done && isPlanned(row)).reverse();
      case 'week':{
        const end=addDaysIso(this.day(),6);
        return this.all().filter(row=>row.day && row.day>=this.day() && row.day<=end);
      }
      case 'tasks':return this.openTasks();
      default:return this.current();
    }
  });
  readonly groups = computed(()=>{
    const groups = new Map<string,DayLine[]>();
    for(const row of this.results()){
      const key = row.day ?? '';
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key)!.push(row);
    }
    return [...groups].map(([key,rows])=>({key,label:key?this.dateLabel(key):'Zonder datum',rows}));
  });
  readonly month = computed(()=>monthFormat.format(new Date(this.day()+'T12:00Z')));
  /** The month with the ERP's markers per day (afspraak, taak, container, geld from EUR 5,000; a late task; krap). */
  readonly cells = computed(()=>{
    const d = this.day(), from=addDaysIso(d,-weekdayMon0(d)), to=addDaysIso(from,6);
    const model=this.home.agenda();
    return monthCells(+d.slice(0,4),+d.slice(5,7),'fit').map(cell=>{
      const markers=model.markers(cell.date);
      const krap=model.krapDays.has(cell.date);
      const names=markers.types.map(type=>MARK_WORD[type]);
      return {...cell,week:cell.date>=from&&cell.date<=to,markers,krap,
        description:this.dateLabel(cell.date)+(names.length?', '+names.join(', '):'')+(markers.lateTask?', te laat':'')+(krap?', krap op de bank':'')};
    });
  });
  readonly krapInMonth = computed(()=>this.cells().some(cell=>cell.inMonth&&cell.krap));
  point:PlannerItem = blank('EVENT',this.today());
  private previous:PlannerItem|null = null;
  private request = 0;
  private adviceVersion = 0;
  private lastChange = this.inbox.changes();

  constructor() {
    effect(()=>{
      const latest = this.inbox.changes();
      if(latest!==this.lastChange){
        this.lastChange=latest;
        untracked(()=>void this.reload());
      }
    });
    /* Every 30 s, on focus and when the page comes back: HomeData.watchAgenda (keepAgendaFresh above). */
    this.destroy.onDestroy(()=>{ this.request++; });
  }

  ngOnInit():void {
    void this.reload();
    /* Inplannen from a mail (ai-ontwerp 5.9): the normal form, filled in by Claude at once; he saves. */
    const source=this.source?.mailPlan;
    if(source && typeof source.text==='string' && typeof source.title==='string'){
      this.edit('TASK');
      this.point.title=source.title.slice(0,180);
      this.given={title:this.point.title,note:null};
      this.point.onDate=null;
      delete this.source?.mailPlan;
      if(this.inbox.summary()?.aiAvailable)void this.fill(source.text.slice(0,3800));
    }
  }

  async reload(force=false):Promise<void>{
    if(this.refreshing()&&!force)return;
    const generation=++this.request;
    this.refreshing.set(true);
    const [plan]=await Promise.allSettled([this.planner.reload(force),this.home.loadMailTasks()]);
    if(this.destroy.destroyed||generation!==this.request)return;
    this.refreshing.set(false);
    this.problem.set(plan.status==='rejected'||this.planner.error()?'De ERP-agenda is niet bijgewerkt.':'');
    if(!this.problem())this.loadedAt.set(brusselsClock(Date.now()).time);
  }

  dateLabel(day:string):string {const value=dayFormat.format(new Date(day+'T12:00Z'));return value.charAt(0).toUpperCase()+value.slice(1);}
  choose(day:string):void {this.day.set(day);this.mode.set('day');this.query.set('');this.showSearch.set(false);}
  /** A day from the year and month picker; on a phone a picked month shows the whole month. */
  pickDay(day:string):void {this.choose(day);if(!matchMedia('(min-width:720px)').matches)this.monthOpen.set(true);}
  iconOf(type:DayLine['type']):'calendar'|'task'|'mail'|'container'|'money' {
    return type==='EVENT'?'calendar':type==='TASK'?'task':type==='MAIL'?'mail':type==='CONTAINER'?'container':'money';
  }
  kindOf(line:DayLine):string {
    switch(line.type){
      case 'EVENT':return 'Afspraak';
      case 'TASK':return 'ERP-taak';
      case 'MAIL':return 'Mail opvolgen';
      case 'CONTAINER':return 'Container';
      default:return line.entry?.deadline?'Btw':'Geld';
    }
  }
  closePicker(focus=true):void {
    this.picking.set(false);
    if(focus)document.querySelector<HTMLElement>('app-mail-agenda .ag-month-name')?.focus({preventScroll:true});
  }
  shift(offset:number):void {
    const wide = matchMedia('(min-width:720px)').matches || this.monthOpen();
    this.choose(wide?shiftMonthIso(this.day(),offset)+'-01':addDaysIso(this.day(),offset*7));
  }
  searchToggle():void {
    this.showSearch.update(open=>!open);this.query.set('');
    if(this.showSearch())requestAnimationFrame(()=>this.field()?.nativeElement.focus({preventScroll:true}));
  }
  setPanel(panel:Panel|null):void {
    if(this.writing())return;
    this.adviceVersion++;
    this.panel.set(panel);this.problemForm.set('');this.advising.set(false);
    this.ask.set('');this.plan.set('');this.caution.set('');this.assist.set(false);this.filled.set(false);
    this.blocked.set(false);this.confirming.set(false);
  }
  edit(kind:PlannerKind,assist=false,point?:PlannerItem):void {
    this.setPanel('edit');
    this.previous=point ? {...point} : null;
    this.point=point ? {...point,atTime:point.atTime?.slice(0,5)||null} : blank(kind,this.day());
    this.given={title:null,note:null};
    this.assist.set(assist);
  }
  /**
   * A follow-up opens its own sheet; an ERP point the ERP's own sheets (an appointment its view with notes,
   * sub-tasks and attachments, a task its edit sheet, both with delete); a container or money moment its ERP page.
   */
  openLine(line:DayLine):void {
    if(line.type==='MAIL'){
      if(line.task){ this.selectedTask.set(line.task);this.setPanel('task'); }
      else void this.router.navigateByUrl('/mail/opvolgen');
      return;
    }
    if(line.point){
      const sheets=this.sheets();
      if(!sheets)return;
      if(line.point.kind==='EVENT')sheets.openView(line.point);else sheets.openEdit(line.point);
      return;
    }
    const link=line.entry?.link ?? (line.entry?.orderId!=null?{path:['/purchasing',line.entry.orderId]}:null);
    if(link)void this.router.navigate(link.path,link.query?{queryParams:link.query}:{});
  }
  /** "− € 21.350" for a money line. */
  money(eur:number):string {return Math.round(eur)>0?'+ '+amount(eur):amount(eur);}
  /** Dagplan: one tap, the result at once (no list of titles to edit first). */
  brief():void {
    this.setPanel('brief');
    void this.dayPlan();
  }
  conflicts():DayLine[]{return collisions(this.point,this.all());}
  duplicate():boolean {
    return this.planner.items().some(item=>item.id!==this.point.id&&!item.done && item.onDate===this.point.onDate &&
      item.kind===this.point.kind&&(item.atTime?.slice(0,5)||null)===(this.point.atTime||null)&&item.title.trim().toLowerCase()===this.point.title.trim().toLowerCase());
  }
  pointDate(day?:string|null,time?:string|null):string {
    return day ? this.dateLabel(day)+' '+day.slice(0,4)+(time?' · '+time.slice(0,5):'') : 'Geen datum';
  }
  valid():boolean {
    const p=this.point;
    return !!p.title.trim()&&p.title.length<=255&&(p.note||'').length<=2000&&(!p.atTime||/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(p.atTime))
      && (!!p.onDate || (p.kind==='TASK'&&!p.atTime));
  }
  /** The title and note last put in the form for him (not typed by him). */
  private given:{title:string|null;note:string|null}={title:null,note:null};
  /** Claude reads a text into the form below (PLAN): title, kind, day, hour, note. Nothing is saved. */
  async fill(text:string):Promise<void>{
    text=text.trim();
    if(this.advising()||!text||text.length>4000)return;
    const panel=this.panel();
    const version=++this.adviceVersion;
    this.problemForm.set('');this.advising.set(true);
    try {
      const value=await firstValueFrom(this.http.post<Advice>(api('/api/inbox/ai/agenda'),{mode:'PLAN',text,day:this.day()}));
      if(version!==this.adviceVersion || this.panel()!==panel || this.destroy.destroyed)return;
      if(!['TASK','EVENT'].includes(value.kind))throw new Error('Invalid preview');
      /* A title or note he typed himself stays; what Claude (or the mail) put there is replaced. */
      const own=(now:string|null|undefined,given:string|null):boolean=>!!now?.trim()&&now!==given;
      const title=own(this.point.title,this.given.title)?this.point.title:value.title;
      const note=own(this.point.note,this.given.note)?this.point.note:value.note;
      this.given={title,note};
      this.point={...this.point,title,kind:value.kind as PlannerKind,onDate:value.onDate,atTime:value.onDate?value.atTime:null,note};
      this.caution.set(value.review);this.filled.set(true);this.assist.set(false);
    } catch (failure:unknown) {if(version===this.adviceVersion)this.problemForm.set(messageOf(failure,'Claude kon nu niets invullen.'));}
    finally {if(version===this.adviceVersion)this.advising.set(false);}
  }

  /** Dagplan (BRIEF) of the chosen day: only the titles and hours of its open points go along. */
  async dayPlan():Promise<void>{
    const text=briefText(this.active(),this.day());
    if(this.advising()||!text)return;
    const version=++this.adviceVersion;
    this.problemForm.set('');this.advising.set(true);
    try {
      const value=await firstValueFrom(this.http.post<Advice>(api('/api/inbox/ai/agenda'),{mode:'BRIEF',text,day:this.day()}));
      if(version!==this.adviceVersion || this.panel()!=='brief' || this.destroy.destroyed)return;
      if(value.kind!=='BRIEF')throw new Error('Invalid preview');
      this.plan.set(value.note.trim());
    } catch (failure:unknown) {if(version===this.adviceVersion)this.problemForm.set(messageOf(failure,'Claude kon nu niets maken.'));}
    finally {if(version===this.adviceVersion)this.advising.set(false);}
  }

  async copyPlan():Promise<void>{
    try { await navigator.clipboard.writeText(this.plan()); this.copied.set(true); setTimeout(()=>this.copied.set(false),1600); }
    catch { this.problemForm.set('Kopiëren lukte niet.'); }
  }

  async save():Promise<void>{
    if(this.writing()||this.blocked()||!this.valid())return;
    if(!this.confirming()){
      this.confirming.set(true);
      this.problemForm.set('');
      return;
    }
    const write={...this.point,title:this.point.title.trim(),onDate:this.point.onDate||null,
      atTime:this.point.atTime||null,note:this.point.note?.trim()||null};
    delete write.attachments;
    this.writing.set(true);this.problemForm.set('');
    try {
      if(write.id&&this.previous){
        const current=(await this.plannerApi.list()).find(item=>item.id===write.id);
        if(!samePoint(this.previous,current)){
          this.problemForm.set('Het ERP heeft dit punt intussen gewijzigd. Sluit het venster en open de bijgewerkte versie.');
          this.blocked.set(true);await this.reload(true);return;
        }
      }
      const result=write.id ? await this.plannerApi.update(write):await this.plannerApi.create(write);
      if(result.onDate)this.choose(result.onDate);
      if(result.done)this.mode.set('finished');else if(!result.onDate)this.mode.set('tasks');
      this.writing.set(false);
      this.setPanel(null);this.notice.set('Bewaard in de ERP-agenda.');
      await this.reload(true);
    } catch {
      this.blocked.set(true);this.problemForm.set('Niet bevestigd. Vernieuw de agenda voordat je opnieuw probeert.');
      await this.reload(true);
    } finally {this.writing.set(false);}
  }

  async completeTask():Promise<void>{
    const task=this.selectedTask();
    if(!task||this.writing())return;
    this.writing.set(true);
    try {
      await this.crm.changeTask(task.id,{done:true});
      this.home.mailTasks.update(list=>list.filter(item=>item.id!==task.id));
      this.writing.set(false);this.setPanel(null);await this.reload(true);
    } catch { this.problemForm.set('De taak kon niet worden afgerond. Vernieuw de lijst.'); }
    finally { this.writing.set(false); }
  }

  async enableReminders(mail:boolean):Promise<void>{
    if(this.writing())return;
    this.writing.set(true);
    try {
      const message=await (mail?this.mailPush.enable():this.push.enable());
      this.problemForm.set(message||'Meldingen staan aan op dit toestel.');
    } catch { this.problemForm.set('Meldingen zijn niet beschikbaar op dit toestel.'); }
    finally {this.writing.set(false);}
  }
}
