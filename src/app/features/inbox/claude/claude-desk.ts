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
import { mailFields, pairedDutch, type FilledMail } from '../../../shared/mail/mail-fields';
import type { MailReading } from '../../../shared/mail/mail-comparison';
import { guessLanguage } from '../chat-language';
import { AiApi, type AiDraftRequest, type AiOptions, type AiTask } from '../data/ai-api';
import { MailLayout } from '../mail-layout';
import { MailStore } from '../mail-store';
import type { MailStep } from './mail-step';

/**
 * The actions (ai-ontwerp 5.2), in their fixed order. THEIRS is "In het Frans": his text improved into the customer's
 * language with the Dutch reading (in a chat, capability `ai-own-language`); it takes Vertalen's place there.
 */
export type ClaudeAction = 'REPLY' | 'IMPROVE' | 'TRANSLATE' | 'THEIRS' | 'SUMMARY' | 'PLAN';
/** The actions that write a text. */
export type ClaudeWrite = 'REPLY' | 'IMPROVE' | 'TRANSLATE' | 'THEIRS';
/** An adjustment on a result (5.6): Korter, Formeler, Vriendelijker, Zelf zeggen, and "In het Frans" on a Dutch version. */
export type ClaudeTweak = 'SHORTER' | 'FORMAL' | 'FRIENDLY' | 'WISH' | 'TO_THEIRS';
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
  readonly to: Signal<readonly string[]>;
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
  /** Claude's Dutch reading of this very text (In het Frans and its adjustments): it goes along with the mail. */
  dutch: string | null;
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

/** One text Claude gave, with what made it (R1: every version keeps its name and can be reached). */
export interface ClaudeVersion {
  /** The action or adjustment that made it. */
  made: ClaudeWrite | ClaudeTweak;
  /** The family it belongs to: an Antwoord (and its adjustments), his text improved, or his text in their language. */
  root: ClaudeWrite;
  /** Its name in the head: Antwoord, Verbeterd, Korter, Formeler, Vriendelijker, Jouw wens, In het Frans, Vertaling. */
  name: string;
  /** The how-manieth of its name ("Antwoord 2"), and when it came in: versions of one name are told apart. */
  number: number;
  at: number;
  text: string;
  dutch: string | null;
  language: string | null;
  truncated: boolean;
  gaps: string[];
  /** A field replacement is local and reversible, independent of AI version history. */
  translatedTo?: string;
  unfilled?: Pick<ClaudeVersion, 'text' | 'dutch' | 'gaps'>;
  /** The text it reworked: the field for Verbeteren, the version on screen for an adjustment ('' for an Antwoord). */
  from: string;
  /** Zelf zeggen's words. */
  wish: string;
  threadId: number | null;
  /** The field's text when it was asked: a change since is "Je tekst is gewijzigd.". */
  base: string;
  /** What he typed in "Wat moet erin?". */
  notes: string;
  /** The choices it was made with: a change makes Opnieuw the filled button. */
  stamp: string;
  /** The chat's newest mail when it was asked. */
  newest: number | null;
  /** Made with the conversation, the customer and the switches (the draft's call): the choice line tells what went along. */
  chat: boolean;
}

/** The versions of one chat or relation, across actions (at most MAX_VERSIONS; the oldest goes first). */
export interface ClaudeResult {
  versions: ClaudeVersion[];
  shown: number;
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
  /** The name of what comes: the head's title while Claude writes. */
  name: string;
  /** The streamed text so far ('' until the first words). */
  text: string;
  slow: boolean;
}

export interface ClaudeFault {
  message: string;
  retry: boolean;
  /** What was asked: the head's title over the fault ("Verbeteren", "Korter"). */
  asked: string;
}

