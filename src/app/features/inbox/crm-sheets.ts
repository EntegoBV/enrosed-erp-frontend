import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { CrmApi } from '../../core/api/crm-api';
import { messageOf } from '../../core/api/errors';
import { InboxApi, type InboxNote, type InboxParty, type InboxPartyMatch, type InboxStaff, type InboxTask } from '../../core/api/inbox-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { DateField } from '../../shared/date-field';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { TimeField } from '../../shared/time-field';
import { Skeleton } from '../../shared/skeleton';
import { Sheet, Ui } from '../../shared/ui';
import { NOTE_LABEL, taskDays } from './crm-model';
import { PARTY_LABEL } from './inbox-model';
import { MailIcon } from './ui/mail-icon';

/*
 * The four sheets below are the ERP kit's app-sheet in the mail app's look (round 9, web-architecture 8.7): a dialog
 * of 480 px with radius 16 and the menu shadow on a desk, a sheet with radius 24 on touch, a 25 % dim, the title in
 * `name`, a solid foot with capsule buttons (the kit's glass foot would be a fourth blurred element over a chat), and
 * fields, chips and labels of the mail tokens. One carrier holds the rules once (CrmSheetStyles, rendered hidden by
 * each sheet; encapsulation off, every selector under app-mail-app and the sheets' shared host class msh-host).
 */
