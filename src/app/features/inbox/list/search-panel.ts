import { FileHold, MailFileShare } from '../ui/mail-file-share';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterRenderEffect, computed, effect, inject, input, signal, untracked,
} from '@angular/core';
import { saveBlob } from '../../../core/api/download';
import { ChatApi, type ChatListQuery } from '../../../core/api/chat-api';
import { RouterLink } from '@angular/router';
import { KINDS } from '../mail-store';
import { messageOf } from '../../../core/api/errors';
import { InboxApi, type InboxAttachment } from '../../../core/api/inbox-api';
import { DateField } from '../../../shared/date-field';
import { Ui } from '../../../shared/ui';
import { MailMedia } from '../chat/mail-media';
import { MailSearch, MailSearchApi, brusselsDay, fileDay, fileKind, monthPeriod, periodOf, type FileKind, type FoundFile, type SearchShow } from '../data/search-api';
import type { InboxPage } from '../inbox-page';
import { markWords, searchWords } from '../inbox-model';
import { MailIcon, type MailIconName } from '../ui/mail-icon';
import { markCut } from '../ui/mail-kit';

/** Tiles in the Bestanden group beside the chats; "Alle bestanden" shows the whole list. */
const TILES = 6;
/** A page of the whole list. */
const PAGE = 40;
/** The words typed settle this long before the files are asked (as the chats are). */
const SETTLE_MS = 260;

const KIND_WORD: Readonly<Record<FileKind, string>> = { PDF: 'PDF', IMAGE: "Foto's", DOC: 'Documenten', SHEET: 'Rekenbladen', OTHER: 'Overige' };
const KIND_GLYPH: Readonly<Record<FileKind, MailIconName>> = { PDF: 'pdf', IMAGE: 'image', DOC: 'file', SHEET: 'file', OTHER: 'file' };

interface Tile {
  file: FoundFile;
  kind: FileKind;
  parts: { text: string; hit: boolean }[];
  meta: string;
  label: string;
}

/**
 * The search panel of the Chats list (UX round after round 9, 2026-12-10; plan section 4): a lazy chunk the list mounts
 * while it searches, in three places of the list's scroller (`part`):
 * - 'chips': under the field, in the chip bar's one sideways row: what Claude understood (a person, removable), then
 *   Alles · Bestanden · Foto's · PDF · Van mij · Van hen · the date chip (Deze maand, Vorige maand, Kies… with two
 *   dd/mm/jjjj fields). Without the server's `files`: Alles · Van mij · Van hen only;
 * - 'top': above the chats: the date choices while open and Claude's one line;
 * - 'files': after the chats, before In Meldingen: "Bestanden", up to 6 tiles (a thumb or the type's mark, the name with
 *   the found words marked, 'naam · 3 nov'); a tile opens the file as the chat does (GET /attachments/{id}), "In chat
 *   tonen" opens its chat at that mail; "Alle bestanden" (or a type chip) shows the whole list with paging;
 * - 'ask': the last row, "Zoek met Claude", once the words are 3 or more (capabilities `ai-search` and
 *   `ai-search-query-only`, B4: only the question goes to Claude). Nothing found: the empty list's filled button instead.
 * The state is the place's (MailSearch, provided by InboxPage); the words stay the field's. File tiles and the ask row
 * carry data-walk: the list's ↑ ↓ walk and Enter reach them. Measures of its own (search-panel.scss).
 */
