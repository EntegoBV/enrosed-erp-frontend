import { DOCUMENT } from '@angular/common';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { Signal } from '@angular/core';
import type { ChatKey, ChatMessage, ChatSubject } from '../../../core/api/chat-api';
import type { InboxAttachment } from '../../../core/api/inbox-api';
import { CrmApi } from '../../../core/api/crm-api';
import type { InboxPartyType } from '../../../core/api/inbox-api';
import { Auth } from '../../../core/api/auth';
import { messageOf } from '../../../core/api/errors';
import { DuoCanvas } from '../../../core/platform/duo-canvas';
import { guessLanguage } from '../chat-language';
import { AiApi, type AiDraftRequest, type AiOptions, type AiTask } from '../data/ai-api';
import { MailLayout } from '../mail-layout';
import { MailStore } from '../mail-store';
import type { MailStep } from './mail-step';

/** The five actions (ai-ontwerp 5.2), in their fixed order. */
export type ClaudeAction = 'REPLY' | 'IMPROVE' | 'TRANSLATE' | 'SUMMARY' | 'PLAN';
/** An adjustment on a result (5.6): Korter, Formeler, Vriendelijker, Zelf zeggen. */
export type ClaudeTweak = 'SHORTER' | 'FORMAL' | 'FRIENDLY' | 'WISH';
/** Where the panel stands (5.5): a third column, the list's seat, the open Duo's left or lower page, a sheet, a side sheet. */
export type ClaudePlace = 'beside' | 'list' | 'page' | 'lower' | 'sheet' | 'side';
export type ClaudeView = 'home' | 'result' | 'summary' | 'card';

/** A step's card in the panel (ai-ontwerp 5.3, 5.8): the invoice, TICA, or a dossier. Works without AI. */
export interface ClaudeCard {
  kind: 'bill' | 'tica' | 'dossier';
  mail: ChatMessage;
  step: MailStep;
}
export type ClaudeScope = 'topic' | 'relation';

/** What the writing bar of the open chat gives the panel (ChatComposer is this). */
export interface ClaudeWriter {
  readonly body: Signal<string>;
  readonly targetSubject: Signal<ChatSubject | null>;
  /** There is a mail from them in the subject: Antwoord is offered. */
  readonly canAnswer: Signal<boolean>;
  /** The other side's language when it is not Dutch; null when nobody can tell. */
  readonly chatLanguage: Signal<string | null>;
  /** The gaps an earlier Gebruiken left that still stand in the field: Claude's, not his own square brackets. */
  givenGaps(): string[];
  /** Puts Claude's text in the field (Gebruiken); the field's line tells what it is and gives the earlier text back. */
  useClaude(given: ClaudeGiven): void;
}

/** What Gebruiken hands the writing bar. */
export interface ClaudeGiven {
  text: string;
  kind: 'concept' | 'improved' | 'translated';
  /** Two letters: the language the text is in. */
  language: string | null;
  /** The gaps Claude left (`[laadreferentie]`): the cursor goes to the first, Versturen asks about them. */
  gaps: string[];
  /** An answer's conversation: an empty field goes there first. */
  threadId: number | null;
}

/** The chat or relation the panel is about (InboxChat, a relation card on its own page). */
export interface ClaudeHost {
  /** A chat's key, or `rel:<type>:<id>`: what is kept belongs to it. */
  readonly id: string;
  readonly chatKey: ChatKey | null;
  readonly ai: Signal<boolean>;
  /** "Joris · Customs query HLXU5614226" */
  readonly context: Signal<string>;
  /** The conversation Claude reads (the writer's, else the chat's newest); null for a relation alone. */
  readonly threadId: Signal<number | null>;
  readonly relation: Signal<{ type: InboxPartyType; id: number } | null>;
  /** The newest mail of the chat (its id): a kept summary of an older state says "Er is nieuwere mail.". */
  readonly newest: Signal<number | null>;
  readonly writer: Signal<ClaudeWriter | null>;
  readonly canNote: Signal<boolean>;
  readonly canPlan: Signal<boolean>;
  /** The note and task forms, filled in: he saves them. */
  note(text: string): void;
  task(text: string): void;
  /** Inplannen: the agenda form filled in from this chat. */
  plan(): void;
  /** A file of a mail, as the chat opens it. */
  openFile(file: InboxAttachment): void;
}

