import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { CrmApi } from '../../core/api/crm-api';
import { messageOf } from '../../core/api/errors';
import { InboxApi, type InboxNote, type InboxParty, type InboxPartyMatch, type InboxStaff, type InboxTask } from '../../core/api/inbox-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { DateField } from '../../shared/date-field';
import { Icon } from '../../shared/icon';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { TimeField } from '../../shared/time-field';
import { Sheet, Ui } from '../../shared/ui';
import { NOTE_LABEL, taskDays } from './crm-model';
import { PARTY_LABEL } from './inbox-model';

const SHEET_STYLES = `
  .crm-f { display: grid; gap: 14px; min-width: 0; }
  .crm-f__field { display: grid; gap: 6px; min-width: 0; }
  .crm-f__label { color: var(--muted); font-size: 12.5px; font-weight: 600; }
  .crm-f__text { display: block; width: 100%; min-height: 132px; padding: 10px 12px; border: 1px solid var(--line-strong); border-radius: 12px; background: var(--surface);
    color: var(--ink); font: inherit; font-size: 14.5px; line-height: 1.5; resize: vertical; outline: none; }
  .crm-f__text--short { min-height: 68px; }
  .crm-f__text:focus, .crm-f__input:focus { border-color: var(--rose); box-shadow: 0 0 0 3px color-mix(in srgb, var(--rose) 16%, transparent); }
  .crm-f__input { width: 100%; height: 40px; padding: 0 12px; border: 1px solid var(--line-strong); border-radius: 12px; background: var(--surface); color: var(--ink);
    font: inherit; font-size: 14.5px; outline: none; }
  .crm-f__about { display: flex; align-items: center; gap: 8px; min-width: 0; margin: 0; color: var(--muted); font-size: 13px; }
  .crm-f__about b { min-width: 0; overflow: hidden; color: var(--ink-2); font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
  .crm-f__about button { flex: none; margin-left: auto; padding: 4px 6px; border: 0; border-radius: 8px; background: none; color: var(--rose-dark); font: inherit; font-size: 12.5px; font-weight: 650; cursor: pointer; }
  .crm-f__days { display: flex; flex-wrap: wrap; gap: 6px; }
  .crm-f__day { height: 32px; padding: 0 12px; border: 1px solid var(--line-strong); border-radius: 999px; background: var(--surface); color: var(--ink-2); font: inherit;
    font-size: 13px; font-weight: 600; cursor: pointer; }
  .crm-f__day[aria-pressed='true'] { border-color: var(--rose); background: var(--rose-soft); color: var(--rose-dark); }
  .crm-f__when { display: grid; grid-template-columns: minmax(0, 1fr) 104px; gap: 8px; }
  .crm-f__matches { display: grid; overflow: hidden; border: 1px solid var(--line); border-radius: 12px; }
  .crm-f__match { display: flex; align-items: baseline; gap: 8px; min-height: 40px; padding: 8px 12px; border: 0; border-top: 1px solid var(--line); background: transparent; color: var(--ink);
    font: inherit; font-size: 14px; text-align: left; cursor: pointer; }
  .crm-f__match:first-child { border-top: 0; }
  .crm-f__match small { color: var(--muted); font-size: 12px; }
  .crm-f__foot { display: flex; justify-content: flex-end; gap: 10px; width: 100%; }
  .crm-f__remove { margin-right: auto; color: var(--danger); }
  .crm-f__day:focus-visible, .crm-f__match:focus-visible, .crm-f__about button:focus-visible { outline: 2px solid var(--rose); outline-offset: 1px; }
  @media (hover: hover) { .crm-f__match:hover { background: var(--surface-2); } }
  @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
    .crm-f__text, .crm-f__input { font-size: 16px; }
    .crm-f__input { height: 46px; }
    .crm-f__day { height: 40px; padding: 0 14px; font-size: 15px; }
    .crm-f__match { min-height: 48px; font-size: 16px; }
    .crm-f__foot .btn { flex: 1; min-height: 48px; }
    .crm-f__remove { flex: 0 1 auto !important; }
  }
`;