@Component({
  selector: 'app-mail-search-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [MailIcon, DateField, FileHold, RouterLink],
  styleUrl: './search-panel.scss',
  host: { '[class]': "'sp sp--' + part()" },
  template: `
    @switch (part()) {
      @case ('chips') {
        @if (relationLabel(); as label) {
          <button class="mu-chip" type="button" aria-pressed="true" [attr.aria-label]="label + ' niet meer als filter'"
                  (click)="dropRelation()">{{ label }}<app-mail-icon name="close" [size]="14" /></button>
        }
        <!-- What narrows the search stands first, each takes itself away: Claude's person, the period. -->
        @if (find.person(); as person) {
          <button class="mu-chip" type="button" aria-pressed="true" [attr.aria-label]="person + ' niet meer als filter'" (click)="dropPerson()">
            {{ person }}<app-mail-icon name="close" [size]="14" /></button>
        }
        @if (find.files() && find.period(); as period) {
          <button class="mu-chip" type="button" aria-pressed="true" [attr.aria-label]="period.label + ' niet meer als filter'" (click)="dropPeriod()">
            {{ period.label }}<app-mail-icon name="close" [size]="14" /></button>
        }
        <button class="mu-chip" type="button" [attr.aria-pressed]="!find.filesOnly()" (click)="setShow('ALL')">Alles</button>
        @if (find.files()) {
          <button class="mu-chip" type="button" [attr.aria-pressed]="lookup() ? find.filesOnly() : find.show() === 'FILES'" (click)="setShow('FILES')">Bestanden@if (total(); as n) {<i>{{ n > 499 ? '500+' : n }}</i>}</button>
        }
        @if (find.files() && (!lookup() || find.filesOnly())) {
          <button class="mu-chip" type="button" [attr.aria-pressed]="find.show() === 'IMAGE'" (click)="setShow('IMAGE')">Foto's</button>
          <button class="mu-chip" type="button" [attr.aria-pressed]="find.show() === 'PDF'" (click)="setShow('PDF')">PDF</button>
          @if (lookup()) {
            <button type="button" class="mu-chip" [attr.aria-pressed]="find.show() === 'DOC'" (click)="setShow('DOC')">Documenten</button>
            <button type="button" class="mu-chip" [attr.aria-pressed]="find.show() === 'SHEET'" (click)="setShow('SHEET')">Rekenbladen</button>
          }
          @if (oddKind(); as kind) {
            <button class="mu-chip" type="button" aria-pressed="true" (click)="setShow('FILES')">{{ kindWord(kind) }}<app-mail-icon name="close" [size]="14" /></button>
          }
        }
        @if (lookup()) {
          <button class="mu-chip" type="button" [attr.aria-expanded]="extra()" [attr.aria-pressed]="extra() || !!find.direction()"
                  (click)="extra.set(!extra())"><app-mail-icon name="filter" [size]="15" />Filters</button>
        }
        @if (!lookup() || extra()) {
          <button class="mu-chip" type="button" [attr.aria-pressed]="find.direction() === 'OUT'" (click)="toggleDirection('OUT')">Van mij</button>
          <button class="mu-chip" type="button" [attr.aria-pressed]="find.direction() === 'IN'" (click)="toggleDirection('IN')">Van hen</button>
          @if (!place().automatic() && place().show() !== 'TO_ANSWER') {
            <a class="mu-chip" routerLink="/mail" [queryParams]="{ toon: 'beantwoorden' }" queryParamsHandling="merge" [replaceUrl]="true">Te beantwoorden</a>
          }
          @if (find.files() && !find.period()) {
            <button class="mu-chip" type="button" aria-haspopup="true" [attr.aria-expanded]="find.choosing()" [attr.aria-pressed]="find.choosing()"
                    (click)="find.choosing.set(!find.choosing())">
              Datum<app-mail-icon name="down" [size]="14" /></button>
          }
        }
      }
      @case ('top') {
        @if (find.smart(); as intent) {
          <div class="sp-understood">
            <span>Slim zoeken@if (intent.words) { · <strong>{{ intent.words }}</strong>}</span>
            <button type="button" (click)="place().literalSearch()">Zoek letterlijk</button>
          </div>
        }
        @if (find.choosing()) {
          <div class="sp-dates" role="group" aria-label="Periode">
            <button class="mu-chip" type="button" (click)="setMonth('this')">Deze maand</button>
            <button class="mu-chip" type="button" (click)="setMonth('last')">Vorige maand</button>
            <button class="mu-chip" type="button" [attr.aria-pressed]="picking()" (click)="picking.set(!picking())">Kies…</button>
          </div>
          @if (picking()) {
            <div class="sp-pick">
              <label class="sp-pick__field"><span>Van</span><app-date-field [(value)]="from" /></label>
              <label class="sp-pick__field"><span>Tot</span><app-date-field [(value)]="to" /></label>
              <button class="mu-btn mu-btn--accent" type="button" [disabled]="!from() && !to()" (click)="setChosen()">Toon</button>
            </div>
          }
        }
        @if (find.note()) { <p class="sp-note">{{ find.note() }}</p> }
      }
      @case ('files') {
        @if (find.files() && busy() && !answered()) {
          <div class="mu-skel ml-file-skeleton" role="status" aria-label="Bestanden zoeken"><i></i><i></i><i></i></div>
        }
        @if (find.files() && (tiles().length || ((find.filesOnly() || hasMore()) && answered()))) {
          <section class="ml-group sp-files" aria-labelledby="sp-files-title" [attr.aria-busy]="busy()">
            <h2 class="ml-group__head" id="sp-files-title">Bestanden</h2>
            @for (t of tiles(); track t.file.id) {
              <div class="sp-tile">
                <button class="sp-tile__open" type="button" data-walk [attr.aria-label]="t.label" [disabled]="opening() === t.file.id" (click)="open(t.file)" (fileHold)="fileMenu(t.file, $event)">
                  <span class="sp-mark" [attr.data-kind]="t.kind">
                    @if (thumbs()[t.file.id]; as url) { <img [src]="url" alt="" loading="lazy" decoding="async" /> }
                    @else { <app-mail-icon [name]="glyph(t.kind)" [size]="20" /> }
                  </span>
                  <span class="sp-tile__text">
                    <span class="sp-tile__name">@for (part of t.parts; track $index) {@if (part.hit) {<mark>{{ part.text }}</mark>} @else {<span>{{ part.text }}</span>}}</span>
                    <span class="sp-tile__meta">{{ t.meta }}</span>
                  </span>
                </button>
                <button class="sp-tile__chat" type="button" [attr.aria-label]="'In chat tonen: ' + t.file.chatName" (click)="showInChat(t.file)">Open mail</button>
              </div>
            } @empty {
              <p class="sp-none">{{ hasMore() ? 'Nog geen overeenkomst op deze pagina.' : 'Geen bestanden gevonden.' }}
                @if (!hasMore() && find.asked() && place().searching()) {
                  <!-- Fix round (F9): Claude's question found no files: the same question in the mails, one press. -->
                  <button class="sp-wider" type="button" (click)="wider()">Ook in berichten</button>
                }</p>
            }
            @if (!find.filesOnly() && (total() > tiles().length || hasMore())) {
              <div class="ml-more"><button class="mu-btn" type="button" (click)="setShow('FILES')">Alle bestanden</button></div>
            } @else if (find.filesOnly() && hasMore()) {
              <div class="ml-more">
                @if (busy()) { <span class="ml-more__busy" role="status" aria-label="Meer bestanden laden"></span> }
                @else { <button class="mu-btn" type="button" (click)="more()">Meer laden</button> }
              </div>
            }
          </section>
        }
      }
      @case ('ask') {
        @if (askable()) {
          <button class="sp-ask" type="button" data-walk [disabled]="find.asking()" (click)="place().askClaude()">
            <span class="sp-ask__mark" aria-hidden="true"><app-mail-icon name="sparkle" [size]="18" /></span>
            <span class="sp-ask__text">{{ find.asking() ? 'Claude leest mee…' : 'Zoek met Claude' }}</span>
          </button>
        }
      }
    }
  `,
})
export class SearchPanel {
  readonly lookup = input(false);
  readonly extra = signal(false);
  readonly part = input.required<'chips' | 'top' | 'files' | 'ask'>();
  readonly place = input.required<InboxPage>();