const SHEET_STYLES = `
  app-crm-sheet-styles { display: none; }
  app-mail-app .msh-host .overlay { background: var(--em-c-scrim); }
  app-mail-app .msh-host .overlay > .sheet { background: var(--em-c-surface); }
  app-mail-app.mail--desk .msh-host .sheet { max-width: var(--em-sz-picker); border-radius: var(--em-r-card); box-shadow: var(--em-sh-menu); }
  :root app-mail-app:not(.mail--desk) .msh-host .overlay > .sheet.sheet--ios { border-radius: var(--em-r-sheet) var(--em-r-sheet) 0 0; }
  :root app-mail-app:is([data-layout='duo-up'], [data-layout='duo-side'], [data-layout='compact']) .msh-host .overlay > .sheet.sheet--ios { border-radius: var(--em-r-sheet); }
  app-mail-app .msh-host .sheet__grab { width: 36px; height: 5px; background: var(--em-c-faint); }
  app-mail-app .msh-host .sheet__head { min-height: 52px; border-bottom: 0; }
  app-mail-app .msh-host .sheet__head h2 { font: var(--em-fw-semibold) var(--em-fs-name)/var(--em-lh-name) var(--em-font); }
  app-mail-app .msh-host .sheet__close { color: var(--em-c-ink2); }
  app-mail-app .msh-host .sheet .sheet__foot { border-top: 1px solid var(--em-c-hairline); background: var(--em-c-surface); }
  app-mail-app .msh-host .sheet--ios .sheet__foot::before { border-top: 0; background: var(--em-c-surface); -webkit-backdrop-filter: none; backdrop-filter: none; }
  app-mail-app .msh { display: grid; gap: var(--em-sp-12); min-width: 0; }
  app-mail-app:not(.mail--desk) .msh { padding: 0 var(--em-sp-16); }
  app-mail-app .msh-field { display: grid; gap: var(--em-sp-6); min-width: 0; }
  app-mail-app .msh :is(.wk-seg__opt, .ios-seg__opt) { font-size: var(--em-fs-meta); font-weight: var(--em-fw-semibold); }
  app-mail-app .msh-label { color: var(--em-c-muted); font: var(--em-fw-semibold) var(--em-fs-caption)/var(--em-lh-caption) var(--em-font); }
  app-mail-app .msh :is(.msh-input, .input) { width: 100%; min-width: 0; height: 40px; min-height: 40px; padding: 0 var(--em-sp-12); border: 1px solid var(--em-c-hairline-strong);
    border-radius: var(--em-r-inner); background-color: var(--em-c-surface); color: var(--em-c-ink); font: var(--em-fw-regular) var(--em-fs-body)/var(--em-lh-body) var(--em-font); outline: none; }
  app-mail-app .msh .datefield__text { padding-right: 42px; }
  app-mail-app .msh .msh-select { padding-right: 32px; appearance: none; -webkit-appearance: none;
    background: var(--em-c-surface) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%234a423e' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E") no-repeat right 12px center; }
  app-mail-app .msh .msh-text { display: block; height: auto; min-height: 132px; padding: var(--em-sp-8) var(--em-sp-12); resize: vertical; }
  app-mail-app .msh .msh-text--short { min-height: 68px; }
  app-mail-app .msh .msh-text--note { border-color: transparent; background-color: var(--em-c-bubble-note); }
  app-mail-app .msh :is(.msh-input, .input):focus { border-color: var(--em-c-accent); box-shadow: 0 0 0 3px var(--em-c-accent-soft); outline: none; }
  app-mail-app .msh :is(.msh-input, .input):disabled { opacity: .5; }
  app-mail-app:not(.mail--desk) .msh :is(.msh-input, .input) { height: 44px; min-height: 44px; font-size: max(16px, var(--em-fs-body)); }
  app-mail-app:not(.mail--desk) .msh .msh-text { height: auto; }
  app-mail-app .msh-about { display: flex; align-items: center; gap: var(--em-sp-6); min-width: 0; margin: 0; color: var(--em-c-muted); font: var(--em-fw-regular) var(--em-fs-meta)/var(--em-lh-meta) var(--em-font); }
  app-mail-app .msh-about > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  app-mail-app .msh-about b { color: var(--em-c-ink2); font-weight: var(--em-fw-semibold); }
  app-mail-app .msh-about .mi { flex: none; width: 16px; height: 16px; }
  app-mail-app .msh-about--note { color: var(--em-c-note-ink); }
  app-mail-app .msh-about--note b { color: var(--em-c-note-ink); }
  app-mail-app .msh-about .mu-btn { min-height: 32px; margin-left: auto; padding: 0 var(--em-sp-8); }
  app-mail-app .msh-days { display: flex; flex-wrap: wrap; gap: var(--em-sp-6); }
  app-mail-app:not(.mail--desk) .msh-days .mu-chip { height: 40px; line-height: 40px; }
  app-mail-app .msh-when { display: grid; grid-template-columns: minmax(0, 1fr) 112px; gap: var(--em-sp-8); }
  app-mail-app .msh-matches { display: grid; overflow: hidden; border: 1px solid var(--em-c-hairline); border-radius: var(--em-r-inner); }
  app-mail-app .msh-match { display: flex; align-items: baseline; gap: var(--em-sp-8); min-height: 40px; padding: var(--em-sp-8) var(--em-sp-12); border: 0; border-top: 1px solid var(--em-c-hairline);
    background: transparent; color: var(--em-c-ink); font: var(--em-fw-regular) var(--em-fs-sub)/var(--em-lh-sub) var(--em-font); text-align: left; cursor: pointer; }
  app-mail-app .msh-match:first-child { border-top: 0; }
  app-mail-app .msh-match small { color: var(--em-c-muted); font-size: var(--em-fs-caption); }
  app-mail-app:not(.mail--desk) .msh-match { min-height: 48px; }
  app-mail-app .msh-foot { display: flex; justify-content: flex-end; gap: var(--em-sp-8); width: 100%; }
  app-mail-app .msh-foot__remove { margin-right: auto; }
  app-mail-app:not(.mail--desk) .msh-foot .mu-btn { flex: 1; }
  app-mail-app:not(.mail--desk) .msh-foot .msh-foot__remove { flex: 0 1 auto; }
  app-mail-app .msh-wait { display: flex; align-items: center; gap: var(--em-sp-8); margin: 0; color: var(--em-c-ink2); font: var(--em-fw-regular) var(--em-fs-sub)/var(--em-lh-sub) var(--em-font); }
  app-mail-app .msh-wait .mi { color: var(--em-c-accent-deep); }
  app-mail-app .msh-ai { margin: 0; color: var(--em-c-ink); font: var(--em-fw-regular) var(--em-fs-body)/var(--em-lh-body) var(--em-font); white-space: pre-line; overflow-wrap: anywhere; }
  app-mail-app .msh-error { margin: 0; color: var(--em-c-danger); font: var(--em-fw-regular) var(--em-fs-sub)/var(--em-lh-sub) var(--em-font); }
  app-mail-app .msh-tags { display: flex; flex-wrap: wrap; gap: var(--em-sp-6); min-height: 28px; }
  app-mail-app .msh-tag { display: inline-flex; align-items: center; gap: var(--em-sp-4); height: 28px; padding: 0 var(--em-sp-6) 0 var(--em-sp-12); border: 0; border-radius: var(--em-r-capsule);
    background: var(--em-c-accent-soft); color: var(--em-c-accent-deep); font: var(--em-fw-semibold) var(--em-fs-caption)/28px var(--em-font); cursor: pointer; }
  app-mail-app .msh-tag .mi { width: 14px; height: 14px; }
  app-mail-app .msh-tag--off { padding: 0 var(--em-sp-12); background: var(--em-c-tile-on-theirs); color: var(--em-c-ink2); }
  app-mail-app .msh-tags__none { color: var(--em-c-muted); font: var(--em-fw-regular) var(--em-fs-sub)/28px var(--em-font); }
  app-mail-app:not(.mail--desk) .msh-tag { height: 36px; line-height: 36px; }
  app-mail-app .msh :is(.msh-match, .msh-tag, .msh-about button):focus-visible { outline: 2px solid var(--em-c-accent); outline-offset: 1px; }
  @media (hover: hover) { app-mail-app .msh-match:hover { background: var(--em-c-hover); } }
`;