/**
 * Writing an internal note: something to remember about a party or inside a conversation, a call, a visit. Never
 * sent to anyone. The same form changes a note of one's own, or removes it.
 */
@Component({
  selector: 'app-crm-note-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, Segmented],
  template: `
    <app-sheet [title]="note() ? 'Notitie wijzigen' : 'Notitie'" [variant]="desktop.active() ? 'default' : 'ios'" (closed)="closed.emit()">
      <div body class="crm-f">
        @if (!note()) {
          <app-segmented [variant]="desktop.active() ? 'desk' : 'ios'" label="Soort notitie" [options]="kinds" [value]="kind()" (changed)="kind.set($any($event))" />
        }
        <textarea #field class="crm-f__text" rows="5" maxlength="10000" aria-label="Notitie" [placeholder]="placeholder()" [value]="body()"
                  (input)="body.set($any($event.target).value)" (keydown)="key($event)"></textarea>
        <p class="crm-f__about">Alleen voor ons{{ party() ? ', bij ' : '' }}@if (party(); as about) { <b>{{ about.name }}</b> }</p>
      </div>
      <div foot class="crm-f__foot">
        @if (note()) { <button class="btn crm-f__remove" type="button" [disabled]="saving()" (click)="remove()">Verwijderen</button> }
        <button class="btn" type="button" [disabled]="saving()" (click)="closed.emit()">Annuleren</button>
        <button class="btn btn--primary" type="button" [disabled]="!body().trim() || saving()" (click)="save()">{{ saving() ? 'Bewaren…' : 'Bewaren' }}</button>
      </div>
    </app-sheet>
  `,
  styles: SHEET_STYLES,
})
export class CrmNoteSheet {
  readonly desktop = inject(DesktopViewport);
  private readonly crm = inject(CrmApi);
  private readonly ui = inject(Ui);
  private readonly field = viewChild<ElementRef<HTMLTextAreaElement>>('field');

  /** The party the note is about, and the conversation it is written in; at least one of the two. */
  readonly party = input<InboxParty | null>(null);
  readonly threadId = input<number | null>(null);
  /** A note of one's own to change; null writes a new one. */
  readonly note = input<InboxNote | null>(null);
  /** The kind a new note starts as (Gebeld from a call button). */
  readonly startKind = input<InboxNote['kind']>('NOTE');
  readonly saved = output<InboxNote>();
  readonly removed = output<number>();
  readonly closed = output<void>();

  readonly kinds: SegmentOption[] = (Object.keys(NOTE_LABEL) as InboxNote['kind'][]).map((id) => ({ id, label: NOTE_LABEL[id] }));
  readonly kind = signal<InboxNote['kind']>('NOTE');
  readonly body = signal('');
  readonly saving = signal(false);
  readonly placeholder = computed(() => (this.kind() === 'CALL' ? 'Wat is er afgesproken aan de telefoon?' : this.kind() === 'MEETING' ? 'Wat is er besproken?' : 'Wat wil je onthouden?'));

  constructor() {
    afterNextRender(() => {
      this.kind.set(this.note()?.kind ?? this.startKind());
      this.body.set(this.note()?.body ?? '');
      this.field()?.nativeElement.focus();
    });
  }

  key(event: KeyboardEvent): void {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void this.save();
    }
  }

  async save(): Promise<void> {
    if (!this.body().trim() || this.saving()) return;
    this.saving.set(true);
    try {
      const existing = this.note();
      const party = this.party();
      const note = existing
        ? await this.crm.changeNote(existing.id, this.body())
        : await this.crm.addNote({ partyType: party?.type ?? null, partyId: party?.id ?? null, threadId: this.threadId(), kind: this.kind(), body: this.body() });
      this.saved.emit(note);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De notitie kon niet worden bewaard.'), 'err');
    } finally {
      this.saving.set(false);
    }
  }

  async remove(): Promise<void> {
    const existing = this.note();
    if (!existing || this.saving()) return;
    this.saving.set(true);
    try {
      await this.crm.removeNote(existing.id);
      this.removed.emit(existing.id);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De notitie kon niet worden verwijderd.'), 'err');
    } finally {
      this.saving.set(false);
    }
  }
}

