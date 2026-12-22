/**
 * The desk's app-level keyboard shortcuts and the Sneltoetsen list.
 *
 * App level owns three keys: '/' focuses the page's search, '?' opens the
 * list and ⌘K opens search, ⇧⌘K opens the question bar ("Vraag het je cijfers",
 * shared/ask-erp.ts; the workspaces too). Everything else (Esc, ⌘S, ⌥1–3, arrow keys in a
 * segmented control) already belongs to a screen; the list documents those,
 * it does not unify them. Kosten & bank and Documenten & media have their
 * own handlers for '/' and '?', so the app stays out of their way.
 *
 * Areas append rows to PAGE_SHORTCUTS for their screens (append-only).
 * Pure and import-free: node-tested.
 */

export interface ShortcutRow {
  /** Key caps, each rendered as one kbd ('⌘', 'S'). */
  keys: readonly string[];
  /** An alternative chord, shown after a slash ('Tab' / '⇧ Tab'). */
  alt?: readonly string[];
  text: string;
}

export interface PageShortcutSet {
  /**
   * Route patterns: ':param' matches one segment, a trailing '/*' matches
   * the path itself and anything below it.
   */
  routes: readonly string[];
  /** Paths the routes match that are another screen ('/products/new' under '/products/:id'). */
  except?: readonly string[];
  rows: readonly ShortcutRow[];
}

/** "Overal": keys that work on every screen. */
export const GLOBAL_SHORTCUTS: readonly ShortcutRow[] = [
  { keys: ['/'], text: 'Zoeken op deze pagina' },
  { keys: ['?'], text: 'Deze lijst tonen' },
  { keys: ['⌘', 'K'], alt: ['Ctrl', 'K'], text: 'Zoek overal en maak onderdelen vast' },
  { keys: ['⌘', '⇧', 'K'], text: 'Vraag het je cijfers (AI)' },
  { keys: ['⌘', 'klik'], alt: ['Ctrl', 'klik'], text: 'In een nieuw tabblad bovenaan openen (met ⇧ ga je er meteen heen)' },
  { keys: ['Esc'], text: 'Venster, menu of zoekveld sluiten' },
  { keys: ['⌘', 'S'], text: 'Opslaan in een offerte, inkooporder, product of de website-editor' },
  { keys: ['Tab'], alt: ['⇧', 'Tab'], text: 'Volgend of vorig veld' },
  { keys: ['←', '→'], text: 'Andere keuze in een keuzebalk' },
];

/** "Op deze pagina": screen keys, matched on the route. Areas append their own sets. */
export const PAGE_SHORTCUTS: readonly PageShortcutSet[] = [
  {
    routes: ['/purchasing/:id'],
    rows: [
      { keys: ['⌥', '1'], text: 'Producten' },
      { keys: ['⌥', '2'], text: 'Betalingen' },
      { keys: ['⌥', '3'], text: 'Nacalculatie' },
    ],
  },
  /* Inkoop redesign I8 (2026-10-17): Douane. */
  {
    routes: ['/douane'],
    rows: [
      { keys: ['↩'], text: 'Tarief bewerken of opslaan' },
      { keys: ['Esc'], text: 'Wijziging annuleren' },
      { keys: ['N'], text: 'Nieuw tarief' },
    ],
  },
  {
    routes: ['/sales/:id/edit', '/purchasing/:id/edit', '/products/:id/edit', '/website/*'],
    rows: [{ keys: ['⌘', 'S'], text: 'Opslaan' }],
  },
  /* Inkoop redesign (2026-10-17): the list and Leveranciers. */
  {
    routes: ['/purchasing'],
    rows: [
      { keys: ['↑', '↓'], text: 'Vorige of volgende container' },
      { keys: ['Spatie'], text: 'Container bekijken' },
      { keys: ['⇧', 'F10'], text: 'Acties voor de container' },
      { keys: ['N'], text: 'Nieuwe inkoopcalculatie' },
    ],
  },
  {
    routes: ['/suppliers'],
    rows: [
      { keys: ['↑', '↓'], text: 'Vorige of volgende leverancier' },
      { keys: ['↩'], text: 'Leverancier bewerken' },
      { keys: ['N'], text: 'Nieuwe leverancier' },
    ],
  },
  /* Producten & voorraad (2026-10-17) */
  {
    routes: ['/products'],
    rows: [
      { keys: ['↑', '↓'], text: 'Door de lijst' },
      { keys: ['→', '←'], text: 'Reeks openen of sluiten' },
      { keys: ['↵'], text: 'Product openen' },
      { keys: ['E'], text: 'Bewerken' },
    ],
  },
  {
    routes: ['/products/:id'],
    except: ['/products/new'],
    rows: [
      { keys: ['E'], text: 'Bewerken' },
      { keys: ['B'], text: 'Voorraad boeken' },
      { keys: ['⌥', '←'], alt: ['⌥', '→'], text: 'Vorige of volgende kleur' },
    ],
  },
  {
    routes: ['/stock'],
    rows: [
      { keys: ['↑', '↓'], text: 'Door de lijst' },
      { keys: ['↵'], text: 'Voorraad van het product' },
      { keys: ['B'], text: 'Voorraad boeken' },
    ],
  },
  {
    /* Analyses: the eight tabs in sidebar order (analyses-keys.ts). */
    routes: ['/analyses/*'],
    rows: [{ keys: ['⌥', '1–8'], text: 'Onderdeel van Analyses' }],
  },
  /* Website beheren (2026-10-17). */
  {
    routes: ['/website/layout'],
    rows: [
      { keys: ['↑', '↓'], text: 'Ander blok kiezen' },
      { keys: ['⌥', '↑'], alt: ['⌥', '↓'], text: 'Blok hoger of lager zetten' },
      { keys: ['Spatie'], text: 'Blok tonen of verbergen' },
      { keys: ['↵'], text: 'Naar de instellingen van het blok' },
    ],
  },
  {
    routes: ['/website/texts', '/website/seo'],
    rows: [
      { keys: ['↑', '↓'], text: 'Andere tekstgroep kiezen' },
      { keys: ['↵'], text: 'Naar het tekstveld' },
      { keys: ['['], alt: [']'], text: 'Vorige of volgende taal' },
    ],
  },
  {
    routes: ['/website/products'],
    rows: [
      { keys: ['↑', '↓'], text: 'Andere reeks kiezen' },
      { keys: ['↵'], text: 'Reeks openen' },
    ],
  },
  {
    routes: ['/website/categories'],
    rows: [
      { keys: ['↑', '↓'], text: 'Andere categorie kiezen' },
      { keys: ['⌥', '↑'], alt: ['⌥', '↓'], text: 'Categorie hoger of lager zetten' },
      { keys: ['↵'], text: 'Categorie openen' },
    ],
  },
  /* Instellingen: the open view (Bedrijfsgegevens, Kortingen…) saves from the toolbar. */
  {
    routes: ['/settings'],
    rows: [{ keys: ['⌘', 'S'], text: 'Opslaan' }],
  },
  /* Verkoop list on the Inkoop recipe (2026-10-19). */
  {
    routes: ['/sales'],
    rows: [
      { keys: ['↑', '↓'], text: 'Vorig of volgend document' },
      { keys: ['Spatie'], text: 'Document bekijken' },
      { keys: ['⇧', 'F10'], text: 'Acties voor het document' },
      { keys: ['N'], text: 'Nieuwe offerte of factuur' },
    ],
  },
  /* The mail app (2026-12-07; chats per correspondent since 2026-12-08): walk the list and handle the open chat. */
  {
    routes: ['/mail', '/mail/:id'],
    rows: [
      { keys: ['J'], alt: ['K'], text: 'Volgende of vorige chat' },
      { keys: ['R'], text: 'Antwoord schrijven' },
      { keys: ['⌘', '↩'], text: 'Bericht versturen' },
      { keys: ['E'], text: 'Afgehandeld' },
      { keys: ['U'], text: 'Gelezen of ongelezen' },
      { keys: ['C'], text: 'Nieuw bericht' },
    ],
  },
];