/** The one copy of the sheets' rules (rendered hidden by each sheet; encapsulation off). */
@Component({
  selector: 'app-crm-sheet-styles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: '',
  styles: SHEET_STYLES,
})
export class CrmSheetStyles {}

/**
 * Writing an internal note: something to remember about a party or inside a conversation, a call, a visit. Never
 * sent to anyone. The same form changes a note of one's own, or removes it.
 */
@Component({
  selector: 'app-crm-note-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'msh-host' },
  imports: [Sheet, Segmented, MailIcon, CrmSheetStyles],
  template: `
    <app-crm-sheet-styles />
    <app-sheet [title]="note() ? 'Notitie wijzigen' : 'Notitie'" [variant]="desktop.active() ? 'default' : 'ios'" (closed)="closed.emit()">
      <div body class="msh">
        @if (!note()) {
          <app-segmented [variant]="desktop.active() ? 'desk' : 'ios'" label="Soort notitie" [options]="kinds" [value]="kind()" (changed)="kind.set($any($event))" />
        }
        <!-- In the note's own colour: what is written here stays with us. -->
        <textarea #field class="msh-input msh-text msh-text--note" rows="5" maxlength="10000" aria-label="Notitie" [placeholder]="placeholder()" [value]="body()"
                  (input)="body.set($any($event.target).value)" (keydown)="key($event)"></textarea>
        <p class="msh-about msh-about--note"><app-mail-icon name="note" [size]="16" /><span>Alleen voor ons@if (party(); as about) {, bij <b>{{ about.name }}</b>}</span></p>
      </div>
      <div foot class="msh-foot">
        @if (note()) { <button class="mu-btn mu-btn--danger msh-foot__remove" type="button" [disabled]="saving()" (click)="remove()">Verwijderen</button> }
        <button class="mu-btn" type="button" [disabled]="saving()" (click)="closed.emit()">Annuleren</button>
        <button class="mu-btn mu-btn--accent" type="button" [disabled]="!body().trim() || saving()" (click)="save()">Bewaren</button>
      </div>
    </app-sheet>
  `,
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
      /* After the kit sheet's own first focus (a microtask of its first render, which would take the card or its ×) and
         after the text is drawn: the cursor in the field, at its end. */
      setTimeout(() => {
        const field = this.field()?.nativeElement;
        if (!field?.isConnected) return;
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
      });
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
  host: { class: 'msh-host' },
  imports: [Sheet, MailIcon, DateField, TimeField, CrmSheetStyles],
  template: `
    <app-crm-sheet-styles />
    <app-sheet [title]="task() ? 'Taak wijzigen' : 'Nieuwe taak'" [variant]="desktop.active() ? 'default' : 'ios'" (closed)="closed.emit()">
      <div body class="msh">
        <label class="msh-field">
          <span class="msh-label">Wat</span>
          <input #field class="msh-input" type="text" maxlength="300" autocomplete="off" placeholder="Bijvoorbeeld: terugbellen over de offerte" [value]="title()"
                 (input)="title.set($any($event.target).value)" (keydown.enter)="save()" />
        </label>
        <div class="msh-field">
          <span class="msh-label" id="crm-task-when">Wanneer</span>
          <div class="msh-days" role="group" aria-labelledby="crm-task-when">
            @for (choice of days; track choice.id) {
              <button class="mu-chip" type="button" [attr.aria-pressed]="dueOn() === (choice.date ?? '')" [attr.title]="choice.hint || null" (click)="pickDay(choice.date)">{{ choice.label }}</button>
            }
          </div>
          <div class="msh-when">
            <app-date-field [value]="dueOn()" (valueChange)="dueOn.set($event ?? '')" />
            <app-time-field label="Uur" [value]="dueTime()" [disabled]="!dueOn()" (valueChange)="dueTime.set($event ?? '')" />
          </div>
        </div>
        @if (staff().length > 1) {
          <label class="msh-field">
            <span class="msh-label">Voor wie</span>
            <select class="msh-input msh-select" [value]="assignee()" (change)="assignee.set($any($event.target).value)">
              @for (person of staff(); track person.username) { <option [value]="person.username" [selected]="person.username === assignee()">{{ person.displayName }}</option> }
            </select>
          </label>
        }
        @if (about(); as relation) {
          <p class="msh-about"><app-mail-icon name="relations" [size]="16" /><span>{{ partyLabel(relation) }} <b>{{ relation.name }}</b></span>
            @if (canPickParty()) { <button class="mu-btn mu-btn--quiet" type="button" (click)="about.set(null)">Wijzigen</button> }</p>
        } @else if (canPickParty()) {
          <div class="msh-field">
            <span class="msh-label">Relatie (mag leeg blijven)</span>
            <input class="msh-input" type="search" autocomplete="off" placeholder="Zoek klant, leverancier, prospect of contact" aria-label="Zoek een relatie" [value]="query()"
                   (input)="search($any($event.target).value)" />
            @if (matches().length) {
              <div class="msh-matches">
                @for (match of matches(); track match.type + ':' + match.id) {
                  <button class="msh-match" type="button" (click)="about.set(match); matches.set([]); query.set('')">{{ match.name }}<small>{{ partyLabel(match) }}</small></button>
                }
              </div>
            }
          </div>
        }
        <label class="msh-field">
          <span class="msh-label">Toelichting (mag leeg blijven)</span>
          <textarea class="msh-input msh-text msh-text--short" rows="2" maxlength="5000" [value]="detail()" (input)="detail.set($any($event.target).value)"></textarea>
        </label>
      </div>
      <div foot class="msh-foot">
        @if (task()) { <button class="mu-btn mu-btn--danger msh-foot__remove" type="button" [disabled]="saving()" (click)="remove()">Verwijderen</button> }
        <button class="mu-btn" type="button" [disabled]="saving()" (click)="closed.emit()">Annuleren</button>
        <button class="mu-btn mu-btn--accent" type="button" [disabled]="!title().trim() || saving()" (click)="save()">Bewaren</button>
      </div>
    </app-sheet>
  `,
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
      /* After the kit sheet's own first focus (a microtask of its first render) and after the title is drawn. */
      setTimeout(() => {
        const field = this.field()?.nativeElement;
        if (!field?.isConnected) return;
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
      });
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

/**
 * A text Claude wrote on a click (a conversation summed up, a briefing before a call): shown to read, and kept as an
 * internal note when the reader says so. The host asks the question and hands in what came back; nothing here is sent.
 */
@Component({
  selector: 'app-crm-ai-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'msh-host' },
  imports: [Sheet, MailIcon, Skeleton, CrmSheetStyles],
  template: `
    <app-crm-sheet-styles />
    <app-sheet [title]="heading()" [variant]="desktop.active() ? 'default' : 'ios'" (closed)="closed.emit()">
      <div body class="msh">
        @if (loading()) {
          <p class="msh-wait" role="status"><app-mail-icon name="sparkle" [size]="16" />Claude leest het na</p>
          <app-skeleton kind="lines" [rows]="4" />
        } @else if (error(); as message) {
          <p class="msh-error" role="alert">{{ message }}</p>
        } @else {
          <p class="msh-ai">{{ text() }}</p>
          @if (truncated()) { <p class="msh-about">Alleen het nieuwste deel is meegelezen.</p> }
        }
      </div>
      <div foot class="msh-foot">
        <button class="mu-btn" type="button" (click)="closed.emit()">Sluiten</button>
        @if (text() && !loading() && canKeep()) {
          <button class="mu-btn mu-btn--accent" type="button" [disabled]="keeping()" (click)="keep.emit(text())">Als notitie bewaren</button>
        }
      </div>
    </app-sheet>
  `,
})
export class CrmAiSheet {
  readonly desktop = inject(DesktopViewport);
  readonly heading = input.required<string>();
  readonly loading = input(false);
  readonly error = input<string | null>(null);
  readonly text = input('');
  readonly truncated = input(false);
  /** Whether "Als notitie bewaren" is offered, and whether that is running. */
  readonly canKeep = input(true);
  readonly keeping = input(false);
  readonly keep = output<string>();
  readonly closed = output<void>();
}

/**
 * The labels of a relation: the ones it carries (a tap takes one off), the ones other relations carry (a tap puts one
 * on), and a field for a new one. Saved as a whole.
 */
@Component({
  selector: 'app-crm-tag-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'msh-host' },
  imports: [Sheet, MailIcon, CrmSheetStyles],
  template: `
    <app-crm-sheet-styles />
    <app-sheet title="Labels" [variant]="desktop.active() ? 'default' : 'ios'" (closed)="closed.emit()">
      <div body class="msh">
        <div class="msh-field">
          <span class="msh-label">Op deze relatie</span>
          <div class="msh-tags">
            @for (tag of chosen(); track tag) {
              <button class="msh-tag" type="button" [attr.aria-label]="tag + ' weghalen'" (click)="remove(tag)">{{ tag }}<app-mail-icon name="close" [size]="14" /></button>
            } @empty { <span class="msh-tags__none">Nog geen labels.</span> }
          </div>
        </div>
        <label class="msh-field">
          <span class="msh-label">Nieuw label</span>
          <input #field class="msh-input" type="text" maxlength="40" autocomplete="off" placeholder="Bijvoorbeeld: bloemist, beurs 2026" [value]="typed()"
                 (input)="typed.set($any($event.target).value)" (keydown.enter)="add(); $event.preventDefault()" />
        </label>
        @if (others().length) {
          <div class="msh-field">
            <span class="msh-label">Bestaande labels</span>
            <div class="msh-tags">
              @for (tag of others(); track tag) { <button class="msh-tag msh-tag--off" type="button" (click)="put(tag)">{{ tag }}</button> }
            </div>
          </div>
        }
      </div>
      <div foot class="msh-foot">
        <button class="mu-btn" type="button" [disabled]="saving()" (click)="closed.emit()">Annuleren</button>
        <button class="mu-btn mu-btn--accent" type="button" [disabled]="saving()" (click)="save()">Bewaren</button>
      </div>
    </app-sheet>
  `,
})
export class CrmTagSheet {
  readonly desktop = inject(DesktopViewport);
  private readonly crm = inject(CrmApi);
  private readonly ui = inject(Ui);

  readonly party = input.required<InboxParty>();
  readonly tags = input<readonly string[]>([]);
  readonly saved = output<string[]>();
  readonly closed = output<void>();

  readonly chosen = signal<string[]>([]);
  readonly known = signal<string[]>([]);
  readonly typed = signal('');
  readonly saving = signal(false);
  readonly others = computed(() => {
    const have = new Set(this.chosen().map((tag) => tag.toLowerCase()));
    return this.known().filter((tag) => !have.has(tag.toLowerCase())).slice(0, 24);
  });

  constructor() {
    afterNextRender(() => {
      this.chosen.set([...this.tags()]);
      void this.crm.tags().then((all) => this.known.set(all.map((entry) => entry.tag)), () => undefined);
    });
  }

  add(): void {
    const tag = this.typed().trim().replace(/\s+/g, ' ');
    if (tag) this.put(tag);
    this.typed.set('');
  }

  put(tag: string): void {
    if (!this.chosen().some((entry) => entry.toLowerCase() === tag.toLowerCase())) this.chosen.update((tags) => [...tags, tag]);
  }

  remove(tag: string): void {
    this.chosen.update((tags) => tags.filter((entry) => entry !== tag));
  }

  async save(): Promise<void> {
    if (this.saving()) return;
    this.add();
    this.saving.set(true);
    try {
      const party = this.party();
      this.saved.emit(await this.crm.setTags(party.type, party.id, this.chosen()));
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De labels konden niet worden bewaard.'), 'err');
    } finally {
      this.saving.set(false);
    }
  }
}
