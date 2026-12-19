import type { WebsiteRebuildStatus } from '../../core/api/models';

/**
 * The words for the website rebuild status, the same in every variant of
 * app-website-sync-status (card, desk status bar, phone chip and banner).
 * Pure and import-free at runtime (node-tested).
 */

export type WebsiteSyncTone = 'ok' | 'warn' | 'danger' | 'muted';
/** refresh = load the status again; retry = start the update again; todo = open Te doen; reload = after a failed load. */
export type WebsiteSyncAction = 'refresh' | 'retry' | 'todo' | 'reload';

export interface WebsiteSyncCopy {
  tone: WebsiteSyncTone;
  label: string;
  /** At most 11 characters, for a narrow figure tile: "Bezig", "Actie nodig". */
  shortLabel: string;
  /** Short, lower case: "sinds 16 okt 23:40", "update geaccepteerd 23:41". */
  moment: string | null;
  /** One sentence for the card, the Live card and Publicatie. */
  detail: string;
  action: WebsiteSyncAction | null;
  actionLabel: string | null;
  /** lastError of a failed update: the card and Publicatie only. */
  error: string | null;
  /** "volgende automatische poging 23:50" of a failed update. */
  nextAttempt: string | null;
  /** True while the status is not LIVE and not still loading: the phone shows a banner. */
  needsBanner: boolean;
}

export interface WebsiteSyncInput {
  status: WebsiteRebuildStatus | null;
  loading: boolean;
  loadError: string | null;
  pollEnded: boolean;
  now?: Date;
}

/** The Vercel/Railway set-up text: only Publicatie shows it, inside "Technische uitleg". */
export const WEBSITE_SYNC_TECHNICAL = 'De backend kent nog geen Vercel Deploy Hook van de website. Maak er een '
  + 'aan in Vercel (project enrosed-website-frontend → Settings → Git → Deploy Hooks) en zet de URL op Railway '
  + 'als VERCEL_WEBSITE_DEPLOY_HOOK_URL. Daarna bouwt de website zichzelf opnieuw na elke opgeslagen wijziging.';

const syncDay = new Intl.DateTimeFormat('nl-BE', {
  timeZone: 'Europe/Brussels', day: 'numeric', month: 'short', year: 'numeric',
});
const syncTime = new Intl.DateTimeFormat('nl-BE', {
  timeZone: 'Europe/Brussels', hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
});

/** Time alone today. Include the year when the date lies outside this calendar year. */
export function shortMoment(value: string | null | undefined, now: Date = new Date()): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const time = syncTime.format(date);
  const day = syncDay.format(date);
  const today = syncDay.format(now);
  if (day === today) return time;
  const label = day.slice(-4) === today.slice(-4) ? day.slice(0, -4).trimEnd() : day;
  return label.replaceAll('.', '').replace(/\bsept\b/, 'sep') + ' ' + time;
}

/** A rebuild that failed because required translations are missing: the input is kept, Te doen holds the work. */
export function isTranslationPending(status: WebsiteRebuildStatus | null): boolean {
  if (status?.status !== 'FAILED_OR_STALE' || !status.lastError) return false;
  return /missing required translation|translation entry|invalid public website copy|vertal|ontbrekende?\s+taal/i.test(status.lastError);
}

function withMoment(prefix: string, value: string | null, now: Date): string | null {
  const moment = shortMoment(value, now);
  return moment ? `${prefix} ${moment}` : null;
}

const SHORT_LABELS: Record<string, string> = {
  'Status niet geladen': 'Onbekend', 'Status ophalen': '—', 'Wacht op vertalingen': 'Vertalingen',
  'In wachtrij': 'In wachtrij', 'Wordt bijgewerkt': 'Bezig', 'Actie nodig': 'Actie nodig', Live: 'Live',
};

/**
 * The detail with its moment on one line, without ". ·": "De website draait
 * op de laatste opgeslagen versie · sinds 16/10 23:40"; the date and the time
 * never wrap apart.
 */
export function detailWithMoment(copy: Pick<WebsiteSyncCopy, 'detail' | 'moment'>): string {
  if (!copy.moment) return copy.detail;
  const moment = copy.moment.replace(/(\d{2}\/\d{2}(?:\/\d{4})?) (\d{2}:\d{2})/, '$1\u00A0$2');
  return `${copy.detail.replace(/\.\s*$/, '')} · ${moment}`;
}

export function websiteSyncCopy(input: WebsiteSyncInput): WebsiteSyncCopy {
  const copy = syncCopyOf(input);
  return { ...copy, shortLabel: SHORT_LABELS[copy.label] ?? copy.label };
}

