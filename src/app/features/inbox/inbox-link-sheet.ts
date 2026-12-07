import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import {
  InboxApi, type InboxPartyMatch, type InboxRemember, type InboxThreadDetail,
} from '../../core/api/inbox-api';
import { messageOf } from '../../core/api/errors';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { Icon } from '../../shared/icon';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { Sheet, Ui } from '../../shared/ui';
import { InboxAvatar } from './inbox-avatar';
import { PARTY_LABEL } from './inbox-model';

/** Mail providers whose addresses say nothing about the company behind them: no "whole domain" choice for these. */
const PUBLIC_DOMAIN = /^(gmail|googlemail|hotmail|outlook|live|msn|yahoo|icloud|me|aol|gmx|web|t-online|proton|protonmail|telenet|skynet|proximus|scarlet|ziggo|kpnmail|hetnet|home|planet|xs4all|orange|wanadoo|free|sfr|laposte|libero)\./i;

/**
 * "Koppelen": says which customer, supplier or prospect a conversation belongs to when the address was not known.
 * One search over all three, then how long the answer holds: for this address from now on (the default: the next
 * mail from this person lands with the same company by itself), for everyone at the company's own domain, or for
 * this conversation only.
 */
@Component({
  selector: 'app-inbox-link-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, Icon, Segmented, InboxAvatar],
  template: `
    <app-sheet title="Koppelen" [variant]="desktop.active() ? 'default' : 'ios'" (closed)="closed.emit()">
      <div body class="ibx-link">
        <div [class]="desktop.active() ? 'wk-search ibx-link__search' : 'ios-search__field ibx-link__search'">
          <app-icon name="search" [size]="desktop.active() ? 16 : 17" />
          <input #field type="search" autocomplete="off" enterkeyhint="search" placeholder="Zoek klant, leverancier of prospect"
                 aria-label="Zoek klant, leverancier of prospect" [value]="query()" (input)="search($any($event.target).value)" />
        </div>
        @if (error(); as message) { <p class="ibx-link__note ibx-link__note--error" role="alert">{{ message }}</p> }
        @if (matches().length) {
          <div class="ibx-link__list" role="listbox" aria-label="Gevonden">
            @for (match of matches(); track match.type + ':' + match.id) {
              <button class="ibx-link__row" type="button" role="option" [attr.aria-selected]="isPicked(match)" (click)="picked.set(match)">
                <app-inbox-avatar [name]="match.name" [party]="match.type" [size]="34" />
                <span class="ibx-link__body"><b>{{ match.name }}</b><small>{{ label(match) }}</small></span>
                @if (isPicked(match)) { <app-icon class="ibx-link__tick" name="tick" [size]="18" /> }
              </button>
            }
          </div>
        } @else if (searched() && !searching()) {
          <p class="ibx-link__note">Niets gevonden.</p>
        }
        @if (picked()) {
          <div class="ibx-link__keep">
            <span class="ibx-link__keep-label">Onthouden voor</span>
            <app-segmented [variant]="desktop.active() ? 'desk' : 'ios'" label="Onthouden voor" [options]="rememberOptions()" [value]="remember()"
                           (changed)="remember.set($any($event))" />
          </div>
        }
      </div>
      <div foot class="ibx-link__foot">
        <button class="btn ibx-link__new" type="button" [disabled]="saving()" (click)="create.emit()">Nieuwe klant</button>
        <button class="btn" type="button" [disabled]="saving()" (click)="closed.emit()">Annuleren</button>
        <button class="btn btn--primary" type="button" [disabled]="!picked() || saving()" (click)="save()">{{ saving() ? 'Koppelen…' : 'Koppelen' }}</button>
      </div>
    </app-sheet>
  `,
  styles: `
    .ibx-link { display: grid; gap: 12px; min-width: 0; }
    .ibx-link__search { position: relative; width: 100%; }
    .ibx-link__search.ios-search__field > app-icon { position: absolute; top: 50%; left: 10px; color: var(--muted); transform: translateY(-50%); pointer-events: none; }
    .ibx-link__search.ios-search__field input { width: 100%; height: 40px; padding: 0 12px 0 34px; border: 0; border-radius: 12px;
      background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink); font: inherit; font-size: 16px; outline: none; appearance: none; -webkit-appearance: none; }
    .ibx-link__list { display: grid; overflow: hidden; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }
    .ibx-link__row { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 56px; padding: 8px 14px; border: 0; border-top: 1px solid var(--line);
      background: transparent; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
    .ibx-link__row:first-child { border-top: 0; }
    .ibx-link__row[aria-selected='true'] { background: var(--rose-soft); }
    .ibx-link__row:focus-visible { outline: 2px solid var(--rose); outline-offset: -2px; }
    .ibx-link__body { display: grid; flex: 1; gap: 1px; min-width: 0; }
    .ibx-link__body b { overflow: hidden; font-size: 14.5px; font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
    .ibx-link__body small { overflow: hidden; color: var(--muted); font-size: 12.5px; text-overflow: ellipsis; white-space: nowrap; }
    .ibx-link__tick { flex: none; color: var(--rose-dark); }
    .ibx-link__note { margin: 4px 2px; color: var(--muted); font-size: 13.5px; }
    .ibx-link__note--error { color: var(--danger); }
    .ibx-link__keep { display: grid; gap: 6px; }
    .ibx-link__keep-label { color: var(--muted); font-size: 12.5px; font-weight: 600; }
    .ibx-link__keep app-segmented { width: 100%; }
    .ibx-link__foot { display: flex; justify-content: flex-end; gap: 10px; width: 100%; }
    .ibx-link__new { margin-right: auto; }
    @media (hover: hover) { .ibx-link__row:hover { background: var(--surface-2); } .ibx-link__row[aria-selected='true']:hover { background: var(--rose-soft); } }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .ibx-link__foot { flex-wrap: wrap; }
      .ibx-link__foot .btn { flex: 1; min-height: 44px; }
      .ibx-link__new { flex-basis: 100%; margin-right: 0; }
      .ibx-link__row { min-height: 60px; }
    }
  `,
})
export class InboxLinkSheet {
  readonly desktop = inject(DesktopViewport);
  private readonly api = inject(InboxApi);
  private readonly ui = inject(Ui);