/** One text Claude gave. */
export interface ClaudeVersion {
  text: string;
  dutch: string | null;
  language: string | null;
  truncated: boolean;
  gaps: string[];
}

/** An Antwoord, Verbeterd or Vertaling with its versions. */
export interface ClaudeResult {
  action: 'REPLY' | 'IMPROVE' | 'TRANSLATE';
  threadId: number | null;
  /** The field's text when it was asked: a change since is "Je tekst is gewijzigd.". */
  base: string;
  /** What he typed in "Wat moet erin?". */
  notes: string;
  versions: ClaudeVersion[];
  shown: number;
  /** The choices it was made with: a change makes Opnieuw the filled button. */
  stamp: string;
  /** The chat's newest mail when it was asked. */
  newest: number | null;
}

export interface ClaudeSummary {
  text: string;
  truncated: boolean;
  at: number;
  newest: number | null;
  /** The conversation it sums up (null for a relation). */
  threadId: number | null;
}

/** A question on its way. */
interface Run {
  label: string;
  action: ClaudeAction;
  /** The streamed text so far ('' until the first words). */
  text: string;
  slow: boolean;
}

export interface ClaudeFault {
  message: string;
  retry: boolean;
}

/** What one chat or relation keeps while the app is open (ai-ontwerp 5.5, 5.7: until newer mail or logout). */
interface Kept {
  view: ClaudeView;
  result: ClaudeResult | null;
  scope: ClaudeScope;
  summaries: Partial<Record<ClaudeScope, ClaudeSummary>>;
  /** Engels | Nederlands: the Dutch reading is shown. */
  dutch: boolean;
}

/** The choice line, remembered per user on this device. */
export interface ClaudeChoices {
  /** Two letters; null: the language of the mail. */
  language: string | null;
  formal: boolean;
  history: boolean;
  erp: boolean;
  notes: boolean;
}

const DEFAULTS: ClaudeChoices = { language: null, formal: true, history: true, erp: true, notes: false };
const STORE = 'enrosed.mail.claude.v2.';
const REFUSED = 'Claude schrijft hier niets over. Schrijf dit antwoord zelf.';
const SLOW_MS = 10_000;

/** The languages Andere… lists when the server gives none, names in Dutch. */
export const LANGUAGES: readonly { code: string; name: string }[] = [
  { code: 'nl', name: 'Nederlands' }, { code: 'en', name: 'Engels' }, { code: 'fr', name: 'Frans' }, { code: 'de', name: 'Duits' },
  { code: 'es', name: 'Spaans' }, { code: 'it', name: 'Italiaans' }, { code: 'pt', name: 'Portugees' }, { code: 'pl', name: 'Pools' },
  { code: 'tr', name: 'Turks' }, { code: 'el', name: 'Grieks' },
];

/** "Engels" for en; the code in capitals for one the list does not name. */
export function languageWord(code: string | null | undefined): string {
  if (!code) return '';
  const lower = code.toLowerCase();
  return LANGUAGES.find((entry) => entry.code === lower)?.name ?? code.toUpperCase();
}

/** The `[ … ]` Claude writes where it does not know something; only those it wrote itself count (5.6). */
export function gapsIn(text: string, before: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/\[[^[\]\n]{2,60}\]/g)) if (!before.includes(match[0])) found.add(match[0]);
  return [...found];
}

/**
 * Claude's state in Mail (ai-ontwerp 5.5, "the state does not live in the window"): which chat it is about, what is
 * open, a question on its way, the results and summaries kept per chat and relation, the choices. The panel only draws
 * this: turning, folding and unfolding change its place and nothing else; a running question goes on.
 * Nothing leaves by itself: results reach the writing field only through Gebruiken, notes and tasks through their forms.
 */
@Injectable({ providedIn: 'root' })
export class ClaudeDesk {
  private readonly api = inject(AiApi);
  private readonly crm = inject(CrmApi);
  private readonly auth = inject(Auth);
  private readonly store = inject(MailStore);
  private readonly layout = inject(MailLayout);
  private readonly canvas = inject(DuoCanvas);
  private readonly doc = inject(DOCUMENT);