function syncCopyOf(input: WebsiteSyncInput): Omit<WebsiteSyncCopy, 'shortLabel'> {
  const now = input.now ?? new Date();
  const base = { error: null, nextAttempt: null, needsBanner: true } as const;
  if (input.loadError) {
    return { ...base, tone: 'danger', label: 'Status niet geladen', moment: null, detail: input.loadError,
      action: 'reload', actionLabel: 'Opnieuw laden' };
  }
  const status = input.status;
  if (!status) {
    return { ...base, needsBanner: false, tone: 'muted', label: 'Status ophalen', moment: null,
      detail: 'De status van de website wordt gecontroleerd.', action: null, actionLabel: null };
  }
  if (isTranslationPending(status)) {
    return { ...base, tone: 'warn', label: 'Wacht op vertalingen', moment: 'verplichte talen ontbreken',
      detail: 'Opgeslagen; de website wacht nog op verplichte vertalingen. De invoer is niet verloren.',
      action: 'todo', actionLabel: 'Naar Te doen' };
  }
  const stopped = input.pollEnded && (status.status === 'QUEUED' || status.status === 'TRIGGERED');
  switch (status.status) {
    case 'LIVE':
      return { ...base, needsBanner: false, tone: 'ok', label: 'Live', moment: withMoment('sinds', status.liveAt, now),
        detail: 'De website draait op de laatste opgeslagen versie.', action: 'refresh', actionLabel: 'Vernieuwen' };
    case 'QUEUED':
      return { ...base, tone: 'warn', label: 'In wachtrij',
        moment: stopped ? 'controle gestopt na 5 minuten' : withMoment('sinds', status.queuedAt, now),
        detail: 'De wijziging staat klaar om de website opnieuw op te bouwen.',
        action: stopped ? 'refresh' : null, actionLabel: stopped ? 'Status vernieuwen' : null };
    case 'TRIGGERED':
      return { ...base, tone: 'warn', label: 'Wordt bijgewerkt',
        moment: stopped ? 'controle gestopt na 5 minuten' : withMoment('update geaccepteerd', status.hookAcceptedAt, now),
        detail: 'De update is geaccepteerd, maar staat nog niet live.',
        action: stopped ? 'refresh' : null, actionLabel: stopped ? 'Status vernieuwen' : null };
    case 'FAILED_OR_STALE':
      return { ...base, tone: 'danger', label: 'Actie nodig', moment: withMoment('laatste poging', status.lastAttemptAt, now),
        detail: 'De website kon niet worden bijgewerkt of loopt achter.', action: 'retry', actionLabel: 'Opnieuw proberen',
        error: status.lastError?.trim() || null, nextAttempt: withMoment('volgende automatische poging', status.nextAttemptAt, now) };
    case 'NOT_CONFIGURED':
      return { ...base, tone: 'muted', label: 'Niet automatisch', moment: 'de website wordt niet vanzelf bijgewerkt',
        detail: 'De website wordt na een wijziging niet vanzelf opnieuw opgebouwd. De koppeling is nog niet ingesteld.',
        action: null, actionLabel: null };
    default:
      return { ...base, needsBanner: false, tone: 'muted', label: 'Status ophalen', moment: null,
        detail: 'De status van de website wordt gecontroleerd.', action: null, actionLabel: null };
  }
}

export type RebuildStepState = 'done' | 'current' | 'failed' | 'todo';

export interface RebuildStep {
  label: string;
  /** "16/10 23:40", or null while the step has not happened in this cycle. */
  moment: string | null;
  state: RebuildStepState;
}

/**
 * The four moments of one website update, from the status's own fields:
 * In wachtrij (queuedAt) → Update gestart (lastAttemptAt) → Update
 * geaccepteerd (hookAcceptedAt) → Live (liveAt). A step counts as done only
 * when its time falls in the current cycle (at or after queuedAt). Null when
 * the website is not updated automatically.
 */
export function rebuildTimeline(status: WebsiteRebuildStatus | null, now: Date = new Date()): RebuildStep[] | null {
  if (!status || status.status === 'NOT_CONFIGURED') return null;
  const start = status.queuedAt ? Date.parse(status.queuedAt) : Number.NaN;
  const inCycle = (value: string | null) => {
    if (!value) return false;
    const time = Date.parse(value);
    return !Number.isNaN(time) && (Number.isNaN(start) || time >= start);
  };
  const done = [
    !!status.queuedAt,
    inCycle(status.lastAttemptAt),
    inCycle(status.hookAcceptedAt),
    status.status === 'LIVE' && (inCycle(status.liveAt) || !status.queuedAt),
  ];
  const times = [status.queuedAt, status.lastAttemptAt, status.hookAcceptedAt, status.liveAt];
  const labels = ['In wachtrij', 'Update gestart', 'Update geaccepteerd', 'Live'];
  const firstOpen = done.indexOf(false);
  return labels.map((label, index) => {
    const state: RebuildStepState = done[index] ? 'done'
      : index !== firstOpen ? 'todo'
        : status.status === 'FAILED_OR_STALE' ? 'failed' : 'current';
    return { label, moment: done[index] ? shortMoment(times[index], now) : null, state };
  });
}