  readonly find = inject(MailSearch);
  private readonly api = inject(MailSearchApi);
  private readonly chats = inject(ChatApi);
  readonly relationLabel = computed(() => this.place().kind() === 'ALL'
    ? KINDS.find(kind => kind.id === this.find.relationship())?.label : null);
  private readonly inbox = inject(InboxApi);
  private readonly fileShare = inject(MailFileShare);
  private readonly media = inject(MailMedia);
  private readonly ui = inject(Ui);

  /* ------------------------------------------------------------ the files (part 'files' asks; every part reads) */

  private readonly found = signal<FoundFile[]>([]);
  private readonly cursor = signal<string | null>(null);
  private readonly statusCursor = signal<string | null>(null);
  private readonly eligible = signal<Set<string> | null>(null);
  private readonly matches = computed(() => {
    const keys = this.eligible();
    return this.found().filter(file => (!keys || keys.has(file.chatKey)) && !this.place().isHiddenKey(file.chatKey));
  });
  readonly hasMore = computed(() => !!this.cursor() || (!!this.statusCursor() && this.matches().length < this.found().length));
  readonly total = computed(() => this.find.fileTotal());
  readonly busy = this.find.fileBusy;
  /** The question of the files in view has been answered (an empty answer then says so). */
  readonly answered = signal(false);
  readonly opening = signal<number | null>(null);
  readonly thumbs = signal<Record<number, string>>({});
  private version = 0;
  private asked = '';