  /** The chat or relation on screen that the panel can be about. */
  readonly host = signal<ClaudeHost | null>(null);
  readonly open = signal(false);
  /** The phone's sheet: 54 % or the whole height. */
  readonly tall = signal(false);
  readonly run = signal<Run | null>(null);
  readonly fault = signal<ClaudeFault | null>(null);
  /** The last action asked: the head of a fault without a result. */
  readonly asked = signal<ClaudeAction | null>(null);
  /** "Wat moet erin?" */
  readonly notes = signal('');
  /** The choice line is folded open. */
  readonly choicesOpen = signal(false);
  /** "Wat ziet Claude?" */
  readonly infoOpen = signal(false);
  /** Zelf zeggen: the adjustment row is one line "Wat moet anders?". */
  readonly wishOpen = signal(false);
  readonly choices = signal<ClaudeChoices>(DEFAULTS);
  /** The server's choices per conversation (capability `ai-options`). */
  private readonly optionsOf = signal<ReadonlyMap<number, AiOptions>>(new Map());
  /** Counts up on every change of kept state (the Map itself is not a signal). */
  private readonly version = signal(0);
  private readonly kept = new Map<string, Kept>();
  /** What opened the panel: the focus goes back there on closing. */
  private opener: HTMLElement | null = null;
  private generation = 0;
  /** The last question, for the fault's Opnieuw. */
  private lastAsk: (() => void) | null = null;
  private readonly asking = new Map<number, Promise<void>>();
  private abort: AbortController | null = null;
  private slowTimer: ReturnType<typeof setTimeout> | undefined;
  private user: string | null = null;

  readonly place = computed<ClaudePlace>(() => {
    const state = this.layout.state();
    if (state === 'desk-wide' || state === 'desk') return this.layout.drawer() === 'beside' ? 'beside' : 'list';
    if (state === 'laptop') return 'list';
    if (state === 'duo-side') return 'page';
    if (state === 'compact') return 'side';
    if (this.canvas.pose() === 'up') return 'lower';
    return 'sheet';
  });

  readonly ai = computed(() => this.host()?.ai() === true);
  /** The step's card on screen (null: none). */
  readonly cardOf = signal<ClaudeCard | null>(null);
  /** The panel can stand: with AI, or for a step's card (steps stay without a key, 5.11). */
  readonly usable = computed(() => this.ai() || (this.view() === 'card' && !!this.cardOf()));
  readonly full = computed(() => this.store.summary()?.capabilities?.includes('ai-options') ?? false);
  private readonly streams = computed(() => this.store.summary()?.capabilities?.includes('ai-draft-stream') ?? false);
  readonly writer = computed(() => this.host()?.writer() ?? null);
  readonly threadId = computed(() => this.host()?.threadId() ?? null);
  readonly options = computed(() => { const id = this.threadId(); return id === null ? null : this.optionsOf().get(id) ?? null; });

  private readonly state = computed<Kept | null>(() => {
    this.version();
    const host = this.host();
    return host ? this.kept.get(host.id) ?? null : null;
  });
  readonly view = computed<ClaudeView>(() => this.state()?.view ?? 'home');
  readonly result = computed(() => this.state()?.result ?? null);
  readonly shown = computed(() => { const result = this.result(); return result ? result.versions[result.shown] ?? null : null; });
  readonly dutch = computed(() => this.state()?.dutch === true);
  readonly scope = computed<ClaudeScope>(() => (this.host()?.relation() ? this.state()?.scope ?? 'topic' : 'topic'));
  readonly summary = computed(() => {
    const summary = this.state()?.summaries[this.scope()] ?? null;
    return summary && (this.scope() === 'relation' || summary.threadId === this.threadId()) ? summary : null;
  });
  /** "Er is nieuwere mail.": what is shown read an older state of the chat. */
  readonly newer = computed(() => {
    const newest = this.host()?.newest() ?? null;
    if (this.view() === 'summary') { const summary = this.summary(); return !!summary && summary.newest !== newest; }
    const result = this.result();
    return !!result && result.action === 'REPLY' && result.newest !== newest;
  });
  /** "Je tekst is gewijzigd.": the field holds neither what the result was made from nor one of its versions (Gebruiken). */
  readonly changed = computed(() => {
    const result = this.result();
    const writer = this.writer();
    const body = writer?.body();
    return !!result && body !== undefined && body !== result.base && !result.versions.some((version) => version.text === body.trim());
  });
  /** The answer is for another conversation than the one the writer is on: Opnieuw answers this one. */
  readonly elsewhere = computed(() => {
    const result = this.result();
    if (!result || result.action !== 'REPLY' || result.threadId === null) return false;
    return (this.writer()?.targetSubject()?.threadId ?? null) !== result.threadId;
  });
  /** Gebruiken would put the answer over his text for another conversation: not offered. */
  readonly blocked = computed(() => this.elsewhere() && !!this.writer()?.body().trim());
  /** The choices differ from the ones the shown result was made with: Opnieuw is the filled button. */
  readonly rechoose = computed(() => { const result = this.result(); return !!result && result.stamp !== this.stamp(); });