/** What one chat or relation keeps while the app is open (ai-ontwerp 5.5, 5.7: until newer mail or logout). */
interface Kept {
  view: ClaudeView;
  result: ClaudeResult | null;
  scope: ClaudeScope;
  summaries: Partial<Record<ClaudeScope, ClaudeSummary>>;
  /** Jouw tekst | Verbeterd: the text it was made from is shown (R8). */
  before: boolean;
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
/** The server's refusals: no Opnieuw, Terug instead (R3). */
const REFUSED = new Set(['Claude schrijft hier niets over. Schrijf dit antwoord zelf.', 'Claude past deze tekst niet aan.', 'Claude vertaalt deze tekst niet.']);
const SLOW_MS = 10_000;
/** A foot tap this soon after an answer or a fault was on its way to Stop: it is let go. */
const SETTLE_MS = 600;
const MAX_VERSIONS = 8;
/** A version's name by what made it ("In het Frans" is named after its language). */
const MADE: Readonly<Record<Exclude<ClaudeWrite | ClaudeTweak, 'THEIRS' | 'TO_THEIRS'>, string>> = {
  REPLY: 'Antwoord', IMPROVE: 'Verbeterd', TRANSLATE: 'Vertaling', SHORTER: 'Korter', FORMAL: 'Formeler', FRIENDLY: 'Vriendelijker', WISH: 'Jouw wens',
};
/** What was asked, for the head over a fault. */
const ASKED: Readonly<Record<Exclude<ClaudeAction | ClaudeTweak, 'THEIRS' | 'TO_THEIRS'>, string>> = {
  REPLY: 'Antwoord', IMPROVE: 'Verbeteren', TRANSLATE: 'Vertalen', SUMMARY: 'Samenvatten', PLAN: 'Inplannen',
  SHORTER: 'Korter', FORMAL: 'Formeler', FRIENDLY: 'Vriendelijker', WISH: 'Zelf zeggen',
};
const TWEAKS: ReadonlySet<string> = new Set(['SHORTER', 'FORMAL', 'FRIENDLY', 'WISH', 'TO_THEIRS']);

/** What a call gave. */
interface Made {
  text: string;
  dutch: string | null;
  language: string | null;
  truncated: boolean;
}

/** "Antwoord", then "Antwoord 2", "Antwoord 3": the name with its number from the second of a name on. */
export function versionLabel(version: Pick<ClaudeVersion, 'name' | 'number'>): string {
  return version.number > 1 ? `${version.name} ${version.number}` : version.name;
}

/** What Gebruiken calls the text in the writer's line: a concept, his text improved, or his text in another language. */
export function kindOf(version: ClaudeVersion): ClaudeGiven['kind'] {
  if (version.root === 'REPLY') return 'concept';
  if (version.root === 'TRANSLATE' || version.root === 'THEIRS') return 'translated';
  const his = guessLanguage(version.base);
  return his && version.language && version.language !== his ? 'translated' : 'improved';
}

/** "In het Frans" for fr. */
export function inTheirs(code: string | null | undefined): string {
  const name = languageWord(code);
  return name ? `In het ${name}` : 'Vertalen';
}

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

export function gapsIn(text: string, before: string): string[] {
  return mailFields(text, before);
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
  /** Folded or on a phone, the sheet grows to 88 % when a text arrives (L1); a drag down brings it back. */
  readonly grown = signal(false);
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
  /** When the last question ended (an answer or a fault): see resting(). */
  private settledAt = 0;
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
  /**
   * The server keeps the language of his own text on a task on text (`ai-own-language`): in a chat every writing action
   * then goes through the conversation's draft. Without it the questions of before go out unchanged.
   */
  readonly ownLanguage = computed(() => this.full() && (this.store.summary()?.capabilities?.includes('ai-own-language') ?? false));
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
  readonly before = computed(() => this.state()?.before === true);
  /** "2 van 3": which version is on screen. */
  readonly place$ = computed(() => { const result = this.result(); return result ? { at: result.shown + 1, of: result.versions.length } : null; });
  readonly scope = computed<ClaudeScope>(() => (this.host()?.relation() ? this.state()?.scope ?? 'topic' : 'topic'));
  readonly summary = computed(() => {
    const summary = this.state()?.summaries[this.scope()] ?? null;
    return summary && (this.scope() === 'relation' || summary.threadId === this.threadId()) ? summary : null;
  });
  /** "Er is nieuwere mail.": what is shown read an older state of the chat. */
  readonly newer = computed(() => {
    const newest = this.host()?.newest() ?? null;
    if (this.view() === 'summary') { const summary = this.summary(); return !!summary && summary.newest !== newest; }
    const shown = this.shown();
    return !!shown && shown.root === 'REPLY' && shown.newest !== newest;
  });
  /** "Je tekst is gewijzigd.": the field holds neither what the version was made from nor one of the versions (Gebruiken). */
  readonly changed = computed(() => {
    const result = this.result();
    const shown = this.shown();
    const body = this.writer()?.body();
    return !!result && !!shown && body !== undefined && body !== shown.base && !result.versions.some((version) => version.text === body.trim());
  });
  /** The answer is for another conversation than the one the writer is on: Opnieuw answers this one. */
  readonly elsewhere = computed(() => {
    const shown = this.shown();
    if (!shown || shown.root !== 'REPLY' || shown.threadId === null) return false;
    return (this.writer()?.targetSubject()?.threadId ?? null) !== shown.threadId;
  });
  /** Gebruiken would put the answer over his text for another conversation: not offered. */
  readonly blocked = computed(() => this.elsewhere() && !!this.writer()?.body().trim());
  /** The choices differ from the ones the shown version was made with: Opnieuw is the filled button. */
  readonly rechoose = computed(() => { const shown = this.shown(); return !!shown && shown.stamp !== this.stamp(shown); });

  /** The language a text goes into: the one chosen, else the mail's, else Dutch. */
  readonly language = computed(() => this.choices().language
    ?? (this.options()?.mailLanguage ?? this.writer()?.chatLanguage() ?? this.options()?.customerLanguage ?? (this.chatThread() === null ? 'en' : 'nl')).toLowerCase());
  /** Honour an explicit choice, including Dutch. New mail still offers a target when the chat has none. */
  readonly translateTo = computed(() => this.language());
  /** Vertalen is offered: there is a language to go to and his text is not in it already (French in a French chat). */
  readonly translates = computed(() => {
    const to = this.translateTo();
    return !!to && guessLanguage(this.writer()?.body() ?? '') !== to;
  });
  readonly erpShared = computed(() => this.options()?.erpShared ?? null);
  readonly erpHas = computed(() => { const shared = this.erpShared(); return shared ? shared.length > 0 : this.options()?.hasErpFacts === true; });
  readonly notesHas = computed(() => this.options()?.hasNotes === true);
  /** "Engels · u · mails, ERP"; on a reworked text without its language ("u · mails, ERP"): Verbeteren keeps his language. */
  readonly choiceLine = computed(() => {
    const choices = this.choices();
    const used = [choices.history ? 'mails' : '', choices.erp && this.erpHas() ? 'ERP' : '', choices.notes && this.notesHas() ? 'notities' : ''].filter(Boolean);
    const shown = this.view() === 'result' ? this.shown() : null;
    const language = shown && shown.root !== 'REPLY' && shown.root !== 'THEIRS' && shown.root !== 'TRANSLATE'
      ? '' : languageWord(shown && shown.root !== 'REPLY' ? this.translateTo() : this.language());
    return [language, choices.formal ? 'u' : 'je', used.join(', ')].filter(Boolean).join(' · ');
  });
  /** The conversation his writing tasks are asked in: the writer's subject (null for a new mail). */
  readonly chatThread = computed(() => this.writer()?.targetSubject()?.threadId ?? null);
  /** In a chat, the writing tasks read the conversation, the customer and the switches (L5: "Wat ziet Claude?"). */
  readonly reads = computed(() => this.ownLanguage() && this.chatThread() !== null);
  /**
   * "In het Frans": the customer's language when his text is in another one, in a chat on a server that keeps the
   * language of his text; null where Vertalen stays.
   */
  readonly theirs = computed(() => {
    if (!this.reads()) return null;
    const to = this.translateTo();
    const body = this.writer()?.body() ?? '';
    if (!to || !body.trim()) return null;
    return guessLanguage(body) === to ? null : to;
  });
  /** "In het Frans" on the version on screen: it is in another language than theirs. */
  readonly theirsTweak = computed(() => {
    const shown = this.shown();
    if (!shown || !this.ownLanguage() || (shown.threadId ?? this.chatThread()) === null) return null;
    const to = this.translateTo();
    return to && (shown.language ?? guessLanguage(shown.text)) !== to ? to : null;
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
    if (writer && text && this.theirs()) list.push('THEIRS');
    if (writer && text && this.translates()) list.push('TRANSLATE');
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
    /* R5: his text changed since the version on screen and holds none of them: the actions first ("Vorige uitkomst" stays one row away). */
    else if (!this.open() && this.view() === 'result' && !this.run() && this.changed()) this.setView('home');
    this.infoOpen.set(false);
    this.tall.set(false);
    this.grown.set(false);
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

  /** Back to the actions (the head's "Claude"; Terug after a refusal). The versions stay. */
  home(): void {
    this.setView('home');
    this.fault.set(null);
  }

  /** "Vorige uitkomst" among the actions: the versions again. */
  results(): void {
    if (!this.result()?.versions.length) return;
    this.fault.set(null);
    this.setView('result');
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

  /**
   * The choices a version depends on: an answer on all of them, a text reworked in the conversation on all but the
   * language (it keeps his), a Vertaling on the language; a text worked on alone (a new mail) on none.
   */
  private stamp(of?: Pick<ClaudeVersion, 'root' | 'chat'>): string {
    const choices = this.choices();
    const used = [choices.formal, choices.history, choices.erp, choices.notes];
    if (!of || of.root === 'REPLY') return [this.language(), ...used].join('|');
    if (of.root === 'TRANSLATE') return this.translateTo() ?? '';
    if (!of.chat) return '';
    return (of.root === 'THEIRS' ? [this.translateTo(), ...used] : used).join('|');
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
    else void this.write(action, null, threadId);
  }

  /** Samenvatten of the subject or the relation (the card's own button: Relatie). */
  summarize(scope: ClaudeScope, opener: Element | null): void {
    if (!this.host() || !this.ai()) return;
    this.update((kept) => { kept.scope = scope; });
    this.show(opener);
    void this.sum(false);
  }

  /**
   * Opnieuw: the same question again (a new version; the earlier ones stay). Verbeteren, Vertalen and "In het Frans" take
   * his text as it is now, or the text the version was made from when the field is empty (R5); an adjustment reworks
   * the same text once more; an answer for another conversation answers this one.
   */
  again(): void {
    if (this.resting()) return;
    if (this.view() === 'summary') { void this.sum(true); return; }
    const shown = this.shown();
    if (!shown) return;
    if (shown.translatedTo) {
      const parent = this.result()?.versions.find(row => row.text === shown.from);
      if (parent) void this.translateVersion(shown.translatedTo, parent);
      else void this.translateVersion(shown.translatedTo, { ...shown, text: shown.from, language: null });
    } else if (TWEAKS.has(shown.made)) void this.rework(shown.made as ClaudeTweak, shown, shown.wish, shown.from);
    else void this.write(shown.made as ClaudeWrite, shown.root === 'REPLY' && this.elsewhere() ? null : shown);
  }

  /** The fault's Opnieuw: the question that failed, once more. */
  retry(): void {
    if (this.resting()) return;
    this.fault.set(null);
    this.lastAsk?.();
  }

  /** Korter, Formeler, Vriendelijker, his own wish, or "In het Frans", on the text on screen. */
  tweak(tweak: ClaudeTweak, wish?: string): void {
    const shown = this.shown();
    if (!shown || this.run()) return;
    void this.rework(tweak, shown, wish?.trim() ?? '', shown.text);
  }

  /** "2 van 3": one version back (from the first, the newest); `by` +1 goes forward (Alt+Right). */
  step(by = -1): void {
    this.update((kept) => {
      const result = kept.result;
      if (!result || result.versions.length < 2) return;
      const count = result.versions.length;
      kept.result = { ...result, shown: (result.shown + by + count) % count };
      kept.before = false;
    });
  }

  private replace(version: ClaudeVersion, changes: Partial<ClaudeVersion>): void {
    if (version !== this.shown()) return;
    this.update(kept => {
      const result = kept.result;
      if (!result) return;
      kept.result = { ...result, versions: result.versions.map(row => row === version ? { ...row, ...changes } : row) };
    });
  }

  reading(version: ClaudeVersion, reading: MailReading): void {
    if (version.text === reading.source && version.language === reading.language) this.replace(version, { dutch: reading.text });
  }

  fill(version: ClaudeVersion, change: FilledMail): void {
    if (version.text !== change.original || this.run()) return;
    const { text, gaps, dutch } = version;
    this.replace(version, { text: change.text, dutch: pairedDutch(dutch, change),
      gaps: gaps.filter(gap => change.text.includes(gap)), unfilled: { text, gaps, dutch } });
  }

  undoFill(version: ClaudeVersion): void {
    if (version.unfilled) this.replace(version, { ...version.unfilled, unfilled: undefined });
  }

  /** Jouw tekst | Verbeterd */
  setBefore(on: boolean): void {
    this.update((kept) => { kept.before = on; });
  }

  setScope(scope: ClaudeScope): void {
    this.update((kept) => { kept.scope = scope; });
    if (!this.summary() && !this.run()) void this.sum(false);
  }

  /**
   * Gebruiken: the text on screen in the writing field (his earlier text one press away), the panel closes. With "Jouw
   * tekst" shown his text stays as it is; with "Ervoor" shown that earlier version goes in.
   */
  use(): void {
    let shown = this.shown();
    const writer = this.writer();
    if (!shown || !writer || this.run() || this.blocked() || this.resting()) return;
    if (this.before() && !this.fault()) {
      const from = shown.from;
      const earlier = TWEAKS.has(shown.made) ? [...this.result()?.versions ?? []].reverse().find((version) => version.text === from) : undefined;
      if (!earlier) { this.close(); return; }
      shown = earlier;
    }
    writer.useClaude({
      text: shown.text, language: shown.language, gaps: shown.gaps, threadId: shown.root === 'REPLY' ? shown.threadId : null, kind: kindOf(shown),
      dutch: shown.dutch,
    });
    this.fault.set(null);
    this.close(false);
  }

  /** Translate the version being read, including any filled fields, without re-reading the conversation. */
  async translateVersion(to: string, parent = this.shown()): Promise<void> {
    if (!parent || this.run() || !this.languages().some(lang => lang.code === to) || parent.language === to) return;
    const started = this.begin('TRANSLATE', 'Vertaling', 'Vertalen', () => void this.translateVersion(to, parent));
    if (!started) return;
    const { generation, host, signal } = started;
    try {
      const answer = await this.api.translate(parent.text, to, null, this.grow(generation), signal);
      if (!this.current(generation, host)) return;
      if (answer.truncated || (answer.language && answer.language !== to)) throw new Error('incomplete');
      const own = parent.gaps.reduce((source, gap) => source.split(gap).join(''), parent.text);
      this.add(this.version$({ text: answer.text, language: to, dutch: null, truncated: false }, own, {
        name: 'Vertaling', made: 'TRANSLATE', root: parent.root === 'REPLY' ? 'REPLY' : 'TRANSLATE',
        base: parent.base, from: parent.text, notes: parent.notes, threadId: parent.threadId,
        newest: parent.newest, wish: '', chat: false, translatedTo: to,
      }));
    } catch (failure) {
      if (this.current(generation, host)) this.failed(failure);
    } finally { this.end(generation); }
  }

  /** A question ended less than 0.6 s ago: a tap on the foot now was meant for Stop, not for what came in its place. */
  resting(): boolean {
    return Date.now() - this.settledAt < SETTLE_MS;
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
    const kept = this.kept.get(host.id) ?? { view: 'home', result: null, scope: 'topic', summaries: {}, before: false };
    change(kept);
    this.kept.set(host.id, { ...kept });
    this.version.update((value) => value + 1);
  }

  private begin(action: ClaudeAction, name: string, asked: string, ask: () => void): { generation: number; host: ClaudeHost; signal: AbortSignal } | null {
    const host = this.host();
    if (!host) return null;
    this.stop();
    this.lastAsk = ask;
    this.asking$ = asked;
    this.fault.set(null);
    this.wishOpen.set(false);
    const generation = ++this.generation;
    this.abort = new AbortController();
    const label = action === 'TRANSLATE' || action === 'THEIRS' ? 'Claude vertaalt…' : action === 'SUMMARY' ? 'Claude leest mee…' : 'Claude schrijft…';
    this.run.set({ label, action, name, text: '', slow: false });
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
    if (this.run()) this.settledAt = Date.now();
    this.run.set(null);
  }

  /** What was asked last: the head over its fault. */
  private asking$ = '';

  private failed(failure: unknown): void {
    const status = (failure as { status?: number } | null)?.status;
    const offline = status === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false);
    const message = offline ? 'Geen verbinding.' : messageOf(failure, 'Claude kon nu niets maken.');
    this.settledAt = Date.now();
    this.fault.set({ message, retry: !REFUSED.has(message.trim()), asked: this.asking$ });
  }

  /** The streamed text so far, drawn as it comes in. */
  private grow(generation: number): (soFar: string) => void {
    return (soFar) => { if (generation === this.generation) this.run.update((run) => run && { ...run, text: soFar }); };
  }

  /**
   * Antwoord, Verbeteren, Vertalen and "In het Frans" (ai-ontwerp 6, "Which call for what"). `previous`: Opnieuw on that
   * version (its conversation, its notes, its text when the field is empty). `asked`: the conversation of the mail an
   * Antwoord was pressed under (else the writer's). In a chat on a server with `ai-own-language`, Verbeteren and "In het
   * Frans" go through the conversation's draft (Opus, the mail, the customer, the switches); else the calls of before.
   * Every new version is added to the list; nothing on screen goes before it is there (R1).
   */
  private async write(action: ClaudeWrite, previous: ClaudeVersion | null = null, asked?: number): Promise<void> {
    const writer = this.writer();
    if (!writer) return;
    const target = writer.targetSubject()?.threadId ?? null;
    const threadId = previous && action === 'REPLY' ? previous.threadId : asked ?? target;
    const body = writer.body();
    /* R5: Opnieuw on an emptied field works on the text the version was made from. */
    const base = !body.trim() && previous && action !== 'REPLY' ? previous.from : body;
    /* His text counts only for the conversation it is written in; "Wat moet erin?" only while the field is empty. */
    const field = action !== 'REPLY' || threadId === target ? base.trim() : '';
    if (action !== 'REPLY' && !field) return;
    const typed = field ? '' : this.notes().trim();
    const notes = typed || (previous && !field ? previous.notes : '');
    const to = action === 'THEIRS' || action === 'TRANSLATE' ? this.translateTo() : null;
    if ((action === 'THEIRS' || action === 'TRANSLATE') && !to) return;
    const name = action === 'THEIRS' ? inTheirs(to) : MADE[action];
    const started = this.begin(action, name, action === 'THEIRS' ? name : ASKED[action], () => void this.write(action, previous, asked));
    if (!started) return;
    const { generation, host, signal } = started;
    this.setView('result');
    try {
      if (threadId !== null && action !== 'TRANSLATE') await this.optionsFor(threadId);
      if (!this.current(generation, host)) return;
      /* His own words: square brackets he wrote himself never count as Claude's gaps; those Claude left earlier do. */
      let mine = field;
      for (const gap of writer.givenGaps()) mine = mine.split(gap).join('');
      const own = `${notes}\n${mine}`;
      const chat = threadId !== null && this.ownLanguage() && action !== 'TRANSLATE';
      let made: Made;
      if (action === 'REPLY') {
        if (threadId === null) return;
        const answer = await this.drafted(threadId, this.request('REPLY', threadId, { hint: notes || field }), generation, signal);
        made = { text: answer.text, dutch: answer.dutch ?? null, language: answer.language, truncated: answer.truncated };
      } else if (chat && threadId !== null) {
        /* Verbeteren keeps his language (TEXT); "In het Frans" improves into theirs, with the Dutch reading. */
        const request = action === 'THEIRS'
          ? this.request('IMPROVE', threadId, { text: field, languageCode: to! }, 'OTHER')
          : this.request('IMPROVE', threadId, { text: field }, 'TEXT');
        const answer = await this.drafted(threadId, request, generation, signal);
        made = { text: answer.text, dutch: answer.dutch ?? null, language: answer.language ?? (action === 'THEIRS' ? to : guessLanguage(answer.text) ?? guessLanguage(field)), truncated: answer.truncated };
      } else if (action === 'IMPROVE') {
        const answer = await this.api.rewrite(field, 'IMPROVE');
        made = { text: answer.text, dutch: null, language: guessLanguage(answer.text) ?? guessLanguage(field), truncated: answer.truncated };
      } else {
        const answer = await this.api.translate(field, to!, host.chatKey, this.grow(generation), signal);
        if (answer.truncated || (answer.language && answer.language !== to)) throw new Error('incomplete');
        made = { text: answer.text, dutch: null, language: to, truncated: answer.truncated };
      }
      if (!this.current(generation, host)) return;
      const version = this.version$(made, own, {
        made: action, root: action, name, from: action === 'REPLY' ? '' : field, wish: '', threadId, base, notes, chat: chat || action === 'REPLY',
        newest: host.newest(),
      });
      /* The notes went into this answer (Opnieuw takes them from the version): the next question starts empty. */
      if (typed && this.notes().trim() === typed) this.notes.set('');
      this.add(version);
    } catch (failure) {
      if (this.current(generation, host)) this.failed(failure);
    } finally {
      this.end(generation);
    }
  }

  /**
   * An adjustment on a version: Korter, Formeler, Vriendelijker, Zelf zeggen, "In het Frans". In a chat on a server with
   * `ai-own-language` always the conversation's draft, in the language of the text (a wish may ask for another; the
   * answer says which). Else as before: in Dutch (or without a conversation) the call on his own text, in another
   * language the draft's, which also gives the Dutch reading.
   */
  private async rework(tweak: ClaudeTweak, parent: ClaudeVersion, wish: string, text: string): Promise<void> {
    const writer = this.writer();
    if (!writer || !text.trim()) return;
    const threadId = parent.threadId ?? (parent.root === 'REPLY' ? null : this.chatThread());
    const chat = threadId !== null && this.ownLanguage();
    const to = tweak === 'TO_THEIRS' ? this.translateTo() : null;
    if (tweak === 'TO_THEIRS' && (!to || !chat)) return;
    const name = tweak === 'TO_THEIRS' ? inTheirs(to) : MADE[tweak];
    const started = this.begin(tweak === 'TO_THEIRS' ? 'THEIRS' : parent.root, name, tweak === 'TO_THEIRS' ? name : ASKED[tweak],
      () => void this.rework(tweak, parent, wish, text));
    if (!started) return;
    const { generation, host, signal } = started;
    this.setView('result');
    try {
      if (threadId !== null) await this.optionsFor(threadId);
      if (!this.current(generation, host)) return;
      let mine = parent.root === 'REPLY' && threadId !== this.chatThread() ? '' : parent.base.trim();
      for (const gap of writer.givenGaps()) mine = mine.split(gap).join('');
      const own = `${parent.notes}\n${mine}`;
      const style: AiTask = tweak === 'WISH' || tweak === 'TO_THEIRS' ? 'IMPROVE' : tweak;
      const hint = tweak === 'WISH' ? wish : undefined;
      let made: Made;
      if (chat && threadId !== null) {
        const request = tweak === 'TO_THEIRS'
          ? this.request('IMPROVE', threadId, { text, languageCode: to! }, 'OTHER')
          : this.request(style, threadId, { text, hint }, 'TEXT');
        const answer = await this.drafted(threadId, request, generation, signal);
        made = { text: answer.text, dutch: answer.dutch ?? null, language: answer.language ?? (to ?? parent.language), truncated: answer.truncated };
      } else {
        const foreign = !!parent.language && parent.language !== 'nl';
        if (!foreign || threadId === null || !this.full()) {
          const answer = await this.api.rewrite(text, style, hint);
          /* A wish may ask for another language (S4): the text says which, as with Verbeteren in write(). */
          made = { text: answer.text, dutch: null, language: guessLanguage(answer.text) ?? parent.language, truncated: answer.truncated };
        } else {
          const answer = await this.drafted(threadId, this.request(style, threadId, { text, languageCode: parent.language ?? undefined, hint }), generation, signal);
          made = { text: answer.text, dutch: answer.dutch ?? null, language: answer.language ?? parent.language, truncated: answer.truncated };
        }
      }
      if (!this.current(generation, host)) return;
      const root: ClaudeWrite = tweak === 'TO_THEIRS' && parent.root !== 'REPLY' ? 'THEIRS' : parent.root;
      this.add(this.version$(made, own, {
        made: tweak, root, name, from: text, wish, threadId: parent.threadId ?? threadId, base: parent.base, notes: parent.notes,
        chat: chat || parent.chat, newest: parent.newest,
      }));
    } catch (failure) {
      if (this.current(generation, host)) {
        this.failed(failure);
        /* A wish that failed stays typed in its line. */
        if (tweak === 'WISH') this.wishOpen.set(true);
      }
    } finally {
      this.end(generation);
    }
  }

  /** The conversation's draft, streamed where the server can (Stop then also lets go of the question there). */
  private drafted(threadId: number, request: AiDraftRequest, generation: number, signal: AbortSignal): Promise<{ text: string; dutch?: string | null; language: string | null; truncated: boolean }> {
    return this.streams() ? this.api.draftStream(threadId, request, this.grow(generation), signal) : this.api.draft(threadId, request);
  }

  /** A new version at the end of the list, on screen (R1: at most MAX_VERSIONS, the oldest goes); the sheet grows (L1). */
  private add(version: ClaudeVersion): void {
    if (!version.text) throw new Error('empty');
    this.update((kept) => {
      const before = kept.result?.versions ?? [];
      const number = Math.max(0, ...before.filter((entry) => entry.name === version.name).map((entry) => entry.number)) + 1;
      const versions = [...before, { ...version, number, at: Date.now() }].slice(-MAX_VERSIONS);
      kept.result = { versions, shown: versions.length - 1 };
      kept.view = 'result';
      kept.before = false;
    });
    this.grown.set(true);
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

  /**
   * The draft's question with the choice line (only what the server knows: capability `ai-options`). `mode` TEXT keeps
   * the language of the text (no language code goes along); OTHER with `languageCode` asks for that language.
   */
  private request(task: AiTask, threadId: number, fields: Partial<AiDraftRequest>, mode?: 'TEXT' | 'OTHER'): AiDraftRequest {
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
    if (mode === 'TEXT') {
      request.language = 'TEXT';
      delete request.languageCode;
    } else {
      request.language = mode === 'OTHER' ? 'OTHER' : code === mail ? 'MAIL' : 'OTHER';
      request.languageCode = code;
    }
    request.formal = choices.formal;
    request.useHistory = choices.history;
    request.useErp = choices.erp && erpHas;
    request.useNotes = choices.notes && options?.hasNotes === true;
    return request;
  }

  private version$(made: Made, before: string, about: Omit<ClaudeVersion, 'text' | 'dutch' | 'language' | 'truncated' | 'gaps' | 'stamp' | 'number' | 'at'>): ClaudeVersion {
    const clean = (made.text ?? '').trim();
    const version: ClaudeVersion = {
      ...about, text: clean, dutch: made.dutch?.trim() || null, language: made.language?.toLowerCase() ?? null, truncated: made.truncated,
      gaps: gapsIn(clean, before), stamp: '', number: 1, at: Date.now(),
    };
    version.stamp = this.stamp(version);
    return version;
  }

  /** Samenvatten: the subject, or the relation (today's briefing); kept until newer mail. */
  private async sum(again: boolean): Promise<void> {
    const host = this.host();
    if (!host) return;
    const scope = this.scope();
    this.setView('summary');
    if (this.summary() && !again && !this.newer()) return;
    const started = this.begin('SUMMARY', 'Samenvatting', 'Samenvatten', () => void this.sum(true));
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
      this.grown.set(true);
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