  readonly tiles = computed<Tile[]>(() => {
    const words = this.find.fileQuery(this.place().query()).q ?? '';
    const today = brusselsDay();
    const files = this.find.filesOnly() ? this.matches() : this.matches().slice(0, TILES);
    return files.map((file) => {
      const kind = fileKind(file);
      const who = file.direction === 'OUT' ? 'Ik' : file.fromName || file.chatName;
      const meta = `${who} · ${fileDay(file.at, today)}`;
      return { file, kind, parts: markWords(file.fileName, words), meta, label: `${file.fileName}, ${file.chatName}, ${meta}` };
    });
  });

  /** Claude's kind that has no chip of its own (documents, sheets, others). */
  readonly oddKind = computed(() => {
    const show = this.find.show();
    return show === 'OTHER' || (!this.lookup() && (show === 'DOC' || show === 'SHEET')) ? show : null;
  });

  /**
   * The words to ask Claude about: 3 or more, not what Claude already answered. When they found nothing at all, the
   * empty list itself asks (fix round, F9), so this row steps aside.
   */
  readonly askable = computed(() => {
    if (!this.find.ai()) return null;
    const place = this.place();
    if (place.ready() && !place.loading() && !place.rows().length && !place.hits().length && !place.notices().length && !this.find.fileTotal()) return null;
    const field = searchWords(this.place().query());
    if (field.split(/\s+/).length < 3) return null;
    const asked = this.find.asked();
    return asked && asked.field === this.place().query() ? null : field;
  });

  /* the date choices */
  readonly picking = signal(false);
  readonly from = signal('');
  readonly to = signal('');