/** The foot line of the Sneltoetsen sheet. */
export const WORKSPACE_SHORTCUTS_NOTE = 'Kosten & bank en Documenten & media hebben hun eigen lijst: druk daar op ?';

/** What '/' focuses: the page's own search field, first visible match inside .main. */
export const PAGE_SEARCH_SELECTOR = '[data-page-search], .wk-search input, .ios-search input, input[type=search]';

function pathOf(url: string): string {
  const cut = url.search(/[?#]/);
  const path = cut < 0 ? url : url.slice(0, cut);
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

/** True when a route pattern matches a path (see PageShortcutSet.routes). */
export function routeMatches(pattern: string, url: string): boolean {
  const path = pathOf(url);
  if (pattern.endsWith('/*')) {
    const root = pattern.slice(0, -2);
    return path === root || path.startsWith(root + '/');
  }
  const want = pattern.split('/');
  const have = path.split('/');
  if (want.length !== have.length) return false;
  return want.every((part, i) => part.startsWith(':') ? have[i] !== '' : part === have[i]);
}

/** The "Op deze pagina" rows for a URL; empty when nothing matches (the section hides). */
export function pageShortcutsFor(url: string, sets: readonly PageShortcutSet[] = PAGE_SHORTCUTS): ShortcutRow[] {
  return sets.filter((set) => set.routes.some((route) => routeMatches(route, url))
    && !set.except?.some((route) => routeMatches(route, url))).flatMap((set) => set.rows);
}

/** Kosten & bank and Documenten & media handle '/' and '?' themselves. */
export function appShortcutsActive(url: string): boolean {
  const path = pathOf(url);
  return !['/costs', '/files'].some((root) => path === root || path.startsWith(root + '/'));
}

export interface ShortcutKey {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  /** The focus is in an input, select, textarea or contenteditable. */
  typing: boolean;
  /** A sheet, menu or popover is open. */
  overlay: boolean;
  defaultPrevented?: boolean;
}

export type ShortcutCommand = 'search' | 'help' | 'ask' | 'palette';

/** The app-level command for a key press on the desk, or null when the key is someone else's. */
export function shortcutCommand(event: ShortcutKey, url: string): ShortcutCommand | null {
  if (event.defaultPrevented || event.typing || event.overlay) return null;
  /* ⌘K: search, with Shift: "Vraag het je cijfers" everywhere, the workspaces too (they leave this chord alone). */
  if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') return event.shiftKey ? 'ask' : 'palette';
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  if (!appShortcutsActive(url)) return null;
  if (event.key === '/') return 'search';
  if (event.key === '?') return 'help';
  return null;
}