  /** The language a text goes into: the one chosen, else the mail's, else Dutch. */
  readonly language = computed(() => this.choices().language
    ?? (this.options()?.mailLanguage ?? this.writer()?.chatLanguage() ?? 'nl').toLowerCase());
  /** Vertalen's target: never Dutch into Dutch. */
  readonly translateTo = computed(() => {
    const chosen = this.language();
    if (chosen !== 'nl') return chosen;
    return this.writer()?.chatLanguage() ?? null;
  });
  readonly erpShared = computed(() => this.options()?.erpShared ?? null);
  readonly erpHas = computed(() => { const shared = this.erpShared(); return shared ? shared.length > 0 : this.options()?.hasErpFacts === true; });
  readonly notesHas = computed(() => this.options()?.hasNotes === true);
  /** "Engels · u · mails, ERP" */
  readonly choiceLine = computed(() => {
    const choices = this.choices();
    const used = [choices.history ? 'mails' : '', choices.erp && this.erpHas() ? 'ERP' : '', choices.notes && this.notesHas() ? 'notities' : ''].filter(Boolean);
    return [languageWord(this.language()), choices.formal ? 'u' : 'je', used.join(', ')].filter(Boolean).join(' · ');
  });

  /** The actions that apply now, in their fixed order; what does not apply is left out (5.1 rule 5). */
  readonly actions = computed<ClaudeAction[]>(() => {
    const host = this.host();
    if (!host || !this.ai()) return [];
    const writer = this.writer();
    const text = !!writer?.body().trim();
    const list: ClaudeAction[] = [];
    if (writer && writer.targetSubject() && writer.canAnswer()) list.push('REPLY');
    if (writer && text) list.push('IMPROVE');
    if (writer && text && this.translateTo()) list.push('TRANSLATE');
    if (host.threadId() !== null || host.relation()) list.push('SUMMARY');
    if (host.canPlan()) list.push('PLAN');
    return list;
  });

  constructor() {
    effect(() => {
      const user = this.auth.user()?.username ?? null;
      untracked(() => this.forget(user));
    });
    /* No AI (no key, or it went away): nothing of Claude is on screen (5.11). */
    effect(() => {
      if (this.open() && !this.usable()) untracked(() => this.close(false));
    });
    /* The server's choices for the conversation it reads, once per conversation. */
    effect(() => {
      const id = this.threadId();
      if (!this.open() || id === null || !this.full() || this.optionsOf().has(id)) return;
      untracked(() => void this.optionsFor(id));
    });
  }

  /* ------------------------------------------------------------ the host and the panel */

  /** The chat or relation on screen offers itself; a leaving one takes the panel along. */
  attach(host: ClaudeHost): void {
    const before = this.host();
    if (before?.id !== host.id) {
      this.stop();
      this.fault.set(null);
      this.notes.set('');
      this.wishOpen.set(false);
      this.cardOf.set(null);
      if (this.open()) this.close(false);
    }
    this.host.set(host);
  }

  detach(host: ClaudeHost): void {
    if (this.host() !== host) return;
    this.stop();
    this.open.set(false);
    this.host.set(null);
  }

  /** The sparkle: the panel with everything (the kept result or summary when there is one). */
  toggle(opener?: Element | null): void {
    if (this.open()) this.close();
    else this.show(opener ?? null);
  }

  show(opener: Element | null, view?: ClaudeView): void {
    if (!this.ai() && view !== 'card') return;
    if (!this.open()) this.opener = opener instanceof HTMLElement ? opener : (this.doc.activeElement as HTMLElement | null);
    if (view) this.setView(view);
    this.infoOpen.set(false);
    this.tall.set(false);
    this.open.set(true);
  }