/**
 * A follow-up task: what, when (a day, maybe an hour on the 24-hour clock), for whom, and about which relation. A new
 * one starts on what the host knows (the conversation's party, a proposal's document); an existing one is changed or
 * removed here.
 */
@Component({
  selector: 'app-crm-task-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, Icon, DateField, TimeField],
  template: `
    <app-sheet [title]="task() ? 'Taak wijzigen' : 'Nieuwe taak'" [variant]="desktop.active() ? 'default' : 'ios'" (closed)="closed.emit()">
      <div body class="crm-f">
        <label class="crm-f__field">
          <span class="crm-f__label">Wat</span>
          <input #field class="crm-f__input" type="text" maxlength="300" autocomplete="off" placeholder="Bijvoorbeeld: terugbellen over de offerte" [value]="title()"
                 (input)="title.set($any($event.target).value)" (keydown.enter)="save()" />
        </label>
        <div class="crm-f__field">
          <span class="crm-f__label" id="crm-task-when">Wanneer</span>
          <div class="crm-f__days" role="group" aria-labelledby="crm-task-when">
            @for (choice of days; track choice.id) {
              <button class="crm-f__day" type="button" [attr.aria-pressed]="dueOn() === (choice.date ?? '')" [attr.title]="choice.hint || null" (click)="pickDay(choice.date)">{{ choice.label }}</button>
            }
          </div>
          <div class="crm-f__when">
            <app-date-field [value]="dueOn()" (valueChange)="dueOn.set($event ?? '')" />
            <app-time-field label="Uur" [value]="dueTime()" [disabled]="!dueOn()" (valueChange)="dueTime.set($event ?? '')" />
          </div>
        </div>
        @if (staff().length > 1) {
          <label class="crm-f__field">
            <span class="crm-f__label">Voor wie</span>
            <select class="crm-f__input" [value]="assignee()" (change)="assignee.set($any($event.target).value)">
              @for (person of staff(); track person.username) { <option [value]="person.username" [selected]="person.username === assignee()">{{ person.displayName }}</option> }
            </select>
          </label>
        }
        @if (about(); as relation) {
          <p class="crm-f__about"><app-icon name="customers" [size]="15" />{{ partyLabel(relation) }} <b>{{ relation.name }}</b>
            @if (canPickParty()) { <button type="button" (click)="about.set(null)">Wijzigen</button> }</p>
        } @else if (canPickParty()) {
          <div class="crm-f__field">
            <span class="crm-f__label">Relatie (mag leeg blijven)</span>
            <input class="crm-f__input" type="search" autocomplete="off" placeholder="Zoek klant, leverancier of prospect" aria-label="Zoek een relatie" [value]="query()"
                   (input)="search($any($event.target).value)" />
            @if (matches().length) {
              <div class="crm-f__matches">
                @for (match of matches(); track match.type + ':' + match.id) {
                  <button class="crm-f__match" type="button" (click)="about.set(match); matches.set([]); query.set('')">{{ match.name }}<small>{{ partyLabel(match) }}</small></button>
                }
              </div>
            }
          </div>
        }
        <label class="crm-f__field">
          <span class="crm-f__label">Toelichting (mag leeg blijven)</span>
          <textarea class="crm-f__text crm-f__text--short" rows="2" maxlength="5000" [value]="detail()" (input)="detail.set($any($event.target).value)"></textarea>
        </label>
      </div>
      <div foot class="crm-f__foot">
        @if (task()) { <button class="btn crm-f__remove" type="button" [disabled]="saving()" (click)="remove()">Verwijderen</button> }
        <button class="btn" type="button" [disabled]="saving()" (click)="closed.emit()">Annuleren</button>
        <button class="btn btn--primary" type="button" [disabled]="!title().trim() || saving()" (click)="save()">{{ saving() ? 'Bewaren…' : 'Bewaren' }}</button>
      </div>
    </app-sheet>
  `,
  styles: SHEET_STYLES,
})
export class CrmTaskSheet {
  readonly desktop = inject(DesktopViewport);
  private readonly crm = inject(CrmApi);
  private readonly inbox = inject(InboxApi);
  private readonly ui = inject(Ui);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