  readonly thread = input.required<InboxThreadDetail>();
  readonly linked = output<InboxThreadDetail>();
  /** The person who wrote is nobody we know yet: the host opens a new customer with their name and address. */
  readonly create = output<void>();
  readonly closed = output<void>();
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

  readonly query = signal('');
  readonly matches = signal<InboxPartyMatch[]>([]);
  readonly picked = signal<InboxPartyMatch | null>(null);
  readonly remember = signal<InboxRemember>('ADDRESS');
  readonly searching = signal(false);
  readonly searched = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  private timer: ReturnType<typeof setTimeout> | undefined;
  private version = 0;

  /** The company's own domain of the person who wrote, or null for a public mail provider. */
  private readonly domain = computed(() => {
    const email = this.thread().counterpartEmail;
    const domain = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
    return domain && !PUBLIC_DOMAIN.test(domain) ? domain : null;
  });

  readonly rememberOptions = computed<SegmentOption[]>(() => {
    const domain = this.domain();
    return [
      { id: 'ADDRESS', label: 'Dit adres' },
      ...(domain ? [{ id: 'DOMAIN', label: `@${domain}` }] : []),
      { id: 'NONE', label: 'Alleen nu' },
    ];
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
    /* A desk types at once; a phone keeps its keyboard down until the field is touched. */
    afterNextRender(() => { if (this.desktop.active()) this.field()?.nativeElement.focus(); });
  }

  label(match: InboxPartyMatch): string {
    return [PARTY_LABEL[match.type], match.meta, match.email].filter(Boolean).join(' · ');
  }

  isPicked(match: InboxPartyMatch): boolean {
    const picked = this.picked();
    return !!picked && picked.type === match.type && picked.id === match.id;
  }

  search(value: string): void {
    this.query.set(value);
    clearTimeout(this.timer);
    const text = value.trim();
    if (text.length < 2) {
      this.version++;
      this.matches.set([]);
      this.searched.set(false);
      this.searching.set(false);
      return;
    }
    this.searching.set(true);
    this.timer = setTimeout(() => void this.run(text), 220);
  }

  private async run(text: string): Promise<void> {
    const version = ++this.version;
    try {
      const matches = await this.api.parties(text);
      if (version !== this.version) return;
      this.matches.set(matches);
      this.error.set(null);
      /* A choice that fell out of the list is no choice any more. */
      if (this.picked() && !matches.some((match) => this.isPicked(match))) this.picked.set(null);
    } catch (failure: unknown) {
      if (version !== this.version) return;
      this.error.set(messageOf(failure, 'Zoeken is niet gelukt.'));
    } finally {
      if (version === this.version) {
        this.searching.set(false);
        this.searched.set(true);
      }
    }
  }

  async save(): Promise<void> {
    const party = this.picked();
    if (!party || this.saving()) return;
    this.saving.set(true);
    try {
      const detail = await this.api.link(this.thread().id, { type: party.type, id: party.id }, this.remember());
      this.ui.toast(`Gekoppeld aan ${party.name}`);
      this.linked.emit(detail);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Koppelen is niet gelukt.'), 'err');
    } finally {
      this.saving.set(false);
    }
  }
}