  /** Closes; the focus goes back to what opened it (unless `back` is false: Gebruiken puts it in the field). */
  close(back = true): void {
    if (!this.open()) return;
    this.open.set(false);
    this.wishOpen.set(false);
    /* A card is for that one press: the sparkle opens the actions next time. */
    if (this.view() === 'card') { this.setView('home'); this.cardOf.set(null); }
    this.choicesOpen.set(false);
    const opener = this.opener;
    this.opener = null;
    if (back && opener?.isConnected) opener.focus({ preventScroll: true });
  }

  /** A step's card (Factuur, TICA, Dossier): drawn by the panel, also without AI. */
  card(card: ClaudeCard, opener: Element | null): void {
    if (!this.host()) return;
    this.cardOf.set(card);
    this.fault.set(null);
    this.show(opener, 'card');
  }

  /** Back to the actions (the head's "Claude"). */
  home(): void {
    this.setView('home');
    this.fault.set(null);
  }

  /** Esc: first a running question, then the choices, then the panel. */
  escape(): void {
    if (this.run()) this.stop();
    else if (this.wishOpen()) this.wishOpen.set(false);
    else if (this.choicesOpen()) this.choicesOpen.set(false);
    else if (this.infoOpen()) this.infoOpen.set(false);
    else this.close();
  }

  /* ------------------------------------------------------------ the choices */

  setChoice<K extends keyof ClaudeChoices>(name: K, value: ClaudeChoices[K]): void {
    this.choices.update((choices) => ({ ...choices, [name]: value }));
    const user = this.user;
    if (!user) return;
    try { localStorage.setItem(STORE + user, JSON.stringify(this.choices())); } catch { /* blocked: for this visit only */ }
  }

  /** The other languages a mail can be written in (the server's list, else the client's). */
  readonly languages = computed(() => (this.options()?.languages?.length ? this.options()!.languages : LANGUAGES));

  private stamp(): string {
    const choices = this.choices();
    return [this.language(), choices.formal, choices.history, choices.erp, choices.notes].join('|');
  }

  /* ------------------------------------------------------------ the actions */

  /** A press on an action (a pill, a row): the work starts at once (5.1 rule 3). */
  act(action: ClaudeAction, opener?: Element | null, threadId?: number): void {
    const host = this.host();
    if (!host || !this.ai()) return;
    if (action === 'PLAN') {
      this.close(false);
      host.plan();
      return;
    }
    this.show(opener ?? null);
    if (action === 'SUMMARY') void this.sum(false);
    else void this.write(action, undefined, false, threadId);
  }

  /** Samenvatten of the subject or the relation (the card's own button: Relatie). */
  summarize(scope: ClaudeScope, opener: Element | null): void {
    if (!this.host() || !this.ai()) return;
    this.update((kept) => { kept.scope = scope; });
    this.show(opener);
    void this.sum(false);
  }

  /** Opnieuw: the same question again with his text and the mail as they are now (a new version; the earlier one stays). An answer for another conversation: this one. */
  again(): void {
    if (this.view() === 'summary') { void this.sum(true); return; }
    const result = this.result();
    if (result) void this.write(result.action, undefined, !this.elsewhere());
  }

  /** The fault's Opnieuw: the question that failed, once more. */
  retry(): void {
    this.fault.set(null);
    this.lastAsk?.();
  }

  /** Korter, Formeler, Vriendelijker, or his own wish, on the text on screen. */
  tweak(tweak: ClaudeTweak, wish?: string): void {
    const shown = this.shown();
    const result = this.result();
    if (!shown || !result) return;
    void this.write(result.action, { tweak, wish: wish?.trim() ?? '', text: shown.text, language: shown.language });
  }

  /** Vorige tekst: the version before, and back again. */
  swap(): void {
    this.update((kept) => {
      const result = kept.result;
      if (!result || result.versions.length < 2) return;
      const last = result.versions.length - 1;
      kept.result = { ...result, shown: result.shown === last ? last - 1 : last };
    });
  }

  /** Engels | Nederlands */
  setDutch(on: boolean): void {
    this.update((kept) => { kept.dutch = on; });
  }