  /** The task to change; null makes a new one. */
  readonly task = input<InboxTask | null>(null);
  /** What a new task starts on. */
  readonly party = input<InboxParty | null>(null);
  readonly threadId = input<number | null>(null);
  readonly documentId = input<number | null>(null);
  readonly startTitle = input('');
  readonly source = input<string | null>(null);
  readonly staff = input<readonly InboxStaff[]>([]);
  /** Who a new task is for when nothing says otherwise: the caller. */
  readonly me = input<string | null>(null);
  readonly saved = output<InboxTask>();
  readonly removed = output<number>();
  readonly closed = output<void>();

  readonly days = taskDays(Date.now());
  readonly title = signal('');
  readonly detail = signal('');
  readonly dueOn = signal('');
  readonly dueTime = signal('');
  readonly assignee = signal('');
  readonly about = signal<InboxParty | null>(null);
  readonly query = signal('');
  readonly matches = signal<InboxPartyMatch[]>([]);
  readonly saving = signal(false);
  /** A new task that hangs on no conversation or document may choose its relation; an existing one keeps its own. */
  readonly canPickParty = computed(() => !this.task() && this.threadId() === null && this.documentId() === null && !this.party());

  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private searchVersion = 0;

  constructor() {
    afterNextRender(() => {
      const task = this.task();
      this.title.set(task?.title ?? this.startTitle());
      this.detail.set(task?.detail ?? '');
      this.dueOn.set(task ? task.dueOn ?? '' : this.days[1].date ?? '');
      this.dueTime.set(task?.dueTime ?? '');
      this.assignee.set(task?.assignee ?? this.me() ?? this.staff()[0]?.username ?? '');
      this.about.set(task?.party ?? this.party());
      const field = this.field()?.nativeElement;
      field?.focus();
      field?.setSelectionRange(field.value.length, field.value.length);
    });
  }

  partyLabel(party: InboxParty): string {
    return PARTY_LABEL[party.type];
  }

  pickDay(date: string | null): void {
    this.dueOn.set(date ?? '');
    if (!date) this.dueTime.set('');
  }

  search(value: string): void {
    this.query.set(value);
    clearTimeout(this.searchTimer);
    const version = ++this.searchVersion;
    if (value.trim().length < 2) { this.matches.set([]); return; }
    this.searchTimer = setTimeout(async () => {
      try {
        const found = await this.inbox.parties(value.trim());
        if (version === this.searchVersion) this.matches.set(found.slice(0, 5));
      } catch { /* an empty list says enough */ }
    }, 220);
  }

  async save(): Promise<void> {
    if (!this.title().trim() || this.saving()) return;
    this.saving.set(true);
    try {
      const existing = this.task();
      const when = { dueOn: this.dueOn() || null, dueTime: this.dueOn() && this.dueTime() ? this.dueTime().slice(0, 5) : null };
      const about = this.about();
      const task = existing
        ? await this.crm.changeTask(existing.id, { title: this.title(), detail: this.detail() || null, ...when, assignee: this.assignee() || null })
        : await this.crm.addTask({
          title: this.title(), detail: this.detail() || null, ...when, assignee: this.assignee() || null, partyType: about?.type ?? null, partyId: about?.id ?? null,
          threadId: this.threadId(), documentId: this.documentId(), source: this.source(),
        });
      this.saved.emit(task);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De taak kon niet worden bewaard.'), 'err');
    } finally {
      this.saving.set(false);
    }
  }

  async remove(): Promise<void> {
    const existing = this.task();
    if (!existing || this.saving()) return;
    this.saving.set(true);
    try {
      await this.crm.removeTask(existing.id);
      this.removed.emit(existing.id);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De taak kon niet worden verwijderd.'), 'err');
    } finally {
      this.saving.set(false);
    }
  }
}
