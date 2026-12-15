import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The mail app's glyphs (web-architecture 3.7). */
export type MailIconName =
  | 'refresh' | 'calendar' | 'chats' | 'relations' | 'tasks' | 'quotes' | 'settings' | 'erp' | 'compose' | 'search' | 'filter' | 'more' | 'back' | 'forward'
  | 'up' | 'down' | 'close' | 'check' | 'restore' | 'tick' | 'clock' | 'alert' | 'warn' | 'plus' | 'send' | 'sparkle' | 'globe' | 'clip'
  | 'file' | 'pdf' | 'image' | 'download' | 'reply' | 'forward-mail' | 'copy' | 'star' | 'star-fill' | 'bell' | 'mail' | 'link'
  | 'next-unread' | 'unlink' | 'note' | 'task' | 'phone' | 'external' | 'info' | 'jump' | 'card' | 'person' | 'pin' | 'share' | 'container' | 'money';

/**
 * The drawings: line glyphs on a 24 grid (tick on a 16 grid, for the 14 px marks of rows and bubbles), stroke 1.75,
 * round caps and joins, currentColor (design/reference/SPEC-visual.md 1.7; the reference's own paths where it drew one).
 * `fill` marks the one glyph that is filled.
 */
const GLYPHS: Readonly<Record<MailIconName, { d: string; box?: number; fill?: boolean }>> = {
  refresh: { d: 'M20 9a8.3 8.3 0 1 0 .1 5.7M20 4v5h-5' },
  calendar: { d: 'M6 4h12a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3ZM8 2v4m8-4v4M3 9h18M8 13h1m3 0h1m3 0h.2M8 17h1m3 0h1' },
  chats: { d: 'M4 5h16a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 17h-8l-4.5 3.5V17H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 5Z' },
  relations: { d: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.4c2.1.8 3.5 2.7 3.5 5.6' },
  tasks: { d: 'M4 6.5l1.8 1.8L9 5M4 12.5l1.8 1.8L9 11M4 18.5l1.8 1.8L9 17M12.5 7h8M12.5 13h8M12.5 19h8' },
  quotes: { d: 'M7 3h7l5 5v11.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 19.5v-15A1.5 1.5 0 0 1 7.5 3ZM14 3v5h5M9.5 13h5M9.5 16.5h5' },
  settings: { d: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5' },
  erp: { d: 'M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z' },
  compose: { d: 'M12 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V12M17.8 3.7l2.5 2.5L12 14.5l-3.2.7.7-3.2 8.3-8.3Z' },
  search: { d: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4' },
  filter: { d: 'M4 7h16M7 12h10M10 17h4' },
  more: { d: 'M7 12a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0ZM13.4 12a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0ZM19.8 12a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0Z', fill: true },
  back: { d: 'M15 5l-7 7 7 7' },
  'next-unread': { d: 'M20 11V5H3v14h9M4 6l7.5 6L19 6m-4 11h7l-3.5-3.5M22 17l-3.5 3.5' },
  forward: { d: 'M9 5l7 7-7 7' },
  up: { d: 'M5 15l7-7 7 7' },
  down: { d: 'M5 9l7 7 7-7' },
  close: { d: 'M6 6l12 12M18 6L6 18' },
  check: { d: 'M5 12.5l4.5 4.5L19 7.5' },
  restore: { d: 'M8.5 5.5L4 10l4.5 4.5M4 10h10a5.5 5.5 0 0 1 0 11h-3' },
  tick: { d: 'M3 8.5l3.5 3.5L13 4.5', box: 16 },
  clock: { d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3.5 2' },
  alert: { d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7.5V13M12 16.4v.2' },
  warn: { d: 'M12 4.2l8.7 15.1H3.3L12 4.2ZM12 10v4.3M12 16.8v.2' },
  plus: { d: 'M12 5v14M5 12h14' },
  send: { d: 'M12 19V5M6 11l6-6 6 6' },
  sparkle: { d: 'M11 3.5l1.9 5.1L18 10.5l-5.1 1.9L11 17.5l-1.9-5.1L4 10.5l5.1-1.9L11 3.5ZM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z' },
  globe: { d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3.5 9h17M3.5 15h17M12 3c2.3 2.4 3.5 5.4 3.5 9s-1.2 6.6-3.5 9M12 3c-2.3 2.4-3.5 5.4-3.5 9s1.2 6.6 3.5 9' },
  clip: { d: 'M20 11.5l-7.8 7.8a5 5 0 0 1-7-7L13 4.4a3.3 3.3 0 0 1 4.7 4.7l-7.6 7.6a1.7 1.7 0 0 1-2.4-2.4l7-7' },
  file: { d: 'M7 3h7l5 5v11.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 19.5v-15A1.5 1.5 0 0 1 7.5 3ZM14 3v5h5' },
  pdf: { d: 'M7 3h7l5 5v11.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 19.5v-15A1.5 1.5 0 0 1 7.5 3ZM14 3v5h5M9.5 12.5h5M9.5 16h3.5' },
  image: { d: 'M4.5 6h15v12h-15zM4.5 15.5l4.5-4.5 4 4 2.5-2.5 4 4M15.5 9.5h.01' },
  download: { d: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14' },
  reply: { d: 'M9.5 6.5L4 12l5.5 5.5M4.5 12H14a6 6 0 0 1 6 6v.5' },
  'forward-mail': { d: 'M14.5 6.5L20 12l-5.5 5.5M19.5 12H10a6 6 0 0 0-6 6v.5' },
  copy: { d: 'M9 8.5h10.5V20H9zM15 8.5V4H4.5v11.5H9' },
  star: { d: 'M12 3.8l2.5 5.2 5.7.7-4.2 3.9 1.1 5.6L12 16.4l-5.1 2.8 1.1-5.6-4.2-3.9 5.7-.7L12 3.8Z' },
  'star-fill': { d: 'M12 3.8l2.5 5.2 5.7.7-4.2 3.9 1.1 5.6L12 16.4l-5.1 2.8 1.1-5.6-4.2-3.9 5.7-.7L12 3.8Z', fill: true },
  bell: { d: 'M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15L6 16ZM10 20.5a2.2 2.2 0 0 0 4 0' },
  mail: { d: 'M4 6.5h16v11H4zM4.5 7l7.5 6 7.5-6' },
  link: { d: 'M10 14a4 4 0 0 0 5.7 0l3.2-3.2a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-5.7 0l-3.2 3.2a4 4 0 0 0 5.7 5.7l1.2-1.2' },
  unlink: { d: 'M15.7 14l3.2-3.2a4 4 0 0 0-5.7-5.7l-1.2 1.2M8.3 10l-3.2 3.2a4 4 0 0 0 5.7 5.7l1.2-1.2M5 5l14 14' },
  note: { d: 'M4.5 19.5l1-4L16 5l3 3L8.5 18.5l-4 1Z' },
  task: { d: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM8.3 12.2l2.5 2.5 4.9-5' },
  phone: { d: 'M6.6 3.5h2.7l1.4 3.9-1.9 1.3a12.4 12.4 0 0 0 6.5 6.5l1.3-1.9 3.9 1.4v2.7a2 2 0 0 1-2.2 2A16.4 16.4 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2Z' },
  external: { d: 'M13.5 4.5h6v6M19.5 4.5l-8 8M18 14v4a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 18V8a1.5 1.5 0 0 1 1.5-1.5h4' },
  /* iOS's Deel (share) button, for the steps that say where it is (Instellingen › Deze app). */
  share: { d: 'M12 14.5V3.5M8 7.5l4-4 4 4M8.5 10H6.5a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5h-2' },
  info: { d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5.5M12 7.6v.2' },
  jump: { d: 'M5.5 9l6.5 6.5L18.5 9' },
  card: { d: 'M4 5.5h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1ZM9 12a2.2 2.2 0 1 0 0-4.4A2.2 2.2 0 0 0 9 12ZM5.5 16.2c.6-1.8 1.9-2.7 3.5-2.7s2.9.9 3.5 2.7M14.5 9.5h4M14.5 13h3' },
  person: { d: 'M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c0-4 3.4-6.5 7.5-6.5s7.5 2.5 7.5 6.5' },
  pin: { d: 'M9 4h6l-1 5 3.5 3.5h-11L10 9 9 4ZM12 12.5V20' },
  /* The agenda's container and money moments (CONTRACT-AGENDA): a shipping box, a euro sign. */
  container: { d: 'M3.5 8 12 4l8.5 4v8L12 20l-8.5-4V8ZM3.5 8 12 12l8.5-4M12 12v8' },
  money: { d: 'M17.5 6.5A6.5 6.5 0 1 0 17.5 17.5M4.5 10.5h9M4.5 13.5h9' },
};

const SYMBOLS = (Object.keys(GLYPHS) as MailIconName[]).map((name) => ({
  id: `mi-${name}`, d: GLYPHS[name].d, box: `0 0 ${GLYPHS[name].box ?? 24} ${GLYPHS[name].box ?? 24}`, fill: GLYPHS[name].fill ? 'currentColor' : null,
}));

/** Old glyph names (the ERP's app-icon, round 8's menus) as mail glyphs, for menu items handed to MailOverlay. */
const OLD_NAMES: Readonly<Record<string, MailIconName>> = {
  tick: 'check', check: 'task', restore: 'restore', mail: 'mail', star: 'star', 'star-fill': 'star-fill', recent: 'clock', clock: 'clock',
  customers: 'relations', suppliers: 'relations', book: 'person', contacts: 'person', person: 'person', search: 'search', info: 'info',
  bell: 'bell', link: 'link', unlink: 'unlink', auto: 'sparkle', sparkle: 'sparkle', note: 'note', clip: 'clip', pdf: 'pdf', phone: 'phone',
  external: 'external', translate: 'globe', globe: 'globe', settings: 'settings', reply: 'reply', forward: 'forward-mail', download: 'download',
  card: 'card', pencil: 'compose', compose: 'compose', inbox: 'chats', chats: 'chats', sales: 'quotes', file: 'file', copy: 'copy', pin: 'pin',
  more: 'more', close: 'close', plus: 'plus', alert: 'alert', warn: 'warn', archive: 'check', filter: 'filter', image: 'image', task: 'task',
};

/** A glyph name of either set as a mail glyph; null when there is none (the row then shows no glyph). */
export function mailIconOf(name: string | null | undefined): MailIconName | null {
  if (!name) return null;
  return (name in GLYPHS ? (name as MailIconName) : OLD_NAMES[name]) ?? null;
}

/**
 * One glyph of the mail app (round 9, web-architecture 3.7): `<app-mail-icon name="chats" [size]="22" />` draws
 * `<svg class="mi"><use href="#mi-chats"/></svg>` from the one hidden sprite the shell renders (MailIconSprite).
 * Without a size the glyph follows the token `--em-sz-glyph` (20 desk, 22 touch; mail-kit.scss); a given size is the
 * svg's width and height attributes. A component's own rule on `.mi` (one class or more) wins over both. The ERP's
 * app-icon (initial bundle) gets no new glyph; new mail views use this one only.
 */
@Component({
  selector: 'app-mail-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'mi-host', 'aria-hidden': 'true' },
  template: `<svg class="mi" [attr.width]="size()" [attr.height]="size()" focusable="false"><use [attr.href]="'#mi-' + name()" /></svg>`,
})
export class MailIcon {
  readonly name = input.required<MailIconName>();
  /** px; null (none given): the token --em-sz-glyph, 20 desk and 22 touch. */
  readonly size = input<number | null>(null);
}

/** The sprite: every glyph once, as a <symbol>. Rendered once by the shell (MailApp). */
@Component({
  selector: 'app-mail-icon-sprite',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg class="mi-sprite" width="0" height="0" focusable="false">
      @for (symbol of symbols; track symbol.id) {
        <symbol [attr.id]="symbol.id" [attr.viewBox]="symbol.box"><path [attr.d]="symbol.d" [attr.fill]="symbol.fill" /></symbol>
      }
    </svg>
  `,
})
export class MailIconSprite {
  readonly symbols = SYMBOLS;
}