  setScope(scope: ClaudeScope): void {
    this.update((kept) => { kept.scope = scope; });
    if (!this.summary() && !this.run()) void this.sum(false);
  }

  /** Gebruiken: the text in the writing field (his earlier text one press away), the panel closes. */
  use(): void {
    const result = this.result();
    const shown = this.shown();
    const writer = this.writer();
    if (!result || !shown || !writer || this.run() || this.blocked()) return;
    writer.useClaude({
      text: shown.text, language: shown.language, gaps: shown.gaps, threadId: result.action === 'REPLY' ? result.threadId : null,
      kind: result.action === 'REPLY' ? 'concept' : result.action === 'IMPROVE' ? 'improved' : 'translated',
    });
    this.close(false);
  }

  /** Kopiëren, Notitie, Taak on a summary. */
  async copy(): Promise<boolean> {
    const summary = this.summary();
    if (!summary) return false;
    try { await navigator.clipboard.writeText(summary.text); return true; } catch { return false; }
  }

  keepAs(kind: 'note' | 'task'): void {
    const host = this.host();
    const summary = this.summary();
    if (!host || !summary) return;
    const text = (summary.truncated ? 'Samenvatting van Claude (het nieuwste deel)\n' : 'Samenvatting van Claude\n') + summary.text.trim();
    this.close(false);
    if (kind === 'note') host.note(text);
    else host.task(text);
  }

  /** Stop: the question is dropped; what was there stays. */
  stop(): void {
    if (!this.run()) return;
    this.generation++;
    this.abort?.abort();
    this.abort = null;
    clearTimeout(this.slowTimer);
    this.run.set(null);
  }

  private setView(view: ClaudeView): void {
    this.update((kept) => { kept.view = view; });
  }

  /** Changes what the current host keeps. */
  private update(change: (kept: Kept) => void): void {
    const host = this.host();
    if (!host) return;
    const kept = this.kept.get(host.id) ?? { view: 'home', result: null, scope: 'topic', summaries: {}, dutch: false };
    change(kept);
    this.kept.set(host.id, { ...kept });
    this.version.update((value) => value + 1);
  }

  private begin(action: ClaudeAction, ask: () => void): { generation: number; host: ClaudeHost; signal: AbortSignal } | null {
    const host = this.host();
    if (!host) return null;
    this.stop();
    this.lastAsk = ask;
    this.fault.set(null);
    this.wishOpen.set(false);
    const generation = ++this.generation;
    this.abort = new AbortController();
    this.asked.set(action);
    const label = action === 'TRANSLATE' ? 'Claude vertaalt…' : action === 'SUMMARY' ? 'Claude leest mee…' : 'Claude schrijft…';
    this.run.set({ label, action, text: '', slow: false });
    clearTimeout(this.slowTimer);
    this.slowTimer = setTimeout(() => { if (this.generation === generation) this.run.update((run) => run && { ...run, slow: true }); }, SLOW_MS);
    return { generation, host, signal: this.abort.signal };
  }

  private current(generation: number, host: ClaudeHost): boolean {
    return generation === this.generation && this.host() === host;
  }

  private end(generation: number): void {
    if (generation !== this.generation) return;
    clearTimeout(this.slowTimer);
    this.abort = null;
    this.run.set(null);
  }