  constructor() {
    const destroyRef = inject(DestroyRef);
    /* The chips' row fades at its end while there are more chips than it shows (fix round, F5: these chips arrive
       after the row was measured, so the row is measured again when they change). */
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    afterRenderEffect(() => {
      if (this.part() !== 'chips') return;
      this.find.show();
      this.find.direction();
      this.find.period();
      this.find.person();
      this.total();
      markCut(host.nativeElement.parentElement);
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    effect(() => {
      if (this.part() !== 'files') return;
      const files = this.find.files();
      const query = { ...this.find.fileQuery(this.place().query()), ...this.scope() };
      const filter = this.statusQuery();
      const filesOnly = this.find.filesOnly();
      const searching = this.place().searching();
      untracked(() => {
        const key = JSON.stringify([query, filesOnly, filter]);
        /* Words (or Claude's person or chat) ask for files; without words only the files view does (fix round, F8:
           the newest files of every chat). */
        const wordless = !query.q && !query.person && !query.chat;
        if (!files || (searching ? wordless && !filesOnly : !filesOnly)) {
          clearTimeout(timer);
          this.version++;
          this.asked = '';
          this.found.set([]);
          this.cursor.set(null);
          this.statusCursor.set(null);
          this.eligible.set(null);
          this.busy.set(false);
          this.find.fileTotal.set(0);
          this.answered.set(false);
          return;
        }
        if (key === this.asked) return;
        clearTimeout(timer);
        this.version++;
        this.found.set([]);
        this.cursor.set(null);
        this.statusCursor.set(null);
        this.find.fileTotal.set(0);
        this.answered.set(false);
        this.busy.set(true);
        const delay = this.asked ? SETTLE_MS : 0;
        this.asked = key;
        timer = setTimeout(() => void this.load(query, filesOnly, filter), delay);
      });
    });
    destroyRef.onDestroy(() => {
      clearTimeout(timer);
      this.version++;
      if (this.part() === 'files') { this.find.fileTotal.set(0); this.busy.set(false); }
    });
  }

  /**
   * What still narrows the list narrows the files too (fix round): one mailbox, a kind of relation. Meldingen is not a
   * kind of relation: its files are those of every chat.
   */
  private readonly scope = computed(() => {
    const place = this.place();
    const kind = place.kind();
    return { mailboxId: place.mailboxId() ?? undefined,
      chatKind: kind === 'ALL' ? this.find.relationship() ?? undefined : kind === 'NOTIFICATIONS' ? undefined : kind };
  });

  // /files has no response status. Intersect the two authorised feeds by
  // chat key, advancing both cursors explicitly rather than filtering page one.
  private readonly statusQuery = computed<ChatListQuery | null>(() => {
    const filter = this.place().show();
    if (filter === 'ALL' || this.place().automatic()) return null;
    const scope = this.scope();
    return { scope: 'people', filter, kind: scope.chatKind ?? 'ALL', mailboxId: scope.mailboxId, limit: 100 };
  });

  private async load(query: ReturnType<MailSearch['fileQuery']>, filesOnly: boolean, filter: ChatListQuery | null): Promise<void> {
    const version = ++this.version;
    this.busy.set(true);
    try {
      const [page, statuses] = await Promise.all([
        this.api.files({ ...query, limit: filesOnly || filter ? PAGE : TILES }),
        filter ? this.chats.list(filter) : null,
      ]);
      if (version !== this.version) return;
      this.eligible.set(statuses ? new Set(statuses.items.map(row => row.key)) : null);
      this.statusCursor.set(statuses?.nextCursor ?? null);
      this.found.set(page.items ?? []);
      this.cursor.set(page.nextCursor);
      this.find.fileTotal.set(statuses || this.place().hidden.addresses().size ? this.matches().length : page.total ?? page.items?.length ?? 0);
      this.answered.set(true);
      this.thumbsFor(this.matches());
    } catch (failure: unknown) {
      if (version !== this.version) return;
      /* The chats and mails still stand; the files say nothing this time (a later word asks again). */
      this.found.set([]);
      this.find.fileTotal.set(0);
      this.asked = '';
      this.answered.set(false);
      this.ui.toast(messageOf(failure, 'De bestanden konden niet worden gezocht.'), 'err');
    } finally {
      if (version === this.version) this.busy.set(false);
    }
  }

  async more(): Promise<void> {
    const cursor = this.cursor();
    const statusCursor = this.statusCursor();
    const filter = this.statusQuery();
    if (!this.hasMore() || this.busy()) return;
    const version = this.version;
    this.busy.set(true);
    try {
      const [page, statuses] = await Promise.all([
        cursor ? this.api.files({ ...this.find.fileQuery(this.place().query()), ...this.scope(), cursor, limit: PAGE }) : null,
        statusCursor && filter ? this.chats.list({ ...filter, cursor: statusCursor }) : null,
      ]);
      if (version !== this.version) return;
      const prior = new Set(this.matches().map(file => file.id));
      if (statuses) this.eligible.set(new Set([...(this.eligible() ?? []), ...statuses.items.map(row => row.key)]));
      this.statusCursor.set(statuses?.nextCursor ?? null);
      if (page) this.found.update((before) => [...before, ...page.items.filter(file => !before.some(known => known.id === file.id))]);
      this.cursor.set(page?.nextCursor ?? null);
      if (filter || this.place().hidden.addresses().size) this.find.fileTotal.set(this.matches().length);
      this.thumbsFor(this.matches().filter(file => !prior.has(file.id)));
    } catch (failure: unknown) {
      if (version !== this.version) return;
      this.ui.toast(messageOf(failure, 'Meer bestanden konden niet worden geladen.'), 'err');
    } finally {
      if (version === this.version) this.busy.set(false);
    }
  }

  /** Pictures and PDFs with a server thumbnail get it (MailMedia: the same reads and URLs as the chat's). */
  private thumbsFor(files: FoundFile[]): void {
    for (const file of files) {
      const kind = fileKind(file);
      if (kind !== 'IMAGE' && !(kind === 'PDF' && file.thumb)) continue;
      void this.media.thumb(file as unknown as InboxAttachment, 's').then((url) => {
        if (url) this.thumbs.update((all) => ({ ...all, [file.id]: url }));
      });
    }
  }

  /* ------------------------------------------------------------ what the chips and tiles do */

  setShow(show: SearchShow): void {
    if (show === 'ALL' && this.find.smart()?.words === '') {
      this.place().literalSearch(true);
      return;
    }
    this.find.show.set(show);
  }

  dropRelation(): void {
    this.find.relationship.set(null);
    void this.place().reload();
  }

  toggleDirection(direction: 'IN' | 'OUT'): void {
    this.find.direction.update((now) => (now === direction ? null : direction));
  }

  /**
   * "Ook in berichten": the question that found no files looks in the chats and mails instead; Claude's person joins
   * the words there (the chats search reads names as words), the period and the direction stay.
   */
  wider(): void {
    const place = this.place();
    const words = place.query().trim();
    const person = this.find.person();
    const asked = this.find.asked();
    this.setShow('ALL');
    if (person && !words.toLowerCase().includes(person.toLowerCase())) {
      const field = `${words} ${person}`.trim();
      if (asked) this.find.asked.set({ field, words: asked.words });
      place.search(field);
    }
  }

  dropPerson(): void {
    this.find.person.set(null);
    this.find.chat.set(null);
    this.find.note.set('');
  }

  dropPeriod(): void {
    this.find.period.set(null);
  }

  setMonth(which: 'this' | 'last'): void {
    this.find.period.set(monthPeriod(which));
    this.closeDates();
  }

  setChosen(): void {
    const [from, to] = [this.from() || null, this.to() || null];
    this.find.period.set(periodOf(from && to && from > to ? to : from, from && to && from > to ? from : to));
    this.closeDates();
  }

  private closeDates(): void {
    this.find.choosing.set(false);
    this.picking.set(false);
  }

  kindWord(kind: FileKind): string {
    return KIND_WORD[kind];
  }

  glyph(kind: FileKind): MailIconName {
    return KIND_GLYPH[kind];
  }

  /** A long press or right-click on a tile: Delen and Downloaden. */
  fileMenu(file: FoundFile, at: Element | { x: number; y: number }): void {
    void this.fileShare.menu(file, at, () => void this.open(file));
  }

  /** A tile opens its file as a chat's file does: the bytes through GET /attachments/{id}, saved under its name. */
  async open(file: FoundFile): Promise<void> {
    if (this.opening() !== null) return;
    this.opening.set(file.id);
    try {
      saveBlob(await this.inbox.attachment(file.id), file.fileName);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Het bestand kon niet worden opgehaald.'), 'err');
    } finally {
      this.opening.set(null);
    }
  }

  showInChat(file: FoundFile): void {
    this.place().openRowChat(file.chatKey, file.messageId);
  }
}