  private failed(failure: unknown): void {
    const status = (failure as { status?: number } | null)?.status;
    const offline = status === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false);
    const message = offline ? 'Geen verbinding.' : messageOf(failure, 'Claude kon nu niets maken.');
    this.fault.set({ message, retry: message !== REFUSED });
  }

  /** The streamed text so far, drawn as it comes in. */
  private grow(generation: number): (soFar: string) => void {
    return (soFar) => { if (generation === this.generation) this.run.update((run) => run && { ...run, text: soFar }); };
  }

  /**
   * Antwoord, Verbeteren, Vertalen and the adjustments (ai-ontwerp 6, "Which call for what"). `again` asks the same
   * once more with his text and notes as they are now; a tweak reworks the text on screen, in the result's own
   * conversation. `asked`: the conversation of the mail an Antwoord was pressed under (else the writer's).
   */
  private async write(action: 'REPLY' | 'IMPROVE' | 'TRANSLATE', tweak?: { tweak: ClaudeTweak; wish: string; text: string; language: string | null }, again = false, asked?: number): Promise<void> {
    const writer = this.writer();
    if (!writer) return;
    const previous = this.result();
    const same = !!previous && previous.action === action;
    const keepVersions = same && (again || !!tweak);
    const target = writer.targetSubject()?.threadId ?? null;
    const threadId = keepVersions ? previous!.threadId : asked ?? target;
    const body = writer.body();
    const base = tweak && previous ? previous.base : body;
    /* His text counts only for the conversation it is written in; "Wat moet erin?" only while the field is empty. */
    const field = action !== 'REPLY' || threadId === target ? base.trim() : '';
    const typed = field ? '' : this.notes().trim();
    const notes = typed || (keepVersions && !field ? previous!.notes : '');
    const started = this.begin(action, () => void this.write(action, tweak, again, asked));
    if (!started) return;
    const { generation, host, signal } = started;
    this.setView('result');
    try {
      if (threadId !== null) await this.optionsFor(threadId);
      if (!this.current(generation, host)) return;
      const stamp = this.stamp();
      /* His own words: square brackets he wrote himself never count as Claude's gaps; those Claude left earlier do. */
      let mine = field;
      for (const gap of writer.givenGaps()) mine = mine.split(gap).join('');
      const own = `${notes}\n${mine}`;
      let version: ClaudeVersion;
      if (tweak) {
        version = await this.rework(tweak, threadId, own, generation, signal);
      } else if (action === 'REPLY') {
        if (threadId === null) return;
        const request = this.request('REPLY', threadId, { hint: notes || field });
        const answer = this.streams()
          ? await this.api.draftStream(threadId, request, this.grow(generation), signal)
          : await this.api.draft(threadId, request);
        version = this.version$(answer.text, answer.dutch ?? null, answer.language, answer.truncated, own);
      } else if (action === 'IMPROVE') {
        const answer = await this.api.rewrite(field, 'IMPROVE');
        version = this.version$(answer.text, null, guessLanguage(answer.text) ?? guessLanguage(field), answer.truncated, mine);
      } else {
        const to = this.translateTo();
        if (!to) return;
        const answer = await this.api.translate(field, to, host.chatKey, this.grow(generation), signal);
        version = this.version$(answer.text, null, to, answer.truncated, mine);
      }
      if (!this.current(generation, host)) return;
      if (!version.text.trim()) throw new Error('empty');
      /* The notes went into this answer (Opnieuw takes them from the result): the next question starts empty. */
      if (typed && this.notes().trim() === typed) this.notes.set('');
      this.update((kept) => {
        const versions = keepVersions && kept.result ? [...kept.result.versions, version] : [version];
        kept.result = { action, threadId, base, notes, versions, shown: versions.length - 1, stamp, newest: tweak && kept.result ? kept.result.newest : host.newest() };
        kept.view = 'result';
        kept.dutch = false;
      });
    } catch (failure) {
      if (this.current(generation, host)) {
        this.failed(failure);
        /* A wish that failed stays typed in its line. */
        if (tweak?.tweak === 'WISH') this.wishOpen.set(true);
      }
    } finally {
      this.end(generation);
    }
  }

  /** The server's choices for one conversation, asked once (a question waits for them: ERP and language go along). */
  private optionsFor(id: number): Promise<void> {
    if (!this.full() || this.optionsOf().has(id)) return Promise.resolve();
    let asking = this.asking.get(id);
    if (!asking) {
      asking = this.api.options(id).then((options) => {
        this.optionsOf.update((known) => new Map(known).set(id, options));
      }, () => undefined).finally(() => this.asking.delete(id));
      this.asking.set(id, asking);
    }
    return asking;
  }

  /** An adjustment: in Dutch (or without a conversation) his own text's call; in another language the draft's, which also gives the Dutch reading. */
  private async rework(tweak: { tweak: ClaudeTweak; wish: string; text: string; language: string | null }, threadId: number | null, own: string, generation: number, signal: AbortSignal): Promise<ClaudeVersion> {
    const style: AiTask | null = tweak.tweak === 'WISH' ? null : tweak.tweak;
    const foreign = !!tweak.language && tweak.language !== 'nl';
    if (!foreign || threadId === null || !this.full()) {
      const answer = await this.api.rewrite(tweak.text, style ?? 'IMPROVE', tweak.tweak === 'WISH' ? tweak.wish : undefined);
      return this.version$(answer.text, null, tweak.language, answer.truncated, own);
    }
    const request = this.request(style ?? 'IMPROVE', threadId, { text: tweak.text, languageCode: tweak.language ?? undefined, hint: tweak.tweak === 'WISH' ? tweak.wish : undefined });
    const answer = this.streams()
      ? await this.api.draftStream(threadId, request, this.grow(generation), signal)
      : await this.api.draft(threadId, request);
    return this.version$(answer.text, answer.dutch ?? null, answer.language ?? tweak.language, answer.truncated, own);
  }

  /** The draft's question with the choice line (only what the server knows: capability `ai-options`). */
  private request(task: AiTask, threadId: number, fields: Partial<AiDraftRequest>): AiDraftRequest {
    const request: AiDraftRequest = {};
    for (const [name, value] of Object.entries(fields)) if (value !== undefined && value !== '') (request as Record<string, unknown>)[name] = value;
    if (!this.full()) return request;
    const choices = this.choices();
    const options = this.optionsOf().get(threadId) ?? null;
    const mail = options?.mailLanguage?.toLowerCase() ?? null;
    const code = fields.languageCode ?? choices.language ?? mail ?? this.writer()?.chatLanguage() ?? 'nl';
    const shared = options?.erpShared;
    const erpHas = shared ? shared.length > 0 : options?.hasErpFacts === true;
    request.task = task;
    request.language = code === mail ? 'MAIL' : 'OTHER';
    request.languageCode = code;
    request.formal = choices.formal;
    request.useHistory = choices.history;
    request.useErp = choices.erp && erpHas;
    request.useNotes = choices.notes && options?.hasNotes === true;
    return request;
  }

  private version$(text: string, dutch: string | null, language: string | null, truncated: boolean, before: string): ClaudeVersion {
    const clean = (text ?? '').trim();
    return { text: clean, dutch: dutch?.trim() || null, language: language?.toLowerCase() ?? null, truncated, gaps: gapsIn(clean, before) };
  }

  /** Samenvatten: the subject, or the relation (today's briefing); kept until newer mail. */
  private async sum(again: boolean): Promise<void> {
    const host = this.host();
    if (!host) return;
    const scope = this.scope();
    this.setView('summary');
    if (this.summary() && !again && !this.newer()) return;
    const started = this.begin('SUMMARY', () => void this.sum(true));
    if (!started) return;
    const { generation } = started;
    const relation = host.relation();
    const threadId = host.threadId();
    const newest = host.newest();
    try {
      const answer = scope === 'relation' && relation ? await this.crm.aiBrief(relation.type, relation.id)
        : threadId !== null ? await this.crm.aiSummary(threadId) : null;
      if (!answer || !this.current(generation, host)) return;
      if (!answer.text?.trim()) throw new Error('empty');
      this.update((state) => {
        state.summaries = { ...state.summaries, [scope]: { text: answer.text.trim(), truncated: answer.truncated, at: Date.now(), newest, threadId: scope === 'topic' ? threadId : null } };
        state.view = 'summary';
      });
    } catch (failure) {
      if (this.current(generation, host)) this.failed(failure);
    } finally {
      this.end(generation);
    }
  }

  /** Another user signed in (or out): nothing of the last one's stays. */
  private forget(user: string | null): void {
    this.stop();
    this.kept.clear();
    this.version.update((value) => value + 1);
    this.optionsOf.set(new Map());
    this.asking.clear();
    this.lastAsk = null;
    this.open.set(false);
    this.fault.set(null);
    this.notes.set('');
    this.user = user;
    let saved: Partial<ClaudeChoices> = {};
    try { saved = user ? JSON.parse(localStorage.getItem(STORE + user) ?? '{}') as Partial<ClaudeChoices> : {}; } catch { /* the defaults */ }
    const flag = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);
    this.choices.set({
      language: typeof saved.language === 'string' && /^[a-z]{2}$/.test(saved.language) ? saved.language : null,
      formal: flag(saved.formal, DEFAULTS.formal), history: flag(saved.history, DEFAULTS.history),
      erp: flag(saved.erp, DEFAULTS.erp), notes: flag(saved.notes, DEFAULTS.notes),
    });
  }
}
