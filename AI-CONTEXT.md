# AI context — Enrosed ERP frontend

Handover document for any AI assistant (or human) continuing this
codebase. Read this first; the git log tells the same story in finer
grain. The backend counterpart lives in `enrosed-erp-backend/AI-CONTEXT.md`.

## Bilingual mail and quote workspace (2026-12-21)

The quote writer keeps separate drafts from ERP points and Dutch input. On desktop the context and message scroll independently. On a phone the three views are Opstellen, Bericht and Voorbeeld. Staff choose which earlier mails and documents go along. Advice uses eligible ERP facts and selected history. A changed selection requires a new proposal. Website access is a separate opt-in. The existing send flow retains responsibility for all final business checks.

The shared mail comparison shows the outgoing message with a Dutch reading. A literal translation is translated back for review. Filled neutral fields update both matching texts locally. Manual changes invalidate stale readings and a button requests a new one. The field picker accepts reviewed values from the ERP or direct input. Unresolved writing fields stop the composer before queuing. The Dutch text for the outbox is staff-only metadata, never appended to the body.

The Mail service worker shows a visible banner for every accepted web push. A visible tab updates its lists and only shows a toast if the banner failed. Use Mail settings on the installed home-screen app to register, change previews, or request a test on this device. Production iOS users can open the selected thread in Mail · Live from the conversation menu.

## SKU of a copied or new product (2027-01-01)

`SkuSuggester` (`features/products/product-sku-suggester.ts`) fills the SKU in the copy sheet and in a new product's form through POST /api/products/sku-suggestion. It asks 700 ms after the last change of name, colour, size or linked product, and the ✦ button asks again. A code typed by hand is never overwritten. Saving waits for a running request (`settle`); when it fails the field stays empty and the backend chooses. An existing product never gets a proposal.

## What this is

Angular 22 front end of the internal sales & sourcing ERP for **Enrosed
BV** (Belgian preserved-roses wholesaler, brand "Enrosed London"). Built
for trade-fair use on a phone: quotes drafted at the table while the
customer watches. There is also a public customer portal (quote viewing,
digital signing, change proposals) served by the same app.

- Dev: `npm start` → ng serve on **port 4321**, API at localhost:8080
- Prod: Vercel, https://enrosed-erp-frontend.vercel.app, API base from
  `src/environments/environment.prod.ts` (Railway domain) via
  fileReplacements
- Login: named `emre` and `berat` staff accounts; the password is exchanged once via
  `POST /api/auth/session` and only the signed, expiring session token is persisted.
  Portal routes remain public via their customer token.

## Changed partner purchase costs (2026-12-20)

The shared partner schedule shows the server's optional `costChange` in the Partner panel.
**Nieuwe kosten overnemen** previews one term, asks for confirmation, then submits those
exact values. A scheduled draft invoice links to the panel with `section=payments&costTerm=<rowId>`.
No read, route or ordinary re-split adopts new costs. Unchanged percentage terms keep their
saved cents even if another term absorbed the cost difference.

## Desk tabs (2026-12-22)

Emre: "control click moet tab in de app openen niet een nieuwe tablad in browser". The strip above the page is a row of
tabs, no longer a list of recent pages.

- `core/platform/workspace.ts` owns them: `openTab(url, name, go)`, `goTo(url)`, `closeTab(id)`, `closeOthers`, `moveTab`,
  `nameTab`; `strip` is the row. One tab per record (its card, its editor and its translations share it) and per menu page,
  each in a fixed place. Instellingen is one tab whatever the section, and a page below a menu page (a count of the
  Jaarinventaris) uses the tab of that page. A customer is a sheet on Klanten, so a second one points that tab to them.
  A page he visits gets a tab by itself (six such at most, the one unseen for the longest gives way); one opened on
  purpose or dragged stays until he closes it (24 in all). Closing the tab in front goes back to the page he saw before it.
  Deleting a record closes its tab (`WorkspaceTabs.deleted`, from the interceptor).
  sessionStorage holds ids only: `ids` as the row stands, `seen` in the order he saw them. Names of records live in memory.
- `shared/workspace-strip.ts` + `styles/workspace-strip.scss` (lazy): the row, its menu, drag, "Alle tabbladen" when they do
  not fit. It also listens for Ctrl-, Cmd- and middle clicks on every link of the ERP: such a link opens in a tab behind
  the page, with Shift at once in front; an address without a tab (Dashboard, a new product) just opens. No link of the ERP
  opens a browser window: that is "Openen in browservenster" in the menu of a tab. On a Mac Ctrl-click arrives as
  `contextmenu`, so there it no longer opens a row's menu; the right button, two fingers and ⋯ do.
- Mail, Kosten & bank, Documenten & media and the website keep the row out of sight (`[hidden]`), not away: a tab opened there
  says so in a message with "Tonen". Links within such a workspace keep their own way (Mail picks mails with Ctrl).
- A row that is no link says where it goes: `[attr.data-tab-url]`. `[attr.data-tab-name]` is what its tab is called until
  the page is there; a page names its own tab with `[tabName]` on `app-page-header`. New record lists: give both.
  A name is `'name'` or `'name\nnumber'`: an order always shows its number, a container (`containerTab`) or a product
  (`productTab`) only when two open tabs start with the same twelve letters. A tab opened without a name asks for it once,
  1,5 s after start.
- `core/platform/workspace-tabs.ts` keeps pages alive (five minutes, not after a write). A page that has to be built again
  gets its address, its `tabState()` (`history.state`, in memory) and its height back through `goTo`: Verkoop and Inkoop hold
  search, filters and row, an order the part he was in (`takePlace`, once, so a reload starts as usual). An address with a
  command (`COMMAND`, like `?apply=1`) runs once and is never kept. A page left right after a write (a quote after "Factuur
  maken") is read again too. A deletion that is no DELETE of the record itself takes the tabs away with `Workspace.forget`.
- `unsaved()` on a screen: while typing is not saved, or a step that saves first still asks something (the send or PDF
  sheet, the count, the first payment), the layout stays as it is, also in a window made narrow (`DesktopViewport.keep`).
  A `beforeunload` listener that does more than answer looks at `event.isTrusted`: the app sends that event itself, every
  half minute while a newer build waits (`unsavedWork`). `unsavedChangesGuard` takes the focus from the field first, so what stands in it counts.
  Signing out is `auth.signOut()`: it goes to the login page first, and "Annuleren" keeps him signed in.
- The strip is sticky: `.main--tabs` raises `--appbar-h`. Sticky or fixed parts below the page header use that variable,
  never 52 px. The row of tabs is no pane of the page: its scroll is never kept or put back with a page.

## Desk lists: Verkoop and Inkoop (2026-12-22)

Emre: the Compact button goes, never compact by default, and the lists need a real desktop feel. This replaces the desk
parts of "Verkoop list (Inkoop recipe, 2026-10-19)" and of the Inkoop list. The phone and the Duo only lose Compact: their
rows always have the normal height.

- One look for both: `shared/order-register.ts` (`OrderRegisterBar`, `OrderRegisterColumn`, `OrderRegisterFoot`,
  `rowsFillPanel`) and `styles/order-register.scss` (`.rg-*`), loaded with the lists. The bar holds what you can press
  (quick filters, tools, Weergave, the side panel), the foot what you only read (count, sums). "Alles" puts every quick
  filter off and is lit only when none is on. Column heads sort: first order, the other way round, the standard order. The
  amount column says what the amount is ("Excl. btw", "Geland").
- The tabs of the list stand right after the title, so they do not move under the pointer when a filter comes or goes.
- Rows have two lines per cell at most, 60 px. Columns are `--wk-cols` per list, in three sizes of the panel (container
  `rg`): under 860 px Inhoud goes on Facturen, Partners and Archief (the margin then stands under the amount), and the eye
  button; under 720 px (half a screen) one column more goes (`.rg-away`) and what it said stands under another one
  (`.rg-small`), the tools show their icon only. Under `REGISTER_ONE_ROW_MIN_PX` the tabs get a row of their own below the
  title. Cells wrap or drop a part, they do not cut an amount. Two containers with one name show their PO number.
- A task in a quote's Status takes the place of the date, but never of what he must know: expired ("verliep …"), "Vervallen"
  or changed by the customer (`alwaysShown`). A credit note says what is still open first, then the rest (`creditParts`).
- The lists print as a list: `@media print` in order-register.scss leaves the bar, the tabs and the panel out.
- The side panel (space, the eye, the button on the bar) stands beside the rows from `REGISTER_DOCK_MIN_PX`, else it slides
  over them. While it is open a click shows a row in it, a double click or Enter opens the document. Its links open the part
  they name (`/purchasing/33?tab=kosten`).
- The arrow keys, Home and End walk the rows (`walkRows`), from the row in the panel, and leave the panel's own keys alone; a
  partner container has a menu at the pointer like every row.
- `shared/party-mark.ts` gives a customer or supplier the same initials and colour everywhere.

## Forms that patch a draft (2026-12-22)

`(patch)="draft.set({ ...alias, ...$event })"` with a template alias (`@if (draft(); as alias)`) spreads the value of the
last render: two changes before the next render lose the first one (a payment date typed and at once followed by the
amount was sent as today). Always `patchDraft(draft, $event)` from `shared/patch-draft.ts`.

A day that means today is `brusselsToday()` (`shared/product-incoming.ts`), never `new Date().toISOString().slice(0, 10)`:
that is still yesterday until 01:00, in summer until 02:00 (a new payment got the wrong day, an invoice was late a day later).

## Standing conventions (agreed with the owner)

- **Code and code comments in English; UI texts in Dutch.** Commit
  messages in English, grouped per topic.
- Standalone components, signals, zoneless change detection, OnPush
  everywhere. Inline templates+styles in the component `.ts` files.
- No automated tests: Emre had them all removed on 2026-10-28; do not write
  or run tests. Check a change with `npx ng build` and visual checks at
  375 px and desk widths.
- **Money reads with two decimals, rounded up (owner, 2026-12-17; replaces the
  three-decimal piece amounts of 2026-09-08).** Every amount he can read shows
  exactly two decimals; more is rounded UP at the third (17,2763 → 17,28; the
  size below zero too, −12,341 → − 12,35), with a hair of tolerance so a stored
  2-decimal amount never climbs a cent. Never 3 or 4 decimals again: not per
  piece, not in ranges, hints, placeholders or tooltips. Whole-euro tiles,
  percentages, exchange rates (four decimals), kilos, m³ and quantities stay.
  The rule lives in `shared/money.ts` (zero imports: `ceilTo`, `centUp`,
  `formatEur`, `formatMoney`, `formatAmount`, `sameCents`, `shownDifference`,
  `hasSubCents`, `formatOutsideUnit`, `costPlusMarkup`); `shared/pipes.ts`
  re-exports it and its pipes `eur` (0 or 2 only), `cur` and `amount` (no sign)
  go through it, as do `signedEur`, `eurText` (stock-batch-units, written out
  because that file has no imports) and the trend chart's `[roundUp]`.
  - A price the ERP calculates is rounded up to the cent: `costPlusMarkup`
    mirrors the server's `Product.costPlusMarkup` (`catalogueAt`, the product
    editor's and the sales editor's catalogue price), a per-piece price from a
    display price (`otherBasisPrice`, `otherSideCost`, `convertedPrice`).
  - A difference of two unit prices is the difference of the two shown prices
    (`shownDifference`): 3,43 next to 3,43 is 'gelijk'; a range whose ends read
    the same is one figure (`sameCents`). Margins per unit (product page,
    product editor, sales line), Kostprijzen toepassen, the cost history, the
    receipt line of the Nacalculatie, the drift notices all do this. Build-ups
    (cost history Opbouw, the price build-up, the sales cost popup) round each
    part up and close with an 'Afronding' row on the total as it reads.
  - Nothing stored changes: totals, VAT, payments, stock values and stored unit
    prices with four decimals (container-cost lines, a converted EXW price, a
    partner's auction price) stay exact and quantity x price keeps using them.
  - A field that edits such a stored price shows two decimals (rounded up)
    without focus and the exact value with focus, and writes nothing unless he
    types: `appDecimal cents`, the partner money field, the sales line price
    (`shownLinePrice`/`priceFocus`), the PO line price (`shownExwPrice`), the
    credit note price, the write-down market value, the receipt value in
    Analyses and the cash forecast's per-piece markup. The credit note's
    'Hoogstens' check compares the exact price and takes the two-decimal
    figure he sees as that exact price. A field of a calculated price per piece
    (the target price in 'Enrosed kost per product') shows two decimals rounded
    up, and a third decimal he types is rounded up (`setTargetUnit`).
  - The partner portal (outside) puts '≈ ' before a unit price that is not
    whole cents (`priceEuro` → `formatOutsideUnit`); the ERP's own screens
    (the Veilingverkopen staff screen included) never do.
- **One phone/desk breakpoint, touch-aware (2026-10-29, iPhone Duo).** The
  desk is `(min-width: 1024px), (min-width: 680px) and (hover: hover)`, the
  phone its exact complement `(max-width: 679.98px), (hover: none) and
  (max-width: 1023.98px)`: a touch screen without hover keeps the phone
  shell up to 1023 px (an unfolded iPhone Duo is 669 × 951 points and
  reports hover: none in every pose; a landscape iPhone and an upright iPad
  too), a desktop window gets the desk from 680 px as before (the rail to
  1023, the full sidebar from 1024). Write both lists out in full in CSS
  (183 queries were swept on 2026-10-29; never a bare 680 px query again);
  in TS use `DESK_MEDIA` / `PHONE_MEDIA` / `deskViewport()` or the
  `DesktopViewport` signal (core/platform/desktop-viewport.ts), never
  `innerWidth` or `screen.width` (stale after unfolding). Wide-phone
  rules (600-1023 px, hover: none: `WIDE_PHONE_MEDIA`) are the subject of
  "Wide phone shell (iPhone Duo, 2026-10-29)". Visual checks: 375/390 px,
  669 and 951 px with touch emulation, and the desk.
- Errors surface via `messageOf(failure, fallback)` - the backend sends
  readable Dutch messages on 409s; show them.

## Design system ("iOS 26" look, owner-approved)

- Accent palettes (core/platform/theme.ts): six, green is the default,
  stored per device, purely cosmetic. There is NO customer-safe/privacy
  mode: fd979b4 (2026-08-23) removed it and the brand-mark double-tap. Cost
  prices, margins and purchase figures are always visible to staff; only
  PDF choices (internal vs supplier/customer) differ. Rebuilding a
  customer-safe mode is an owner decision.
- One shell, the workspaces' look everywhere (redesign 2026-10-16, see
  "Shell and motion"): a dark source-list sidebar on the desk (the wk-side
  colours), the 52 px toolbar with a crumb, and on the phone the iOS 26
  large title condensing into a glass bar, the kit's floating 60 px tab bar
  and the round '+' beside it. The page bar's glass sits on
  `.appbar::before` (blur on the bar itself creates a containing block that
  breaks `position:fixed` children - learned the hard way with the
  notification sheet).
- Hand-drawn SVG icon set in `shared/icon.ts` (24-grid, round caps).
- Skeleton loaders (`shared/skeleton.ts`: list/card/lines/stats, and
  table/group since 2026-10-16) instead of "Laden…" - the layout never
  jumps. A failed load shows `app-load-error`.
- Cost breakdowns read as "the journey of the goods": `.cost-section`
  micro-headers + `.cost-hero` framed total (shared by sales totals,
  purchase totals and purchase view).
- Product view uses bento `spec`-tiles for identity facts; money stays in
  stat rows (tiles everywhere proved less scannable).
- Motion: the tokens and mo-* utilities of styles/motion.scss (see "Shell
  and motion"); `.anim-rise` stays for opt-in blocks. Everything is
  instant under `prefers-reduced-motion`. `--muted` is #736a64 (AA).
- Dark appearance (2026-12-22): `--rose`, `--ok`, `--warn`, `--danger` and `--blue` are pale there, made for text.
  A fill under white text is `--action` (hover `--brand-deep`), what stands ON a filled signal colour is
  `var(--surface)`, dark brown or red text on a soft tint is `--warn-ink` / `--danger-ink`. A fixed light colour without
  a token gets its dark twin with `light-dark(light, dark)`. In light all of these are the colours they were.

## Workspace kit (2026-09)

Shared building blocks for the desk and iOS 26 (Liquid Glass) layouts of
the workspaces. All CSS lives in one global partial,
`src/styles/workspace-kit.scss`; kit components have no styles array.

- Prefixes: `wk-*` is the desk (DesktopViewport.active(), 680 px and up),
  `ios-*` the phone; `tone-*`, `wk-meter`, `wk-equation`, `wk-amount` and
  `wk-dot` work on both.
- Opt-in: the desk shell (`.shell--workspace`) locks page scrolling only
  when the routed page renders `.wk-page`; the phone shell
  (`.shell--workspace-phone`) hides the ERP `.tabbar` only when the page
  renders `.ios-page`. A page that renders neither looks as before.
- Pieces (src/app/shared unless noted): `app-segmented` (desk/ios,
  tabs/radio, arrow keys; `.ios-seg--stacked` puts an icon over an 11px
  label so five view tabs fit 360px; `SegmentOption.sub` puts a small second
  line under an ios label and makes the control `.ios-seg--sub`, 46 px, as
  Lading's "Euro" over "120×80", 2026-11-25), `app-ios-nav` (large title that
  condenses into a glass bar; [lead] [trail] [caption] [below] slots;
  `customLarge` + [hero] put the screen's own block in place of the large
  title and the bar condenses when the block's own h1 has gone under it, not
  when all of the block has; two states on the bar: `ios-nav--condensed` and
  `ios-nav--stuck`, the [below] sub-bar on its sticky line; `ios-nav--large`
  on a large title), `app-ios-tabbar`
  (floating tab bar plus accessory button; tabs use replaceUrl),
  `[appSwipeActions]` (multi-action swipe rows, geometry in row-actions.ts),
  `app-wk-side-foot` (sidebar foot with "Terug naar …" and the account),
  `keyContext()` (typing / overlay / scope checks for shortcuts; a character typed while the focus only rests on the
  shell's navigation belongs to the page, Enter, Space and arrows stay with the link),
  `elementWidth()` + `WK_DOCK_MIN_PX` (inspector docks at 1000 px of page
  host, else a drawer), `WorkspaceReturn` + `returnLabel()` in
  core/platform (remembers the ERP screen a workspace was opened from),
  `MediaApi.allAssets()` + `collectPages()` (paging past the server's
  200-row cap), `appAuthLazy` on AuthImage, `Ui.toast(text, kind, action)`
  for undo toasts, `variant="ios"` on app-sheet and app-context-menu,
  `iconName` / `checked` / `cancelLabel` on context menus (a `disabled` item
  is greyed in the phone sheet as in the desk popover), and about sixty
  icons in icon.ts ('more' is the horizontal ellipsis).
- Tones: `tone-accent`, `-ok`, `-warn`, `-danger`, `-blue`, `-teal`,
  `-amber`, `-green`, `-plum`, `-grey`, `-ink` set `--tone` for tiles,
  pills, chips, dots, meters and swipe buttons. Record types: Product and
  Reeks accent, Inkooporder blue, Kost teal, Planner amber, Niet gekoppeld
  grey. Payees: Leverancier accent, Douane & transport blue, Inspectie &
  andere kosten amber, Bijkomende kosten grey.
- Trap rule: size containers (`.wk-toolbar`, `.wk-pane`, any `container:`
  element), transformed elements (`.ios-swipe__row`) and blurred elements
  trap `position:fixed` children. Render app-sheet, app-context-menu,
  `.wk-inspector--drawer` and Quick Look at page-host level. Sticky bars
  blur only on `::before`.
- Areas scope under their host: never restyle a bare kit class; override
  kit custom properties only (`--wk-cols`, `--wk-group-span`,
  `--wk-sticky-top`, `--wk-max`, `--wk-side-w`, `--ios-inset`,
  `--ios-sep-inset`). Area partials: finance-workspace / finance-phone /
  finance-legacy, files-workspace / files-phone, purchase-payments,
  purchase-phone.

## Desk kit (2026-12-21)

The owner asked for "echt desktop like experience. componenten enzo popups": on a computer the ERP should measure and
behave like a desktop application. Two earlier rounds that re-laid out screens were turned down, so this is a layer on
the component level only: no screen shows other information, or the same information in another place, than without
it, and it adds no words.

**What it is.** Two artefacts that hook onto the markup the app already draws, plus a little wiring:

- `src/styles/desk.scss` + `src/styles/desk/_*.scss` -> `desk.css`, a bundle of its own (angular.json, `inject:false`,
  like `host-r5`). It is linked from the `<body>` of `index.html`, before `<app-root>`: outside the initial bundle, and
  after every other sheet in the cascade (Angular appends component styles to `<head>`), so a kit rule wins a tie.
- `src/app/desk/desk-kit.ts` + `desk-*.ts` -> one lazy chunk, started by `main.ts`. Framework-free on purpose: plain
  delegated listeners on the document, no Angular import and no import from the rest of the app. It reads markup
  (`.overlay > .sheet` is a dialog, `.cm` a menu) and never calls into components, so no feature file knows the kit.
- A script in `index.html` marks the device before the first paint; `shared/appearance-control.ts` shows
  "Desktop: nieuw / Desktop: klassiek" on such a device (`localStorage['enrosed.deskKit'] = 'off'`): the owner's own
  way back, and the first thing to try when a desk screen looks wrong.

**When it applies.**

- `<html data-desk-device>`: `(min-width: 680px) and (hover: hover) and (pointer: fine)`, not the native host, and not
  switched off. A phone, an iPhone Duo in every pose and a touch tablet never match. This is narrower than `DESK_MEDIA`
  on purpose: compact controls are for a mouse.
- `<html data-desk>`: that, and a staff screen of the ERP: the shell without `shell--bare`. The login page, a
  customer's quote, the partner portal, the terms for a visitor and the Mail app stay out. `index.html` makes a first
  guess (a staff session and the address, followed through the Navigation API); `app/desk/desk-screen.ts` keeps it
  right from the shell's class once the app runs, and only while `desk.css` really has rules. If the chunk does not
  arrive, `main.ts` takes the guess back (`data-desk-kit="failed"`).
- Every style rule goes through `desk/_scope.scss` (`@media screen { :root[data-desk] { … } }`), every behaviour asks
  `deskOn()` when its event arrives, and what a behaviour holds on the page (a tip and the title it set aside, a
  panel's place, a measure on `<html>`) is given back through `onDeskChange()` when the kit stops applying. Without
  the attribute neither file does anything; print is never touched.

**What it does.**

- Controls (`_base`, `_controls`): one compact scale, 32 px with 13 px text (small 28 px); chrome is not selectable
  text and drags no ghost; one keyboard ring; native controls in the accent; thin scrollbars; hover, disabled and
  read-only looks for fields, written to lose to any look a feature gave its own.
- Dialogs (`_dialogs`, `desk-dialogs.ts`): every `<app-sheet>` is a window. A dim without blur; the title bar moves it
  (by `left`/`top`, a double click puts it back); the first focus goes to the first field in view when one stray key can
  do no harm there (an empty line of text, a search box, a customer or country picker), else to the dialog itself, and
  never to the ×, nor to a field in the lowest quarter (content that arrives later pushes it out of view); a click beside a dialog that stays answers with a ring; Cmd/Ctrl+Enter presses the one
  main button of the top dialog (never a danger button, never under the 3D view, the lightbox or another layer); one
  button alone in a foot stands at the right in its own width. The
  confirm question is a narrow alert and keeps the app's first focus on Annuleren, for every question: many that are not
  marked `danger` still issue, book or give access. Meldingen and Tabel aanpassen open as a panel at their control (the list `LIGHT`:
  a sheet joins it only after it was looked at). The photo lightbox answers Escape and the arrow keys.
- Menus (`_menus`, `desk-menus.ts`): the row menu as a desktop menu (28 px items, one highlight for mouse and keys,
  type-ahead, the row a menu is about stays marked); a right-click on a Voorraad, Douane or "Te doen" row opens that
  row's own ⋯ menu (`ROW_MENUS`); the other small panels share one look.
- Tooltips (`_tooltips`, `desk-tooltips.ts`): one small tip from the `title` the app already wrote, or the
  `aria-label` of an icon-only control. Never for a whole row (the browser's own late hint keeps serving those).
  While a tip shows, the element's title is left as an EMPTY attribute, not removed.
- Keys and lists (`_lists`, `desk-keys.ts`): arrow keys walk a list that has no keys of its own; Cmd/Ctrl+S never opens
  "Save page as"; a held Enter does not run on from a button into what it opened; the wheel scrolls the form and never
  steps the number field that has the focus, and the page behind a dialog stays where it is. The row gestures of Verkoop and
  Inkoop (two-finger swipe, mouse hold) are the app's own and are not touched.
- Shell (`_shell`, `desk-shell.ts`): toasts never cover a dialog's foot buttons; the fixed action bar keeps inside the
  page card. The tabs above the page have their own section ("Desk tabs").
- Areas (`_area-sales`, `_area-purchasing-products`, `_area-money-home`, `_area-workspaces-settings`): what only one
  area needs: finger-sized controls with a feature's own class, a popup that scrolled long while the window had room,
  a control drawn over text at 1070 px.

**Rules for who changes it.**

- A kit rule outranks the app's own state and variant rules for the property it sets (`:disabled`, `--primary`,
  `app-sheet.mo-leaving …`): set only what the kit means to own, and restate the app's states where it sets
  `animation`, `background`, `box-shadow` or `opacity` on a shared class (`desk/_dialogs.scss` restates leaving).
  A default that must lose to every feature look is written with `:where()`.
- `!important` only on measures (min-height, height, padding-block, font-size) of the compact scale in
  `desk/_controls.scss` (about 220 rules in feature files restate phone sizes, up to ID specificity) and in an area
  partial that answers it. Never on a look.
- Colours from the tokens of `_materials.scss` (dark appearance and the themes follow); the kit's own measures are
  the `--dk-*` of `desk/_tokens.scss`. Never `@use` a partial that emits app rules from the kit.
- A shared partial names an area's class only where one rule serves several areas (the scrolling chip rows, the inline
  field rows); an area rule names its place (the feature's host element).
- A dragged dialog moves by `left`/`top`, never by a transform (the trap rule of the workspace kit).
- Nothing the kit draws may match the overlay registries (`.overlay, .cm, [data-kit-overlay], .toast, [role=dialog]`).
- The kit never keeps a pointer or wheel event from the app, and never presses a control the user could not press.
- `desk.css` has no hash in its name, so a release that changes only that file renames nothing and an open tab would
  not load it: raise `DESK_STYLES_VERSION` in `app/desk/desk-kit.ts` with every change under `styles/desk*`.
- One feature hook: the give-way rule for "Versturen met AI" knows that sheet by `data-panel` on its `.qa`.
- New desk-level UI work belongs here, not in a feature's phone styles. It is checked at 1070 x 800 (the owner's
  window) and 1440 x 900, in the dark appearance, with "Klassiek", and by proof that a phone pose carries neither
  attribute on `<html>`.

## Shell and motion (redesign foundation, 2026-10-16)

The foundation of the 2026-10-16 redesign (contract:
scratchpad redesign/foundation/design.md + critique.md; the critique wins).
Areas build on these pieces and never restyle `.sidebar*`, `.appbar*`,
`.tabbar*`, `.fab` or bare kit classes; they use the inputs, tokens and kit
pieces below. Every package is its own commit and reverts alone (F0
helpers, F1 load, F1b deferred workspace sides, F2a motion and kit pieces,
F2b sheet/toast leave, F5a desk chrome, F5b dark skin, F4a phone header,
F4b tab bar and '+', F6 Meer, F7a 404/titles/badges/contrast, F3 phone
push/pop, F7b login/Sneltoetsen/progress/preload). The review's fix round
(2026-10-17, "Foundation fix: …") added one commit per finding on top;
F3 now reverts together with its fix 69131f3 (`git revert 69131f3
19e1238`), the other packages still alone. Files: styles/shell.scss
(page header, sidebar functions, key cap), styles/shell-sidebar.scss (the
dark skin, after shell), styles/shell-tabbar.scss (tab bar and '+', after
the workspaces' phone partials), styles/motion.scss (tokens, sheets,
confirm).

**Initial bundle budget.** angular.json fails the production build above
1 MB initial (styles.css, main and the shared chunks). The base was at
972.9 kB; the foundation leaves it at about 936 kB because the workspace
sides (Documenten & media, Kosten & bank, Website beheren and what they
import, 66 kB) are `@defer` blocks in the shell now, and the shell's extras
load lazily: the phone motion, the '/' and '?' keys and the route progress
with preloading are install functions imported from their own effects in
App, and Sneltoetsen is an `@defer` block. Keep new shell code out of the
first screen the same way; area CSS in global partials counts against it.
Main stood at 951.05 kB before the native host (2026-10-29); the host adds
only its facade (`HostBridge`: detection, the transport, the signals) and
host.scss to the first screen, because `host-bridge-impl.ts` and
`host-symbols.ts` load through `import()` inside a host, and the production
initial total was 969.33 kB (188.28 kB transfer, 12 files; 967.77 kB before the refused back and the hidden boxes of 2026-10-30, 967.09 kB before the review's fixes of that day, 963.20 kB before the bands' opaque rest, the sales steps' band and the card covers of 2026-10-30, 960.01 kB before the host's strip offsets, stuck bands, sales card and sheet cards of that day, 959.02 kB before the legacy bar's glass and the home's four-block Cijfers row of 2026-10-30, 958.21 kB before the detail screens' host rules of that day, 956.73 kB before the glass bands, the home rows and the large-title hysteresis; main 951.05 kB in 9) and is 971.61 kB (188.59 kB transfer) since the pallet round of 2026-11-04 (970.8 kB when Palletberekening shipped): the baseline from now on.

**Motion** (`src/styles/motion.scss`, loaded after the kit; `shared/motion.ts`):
- Tokens: `--dur-1` 120 ms (press, hover, fades), `--dur-2` 200 ms (menus,
  drawers, accordions, list insert/remove), `--dur-3` 320 ms (phone push,
  sheets), `--dur-out` 220 ms, `--ease-out/-in/-spring/-snap`, `--mo-shift`
  28 px, `--mo-lift` 8 px. Use them with a fallback in area partials:
  `var(--dur-2, 200ms)`.
- Keyframes (enter ones end on `transform:none`, trap rule): `mo-fade-in`,
  `mo-fade-out`, `mo-push-in`, `mo-pop-in`, `mo-lift-in`, `mo-sheet-in`,
  `mo-sheet-out`, `mo-dialog-out`, `mo-toast-out`, `mo-row-in`,
  `mo-row-out`, `mo-hold`.
- Utilities: `.mo-enter` / `.mo-leave` for rows the user adds or removes
  (`animate.enter="mo-enter"`, `animate.leave="mo-leave"`; never on data
  loads), `.mo-fade`. Page changes fade `.content` over `--dur-1`.
- Sheets (F2b): app-sheet leaves through Angular's `animate.leave` (host
  class `mo-leaving`; the host runs `mo-hold` so Angular waits): the
  backdrop fades, the phone sheet slides down, the desk dialog fades and
  shrinks, 220 / 120 ms. The component is destroyed at once (closing stays
  synchronous) and the leaving overlay takes no taps. Toasts leave with
  `mo-toast-out` (`animate.leave="mo-toast-leaving"`). Phone drag to
  dismiss on the grab and the head (`shared/sheet-drag.ts`): starts after
  8 px and never on a control (the × keeps its click), closes beyond
  120 px or on a 0.6 px/ms flick, else springs back; no transform stays.
  `Ui.confirm` renders `<app-sheet variant="ios">` with `.confirm-message`
  and `.confirm-actions` (phone: stacked, the main choice on top).
- Phone push, pop and tab (F3, `installNavMotion` in `core/platform/nav-motion.ts`, lazy): the
  direction from `navDirection()`; right after the arriving page's first
  render its blocks (`nav-motion-targets.ts`: `.content`, the large title,
  the children of `.ios-page` / `.mpo-phone`, never a fixed bar, overlay or
  anything holding one) slide 28 px in over `--dur-3` / `--ease-spring`, or
  fade over `--dur-1` for a tab. It runs on the Web Animations API, not a
  CSS class, so an element's own CSS animation never restarts, content
  arriving later never slides, and nothing remains; `.main[data-nav]` is
  set while it runs. Off on a desk, under reduced motion, and when a sheet
  is open on arrival. Back navigations by URL pass `info: { nav: 'pop' }`
  (NavHistory, IosNav). A fixed bar inside a page's `.content` must be in
  `NAV_FIXED_SELECTOR` (`.builder-actions`, the phone save bars) or carry
  `data-fixed-bar`, so the block holding it never slides.
- Press: `scale(.97)` on touch only; desk buttons never shrink.
- Reduced motion: tokens 0, one 0.01 ms cycle for anything left (loops
  stop), `scroll-behavior:auto`; `installReducedMotionScroll` (App) turns
  `behavior:'smooth'` from code into `'auto'`. New code may use
  `scrollBehavior()` / `prefersReducedMotion()`.

**Page header** (`shared/page-header.ts`, styles in `styles/shell.scss`; the
host stays inline):
- Inputs: `title`, `subtitle`, `showBell`, `titleEditable` /
  `(titleChange)`, `backTo`, and new `[parent]` (`{label, url,
  phoneLabel?}`; undefined = `parentOf(url)`, null = no crumb) and
  `[large]` (undefined = a phone large title on root screens, i.e.
  `parentOf(url) === null`). `showBack` no longer changes what renders.
- Desk: 52 px toolbar (`--appbar-h: calc(52px + safe-t)` from 680), title
  18/720, crumb "Inkoop ›" on detail screens (a real link; a click goes up
  through NavHistory), the subtitle stacked under the title when a crumb
  shows, inline otherwise; projected `.btn` (direct children) at 32 px, a
  divider and the 32 px bell. No crumb when it would repeat the title (the
  desks' loading and error bars). A title that would be cut folds the crumb to
  a chevron, then away.
- Phone: 44 px bar (`--appbar-h: calc(44px + safe-t)`), large title 34/800
  with the subtitle as caption on root screens (condenses into the glass
  bar, `observeLargeTitle` in `shared/large-title.ts`, shared with
  app-ios-nav), the glass bar with title over subtitle on detail screens
  (the sales editor's is opaque, over its dark card).
  Back control: none on the five tab roots, else the screen below in the
  history ("‹ Verkoop", history back), without history the parent's label,
  backTo's screen label, or the root of the screen's tab (`phoneTabRootFor`:
  "‹ Verkoop" on Klanten, "‹ Meer" on a Meer-only screen); over ten characters, or when the title
  would be cut, a chevron circle; still cut, an editable title's pencil goes
  (`.appbar--tight`, the button keeps "Titel wijzigen"). "Cut" is measured
  unrounded (`textCut`: a Range over the text against its box; scrollWidth
  hides a sub-pixel overflow the browser still ellipsizes). A header that
  goes away without a navigation (a loading state) gives the tab its route
  title back. Projected `.btn` become glass capsules
  (primary: accent), `.btn--icon-mobile` glass circles, the bell a glass
  circle with the red badge. `.content` right after a large title gets
  padding-top 4 px.

**Desk sidebar** (`app.ts`, rendered from `NAV_GROUPS`; its functions in
styles/shell.scss, its dark skin in styles/shell-sidebar.scss):
- Dark skin (F5b): 248 px `--wk-side-bg`, logo inverted, Dashboard, five
  accordion groups (one open, following the route; only a user toggle
  animates, `sidebar--animate`; a closed list is `visibility:hidden`), a
  hairline, the three workspace doors, then the foot: "Meldingen op dit
  toestel" (`NAV_DEVICE`), six 18 px swatches, the user, the '?' key cap
  (Sneltoetsen) and Afmelden. Counts are light accent chips
  (`--side-count-bg` / `--side-count-ink`).
- 680-1023: the 88 px rail (the E tile, icon over the short label; counts as
  16 px chips capped at 9+, the login requests also on Meer below 900, where
  Login-aanvragen is not in the rail; every link has its label as title, as
  the rail cuts long ones); 680-899 shows
  Home, Verkoop, Inkoop, Producten and Meer only.
- A skip link "Naar de inhoud" is the first Tab stop (focuses
  `.main#inhoud`, which has no tabindex of its own: the skip lends it one
  until the next blur or press, or a click on text would take the focus off
  <body> and stop the workspace shortcuts). The workspace sides render only
  for a signed-in user (a logged-out hard load keeps the placeholder, so no
  401 drops the login's returnTo). The shell's url signal starts from the address bar (no
  sidebar flash on a hard load of a workspace). `/voorwaarden` is bare
  only for customers. At 1024-1279 `.content` pads 16 px (the desks 14)
  and the fixed `.action-bar` starts at 264 px (100 px in the rail).

**Phone tab bar and '+'** (F4b, styles/shell-tabbar.scss): `.tabbar` has the kit
geometry (60 px floating glass, `--tabbar-h` = `--ios-tabbar-h`), labels in
`.tabbar__label`, an accent pill under the open tab, red badges (9+). Every
list `.fab` is the round accent accessory on the bar's baseline (its text
stays the accessible name) and the bar narrows beside it (9.5 px labels).
`.fab--text` keeps an action's words ("Container kiezen", Partner scope) as
a labelled pill above the bar. Staff screens use `--bg` #f2efeb on the
phone, as the status-bar theme-color and the manifest do.
Long press (2026-10-20, `core/platform/tab-menu.ts` + App): about 450 ms
on Verkoop, Inkoop or Producten (cancelled past 10 px; Android's own
contextmenu may open it a little sooner) opens a glass `role=menu` above
that tab, centred on it and kept within the bar: the tab root in full
("Verkooporders") first, then Meer's rows for that group (short labels,
counts, the current page in the accent pill, only under the lit tab:
`menuRowCurrent`). Tap a row or slide onto it
and let go; a tap outside (the backdrop, z 70, covers the page and the
'+'; the bar is raised to 71 above it while open, so another tab still
takes a press), Escape (focus back to the tab), a route change or a page
scroll closes it. The click that ends a long press is swallowed in the
capture phase, before RouterLink; a plain tap still goes to the tab root.
The bar and the menu have no callout, selection or link drag (the menu
also cancels `contextmenu`: Android's link sheet), and the three tabs are
`touch-action: none`. Shift+F10 / ContextMenu opens it from a focused tab;
Space opens a row as Enter does; `data-kit-overlay` stands the page's keys
down. It scales in on `--dur-2`, the menu token. Home and Meer get none;
the desk is unchanged.
Decided by Emre (2026-10-20, fewer trips to Meer): a page that is a row of
a tab's menu belongs to that tab. Klanten, TICA, Wijzigingen,
Login-aanvragen, Prospects, Contactaanvragen and Landen & vracht light
Verkoop; Leveranciers and Douane Inkoop; Voorraad, Jaarinventaris,
Locaties, EAN-codes, Categorieën and Catalogus PDF Producten, each with
what lies below it (`PHONE_TAB_PAGES` in phone-tabs.ts, kept equal to the
`tabMenuFor` rows by a test). Without history their back goes up to the
tab root ("‹ Verkoop", "‹ Inkoop", "‹ Producten"); those pages set no
`backTo="/more"` any more. The menus' views of Instellingen (Kortingen,
Catalogusdata: `/settings?sectie=…`) stay Instellingen's and light Meer,
so the menu marks them current under no tab. Picked from the menu, a page
of the lit tab arrives as a push from anywhere in it (`menuRowInfo`:
Klanten from an order never slides back as a pop); the tab root and a
page you are on or under keep the plain rule, so they go up: under by
path, an exact row too (Voorraad from Jaarinventaris), or by `parentOf`
(Catalogus PDF from its texts; `liesUnder` in tab-menu.ts); a view of
Instellingen only by its query. A page of another tab (Klanten picked on
Meer) is a tab switch. One navigation per pick, so the tab pill moves once.
Instellingen's phone rows push only while their page lights Meer
(`SettingsOverview.rowInfo`): Douane (Inkoop) and Categorieën (Producten)
name no direction and fade as a tab switch.
Open for Emre: the open login-request count stays on the phone Meer tab,
though Login-aanvragen now lights Verkoop. Kept so
for now because the Verkoop tab's number is the bell's (`actionCount`,
"the two cannot drift apart"); the count still shows on the Login-aanvragen
row of the Verkoop menu, on Meer's Verkoop group and as a Home task. If he
wants it on Verkoop, the tab sums both as the desk's group header does
(`groupCountKeys`); the 680-899 rail's Meer keeps its count either way
(Login-aanvragen is not in that rail; shell-contract.test.mts).

**Meer** (F6, `features/more/more-page.ts`): `app-page-header` (large title,
"Aangemeld als …", the bell) over the kit's inset groups rendered from
`NAV_WORKSPACES` (Snel naar), `NAV_GROUPS` via `meerItems` (Werkruimtes, one
exclusive `ios-disclosure` per group, sidebar order, counts as `ios-count`)
and `NAV_DEVICE` plus Weergave (App op dit toestel), then Afmelden. A new
navigation item belongs in nav-items.ts: the sidebar and Meer both show it.

**App fixes** (F7a): an unknown address shows `features/not-found`
("Pagina niet gevonden", behind authGuard, inside the shell) instead of
redirecting; Dutch aliases (verkoop, inkoop, producten, voorraad, klanten,
leveranciers, instellingen, kosten, bank, documenten, media, analyse, home,
verkoop/:id, inkoop/:id, producten/:id); every route has a `title` (a sales
document is "Verkooporder", as Inkooporder)
(`EnrosedTitleStrategy`, "X — Enrosed", skipped when only the query
changes; a page header's own title wins); `WorkQueue.startAutoRefresh()`
(App, while logged in) refreshes the counts on focus/visibility after a
minute and every five minutes while visible. An unforced `refresh()`
shares a fetch under way and reuses one that answered without an error
less than 5 s ago (`QUEUE_REUSE_MS`), so the shell's start refresh and the
home/bell/Meer asking on arrival are one pair of calls; after a change of
our own, force it.

**Login and keys** (F7b): the login page preselects the last account
(`enrosed.login.last`, the name only), focuses the password when it can,
has an eye toggle and fits 375x667. On the desk '/' focuses the page's
search (`PAGE_SEARCH_SELECTOR`; mark yours with `data-page-search`) and '?'
opens Sneltoetsen (`shared/shortcuts-sheet.ts`; areas append their screen
keys to `PAGE_SHORTCUTS`); never while typing, behind a sheet or in Kosten
& bank / Documenten & media. A slow navigation shows the route progress
line (200 ms after its guards); the five tab roots and the three workspace
sides preload when idle (not on saveData or 2G), once, and only for a
signed-in user on a staff screen (`preloadWanted`: never on /offerte, not
on /login). Signing in replaces the login entry (`replaceUrl`), so back
never shows the form again.

**Navigation helpers** (core/platform, pure and node-tested unless noted):
- `nav-items.ts`: `NAV_HOME`, `NAV_GROUPS` (five groups, items with label,
  short, meerLabel, icon, link, query, exact, countKey, groupCount, hint,
  railMain, wide, newUntil, tabRoot, tone), `NAV_WORKSPACES`,
  `NAV_DEVICE`, `NAV_MORE`, `navItemActive`, `navItemUrl`, `navItemIsNew`,
  `groupCountKeys`, `meerItems`. The desk sidebar and Meer render from it.
  `NavCountKey` names WorkQueue signals; extend it with the signal. Icons
  are unique within a group and never two look-alikes ('suppliers' and
  'truck' are the same lorry; Douane has 'customs', a stamp).
- `phone-tabs.ts`: `phoneTabForUrl` (a page of a tab's long-press menu
  lights that tab, `PHONE_TAB_PAGES`; screens reached only from Meer light
  Meer), `phoneTabRootFor` (the phone back's last fallback),
  `isPhoneTabRoot`, `PHONE_TABS`. The tab bar highlight uses it.
- `tab-menu.ts`: the long press's rows (`tabMenuFor`), press decisions
  (`startTabPress`, `pressWandered`, `clickGuardAfter`), keys
  (`isMenuKey`, `menuFocusIndex`) and `tabMenuPlacement`.
- `page-parent.ts`: `parentOf(url)` → `{label, url, phoneLabel}` or null.
- `nav-history.ts` (stack keyed by navigation id) and the injectable
  `NavHistory` (`nav-history-service.ts`, created by App): `below()`,
  `belowLabel()`, `lastUrlFor(path)`, `upHref(parentUrl)`, `up(parentUrl)`
  (history back when the parent is below, else its last URL), `back(fallback)`.
  On a pop the restored entry takes the pop's id (Angular rewrites the
  browser entry's navigationId) and must show the same path (after a
  reload ids restart at 1). Every entry also carries `page`, the router's
  `ɵrouterPageId` (its place in the browser's history): a pop finds its
  entry by that first (`restoredEntry`), by the restored id only where no
  page is known. `keepForReload()` / `dropKept()` / `kept`: the stack
  survives a reload the app starts itself (see "A newer build in an open
  app"). "Below" is the first entry that shows another
  screen: the sections of `/analyses/:section` count as one
  (`navScreen`, `screenBelow`; back goes there with `historyGo(-n)`);
  `/settings?sectie=…` and other query views stay entries of their own.
- `nav-direction.ts`: `navDirection(prev, next, trigger, info, PHONE_TABS)`
  → push / pop / tab / none; a navigation may name itself with
  `info: { nav: 'push' }` (the phone motion reads it).
- `app-shortcuts.ts`: `GLOBAL_SHORTCUTS`, `PAGE_SHORTCUTS` (areas append
  rows for their routes), `pageShortcutsFor`, `shortcutCommand` ('/' and
  '?'), `PAGE_SEARCH_SELECTOR` (`[data-page-search]` marks a page's main
  search).
- `return-label.ts`: `screenLabel(url)` ("Verkoop", "Order", "Inkooporder",
  "Vandaag", "Meer"…) and `capsuleLabel(label)` (≤ 10 characters, else '').
- `sidebarGroupForUrl`: `/settings`, `/settings/deleted-items`,
  `/voorwaarden`, `/activity` and sectie=company → Bedrijf; `/categories` →
  Producten & voorraad. No automatic sidebar rail any more.

**Kit pieces** (workspace-kit.scss unless noted): `.wk-subbar` (+
`__end`; sticky under the toolbar, tables after it stick under it),
`.wk-search > .wk-kbd` ('/' hint), `.ios-count`, `.ios-cell__sub--2`,
`.ios-tile--sm`, `.ios-disclosure__body` (indented child cells; a
disclosure with this body, and only such a one, animates open where
`::details-content` exists), `.content--narrow` (shell.scss,
960 px), `app-skeleton kind="table" | "group"`, `app-load-error`
(`[message]`, `[title]`, `[busy]`, `(retry)`; "Dit scherm kon niet worden
geladen" / "Opnieuw proberen"), `confirmLeave(ui, save?, {message?})` in
shared/ui.ts ("Niet-opgeslagen wijzigingen", Opslaan / Niet opslaan /
Annuleren) for `canDeactivate(): boolean | Promise<boolean>`.

**Load speed**: production builds no longer inline critical CSS (one
render-blocking stylesheet, no unstyled first frame); vercel.json marks the
hashed chunk/main/polyfills/styles files immutable and push-sw.js no-cache
(check the first Vercel deployment of that change once: if it fails on
vercel.json, drop only the headers block).

## A newer build in an open app (2026-11-10)

Nothing used to make an open session load a new build: the web app only
reloaded when a lazy chunk was gone, the native shell loads its pages once
and iOS keeps an app for days. A fix that was live was not on the phone that
reported the bug. Now the app notices a newer build and reloads itself for
it, silently, at a moment when nothing can be lost.

- **Files**: `core/platform/fresh-build.ts` (pure: the constants, the build
  id, `decideBuildReload(situation)`, the rules in its head comment),
  `fresh-build-service.ts` (lazy chunk: reads the page, asks, reloads),
  `reload-guard.ts` (main bundle: the per-tab record and the questions both
  reloads share), `core/api/in-flight.ts` (requests that have not answered),
  the effect `freshBuild` in `app.ts` (signed in and not `bare()` only).
- **Build id**: the sorted hashed entry files,
  `main-D5NXTMQC.js|styles-SZC5YEUP.css`. Not the main script alone: a
  release that only changes `styles.scss` renames only the stylesheet. A
  development build (unhashed) has no id and nothing is installed.
  `buildCode(id)` is the short form on Meer's foot ("Aangemeld als emre ·
  D5NX-SZC5"): the build of that document. In the native shell every tab is
  its own web view and loads on its own, so it is the Meer tab's build only;
  the device log's `build … -> …: reload (…)` names each web view's reload.
- **Asking**: `fetch('/index.html', {cache: 'no-store'})`, parsed for the
  entry files. When the page comes back in view (`visibilitychange`,
  `pageshow`, the host's `lifecycle active`), every 5 minutes in view, on
  arrival at another screen; never more often than every 3 minutes. A failed
  check is silent and may be repeated after 20 s. A newer build's files
  (entry files and modulepreload chunks) are fetched into the HTTP cache
  first; only then is it "ready", so the reload itself needs one small file.
- **Young build**: taken only once it has been live 10 minutes (the backend
  of a release goes live minutes after its frontend). Its age is the longer
  of two lower bounds: since this device first saw it (`localStorage
  enrosed.build.seen`, shared by the tabs) and the host's `Age` header on
  index.html (Vercel's edge sends it). A roll-back to a build seen before is
  not young.
- **The API answers** (public `GET /api/auth/ping` within 1.5 s, any status
  below 500) right before every reload, else "server": a page given up while
  the backend is down comes back empty, with blank counts.
- **The two moments**. Arrival: a navigation ended on another path, the
  screen came to rest (no HttpClient request for 300 ms) within 2.5 s, and
  nobody touched it since it appeared. Quiet: away (hidden, the app in the
  background) and untouched for 5 minutes, and within 5 s of coming back,
  before anyone reads; after those seconds the time away no longer counts.
  In view: untouched for 30 minutes (someone may read without a touch; the
  pointer on an embedded frame such as a PDF preview, or the focus in one,
  counts as a touch). In the native shell also a tab that is not on screen,
  untouched for 5 minutes, while the app is in front. A search, filter,
  tick or sort set on this screen makes every quiet time 30 minutes. The
  shell's `refresh` is not a touch (it also sends one by itself for a stale
  Home); a pull to refresh is seen through its touches.
- **Never** over a sheet, popup, menu or toast (`OPEN_SURFACE`), a focused
  text field (a search field or select does not count), text typed into a
  field that is still on screen, an open file picker, a save or upload, a
  native question, unsaved work; never hidden in a browser, never with the
  native app in the background, never on `/login`, `/offerte`,
  `/voorwaarden`.
- **Once per build** per tab (`sessionStorage enrosed.build.reloaded`, shared
  with the missing-chunk reload); twice when the load never got through. A
  page that still runs another build after it stays as it is until a
  different build appears.
- **Same screen after it**: the address, the browser's history, NavHistory's
  stack (`enrosed.nav.kept`: the native shell gets the same depth and
  replaces in place), the window's scroll position and the workspace panes'
  (`enrosed.build.scroll`). Not kept: a search older than 30 minutes,
  unfolded groups, selections made by clicks. After a missing chunk the
  fresh page also goes on to the page that was clicked, or steps back
  (`NavHistory.failedNavigation` / `resume`, at most 2 minutes old).
- **Two rules for new screens**: (1) an editor with unsaved state listens to
  `window:beforeunload` and only calls `preventDefault()` while dirty or
  busy; that is also the reload's question (`unsavedWork` dispatches a
  synthetic event, no browser prompt). Work made by clicks without such an
  editor marks an element with `data-unsaved` while it exists; also work
  kept only in memory after its field or sheet is gone (Jaarinventaris
  telling: a typed count a chip or the search hides; Kosten & bank: a
  bank-cost registration or bank link waiting for its retry; the Documenten
  tray). A typed field that left the page counts as closed. (2) A popup
  that is not an `app-sheet`, `.cm`, `.wk-popover` or `[role="dialog"]` gets
  `data-kit-overlay`.
- **Try it locally** (development build only; a production build never reads
  the hook): in the console
  `sessionStorage.setItem('enrosed.build.debug', JSON.stringify({running:
  'main-AAAAAAAA.js|styles-AAAAAAAA.css', latest:
  'main-AAAAAAAA.js|styles-BBBBBBBB.css', checkMs: 2000, quietMs: 15000,
  viewMs: 30000, watchMs: 2000})); location.reload()`. Every decision is
  printed as `[build] arrival|quiet reload|none <why>`. Change `latest` to
  see the next build; remove the key to end. `ageMs` (default 0 with the
  hook) shows the young hold.
- Every release reaches open sessions within minutes, 10 minutes after it
  went live at the earliest: by then its backend is live too. "The new
  frontend works against the old backend" still holds for the minutes in
  between (cold starts, a missing-chunk reload).
- `push-sw.js` takes over at once (`skipWaiting`, `clients.claim`): it keeps
  no caches and handles no fetch, and windows that reload themselves would
  otherwise keep an old worker for good. When a sale's sound is refused in
  a visible window, the page shows the system banner itself. The toast
  comes every time anyway: a created banner can still stay out of sight
  (Focus or Do Not Disturb, an app in front on iOS), and a missed sale
  costs more than a banner plus a silent toast now and then.

## Wide phone shell (iPhone Duo, 2026-10-29)

Emre uses the ERP as a home-screen web app on an iPhone Duo (Apple's
foldable). Its CSS viewport per pose (WebKit, Safari 27.1): folded upright
382 wide, folded sideways 594 × 368-406, unfolded upright 669 × 867-902,
unfolded sideways 951 × 585-620 (the natural reading pose; the web app has
no browser chrome, so about 951 × 669 minus the status bar). Every pose
reports `hover: none` and `pointer: coarse`; a fold fires 2-3 resize
events (one transient 466 × 498) without a reload; `screen.width` stays
466 after unfolding; `100vh` is 18 px too tall when folded (use dvh).

**The shell.** Before this round the desk started at a bare 680 px, so the
unfolded Duo got the desk rail on a touch screen. Now the breakpoint is
touch-aware (see "Standing conventions"): the Duo keeps the phone shell in
every pose, and the wide phone shell is the band `(min-width: 600px) and
(max-width: 1023.98px) and (hover: none)` (`WIDE_PHONE_MEDIA`): the
unfolded Duo at 669 and 951, a landscape iPhone, an upright iPad. Nothing
of this round changes below 600 px or on the desk.

**Two tokens** (workspace-kit.scss, set under the wide query only):
`--page-col: 760px`, the page column that `.content`, `.ios-page` and
the phone purchase order (`.mpo-phone`) centre on (at 669 the column is
wider than the screen, so nothing moves; at 951 a one-column page is a
760 px column with beige on both sides and the hinge in the middle), and
`--ios-tabbar-w: 520px`, the width of every floating bar. The legacy
header follows the column (shell.scss: the bar keeps its full width and
glass, its back capsule and bell move to the column's edge, the large title
takes the column); a page that centres a narrower column sets
`--page-col` on its host (Meer: 640). Never set it to `none`: a page
that needs the whole width lifts the cap with `max-width: none` on its
`.ios-page` (the home and Analyses do).
The legacy column rule is `.shell .main .content.content` (0,4,0) on
purpose: a page's own cap on its `.content` (emulated component styles,
(0,2,0), or an area partial's `app-host .content.x`) loses there, so no
page spans the full 951 under a header that follows the column. Meer sets
`--page-col: 640px` only from 800 px; print resets the cap.

**Bars as one centred group** (upright; held sideways or beside the Duo's
strip the tab bars stand in the side rail, next section). The ERP tab bar, the kit bars (Kosten & bank,
Documenten & media), the home's '+', the labelled pill, the upload pill, the
editors' docks and the legacy action bar read `--ios-tabbar-w`: a bar
without a '+' is 520 px centred; beside a '+' the bar and the '+' centre as
one group (bar + 12 px + '+': at 951 the bar runs 179-699 and the '+'
711-771, at 669 38-558 and 570-630). Tabs are 104 px and the labels return
to the kit's 10 px. Fixed boxes are centred with `left: calc(50% - W/2)`
or `left + right + max-width + margin-inline: auto`, never a transform
(trap rule). The long-press menu reads the bar's rect when it opens, so it
follows on its own; it closes on a resize (a fold) as on a scroll. The
large title's observer rebuilds when the bar's height changes
(`observeLargeTitle`, a ResizeObserver on the bar). Since 2026-10-30 the
flip has hysteresis: two IntersectionObservers, the title condensing the
moment its sentinel passes under the bar's line and releasing only once
the sentinel is 24 px below it again, so a sentinel resting on the line (a
scroll that stops there, a rubber-band, the native shell's bar) no longer
flickers the bar, the small title or the host's native title (Emre:
"wanneer ik te snel scrol flikkert alles"). The release is bounded by where
the sentinel stands at the top of the page, so a small title under a high
line still comes back at the top. The line is the bar's height unless a
getter names another (IosNav's `stuck`: the sub-bar's own computed top), and
in a host it is read again when `data-host-strip` or `data-host-bar` changes,
two frames later too (`onHostLineChange`: under reduced motion a computed top
is one frame in flight, motion.scss).

**Sheets and toasts as cards.** Every phone `.overlay > .sheet` keeps clear
of the side insets; on the wide phone it is a floating card: 16 px off the
sides, 12 px above the home indicator, 640 px at most (a wide sheet 940),
all corners rounded, still bottom-anchored with the grab, the drag and
`mo-sheet-in` untouched; its height is `min(92dvh, 100dvh - top inset -
bottom inset - 24px)`, so a sideways phone's card never pushes its grab
over the top and an upright one never starts under the status bar.
Toasts are 440 px, centred.

**Width goes into tiles and figures, never into words or rows.** Figures go
three or four up where they form a grid (purchase Lading · Volume · Vulling,
the product's four figures, Analyses KPIs, the Kasprognose figures, Search
Console metrics, the Toevoegen tiles, the supplier sheet, Documenten's
tiles); rows, forms, groups and cells keep the phone's layout; stretched
segmented controls are capped at 480 px, left at the inset. Two columns only
where two independent blocks sit side by side and the desk already proves
the split, from 800 px (`(min-width: 800px) and (max-width: 1023.98px) and
(hover: none)`): the home (since 2026-10-30, twice that day: Kas with
Te doen right under it on the left, the Agenda beside them spanning both
rows, the second row `1fr` so the Agenda's surplus height lands there and
not half in the Kas row (a spanning item spreads its height over every
intrinsic row it crosses), the shorter column simply ending earlier; then
Cijfers across both columns, four blocks a row on five tracks: two
quarter tracks per column (215 px at 951) around a 20 px gutter track that
a `::before` keeps free in every row, so with the 10 px gaps beside it the
blocks keep the other rows' 16 + 8 + 16 px gutter on the hinge (wide
blocks span 2 there, the rows carry no gap of their own and the blocks a
10 px bottom margin, since an empty spanned row would still open a gap);
then Meer cijfers across both on a subgrid with its search card left and
its rows right; cells top-aligned, nothing on the hinge; the
`.home-phone__body` / `__col` wrappers are blocks on narrower phones and
`display: contents` only inside this query, the sections placed by
`grid-column` / `grid-row`; the '+' stays a direct child of
`.home-phone`) and Analyses (the desk's own `.an-col` pair). No list,
document, form or sheet goes two-column.

**Hover gates.** WebKit keeps `:hover` on the last tapped element, so
`:hover` rules a finger reaches sit in `@media (hover: hover)`; their
`:active` halves stay bare.

**Checking.** Headless Chrome over CDP with `Emulation.setEmulatedMedia`
features hover: none / pointer: coarse and device metrics 382 × 700,
669 × 900, 951 × 620 (and 390 × 780 as the phone reference) against a
development build, a static server with a planted staff session and a mock
API of empty shapes; the harness of the 2026-10-29 session lived in its
scratchpad (serve.mjs, mock-api.mjs, shoot.mjs; rebuild it from this
description when gone). Held sideways, the tab bar leaves the bottom for the
side rail (next section), which gives landscape phones their height back; a
short shell beyond that (`(hover: none) and (max-height: 500px)`) is not built.

## Side rail (iPhone Duo strip, 2026-10-29)

Emre, after the wide phone shell went live: the menu items belong on the
right, in the strip where the Duo's own apps put their tab bar. iOS 27.1
apps on an iPhone Duo stand their tab bar, toolbars and back button in a
strip on the side (84 pt wide; the status bar at its top, the tab bar at
its bottom, 24 pt above the edge): folded upright, folded sideways (on the
camera's side) and unfolded sideways; only the unfolded upright pose keeps
bars at the top and bottom. Native apps get the strip as a one-sided 84 pt
safe-area inset. WebKit keeps Safari 27.1's web content out of the space
behind the outer display's side controls; nothing published says what a
home-screen web app gets, and an HTML tab bar stays where its CSS puts it.

**The decision** (`core/platform/nav-rail.ts`, installed by the shell
before its first frame; `navRailFor` and `stripSide` are pure):
- the page sees a strip: one side's inset of 72 px or more, the other side
  and the top 16 px at most. `data-side-strip` and `data-nav-rail` (left or
  right) go on `<html>`, and the rail stands in the strip, centred;
- otherwise a touch screen of the phone shell held sideways and at least
  340 px high (`(hover: none) and (max-width: 1023.98px) and (orientation:
  landscape) and (min-height: 340px)`: an unfolded Duo whose strip stays
  outside the page, the Duo folded sideways, a landscape iPhone), or an
  iPhone Duo folded upright (`data-duo` and `(hover: none) and
  (orientation: portrait) and (max-width: 383.98px)`; a Split View pane on
  the unfolded display is 385-475 px and keeps the bottom bar, since the
  page cannot tell which pane it is in): `data-nav-rail="right"`. (The
  folded-upright rail was removed again the same day, see "On the Duo
  itself"; the landscape case stands.) The rail stands 10 px inside the right safe area and the page
  keeps clear of it (the lane, `--rail-lane`: the rail and 10 px on each
  side). Lower than 340 px (a phone browser's landscape tab with its bars,
  about 300 px) the rail and its '+' (318 px) would run off the top, so the
  bottom bar stays;
- otherwise the bottom bar. The insets are read from a hidden fixed probe
  padded by `env(safe-area-inset-*)`, again on every resize (twice: iOS
  settles them late) and whenever either media query flips.

**On the Duo itself** (`data-duo`, no strip inset; Emre, 2026-10-29: "rechts
helemaal tegenaan"): unfolded sideways (the 867 px page; a device
measurement, github drudge/sable#480, has the strip on the right in both
turns) the rail stands against the page's right edge (`--rail-x:
env(safe-area-inset-right)`, 0 there) with an 8 px lane to the content, so
beside the strip it is as far right as the page goes. Folded sideways
(594 px) the strip is on the camera's side, left or right, which the page
cannot tell: the rail keeps its 10 px margin there. Folded upright (382 px)
and unfolded upright (669 px) keep the bottom bar: a folded rail was tried
for an afternoon (icon-only, 52 px, leaving 322 px of page) and taken out
again on his word ("fix zoals vroeger"), because the rows were drawn for
more. What that sweep taught stays: subtitles that could end in '…' wrap to
two lines instead (Documenten's collection hints and empty folder card,
Kosten & bank's Rapportage row, the website overview widget, the SEO
audit's empty cell). The strip itself is for the native shell
(enrosed-erp-ios, 2026-10-29 onwards), where the page sees it as an inset
and the rail stands in it.

**The rail** (`styles/nav-rail.scss`, loaded last, every selector starting
with `:root[data-...]` so it out-ranks the bottom bar's rules): the ERP tab
bar and a workspace's own bar (`.ios-tabbar`) become a vertical glass
capsule, 68 px wide, icon over a 9.5 px label (-.02em) in 52 px cells (the
widest label, Transacties, is 54.5 px; the cells keep 58),
bottom-aligned at `max(24px, inset-bottom - 10px)`; the '+' (a list's round
`.fab`, the home's and a workspace's `.ios-accessory`) is a 60 px circle
beneath it, 12 px apart: the trailing end of a horizontal bar. Below 380 px
of height the labels are visually hidden (still the accessible names) and
the cells are 44 px, as in the system strip. Without a strip the pages that
show the rail get `--safe-r` plus 88 px on body (the rail's lane), so the
page, its header, sheets, toasts, docks and pills keep clear of it as they
do of a notch. The editors, the catalogue studio, the PO dock and the
workspace pages without their own bar hide the ERP bar and keep the full
width: the lane's selector lists them, so keep it in step with the rules
that hide `.tabbar`. Nothing at the bottom makes room for a bar any more:
`--tabbar-h` is 0 unless a bottom toolbar (`.ios-toolbar`) stands there,
and the home keeps `--ios-tabbar-h: 60px` (it sizes its '+' by it). Bars
with words stay horizontal at the bottom of the page (toolbars, docks, the
action bar, the labelled '+' pill beside the rail), as Apple keeps text
buttons and segmented controls in place. The long-press menu opens beside
the rail (`tabMenuSidePlacement` in tab-menu.ts: on the page's side,
centred on the tab, kept inside the safe area's top and bottom, growing
from the tab; `readSafeInsets` reads the probe, because a custom property
holding env() may come back unresolved). In the strip the rail is
bottom-aligned like the system's bars and stays below the status cluster of
the upright poses (about 124 pt unfolded, 170 pt folded); folded sideways
the status bar is hidden and native bars start 24 pt from the top, so the
rail may reach up there. Two columns from 800 px (the home, Analyses)
assume an 800 px page: with the lane and no strip they wait until 928 px
(a sideways iPhone at 852 or 896 keeps one column, the home's Cijfers
blocks back in the kit's two columns, Meer cijfers' search card with its
12 px above the rows), except on a Duo. On
the unfolded Duo held sideways (`data-duo` and `(hover: none) and
(orientation: landscape) and (min-width: 860px) and (max-width: 960px)
and (min-height: 560px)`: the 867 px page beside the strip, or 951 with
the strip as an inset) the split stands on the hinge, 475.5 pt from the
page's left edge, not in the page's middle: the lane made the page
narrower than the display and put the second column on the fold (Emre,
2026-10-29); nav-rail.scss sets the home's left track as `--home-col-1`,
which the body and the Cijfers quarter tracks read (home-phone.scss),
and Analyses' columns directly. The right column takes the smaller share
(311.5 px at 867, cards 279.5; 384 at 951). The same split holds inside the native host
(`:root[data-host][data-host-device='duo']`, since 2026-10-30: App skips
the rail and the Duo status bar there, so neither `data-duo` nor
`data-nav-rail` is set, and the Duo's page spans the 951 pt display with
the strip as its right inset). The website text editor's bar steps aside while
typing only at the bottom; the rail stays in its lane. Screens only: a
printout gets no lane.

**Checking.** Chrome 156's `Emulation.setSafeAreaInsetsOverride` gives
headless shots the Duo's strip: 951 × 669 with insets 0/84/34/0 (top,
right, bottom, left: unfolded sideways), 466 × 678 with the same (folded
upright, the page under the strip) and 678 × 466 with 0/0/34/84 (folded
sideways, camera on the left); without a strip 951 × 669, 594 × 420, and
852 × 393 with 0/59/21/59 (a notched iPhone sideways); 667 × 375 for the
icon-only rail.

**What his Duo does** (Emre, 2026-10-29, the same afternoon): the rail
stands at the right edge, beside a white strip under the camera. So his
home-screen web app does not see the strip as an inset: iOS keeps it out of
the page, as WebKit says Safari 27.1 keeps web content out of the space
behind the side controls, and fills it white (the opaque `default` status
bar; non-updated native apps get a black bar there). A page cannot draw in
that strip. With the translucent status bar (below) iOS paints the strip in
the page's background colour instead, so page and strip read as one beige
surface with the clock in the strip; the page still ends at the strip
(867 px unfolded sideways, 382 folded upright; the one-column home at 867
proved the width), so the rail stands against the page's edge, beside the
clock column, never under it. Since iOS 26 neither `theme-color` nor the manifest colours a
home-screen app's status bar.

**The Duo's translucent status bar** (Emre: "Zet op prod", 2026-10-29;
`core/platform/duo-status-bar.ts`): on a Duo-sized screen (466 x 678 or
669 x 951 in either orientation; WebKit keeps reporting 466 x 678 after
unfolding) the shell sets `data-duo` and switches
`apple-mobile-web-app-status-bar-style` to `black-translucent` at start-up;
every other device keeps the opaque `default`. iOS reads the meta when the
app is added to the Home Screen, so it takes effect only after the app is
removed and added again from Safari. Under a translucent bar the page draws
under the status bar, which on the Duo is the strip, so the strip may then
arrive as an inset and the side rail stands in it. iOS 26/27 blur what a
translucent bar covers unless a solid fixed element runs along that edge
(at least 6 px deep, 80 % long, within 4 px; not a pseudo-element, checked
by hit-test): two real, hit-testable `.safe-paint` elements in the page
colour, sized by the insets (`nav-rail.scss`), along the top (z 65, over
the sticky bars) and in the strip (z 39, under the rail). Seen on the
device after re-adding (2026-10-29): the strip turned beige with a dark
clock, the page did not reach into it (no side inset), so the paint
elements have no size there; they stay for a future iOS that lets the page
in. Not seen yet: the unfolded upright pose's top inset.

## Native host (enrosed-erp-ios, 2026-10-29)

Emre wanted a TestFlight app around the ERP with real native chrome ("echte
native componentjes voor Duo", glass buttons, every page adapting, the
actions "tot rechts" in the Duo's strip). The web side is **host mode**: the
ERP runs in a WKWebView of the Swift shell (`/Users/work/Documents/GitHub/
enrosed-erp-ios`, brief `docs/implementation-brief.md` there), publishes a
**page descriptor** for the screen on view and the shell draws the tab bar,
the navigation bar, the back button and the toolbar items from it (on an
iPhone Duo in the side strip, on a Pro Max as horizontal bars). Host mode
is invisible without a host: a host-only change keeps the PWA
pixel-identical (the pixel diff below), so every host style lives under
`:root[data-host]` and every message behind `HostBridge.present`; a change
meant for both (the glass bands, the home rows and the legacy bar's glass
of 2026-10-30, the earlier small title of the purchase order and the product
view of that day, only once scrolled) may differ on exactly those shots and nowhere else, and the
desk (1280×800) stays identical. Web changes for it go to production
`main` only (no test environment for this work).

**Detection and start** (`core/platform/host.ts`, pure): `window.enrosedHost`
(the shell's document-start script) or the user-agent suffix
`EnrosedHost/1 (iOS; duo|phone)`. `installHost(document)` marks
`<html data-host="ios" data-host-device="duo|phone">` and runs FIRST in
`App`'s constructor; in host mode App then starts `HostBridge` and skips
`installNavRail`, `installDuoStatusBar`, the lazy `installNavMotion` and
the tab bar's long press (the shell has title menus for the sections). The
web is always the phone shell there (a WKWebView reports `hover: none`).

**The contract** is `tools/host-contract.json` (JSON Schema, draft 2020-12;
the same file lives in the iOS repo; change both or neither). Transport:
web → native `window.webkit.messageHandlers.enrosed.postMessage(JSON)` (fire
and forget) and `enrosedAsk.postMessage(JSON)` (a reply is awaited);
native → web `window.enrosedHost.receive(json)`, the web registering one
handler per command type with `enrosedHost.on(type, fn)` and then calling
`enrosedHost.ready()` (commands received before that are queued). Messages
web → native: `ready`, `auth`, `theme`, `badges`, `nav.willChange`, `page`,
`scroll`, `overlay`, `haptic`, `file`, `share`, `openExternal`,
`refreshDone`, `log`, and since round 4 `session`, `today`, `nav` (below); asks: `confirm` (with an optional `secondary`
button: the leave question's Niet opslaan) and `prompt`. Commands native →
web: `action {id}`, `back {count}`, `open {url, nav}`, `tabRoot`,
`lifecycle`, `refresh`, `insets`, `sessionCheck`. Both sides tolerate
unknown fields. A `nav.willChange` goes out at NavigationStart with the
requested URL; when the router settles on another URL (a redirect) a
second one with `replace` and the final URL follows, and when the
navigation never happens (NavigationCancel other than a redirect or a
superseding navigation, NavigationError: a guard refused it, a dirty
editor's leave question answered Annuleren; NavigationSkipped with a
navigation still pending: one to the URL the router is already on cancels
the earlier one as superseded and brings no NavigationStart of its own) one
with `replace` and the current URL follows and the page goes out again, so
the shell's stale-descriptor guard (a `page` whose `url` differs from the
latest URL it knows is dropped) never drops a real page. The direction: `pop` on
popstate, `replace` for replaceUrl (a named `tab` stays `tab`), else
navDirection's answer with `tab` mapped to `push`, and a same-path query
step that shows another screen (the agenda's day pick) is a `push` too:
inside one web view the web's tab rule does not apply, and every
navigation that grows the stack needs the shell's snapshot first.

**Two halves** of the bridge: `HostBridge` (`core/platform/host-bridge.ts`)
is a facade the PWA's initial bundle carries (detection, `present`, the
transport send/ask/confirm/prompt/haptic/overlay, `contribute`, the
signals); its `bind` and `start` load `host-bridge-impl.ts`
(`HostBridgeImpl`: compose, publish, the commands, the shell messages)
through `import()` once inside a host, and that chunk alone imports
`host-symbols.ts` (the SF Symbol tables, `resolveSymbol`, `workspaceOf`;
the workspace tab bars import it too, lazily). So the production initial
total was 956.73 kB against main's 951.05 kB (host.scss and the
facade) and is 969.33 kB since the glass bands, the home rows (then the
four-block Cijfers row), the large-title hysteresis, the detail screens'
host rules, the legacy bar's glass, the strip offsets, stuck bands, sales card
and sheet cards, the bands' opaque rest, the sales steps' band and the card
covers and the review's fixes of 2026-10-30 (967.77 kB before the refused back
and the hidden boxes), well under the 1 MB error budget; 971.61 kB since the
pallet round of 2026-11-04: the baseline to track.

**Who publishes** (`core/platform/host-bridge-impl.ts`, through the facade):
- `app-page-header` and `app-ios-nav` bind themselves to the bridge and
  publish for every page that has one: title, subtitle, the back control
  (`back {label, url}`; url empty when the web's own back decides, as on a
  workspace root or a folder level), `largeTitle` and `condensed` (from
  `observeLargeTitle`, with its 24 px release hysteresis since 2026-10-30,
  so the `scroll` message no longer flips on a sentinel resting at the
  line; on a [hero] page from the hero's own h1, so the native title comes
  when that has gone), `titleEditable`, the stack and either
  the page's explicit **`[host]`** input (`HostPageInput`: `primary`,
  `actions`, `menu`, `accessory`, `titleMenu: 'auto'`, `workspaceTabs`,
  `tabBar`, `guardsBack`, `refreshable`, and `title`/`subtitle`/`back`
  overrides) with `(hostAction)` delivering the shell's actions by id, or,
  without `[host]`, a **mirror** of the projected buttons
  (`shared/host-page.ts` `describeMirror`: every visible button or link of
  `.appbar__actions` / `[lead]` / `[trail]`, the first `.btn--primary` as
  the primary, the page's `.fab` / `.ios-accessory` as the accessory, the
  kit's `.ios-tabbar` as the workspace tabs; label from text or aria-label,
  icon from `app-icon`'s `data-icon`; a native action clicks the element).
  A `MutationObserver` keeps the mirror current. `app-page-header` adds its
  own bell as the `bell` action in both modes. So every one of the ~60
  header pages has native chrome, and no action appears twice: host.scss
  hides the web controls on every page. A header publishes from the moment
  it has its title: the bridge's effect is a root effect and runs before the
  views, when a bound title of a header that has just been made is not set
  yet (`titleOf`; until 2026-12-22 that read threw NG0950 and ended the
  render, so Open punten, a stock count and a closing opened empty).
- Pages without a header use the **`[hostPage]`** directive
  (`shared/host-page.ts`): the login page (`chrome: false, tabBar: 'hidden',
  statusBar: 'light'`), the sales document view (its `.shero-bar` is
  hidden), the product editor (its `.product-mobile-header` and dock).
- Long-lived parts **contribute** to every page of a workspace:
  `WebsiteTabbar` contributes `tabBar: 'website'`, the four tabs and the
  rows of its "…" sheet as the menu (`bridge.contribute('website', …)`).
- Without a publisher within 300 ms of a navigation the bridge publishes a
  bare page (title from `screenLabel`), so the shell never keeps stale
  chrome.
- Action ids are the page's method names. Reserved ids: `nav:<url>`
  (navigates with `info: { nav: 'push' }`), `ext:<url>` (`openExternal`),
  `workspaceBack` (leaves for `WorkspaceReturn.phoneUrl()` the way the
  native stack expects, `leaveTo`: history back when that screen lies
  below, else a replaceUrl navigation, so the depth never grows), `bell`
  (the header's own bell opens the Meldingen sheet; it is no page id, a
  page that declares `bell` itself keeps it), `editTitle` (a native
  `prompt`, then the header's `titleChange`), `refresh` (the pull-to-refresh
  id: the page's `(hostAction)` gets `{ id: 'refresh', finish(promise) }`
  when it declared `refreshable`, else `WorkQueue.refresh`; the bridge
  answers `refreshDone`. A page that declares a `refresh` action or menu
  row of its own, Kosten & bank's Vernieuwen, receives it like any other
  id).
- Descriptors are deduped (JSON) and coalesced to one post per animation
  frame; the **tab-bar probe** runs at that moment:
  `getComputedStyle(.tabbar).display === 'none'` → `tabBar: 'hidden'`, so
  the existing hide rules (the editors, the catalogue studio, the PO view's
  dock, the workspace pages) keep deciding; `.tabbar` stays in the DOM in
  host mode with `visibility: hidden`. An explicit `tabBar` in `[host]`
  overrides it (the PO view keeps `'erp'`, Documenten's selection mode
  sends `'hidden'`, the workspaces their own kind).
- The **stack** (`nav-history.ts` `hostStack`): the screens bottom first up
  to the current one, sections of one screen and replaceUrl entries
  collapsed; the shell mirrors it as its NavigationStack path. A `/login`
  entry is a root (`NavEntry.root`, carried over to the screen the sign-in
  replaces it with): the stack starts over there, so the login page
  publishes depth 0 and the shell pops to its root on sign-out. `back
  {count}` → `NavHistory.popScreens`: history back that many screens
  (never below a root), or, when history has nothing below, `webBack`: a
  page whose back control names a url leaves through `leaveTo` (no stack
  growth), otherwise the page's own back control runs (a folder up, a
  document's section).
- Shell-level messages: `ready` (build id = the main script's file name,
  loggedIn, the theme colours read from `--rose` / `--rose-dark` /
  `--ios-bg`, the URL), `auth` on `Auth.isLoggedIn()` changes, `badges`
  (`actionCount` → sales and bell, `loginRequestCount` → more; since round
  4 only once this web view's WorkQueue answered, as `nav`: a prewarmed web
  view's zero counts blanked the tab badges and the bell's level), `theme`
  on palette changes. `sessionCheck` → `Auth.recheckSession()` (the storage
  event may not cross WKWebViews). `insets` (the window's insets, so top 0
  on a strip pose) sets `--host-safe-t/r/b/l` on `<html>` and toggles
  `data-host-strip` with `stripSide` (nav-rail.ts, the thresholds of the
  shell's BarLayout: top <= 16, one side >= 72, the other <= 16). Publishing a
  page sets `data-host-bar`: `large` with chrome and a large title, `inline`
  with chrome and without one, nothing without chrome (the login page).
- `Ui.confirm` asks the host (plain-text message, destructive flag, the
  secondary button) and falls back to the web sheet when the host has no
  ask handler; `Ui.toast` sends a `haptic` (success/error); every `app-sheet`
  sends `overlay {open}` (the shell hides its tab bar under a sheet's dim)
  and a light haptic. `saveBlob` posts `file {name, mime, base64}` for blobs
  up to 20 MB (`postHostFile`); bigger ones keep the anchor download.
  `PushSetup.hosted` is true in host mode (no Push API in a WKWebView):
  Instellingen › Dit toestel says notifications come from the home-screen
  app.
- Round 4 (2026-11-07, for the app's widgets, Siri, search and sidebar;
  additive, `hostVersion` stays 1, an older shell ignores them): three more
  messages, all host-only and in lazy chunks.
  - `session` (host-bridge-impl `sendSession`): the stored credential as it
    is (`enrosed.auth`, base64(username:token)), username, displayName,
    `expiresAt` and `apiBase` (the build's API_BASE), at boot and after every
    sign-in, deduped per web view. Only for kind `session-v1`
    (`Auth.credentialKind()`, `Auth.sessionExpiresAt()`: two read-only
    getters, the only bytes this round adds to the initial bundle); a legacy
    username:password never crosses. Native takes it only from the main
    frame of the web origin, keeps it in the keychain and never logs it. Never
    log or print it on the web side either.
  - `nav` (`navMessage`): every NAV_GROUPS row this person sees (onlyUser),
    NAV_WORKSPACES, PHONE_TAB_PAGES, symbols through `resolveSymbol`, the
    WorkQueue counts and `isNew` (newUntil), plus `search`: the lists that
    read `?q=` on open (customers, products, sales, purchasing; sales-list
    and purchase-list since this round). Native opens a tab root's own list
    with another query as `open` replace onto the mounted list, and a
    query-only navigation reuses the component: sales-list, purchase-list and
    product-list follow `queryParamMap` for that host open only (`nav:
    'replace'` in the navigation's info) and read the address again on a
    fresh list; sales-list and purchase-list then drop `q` from the address.
    product-list keeps `q` in its address (Location.replaceState, so Terug
    restores the search), which never moves `router.url`, the page's `url`
    that native compares a hand-off with: in host mode it drops `q` from
    the router's own URL once the navigation that brought it ended, and
    writes its address again, so the same text after a cleared or retyped
    field is never "already there".
    While signed in and once this web view's WorkQueue answered (a fresh
    queue's zero counts would blank the native menu's counts), a second
    after its last change, only when its JSON changed.
  - `today` (`features/dashboard/home-today.ts`, loaded with `import()` from
    home-phone's one host-only effect): the Home's Kas headline with 30 days
    of the sparkline and its link, Nu te betalen (`HomeData.payNowEur`, Emre
    2026-11-07: Kosten & bank's Te betalen headline, the page the widget
    opens, so open costs dated today or earlier plus the container terms due
    now; not the desk Kas card's Vooruitblik figure with 30 days of fixed
    costs; absent while the costs or the purchase orders are missing), the
    top 6 of Te doen with their router urls (`homeTargetLink`), the bell's
    count, today's TICA
    (on the Brussels day, `ticaToday`, as the Home's TICA card), the rest of
    today's agenda (3) and the next expected arrivals (5); `at` is
    `HomeData.loadedAt`, so the snapshot moves when the Home reloads or a
    figure changes. `day` is the Home's own day (the phone's calendar, day 0
    of the sparkline), not Brussels abroad: native judges "van gisteren" by
    the Brussels day of `at`. Once `tasksReady()`, 2 s after the last
    change, only when it changed, at most 8 KB. The mapper keeps type imports only and no
    object spread: esbuild lowers spread to shared helpers, and a helper or
    runtime import there split them into a new initial chunk (+0.3 kB).
    Native sends the existing `refresh` to the Home root when its copy is
    older than 30 minutes on a return to the foreground.
  Initial total: 971.74 kB on main 2f92dc9, 971.82 kB with this round.

**A refused back** (`app.config.ts`: `withRouterConfig({ canceledNavigationResolution:
'computed' })`, 2026-10-30, for the PWA's back too). The router's default,
`replace`, left the browser one entry lower with the editor's URL written over
that entry, while NavHistory's index stayed: after the leave question's Annuleren
the next back was dead without a message (`/sales`, `/sales/1/edit`: nothing below
to go to, and the editor hides the tab bar, so no way out) or landed a screen too far
(`/purchasing/1/edit`: Annuleren, back, Niet opslaan ended on `/purchasing`).
`computed` goes forward again to the entry it left, so the steps keep fitting; that
way forward is a same-URL navigation (NavigationSkipped, nothing for the shell), and
the shell sees `nav.willChange pop`, `nav.willChange replace` with the current URL, the
page again, the same stack. It holds on three things. Every entry needs its
`ɵrouterPageId`, so a `location.replaceState` of our own always passes
`this.location.getState()` (the product list, the stock page, `replaceTabInUrl`; the
product view's hash keeps `window.history.state`), which also keeps NavHistory's id: a
filtered list no longer restarts the stack when you return to it. Only the query may
differ from the router's URL: such an entry (`?tab=` on the purchase editor) comes
forward as a real navigation without a guard, a `pop` and a page at the same depth; another
path would be another screen and the question a second time. So a new product whose
save got half way keeps its id in its entry's state (`createdProductId`,
`rememberCreatedProduct`), not in the address bar: a reload of that entry or a return
to it goes to `/products/:id/edit` by replace without asking, and a later save that
succeeds navigates there too. And the router's scroller sends that way forward to the
top like any other navigation, so NavHistory puts the page back where it stood
(`refused`, `keepRefusedPosition`): `Scroll` reaches `router.events` before the
scroller's own listener, so a microtask comes after it and before a paint.

**Explicit `[host]` descriptors** exist for: Home (`+` Toevoegen, bell,
the "…" rows, refreshable), the Verkoop/Inkoop/Producten lists (`+` and
`titleMenu: 'auto'` from `tabMenuFor` with the queue's counts; Producten
also Voorraad and its "…" rows), the sales document view (Bewerken/Beheren
or In verwerking nemen as the primary, PDF, Annuleren / Order splitsen),
the sales editor (Opslaan while dirty, else the dock's step chain; PDF;
Annuleren; `guardsBack`), the purchase order view (the next step as the
primary with `STEP_SYMBOL`, Bewerken, PDF, the "…" rows, `tabBar: 'erp'`),
the purchase editor (Opslaan or the save bar's step, the Acties rows,
`guardsBack`), the product view (Bewerken, the "…" rows), the product editor
(`[hostPage]`: Opslaan/Aanmaken, the toolbar menu, the dock's state as the
subtitle), Kosten & bank (`financeHostTabs` from FINANCE_NAV with the
shell's counts, `+`, the "…" rows: `phoneMenuItems` / `pickPhoneMenu`),
Documenten & media (the three tabs, `+`, Selecteer or Alles/Geen + Klaar,
`tabBar: 'hidden'` while picking), the website (the contribution above),
Analyses (bell, Vernieuwen, the "…" rows, refreshable) and the login page.
Meer and Instellingen rely on the mirror (the bell, a dirty editor's
Opslaan).

**host.scss** (`styles/host.scss`, loaded last, every selector under
`:root[data-host]`): `--tabbar-h: 0`, `--appbar-h: var(--host-stick-t)`;
`.tabbar`, `.fab`, `.ios-tabbar`, `.ios-accessory` invisible but present (the
probe and the mirror read them); `.tabbar-menu*` and `.safe-paint` gone;
`.shero-bar`, `.mpo-dock`, the PO editor's whole `.mpo-savebar` (its state text
and fill hairline with it; the summary card's Lading tile has the fill) and
`.product-editor-dock` hidden boxes (below); the `.appbar` and `.ios-nav` bars and the
product editor's `.product-mobile-header` become transparent spacers of height
`--safe-t` (the native status bar + navigation bar, since the shell sets
`contentInsetAdjustmentBehavior = .never`), their children hidden boxes, the large
titles and `[hero]` / `[below]` blocks kept; the sales editor's dock loses
Opslaan and the primary button and keeps the step and its arrows.

*The hidden containers rule.* Nothing that can hold a sheet or a menu is ever
`display: none` in the host: the header's bell sheet on every page with
`app-page-header` lives in `.appbar__actions`, and with that display it had rect 0,0,0,0
while `overlay open:true` went to the shell, so its bars and tab bar went and nothing stood
on screen, with no way out. These containers (`.appbar__back/__lead/__actions`,
`.ios-nav__lead/__title/__trail`, the docks above) are a box of no size: absolute, 0 x 0,
`overflow: clip` (their laid-out children add no scrollable overflow), `visibility: hidden`,
no z-index, and none of a transform, a filter, a backdrop-filter or a contain, so
`position: fixed` escapes the box and a sheet stays in `.main`'s stacking context. The
mirror's clicks reach the controls as before. An `.overlay` or `.cm` inside turns
`visibility: visible` again (and takes taps inside the four `pointer-events: none`
elements above), and `.appbar` or `.ios-nav` with a sheet in it stands at z-index 100,
above what the page raises (the kit's nav is only 30). `PageHeader.fit` does nothing in the
host: everything in the box reads as cut. Proven by a sweep on the harness's stub
(2026-10-30): every id of `primary`, `actions`, `menu` and `accessory` of 93 phone routes,
343 ids, one at a time on a fresh load at 466x678 and 440x956: every overlay visible and on
top at five points of its sheet, its cross closes it, and no `overlay open:true` without a
sheet. After the bell's rows nothing was left to fix.

The room the
phone pages kept at their end for the ERP tab bar and their docks is the kit
page's `--safe-b + 28px` (`.ios-page`, `.mpo-phone--view` / `--edit` with the
purchase root's scroll-padding-bottom, `app-sales-view .content.erp-workspace`,
`.content.product-editor-page`); the sales editor keeps its 128 px for its
dock. Toasts follow `--safe-b`.

*The top offsets.* `--safe-t` is the spacer's height, `--host-stick-t` the line
a sticky band stands on. In the bars poses (every iPhone, the Duo unfolded
upright: the web view's top inset is constant, title or no title, 116 pt on a
Pro Max upright and 78 in landscape) both are `env(safe-area-inset-top)`. On the
Duo's strip poses (folded upright, folded sideways, unfolded sideways) the top
inset is 24 pt without a native title and 82 pt with one, with or without a
subtitle (measured on the iPhone Duo simulator, iOS 27.1, 2026-10-30), and the
title comes and goes with the large title, so env() moved the whole page 58 px
at every flip (Emre: "wanneer ik te snel scrol flikkert ook alles"). So there
the page no longer reads env(): with `data-host-strip` and `data-host-bar`,
`--safe-t` is 24 px on a `large` page and 82 px on an `inline` one and
`--host-stick-t` is 82 px, and `--ios-nav-h` is the step between them, so the
partials' `--safe-t + --ios-nav-h` (minimum heights, scroll padding) end on that
line too. The flip changes no layout at all: not one rect in the shell moves
when env() steps 24 → 82 → 24 at a scroll past it. Without chrome env() stays.
Everything sticky takes the line: `.ios-subbar`, `.home-agenda__fold`, the
sales view's and editor's steps, the product editor's tabs
(`--product-header-h`) and every `--appbar-h` consumer; what measures it in code
reads the band's computed top, not the bar's height (`phoneStickPoint`, the
agenda's fold, IosNav's `stuck`). A large title without a caption ends above that
line (24 + 50 px), so above a sub-bar its block reaches 4 px past it
(`.ios-large:has(~ .ios-subbar)`): Documenten's sub-bar stood stuck from the first
frame otherwise. The last direct readers of the top inset (the sales hero, the two
photo lightboxes) go through `--safe-t`, the same value without a host. A fixed
full-screen viewer publishes no overlay (only a sheet does), so the native bar and its
title stay above it: Quick Look, the agreement photos and the photo lightbox put
`--safe-t` back on env() and `--ios-nav-h` on 44 px on themselves
(`[data-host-strip] :is(.files-ql, .agreement-viewer, .lightbox)`; the inherited step is
already computed and would not follow), so their header clears the bar as it is at that
moment (Downloaden at y 92 with the title, 34 without) and moves over a page that stays
put. They are fixed to the viewport, outside the shell's side padding, so all three carry
`--safe-l`/`--safe-r` themselves (the two photo viewers on the whole layer): the native
strip stays above them too, and sideways its back button lay over the close control. The agreement viewer's stage has definite tracks (`minmax(0, 1fr)` both ways): in an
auto row the photo's max-height had nothing to go by and ran over the caption at the
title's height, and its mark wraps instead of ending in an ellipsis below 560 px. The loading
state of a screen with a `[hero]` (`app-ios-nav [heroLoading]`: purchase view and
editor, product view) publishes the kind of page that is coming, `largeTitle` with
no bar title: a title that comes with the push stays until the push has ended, also
when the data is there at once, and on a strip pose it stood over the hero's first
row for half a second, and the offsets jumped 58 px from the loading state to the page.

*The bands* (Emre on Documenten: "die boven header is mooi en dan die sticky is
grijs ... gelijk een T"). The band under the native bar is the web scroll view's
top edge effect (`.hard`, hidden until the offset passes 8 pt, WebSession.swift):
clear at scroll 0, full-height glass as soon as content runs under it, reading
rgb(251 248 245) over the page colour. A `.ios-subbar`, the product editor's tabs
and the sales document's steps (view and editor) carry a `::before` that at rest
is the page's own colour, opaque and invisible on the plain page: in a fast scroll
the rows reach a band before the script says stuck, and a band that only faded in
let them run through the search field for some frames (a screen recording of a
fling on Documenten, frame by frame). Once stuck (`.ios-nav--stuck ~ .ios-subbar`,
`.home-agenda__fold.is-folded .ios-subbar`, `.is-stuck`, set by the
`hostStickyBand` directive in `shared/host-page.ts`; a sub-bar under an inline
bar has no sentinel and always stands on its line) it turns to `--host-band` over
.2 s: 85 % of that tone on `--ios-glass-filter`, with a .5 px `--ios-sep` hairline
at its bottom; under `prefers-reduced-transparency` the tone without the blur.
Stuck has no hysteresis (`observeLargeTitle`'s release 0): it flips nothing native,
and held on the way back a band hung below the bar with page in the gap. The
observers' roots run on far below the viewport, so a jump past a sentinel below the
fold (the sales steps at 678 px high) still flips. The product editor's grey tray
and the sales steps' pill (main's look at rest, also its blur) go while stuck, so
the tabs read as one piece with the band; the steps stand on the line, the editor's
no longer 8 px under it, and the sentinel leaves their rest position as main's. The
steps' `::before` has no backdrop-filter at rest: inside the pill's own backdrop root
even a `blur(0)` composites the pill's paint a second time across the whole band (a
whiter tray, its shadow doubled and ending on hard edges). The
band runs across the whole window (`inset: 0 -100vw`, clipped by `overflow-x: clip`
on `.shell`, which spans the window: clip is no scroll container, so the bands keep
sticking, and no containing block for the fixed sheets), under the side strip and
beyond the 760 px column of a wide phone, so `scrollWidth` stays `innerWidth` on
every pose. On a strip pose beside a plain large title (a `[hero]` condenses long
before its sub-bar comes) the bar has no title and so no band while the sub-bar
already stands on its line: the `::before` reaches up to the top of the screen in
the plain page colour, under the title (`.ios-large` stands above it, z-index 30),
so the title slides away sharp and no row ever shows above the sub-bar. When the
title has gone it turns to glass .15 s later and lets go of the top .45 s later, as
late as the native band comes; it reaches up again at once when the title comes
back. The blur stays on the `::before` (trap rule); the plain `::before` has no hit
area. The lighter page colours run on under the strip: the editor's
(`.shell:has(#product-editor-workspace)`), and Website beheren's shell and main take
the kit's page colour under a phone page. The native effect draws its own hairline
at the bar's bottom ("a hard cutoff and dividing line", no API takes it off), so a
stuck band stands under that line, tone against tone within a level. The PWA's own
condensed nav and sub-bars are glass in the page colour (workspace-kit.scss,
`--ios-glass`), and so is every phone bar of `app-page-header` (shell.scss
`.appbar::before`), except over a near-black card, where 72 % of the page colour
reads grey (about 188). So two kinds of bar stay main's opaque `--ios-bg`: the sales
editor's standing bar (`app-sales-editor .appbar::before`; the glass took the customer
name under its title to 2.6:1) and the nav of a page with a dark hero
(`.ios-page:has(.ios-hero) .ios-nav::before`: Home, Bank, Kasprognose; on a wide phone
the glass also stood as a box in the 760 px column and as a seam under the Duo's status
paint). Only the PWA's bars: the host hides them.

*The sales document.* Below 600 px the PWA's hero bleeds under the status bar,
which in the host put the black status text and the native title on near-black.
In the host it is at every phone width the card `sales-phone.scss` draws from
600 px: `margin: var(--safe-t) 0 4px`, 22 px corners, on the page colour. The
card is 24 px narrower than the bleed, so `.hero-details b` wraps instead of
ending in an ellipsis and below 600 px the facts' columns are `.9fr .72fr 1.2fr`
("verkoopeenheden" stays in its cell at 382 px). Scrolled, the near-black card of the
view and of the editor ran under the native band, whose glass read grey over it
(rgb(210 207 201) against 251 248 245, for as long as the card passes): a `::before`
on the card, a sticky float that takes no room and is clipped to the card
(`overflow: clip`, because a hidden box would be the sticky's own scroller), covers
the part under the bar in the page colour. Home's Kas card and the Bank hero keep the
native look, they pass in a moment and Home is the band Emre named as the reference;
whether they get the cover too is his call, still open.

*Sheets.* Below 600 px a sheet is a floating card too (Emre: "de popups
dichtgeklapt zijn niet correct alsook niet mooi"; the wide phone's own card:
"Sheets and toasts as cards"): `.overlay` pads `--safe-r + 8px`, `--safe-l + 8px`
and `--safe-b + 8px`, every corner round (26 px on the iOS variant), the height
limited to `100dvh - --safe-t - --safe-b - 16px`, the foot's bottom padding 12 px
and its corners with the card, a foot-less body clips its rows on the corners.
Grab, head drag and `mo-sheet-in` are untouched. The native band goes while a sheet
is open (its glass stood out above the dim), so in the bars poses on a page with a
bar one stripe (`:has(.overlay) .main::before`, fixed, as high as the top inset) keeps
the top inset the plain page, no rows under the clock. It stands under every dim
(z-index 59: above the rows, under the header's stacking context of 60, which holds the
bell's sheet, and the overlay's 100), so it dims with the page at rest, while a sheet is
dragged (`Sheet.placeSheet` lightens the overlay) and under a sheet on a sheet (92 87 85
both on /stock's Voorraad boeken); it is there from the sheet's first frame and goes when
its leave has ended, it does not fade. On the product editor it is the editor's lighter
page colour (`--ios-bg` left a straight seam across the window, 145 against 149 under the
dim). Under a stuck band it stays the plain page, 4 levels under the dim against the
band's lighter tone (145 against 149 on Documenten). Voorraad boeken's select keeps no
room for a chevron the phone's rows do not draw: "Magazijn Lokeren (288 stuks)" fits the
366 px card. Folded sideways the
purchase order's fill line wraps (`[data-host-strip] .mpo-fillrow__line`): the column
is 594 px in a 678 px window and "15,180 m³ vrij" ran out of the card.

A swipe row is a composited layer that snaps to whole device pixels and the
group rounds its corners, so in WKWebView the coloured buttons behind it showed at
its last pixel and in the corners (a blue and an orange line under Documenten's
rows): `.ios-swipe__actions` has opacity 0 unless the row moves or is open
(`.is-dragging`, `.is-open` from `SwipeActions`) or a keyboard's focus is on one,
and stays .25 s while the row slides shut.

**Checking** (headless, no device needed): `node tools/check-host.mjs --out
<dir>` against the harness (serve.mjs + mock-api.mjs of the 2026-10-29
session's scratchpad, a development build in its `dist`). It installs the
shell's stub (`window.enrosedHost`, the two message handlers logging into
`window.__hostLog`) via `Page.addScriptToEvaluateOnNewDocument`, sets the
user-agent suffix, applies `Emulation.setSafeAreaInsetsOverride` per pose
(951×669 t24/r84/b34, 466×678 t24/r84/b34, 678×466 t24/l84/b34, 440×956
t116/b83, 669×951 t116/b83: what the web view really gets), answers `ready`
with the `insets` command as the shell does (top 0 on a strip pose),
screenshots every main route, dumps the messages, validates each against the
contract and checks the web chrome hidden, the content clear of the strip and
the spacer as high as the top inset, on a strip pose the constant of its kind;
on the first pose it drives `action`, `back`, `open`, `tabRoot`, `refresh`,
`insets`, `sessionCheck`, a sheet's `overlay` and `Ui.confirm` through the
ask channel. Before pushing: the same routes WITHOUT the stub at 390×780,
382×700, 669×900 and 951×669 must be pixel-identical (`pngdiff.mjs --dir`)
between a build of `main` and the branch. The 2026-10-29 review's seven
fixes (the lazy split, the bell, `leaveTo`, the refused navigation, the
costs refresh row, the push direction, the login root) were checked the
same way, with a probe of those six behaviours next to the checker
(scratchpad `fix-verify/probe.mjs`). The strip offsets of 2026-10-30 were proven
by stepping env() with `Emulation.setSafeAreaInsetsOverride` (the harness's
hostflow step `{"safeArea":[t,r,b,l]}`) at a scroll past the flip, comparing every
rect in the shell (none moved on /dashboard, /files, /purchasing/1, /products/1,
/sales/1, /products/1/edit), and in the simulators from the shell's own metrics:
the sentinel at scroll 300 and 900 is exactly the distance apart while env() goes
from 24 to 82. What moves in a fling or a push only shows frame by frame: `xcrun simctl
io <udid> recordVideo` during a probe of the shell (`scripts/probe.sh --probe script`
in enrosed-erp-ios: pushes, pops, scrolls, a fling, rotations), frames pulled with
`AVAssetImageGenerator`.

### Round 5 of the native app (2026-11-13)

Emre: "Maak de ios app beter op iphone duo, zowel verticaal als horizontaal. Bij horizontaal moet eigenlijk beetje als
desktop view zijn die inklapbare menu enzo is veel te groot ... echt modern nieuw ui ux met animaties ... liquid glass ...
Dichtgeklapt front screen kan ook beter"; for the landscape screen "niet per se dezelfde schermen als desktop, maar niet
gelijk mobiel"; and "heel veel popups zijn zo links rechts sleepbaar". The shell's big sidebar is off by default
(enrosed-erp-ios round 5): the strip's tab bar is the menu and the page gets 867 px.

- **One stylesheet, app only.** `src/styles/host-r5.scss` and its partials `src/styles/host-r5/_*.scss` are a global
  bundle the build does not inject (angular.json: `host-r5`, `inject: false`, unhashed). `installHost` (core/platform/
  host.ts) links `host-r5.css` the moment the page knows it runs in the app, after styles.css. The PWA and the desk never
  download it, and the initial bundle stays under its 1 MB budget (it was 984 kB; the round adds about 19 kB). Vercel
  serves unhashed files with max-age=0, must-revalidate. FreshBuild does not see a release that changes only this file
  (its build is the hashed entries); the next start of the app has it. Every selector still starts with :root[data-host].
- **The wide landscape canvas** (the unfolded Duo held sideways, `(hover: none) and (orientation: landscape) and
  (min-width: 860px) and (max-width: 960px) and (min-height: 560px)` with [data-host-device='duo']): the page drops the
  760 px column; two columns meet on the hinge (the first ends at `calc(475.5px - var(--safe-l))`, each column keeps its
  own side margins). `_lists.scss`: Verkoop, Inkoop, Producten, Voorraad, Klanten, Leveranciers, Track & trace,
  Transacties, Open punten (filters left, search right, sections row-wise in two columns, one-list pages as one group
  with a row's facts beside the hinge). `_dash.scss`: Kosten & bank (every place and segment; floats: the summary blocks
  left, the lists right; skeleton split the same way), Meer, Analyses (figures as tiles per column), Kasprognose.
  `_po.scss`: the purchase order's summary card left (a sticky float, so the section bar's sticky line still spans the
  order), the section bar and panes right. `_sales-doc.scss`: the sales document's hero, the product's card and the
  customer's follow-up left, sticky; sections right. Sheets in that pose are a card in the first column (`_fold-sheets.scss`).
- **Glass and motion** in every pose (`_motion-glass.scss`, paint and motion only): raised glass on search fields, chips,
  filter circles and capsules, a groove and lens for segmented controls; press feedback (scale .98 rows, .97 cards, a
  tint, 50 ms delay so a scroll never presses) with a spring release; a page entrance (first blocks fade and rise, 280 ms)
  that plays only in a page's first second: `router-outlet + *` runs `mg-win`, which holds `--mg-on: 1`, and the
  entrance rules stand in `@container style(--mg-on: 1)` (no container-type: the trap rule holds), so a search, a chip or a
  refresh never replays it (checked in the app's WKWebView, iOS 27.3). Reduced motion turns it all off.
- **The folded screen and sheets** (`_fold-sheets.scss`): Home's task context and the agenda pin take two lines instead
  of a cut; small spacing fixes; sheets no longer grow past their card (implicit grid columns `minmax(0, auto)`, long
  words break, fields capped at 100 %). styles.scss also clips a phone `.sheet__body` horizontally (an overflow-y: auto
  scroller makes its x-axis scrollable, so one wide child let the whole popup slide). Home's task context wraps under its
  pill in every app pose, four lines at most (`_lists.scss`).
- Checked with the harness under a fake host in headless Chrome at all four Duo poses (land 951x669 strip right, up
  669x951, fold 466x678, foldside 678x466), PWA and desk pixel-identical; in the iOS simulator on the folded Duo. The
  unfolded screen itself cannot be shown in the simulator by script: Emre's own Duo is the final check.

## Analyses (2026-10-17 redesign)

Contract: scratchpad redesign/analyses/design.md + critique.md (the critique
wins). Built on the foundation (page header crumb, NavHistory, screenLabel,
app-load-error, app-skeleton, motion tokens). Branch work/redesign-analyses.

**Frame** (`analyses-page.ts`):
- Desk: `app-page-header` with the tab title (Overzicht: "Analyses", no
  crumb; the other seven `[parent]` "Analyses" → /analyses/overview), the
  design's subtitles and one "Vernieuwen" with its icon on all eight tabs.
  Document title "Analyses · Verkoop — Enrosed" (an afterRenderEffect after
  PageHeader's own). No tab row on the desk (the sidebar group is the
  navigation): `DESK_TAB_ROW = false` in analyses-desk-tabs.ts keeps the old
  row's markup, centring and styles switched off, so reverting W2c (or
  flipping the flag) brings it back; 680–1023 shows the tabs as
  `wk-chips .an-tabs`. Every tab starts with a tool row `.an-bar`
  (controls left, muted range text, `.an-bar__end` with "Hoe gerekend" —
  `app-an-how`, texts in `analyses-how.ts` `HOW_TEXTS` — and the tab's
  link). Markt, Bezoekers and Containerkost render their own tool row.
  ⌥1…⌥8 open the eight tabs in sidebar order (pure `analyses-keys.ts`,
  tested against `NAV_GROUPS`; `event.code` Digit1…8 because ⌥1 types '¡'
  on a Mac): desk only, never while typing, behind a sheet/menu, with the
  Periode / Hoe gerekend / Buffer popover open or with the focus outside the
  page; the switch replaces the address like the chips. `PAGE_SHORTCUTS`
  carries "⌥ 1–8 Onderdeel van Analyses" for `/analyses/*`.
- Phone (< 680): one `ios-page an an-phone` per tab (Kasprognose keeps
  `app-cash-phone`): `app-ios-nav` with the tab title and caption, back =
  the origin, trail [bell proxy · ↻ · ⋯] (Kasprognose: [bell · Link
  kopiëren · ⋯]); the eight tabs as `ios-chips` (replaceUrl, current one
  centred); ⋯ opens a sheet with "Hoe gerekend" and the tab's links (Markt:
  "Tarief toevoegen"). Bodies are one `ng-template #body` shared by desk and
  phone. Every sheet (period, receipt period, partner, value, how, menu) and
  the real `app-notification-bell` sit at page level, never in the nav, the
  tool row or the faded body (critique B7, N5). Its own button is hidden by
  `app-notification-bell.an-bell-host .bell`: the bell's component rule
  (`.bell`, display grid) is inserted later and wins a two-class tie.
- Origin (critique B8): `NavHistory.below()` mapped by the pure
  `analyses-origin.ts` `originOf(url, screenLabel, isWorkspaceUrl)`: none,
  another Analyses tab or a workspace → "‹ Meer" (/more); else that screen
  ("‹ Vandaag"; "Inkooporder" is longer than ten characters → chevron
  circle). Back = history back when the origin is the entry below, else
  navigate with `info: { nav: 'pop' }`.
- State model (critique B6): `data` idle | loading | ready; the first data
  tab (cash, overview, sales, inventory, purchasing, result) loads; Markt
  and Bezoekers never trigger `load()`. `loading` = data !== ready (also
  CashState's page-loading). Vernieuwen branches on the tab first: Markt →
  `MarketAnalysis.load()`, Bezoekers → `reloadSelected()`, data tabs →
  `load()` + the cash sources; the button's busy flag is per tab. `today`
  is a signal (visibilitychange, Vernieuwen). One partial-failure banner
  ("Niet alle actuele cijfers konden laden: …" + Opnieuw); every source
  failing shows `app-load-error`. Tab switches fade the body (`.mo-fade`).
- Period (`analyses-period.ts`, pure): a `PeriodChoice` (preset maand |
  kwartaal | jaar | vorigjaar | alle, or two dates) derived from today.
  Verkoop and Resultaat share one (`?periode=` / `?van=&tot=`, "jaar"
  omitted, written only on those two tabs; a link without the keys gets the
  choice written back). Desk: `app-an-period` (popover, Esc and outside
  click close); phone: tinted capsule → "Periode" sheet (`app-an-period-sheet`).
- Lists show 8 rows on the desk, 5 on the phone, the rest behind "Alle n
  tonen" (`take(key, rows)`, `toggleList`); a list beside a shorter card
  stops at 5 on the desk too (`limitOf`, `SHORT_LISTS`: Verkoop's Opvolgen)
  so both columns end close together. Share rows (meter rows) of one card
  are a subgrid on the desk, so meters line up. Verkoop's three-up lists are
  two plus one (Producten full width) between 900 and 1280. The phone tool
  row wraps (the range text takes a second line), never scrolls. Plurals and words come from the
  pure `analyses-words.ts` (plural, monthLabel "mrt 2026", rangeLabel,
  eurShort, the Overzicht sentences, `monthBars`). Whole euros use
  `eurWhole` with non-breaking spaces (a figure never splits).
- Styles: `src/styles/analyses.scss` (frame, figures, cards, rows, phone),
  `analyses-tabs.scss` (per tab, Containerkost) and `analyses-sources.scss`
  (Markt and Bezoekers; split out on 2026-10-17 for the style budget),
  loaded through the page's `styleUrls` with `ViewEncapsulation.None`, so
  they stay in the lazy chunk (styles.css is about 20 kB under the 1 MB
  initial budget); every rule is scoped under `.an` / `an-*` / a child's
  host tag. Figures `.an-kpis` (fixed column counts `--an-cols`, `--5` /
  `--6` / `--3`; each `.an-kpi` spans four subgrid rows label · value · sub
  · foot so values align; labels may wrap, values never cut). Rows
  `.an-row` (titles and subs wrap; nothing that carries a figure ellipsizes).

**Tabs**:
- Overzicht (critique B5: its own periods): year to date for Verkoop and
  Resultaat (`ytdSales`, `ytdResult`), all years for overdue invoices
  (`allSales`) and open quotes (`openSales`), its own receipt-variance
  report (`overviewReport`: this year, no supplier or order; reused from
  Afwijkingen while that filter is the default). Since round 2 (below) no
  figure tiles and no cash card: "Per onderdeel" (Kasprognose first: the
  laagste stand from `CashState`, then one row per tab, Verkoop/Resultaat
  linking `?periode=jaar`; Inkoop from the Containerkost helpers, Markt from
  the root `Fx` and Markt's stored period, Bezoekers `a[appAnVisitorsRow]`
  inside `@defer (on viewport)`), "Aandacht" (six rows; a count opens its
  drill-down, zero rows stay, muted). Phone large title "Overzicht".
- Verkoop: eight figures with the btw basis (Omzet excl. = Resultaat's,
  "n facturen" = revenue invoices; Open offertes, Open facturen, Vervallen
  and Opvolgen are today's, every year), the funnel (bars and foot items
  open their quotes), Omzet per maand excl. btw, channels, Opvolgen, Landen
  / Klanten by omzet excl. / Producten (catalogue names, counts in the
  product's sales unit), the TICA card.
- Voorraad: four figures since round 2 (Kostwaarde, Verkoopwaarde with the
  marge op voorraad, Onderweg in € over the ordered and sailing containers,
  Raakt op), a Datakwaliteit line ("n SKU's met stand" then four counts that
  open their products; "onbekend" = active non-demo only), Nulvoorraad
  (nothing on order first, then last sold), Minder dan één omdoos, the
  Onderweg list (containers by name), Raakt binnenkort op (every row, shelf
  weeks "op in n weken" without what is on the water), Grootste
  voorraadposities ("Alle ›" = every valued product; Trage verkopers folds in
  when identical, and lists every row; a failed sales load passes
  `sales: undefined`, so nothing reads as slow).
  Stock counts every location (critique N14): `catalog.stockLevels()` with
  the page load, `withAllLocations()` (analyses-stock.ts) feeds Voorraad and
  Overzicht; on failure the warehouse figure counts and the banner says
  "voorraadlocaties". Kasprognose keeps its own inputs.
- Inkoop in four parts (`?deel=kosten|kwaliteit|partners|afwijkingen`,
  kosten omitted unless `?orderId` is there, because `?orderId` without
  `deel` means Afwijkingen; `partParams(part, orderFocus)`): row 1 the
  parts (warn dot on Partners, affected-order count on Afwijkingen); row 2
  per part (critique B10). Kwaliteit and Afwijkingen share the receipt period
  (`?ontvangst` / `?ovan&otot`) and `?leverancier`, applied at once with a
  300 ms debounced reload; `load()` and `loadVariances()` share one ticket
  (`varianceRound`), so the newest report wins. The order focus applies to Afwijkingen only
  (critique N8; the part's order count reads `qualityReport`, the unfocused
  report; since round 2 Kwaliteit has three figures, Perfect, Op tijd and
  Doorlooptijd, and the variance figures live on Afwijkingen only); the
  chip "Alleen {container} ✕" clears it and `?orderId`. A deep link scrolls
  to the order card (`#an-order-{id}`, ring `.is-focus`). Value field
  (critique B3): it shows the stored `receiptUnitValueEur` ("1,26"), label
  "Waarde per stuk", hint "Telt mee in de impact: n st × € 1,26." or "Nog
  geen waarde: vul de waarde per stuk in.", no "Wissen", "Bewaren" only for
  a changed non-empty value (empty means unknown, never the cost price).
  The verb stays "Bewaren" (critique B3; the base said "Bewaar", Inkoop's
  receipt screens say "Bewaren"; the app is mixed, about 65 "Opslaan" to 71
  "Bewaren/Bewaar"): a switch to "Opslaan" is the orchestrator's call.
  Containerkost (`container-cost-analysis.ts`): on the phone each container
  opens a sheet with every figure (critique B1). Analyses round 2 (2026-10-21,
  design/analyses2 §B.7, §C.6): default filter "Nog niet volledig afgerekend"
  (`'open'`; `active` reads "Alle containers"); tiles Afspraak · Werkelijk
  betaald ("n betalingen") · Nog te betalen ("op n containers" = `openCount`,
  remaining > 0) · Verwachte/Definitieve externe kost, in cents; one card
  "Verschil met de afspraak" whose lines add up to the net with "Tegoed
  leverancier" (`supplierCreditEur`) and, only when ≥ € 0,50 is left,
  "Overig · afronding" (`varianceLines`), and under a divider the row "Extra
  opbrengst" = Enrosed-kost + betaalresultaat (`markupWithResultEur`; Emre
  2026-11-06: Enrosed pays its Enrosed-kost to nobody, so it is revenue next
  to what was paid less). The table's last figure column and the phone sheet
  read the same per container (the sheet also lists Enrosed-kost and
  Betaalresultaat apart), the Overzicht Inkoop row says "extra opbrengst € x"
  (`extraRevenueLine`), and "Nog te betalen" never holds the Enrosed-kost (it
  is no payee stream, neither in Kosten & bank's Te betalen nor the Kaslijn).
  Afspraak, Nog te betalen, each non-zero line, the Extra opbrengst
  (`costExtraRevenueView`) and a several-products Per eenheid range open the
  Analyses drill-down
  (`AnDrillHost`; views in the pure `drill-container-cost.ts`, sum rule in
  tests/analyses-drill-container-cost.test.mts). Its few new rules sit in the
  component's own `styles` (analyses-tabs.scss is at its budget).
  Its table folds instead of scrolling (critique N23): below 1440 Open
  sits under Betaald and "Afrekening & PDF" is an icon button (title and
  aria-label keep the words); below 1280 the status goes under the name and
  Per eenheid under Verwachte kost, and the last figure reads "Verwachte
  kost" with "externe kost · " in the sub. `.cc-table` stays a
  scroll region as the last resort (position: relative, so the visually
  hidden header text cannot widen the page) and shades an edge that can
  still scroll. On the phone row 2
  wraps: the supplier picker fills the line beside the period capsule and
  the order chip gets a line of its own.
- Resultaat: five figures (3 + 2 below 1280; "Containers ontvangen" telt
  niet in het resultaat), `app-an-month-bars` (result-month-bars.ts; a year
  band under the months when the bars span several years, `yearSpans()`;
  each month with figures is a button, `picked`), channels as rows (with a
  last row "Algemene kosten", `generalCostsEur`, so they add up to the
  result) and categories as share rows, both full-width cards (side by side
  they left a 250 px hole), Per maand with "mrt 2026", every month up to
  today (`resultAnalysis` `today` option; credit notes counted apart:
  `creditNoteCount`) and a Totaal row. "Alle kosten ›" carries the period
  (`costsQuery`). Its margin counts the Enrosed kost of what was sold as
  revenue (Emre 2026-11-06): `accounting.recognizedEnrosedEur` (`enrosedOf`)
  and TICA's `enrosedCostEur` (`ticaEnrosed`) leave the goods cost and join
  the margin in `resultAnalysis` / `withTicaResult` (`enrosedEur`); the
  Marge tile's foot reads "waarvan Enrosed-kost € x" and its drills, the
  month and the channel views read `resultDocs` / `resultTicaMonths`
  (`withEnrosedMargin`, `withEnrosedTica`) so their rows still add up. So
  Resultaat's margin = Verkoop's Brutomarge + that Enrosed kost; Verkoop,
  the quote and the sales line keep the commercial margin. The Home
  "Resultaat dit jaar" reads the same functions.
- Markt: its own tool row (desk: period segmented, ECB line, "+ Tarief
  toevoegen"; phone: the tinted capsule "6 maanden ⌄" opening a "Periode"
  sheet, as the Kasprognose horizon), tiles fill the card, "Onze laatste
  offerte … · + 36 %" (`quoteVsMarketPct`). The per-pair and Koopkracht
  horizon cells stay buttons on the same one period (critique N16), drawn
  as a strip of figures (`.mk-fig` in analyses.scss, current one marked,
  aria-pressed). Bezoekers: source and period segmented on the desk, tinted
  capsules opening a "Bron" / "Periode" sheet on the phone, every choice
  writing `?source=&days=` (`websiteAnalyticsQuery`); on the phone the tool
  row wraps so the live count never runs off the edge; KPIs as an-kpis
  ("Pagina's per sessie" nl-BE), a value axis on the visits chart.
- Kasprognose titles name containers by containerName() (critique N15, see
  `cash-forecast.ts` below).
- Revert units: W2c, W2d, W4b, W5, W5b, W5c, N24, W6c and W6d each revert alone; W6
  (Markt + Bezoekers) is W6a…W6d together (W6c/W6d rework W6a/W6b's tool
  rows); W1–W4 revert with the area merge. Style budget (compressed, fix
  round 1): analyses.scss about 15 400 bytes, analyses-tabs.scss about
  15 900, analyses-sources.scss about 2 450, of the 16 kB component-style
  warning each; a next rule goes to analyses-sources.scss or needs room made
  first.
- Fix round 1 (2026-10-17): Markt and Bezoekers cards take the an-card look
  (16 px radius, 14 px title, no eyebrow on the card heads; the phone keeps
  its iOS radius); Markt's "bijgewerkt 16 okt" sits in the tool row only and
  the Bezoekers axis reads "17 sep" (`dayMonth`). The "Offerte-interesse"
  foot is green up, warn down. Figure placeholders use the shared
  `skel-shimmer`. Known deviation (critique N5): the Markt "Periode", the
  Bezoekers "Bron"/"Periode" and the Containerkost container sheets are
  rendered by the children inside the faded body. `.mo-fade` fills
  backwards only, so the stacking context lasts --dur-1 after a tab switch;
  hoisting them would move the children's state (N10) into the page.
- Round 2, Bezoekers (2026-10-21, design/analyses2 §B.10, §C.10, WP4): six
  figures Bezoekers ("per dag geteld": the visitor hash changes daily, so
  never "unieke", on the home tile neither) · Sessies · Paginaweergaven (the
  old "Bezoeken") · Pagina's per sessie (foot: duur) · Offertepagina geopend
  · Aanvragen: the website's documents in the ERP (`hasWebsiteCustomerMessage
  || isWebOrder`, no credit note, no invoice made from a quote, on the
  documentdatum; `websiteRequestRows`), loaded with `SalesApi.orders()` +
  `customers()` beside the report ("—" when they fail). Aanvragen (tile, last
  funnel step) and Productpagina's (kind tile, funnel step) open the Analyses
  drill-down via `AnDrillHost` (views in `drill-website.ts`, type-only, rows
  in `website-analytics-math.ts`, tests/analyses-drill-website.test.mts); the
  catalogue (handle → family `publicHandle` → first active variant) loads on
  the first products open, an unknown handle links to its website page.
  Figures show only "▲ 12 %": the desk tool row says "t.o.v. vorige n dagen ·
  bijgewerkt hh:mm", has the `[how]` slot (the page projects Hoe gerekend)
  and ends with "Dit toestel uitsluiten"; the hint paragraph and the footer
  went (their text is HOW_TEXTS.website). The funnel is unordered "what a
  session opened" ending in Aanvraag verstuurd; Contactpagina is a line
  under it. Bronnen are shares of sessions: the backend books a source once,
  on a session's first page (WebsiteVisitService, D-W1), compares with the
  previous window up to the same clock time and lists 200 pages (grouped
  per product over the languages). `AnalyticsApi.websiteReport(days, force)`
  keeps an answer a minute per period; Vernieuwen forces. Google zoeken: no
  "Wat valt op" (its merk clause is the Klikken foot, `brandLine`),
  aandachtspunten show title + one evidence line (`searchInsightEvidenceLine`)
  + link, "je" and "20 %" throughout; GA4 and Search Console lose their inner
  heads (range + status stay as one line).

**Left out** (stop line, critique B9): nothing of the critique's package list
is open. Kept on purpose: Inkoop's phone container filter and supplier stay
native selects styled as capsules (critique B10).

### Analyses round 2: drill-downs (2026-10-21, WP1a + WP1b)

Design: scratchpad design/analyses2/design.md (§A kit, §B per screen, §C
clarity, §D bugs, §E packages). A click on a total opens one dialog with
the rows behind it; **the rows add up to the clicked figure** (A.4).
- Contract `drill-model.ts` + `drill-host.ts` (A.1): byte-identical in every
  package, never reformat. `AnDrillHost.open([views], active)`; a view is
  columns + rows (numbers stay numbers, day cells ISO) + `valueKey` + `total`.
- `an-drill.ts` (`app-an-drill`) renders once in AnalysesPage, right after
  the page-level `@switch (sheet())` and before `<ng-template #body>`
  (trap rule); desk = wide Sheet with a `wk-table` (sortable headers,
  groups, gap and total rows), phone = iOS sheet with cells. It closes on a
  row/foot click, on a navigation to another path and on destroy; no URL
  key. `deskKey()` returns while it is open. Pure half `drill-table.ts`
  (sections, sums, gap ≥ € 0,50 or a row, link kinds; a count without
  valueKey puts its figure in the label cell). Styles
  `src/styles/analyses-drill.scss` (triggers `button.an-kpi.an-kpi--drill`,
  `button.an-row`, `button.an-link`, funnel buttons, neutral chip; < 8 kB).
- Row data lives in `analysis-metrics.ts` (`salesDocumentRows`,
  `salesLineRows`, `missingCostRows`, `lastSoldOn`); views in pure
  `drill-sales.ts`, `drill-stock.ts`, `drill-purchase.ts` (type imports
  only, names and container names passed in). A credit note never shows a
  margin (its effect is the gap row "Creditnota's"); a partner voorschot
  stays out of Omzet and Marge. Tests: `tests/analyses-drill-*.test.mts`.
- Metric changes: `revenueInvoiceCount`, `averageClaimEur` over regular
  invoices, `SalesMonthPoint.revenueExclEur`, channels skip partner
  voorschotten and carry `missingCostLines` (D-O4), top countries/customers
  rank by `revenueExclEur` without voorschotten. `cash-overview-card.ts`
  is gone (its `.cf-overview*` rules in cash-forecast.scss are WP3's to
  remove). Every tab has `HOW_TEXTS` (market, website new; the phone ⋯
  shows them); Markt and Bezoekers get `<app-an-how how>` projected (their
  `[how]` slot comes with WP3/WP4).
- WP1b: `drill-result.ts` (Eigen kosten per category, a category, Containers
  ontvangen, a month, a channel, Algemene kosten; Omzet and Marge op
  goederen reuse Verkoop's views with Resultaat's figures), `drill-stock.ts`
  (Kostwaarde / Verkoopwaarde with a "Zonder kostprijs" group, Onderweg,
  Raakt op with "Bestel vóór" = today + shelf weeks − the supplier's
  `leadTimeDays`, Datakwaliteit in four segments), `drill-purchase.ts`
  (Perfect / Op tijd / Doorlooptijd over `receiptOrderRows`, a scorecard
  supplier with "Leverancier openen ›" `/suppliers?q=` (D-V1), Nog te
  ontvangen, Inkoopimpact per product and per supplier). Row data:
  `resultCostRows` (one row per cost part; Σ = costsEur, Σ open =
  unpaidCostsEur), `receivedContainerRows` (purchasedEur sums it),
  `inventoryAnalysis` `capital` + `gapRows` (the dataGaps counts are their
  lengths) + `lastSold` option, no slicing of reorder / slow rows,
  `receiptOrderRows` (supplierReceiptPerformance counts its tests).
  Resultaat's missing-cost rule is Verkoop's (non-advance invoices, D-O7),
  also per channel (`ResultChannelRow.missingCostLines`, D-O4).

### AI in Analyses, Home and ⌘K (2026-12-11, FE-AN of work/invoice-ai/SPEC4-erp-ai.md)

"Vraag het je cijfers": Claude only turns the question (+ the name lists of `questionRequest`) into a structured query
(`core/api/erp-ai-api.ts`, `/api/erp-ai/question`); the pure `features/analyses/erp-question.ts` `answerQuestion()`
computes the answer from the page's own data with the screens' functions (Omzet/Brutomarge/Gefactureerd/Open/Vervallen/
Open offertes as Verkoop via `salesDocumentRows`, TICA added unless a customer, product or country narrows it; per
product as Verkoop › Producten via `salesLineRows`, goederen excl. btw; Eigen kosten and Resultaat as Resultaat via
`resultCostRows` / `resultAnalysis` + `withTicaResult`; Ontvangen via `incomingMoneyTotals`; Kostwaarde from
`inventoryAnalysis().capital`; bank and lowest point from the Kasprognose forecast). A missing product cost keeps the
margin "—" (the screens' rule); a combination no screen computes (margin per product, results per customer, costs per
customer, the bank per anything) is refused calmly in `refusalOf`. Details opens the one Analyses drill-down (the
Verkoop/Resultaat views when they fit, else a plain list whose rows add up). `an-ai.ts`: `AnAiState` (page-provided,
CashState's attach pattern), `app-an-ask` (desk header / top of a phone tab, three example chips while focused) and
`app-an-ai-cards` (answer card + Uitleg card above the tab). `?vraag=` asks once the data is there and is then removed
from the address. "Uitleg met AI" (desk header next to Vernieuwen, phone ⋯, Overzicht/Verkoop/Resultaat/Kasprognose):
`erp-explain.ts` builds the facts (totals of the period and the period before, months, top 5, splits; ≤ 28 KB) and
answers are kept per screen+facts for the session. Home: `shared/ask-erp.ts` `app-ask-erp` under the desk brief and on
top of the phone home; ⌘K / Ctrl+K (desk, not while typing) mounts `AskErpBar` from the lazy shortcut chunk via
`ApplicationRef.bootstrap` (createComponent or an App `@defer` cost 0.2-0.4 kB of the 997.4 kB initial budget). Every
field hides while `ErpAiStatus` (core/api, one status call per 10 min) says no.

## Workspaces

### Kosten & bank
- Five sections, one question each (finance-sections.ts `FINANCE_SECTIONS`,
  the `view`): Bank (`accounts` = the cockpit, `movements` = Transacties),
  Te betalen (Alles/Kosten/Containers/Vaste kosten; buckets Nu / Binnenkort
  30 dagen / Later), Te ontvangen (Openstaand/Ontvangen), Inkoop & kosten
  (Facturen & kosten/Containers/Vaste kosten/Aan wie & beurzen) and
  Rapportage (phone: ⋯). The sidebar, the phone tab bar and the keys 1-6 go
  by `FINANCE_NAV`, where Bank and Transacties are two places. The Overzicht
  is gone since 2026-10-16: see "Bank cockpit and Kasprognose" below.
- The address is the state: finance-url.ts alone parses and writes it
  (`view`, `tab`, period/from/to, q, cat, status, channel, docs, container,
  cost, scope, account, dir, link, kind, purpose, year, quarter, regime,
  line, weeks; defaults omitted). Filters replace the history entry,
  drill-ins push. Legacy view=overview (now Bank), view=recurring,
  view=bank and ?container=<id> keep working; ?cost=<id> inspects a cost,
  ?line=<id> a bank transaction (on every section).
- Money basis: cash figures (Bank, Te betalen, Te ontvangen) are
  incl. btw and may add container EUR, labelled 'verwacht' when forecast;
  cost figures (Uitgaven › Bedrijfskosten, Analyse) are excl. btw with the
  btw beside them and never include container cash.
- Container payables (payables.ts) bucket the server's reconciliation per PO
  and payee; supplier terms replace the stream, never both. reached() is a
  copy of purchase-instalment-state.ts. Payee words follow Inkoop's
  PAYEE_LABEL (cost-ledger.ts, asserted in tests).
- BankTransactionPicker is inline in sales receipts, purchase payments and
  cost payments: search reference/amount/counterparty/date, optional exact
  EUR filter, source/account badges and disabled allocated rows. Manual
  payment entry remains available. Purchase first-instalment and receiving
  final-payment shortcuts now open the shared payment sheet before recording
  money; the cost full-swipe does likewise. Bulk costs retain manual payment
  entry with a hint to link existing transactions per cost. Odoo rows preserve their imported identity
  and cannot be deleted; unlinking preserves the bank row and payment.
- Existing outgoing payments link via POST bank-statements/{id}/links with
  same-sign summed EUR equality within €0.02 (integer cents). New cost and purchase payments use atomic
  /cost-payment and /purchase-payment endpoints: the bank row is the retry
  identity, and purchase responses retain ordered goods/part ids before
  proof uploads. Never infer a new cost payment id from a stale payments list.
  Sales allocation reuses an equal signed receipt even if its historical
  account label differs from the imported IBAN; only an explicit selection
  creates another same-amount receipt. Legacy markers remain for display.
- Bank accounts have an API registry (`/api/bank-accounts`): explicit aliases
  merge historical names with their canonical key; display labels never become
  write identities. Archive/restore retains financial history and removes only
  active account totals/options. The account editor is rendered at page-host
  level with the other finance sheets.
- An imported ODOO row establishes account authority even before registry load.
  On these accounts only Odoo rows after the chosen balance checkpoint affect
  cash; synthetic sales receipts and legacy manual rows remain outside it.
  Historical rows are still viewable. New Odoo checkpoints use end-of-day
  balances because imported dates have no bank timestamp; old readings stay intact.
  `Te koppelen` includes money in and out. Outgoing matching selects existing
  cost/container payments within €0.02 of the summed payment cents; imported rows never match
  by approximate date, amount or reference marker. Unlink an earlier manual
  row explicitly before reassigning its payment to an imported row.
- Bank allocation also offers received Odoo/Peppol supplier invoices and
  credit notes through `/bank-statements/{id}/odoo-purchase-invoices`, preview
  and atomic `/odoo-purchase-invoice` registration/link. Supplier credits are
  negative costs/payments matched to positive bank receipts. Preview locks the
  snapshot, exposes VAT/document evidence, and requires explicit reuse of an
  existing candidate; selecting one refreshes preview with existingCompanyCostId.
  Retry preserves bank/document/hash identity. Stored allocationDifferenceEur
  remains visible after linking; invoice/payment/bank amounts are never rewritten
  solely to hide a rounding difference. Existing manual partial-payment flows remain.
  CostSheet loads `/costs/{id}/odoo-source`, protects original fields/totals and
  leaves classification separate; no source VAT regime is inferred by the UI.
- OdooConnectionPanel imports bank rows and browses incoming/outgoing Odoo
  files. SalesPeppolPanel is collapsed on issued invoices/credit notes:
  local preview works without connection settings; named customer match,
  immutable preview, Odoo draft and explicit final-send confirmation are
  separate steps. Unknown/blocked outcomes allow status refresh only.
  Outbound/send flags and mapping checks are enforced by the backend;
  credentials never enter the browser. New API contracts are in banking-api,
  odoo-api and odoo-outbox-api. No automatic Peppol sending on invoice save.
- FinanceState (page-scoped) owns data, reload(sources), the forms (cost,
  recurring, balance, movement, pay, check), the inspector target and the one
  page-level context menu. Sections provide FINANCE_SECTION (strip, status,
  keyboard, selection) and the page finds them with viewChild. Every sheet,
  menu, drawer and the allocation dialog render at page level (trap rule).
  FinanceShell (root) carries the sidebar/tab counts.
- 'Zonder document' is one rule (cost-ledger missingDocument): a company cost
  without a file, recurring bookings excepted; the filter, the attention row,
  Analyse and the accountant package count the same rows. A receipt linked to
  a bank line counts on that line's account (FinanceState.receiptAccountKey).
- Forms: fields sit in `.fin-group` wrappers, an inset `.ios-group` on a phone
  (label left, value right; `.fin-field--stack` for chips, segments, notes)
  and `display: contents` on a desk, where the `.fin-form` grid stays. Desk
  tables fit their pane at every width (track sets per container threshold;
  Vaste kosten measures its own column, container fin-rec). On a phone
  Analyse is a pushed sub-screen with a back chevron (openAnalysis).
- Harness caveat: tests/bank-movement-panel.test.mts compiles
  bank-movement-panel.ts with imports stripped; a new import, global or state
  member used at construction or in tested code needs a harness entry.
- Container invoices and payments in parts (2026-10-15, see Inkoop ·
  Betalingen): Uitgaven › Containers (unfolded row) and the container
  inspector render `app-container-payment-tree` (container-payment-tree.ts,
  node-tested with its invoice words handed in): per payee its invoices
  against the Afspraak with 'Bestand ↗', invoice files '· zonder gegevens',
  'Nog geen factuur bij deze container', the supplier's terms
  '{label} · € paid van € planned' with their payments, payments
  '{dd/MM} · {label} · € · {bank}' ('op de bank · KBC', 'niet op de bank',
  'verrekend tegoed', 'via leverancier · zelfde transactie' for an inspection
  on the goods' transfer), a payment in parts as '· N transacties' with its
  transfers indented. Bank status = the hard link, else the old
  'containerbetaling #id' marker (`FinanceState.containerPaymentLine`), never an
  amount guess. Payables and allocation targets carry `invoiceNumber`
  (search; +30 when the bank reference names it, spaces/dashes ignored);
  the payables sub-line adds 'Factuur …' and ' · via leverancier'.
  Bewegingen: a line paying several payees of one container reads
  'Goederen + inspectie (PO-…)' (`containerLinkLabel`); credit offsets are
  never 'zonder bankkoppeling', never in attention, never offered in
  'Bestaande betaling' (`PurchasePaymentRow.creditOffset`). In 'Bestaande
  betaling' one purchase payment larger than the line is 'Deel koppelen'
  (POST /purchase-payment-splits/{id}/bank-part: the line's part is carved
  out, the rest stays open as a second transfer); one group member that
  matches goes through bank-part too (it takes the line's day); everything
  else keeps /links. 'Factuur of uitgave' lists the container's invoices and
  the term's payments from the tree (an older server: the commercial
  invoice files as before), hints 'Er staat al een betaling van € x; koppel
  een deel via Bestaande betaling.', and for a supplier target offers
  'Waarvan inspectie via leverancier': goods + inspection become two
  payments on the line (splitTransfer, the inspection sets the flag). All
  new actions hide while `paymentRoundOnServer(purchaseViews()[0])` is false.
- Splitsen and Transactiekosten (Emre, 2026-10-19). 'Bestaande betaling' is
  now 'Al genoteerd {n}' (`existingCount`): shown only with something in
  it, signed amounts, the PO number once; the detail falls back to
  'Factuur of uitgave' when it is empty. 'Splitsen…' (outgoing lines only;
  the detail's offer, key S, the list's ⋯ via `FinanceState.splitOnOpen`)
  opens container-split.ts: rows by their own id, several per container
  ('+ Deel', `splitNextPart`), never one open payment twice, and a
  'Transactiekosten' choice per container (key 'fee'; the modes share the
  line less the fees, `splitSpread`). A fee is a Bijkomende kosten payment
  (payee OTHER, EUR, no term, `transaction-fees.ts`), never a company cost:
  Boeken als › Bankkosten › 'Bij een container…' and the suggestion
  ('Transactiekosten · PO-… (supplier)', a small charge within 3 days of a
  supplier transfer on the same account, never exact) call
  `FinanceState.bookContainerFee`; a new term takes 'Waarvan
  transactiekosten (€)' (goods = the rest, `goodsAfterFee`); an open
  payment's bank-part takes `higher: 'FEE'` ('Rest als transactiekosten')
  or, for USD/CNY, `feeEur`; 'Betaling houden' offers Transactiekosten of
  the container and Koersverschil (no Bankkosten: a fee never lands twice).
  The Inkoop payment sheet has a 'Transactiekosten' chip for Bijkomend.
- A charge and its transfer (2026-10-20, live KBC data: each foreign
  transfer is followed the same day by its own fee line with the next id,
  no shared reference). `pairedTransfer` (bank-suggestions.ts) pairs an
  outgoing `feeLike` line (charge words or 'Buitenlandse overschrijving',
  never the transfer's own 'Internationale overschrijving'; at most € 100)
  with an outgoing transfer of the same account within 3 days (transfer
  words or a BIC, or it pays a container; never a card payment, a
  domiciliëring or a classified line): same day, nearest id (a tie: the
  higher), nearest day. The suggestion takes that transfer's container
  once it is linked (`linkedContainers`, largest part) and makes none while
  it is not; only a charge without a transfer of its own falls back to the
  nearby supplier transfer. The detail's first tab has a 'Transactiekosten'
  card above the own upload (`feeCard`): 'Bij {container} boeken' for the
  transfer's one container or the line's container-fee suggestion (only a
  non-concept, non-archived one), else 'Container kiezen…' (the transfer's
  containers, else its best match's, lead), and 'Algemene bankkost'; each
  opens Boeken als on Bankkosten through `FinanceState.openBookAsFee` (taken
  once by the sheet's `reset`), never booking in one click. The
  container-fee hint above steps aside only where the card shows and
  offers that container.
- Own invoices and the PI (Emre, 2026-10-19). An open outgoing line's first
  tab has 'Factuur of bon zelf opladen' with 'Opladen…' (`uploadOwnInvoice`:
  the file dialog first, then the cost sheet with the files queued); the
  third tab is 'Peppol / Odoo'
  only. A linked line's 'Factuur' has one block per part (`invoiceBlocks`):
  a container payee's invoices and files (`payeeInvoices`: an inspection
  via the supplier takes the supplier's, 'Nog geen factuur' never for
  Bijkomende kosten) with 'Bestand ↗', 'Gegevens invullen' and 'Factuur
  toevoegen…' (purchase-invoice-sheet hosted in the detail, submitted as
  purchase-editor does), or a cost's documents ('Factuur toevoegen…' =
  `pickFiles` + `attach`). Kind `PROFORMA_INVOICE` 'Proforma (PI)'
  (backend B1) is a supplier invoice file (`isInvoiceFile`,
  `invoiceFileText`), an upload choice in the dossier and Documenten &
  media; the desk's 'Nog geen factuur' hides while a file is there.

### Documenten & media
- /files, `features/files`: FilesPage is a thin shell (desk or phone view,
  plus every sheet, menu and Quick Look at page-host level); the logic is
  FilesController (provided per visit); folders, drags and folder requests
  from the nav live in the root FilesStore. The pure modules are
  node-tested: files-collections (URL, record lens, routes, file types,
  dates, sorts), files-rules (tree and counts, lifecycle, upload
  destination, where-line, the one action list `fileActions`),
  files-selection, files-keys, media-action-identity (now really stamped
  per mutation). Styles: styles/files-workspace.scss (desk, dialogs, the
  upload tray, Quick Look, nav) and styles/files-phone.scss; no files
  component has a styles array.
- Places: Recent (`view=all`), Mappen (none, or `map=<id>`), Gekoppeld aan
  (`view=product|family|purchase|cost|planner|unused`, optional
  `doel=<recordId>`), Archief (`view=all&archief=1`). Modifiers `kind`,
  `q` (global in folder places, scoped in views and Archief) and
  `bestand=<id>` replace the history entry; places push. `view=quote|invoice`
  is rewritten to Recent (nothing ever set those roles).
- Folders are primary: the backend auto-files by first link (Productfoto's,
  Kosten/<jaar>, Inkooporders/<order>…), unlinked uploads land in
  Overig/Foto's|Documenten. Folder counts from the server are cumulative;
  `folderCounts` derives the direct ones.
- Lifecycle: archive first (confirm only when linked, with what changes
  where), then in Archief Terughalen or Definitief verwijderen (only when
  nothing links to it). Links with `createdBy === 'system'` come from a
  source record (indexer): shown as "Via bron", never unlinked here.
- Linking to an inkooporder downloads the bytes and posts them as a dossier
  document (`sourcing.addDocument`); the one-minute indexer then links the
  same asset back, so the inspector shows a pending row meanwhile.
- Public links always go through a confirm (extra warning for cost and
  purchase documents: `isSensitive`, LINK_VIEWS.sensitive and
  `costTargetMeta` are the hooks a future customer-safe mode would gate).
- Desk: kit toolbar (the selection swaps only the tools, the location
  stays; words fold away as the bar narrows), table/grid with Finder
  selection (click, ⌘, ⇧), row menus by right-click or long press
  (MenuTrigger), drag to folders, crumbs and the nav tree, inspector docked
  from 1000px of page width, else a drawer; keyboard table in files-keys
  ("?" lists it). Phone: own ios tab bar (Recent, Bladeren, Archief) with
  + accessory, swipe rows, long-press menus, a file screen with the
  two-step share; "Toon in map" opens the folder list, not the file.
- Uploads: a finished tray with failures, failed links or files the
  library already had never closes by itself; a toast, the phone's pill
  and the desk status bar lead back to it. While the tray holds files only
  in memory (picked and not sent, on their way, failed or not linked) the
  page carries `data-unsaved` (`trayHoldsWork`), so the reload for a newer
  build waits.
- Records link back with "In Documenten & media ›" (product card here;
  cost sheet and purchase dossier in their own rounds): `?view=<key>&doel=`.

### Inkoop · Betalingen
Money out of a container, per payee: Leverancier, Douane & transport,
Inspectie & andere kosten and Bijkomende kosten (no agreement, never in
Afspraak or Open). One pure, node-tested view model,
`purchase-payment-ledger.ts`, turns the server reconciliation into every
figure on screen, in cents: Afspraak − Betaald (− Minder betaald · afgerekend)
(+ Meer betaald) = Open, and Open splits into Nu te betalen and Later
(`PAYEE_DUE_STATUSES`: transport is due once the container sails,
inspection once ordered; the supplier follows its plan). It also builds the
payee statuses, 'Te doen', the ledger rows with proof coverage and the bridge
to the landed total ('Opbouw van het totaal'). The server stays the judge of
allocation, settlement and FX; a missing reconciliation shows 'Voorlopige
cijfers'.
- Desk: [Producten | Betalingen] in the main pane (⌥1/⌥2);
  `app-purchase-payment-workbench` (strip, 'Per ontvanger', 'Alle
  betalingen', Te doen, Opbouw; N adds, A settles). The rail lost Betalingen
  and gained Partner (money in); Kosten has Calculatie | Nacalculatie.
- Phone: `app-purchase-payment-overview` (read view and editor, Betalingen tab) with
  `app-purchase-payee-sheet`; the read view records through
  `/purchasing/:id/edit?section=pay&payee=…&due=…` and returns to
  `?section=ledger`. Partner financing and the Nacalculatie are cards of
  their own.
- Shared sheets: payment ('Aan wie?' moves a payment), settle (flags an
  existing payment, no money moves), first instalment; every payment action
  saves a dirty order first (`whenSaved`), because payment writes rewrite the
  order notes on the server.
- Deep links: `?section=payments` partner financing, `ledger` money out,
  `payment-result` the Nacalculatie, `pay` the payment sheet. Styles live in
  `styles/purchase-payments.scss`.
- Proof coverage is unknown (documents `null`) while the documents load and
  after a failed request (`documentsFailed`), never "no proof". Rows with
  `appMenuTrigger` and their own `(click)` skip `$event.defaultPrevented`,
  the click that trails a long press.
- A supplier term is never a dead end (containers round 2026-09-29, F1): a
  term paid to the cent with a tied payment and no flag has `canConfirm`
  (kept apart from `canSettle`, which `pickScope` uses for the default term)
  and every term carries `paymentIds` (tied payments, newest first).
  `termMenuItems`/`termHasMenu` in purchase-payment-menus.ts build the one
  term menu for the desk ⋯ and the phone payee sheet (editor only): 'Betaling
  noteren voor deze termijn' (open), 'Termijn afrekenen' (canSettle or
  canConfirm), 'Afrekening ongedaan maken' (per term, `undoSettle({ payee:
  'SUPPLIER', due })`) and 'Betaling aanpassen…' (newest tied payment); paid
  rows keep no text button. The settle sheet's TERM warning relinks the
  newest supplier payment WITHOUT a term (`relinkPayment`: a whole-supplier
  settle strips the term and undo keeps it null); a GROUP settle already
  prefers a term-less carrier (`settleCarriers`). The phone read view's
  'Betaling' detail has 'Bewerken' (→ `/purchasing/:id/edit?section=ledger`)
  and says 'Aanpassen of afrekenen kan in Bewerken.' The server's PUT payment
  has no settle guard: this was UI only.
- Tegoed leverancier (2026-09-29, F3): money the supplier owes back (short
  delivery, damage, price) lives in its own server entity, never as a
  negative payment. `view.supplierCredits` (reason SHORTAGE/DAMAGE/PRICE/OTHER
  = Tekort/Schade/Prijsverschil/Andere, status OPEN/REFUNDED/OFFSET = 'Tegoed
  open'/'Terugbetaald dd/mm'/'Verrekend met INK-…') feeds `ledgerCredits`;
  the supplier payee carries `credits`, `creditEur` (server stream.creditEur
  first) and `creditOpenEur`, the summary's forecast is paid + open − credit
  (as the server's), Betaald/Open/Afspraak never move, and an open credit is
  a 'credit' todo. Endpoints (all return the order view; the host just calls
  `refreshPaymentState`): POST/PUT/DELETE `/purchase-orders/:id/supplier-credits`
  and POST `…/:creditId/offset` (a normal supplier payment 'Verrekend tegoed
  INK-…' on another ordered container of the same supplier, `creditOffsetTargets`
  from the purchase list, optional term). `app-purchase-supplier-credit-sheet`
  (page level in editor and desk, `crediting`) does add/edit (date, reason
  segments, amount + currency with the receipt value as proposal via
  `supplierCreditPrefill`, 'Afgeschreven in euro', note), refund (date +
  euro) and offset; remove and 'Terugbetaling ongedaan maken' are confirms;
  every write goes through `requestCredit` (whenSaved). The PUT bodies come
  from `supplierCreditEditBody` (euro field starts empty and goes along only
  when typed for USD/CNY, else the server keeps the stored euro or takes the
  order rate for a new amount/currency; note always sent, '' clears it) and
  `supplierCreditRefundBody` (a EUR refund of another sum sends it as amount
  and amountEur, the server requires them equal). An untouched euro proposal
  empties when the Munt turns USD/CNY. Desk: sub rows under
  Leverancier in 'Per ontvanger' with a ⋯ (`creditMenuItems`), 'Tegoed
  noteren…' in the payee ⋯; phone: rows under Leverancier and a section in
  the payee sheet (menus in the editor only). A target's offset payment
  (`view.creditOffsets`, `LedgerRow.creditOffset`) locks amount, currency and
  payee in the payment sheet and cannot be moved; deleting it reopens the
  credit. Nacalculatie: reason 'credit' after 'open', 'Tegoed leverancier −
  € x' under the supplier's eindkost, a CREDIT bridge row between Open and
  the eindkost, the receipt block's credit line and 'Tegoed noteren…' (the
  read view opens `/purchasing/:id/edit?section=credit`), ' · tegoed € x
  open' after the state sentence. Kosten & bank does not show credits yet.
- CIF (2026-09-29, F4): 'Prijsbasis en munt van de leverancier' has EXW |
  CIF | DDP chips; CIF = EXW lines + `order.freightViaSupplier = true`, EXW
  and DDP clear a set flag to null (never write false over null: the server
  refuses a CIF toggle once Leverancier or Douane & transport is settled).
  `purchaseCif(view)` (flag and not DDP) drives the words: supplier basis
  'Goederen + zeevracht (CIF) · plan' and composition Goederen + Lokale kosten
  China + Zeevracht, Douane & transport 'invoerrechten en lokale kosten
  aankomst · zeevracht via de leverancier (CIF)' with only duty + arrival, the
  bridge 'Leverancier · goederen + zeevracht'. The server adds the supplier
  term FREIGHT 'Zeevracht (CIF)' (payable.supplierFreightEur); it is in every
  Due union/Record, due 'bij vertrek' like SHIPPED (reached() in
  purchase-instalment-state.ts and finance/payables.ts), ordered ORDERED,
  SHIPPED, FREIGHT, ARRIVED, and reaches the payment sheet's term picker and
  quick-fill chips, the Nacalculatie term rows and Kosten & bank through the
  server's supplierInstalments. The payment plan sheet splits the goods only
  (`planAgreedEur` = supplier Afspraak − supplierFreightEur) and never warns
  about a FREIGHT term dropping out of a plan.
- Nacalculatie (round 2, superseded by round 3 below; `app-purchase-payment-result` and
  `purchase-payment-result-rows.ts` are gone): it always showed the
  equation Enrosed kost + minder betaald − meer betaald − bijkomend = Enrosed
  kost + resultaat (with zeros) and a 'Per ontvanger' list built from the
  ledger by `purchase-payment-result-rows.ts` (same figures and words as
  Betalingen; Bijkomende kosten only once paid, counted as 'meer'; a payee
  without a settled difference reads 'nog niet afgerekend' until it is
  finalized). The rows are plain: their buttons are the actions (inline
  Afrekenen…/undo, 'Betalingen ›'), never the row itself. The desk rail
  (Kosten › Nacalculatie, 'Betalingen ›' preselects the payee in the
  workbench via `focusPayee`) and the phone Kosten card (`openPayee` opens
  the payee sheet; 44 px links) share it; below it
  `app-purchase-reconciliation` (kit look, styles in purchase-payments.scss,
  `hosted` swaps the router link for an output) shows betaald + open =
  externe kost with the afspraak figure beside the variance, the per-stuk
  block and the Per product (two decimals rounded up, afspraak per line) and Toelichting
  disclosures; Analyses keeps the per-stream rows (`showStreams`). The
  workbench has a third side card 'Nacalculatie' (`purchaseNacalcSummary`),
  the side column scrolls inside its sticky box when three cards outgrow the
  viewport, and the bridge shows 'Totaal geland' as a subtotal before the
  separate costs, with its own rounding row above it when the landed part
  needs one. Table tiers of `pw-main`: 880 (Nu te betalen folds into the sub
  lines, always shown when something is due) / 760 (Verschil and text
  buttons go, the ⋯ stays) / 600 (Status pill under the name); the Verschil
  column only renders once a payee or term was settled for another amount.
  'Betaald · afgerekend' is the settled word in both vocabularies (ledger
  statuses and reconciliationStatusLabel), also after a term-level settle,
  so it appears exactly when 'Afrekening ongedaan maken' does; a ledger row
  that carries the flag says 'Rekent de termijn af' / 'Rekent alles af'.
- Nacalculatie (round 3): one story on both devices, computed by the pure,
  node-tested `purchase-nacalc-metrics.ts` (cents, type-only imports) from
  `PurchaseOrderView` + the payment ledger + `purchaseNacalcSummary(view,
  ledger)` (+ `PartnerFinancing` when the host has it): state machine
  concept | provisional | review | final with a state pill and sentence, the
  headline (Afspraak on ordered pieces → Verwachte eindkost / Eindkost →
  signed Verschil with % → per stuk on ordered or usable pieces), one reason
  word per payee (`nacalcReason`, precedence additional → incomplete →
  unbudgeted → review → legacy → partly-settled → open →
  settled-lower/-higher → none) with at most one action (`payeeRowAction` in
  the ledger, stamped on every payee as `action`; 'Nakijken…' only for an
  overpayment, a small difference settles before it is paid, an incomplete
  payee gets no action), the receipt block (server `receiptVariance` first,
  reconciliation lines as fallback, over-received value from the order
  lines, supplier fact, LATER reports shown but never counted), the bridge
  from 'Calculatie · totaal geland' to 'Afspraak extern' ('Afronding' up to €
  1 before receipt, 'Correctie naar bestelde stuks' after) and on to the
  eindkost, the explained differences (`purchasePaymentResult`, never budget
  minus paid), the partner block (costPct ?? 100, sharePct ?? 50, advance on
  `totalWithSeparateCostsEur`, financing when loaded, short-delivery handoff
  to the creditnota) and the koersverschil per payment (`paymentFxEur`:
  stored amountEur minus the foreign amount at the order rate; 0 for EUR or
  a missing rate). `purchaseNacalc({ view, ledger, summary, partner? })`
  takes `summary = purchaseNacalcSummary(view, ledger)` from the host (a
  runtime import would break the node suite) and returns null without a
  reconciliation or summary (hosts show 'nog niet beschikbaar' +
  Vernieuwen); `nacalcBridge(view, summary)` likewise; with a null ledger
  `payees` is null and the rest renders from the server report. Desk: third
  main view Nacalculatie (⌥3, dot on review) =
  `app-purchase-nacalc-workbench` (container `nc`; the tables fold on the
  main column: < 1000 pill and reason under the payee, < 760
  the Afspraak and Verschil columns of payees and products and the text
  buttons go); the rail's Kosten pane and
  the Betalingen side card share `app-purchase-nacalc-summary`
  (`PurchaseNacalcSummaryCard`, 'Volledig ›'); Betalingen is the only place
  that records money (row 'Noteer ›' → `showPayments(payee)`), settle/undo
  use the desk's page-level sheets. Phone: `app-purchase-nacalc-overview`
  sits on the Kosten tab of the read view and the editor (hero +
  meter, WAAR HET VERSCHIL ZIT cells → payee sheet, one action cell from the
  ledger's todos via `todoCopy` (read mode settles in the editor:
  `?section=payment-result`), ONTVANGST, PER STUK with the bridge
  disclosure, PER PRODUCT collapsed, PARTNER, TOELICHTING, footer PDF /
  Betalingen / Kosten & bank); the Betalingen card's closing cell shows the
  live eindkost. Both roots carry id `purchase-payment-result`; the desk
  deep link sets `mainView('nacalc')`. Hosts fetch `/partner-financing` once
  per partner container (editor: effect on the loaded order and its partner;
  view: after load and partner changes) into `partnerFinancing:
  PartnerFinancing | null | 'loading' | 'error'`. The payment sheet offers
  'Afgeschreven in euro' for USD/CNY payments (placeholder and hint =
  order-rate estimate, non-blocking warn beyond 15 %); the editor sends
  `amountEur` only when filled in and the currency is not EUR, clears it
  when the foreign amount changes, prefills it when editing a foreign
  payment; settle and undo PUT bodies never carry it.
  `app-purchase-reconciliation` serves Analyses › Inkoop only; styles for
  the Nacalculatie live in `styles/purchase-nacalc.scss` (.nc-* desk, .np-*
  phone, .nc-summary), purchase-payments.scss keeps the Betalingen rules and
  .desk-body--payments (applied for both wide views).
- Invoices, betaalbewijs and payments in parts (2026-10-15, Emre's requests
  1-4; contract scratchpad spec-purchase-payments.md). One commercial invoice
  per container (number, date, amount; `view.invoices`, POST/PUT/DELETE
  `/purchase-orders/:id/invoices`) that every supplier term points to; a
  second invoice of a payee is extra on top (a correction is edited on the
  first, a credit note stays a tegoed). Which payments belong to an invoice is
  the server's (`invoice.paymentIds`); `purchase-invoices.ts` (pure,
  node-tested) only words it: `invoiceComparison` ('gelijk aan de afspraak',
  '€ x meer/minder dan de afspraak', '+ inspectie' against
  `order.inspectionCostEur` when the supplier's primary covers the
  inspection), `resolveInvoice` (explicit → the payee's only invoice → the
  supplier's primary for an inspection `viaSupplier` → none; primary = lowest
  id), `isInvoiceFile` (COMMERCIAL_INVOICE, INVOICE, an invoice's file, OTHER
  'Factuur …'): invoice files are never payment proof. Legacy invoice files
  without data come as `view.invoiceFiles` with 'Gegevens invullen'.
  `app-purchase-invoice-sheet` (page level in editor and desk, `invoicing`)
  uploads the file once (COMMERCIAL_INVOICE for the supplier, else INVOICE,
  no paymentId), then POSTs/PUTs; a changed USD/CNY amount drops the typed
  euro (as payments do), and after 'Ander bestand' the host offers to delete
  the replaced file (else it stays as a file without data). Kosten & bank
  heads each stream with the ERP's payee words, never the server's label. The betaalbewijs is the bank link: a ledger
  row is `proven` when it is a credit offset or every transfer is on the bank
  (hard link or old marker; every host passes `bankedPaymentIds`) or has a
  proof file; every 'zonder betaalbewijs' reads `proven === false`, counted per
  row. 'Bewijs toevoegen' is gone: files, the invoice and bank transactions
  are managed in the payment sheet ('Banktransacties' with Losmaken /
  'Banktransactie koppelen' / per open transfer Bedrag, Koppelen, 'Deel
  verwijderen'; 'Betaalbewijs (bestanden)' with ✕; 'Factuur' select with
  inline 'Factuur toevoegen…'). Several transfers on one payment: one
  `purchase_payment` row per transfer, `groupId` = the root's id; the ledger
  shows one row per group with `parts`, `bank {linked,total,sharedWith}`,
  'N transacties' and a sub-row per transfer; group actions address
  `row.payment` (the root) and send `applyToGroup: true` (edit, settle, undo,
  move; one write per group); removing goes per transfer. Linking from the
  sheet (`purchase-payment-links.ts` decides): one line matching or smaller →
  `/purchase-payment-splits/{id}/bank-part`, 2-10 lines making the amount →
  `/bank-lines` (the server splits and redates each part to its bank day);
  an older server: one matching line through /links with paidOn = the
  line's day. The sheet and the save judge picked lines with one rule
  (`pendingPartEur`: a payment never split at the draft's euro, since the
  save writes it first; a transfer at its correction or booked euro).
  Inspection via the supplier: `order.inspectionViaSupplier`
  (server-owned, `PUT …/inspection-via-supplier`; the host refreshes, never
  sets the view from the answer), ticked on a new supplier transfer's
  inspection part or split off a saved goods payment ('Inspectie afsplitsen',
  `/inspection` after the links, `expectedAmountEur` = the euro the PUT
  answered, frozen for retries; never in the same save as a carve or a split
  over several lines: such a pick clears the field and the save refuses it);
  an inspection on the goods' line reads '· zelfde transactie als de
  goederen'. Every new action hides while `paymentRoundOnServer(view)` is
  false (no `invoices` in the view): the backend ships first.
- Per display / per stuk (2026-10-15; said 'set' until the sales-unit round of the same day): reconciliation lines and totals carry
  `salesUnit`, `piecesPerUnit`, unit nouns and per-piece figures
  (`setBasis` PIECE | DISPLAY | MIXED); `unitCostQuantity` and
  `forecastExternalUnitEur` stay per sales unit (partner settlement multiplies
  them). The Nacalculatie (desk, phone, summary card) says 'Per display' with the
  piece price beside it ('100 bestelde displays × 12 rozen · € 2,60 per stuk'),
  in a mixed container 'Gem. per stuk' ('1.400 stuks · displays als 12 rozen
  geteld'); the shared words live in purchase-nacalc-metrics.ts
  (`nacalcUnitBasis`, `nacalcProductUnit`, `nacalcReceiptUnitLine`, …). The
  bridge row is 'Correctie naar bestelde aantallen'. Desk and phone product
  tables label a display product's landed cost '/display' with '€ … /stuk'
  (desk Per product: the figure, then '/display' on its own small line under
  it like the total row, `nacalcProductUnit().amount`/`.per`; one line cut to
  '€ 30,9600 /dis…' in the 92 px column at 1440).
- Round 2 of the payments round (Emre's follow-ups of 2026-10-15; contract
  scratchpad spec-purchase-payments-r2.md, backend AI-CONTEXT 'Round 2').
  A linked transaction carries the payment: one payment (or one open
  transfer of a group) and one line go through `bank-part`, which takes the
  line's day and, for a whole match, its euro (a euro payment's amount with
  it; USD/CNY keeps its amount, the sheet's 'Koers' row shows the new rate).
  A USD/CNY payment is compared in its own currency, as the backend's
  `linkForeign`: one line is the whole payment (never a euro carve, never
  'hoger', never the inspection rest; a warning when the euro is more than
  15 % off the booked one) unless the part it paid is named in that currency
  ('Alleen een deel? Deel in USD', sheet and Kosten & bank; `ForeignLink`,
  sent as bank-part's `amount`, worded like the server's `carvedForeign`).
  The sheet no longer PUTs before such a link when only the transaction was
  picked (typed money goes back to the stored payment on a pick); changed
  words, term or invoice still go first with the stored money. A line more
  than € 0,02 above the payment is 'higher' (`pendingLinkPlan`): the sheet
  asks 'Transactie is € x hoger dan deze betaling' with 'Bedrag aanpassen
  naar € y' (`higher: 'ADJUST'`), 'Rest als inspectie via leverancier'
  (`'INSPECTION'`, only where the server's `inspectionRestRefusal` takes it:
  `inspectionRestOffered` = a euro supplier goods payment, not the CIF term,
  of a container with `inspectionCostEur` > 0, no inspection noted with the
  transfer, and the via-supplier inspection not yet reaching that cost) and
  'Annuleren'; save stays blocked until a choice. A refused link never locks
  the choice: when the sheet wrote nothing (`paymentWritten` unset) the
  pending state clears and the error does not say 'Betaling bewaard'; after
  a write the retry keeps the saved payment, and the options, Annuleren and
  ✕ stay usable. The inspection noted with the goods of
  the same day (`transferCompanions`, unlinked SEPARATE payments) joins a
  line that makes both (`withPaymentIds`, the inspection keeps its amount):
  never a second inspection. 'Wat verandert' (`linkChange`: Bedrag, Betaald
  op, Koers, Inspectie via leverancier, Bewijs; Betaling nu → Na koppelen)
  shows before every single-line link, also in Kosten & bank › Bestaande
  betaling (one payment, or goods + its inspection, go through `bank-part`
  there too; several others keep /links). After a link the server's
  `notice` (else `linkNotice`) shows as a closable banner on Betalingen
  (`paymentNotice`, per order) and as the toast in Kosten & bank. A retry
  after a lost answer recognises transactions already on the payment
  (`pendingAlreadyLinked`) and clears the pick. The payment sheet has one
  'Betaalbewijs' list: the transactions first (with 'Deze transactie draagt
  ook: Inspectie € 300,00 (via leverancier)' when the line carries more of
  the container; no 'Inspectie afsplitsen' then), the files, 'Bestand
  toevoegen', the count of what it lists (`fileRoom` = listed proofs + the
  payment's free places); an older invoice file on the payment is listed
  under Factuur with open and ✕. One word for adding a transaction:
  'Transactie toevoegen' (on a payment fully on the bank too, see round 3).
  Invoices: `invoiceCoverage` words 'Geldt voor alle betalingen van
  Leverancier (n)' or 'Geldt voor n van m betalingen' with 'Toewijzen aan
  alle betalingen' (desk row and ⋯, phone payee sheet; `POST
  …/invoices/{id}/assign-all`, one call); editing a payment of a payee with
  two invoices and none of its own starts on the main one; an invoice made
  in the payment sheet is one multipart call with its file and
  `assignAll` ('Voor alle deelbetalingen', on by default, a switch only
  when the payee has another invoice, else the 'Geldt voor alle betalingen'
  note); a number the payee already has is refused before any call with
  'Kies CI-…' (the typed file follows to that invoice), and a retry reuses
  an invoice by number only when this sheet sent it (`invoiceAttempt`).
  'Bestand bij de factuur' sends a file to an invoice without one
  (`…/invoices/{id}/document`), never to the payment: to the invoice the
  sheet showed (`invoiceFileFor`; an inspection via the supplier resolves to
  the supplier's invoice), kept in the sheet when there is none. One date rule for a
  payment in parts: its newest transfer's day with 'eerste dd/mm' (ledger,
  sheet, phone rows, Kosten & bank tree). No average over different
  products (`nacalcUnitMix`; the server's `totals.containerAverage` wins,
  else one product only, like ReconciliationUnits.containerAverage): the summary
  card, the desk strip and the phone hero show 'n producten · € min – € max'
  per stuk (per display when every line is a display of one size) with the products
  by value (round 3 removed every remaining average, see below).
- Round 3 of the payments round (Emre's screen check of round 2,
  2026-10-15). No mixed average anywhere ('klopt niet' with several
  products): where a container holds different products every per-unit
  figure is their range and the products themselves, never 'gem.'. The
  order header, the desk Kosten chain and the confirm sheet read
  `landedUnit`/`landedUnitText` (costing lines, a display at its piece price:
  '2 producten · € 2,60 – € 8,87 per stuk'; one display product '€ 30,96 per
  display · € 2,58 per stuk'); the Nacalculatie strip and phone hero say
  '7.976 st bruikbaar · …' (`mixQuantity`) and 'incl. Enrosed kost € a – € b'
  (`mixPricingRange`), the Kostbasis the same range, the product table's
  total row the range, the receipt line per product (`mixReceiptLine`); in
  Analyses › Inkoop the container table and the Kostprijs block show the
  range too. Only one product keeps its figure (no family rule). The
  Betalingen table keeps every column on a floor (amounts 84 px for a bold
  total, Status the longest pill word) and lets Status take what is left,
  so a pill never breaks inside a word at 1440 or 1100. 'Transactie
  toevoegen' on a payment whose every transfer is hard-linked
  (`transferAddable`; sheet beside 'Bestand toevoegen' and the ⋯ menu,
  desk and phone): one picked line (`growLinkPlan`), previewed as 'De
  betaling wordt € 12.500,00 (was € 12.000,00); de termijn komt € 500,00
  boven de afspraak' (`growPreview` with `payingTermStanding`), sent as
  bank-part with 'ADJUST' (the server's addTransfer). 'Bedrag aanpassen'
  says its consequence on the choice (`adjustConsequence`, sheet and Kosten
  & bank); the sheet's question has no Annuleren of its own (Kosten & bank:
  'Niet koppelen'). A lost answer is told in its number and with what
  changed (`alreadyLinkedText`: 'Transactie al gekoppeld · bedrag nu … (was
  …)'). A saved payment whose words and money did not change is not written
  (`storedUnchanged`): a proof file alone only uploads, 'Bewijs toegevoegd'.
  On the bank the proof head says 'Bewijs: transactie ✓' with 'bestanden
  (optioneel) n/m'; a linked USD/CNY payment shows 'Koers 0,8704 (bank)'
  instead of the order-rate hint; payment amounts show as '4.320,00'
  (`amountInputText`). Factuur of uitgave lists the container's payments of
  the payee not on the bank yet first ('Bestaande betaling · € 12.000,00
  (30%)', 'Deel koppelen' when larger; `localOpenPayments`) above 'Nieuwe
  betaling'. The proof todo says 'Koppel de banktransactie'.
- Round 4 (2026-10-15). Analyses › Inkoop speaks in each product's unit
  (`reconciliationUnit`, `reconciliationLineUnit`): column 'Per eenheid',
  a display product '€ 30,96 per display' with '€ 2,58 per stuk' and '400
  bestelde displays' under it, the Kostprijs block 'Verwachte externe kost per
  display' and 'Per display incl. opslag' with their piece prices, Per product
  per display or per stuk; several products keep their range. Betalingen with
  a Verschil column: gaps 4 px, the name 138 px and Status 104 px (a whole
  'Koersverschil' pill) from a 782 px main column, 112 px just below it.
  Koersverschil: a USD/CNY payment on its bank transaction takes the bank's
  euro; when the supplier's goods are agreed in that currency (every order
  line naming it, `ledgerFxRate`) and every term money was booked on or
  netted with was paid exactly its foreign amount (within 0.01 of that
  currency plus the Afspraak's euro cent; `paidAsAgreed`), the euro
  overpayment is 'Koersverschil € 44,80 (bank)': term pill, payee status
  (kind FX), the Verschil cells ('koersverschil (bank)'), the strip note,
  a neutral line in Te doen, never a 'nakijken' to-do; `reviewEur` leaves
  it out and the Nacalculatie stays Voorlopig (not Na te kijken) for it.
  A real over- or underpayment in the foreign currency, or a term only
  covered by netting, keeps the old words; the netting is untouched (the
  server nets a surplus into an unpaid later term, which then reads
  'verrekend').
- Verdelen over containers (Emre, 2026-10-16: one transfer paid the 30 %
  of three containers). The larger-transaction question starts with
  'Verdelen over containers' ('Deze transactie betaalde ook andere
  containers'; a USD/CNY payment far below its line gets it as a link under
  the warning), before 'Bedrag aanpassen naar …' and 'Rest als inspectie
  via leverancier'; never for Andere kosten, a credit offset or 'Transactie
  toevoegen'. The share block lists this container (`containerName`, its
  part) and each other one on its open payment ('Bestaand: € x': linked and
  followed, carved when smaller, grown when larger) or a new payment on a
  term ('Nieuw: <term>'), with 'Container toevoegen…', 'Volgens afspraak' /
  'Gelijk verdelen' (`splitCents`, to the cent; a typed amount makes it
  manual), what each part does (`shareEffect`) and 'Samen € x van € y ✓';
  'Verdelen en koppelen' waits for the two-cent match and sends one POST
  `/bank-statements/{id}/purchase-share` (`shareBody`: this payment first,
  with the euro the sheet saw), toast 'Verdeeld over 3 containers: …'. The
  editor proposes the same supplier's open payments on this term noted
  within a week (`proposeShare`). A new payment's 'Deze transactie dekt ook
  andere containers' starts a container on its open payment and then saves
  through purchase-share too, so no container gets a second payment;
  without open payments the old `/purchase-payment` call stays.
  Betaalbewijs names the other containers' parts ('Deze transactie draagt
  ook: …', `lineShares` from GET `/purchase-payments`). Pure, node-tested:
  `purchase-payment-share.ts`, `purchase-also-containers.ts`. An older
  server (404/405): 'Verdelen over containers kan zodra de server
  bijgewerkt is.'
- No 'Ook als bankbeweging noteren' (2026-10-16): a picked transaction is
  the bank's movement, so the purchase payment sheet, the pay sheet and the
  cost form note no manual bank line and bind no account. A manual movement
  is Kosten & bank's 'Bankbeweging noteren', which still starts on the
  remembered account (`pay-to-bank-preference.ts`; its stored `on` is
  ignored).
- One payment sheet per screen: the desk's in `purchase-desk.ts` and the
  phone's at host level of `purchase-editor.ts` (opened from the Betalingen
  tab). Both bind the same inputs and outputs (orderName, orderNumber,
  lineShares, alsoState, alsoLoad with the payee); a new binding goes on
  both lines (`purchase-phone-templates.test.mts` checks them).
- Wording (owner, 2026-09-26): the planned payee amount is 'Afspraak'
  everywhere in Inkoop and Analyses › Inkoop — never begroot, begroting,
  budget or raming (afspraak/afgesproken in sub lines, 'Afspraak extern' in
  the bridge, 'Verschil met afspraak' in the summary card; a concept's
  headline is 'Verwachte eindkost' with the 'Nog niet besteld' pill). A payee
  paid without an agreement is 'Betaald zonder afspraak' (warn), so it never
  reads like Bijkomende kosten, which are 'zonder afspraak' by design; such a
  payee never shows 'afspraak € 0,00'. The basis of a payee says Afspraak
  too ('Afspraak inspectie € 300,00 · via leverancier', on Betalingen
  'Afspraak € 300,00' with 'via leverancier' on its own line; 'Afspraak:
  vracht, lokale kosten en invoerrechten'); the composition rows are 'Opbouw
  uit Kosten'. Never 'Raming'. Code identifiers (`begrootEur`,
  `UNBUDGETED`, `BUDGET`) keep their names.

- Koppelen en splitsen op de inkooporder (Emre, 2026-11-04: "betalingen
  kunnen koppelen en splitsen ook op inkoop order, niet persee altijd via
  bank en kosten"; "als ik 1 vd 2 transactie verwijder popup … alles
  dekoppelen").
  - 'Transactie koppelen' (desk bar button, phone '+' menu "Toevoegen", the
    phone 'Op de bank' group; the read view hands it to the editor with
    `?section=link`, which returns to `?section=ledger` like a payment):
    `app-purchase-bank-link-sheet` = the shared picker (`fixed`, `note`)
    then Kosten & bank's own split (`ContainerSplit`) with a `source`
    (`SplitSource` in container-split.ts; FinanceState is the default
    source and has exactly those members). This container starts ticked on
    the open payment or term of the line's amount, else (a counterparty
    that is not the supplier) its Douane & transport. Booked through the
    same calls (POST …/purchase-payment; …/purchase-share once an open
    payment is a part). '+ Deel' with a rest of at most € 100 starts as
    Transactiekosten of that rest (both places).
  - 'Op de bank' (desk table `.pw-banktx` above Alle betalingen, phone
    group above it): per bank transaction that paid this container, who got
    what (a pill per part in the payee tones, other containers in grey from
    GET /purchase-payments, 'elders € x' for what neither explains), ⋯ /
    sheet with 'Openen in Kosten & bank' and 'Losmaken…'. Pure:
    purchase-bank-transactions.ts.
  - Losmaken everywhere (payment sheet, Op de bank, Kosten & bank 'Koppeling
    losmaken'; not 'Splitsing aanpassen', which keeps the payments to link
    them again): `BankUnlink.run` (finance/bank-unlink.ts) reads GET
    …/unlink-plan, asks one question naming every part and what happens to
    it (a part of a payment in parts leaves it or goes back into its open
    part, Transactiekosten and a Bankkosten/Koersverschil difference cost
    go, the rest stays noted), 'Bedrag houden' when a part would leave its
    payment, then POST …/unlink with the plan's `expected`. A server without
    the plan (404/405) keeps the old question and DELETE …/links. The
    native host shows the same question as plain text.
  - The payment sheet shows Betaalbron only for transfers not on the bank
    (a linked one was always 'Eigen bankrekening', locked, once per
    transfer) and its summary line reads the whole payment in parts.

## Screens and their scenarios

### Dashboard (home, `features/dashboard/`)
- `/dashboard` is a shell (`dashboard-home.ts`): `app-home-desk` from 680 px
  (DesktopViewport), else `app-home-phone`; `/dashboard/agenda` and
  `/dashboard/open` (Open punten) are pushed phone pages. Every home route
  calls `enterHome()`: the day is checked every 60 s and on window focus, a
  new day loads again, and each call older than its own maximum age is
  fetched again (`home-refresh.ts`: 20 s for sales, purchases, costs,
  incoming payments, partner financing, planner and bell; 5 min for
  products, website products, suppliers, website visits and customers;
  a call whose last attempt failed is always fetched again - `noteAnswer`
  drops its stamp; partner financing also on a new CashData round;
  Opnieuw/Vernieuwen fetch all).
- **`HomeData`** (root, `home-data.ts`) loads and derives everything once:
  sales, purchases, products, families, suppliers, website (7 d), costs,
  incoming payments, partner financing, customers, planner and the bell;
  each source fails on its own (`stateOf`/`combined`: loading, ready,
  failed - the last good data stays). With the sales come the TICA days
  (`ticaDays`/`ticaState`) and with the products the stock per location
  (`stockLevels`), outside the HomeSource set (design/analyses2 D-H1, D-H2):
  Resultaat dit jaar is `withTicaResult(resultAnalysis(…))` as Analyses
  ("—" on result and margin without TICA) and Bekende voorraadkost counts
  every location (`withAllLocations`; warehouse only when the levels
  failed); a failure is named in the status (tests/home-analyses-parity). It shares the root `CashData` with
  Analyses and builds the 6-month forecast with `cashOptionsOf(
  DEFAULT_CASH_LOCATION, …)` at idle (the same lowest point as Analyses),
  the Kas headline (`home-cash.ts`), the Vooruitblik, the ranked tasks and
  the agenda model. Actions: `klaar`, `morgen`, `later`, `makeTask`.
- **What counts as important**: `home-priority.ts` (pure, node-tested) ranks
  every source into Nu / Vandaag / Ook nog; ALL thresholds sit in its §4.1
  block. At most 7 Nu + Vandaag rows; one "Klanten wachten · n" row with the
  bell's count (the server feed is the one customer-waiting set, incl.
  "opnieuw versturen"). Later is per browser (`home-later.ts`,
  `enrosed.home.later.v1`). "Taak van maken" puts `[home:<key>#<hash>]` on
  the task note's last line; shown notes strip it (`visibleNote`).
  `home-sources.ts` adapts the API data (containerPayables,
  partnerFinancingAnalysis, `overdueInvoiceRows` - the same list as Verkoop
  "Te laat" -, financeAttention's sentences and targets, the forecast's
  BASE items) and names every container through `containerName()`, also in
  the forecast's money titles (`containerTitleOf`: the forecast itself says
  the PO number).
- **Agenda**: `agenda-days.ts` (UTC day math, no DST double days) and
  `agenda-entries.ts` (entries per day, markers, Komend from tomorrow, pin
  countdown, Daarna). The planner sheets stay in `planner-cards.ts`
  (`section` 'all' | 'tasks' | 'none'). A dated list (Komend under the desk
  Maand's day, the home strip, the phone Dag of an empty day) gets `[month]`,
  the month it sits beside (the grid's; this month for the strip): a day
  outside it shows its month under it, "di 1" over "dec" (`agendaDay`), in
  the day column's own width.
- When not every source answered and nothing is open, Te doen reads 'Nog
  niet alles nagekeken' with 'Niet geladen: …' and Opnieuw (it wraps at
  360, never cut). The desk ends with 'Meer cijfers' and 'Alle analyses ›'
  (/analyses/overview) over the second grid, like the phone's Meer cijfers.
- **Figure blocks** (`widgets/home-*.ts`, variant 'desk' | 'phone', fixed
  order, no edit mode): Kas, Verkoop, Inkoop & containers, Resultaat,
  Ontvangen, Voorraad, Partners, Website, (Search Console), Markt. One tap
  target each; a failed source reads "— · Opnieuw", never 0. Styles live in
  the partials `styles/home-*.scss` (plain global rules, no component
  styles), but they load with the home routes, not from styles.scss:
  `home-styles.ts` has one unencapsulated carrier per partial, and
  /dashboard, its Agenda and Open punten render `<app-home-styles hidden />`
  as their first child (rules before the page's component styles, as in
  styles.css). That keeps ~39 kB out of the 1 MB initial budget, which the
  foundation left at 999.9 kB; never load them from styles.scss again.
- `home-figures.ts` (pure): month windows that follow the day, Δ%, bars,
  next container events, the desk briefing, greeting, week number, the
  Markt quote (own forwarder routes only, never an index in points).
- **Redesign round (2026-10-17, `redesign/home` design + critique)**:
  - *Loading.* The first load applies each source as it answers: `loading`
    ends once Te doen's own sources (verkoop, inkoop, kosten, inkomende
    betalingen, partnerfinanciering, klanten), the planner and the bell
    answered; `refreshing` and `loadedAt` ("Alles bijgewerkt om") wait for
    all, `settled` too. A later load still swaps everything in at once.
    Every Te doen surface (desk card and pill, brief, phone section and
    count, Open punten, Alle) waits for `HomeData.tasksReady` - the task
    sources, a Kas past computing and the catalog count (families, else the
    products fallback: the Ook nog "Websiteproducten aanvullen" row), or
    1.5 s (`tasksReveal`) - so the list shows once instead of growing per
    source.
  - *Schedules gate.* `forecastSources` (bank, Vooruitblik) is there once the
    forecast's own calls answered; the forecast itself is built only when
    `forecastGate` opens: this CashData round's advance schedules answered
    (`schedulesDone`), or partner financing failed, or 4 s passed. Without
    the schedules the undated advances are missing and the lowest point is
    wrong for half a second. Known limit: when Analyses already claimed the
    round, `loadSchedules` returns at once and the gate opens early;
    `cash-sources.ts` stays untouched. While it computes, the Kas shows
    `forecastStartEur` (cash-forecast-input: the forecast's own start, the
    accounts counting in cash), never the Vooruitblik's `bankEur` (all
    accounts), so "Op de bank" never jumps when the forecast lands.
  - *Agenda money.* The open-credit row and the advances without a due day
    (EXPECTED, not overdue) leave the calendar - the forecast parks them on
    today; their sum is `agendaModel.undated` ({count, eur}, incl. btw, per
    schedule row - not the Te doen row's per-container count). Money titles
    are the container name with the term apart (`containerParts` →
    `AgendaEntry.term`); parties short.
  - *Words.* `shortCompany` (home-figures): cut at the comma, drop legal
    words, cut at the generic tail, keep ≥ 2 words, never touch ≤ 2 words;
    the full name stays in title/aria. Ook nog: verb = action, chip = reason
    (Koppelen/laatste 3 mnd, Boeken/staat klaar, Afhandelen/tegoed,
    Bevestigen/dit jaar, Nakijken/opmerking, Afrekenen/ontvangen,
    Aanvullen/website); login Goedkeuren; krap keeps Bekijken. Klanten
    wachten names "de oudste: {klant}" first, before the kinds (the line
    ellipsizes). The brief: "… en zakt op ma 4
    januari onder nul." / "De bank staat nu onder nul." (`belowZeroFrom`),
    the Kas "· nog 1 periode" (`tightCount`). Toevoegen preselects the next
    workday from 18:00 and at the weekend (`defaultTaskDay`).
  - *Wait.* `shared/customer-wait.ts` is the one wait rule the bell reads
    ("< 1 u", "17 u", "1 werkdag", "27 werkdagen"; "vandaag 14:02",
    "gisteren", "di 13 okt"); home-priority keeps a copy (node-tested, no
    runtime imports) held equal by `tests/customer-wait.test.mts`. The bell
    sheet: summary + Vernieuwen (`waitingSummary`: the item count, the
    badge's number, and the customers when that is not one each - "6
    meldingen van 4 klanten · de oudste 3 werkdagen"), no foot, oldest first, one button per row
    with the ✕ beside it, ios variant with inset groups on the phone.
  - *Desk page.* `app-page-header` "Dashboard" + "vrijdag 16 oktober · week
    42", the status pill (nowrap, its words give way, Opnieuw stays), one
    "Nieuw" button, the toolbar bell; the brief starts with the greeting
    (none before 06:00). From 1280 px (`HomeWide`, one matchMedia for the
    page and its Agenda card) both columns end on one line: Inkoop takes the
    rest on the left; Kas, Verkoop and Resultaat share it on the right, each
    with its figure row at its foot. On a short day Te doen shows the first
    `min(Ook nog, 6 − shown)` Ook nog rows (the normal row, never counted in
    the pill or the cap); the footer counts what is still hidden and "{m}
    voor vandaag". Never ship the stretch rule without that preview (it
    keeps every band ≤ 70 px; measured ≤ 38 px). 900-1279: Kas over two rows
    beside Verkoop and Resultaat; 680-899 one column. Meer cijfers rows do
    not stretch; Search Console spans two columns, Markt is one strip.
  - *Figure blocks.* No dark card: a negative value is red (`.is-neg`). The
    small blocks are value + `.home-w__kv` rows (labels wrap, values never);
    the phone has shorter labels with the long ones in title; "Zonder kost"
    and "Afrekeningen nog te maken" only when they count. Inkoop shows the
    supplier short (phone: name, then supplier and "aankomst …", or
    "verwacht …" once that day has passed).
    The phone hero names the reading age. Figures that land with the
    forecast fade in once (`.mo-fade`).
  - *Desk agenda.* From 1280 px (`HomeWide`) day columns: today and every
    busy day 1fr, an empty day .55fr, min-height 132 px. Below it rows: a
    busy day (and today) each, consecutive empty days merged (`dayRuns`,
    agenda-days.ts: "20–22 di–do · Niets gepland", weekend-only "Vrij",
    "31 okt – 5 nov" across a month), "Agenda laden…" until the planner
    answered; the legend opens the foot line there so "+ Afspraak" stays on
    line one. A money chip: name / amount · term (two lines at most) /
    party. Daarna ends with "zonder datum · n voorschotten · + €" (→
    Kasprognose). Taken hides "+ Afspraak" and the card's own "Taken"
    heading. The view roots fade in (`.mo-fade`), never the planner host.
  - *Phone.* Task titles take two lines (`ios-cell__title--2`), the context
    one; the footer cell says "n andere open punten" with "{m} voor vandaag"
    (`othersOf`, as on the desk). The Agenda card's rows open like Agenda ›
    Dag (`[interactive]` with the page's planner cards, raised above the
    card link); on a one-day list only appointments show a time or "dag".
    The Agenda page shows "Naar vandaag" only off today, its month heading
    for screen readers only, and Komend ends with "Zonder datum · n
    voorschotten · + €" (→ Kasprognose). The tab bar keeps the kit's room
    beside the '+' (no home-only gap).
  - *Hidden host bell.* The home pages keep an `app-notification-bell
    class="home-bell-host"` for the Klanten wachten sheet; its button is
    hidden with `.home-bell-host > .bell { display: none !important }` (the
    bell's own component rule would otherwise show it).
- The full market page is Analyses › Markt (`/analyses/market`,
  `analyses/market-analysis.ts`): ECB exchange rates (EUR↔USD, EUR↔CNY; tap
  flips the pair) with a half-year sparkline, month tick labels showing the
  rate at each month start, and a plain-language hint about EXW buying power
  (freight is USD too); the container freight log per route
  (Ningbo/Guangzhou/Shenzhen manual forwarder quotes with dated history
  sheets and backfill, Shanghai fed weekly by the backend's Drewry scrape).

### Sales editor (the heart)
- Card sections: status/history (newest first, latest event on the bar),
  Order (customer, country, incoterm, payment terms pick-list with "Van
  de klant" default and "Anders…"), lines (picker prefills one order step - see "Verkocht
  per" under Products; a typed quantity is
  re-priced without saving 5 s after the last digit, or at once on blur/Enter (`flushPreview`) -
  never between two digits, because the server's rounded quantity is what the field shows;
  meanwhile the amounts fade (`figuresWaiting`); every other edit re-prices after 250 ms;
  per-line delivery week via week-field), totals (journey layout, freight
  "aanpassen" inline panel: TE_BEPALEN or own amount), revision handling
  with two-line buttons (Wijzigen/Overnemen explain themselves, Afwijzen
  quiet), floating action bar with total · pallets · margin (intern).
- **Pallets**: Transport & levering (`app-shipping-planner`, see "Pallet
  planner (2026-11-04)"): Automatisch is the server's count and layout
  (mixed on a concept), Zelf indelen a hand layout that starts from it and
  that the freight then counts; never required for sending.
- PDF sheet: quote PDF in any of 8 languages, plus **Pakbon** (packing
  slip, grouped per pallet when laid out). The pakbon sheet offers
  Ontwerp Klassiek (v1, default) or Nieuw · v2 (2026-11-19, `design=v2`);
  the choice is remembered per browser (`enrosed.packingSlip.design`).
- A line on the customer's own price wears a quiet K beside its price (round
  3b): see "Klantprijs op offertes en facturen".
- **Save queue**: every mutation goes through `enqueue(make)` - a strict
  promise chain applying each change to the freshest order. Two quick
  taps used to race and resurrect stale state (pallets came back
  shuffled). Same pattern in the purchase editor. Never bypass it.

### Creditnota's (2026-09-25)
A third `DocumentType` CREDITNOTA reduces an invoice's claim: lines and
amounts stay positive, the sign lives in the type (`creditedInvoiceId`,
`creditReason`, `goodsReturnedAt` on the order;
`creditNotes[]`/`creditedEur` on invoices, `creditedInvoiceNumber/Status` on
credit notes; a credit note's `paymentSummary.invoiceTotalEur` is negative
and `creditEur` is the open tegoed). The pure, node-tested module
`features/sales/sales-credit-note.ts` is the one place for the rules:
`isCreditNote` / `isClaimDocument` (an invoice or a credit note is a money
document — a `docType === 'FACTUUR'` check that means 'money' uses it, one
that means 'the positive invoice' stays), `canCreateCreditNote`,
`creditNoteJourney` (Concept → Uitgereikt[· verstuurd] → Verrekend /
Terugbetaald / Afgehandeld, 'Geannuleerd' stop), `creditNoteSettlement`
(tegoed = |invoiceTotalEur|, verrekend = rows with `offsetPaymentId`,
terugbetaald = the other negative rows, open = server `creditEur`),
`creditNoteNextStep` (issue → apply when the credited invoice still has an
open amount → refund → done), `creditDraftTotals` (client preview only, cent
rounding; the server prices at CONTAINER_COST), `creditRequestFrom`,
`creditNoteStatusLabel` ('Tegoed open' outranks the mail state) and
`signedClaim`. `quote-status.statusOf` repeats the pill rules inline (it may
only import types) and reads 'Gecrediteerd' on a fully credited invoice;
`sales-invoice-journey.ts` is untouched — the desk and the phone view switch
to `creditNoteJourney` themselves. Sheets: `app-sales-credit-note-sheet`
(lead seam; invoice mode `[invoiceId]`, partner mode `[purchaseOrderId]` →
`partnerCreditProposal` picks `suggestedAdvanceInvoiceId`, reason fixed
PARTNER_SHORTFALL, one prefilled amount; desk `[wide]`, phone
`variant="ios"`; it navigates to the new document itself and emits
`created`) and `app-sales-offset-sheet` ('Verrekenen': the customer's open
issued invoices, original first; a partner credit note lists the container's
open documents; `applyCredit` then `(changed)` → the host adopts the credit
note and reloads history). `SalesReceipts` renders 'Tegoed & afhandeling'
for credit notes (`credit()`, `settlement()`, `original` = the credited
invoice fetched on every view so 'Verrekenen met F-… · € X' knows its cap;
`(applyRequested)` → the host opens the offset sheet; `[refundRequest]`
opens the REFUND sheet; 'Intrekken' on an offset row calls `deletePayment`,
the server voids the pair); the receipt-bank-account harness rule stands:
new construction-time members go in its `names[]`, new imports in its
globals. `SalesEditor` (desk and phone editor) owns the credit state:
`isCreditNoteDoc` / `isClaimDoc`, `creditOriginal` + `creditProposal` loaded
from `adopt()` via `loadCreditContext` (listed in the split-editor harness),
`creditLineCap`/`creditLineHint` (invoiced − credited on the other live
notes, this concept's saved quantity added back; price ≤ invoiced net unit;
no carton snap for credit notes), `openCreditSheet`, `issueCreditNote`
(confirm, no mail), `cancelCreditNote` (issued, no money history, no return;
`cancelQuote(id, '', false)`), `openReturnSheet`/`confirmReturnGoods`
(STANDARD, product lines, original shipped, once),
`openOffset`/`offsetApplied`; `canCancel` and the product picker exclude
credit notes, `canDelete` is false while an invoice has live credit notes.
`SalesView` duplicates the same for the phone read view (hero bar
'Annuleren'/'Beheren' only while concept, next-step card, Meer acties). The
Verkoop list buckets `docType !== 'OFFERTE'` under Facturen with
`docs=all|f|cn` (desk: the Facturen / Creditnota's chips in the subbar; phone:
the Facturen section of the Filters sheet), credit rows
('− € x', tegoed line, 'Tegoed af te handelen'), 'Alleen nog te ontvangen'
keeps invoices with remainingEur > 0 and credit notes with creditEur > 0,
`todo()` skips credit notes and fully credited invoices; `sales-list-groups`
subtracts credit totals inside a container group. `sales-list-swipe` (unused
concept only) and `sales-reopen` (also false with live credit notes or
`goodsReturnedAt`) treat credit notes like invoices; `sales-pdf-sheet` takes
`[creditNote]` ('Creditnota instellen', no packing slip). Partner
containers: `purchase-partner-payments` loads `partnerCreditProposal` next
to the financing and shows the 'Tekort na ontvangst' card (received ∧ no
settlement ∧ overFinancingEur > 0 → 'Creditnota maken op {advance}' emits
the lead's `creditNote` output; a concept advance credit note reads 'in
concept · open ›'; not received / settlement exists → the two hints); its
documents list and Betaalhistorie know credit notes and 'verrekend'. Kosten
& bank: `incoming-money` (`isOffsetRow`; `incomingMoneyTotals` leaves offset
pairs out of every cash sum and reports `offsetEur` once per pair;
`receivableTotals` adds `creditEur`/`creditNoteCount`, `invoiceReceivable`
handles credit notes without a summary), `FinanceState.receivables` rows of
kind 'credit' (remainingEur 0, `creditEur`, credited number), Te ontvangen
chips/strip/headline 'Tegoeden − € X' (`kind=credit`), Ontvangen
'Verrekening · CN ↔ F' rows with `dir=offset` and the 'Verrekend' figure,
the Overzicht tile subline, `cashOutlook(…, openCreditEur)` and the
'open-credits' attention row; `bank-movement-panel` offers credit notes for
OUTGOING lines only and never matches offset rows (no new imports: harness).
Analyses: issued credit notes come off Gefactureerd ('waarvan gecrediteerd −
€ X'), the monthly trend and the top lists (signed), `documentAccounting`
also covers issued credit notes (server accounting: standard credits
negative, advance credits zero, settlement credits revenue only),
outstanding/overdue stay FACTUUR-only, attention says 'Tegoed af te
handelen' and never 'Betaling open' for a credit note; dashboard, settings
('Nummering creditnota's', one CN series) and the trash (`CREDIT_NOTE` →
'Creditnota') follow. Every credit style lives in
`src/styles/sales-credit-note.scss` (`cn-*`, `receipts--credit`, `credit-*`,
`so-credit*`, `partner-shortage`, `fin-credit-row`, `fin-offset-row`); the
desk and editor style arrays did not grow.

### Container name in Verkoop (sales round 2026-09-30, G1)
One rule for naming a container everywhere in Verkoop: the purchase order's
alias ('Herkenbare naam') trimmed, else its number, else 'Inkoop #id'. The
pure, node-tested `features/purchasing/container-name.ts` holds it:
`containerName(po, fallbackId)`, `containerNumberHint(name, number)` (the PO
number as title/small print only when it differs), `containerPhrase(name)`
('container PO-…', but 'container/2026/002' as it is: never the word twice),
`linkedPurchaseOrderId(order)` (source ?? partner, like the backend) and
`salesContainerName/Number(view, livePo?)` (loaded PO first, then the
server's `partnerContainerName`/`partnerContainerNumber` on SalesOrderView,
then the advance cargo snapshot, then 'Inkoop #id'). The server also sends
`containerName` on the credit-note proposal's container and on the partner
credit proposal; every field is optional so an older backend still works.
Used by: the Verkoop list group header (`purchaseOrderName`, PO number as
title) and search (name and number, regular container sales too), the
container menu, the advance contents link, `SalesEditor.containerLabel` /
`containerNumber` (desk tag '<naam> · Partner 50 %', partner-section links,
'Reguliere verkoop uit <naam>', the advance-invoices subtitle) and
`partnerReference` (auction sheet 'voor <containerPhrase>'; the purchase
screens pass `containerName(order)` too), the phone view hero ('· <naam>' or
'· uit <naam>' linking to the container) and the credit-note sheet (proposal
name; no invented `PO-<id>`). Inkoop keeps its own alias || number display.
Stored lines and notes of issued documents are never rewritten.

### Partner advance plan: re-split the rest (sales round 2026-09-30, G2)
A term is FIXED only when its invoice is no longer a concept, has payment
history or a live credit note (2026-10-01: an issued-then-reopened concept is
NOT fixed; Verhoeven BV's container/2026/009). The server alone decides:
`invoiceFixed` on PartnerAdvanceScheduleRow, `invoiceReopened` for a concept
issued before; `scheduleRowFixed(row)` falls back to 'has an invoiceId' for an
older backend, and no screen keeps its own 'was issued' or 'has a number'
rule. Only fixed terms are `locked` in `scheduleDraft`; a term with a
concept (`conceptNumber`, `conceptReopened`) is editable (label, amount, due
date: the server revises that concept in place, same number) but never
removable. Wording: `scheduleConceptNote(row, withNumber?)` ('Concept {nr} ·
heropend · volgt de nieuwe verdeling', 'nog niet uitgegeven' only when the
server says it never was, '· staat vast (betaalhistoriek of creditnota)'),
`scheduleDraftStatus(row)` for the editor heads, `thirdsResplitAvailable`
for the one-click '1/3 · 1/3 · 1/3' (€ 54.435,82: 18.145,27 fixed + 18.145,28
+ 18.145,27). The sales 'Voorschotfacturen' block (desk/editor/view) uses the
same note, reloads on a status change and links 'Termijnen aanpassen' to
`/purchasing/{id}?section=payments&terms=edit`, which opens the editor once
and then drops `terms` from the URL (replaceUrl). On the purchase order the
'Alle offertes & facturen' list takes a concept's note from the plan card
(viewChild), else just 'Concept'; the partner panel shows no extra suffix.
Deleting a reopened term stays refused by the server (409 "... het nummer
blijft bestaan. Pas de verdeling aan via Termijnen aanpassen ...").
Pure helpers in partner-advance-schedule-state.ts: `resplitRemainder(rows,
agreed, outside, parts, labels?)` keeps fixed terms (id, amount), splits the
rest into `parts` AMOUNT terms in cents (last takes the residual cent),
reuses the open terms' ids/labels/due dates in order, never drops a concept
term and replaces share-like labels ('2/3 na productie') with the given ones
or strips the share; `scheduleRemainder` gives fixed / re-split / left;
`remainderRequest` requires Σ = agreed ('Verdeel het resterende voorschot
volledig: nog € X te verdelen.'). `app-partner-advance-schedule`: header
'Termijnen aanpassen'; with a fixed term (or a reservation outside the plan)
the presets become 'Resterend bedrag opnieuw verdelen' (Rest in 2 / 3
termijnen, + Eigen termijn, and '1/3 · 1/3 · 1/3' when exactly one fixed term
is a third), rows read 'Gefactureerd · staat vast' / 'Nog te factureren'
('· concept … · volgt de nieuwe verdeling'), the intro names the fixed terms,
the total line reads '€ A gefactureerd · € B opnieuw verdeeld · € C nog te
verdelen', save 'Nieuwe verdeling bewaren' + toast. `remainderRequest` is used
only when a term is fixed AND the draft adds or changes terms
(`scheduleDraftChanges`, the server's rule too); without a fixed term, or when
only unused terms are dropped (before a settlement), the old ≤ agreed rule
stays. The quote sheet's locked note points to Termijnen aanpassen.

### Partner advance credit note prefilled (sales round 2026-09-30, G3)
The credit-note sheet in advance mode leads with the partner's share after
receipt. `partnerCreditPrefill(partner, advanceId, containerName, vatPct)` in
sales-credit-note.ts → { amountEur, restEur, wantedEur, description, state
ok|pending|none|not-received|settlement }: the server's per-advance
`suggestedCreditEur` wins; an older backend gets wanted = max(0,
overFinancingEur − (pendingCreditEur ?? 0)) capped by the room excl. btw
(maxCreditInclVatEur × 100 / (100 + btw), rounded down). Two meanings sit
side by side on purpose: `overFinancingEur` stays issued-only (the 'Tekort na
ontvangst' card and its concept link rely on it) while the suggestion
subtracts concept credit notes (`pendingCreditEur`/`pendingCreditNumbers`),
so a second sheet never proposes the same shortage twice. Never recompute the
amount from `shortValueEur` (half cents). The server's target advance is the
latest unpaid one that can absorb the credit. Sheet: 'Voorstel: € x excl. btw
terug aan <partner>' (+ incl. btw when btw > 0), the reasoning line
(gefinancierd excl. btw · afgesproken deel na ontvangst (pct van basis) ·
verschil · stuks minder ontvangen), 'Nog € x past niet op deze
voorschotfactuur' for the rest, the pending state 'Er staat al een
conceptcreditnota … maak geen tweede.' with a link (ids from the container's
partner financing documents), the amount field prefilled ('voorstel' tag
while untouched), switching advance re-caps, and the invoice caps as small
print. Description 'Voorschot te veel gefinancierd · <naam> (108 stuks niet
ontvangen)'; damaged pieces stay in the basis and are not counted in it.

### Voorschotfacturen and slotfactuur for regular sales (sales round 2026-09-30, G4)
A regular STANDARD quote (typically a whole container for a French customer)
can be billed in advances: POST `/sales-orders/{quoteId}/advance-invoice`
{ percentage | amountEur, dueDate? } (`SalesApi.createAdvanceInvoice`) makes
a CONCEPT F-series invoice with one line 'Voorschot 30 % · offerte …'; the
existing 'Factuur maken' (`createInvoiceFrom`) becomes the slotfactuur, with a
server-owned negative line 'Voorschotfactuur F-… van dd/mm/jjjj' per issued
advance (VAT on the balance). Purpose stays STANDARD: never add a SalesPurpose
value (`!== 'STANDARD'` means partner in dozens of places). JSON (all optional):
`advanceBilling` { stage ADVANCE|FINAL, quoteId, quoteNumber, percentage,
amountExclEur } on those invoices, `advanceInvoices[]` on the quote (id,
number, status, invoiceDate, percentage, amountExclEur, totalInclVatEur,
paidAt, receivedEur, remainingEur, receipts[{ receivedOn, amountEur }]),
`advanceDeductions[]` on the slotfactuur (frozen, with `paidOn` and receipts).
The pure, node-tested `sales-advance-billing.ts` holds the rules the UI can
know: base = quote total excl. btw, live advances (minus their issued credit
notes), remaining, `advancePreview`
(pct half-up to cents or amount, VAT 0 under a legal mention, the cap message),
`advanceInvoiceBlock` (regular open quote, freight known, not split, not yet
invoiced), `advancePaymentState` ('Betaald op dd/mm/jjjj' from the last
receipt / 'Deels betaald' / 'Open' / 'Gecrediteerd' / concept), `deductionPaidText`,
`finalInvoicePlan` (guard 'Reik eerst voorschotfactuur … uit of verwijder
ze.', without a number 'Reik eerst de conceptvoorschotfactuur uit …',
balance, negative), `invoiceConfirmOptions(view, escapeHtml)` (the one
confirm for desk, phone view and editor: ordinary or 'Slotfactuur maken' with
the deductions; the sales-advance-agreement harness lists it as a global),
`invoiceActionLabel`, `billingKind`/`billingTag` ('Voorschotfactuur · offerte
…', 'Slotfactuur · offerte …') and `isDeductionLine`. Components (styles in
`src/styles/sales-advance-billing.scss`, `adv-*`, so desk/editor style arrays
did not grow): `app-sales-advance-billing` (card on a regular quote once sent,
accepted, from a container or advanced: list with pills, totals, the guard,
'Voorschotfactuur maken…', 'Slotfactuur maken'), `app-sales-advance-invoice-
sheet` (page level; chips 30 % · 50 % · Eigen % · Bedrag, vervaldatum, preview,
'Conceptvoorschotfactuur maken' then opens the new invoice) and
`app-sales-advance-deductions` (on the slotfactuur: desk main flow, phone view
above Totalen, editor step 4). `SalesEditor.extraLineLocked` keeps the
deduction lines read-only (desk table and phone editor; set/remove refuse
them). Advance invoices hide the minimum-order notice. The container's
`app-purchase-sales-links` names 'Voorschotfactuur 30 %' / 'Slotfactuur' with
their status; the Verkoop list and the hero eyebrows use `billingKind`.
Review fixes: a voorschotfactuur is the server's (an update puts its line and
freight back): `SalesEditor.advanceLocked` turns off products, lines (every
extra line is `extraLineLocked`), customer/country, order discount and
shipping (`canEditShipping`), with 'Het bedrag van een voorschotfactuur staat
vast; verwijder dit concept en maak een nieuw voorschot vanuit de offerte'.
It has no goods: `skipsShipping(view)` (sales-payment-state.ts: partner
advance or advanceBilling ADVANCE) replaces `!isAdvance(order)` in every
shipping step (phone next step, desk KPI/action/`invoiceNextStep`, packing
slip, Verkoop todo) and the lifecycle uses `advanceInvoiceJourney`.
`finalInvoicePlan` deducts `amountExclEur − creditedExclEur` per issued
advance (optional field on `advanceInvoices[]`, Σ excl. btw of its issued
credit notes) and skips a fully credited one, as the server does; without the
field (older backend) the amounts read 'vóór creditnota's' (`creditsKnown`).
The card needs `advanceInvoices` to be an array (older backend: no card) and,
once the quote has its slotfactuur (`quoteSettlement`), links it with its
status and shows nothing left to invoice; `advanceInvoiceBlock` names the
slotfactuur before the archive.

### Prospects & outreach (2026-09-28)
- `/prospects` and `/prospects/:id` are staff-only routes under Verkoop;
  the phone menu links to "Prospects & groothandels". The page keeps search,
  status, country and pagination in query parameters, with a responsive
  company list, details, editor and activity timeline.
- `core/api/prospect-api.ts` follows `/api/prospects`. Company state uses
  `DO_NOT_CONTACT` for opt-out. Activity state is separate: drafts, reserved,
  scheduled, sent, received, failed, completed and cancelled remain distinct.
  The Brussels-day email summary counts sent + reserved + scheduled against
  the server limit. The UI records manual actions; it never sends messages.
  Native Gmail scheduling is an external workflow. EMAIL / OUTREACH / RESERVED
  imports call only the reservation endpoint with `occurredAt` as `scheduledFor`,
  holding the future day's capacity before any Gmail action. Re-imported
  reservations are rechecked by the server; closed or changed records surface
  conflicts. The UI explicitly distinguishes these slots from Gmail schedules.
  A verified Gmail schedule
  can be imported as EMAIL / OUTREACH / SCHEDULED: a new externalId reserves
  the specified future date before recording the scheduled state. Existing
  IDs go directly through the idempotent recording endpoint. An import error
  does not cancel anything in Gmail and explicitly asks the user to check it.
- "Importeer contactlog" accepts version-1 JSON with at most 250 prospects,
  2000 activities and 5 MB. It validates before writing, matches exact email
  or Instagram identities, refuses ambiguous matches and never updates
  existing company fields or notes. Recording actual contact can advance
  NEW/QUALIFIED to CONTACTED through the server timeline rule. Stable
  `externalId` values use the server's
  idempotency check; changed duplicate payloads surface a conflict. Connection
  or authorization errors stop the remaining import safely. Re-importing
  the same log can finish a partial import without duplicating its history.
- Pure validation, identity, URL and Brussels-date helpers have focused node
  tests in `tests/prospect-state.test.mts`. Errors use `messageOf`; pending
  edits/imports prevent accidental navigation. No prospect data is public.

### Login-aanvragen and Websitelogin (2026-10-05)
Website visitors ask for a login (form, tick box in the quote request, or a
"new link" request); staff decide here. A logged-in customer sees prices in
the website's bestelscherm even when 'Prijzen tonen op de website' is off.
The ERP never calls `/api/v1/public/account` and never sees a password.
- `core/api/login-request-api.ts` is the whole staff client:
  `/api/login-requests` (list per status, detail, approve, reject) and
  `/api/customer-logins` (per customer, give, new link, withdraw). The
  pending count comes through `SalesApi.loginRequestSummary()` because
  `WorkQueue` injects only that client; it sets `loginRequestCount`,
  `loginIntakeFull` and `loginIntakeFullSources` in a try block of its own,
  so a failing summary never empties the bell feed and the reverse.
- Route `/klantlogins` (`LOGIN_REQUESTS_PATH`), under Verkoop. It must not
  start with `/login`, `/offerte` or `/voorwaarden`: the shell renders those
  bare. Counts sit on the sidebar link, the folded Verkoop group, the Meer
  tab and row, and a dashboard row; login requests are not in the bell feed.
- `features/login-requests`: `LoginRequestsPage` (segments Open / Goedgekeurd
  / Afgewezen on `?status=`, `?open=<id>`, 'Meer laden' per 50, the red
  'lijst is vol' alerts, one wide sheet) on classic global classes, not the
  workspace kit. Every rule is in the pure, node-tested
  `login-request-state.ts`: `defaultChoice` (the customer that already holds
  an INVITED/ACTIVE login for the e-mail wins and is locked; else the
  lowest-id customer with the same e-mail; a VAT-only match is never
  preselected, VAT numbers are public), `needsMismatchConfirm` (a freely
  chosen customer with another e-mail needs a second confirm, sent as
  `confirmEmailMismatch`), `applicantEntries` / `newLinkMarker` (later
  requests for the same e-mail are kept beside the first, up to five),
  `existingAccountAlert`, `newLinkAlert` (a NEW_LINK request ignores the
  body; a withdrawn login cannot get a link there), `linkLine`. Binding a
  login to a customer is a human decision: do not add defaults.
- The sheet's answers belong to the request they were sent for: an approve,
  reject or new link only closes or reloads the sheet when `openId()` is
  still that request, and `open()` clears choice, form and note, so staff
  can close a sheet and open another one while a call is under way. A
  reload of the same sheet goes through `reconcileChoice` (a login given
  meanwhile fixes the choice). The list is always fetched from page 0 up to
  the loaded page and replaced (`mergePages`), never appended by offset: the
  open list shrinks while colleagues decide. `emailMismatch` is on purpose
  not looser than the server (no `trim()`): a missing confirm is a dead end.
  Rejecting takes an optional internal note (`rejectNote`, 500 characters).
- Customer sheet: `app-customer-login-block` (`customer-login-block.ts`,
  block 'Websitelogin', only for a saved customer) loads
  `logins(customerId)` and acts at once, apart from the sheet's Opslaan:
  no login → e-mail input (prefilled from the customer) + 'Login geven en
  link sturen' behind a confirm; INVITED / ACTIVE → 'Nieuwe link sturen' and
  'Login intrekken' (confirm); DISABLED → 'Login opnieuw geven' (the same
  invitation call). Wording per status lives in the pure, node-tested
  `customer-login-state.ts` (`loginRowText`, `loginActions`, `linkToast`,
  `loginBadge`). The login keeps its own e-mail: editing the customer's
  e-mail does not move it.
- Link lifetime is never hardcoded: screens print `linkExpiresAt` /
  `invitation.expiresAt` from the server. A mail failure never undoes the
  approval or the login: the answer has `invitation.sent: false`, the toast
  is an error and `lastLinkError` shows as a warning until a link leaves.
- `tests/work-queue.test.mts` imports the real injectables and only runs
  through the esbuild bundle its header names; in the plain node run it is
  one of the known failing files.

### Klantlogins: who used their website login, when and how long (2026-11-15)
- The Websitelogin block on the customer sheet reads "Laatst ingelogd <date> om
  <time> · N bezoeken in 30 dagen" for an active login (`loginRowText`: the last
  activity, else the last login, else the moment the password was chosen); an active
  login can no longer read "Nog niet ingelogd". "Bezoeken ›" opens the analysis of
  that one login (`/analyses/website?source=ACCOUNTS&login=<id>&days=365`).
- Analyses › Bezoekers has a fourth source, Klantlogins (`?source=ACCOUNTS`,
  `customer-login-analytics.ts`, data `LoginRequestApi.activity`): tiles Ingelogde
  klanten / Bezoeken / Tijd op de site / Bestellingen / Logins, Per dag, Per klant,
  Laatste bezoeken, Link nog niet gebruikt. Every figure opens the one Analyses
  drill-down (`drill-logins.ts`); the drill gained the formats `moment` (an ISO
  instant, Belgian time) and `minutes`. Words live in `login-activity-words.ts`.
- A visit without a length (from before the measuring started) shows "—"; one moment
  of measured use reads "< 1 min". Phone rows leave the device out (the popup has it).

### Btw-regeling per document and service documents (2026-11-26)
Emre: a customer on the fiscal representative sometimes gets a plain
Belgium-to-Netherlands document, a "custom factuur" (free lines only) can be a
service that has nothing to do with goods, and a sent invoice must keep its
regime whatever setting changes afterwards.
- `core/api/sales-vat-choice-api.ts` (`SalesVatChoiceApi`): `get(id)` answers
  `{ route, customerRoute, chosen, options, editable, lockedReason, pinned,
  needsConfirm }`, `save(id, route, confirmed)` answers the repriced
  `SalesOrderView`. Routes FISCAL_REPRESENTATIVE / BELGIUM / SERVICE; the
  server decides the options (fiscal toggle only for a customer on the
  representative, SERVICE only without product lines).
- `app-sales-vat-choice` (`sales-vat-choice.ts`, wording in the pure
  `sales-vat-choice-state.ts`): the "Btw-regeling" segmented control under
  the Klant field on the desk rail and in the phone editor. Shown only when
  there is something to choose (or an issued invoice holds a regime, then
  read-only inside the locked form). Saves at once and hands the view to
  the host (`[save]="saveVatChoice"` on SalesEditor: the control is destroyed
  when its rail tab or phone step is left, the repriced document must still
  land); waits while the document is dirty. A reopened invoice
  (`needsConfirm`) asks "Toch wijzigen" first. A service QUOTE keeps one open
  point: the server sends no quote without product lines by the customer
  link, so it is invoiced ("Factuur maken zonder versturen") or its PDF goes
  out by hand.
- Service documents (`isServiceTreatment`: `vatTreatment` starts with
  `DIENST_`; `isServiceDoc` on SalesEditor and SalesView, `noDelivery` =
  report-backed or service): no Levering tab/step/section, no incoterm, own
  hero tiles (Regels, Soort, Btw, Vervalt), no profit strip, totals without
  goods/freight/handling, "Regels" instead of "Producten", and the editor's
  open points count own lines instead of products.
- `skipsShipping` is also true for any invoice without product lines, and
  `invoiceJourney(..., noGoods)` then reads concept → uitgereikt → betaald.
- `finance/vat-return.ts`: DIENST_VERLEGD goes to grid 44 (credit notes 48),
  DIENST_BUITEN_EU to 47; DIENST_BINNENLAND follows its rate like any
  domestic sale. A received credit note lowers 81–83, and its base also
  stands in 85 (84 when it belongs to 86 or 88) and the VAT that had been
  deducted in 63.

### Klantprijzen on the customer (round 3, 2026-11-06)
One agreed price per customer and product: EUR excl. VAT on the product's
own sales unit (per display when sold per display), like the catalogue
price. A catalogue PDF made for the customer prints it while it is ACTIVE.
Since round 3b (`round3/contract-sales.md`, 2026-11-06) it is also the
default on that customer's quotes and invoices: the server pins it onto a
line when the line is added, and the editor shows it (see "Klantprijs op
offertes en facturen"); the website shows it to that customer's logins
(website repo).
- `core/api/customer-price-api.ts` (`CustomerPriceApi`, the round 3
  contract, shared with the export popup): `list(customerId)` and
  `save(customerId, { source, changes })` on `/api/customers/{id}/prices`
  (a patch: only the listed products change, `priceExclVat: null` removes
  one, the answer is the full list), `history(customerId, productId?)`,
  `exports(customerId, limit?)` (`/api/customers/{id}/catalog-exports`, the
  journal of catalogues made for the customer) and `exportDetail(id)`
  (`/api/catalog/exports/{id}`, the price each product carried and its
  source CATALOGUE / CUSTOMER / ONE_OFF / ON_REQUEST). A row keeps the basis
  it was set on (`salesUnit`, `piecesPerUnit`, `unitKey`) and the server's
  status: EXPIRED (past Geldig tot), BASIS_CHANGED (the product's price
  basis changed since) and PRODUCT_GONE are kept but print nothing.
  `productPrices(productId)` lists one product's customers (round 3b, see
  "Klantprijzen on the product").
- Customer sheet: `app-customer-price-block` (`customer-price-block.ts`,
  block 'Klantprijzen' under Websitelogin in the same tinted wrapper, only
  for a saved customer; wording in the pure `customer-price-state.ts`).
  Head "n klantprijzen · k actief" and "Logboek ›"
  (`/activity?type=CUSTOMER&id=`). Rows of two lines: name · variant and
  the price, then "Catalogus € x · −n % · tot dd/mm/jjjj" and the unit of
  the stored basis; a one-word pill only for a price that does not print
  (Verlopen, Nakijken for a changed basis, Verwijderd). Six rows, then
  "Alle n tonen". A row edits in place (Prijs per <unit> with the
  catalogue price as placeholder, Geldig tot, Notitie; Verwijderen behind
  a confirm; Geschiedenis of that product) while the other rows and
  + Product wait. A changed basis opens with an empty price ("was € 36,00
  per display van 6"): an amount on the old basis is never sent back.
  Before the PUT: above 0, under 1 000 000, at most 2 decimals (refused,
  never rounded), Geldig tot today or later; "Onder de kostprijs" warns
  without blocking. "+ Product" loads the catalogue once per block into
  `app-product-picker` (selection only; sellable products without a price
  yet). Geschiedenis (all products, or one) and a Prijslijsten entry's
  lines are iOS sheets stacked on the customer sheet (nothing around them
  is a size container); Prijslijsten (the journal's 100 newest, the
  server's maximum, counted in the head, "100+" when full; 3 shown) hides
  while empty.
- **Prijzen aanpassen** (2026-11-07, Emre: "alle stolpen aanpassen in 1 x
  inpv 1 per 1"): a button before "+ Product" opens the catalogue's price
  sheet (`app-catalog-price-sheet mode="customer"`, see Catalogus PDF ›
  Prijzen aanpassen): catalogue = every active, non-demo product, selected =
  the products with a stored price, "Klantprijzen van {klant}", columns
  Catalogus · Klant · Nieuwe prijs. The same search over the whole catalogue,
  "Zonder klantprijs" with Opnemen / "Alle n opnemen", "Alle n gevonden" for
  one price over what a search shows (one unit basis), % on the rows on
  screen. "Bewaren (n)" PUTs every typed price at once (source
  CUSTOMER_SCREEN, the unit typed on, the sheet's optional "Geldig tot" for
  all of them; a past date blocks; without one stored end dates stay and a
  passed one is cleared; notes stay); a product taken in without a price
  stores nothing; where no ACTIVE price applies every typed price counts,
  also one equal to the catalogue price. No "Op aanvraag" and no keep box
  there; the ⋯ has "Ongedaan maken" and "Niet opnemen". A 409 keeps the
  sheet open and the block loads the products and rows again.
  "Prijzen van klant…" (a select in the tools row, both modes, Emre:
  "prijzen van andere klant kunnen overnemen dat het snel kan"): another
  customer's ACTIVE prices become typed prices on each product's unit of now
  (`oneOffPrice`), products not listed are taken in, expired prices, prices
  on a unit the product left and products outside the catalogue are skipped
  (counted in the toast); the list switches to "Alleen aangepast" to look
  them over; nothing is stored before Bewaren / Toepassen. The customers
  load once per sheet (`SalesApi.customers()`, the current customer left
  out).
- Every save there is a PUT of its own with source CUSTOMER_SCREEN. The
  sheet's Opslaan first stores a typed price that is not saved yet
  (`pending()` / `saveDraft()`); a refused one keeps the sheet open on it
  (`reveal()`). ×, Annuleren and Escape drop it, like the sheet's fields.
- Round 3c (2026-11-06): a save names the unit the amount was typed against
  (`basis`, `piecesPerUnit` in `CustomerPriceChange`): the field's unit when
  typed, a stored amount's own basis. 409 CUSTOMER_PRICE_BASIS_CHANGED
  (`priceBasisRefusal`) stores nothing: the rows and the named products load
  again, the typed amount stays with "Het product wordt nu per stolp verkocht
  · geef de prijs opnieuw in" and Prijs opslaan waits until it is typed
  again. A narrow row cuts the name, never the variant (`productParts`: a
  size the name ends with goes along) nor the end date; a price just added
  opens the list as far as its row and marks it for a moment; Notitie takes
  300 characters like the server; the journal's lower-case language reads
  "Nederlands".
- Logboek: `CATALOG_EXPORTED` reads "Catalogus met prijzen gemaakt"
  (`activity-copy.ts`); the backend writes it on the customer.
- On the product: the read-only "n klantprijzen" chip of round 3b (next
  section).

### Klantprijzen on the product (round 3b, 2026-11-06)
Contract-sales decision 5, the product part: wherever staff read a product's
catalogue price, a quiet sign that customers have a price of their own for it,
so a new catalogue price never forgets them. Staff screens only.
- `app-product-customer-prices` (`features/products/product-customer-prices.ts`,
  its own small component styles; the product screens' partials and the
  editor's styles stay as they were, bar one rule `.pph-title-chip` in
  `_product-phone.scss`). Data: `CustomerPriceApi.productPrices(productId)` =
  `GET /api/products/{id}/customer-prices` → `ProductCustomerPrice[]`
  (`customerId`, `customerName`, `priceExclVat` on the product's sales unit,
  `validUntil`, `status`; admin only). Asked once per product, and again when
  the saved price basis changes (packaging kind, sales unit, display count:
  prices can turn to Nakijken). Nothing shows while loading, without rows or
  when the list fails (an older server answers 404; no toast, no error); the
  empty host is `display: none`, so it takes no room.
- Where: desk `product-desk.ts` under the Catalogusprijs step of the price
  flow (the step's link line, like Historiek ›); phone `product-view.ts` on
  the title line of the Catalogusprijs cell (`.pph-title-chip`; the chip's
  touch area reaches 12 px past it, so the row keeps its two lines); editor
  `product-editor.ts` under the price in the dark preview (`class="pcu-dark"`,
  `[product]="savedDraft()"`, `[changed]="savedPriceDiffers()"`).
- Chip: `wk-pill` "n klantprijzen" / "1 klantprijs" (n = every row; accent,
  grey when none applies). The list: the prices that apply first, then by
  name (numeric); per row the customer, the price, "tot dd/mm/jjjj" when it
  ends and a one-word pill only for a price that does not apply
  (`statusPill` of `customer-price-state.ts`: Verlopen, Nakijken,
  Verwijderd; its price muted); head "Klantprijzen per stolp". A row opens the
  customer (`/customers?q=<name>`).
- Desk: a mouse hovering the chip shows the list (`wk-popover`, 300 px, at
  most 360 px high and scrolling; 180 ms grace to cross to it; touch and pen
  wait for the tap); a click or Enter keeps it open; a second click, Escape
  (focus back to the chip), a click outside or Tab out of it closes it. It
  opens to the left when the window has no room right of the chip. Phone: a
  tap opens the iOS sheet "Klantprijzen" (inset cells, foot "Per stolp, excl.
  btw", Sluiten), rendered inside the component (no size container or
  transform above it on the product page or the editor). The list and the
  sheet reset the type they would inherit (white preview text, nowrap cell
  title).
- Editor: while the form's price differs from the saved one and at least one
  price applies, the chip becomes the quiet line "2 klanten hebben een eigen
  prijs ›" (n = the prices that apply) over the same list. Saving the product
  changes no customer price.
- Seen on the harness mock only (headless Chrome, 375/390 and 1080/1280/1440,
  no overflow); not yet against the real backend or in iOS Safari.

### Klantprijs op offertes en facturen (round 3b, 2026-11-06)
Emre: customer prices on quotes and invoices as the default, and "always
subtly the standard price on our side", by hovering on the desk and a press
on the phone. The server pins (contract decision 2): a NEW line without a
typed price on a regular document gets the customer's ACTIVE price with
`priceSource` CUSTOMER; "Standaardprijs gebruiken" stores price null and
STANDARD (follows the catalogue, never pinned again); a typed price is
MANUAL; existing lines never change by themselves. Discounts apply to a
pinned price as to a typed one.
- Model (`models.ts`, all optional, absent from an older server):
  `SalesOrderLine.priceSource` (`SalesLinePriceSource`), and on
  `PricedLine` the source the server priced with (a preview's pinning
  included) plus `standardUnitPriceEur` and `customerUnitPriceEur` (today's
  catalogue and customer price on the line's basis, before discounts; staff
  only, never on a customer document).
- `app-line-price-source` (`features/sales/line-price-source.ts`, its own
  ~3 kB of styles: the editor's and the desk's stylesheets are at their
  budget and stay unchanged). The pure `linePriceState(draftLine,
  pricedLine, unit, customerChanged)` decides: null (no marker) when the
  customer has no price for the product and the line is not on one; the
  draft's source wins over the server's (newer than the last preview),
  except on a CUSTOMER line while the draft has another customer than the
  saved document (`customerChanged`): a save pins it again, so it reads the
  preview's source and price (the new customer's price, or no marker back on
  the catalogue), never the old customer's pin; a new line (no id, no typed
  price) that the preview priced at the customer's price reads CUSTOMER
  already. The quiet K: filled in the accent tone on a CUSTOMER
  line, with a warn dot when the pinned price is not today's customer price
  (changed or gone); faint and hollow on a STANDARD, typed or older line
  while the customer has a price (a reading of the contract's "not in the
  row" to confirm with Emre: the popover must stay reachable and the price
  never forgotten; the hint text itself stays in the popover).
- Placement: desk before the unit under the price ("K per stolp",
  `sales-desk.ts`; the marker's margin box keeps the line height); phone
  editor after the price label, which the component then renders itself
  (`labelText`/`labelFor`: a button inside a label is invalid). The
  invisible finger-sized hit area around the glyph exists only on the phone
  layout and coarse pointers, and the stale dot takes no clicks: under a
  mouse they covered the bottom of the desk's price field.
- Desk: hover or keyboard focus shows "Klantprijs · standaard € 4,95" (and
  "· nieuw € x" / "· niet meer actief"; a hollow K: "Klantprijs € x
  beschikbaar") under the marker; a click (or right click, the menu key)
  opens a fixed popover under it. Phone: a tap or a long press
  (`SalesMenuGesture`, with its guard against the click after the hold)
  opens an iOS sheet titled with the product. Both list Klantprijs (the
  pinned price) and Standaardprijs, "Eigen prijs" first on a typed line, the
  hint "Klantprijs € x beschikbaar" on a catalogue line and "Geen actieve
  klantprijs meer" on a pin whose price is gone; with the line editable
  (`commercialEditable` / `mobileCommercialEditable`) also "Standaardprijs
  gebruiken", "Klantprijs gebruiken" or "Nieuwe klantprijs € x toepassen".
- A choice goes through `useLinePrice` → `setLine` into the draft like a
  typed price (re-priced after 250 ms, saved with Opslaan). A typed price
  goes through `setLinePrice` (desk and phone): `priceSource: 'MANUAL'`,
  except the customer's price of today or the saved line's pin typed again,
  which stays CUSTOMER as the server keeps it (the old customer's pin does
  not count once the draft has another customer). Likewise a draft CUSTOMER
  line whose amount is neither of those reads as the line's own price in the
  marker (`SalesEditor.linePriceState`), as the server will store it.
- Only on regular documents (`customerPricesApply`): no credit notes,
  partner deals or container-cost pricing; a website order shows what the
  website pinned. Checked against a production-code backend jar (2026-11-06,
  desk 1080-1440, phone 375/390), not yet in iOS Safari.
- Phone (Emre, 2026-11-07: "mobiel is alles al klein", press or
  highlight): the read view (`sales-view.ts`) shows the Prijsopbouw figure
  as a pill with the K (filled on the customer's price, outlined beside it,
  a warn dot on an older pin); its open panel lists the figures
  (`linePriceFigures`) and the hint (`linePriceHint(state, false)`: also
  "Klantprijs nu € x" beside an older pin, since nothing changes there).
  The phone editor tints the price field of a CUSTOMER line
  (`.input-affix--agreed`, global) and its K is 18 px; the picker shows an
  agreed price as a pill (`picker-price--agreed`). The desk is unchanged.
- Product picker and sales line, what is coming (2026-11-10): the sales
  editor and desk pass `[incoming]="incomingItems()"` (the expected-stock
  answer per product id; loaded when a line is short of stock and again
  on every picker open) with `[incomingState]` / `(incomingRetry)`: with
  no answer in hand and the newest load failed (`incomingShown` 0) the
  picker says "Onderweg niet geladen · opnieuw" once under its search
  field and a short line says the same in place of the pill; a refresh
  that fails keeps the answer on screen, and an older answer still
  applies when a newer request failed. In the picker
  (`stockAware` hosts only) a colour whose stock is empty, tight or
  unconfirmed (`stockLevel` not 'ok') gets the inline status pill in its
  stock line ("geen voorraad [+1.750] Onderweg 20/12"); the folded
  series head sums those colours on a line of its own; the quantity step
  shows "N op voorraad [+…]" once more is asked than there is. A sales
  line that is short ("Levertermijn nodig" / a leverweek with a
  shortfall) shows the same pill under its "niet op voorraad" line, phone
  and desk, only on a document that still delivers (`stillDelivers`: no
  credit note, not shipped, not `skipsShipping`, not refused or
  cancelled; the load is skipped too). Nothing is stored and nothing
  reaches the customer's
  document or portal. Picker search takes every typed word in any order.
- Product picker (same evening): "Producten toevoegen" shows what a new line
  gets. `SalesEditor.pinsAgreedPrices` copies the server's
  `pinsCustomerPrices` (also no advance invoice, no split part); there
  `priceOf` gives the draft customer's ACTIVE price from
  `CustomerPriceApi.list` (loaded once the customer is known and the
  document editable, again on every open; an older answer never replaces a
  newer one, a failure keeps the catalogue price), else `standardPriceOf`
  (the server's `unitPriceFor`: a fixed catalogue price also holds under an
  ORDER markup). `priceMarkOf` puts the K before that price
  (`picker-price__mark`); its note "Klantprijs · standaard € x" shows on
  hover on the desk (CSS, 250 ms delay) and after a long press, right click
  or menu key (`PickerPriceHold`, a `SalesMenuGesture` per row, active only
  on rows with a K; the press does not tick the row), fading 2.6 s after
  the finger lifts. Other picker users pass no `priceMarkOf`; their rows
  only lost text selection and the touch callout.

### Als klantprijs bewaren (2026-11-25)
Emre: "als ik een factuur maak en andere prijzen noteer, ook een knop hebben om
die dan zijn catalogus prijs van dat te maken zodat ook die inlog prijzen van hun
aanpassen meteen en dat zien". The typed prices of a quote or invoice become the
customer's klantprijzen in one press: their website login shows them at once (the
server looks them up live), new documents pin them, a price list for the customer
prints them. `features/sales/sales-customer-price-save.ts`, its own styles (the
desk's and editor's stylesheets stay at their budget).
- `customerPriceCandidates(order, priced, products, unitOf, agreed?)` (pure): the
  lines with a price staff typed (`priceSource` MANUAL; a customer price typed
  over counts, as the marker reads it; not unavailable, no demo or gone product)
  that differ from today's customer price; with no customer price, a price equal
  to the catalogue price is not "another price". A line without a source (from
  before 2026-11-06, or a website line at the list price of its day) is never
  offered: nobody typed that price, and past concept the server gives such a line
  no figures, so a stored price could not drop out (review 2026-11-25). Figures
  from the server's priced line (given for every line with a source; null ones are
  left out of the JSON, so "absent" reads as none); only a line typed a moment ago
  that the next preview has not priced yet falls back to `catalogueUnitPrice` (=
  the editor's `standardPriceOf`) and the editor's loaded `agreedPrices`. Nothing
  on a cancelled or refused document. More than 2 decimals: listed, not tickable.
- Where (the server's `pinsCustomerPrices`: a customer, regular document, no
  credit note, partner deal, container-cost pricing, advance invoice or split part;
  not while a website order is the customer's to change; editor: not while the
  draft has another customer than the saved one), sent and issued documents
  included (only the customer's prices change): `app-customer-price-save-trigger` - desk: a small button with the K before "+
  Product" in the products bar ("Als klantprijs bewaren (n)", fits 1070 px);
  phone editor (Producten step) and read view: a large row under the lines ("n
  eigen prijzen · ook in de websitelogin").
- `app-sales-customer-price-save` (iOS sheet on the phone, dialog on the desk):
  one sentence, then a ticked row per product (name over two lines so the colour
  stays, "nu klantprijs € x · tot dd/mm/jjjj" / "nu standaard € x" / "klantprijs €
  x verlopen", the price per unit), Annuleren / "Bewaren (n)". It reads the stored
  prices first (`CustomerPriceApi.list`, in ngOnInit: required inputs are not set
  in the constructor); a price already stored at that amount drops out, an ended
  end date is cleared (`validUntil: null`) so the new price applies, an end date
  still ahead stays. One PUT `{source: 'SALES_DOCUMENT', salesOrderId, changes}`
  with each product's basis; 409 CUSTOMER_PRICE_BASIS_CHANGED stores nothing and
  marks the rows named.
- After the save the screen's priced lines take the new `customerUnitPriceEur`
  at once; on a concept the lines move to CUSTOMER in the draft (saved with
  Opslaan, like "Klantprijs gebruiken"); a sent or issued document keeps its lines.
  `linePriceState` now reads a line whose own price equals today's customer price
  as on the customer's price (filled K, never "Klantprijs € x beschikbaar").
- History: SALES_DOCUMENT reads "uit VF-2026-0031" (`historyMeta`, the server's
  `reference`).
- Checked locally 2026-11-25 (prod-profile jar on a copy of the 11-18 data, desk
  800/1070, phone 390): concept 117 (partial save, Opslaan stores CUSTOMER, typing
  over a customer price 2,45 -> 2,30), sent quote 118 (document unchanged), the
  basis refusal, the customer history, the website login's `/account/prices` and
  quote configuration right after a save.

### Websitebestellingen (2026-10-08)
A logged-in customer places an order on the website; staff confirm it here.
The document is an ordinary quote whose view carries a `webOrder` block
(and `delivery`, the address of that order) beside `order`. The block is the
only key: the `[WEBSITE_AANVRAAG]` note marker also sits on legacy requests
and on copies. Without the blocks (older backend) every screen is as before.
- `quote-status.ts` holds the pure helpers (`isWebOrder`,
  `customerCanStillChange`, `customerRevised`, `cancelledByCustomer`,
  `webOrderInProcessing`, `webOrderRevision`, `webOrderDeletable`,
  `webOrderTermsState`, `webOrderInvoiceable`, `webOrderMailDue`,
  `webOrderMailRepeatable`, `countsAsNewWebsiteItem`, `isWebOrderConflict`).
- **Read-only until taken.** While `customerCanStillChange` the customer may
  still change or cancel on the website, so desk, phone editor and read view
  offer no editing, transport, Versturen, invoice, advance invoice, split,
  Archiveren or Verwijderen; PDF, Nieuwe kopie and `Bestelling annuleren`
  stay. `In verwerking nemen` (confirm sheet, `takeIntoProcessing`) ends it
  and mails the customer. Any other staff mutation takes the order too, on
  the server; that is why nothing else is offered before the button.
- **Revision.** Every mutating call of `SalesApi` takes `webOrderRevision`
  as its last argument and must get `webOrderRevision(view)` of the copy
  that screen shows, never the work queue's. A stale copy gets 409
  `WEB_ORDER_CHANGED`: on a save the sentence lands in the save alert with
  `Laatste versie laden` (no `Opnieuw opslaan`, Opslaan disabled, the alert
  scrolled into view); on every other action the screen reloads by itself
  and the toast is `WEB_ORDER_RELOADED`, not the server's "laad de laatste
  versie". The list reloads its rows. Every failure handler gets the id of
  the order the action ran on (`actionFailed(failure, fallback, orderId)`):
  the screens are reused across ids, and a late answer must not touch the
  order now on screen. `persistOrder` sends `maxPalletHeightCm` only when it
  differs from the last saved document (else null: the server keeps the stored
  height), so a screen opened before the server's one-time 220 to 260 move
  (2026-11-10) adopts 260 with its next save instead of writing 220 back. A
  height it does send goes with `?heightPicked=true` (`SalesApi.updateOrder` /
  `updateShipping`, `saveQuery`): the server takes an unmarked 220 on a document
  that stores another height for the echo of a bundle from before 2026-11-10
  and keeps the stored one; a server from before that day ignores the mark.
  The spill (`palletSpillCm`, 2026-11-26) goes the same way without a mark:
  sent only when it differs from the last saved document, else null (absent
  keeps, a number sets, 0 included). What travels is the draft's PICK
  (`order.palletSpillCm`), never the spill the figures were counted with
  (`totals.palletSpillCm`); see "Spill" near the end of this file.
  `persistOrder` and `saveDeliveryWeek` refuse to write
  while `customerEditable`: no save or autosave takes an order by itself.
- **Wording.** A web order never shows request wording: `Websitebestelling`,
  `Bestelling annuleren`, and so on in every state. `webOrderNotice` in
  `sales-invoice-actions.ts` is the single source of the banner and the
  compare line per `termsState`; `canCreateInvoiceFromQuote` allows an
  invoice without sending only for a taken order with `ORDER_EQUAL` or
  `APPROVED`; there the invoice is the primary action
  (`webOrderInvoiceFirst`, false once the send sheet itself offers the
  invoice). The send sheet and toast come from `webOrderSendCopy`.
- **Factuur versturen (2026-11-20, Emre: "they already approved it, the
  customer should get the invoice").** A taken web order in CONCEPT,
  VERZONDEN or BEKEKEN, not invoiced, sends from one sheet "Bestelling
  versturen" with `app-web-order-send-choice`
  (`sales-web-order-send-choice.ts`): Factuur (default) or Ter goedkeuring.
  `webOrderSendChoice` decides it: other figures than the ordered ones need
  one tap "Klant ging akkoord via" (Telefoon, E-mail, WhatsApp, Ter
  plaatse) before `Factuur versturen` lights; freight "later bepalen" or a
  customer without address blocks the invoice and starts on Ter
  goedkeuring. The send button and the desk's next step read `Factuur
  versturen` (`sendLabel`, `sendHint`); `Factuur maken zonder versturen`
  stays as the quiet option. `SalesApi.invoiceWebOrder` posts
  `/web-order/invoice` (agreement, invoice and mail in one server
  transaction) and the screen moves to the invoice. Desk and phone editor
  share it through `SalesEditor` (`sendChoice`, `sendMode`, `sendAgreedVia`,
  `confirmSend`); the read view has its own copy. The banner sits straight
  under the hero on desk, phone editor and read view (where it also carries
  `In verwerking nemen` on a phone) and names a cancellation by the customer.
  Verwijderen on a document follows `documentDeletable`: a web order once
  it is cancelled or declined. The cancel switch follows the customer
  record's e-mail address, as the server does.
  A customer-cancelled order cannot be reopened (`sales-reopen.ts`). No
  `Order splitsen` and no partner link on a web order.
- `sales-web-order-note.ts` (`app-sales-web-order-note`) shows the delivery
  or pickup block, who ordered, the customer's cancellation and the state of
  the customer mail with `Opnieuw sturen`; a derived invoice carries only
  the delivery block. Staff cannot edit that address. It is mounted only
  when the view has `webOrder` or `delivery` (a plain document keeps the old
  markup, pixel for pixel), and its mail buttons are `blocked` while the host
  has unsaved edits: the answer is a whole view and must not replace them.
- **Customer record without an address** (`invoiceCustomer` on a single
  `SalesOrderView`; null on the list and when nothing is missing). A customer
  made when a website login is approved has no street, postal code or city,
  and the server refuses to issue an invoice until the record has them.
  `sales-customer-address.ts` (`customerAddressNotice`, pure, node-tested in
  `tests/sales-customer-address.test.mts`) words the block; the server alone
  decides whether it applies and whether a takeover is offered.
  `sales-customer-address-notice.ts` (`app-sales-customer-address-notice`,
  `variant="desk"` on the desk, banner on phone editor and read view) sits
  straight under the website-order banner: `Klantgegevens onvolledig · bij X
  ontbreken …`. With `takeover` it offers `Leveradres overnemen`, a sheet that
  shows the address as the record will read afterwards, one row per part:
  a field in `missing` carries the delivery's value and is marked `wordt
  ingevuld`, a field the record already has carries the record's own stored
  spelling and is marked `staat er al`; `Land` is shown only when
  `takeover.countryCode` is set (the record's own country, else null) and is
  **never written**. Then
  `SalesApi.takeCustomerAddressFromDelivery` (POST
  `/api/sales-orders/{id}/customer-address-from-delivery`, body = `{address,
  postalCode, city}` of that `takeover`, trimmed, all three also when only
  one is written - the server compares them with what it would offer now,
  ignoring capitals and outer spaces - never a `webOrderRevision`: it does
  not take a website order into processing). The server fills only empty
  street, postal code and city. The answer is
  a whole view, so the button is `blocked` while the host has unsaved edits
  (the reason stands beside it as a sentence, `TAKEOVER_BLOCKED_HINT`: a
  title never shows on a touch screen); the hosts adopt it in
  `customerAddressTaken` and read the cached customers again. When the host
  saved or reloaded while the call was under way, the answer may be older
  than the screen: `takeoverAnswerFor` then lays only `invoiceCustomer` and
  `delivery` over the view the host shows. After success the notice (and the
  button the sheet returns focus to) is gone; `focusPlaceAfterTakeover` moves
  the focus to the element straight above the host. The sheet names the same
  document as the lead (`de factuur` / `de creditnota`). A 409 shows the
  server's sentence and reloads the view, so the next
  confirmation shows the current delivery address. Without `takeover`
  (`takeoverBlockedBy` PICKUP, NO_DELIVERY, OTHER_COUNTRY, INCOMPLETE) it
  gives the reason and links to `/customers?q=<company>`. The host element
  is `display:none` when there is no notice. The refusal on issuing is the
  server's sentence in the usual error toast (`messageOf`): `De factuur kan
  niet uitgereikt worden: bij klant X ontbreken …`, and `kan niet verstuurd
  worden` when an invoice that is already issued is marked sent or mailed
  after its customer's address was emptied (409 without a code; such a
  document carries no `invoiceCustomer`, so no notice). Nothing here matches
  on those words.
- **Customer's quotation page without a quotation** (`offerte/:token`,
  `features/portal/portal-page.ts`). `load()` keeps why nothing is shown in
  `refusal` (`portal-refusal.ts`, `portalRefusalOf`, pure, node-tested in
  `tests/portal-refusal.test.mts`). The page route answers 409 with a
  `code` for two cases that are no dead link: `QUOTE_BEING_UPDATED` (title
  plus one sentence: being updated, visible again once Enrosed has sent it)
  and `QUOTE_CANCELLED` (title `Deze offerte is geannuleerd`, with
  `cancellationMessage`, what staff wrote, printed below exactly as typed,
  `white-space:pre-wrap`, never translated; the Dutch `message` is not
  read). A 404, no connection, or a 409 without a code (older backend) is
  the old `Offerte niet gevonden` text. These texts live in the page's own
  `PORTAL_FALLBACKS` in all nine languages (no quotation means no texts
  from the server). Language: the customer's remembered pick, else the
  `language` of the refusal (the customer file), else NL. The notices sit
  in the `error()` branch, which has no PDF link and no buttons. An action
  (accept, reject, propose, withdraw) refused with one of the two codes
  switches the open page to the same notice in the language the customer is
  reading in (`run()` / `showRefusal()`: sheets closed, the old quotation
  dropped); any other refusal stays a toast. Picking a
  language while a notice is shown changes its words, remembers the pick
  and loads the link once more.
- **List.** Badge `Websitebestelling` on every web order, with one pill
  under it: `Door klant geannuleerd`, `Door klant gewijzigd`, `Klant kan nog
  wijzigen`, `Opnieuw versturen` / `Gewijzigd na akkoord`, `Wacht op klant`
  or `In verwerking` (`webOrderListPill`). The chip `Website` counts and filters what
  waits for a first look (`countsAsNewWebsiteItem`: legacy requests and web
  orders not yet in processing); the chip `In verwerking te nemen`
  (`toTakeOnly`) shows when a row has `customerCanStillChange`. A row offers
  no delete unless `webOrderDeletable` and no archive (swipe or menu) while
  the customer can still change: one swipe would take the order and mail
  the customer. The list endpoint leaves `orderedTotalExclVat` null and
  `differences` empty; only the document itself has them.
- **Home.** The home counts customers from the notification feed only
  ("Klanten wachten", the bell's number); it no longer has a rule of its own.
- Members of `SalesDesk`, `SalesEditor`, `SalesView` and `SalesList.todo`
  are run in isolation by node tests with a fixed set of globals; a new free
  function on such a path breaks them, so those members read `view.webOrder`
  inline. `tests/sales-web-order-screens.test.mts` runs the guards, the
  revision on every call and the conflict handling of all four screens.

### Verkoop list (Inkoop recipe, 2026-10-19)
Emre: "Maak verkoopscherm lijst hetzelfde als bij inkoop bij desktop en
mobiel", grouped per customer as Inkoop groups per supplier.
- Desk (`sales-list.ts`, desk branch on `desktop.active()`; area CSS
  `styles/sales-list.scss` through the empty `SalesListStyles`, every rule
  under `app-sales-list`): toolbar = title, `deskSubtitle` 'n documenten'
  (Offertes + Facturen of the scope; hidden 680-1279 px), `app-segmented`
  Offertes · Facturen · Archief with counts and a warn dot on a tab that holds
  a bell item, the `wk-search` (`/`, Esc), Nieuw / Container kiezen. Subbar:
  Soort verkoop and Klant as chips over a native select, status chips of the
  tab's vocabulary with a count (they follow the search: `statusCounts` over
  `searched`), Actie vereist (`attentionOnly`, exclusive with a status),
  Website / In verwerking te nemen (Offertes), Nog te ontvangen and Facturen /
  Creditnota's (Facturen), the end 'Open · Vervallen · Tegoeden' (Offertes:
  'Waarde … excl. btw'), 'n van m · ' in front only while something narrows
  the list, and Filters wissen; the Klant chip reads 'Klant' until one is
  chosen (two subbar lines at 1080). On Facturen the sums read `moneyRows`:
  the rows Nog te ontvangen shows, so archived open invoices and tegoeden
  count with the toggle off too, as Home and Kosten & bank count them
  (`receivableTotals` has no archive filter); the phone caption reads the
  same. The customer head's '€ x open' stays the sum of its shown documents.
  The subbar's measured height (`--sl-subbar-h`) keeps the sticky head under
  it when it wraps.
- Table per tab: Document · Inhoud · Status · Betaling (not on Offertes) ·
  Totaal excl. btw · ⋯; below an 860 px card the Inhoud (`#inhoud` template)
  folds into the Document sub. A `wk-group` per customer
  (`customerSections` over `groupedRows`, newest first; '· n documenten · € x
  open', warn when overdue), folds remembered in localStorage
  `enrosed.verkoop.folded` (restored in the constructor). Partner containers
  and split orders are sub-heads inside their customer: the old
  `sales-container__toggle` laid out on the columns (subgrid) with every
  figure, members indented below when open; ⋯ on a container opens the
  container menu. Row title = document number; the linked offerte / factuur /
  credited invoice are text in the sub and items of the row menu
  (`app-context-menu`: Openen 'klant · status · totaal · inhoud', Naar …,
  Order splitsen, Archiveren, Verwijderen…). The amber line = `attention(row)`
  plus the bell's WEBSITE_AANVRAAG titles; the "Klant wacht op ons" card is
  gone from both branches (bell, Actie vereist, amber line, tab dot). Keys: `/`,
  N, ↑/↓, Shift+F10 (directive); the '/sales' set in app-shortcuts.
- Pure `sales-list-model.ts` (node-tested): the tab/scope/docs types,
  `customerSections`, `listMoney`, `invoiceOverdue`, `salesTone`,
  `statusParts`, `paymentCell`, `phoneLines`, `documentSub`, `listCaption`,
  `matchesWords` (accents folded, every word). `pile` (the tab after the
  docs filter) is the m of 'n van m'; `ready` holds every count and sum until
  the first load answers. A reload keeps them, and so does a failed one: the
  list stays under a 'Verkoopoverzicht kon niet worden vernieuwd' banner;
  only a failed first load shows the `app-load-error` card. The desk row menu
  (`app-context-menu`, desk popover) gives focus back to the row or ⋯ it came
  from when it closes (Inkoop's too).
- Phone (below 680 px, `.content.sl--phone`): large title with the
  ready-guarded `phoneCaption` ('n offertes', 'n facturen · € x te
  ontvangen', 'n in het archief'; narrowed 'n van m · € x open'),
  `app-segmented variant="ios"` tabs with counts, one `ios-search` row with a
  round filter button (`sl-filter`, badge = `sheetFilterCount`: scope, status,
  customer and on Facturen the two Facturen choices) that opens the
  `app-sheet variant="ios"` Filters (Soort verkoop with its hint, Status with
  counts, Facturen: Alleen nog te ontvangen + Alle / Facturen / Creditnota's,
  Klant over a native picker; foot Filters wissen = `clearSheetFilters`, Klaar;
  'n van m' at its top). An `ios-chips` row only when `phoneChips()` has
  something: Actie vereist, Website and In verwerking te nemen (Offertes), Nog
  te ontvangen once it is on (e.g. the home's `payment=open` link). Then an
  `ios-section` per customer (head = name, trail = count) with an `ios-group`
  of `#phoneRow` cells in the same `.swipe` wrapper: number, 'kind · date' +
  channel / Partner tag (no 'Partner & veiling' tag under a partner
  container, TICA / Beurs keep theirs; one tag size, no uppercase), a muted facts line only for web and delivery facts,
  the amber line; trail = total ('− ', `excl. vracht`), status pill, third
  line `phoneLines` ('€ x open', warn when overdue; a credit note only
  '€ x tegoed' while one is open, never 'verrekend · afgehandeld' beside its
  'Afgehandeld' pill; else 'geldig tot' split by `dayParts`). Every phone
  trail amount is `trailEuro` (whole euros as on Inkoop, cents under € 1, so
  never '€ 0 open'); every trail line but '€ x open' wraps (`sl-pline--wrap`),
  so the trail sizes from its total. Inhoud, m³, marge (never on credit notes
  or partner documents), the exact open amount when the trail rounded it
  (`roundedAway`), the due day behind '€ x open', ontvangen, gecrediteerd and
  a credit note's verrekend / terugbetaald / exact tegoed move into the menu's
  Openen hint (`inhoudText(row, true)`, `phoneMoneyFacts`). Partner
  containers and split orders (Emre 2026-10-20: "niet duidelijk met partner
  container") are `ios-cell sl-phead` cells with a document's anatomy, pure
  in the model (`containerHead`, `splitHead`, `containerPill`): name (two
  lines max) / split number, sub ('Partnercontainer · n facturen' or 'n
  documenten' with a credit note; 'Gesplitste order · 2 delen · n stuks'),
  the amber line as a document cell reads it (badge = every task of the
  members, each reason once: '2 Betaling opvolgen · Tegoed af te handelen');
  trail = total and ONE status: '€ x open' (warn when overdue), else '€ x
  tegoed' while a credit note holds one, else one pill (all settled with a
  payment 'Betaald', any concept 'Concept', else the most frequent); a split
  shows its delivery in one pill ('Deel 2 wacht op voorraad' once the other
  part shipped); a chevron that rotates, members indented below. The rest of
  the old head sits after the name in the container menu's head
  (`containerHint(entry, receivable, today)`, which reads the same status as
  the head: exact total when rounded, signed '− € x'; the members per status
  whenever the head shows no pill or they differ, a concept with its share
  '1 concept (€ 3.000,00)', a label's ' · ' in brackets; pieces in the
  container; ontvangen, open / tegoed only when the head did not say it
  exactly, incl. btw; hold or right-click; `SalesContainerMenu [facts]`,
  phone only; the desk head keeps every figure). Same swipe, long press (the
  directive), menu as an iOS sheet, fab '+ Order' / 'Container kiezen'; the
  new-document sheet is `variant="ios"` with the `.sl-new` phone gutter. The
  old `sales-document-navigation` component is deleted (its types live in the
  model). Tests: `tests/sales-list-phone.test.mts`.

### TICA verkopen (list recipe, 2026-10-20)
Emre: "Die tica scherm ui ux kan beter alsook mobiel etc en desktop. Maak een betere scherm. En ook analytics niet vergeten."
Codex's integration (205415d, fcc6084: portal import, settlements from Odoo, finance status) rebuilt on the Inkoop/Verkoop
recipe; every function stayed, the logic of `TicaSettlements` and its sheets is unchanged.
- Desk (`tica-page.*`, encapsulation off, every rule under `app-tica-page`): toolbar = tabs Verkopen · Afrekeningen
  (counts; warn dot while a settlement is a draft), `wk-search` (`/`, Esc), on Verkopen the import state as one pill with
  its refresh button ("Bijgewerkt 14:05", `syncLine`; below 1100 px only its `short` shows, '14:05' or 'Ophalen…', and the
  words stay for screen readers in the pill's live region), on Afrekeningen the primary
  "Creditnota toevoegen" ("Creditnota" below 1280), and ⋯ (Nu ophalen on Afrekeningen, Afrekening handmatig toevoegen,
  Meldingen). Subbar Verkopen: Vandaag · 7 dagen · Deze maand · Vorige maand · Periode (popover with two dates; a kit
  overlay: Esc and Annuleren close it and return the focus to the chip, an outside click or a tab switch closes it, it
  opens on the first date), Niet herkend n, Vestiging (with more than one, or while one is chosen that the period no
  longer has), end = ready-guarded sums of what shows. A pressed toned chip drops its tone (the kit's tone rule comes after
  aria-pressed). Table Artikel · Product · Stuks · Omzet excl. btw · ⋯ grouped per Brussels day (sums only with more than
  one day); below an 860 px card Product folds into the sub, its stock fact too. Row menu: Verkoop en voorraad, Product
  openen, Bon n tonen, Alle verkopen van dit artikel. The period loads whole (`TicaApi.allSales`, pages of 200, at most
  10 000 lines; past the cap the sums are the server's and a warn line says so, and that with a filter they count only
  the loaded lines).
- Stuks are pieces (`ticaPieces`, the same rule as `linePieces` in Analyses): an article the stock link maps as a full
  display of N (`stockSourceUnit` DISPLAY, `stockUnitPieces` N) counts N per TICA article, with '2 × 12' under the figure
  (phone: '2 × 12 st'); anything else is TICA's quantity. Past the cap: the server's quantity plus the loaded displays'
  extra pieces (`pageTotals`).
  Banners: status failed, ERROR with its last attempt and Opnieuw ophalen, DISABLED / NOT_CONFIGURED (info), a failed
  start, a failed reload over kept lines.
- Afrekeningen: status chips Alle · Te boeken · Te ontvangen · Ontvangen (all following the search), end '€ x open · € y
  ontvangen · commissie € z' (the old three metrics); its Filters wissen clears only its search and chip. Table
  Creditnota · Status · Commissie · Netto incl. btw · ⋯ grouped Te boeken / Te ontvangen / Ontvangen; only a draft has a
  pill (Te controleren / Concept), the group names the others. The status cell names what a draft still needs
  (`settlementNote`: Broncreditnota ontbreekt, Omzet wijkt € x
  af, Bedragen sluiten niet aan, Klaar om te boeken), an open one's expected day, a paid one's day. Row click = Codex's
  detail sheet; ⋯ = Openen, Broncreditnota downloaden, Wijzigen, Afrekening boeken (disabled until ready), Bankontvangst
  koppelen, Geboekte commissie (a failed download from the menu is a toast: no sheet is open). The Odoo import monitor
  stays under the table. `TicaSettlements` stays mounted on both tabs (`showList`) for `?settlement=` links (they open the
  tab) and the unsaved-change guard; upload errors have their own banner with "Handmatig toevoegen". Its `ready` ends
  the skeleton, `answered` (rows came in once) lets counts and sums show, so a failed first load shows its error card and
  no 0. Links about settlements (cash forecast, Kaslijn, btw-aangifte, Vooruitblik) open `?tab=afrekeningen`.
- Mounted once: `TicaSettlements` (`[desk]="desktop.active()"`), the stock card and `TicaSaleHistory` sit outside the
  desk/phone `@if`, in one `.tl-panel` (`id="tica-results" role="tabpanel"`, what both segmented tabs point at); only
  the chrome switches at 680 px, so a rotation or a narrowed window keeps an open sheet, its draft and a PDF being read
  (tests/tica-page-contract.test.mts). A failed 'Nu ophalen' started on Afrekeningen is a toast (its banner is on
  Verkopen). The row ⋯ sits at z-index 1, under the sticky day bar.
- Phone: large title with the caption ('7 dagen · 25 verkopen · 48 st · € 1.979' / '€ x te ontvangen'), ⋯ glass circle
  (Nu ophalen, Creditnota toevoegen, Handmatig, Meldingen), iOS segmented, search + filter circle (Filters sheet: period
  presets and dates, Alleen niet herkend, Vestiging), quick chips: period and Niet herkend (Verkopen) / Te boeken
  (Afrekeningen; both stay while pressed, so a filter never hides its own way back), inset sections per day or state
  with one trail figure and, for a draft, its status. The foot says the discount ('korting € 21 op € 2.000 bruto') and,
  on Afrekeningen, the booked commission; an empty filtered result has Filters wissen. Meldingen is an iOS sheet of cells (mode, time,
  the device link with "Nog geen toestel aangemeld", the last delivery).
- Codex's TICA stock (e1c0ea6, merged into this layout the same day; its logic and calls unchanged): the
  `TicaStockSettings` card (state, verwerkt / vragen aandacht, a link per vestiging to its stock) with its sheet sits
  under the sales on Verkopen, desk and phone (`#stock` template, `.tl-stock`); it stays mounted on Afrekeningen too
  (`[hidden]`), so `canDeactivate` asks it and a new successful import reloads it. Per sale: the desk's Product cell
  has a calm sub for POSTED / REVERSED ('Voorraad afgeboekt', 'Retour bijgeschreven', 'Afboeking teruggedraaid');
  `ticaStockNeedsAttention` is the amber line on desk and phone ('1 Voorraadlocatie kiezen · message';
  PRODUCT_UNMATCHED on a line that already reads 'niet herkend' gets none). Row menu first item 'Verkoop en
  voorraad' (hint = `ticaStockLabel`) sets `?sale=` for `TicaSaleHistory`, mounted once at page level. The desk foot
  no longer says 'zonder voorraadboeking'.
- Pure `tica-list-model.ts` (tests/tica-list-model.test.mts). Analyses › Verkoop has a TICA card (`tica-breakdown.ts`,
  tests/tica-breakdown.test.mts): Gem. per stuk (pieces by `linePieces`: a full display counts its N pieces), Gem. per
  verkoop, Korting, Niet herkend, Producten (ERP product by id,
  else by article code) and Vestigingen; omzet and transacties stay in Omzet per kanaal, the card adds to no total. Its
  lines load for the period (an open start begins at the first TICA day, at most the last 366 days, 5 000 lines).

### Purchasing
- List rows swipe left (iOS pattern) to a confirm-guarded delete; the
  buttons under a row only show while it is open, dragged or focused.
- List → **read-only view first** (on a phone: the summary card over five
  tabs, see "Phone purchase order" below; the desk reads and edits in
  PurchaseDesk), edit behind a button. New orders open straight in the
  editor.
- Editor: rates on one row (RMB→USD, USD→EUR goods/transport), costs
  section, product picker that can **quick-create** a product (name,
  supplier currency price, pieces/carton, carton size) without leaving,
  per-line EXW currency, status advance button at the bottom, apply
  landed costs with confirm dialog.
- Purchase figures are always shown to staff (no privacy mode since
  fd979b4); the PDF sheet picks the internal or supplier variant.
- Purchase PDF sheet, Ontwerp (2026-11-19): Klassiek (`design=v1`, the
  design of before 2026-11-18) or Nieuw · v2 (default, no parameter) for
  the supplier, portrait and landscape PDFs, not the inspection file; the
  choice is remembered per browser (`enrosed.purchaseOrder.design`).
- Receipt date (2026-09-29, F2): both 'Container ontvangen' sheets open with
  an 'Ontvangen op' date field (device-local today, `ReceiveDraft.receivedOn`)
  and send it as `receivedOn`; the server refuses a future date or one before
  the order date (409, shown as toast) and corrects `receivedOn` through the
  normal order PUT on a received order, so both edit forms show an editable
  'Ontvangen op' (a cleared field never patches null). The list puts the date
  in the Status line ('ontvangen dd/mm/jjjj', phone: the third trailing line)
  and in the hint of the row menu's Openen; the desk's summary card shows it
  as the Ontvangen step date (the Afgerond tile repeats it); the phone read
  view shows it as the Ontvangen progress date and under Order › Ontvangen op
  (Inkoop redesign, 2026-10-17).
- Status one step back (2026-10-14): a container set to Vertrokken
  (ONDERWEG) or Besteld by mistake goes back through 'Status terugzetten…',
  one place each, only on BESTELD/ONDERWEG: desk Afronden rail tab inside
  'Meer acties' above 'Calculatie verwijderen', phone editor 'Acties ⌄'
  (not on the list row menu, where 'Terugzetten' means un-archive, nor the
  phone read view). Pure helper `purchase-status-back.ts`
  (`statusBackOptions`: Vertrokken → Besteld (default) or Concept, Besteld →
  Concept, Concept/Ontvangen → none; Besteld is never blocked, Concept is
  blocked like the server's guard: payments not loaded, any payment or a
  non-zero legacy `paidTotalEur`, or a supplier credit) feeds
  `purchase-status-back-sheet.ts` (inputs/outputs only, radio rows, short
  consequences, 'Je openstaande wijzigingen worden mee opgeslagen.' when
  dirty). `PurchaseEditor.confirmStepBack(to)` (desk inherits) puts
  `{ status: to, shippedOn: null }` in the draft and calls
  `save({ stepBack: true })`, the same PUT with `?stepBack=true` (the server
  refuses an earlier status without it, so a screen loaded before a
  departure elsewhere never undoes it; no 'Opgeslagen' toast for that save);
  a refused save restores both fields so the screen
  never keeps a status the server refused; success closes the sheet and
  toasts 'Status teruggezet naar …' with no celebration or first-instalment
  prompt. The sheet binds to `stepBackSheet()`, which holds the status,
  options and dirty flag from the tap until the save returns (the draft
  carries the target meanwhile), so it never reads 'Nu: Besteld' early and a
  refused save keeps the choice made instead of moving it to Concept. The
  server clears `shippedOn`, sends no push and logs 'Status teruggezet van
  … naar …'; Ontvangen never goes back. Tests:
  `tests/purchase-status-back.test.mts`.

### Phone purchase order (2026-10-15)
- The read view (`purchase-view.ts`) and the editor (`purchase-editor.ts`)
  render only below 680px (`PurchaseScreen` picks `PurchaseDesk` from 680px
  up); both are one white summary card (`app-ios-nav` with `customLarge`,
  the card as [hero]) over five sticky stacked tabs Overzicht · Producten ·
  Kosten · Betalingen · Dossier on the beige page, grouped inset lists and
  host-level sheets. Classes `mpo-*`, styles in `styles/purchase-phone.scss`
  (global, phone-only, every rule scoped to a purchase host). The receive,
  issue and document sheets are iOS sheets on grouped rows since the Inkoop
  redesign (2026-10-17); while the read view's dock shows, the ERP tab bar
  steps aside (`body:has(app-purchase-view .mpo-dock)`, its own commit I5a).
- Tab model in `purchase-phone-model.ts` (pure, node-tested): `?tab=`
  producten|kosten|betalingen|dossier (Overzicht is absent), written in place
  by `replaceTabInUrl` (Location.replaceState: no history entry, no scroll to
  the top; drops a used section/payee/due). `PurchaseScreen.tab` feeds both;
  Back from a product or a sheet route lands on the same tab. Section ids map
  to tabs (`tabOfSection`: purchase-overview/order/receipt/actions →
  Overzicht; products/capacity → Producten; costs/summary/result/
  payment-result → Kosten; payments/partner/partner-payments/advance-invoices
  → Betalingen; files/notes/reports → Dossier), so `?section=` deep links,
  `jumpToSection` and `scrollToCard` switch the tab first. A switch with the
  bar stuck starts the new pane at its top under it; tapping the open tab
  goes back to its top (`purchase-phone-scroll.ts`; the stick point puts
  the nav's 1px sentinel wholly above the tabs' sticky line, their own computed
  top, so the nav says stuck on arrival; the small title comes earlier, when the
  summary card's h1 has gone under the bar). The root's scroll-padding (nav + tabs above, dock or save bar
  below) keeps a focused field and scrollIntoView clear of the bars; the
  purchase-* sections keep no scroll-margin of their own. The nav's buttons
  and the tabs once stuck (`.ios-nav--stuck`) move their scroll area down past
  that padding (negative top, equal positive bottom scroll-margin), so focus
  on them, by keyboard or a sheet handing it back, never scrolls the page
  or unsticks the bar. Warn dots: Producten
  after damage/shortage/reports on a received order, Betalingen when
  something is due now; the dot is aria-hidden, so the tab's aria-label
  says it. A `?tab=` change never reloads the read view (`load` runs
  untracked), and a `?section=` deep link in the same navigation wins over
  `?tab=` (the view gets `section` and skips its tab effect).
- Read view: card with status pill, route, name (`containerName`), PO ·
  supplier, creator, the four progress steps with their days (verwacht
  arrival), tiles Totaal geland and the payment headline; Overzicht has the
  figures (Lading in the container's word via `countWords`, Volume, and a
  full-width Vulling row with a meter), Actie vereist, Ontvangstcontrole, the Nacalculatie headline
  (`app-purchase-nacalc-glance`), Volgende stap, Order, Route en container,
  the partner panel; Producten models/variants with a line sheet; Kosten the
  three cost groups and the complete Nacalculatie (never collapsed);
  Betalingen and Dossier re-host the unchanged components (`.mpo-host`
  gives them their 16px gutter). The ⋯ menu: offer/advance invoices,
  Documenten & media, Ontvangstanalyse. Dock: Bewerken + the next step.
- Next step, always confirmed (`app-purchase-step-confirm-sheet`,
  `stepConfirm` texts: Bestellen? / Container vertrokken? (track & trace
  field) / Container ontvangen? (Ontvangst tellen) / Voorraad bijboeken?;
  'Je openstaande wijzigingen worden mee opgeslagen.' when a draft goes
  along). On the read view the confirm offers
  a `StepHandoff` to `PurchaseStepHandoff` (memory only, 30 s, never the
  URL: a link or reload changes no status) and opens the editor on the same
  tab; `PurchaseScreen.runHandedStep` runs it there once the payments are in
  (`PurchaseEditor.runStep`; a step that no longer applies toasts 'De
  container staat al verder; er is niets gewijzigd.') and `returnFromStep`
  goes back to the view once `stepFlowBusy` clears (history stays [list,
  view]); 'Track & trace invullen' (`keepAfterStep`) and a refused save
  keep the editor. The editor counts as `handedFromView` as soon as a
  handoff waits for it (back then leads to the view, even while loading);
  an edit screen that goes away before its editor took the step discards
  it, so a later editor never runs it unasked. KOSTPRIJZEN asks nothing on
  the view (`AskedStep` leaves it out of `stepConfirm`): the view hands it
  over at once and `runStep` calls `apply()`, which opens the cost-history
  round's `app-purchase-apply-costs-sheet` (every product's cost now and
  next); `stepFlowBusy` covers that sheet (`applyFor`, `applyBusy`), so the
  screen returns to the view once it closes (merge rule, release
  2026-10-16; `applyCostsNow` is gone). `readNextStep` skips it when a newer
  container's costs sit on the products.
- Editor: header 'Container bewerken' + pill + tiles Lading (fill %, the
  pieces below) and Totaal geland, 'Acties ⌄' (next status, Voorraad bijboeken, Kostprijzen (opnieuw)
  toepassen, offer/advance invoices, copy, PDF, Status terugzetten… on
  Besteld/Vertrokken, Calculatie verwijderen); the save bar says 'Niet
  opgeslagen' with what changed (`unsavedSummary`) and Opslaan, or 'Alles
  opgeslagen' with the next step. Rows with the field on the right
  (`mpo-field-row`, `--stack` for long fields, `--pick` for pop-up selects),
  line rows with an inline count and swipe to Verwijder (a row states the
  order's own price 'afgesproken', else the product card's 'kaartprijs' in
  the card's currency, never the converted, levelled goods figure), sheets
  Regel bewerken and Verdeelsleutels. Status terugzetten lives under Acties on the
  phone and in the desk's Afronden tab only, never on the read view.
- The Nacalculatie's 'Kostprijzen toepassen ›' (the phone has no Afronden
  tab) opens the apply sheet like the dock: the read view hands the step to
  the editor, the editor calls `apply()`. Its 'Hoe is dit berekend?' names
  just 'Kostprijzen toepassen' too (`nacalcPhoneNotes`); the desk's note
  keeps '(Afronden)'. Focusing a tab never moves the page, also just before
  the bar sticks (where the tabs sit in the root's scroll padding without
  the stuck rule): `keepPhoneTabFocusInPlace`
  (`purchase-phone-scroll.ts`, a field of the view and the editor) sets each tab's
  lift (`liftPhoneTabs`: its scroll area moves down by as much as it sits
  inside that padding, and as much at the bottom) on every Tab/arrow/Home/
  End keydown and a frame after every scroll; lower down the lift is 0.
  Tests: purchase-phone-model, purchase-phone-step, purchase-phone-templates,
  purchase-phone-scroll, purchase-nacalc-metrics.

### Inkoop redesign (2026-10-17)
Area 3 of the ERP redesign, on the foundation (shell and motion above). One
commit per package; revert units: I4, I5, I5a, I7, I8 alone; I1 together with
the phone-search polish; I2 + I3 + the attention-amount commit + the edit-mode
polish together; I6 only with that I2 + I3 unit. The three polish commits
(edit mode, phone search, supplier address) each revert alone.
- Container desk (`purchase-desk.ts`): the toolbar title is `containerName`
  (the herkenbare naam), the PO number its small print
  (`containerNumberHint`); no rename from the toolbar (the Order form has
  Herkenbare naam and Ordernummer). The dark hero and the amber banner are one
  light summary card `.pdk-head`: status pill, 'inklaring te bevestigen' pill,
  the supplier on up to two lines, a wrapping meta line (container, route,
  lossen op, maker, T&T), the phone's `progressSteps` as four steps with their
  days, six tiles (three per row below a 980px card; tile lines never
  clamped; amounts never split) and the attention foot with 'Afronden ›'.
  Tiles use the phone helpers: `countWords` (Stuks / Displays / Eenheden),
  `paymentTile` (a concept shows its Afspraak), `readNextStep` (incl.
  Kostprijzen toepassen) through one `runNextStep()`, so the template keeps a
  single `(click)="apply()"`.
- The panel (Order · Kosten · Partner · Dossier · Afronden) docks beside the
  products from a 1140px host (`PDK_DOCK_MIN_PX`, `elementWidth`), else it is
  the kit's `.wk-inspector--drawer` at host level, opened from ghost buttons
  in the view bar. Its content is one `<ng-template #railPanel>` rendered
  docked or in the drawer, never both. `showRail(tab, focusTab)` is the only
  way in from outside (deep link `?section=payments` on a partner container,
  Track & trace after Vertrokken, tile 4, 'Afronden ›'). The products card
  stays mounted with `[hidden]` behind Betalingen and Nacalculatie; a pane
  fades in only after a user switch. The B/L of a departure is uploaded after
  the status save (`enqueue` is protected). Rates print with four decimals.
  The panel is 340 (docked) or 380 px (drawer), so its Order form stacks what
  a duo would cut: Herkenbare naam above Ordernummer, Vertrekhaven above
  Aankomsthaven; the Betaalplan trigger wraps. Edit-mode columns: price 152,
  money 120 ('Goederen / stuk' whole), the table still 806 px at 1440.
- List (`purchase-list.ts` + pure `purchase-list-model.ts`): desk = one kit
  table per supplier group (Container, Lading, Status, Betaling, Totaal
  geland, ⋯), search (also product names), status chips with counts, subbar
  sums; the Betaling cell is `listPayments` over finance's
  `containerPayables` (the same numbers as Kosten & bank's Te betalen and the
  desk's payment tile, checked on the mock). Phone = segmented, one search row
  with a round status filter over the native picker, rows without a tags line
  (five on a 390×844 screen), the count and 'nu te betalen' in the large-title
  caption. Under 375px the search reads 'Zoek container of PO' (`smallPhone`). Row menu = the kit's context menu; Openen carries 'leverancier ·
  status · totaal · ontvangen …'. `/purchasing?nieuw=1&leverancier={id}` opens
  the new-calculation sheet with that supplier.
- Leveranciers (`supplier-list.ts` + pure `suppliers/supplier-overview.ts`):
  desk = a table of all suppliers (containers, Nu te betalen, Later, Laatste
  order) with the chosen one in full below it; phone = list + sheet with its
  containers and open amounts. 'Nieuwe calculatie' uses the link above.
- Douane (`/douane`, `douane-page.ts` + pure `douane-codes.ts`): HS codes
  grouped 4-2-2-2 / 4-2-2, one row edited in place with its strip ('Enter
  slaat op, Esc annuleert', Opslaan), a dirty row blocks another ('Eerst
  opslaan of Esc') and the leave guard asks; per-row save without reload;
  products without a code and products whose code is a tariff in another
  spelling (the server matches exactly) at the card's foot. Instellingen ›
  Douanetarieven is a pointer to it; the nav link points to `/douane`.
- Money words: `pctLabel` ('51,02 %'), no container average in the partner
  sentence when several products, server notes in the owner's words
  (`ownerWords`: Afspraak, never budget), bridge rows '− € 0,01'
  (`signedEur`), `landedRangeText` for a series ('Geland / stuk': one figure
  or the range, never the average), the payment sheet's 'Verdelen over
  containers' switch and its read-only summary line (`purchaseSheetSummary`).
- Phone purchase order: the supplier's address in the Order pane wraps
  (`.mpo-address`) instead of an ellipsis.
- Load errors: list, editor/desk, phone view, Leveranciers and Douane show
  `app-load-error` with 'Opnieuw proberen'; the editor starts payments,
  documents, bank lines and partner documents beside the order.
- Styles: the area partials `styles/purchase-desk.scss`, `purchase-list.scss`,
  `suppliers.scss`, `douane.scss` (every rule under its page host) load with
  their screens through a style host component in each page's own file
  (`app-purchase-desk-styles`, `app-purchase-list-styles`,
  `app-supplier-list-styles`, `app-douane-page-styles`: encapsulation None,
  rendered once by their page, so each package reverts alone), not from styles.scss:
  the initial bundle's 1 MB error budget had about 20 kB left. Moved
  component rules (table column widths, the landed cell, dossier names) live
  in the desk partial. Test: `tests/purchase-area-styles.test.mts` finds the
  style hosts itself (no list to edit), so a reverted package takes its own
  check along; the phone packages have their own test files
  (`purchase-phone-tabbar`, `purchase-phone-sheets`).
- Backend follow-ups (not built): BE-1 'Vertrokken op' choosable (today the
  step date is the day the status was set); BE-2 the Toelichting's 'Budget op
  bestelde aantallen' in the server's own words.
- Fix round 1 (each commit reverts alone): Douane's open row saves on Enter
  only from a field (a strip button keeps its own Enter) and stays in rows()
  under any search; the spelling note names both spellings literally
  (`mismatchWords`), a respelled tariff says 'opgeslagen als „…”'; the saved
  flash fades back (transition on `.dt-row`). The list's `.pl-lading-inline`
  default sits before its container query and carries type, dozen, m³ and
  fill. The editor's `loadPayments` returns its failure and `load()` toasts
  it only once the order stands and is still current. The desk drawer keeps
  an Esc that was used or typed in a field. Container totals use
  `countWords().plural` (desk) or `.short` (phone: st / displays / eenheden)
  and `lineCount` ('1 regel'); both sit on PurchaseEditor. Leveranciers:
  `archived` in `supplierOverview`, the line adds up to the count, skeleton
  only on the first load, one Bewerken in the phone sheet, search 280 px and
  money columns with a minimum below 1101 px. The phone partner panel's doc
  line wraps. Behaviour tests lift the page's own methods with real signals
  (`douane-page-behaviour`, `purchase-desk-drawer`, `purchase-payments-loading`,
  `purchase-list-names`).
- Merge notes: Meer › Douane links to `/douane` here; the foundation tip
  (7875e1f) builds Meer from NAV_GROUPS, so take its more-page.ts and keep
  `link: '/douane'` (no `query`) in the nav-items.ts conflict. The area
  partials load through style hosts, not styles.scss (initial bundle about
  987.7 kB of the 1 MB error budget): the orchestrator decides once for all
  areas and aligns `tests/purchase-area-styles.test.mts` with it.

### Kostprijshistoriek and Kostprijzen toepassen (2026-10-16)
- Backend `product_cost_history` (migration 2026-10-16/product-cost-history-basis:
  twelve nullable columns, a guarded one-time backfill): every row keeps the
  basis the cost was applied on (`salesUnit` PIECE|DISPLAY, `piecesPerUnit`,
  `unitKey`, as `ProductCostBasis.of` stores it), its `kind` and what one unit
  was made of (`goodsEur`, `originEur`, `freightEur`, `dutyEur`,
  `destinationEur`, `enrosedEur`, `separateEur`: the line's part / its
  quantity at 4 decimals; `extraUnitCost` in the EXW currency). Kinds: APPLY;
  REAPPLY (the same container at another cost - at the same cost no row is
  written); SEED (the first-start seed's 'system' rows); COPY (a copied
  product's taken-over cost, with the source's container and parts while
  they still match; the copy's first real apply from that container is an
  APPLY). GET /api/products/{id}/cost-history adds `containerName`
  (Herkenbare naam, else number) and `containerGone` (trash or purged). An
  older server sends none of it: `costKind` reads 'system' as SEED, else
  APPLY, and a row without a basis reads on the product's basis today.
- POST /api/purchase-orders/{id}/apply (no body) skips a line that received
  nothing (quantity 0): no cost change, no history row - its piece price of
  € 0 would wipe the cost and understate the stock value. The diary counts
  only the written products: 'Kostprijzen toegepast <dag>: N product(en)
  bijgewerkt in de catalogus, k overgeslagen (niets ontvangen).' (a comma;
  the activity log 'Kostprijzen op N product(en) toegepast, k overgeslagen
  (niets ontvangen)'; only the ERP toast writes '· k overgeslagen …').
- `product-cost-basis.ts`: the basis and its words ('per display van 12',
  'per diamant', never set); `sameCostBasis` compares only per piece / per
  display and the pieces in a display, never the unit name; `otherSideCost`
  is the price on the other side of a display. `product-cost-history-model.ts`
  (pure, node-tested through the transpiler): rows newest first in their own
  basis with the kind chip Toegepast / Opnieuw / Start / Kopie, the change
  against the container before (a re-apply against this same container
  before), the parts (Opbouw, with Afronding); the sums and the chart cover
  the rows on the newest row's basis, one per container ('andere basis' rows
  and a re-applied container's earlier rows stay listed with a note);
  `emptyCostHistory` names the source of a cost set before the history.
- `app-product-cost-history-sheet` is the one way into the history: the desk
  hero's Kostprijs › figure (`pdk-kpi`) and the Prijs & marge flow's
  'Historiek ›', the phone hero's 'Kostprijs ›' figure and the Kostprijs cell
  of Prijs & marge (which also names the source), the editor's Inkoop row
  (only with a cost) and every row of the apply sheet (stacked on top; Escape
  closes only the top). A row links to its container unless it is the one the
  sheet came from or it is gone ('PO-… verwijderd', no link). The Opbouw
  (Catalogusprijs and Marge figures, Opbouw tonen, the phone's ⋯ Prijsopbouw)
  keeps its own Historiek tab.
- Kostprijzen toepassen (`purchase-apply-costs.ts`, pure, +
  `app-purchase-apply-costs-sheet`, hosted once by PurchaseEditor and
  PurchaseDesk, which extends it): `apply()` saves a dirty draft first,
  fetches the supplier's products again (plus GET /api/products/{id} for a
  line of another supplier; one that cannot be loaded stays 'unknown': 'niet
  geladen', no unit words) and opens the sheet: per product Nu (cost and its
  source), Nieuw and Verschil (up, down, new, same 'zelfde kostprijs · nieuwe
  bron', unchanged, skipped 'niets ontvangen · blijft …', unknown). The button
  'Toepassen (n producten)' / 'Opnieuw toepassen (n …)' counts every row but
  the skipped; Annuleren writes nothing; `confirmApply` posts once and toasts
  the sheet's counts (`applyCostsToast`: gewijzigd only for new/up/down,
  ongewijzigd, an unknown row 'niet vergeleken'); a failed apply keeps the
  sheet with the server's message. Tests: product-cost-history,
  purchase-apply-costs.

### Products
- Producten (was "Catalogus"; Catalogus PDF is the PDF studio): on the desk
  one kit table (`ProductListTable`), on the phone inset groups; the product
  page is ProductDesk from 680 px and ProductView (phone) below. See
  "Producten & voorraad (2026-10-17)" below for the screens of the
  2026-10-17 round; barcode placement stays: piece EAN with the product,
  outer ITF-14 with the carton.
- Editor behind Bewerken; EXW price with currency select; CSV
  master-data and translations import/export live in Settings.
- Photos (editor section "Foto's", rebuilt 2026-10-12): a product saved
  in a series uses `product-photos-panel.ts`. The server resolves what
  every place really shows: `GET /api/products/{id}/photo-overview`
  carries `places` (eight: `websiteColour`, `websiteOpening`, `documents`,
  `websiteQuote`, `catalogueColour`, `catalogueDetail`, `catalogueOverview`,
  `catalogueCompactRow`; each with `shownKey`, `chosenKey`, `state`
  CHOSEN / AUTOMATIC / CHOSEN_NOT_SHOWN / NONE and a `reason`), plus
  `otherPhotos`, `photos[].chosenFor`, `seriesLiveOnWebsite`,
  `colourOnWebsite`, `websitePageUrl` and `catalogueAssumption` (the pdf
  the catalogue places are computed for: a Handelscatalogus with every
  non-demo colour, inactive ones included). The screen never guesses: it
  draws the answer and nothing before it. Every new field is optional in
  `models.ts`; against an older server `resolvedPlaces()` builds the
  places from the old fields (`legacyPlaces`, weaker cards, no error).
  - Screen, top to bottom: "Waar zien klanten {kleur}?" with three fixed
    cards **Website**, **Catalogus**, **Offertes en facturen** (the photo
    each place shows now, also when it is automatic; "Wijzig" on all
    three since 2026-12-07), standing notes, "Voor de hele reeks" (Productpagina,
    Bestelpagina, Grote / Kleine catalogusfoto), "Andere kleuren van deze
    reeks" (`product-photo-colours.ts`, looking and jumping only), then
    "Alle foto's" where a tile says in words where the photo is used. The
    status pill in the section head is the only place that speaks about
    the live site (shared `WebsiteSyncStore`).
  - The other colours are never kept: `loadOthers()` asks each colour's
    own overview when the list opens, after every save while it is open
    (`afterSave` -> `refreshOthers`), after the editor's own save (the
    `revision` input) and when "Bekijk groot" opens in the Catalogus
    picker (the strip "Zo staat hij naast de andere kleuren"). Another
    colour's id goes to `productPhotoOverview` and to nothing else; a
    test walks every saving road to hold that.
  - Picker `product-photo-picker.ts` (presentational, one for all six
    choosable places): bar "Nieuwe foto uploaden" (upload and use in one
    flow, the panel's `uploadAndUse`), then the candidates; a tap chooses
    and saves (`PUT …/photo-roles`), "Laat automatisch kiezen" clears,
    "Bekijk groot" compares. Photo sheet `product-photo-sheet.ts`: the
    photo next to what customers see, one row per place ("Gebruik
    hier"), everything rare under the folds "Voor de hele reeks" and
    "Meer instellingen". One step of undo ("Ongedaan maken").
  - Every change saves at once; the editor then refreshes product and
    family (`refreshPhotoState`) without making the form dirty. A
    product without a saved series, or an unsaved one, keeps
    `PhotoManager`.
  - Deep link `/products/:id/edit?tab=media&kies=website|catalogus|offertes`: the
    editor hands `kies` to the panel (`photoPick()` -> input `pick`), the
    panel opens that card's picker once the overview is there and emits
    `pickHandled`, and `clearPhotoPick()` removes the parameter with
    `replaceUrl`, so a reload or the back button never reopens it.
    Ignored (parameter still removed) without a saved series or when the
    card has no "Wijzig" (inactive or demo colour). Two screens link
    here: the product page and the Catalogus PDF.
  - Product page (`product-view.ts`, `product-desk.ts`): button "Foto's
    beheren", slide badges "Website" / "Catalogus" / "Bestelpagina" read
    from the places (`tileUses`), and for a server with `places` the
    line "Dit zien klanten bij {kleur}" (`product-places-line.ts`: three
    56 px pictures; Website and Catalogus link to their picker).
    "Documenten & media" (`product-media-card.ts`) is for documents: a
    file added there never becomes a product photo, the card says so
    and points to Foto's.
  - Catalogus PDF: every colour row has "Catalogusfoto wijzigen"
    (`cataloguePhotoLink` in `catalog-studio.ts`, also in the row menu).
    The open cards and the row left from are kept in `sessionStorage`
    (`erp.catalog-studio.open-cards`, parsed defensively), so the back
    button returns to the same series card and row. Its photo block
    edits the two series photos in the same words ("Kleine catalogusfoto
    (overzicht)", "Grote catalogusfoto").
  - Vocabulary, one name per concept (ui-spec of the round): Website,
    Catalogus, Offertes en facturen, Productpagina, Bestelpagina, Grote /
    Kleine catalogusfoto, Handelscatalogus / Compact overzicht, "Zelf
    gekozen" / "Automatisch gekozen", "Je keuze wordt niet getoond",
    reeks. Never on screen: Hoofdfoto, kleurfoto, brochure, export,
    kanaal, assortiment, reeksfoto as a title, dot-joined place names.
    The rules and every sentence live import-free in
    `product-photos-state.ts`; `tests/product-photos-state.test.mts`
    scans what it can return for the banned words. The panel, editor and
    product page tests pick class members by name (update the name list
    with the member).
  - Every ERP thumbnail still follows the rule of `shared/sales-photo.ts`
    (website choice → first series projection → first photo), never
    photos[0]; the product page carousel opens on that photo. The photo on
    a sales order line is not that rule: it comes from the server with the
    line (`photoUrl`) and is the photo of quotes and invoices.
  - **Offertes en facturen has its own choice (2026-12-07).** Owner: quotes
    and invoices "mogen de catalogusfoto standaard nemen, maar wij moeten
    ook manueel kunnen wijzigen". The server (role `DOCUMENTS` on
    `places.documents`) prints the photo chosen for them, else the colour's
    catalogue choice, else its first own photo, else the old rule; reasons
    `CATALOGUE_CHOICE`, `FIRST_OWN_PHOTO`, `WEBSITE_CHOICE`,
    `FIRST_SERIES_PHOTO`. The same photo is on the pdf, on the customer's
    quote page and on the ERP's order lines.
    - Card: chip "Zelf gekozen" / "Automatisch gekozen", one line that says
      where an automatic photo comes from ("Zelfde foto als de catalogus."
      with the link glyph, "Zelfde foto als de website.", "Je catalogusfoto
      van {kleur}.", "De eerste foto van {kleur}."), "Wijzig" (picker
      `documents`), caption "Op de pdf en op de offertepagina van de
      klant." No button for a colour without any photo.
    - Picker kind `documents` (role DOCUMENTS): every photo this colour
      shows, own or series, published or not; an inactive or demo colour
      too, because nothing is published. "Nieuwe foto uploaden" stores a
      series photo for the colour and uses it for documents only (active
      colour in a series, like the other two). "Laat automatisch kiezen"
      clears. The photo sheet has a third choice row for it.
    - `documentsFollow(places, kind)` decides whether the Website and
      Catalogus pickers say "Offertes en facturen krijgen dezelfde foto":
      the catalogue picker while no own choice is stored, the website
      picker only when nothing but the website choice would decide. The
      toast names them only when the answer shows they moved
      (`placeSavedMessage`).
    - A tile carries the chip "Offertes" for an own choice, or for an
      automatic photo no other card shows.
    - `documentsChoosable(places)` is false against a server from before
      this (`documents.role` MAIN): the old card stays (follows the
      website, "Gebruik de websitefoto"), no picker, no third sheet row.
    - `shared/photo-manager.ts` (a product without a saved series): the
      switch "Offertes en facturen" now sets the lead `DOCUMENT` (it was
      WEBSITE, which only meant documents there).
    - Deep link `kies=offertes`; the product page line links all three.
- Unit (2026-09-22): `packaging.unitKey` names what one piece is called on
  documents ("stuk", "bowl", "stolp", …; list from the cached
  `CatalogApi.unitNames()` = `GET /api/products/unit-names`, Dutch). Set in
  the sales card ("Eén stuk heet", below).
  `product-sales-unit.ts` resolves it (a module signal filled by
  `unitNames()`, fallback "stuk"), so product, sales and purchase screens,
  the picker and carton notices say "bowls" for a piece basis; a display
  basis says "display" and names the pieces inside with the unit.
- Price labels (2026-10-15, after DIAM-D-RD read "2.95 per set · € 2,95 per
  diamant vóór korting"): the word under a price names what that price is
  for (`productSalesUnit().singular`: "per diamant", "per display"); the
  other side of a display of 2+ goes on the line below via
  `otherBasisPrice(product, price)`: "= € 35,40 per display van 12" under a
  price per diamant, "≈ € 4,16 per roos" under a price per display ("≈" only
  when it does not split to the cent). ", vóór korting" only on a line with
  a staffel or extra korting. ERP screens lead with the stored price
  (Aantal × Eenheidsprijs = Netto); customer channels (portal, website, PDF)
  lead with the display price on purpose. The word "set" is gone from the
  sales and product screens (`primarySalesPrice`/`secondarySalesPrice`
  removed; a test scans the helpers for it). The price field says "Prijs per
  display" / "Prijs per diamant" / "Stukprijs" (`priceLabel`), and the phone
  Controleren list adds the display side as the desk does: "12 diamanten ×
  € 2,95 per diamant · = € 35,40 per display van 12 · op voorraad".
- Sales card "Hoe verkoop je dit product?" (2026-10-15,
  `features/products/product-sales-setup.ts`, styles global in
  `styles/product-sales-setup.scss` because the editor's component styles
  sit at their budget): first block of Verkoopprijs (desk 05, phone Prijs).
  A live sentence ("Je verkoopt diamanten, per 12 in een display. Je prijs
  geldt per diamant; de klant bestelt per display.") and four rows in its
  order: Eén stuk heet (unitKey), Verpakking Los/Geschenkdoosje/Display +
  "{Diamanten} in één display" (kind, piecesPerUnit; required, missing-field
  tab `sales`), Prijs geldt per (salesUnit; only with a display; the option
  you are not on shows today's price there in orange), Klant bestelt per
  (orderStep, small to large). Previews "Zo leest de klant het" and "Zo rekent
  het ERP". Same stored fields as before, no backend change. Switching the
  basis of a saved product (or leaving Display while priced per display)
  shows a warning naming what is not converted, a "Prijs × 12 = € 35,40
  invullen" button (fixed price only; fills the draft price, never stock,
  carton count or cost) and Terugzetten; Opslaan then asks "Prijsbasis
  wijzigen?" (`save(basisConfirmed)`). A "per display" step the draft can
  no longer give is announced (`orderStepFellBack`). Phone: a complete saved
  product folds the card to the sentence. Pill "Alleen Red · Ook voor 3
  andere kleuren" opens Naar de reeks kopiëren with only PACKAGING ticked
  (settings stay per colour). Basisgegevens keeps one line
  (`packagingSummary`) plus the display's size, weight and barcode. Product
  view and desk show the sentence as a "Verkoop" fact. The texts live
  import-free in `product-sales-unit.ts` / `product-order-step.ts`;
  `tests/product-editor-order-step.test.mts` runs the card's members.
  Screens that print units call `catalog.unitNames()` once. The portal uses
  the localized `line.unit` / `item.unit` (UnitDto) when present, else the
  old `stuks` keys.
- Klant bestelt per ("Verkocht per" until 2026-10-15; order step, 2026-10-14): `packaging.orderStep` CARTON |
  PACKAGE | UNIT says what a sales quantity is rounded up to - a full outer
  carton (absent/null/unknown, so every older product), a display of N
  pieces, or one sales unit (per stolp, per box, per display for a display
  basis). One setting for quotes, invoices, the portal, the website quote
  request and website ordering; the unit price never changes, and freight
  still counts a part carton as one full carton (`line.cartons`). Stored
  quantities stay in the sales unit; nothing converts them. Rule, mirrored
  from the backend `OrderSteps`: units per step = CARTON `max(1,
  piecesPerCarton)`, PACKAGE `piecesPerUnit` only for kind DISPLAY + PIECE
  basis + at least 2 pieces (else 1), UNIT 1; rounding `ceil(q/step)*step`,
  0 stays 0. `features/products/product-order-step.ts` holds it plus the
  Dutch wording (`orderStepOf`, `unitsPerOrderStep` - the server's
  `Product.unitsPerOrderStep` first, `roundToOrderStep`, `orderStepChoices`,
  `orderStepLabel` "Volle omdoos (12 stolpen)" / "Per display (8 bowls)" /
  "Per stolp", `orderStepNotice`, `orderStepMultiple`). Only Angular
  components import it at runtime; node-tested modules inline the rule or
  take the step as data (`analysis-metrics.ts`, `sales-split-state.ts`
  `salesSplitStep`, `product-picker-family-groups.ts` gets a
  `defaultQuantity` callback, the portal has `portalUnitsPerStep` in
  `portal-sales-unit.ts`, `product-family-shared-fields.ts` words it inline).
  - Product editor: row "Klant bestelt per" of the sales card, small to
    large: "Stolp · Elk aantal", "Display · Per 8 bowls" only while the
    draft's display qualifies, "Omdoos · Per 12 stolpen" (or "Doosinhoud
    ontbreekt"), with a live example ("13 diamanten op een offerte worden
    24 (2 displays)"); counted from the draft, never the saved product. Another packaging kind (no display any more) rewrites
    PACKAGE to UNIT in the draft at once (the server refuses PACKAGE without
    packaging). Retyping the display contents (8 → "1" → 12) or switching
    the basis keeps the stored PACKAGE: meanwhile `effectiveOrderStep` shows
    it as per unit, and `save()` calls `settleOrderStep()` so a PACKAGE that
    still does not qualify is stored as UNIT - what the card shows is what
    is saved. `blankProduct()` starts on CARTON. Product view and desk
    show it in the "Verkoop" sentence, the desk price step reads "Klant
    bestelt per stolp" (`orderStepSentence`, wraps); the family PACKAGING
    bundle carries the setting and says so.
  - Server-owned figures are never sent back: `CatalogApi` strips
    `Product.unitsPerOrderStep`, `SalesApi.previewOrder/updateOrder` strip
    the line stamp `SalesOrderLine.unitsPerOrderStep` (the step the server
    last rounded that line to, so a step change never re-prices a sent or
    paid document).
  - Sales editor/desk: `unitsPerStep(productId)` (was `piecesPerCarton`) is
    what the next save rounds to: the priced line's `unitsPerOrderStep` when
    it is 1 (the server does not round: partner deal, CONTAINER_COST, credit
    note, split allocation), otherwise the product's step of today - a
    loaded line carries the step it was stamped with, and a save or preview
    re-stamps with today's. A line not priced yet takes the product's step;
    an older server sends none and the product step is a full carton. The hint
    shows only when `roundToOrderStep(wanted, step) !== wanted` and the step
    is above 1: "Volle doos: wordt 24" / "Per display van 8: wordt 16"; per
    unit never. The 5 s typing pause and `flushPreview` are untouched. After
    a preview answer and after a save, `syncQuantityFields` (after render,
    `sales-quantity-fields.ts`) writes the priced quantity into every
    `data-quantity-line` field that is not focused: [ngModel] skips an
    unchanged value, so 13 rounded back to the bound 24 stayed 13. The
    focused field catches up on blur unless a newer number waits. Desk:
    the quantity detail and rounding hint wrap to the width of the other meta,
    so they no longer run under the quantity. Save
    toast "aantal afgerond op het bestelveelvoud"; the website review says
    "Aantallen volgen per product het bestelveelvoud (doos, display of
    stuk)". Restore sheet (`[unitsPerStep]`, `[multiple]`, `[units]`) and
    split sheet/state (`salesSplitStep`: `unitsPerOrderStep ??
    piecesPerCarton`; "in displays van 8 stuks") use the same step.
  - Per piece on one sales line (2026-11-10, Emre: "aantallen per stuk in te
    geven, in plaats van uitsluitend per omdoos"): `SalesOrderLine.perPiece`
    (true, or absent; in a write absent or null keeps the stored choice,
    true or false sets it - `orderWriteBody` lets it travel) and on the
    priced line `perPiece` plus `perPieceChoice` (the server says where the
    choice exists: the document rounds and the product's step is above 1;
    an older server sends neither, so nothing is offered). Logic in
    `sales-editor.ts`, shared with the desk; words and draft helper in
    `sales-per-piece.ts`; styles in the global `styles/sales-per-piece.scss`
    (both components sit at their style budget). The way in is the rounding
    notice: under "Volle doos: wordt 24 st." the button "13 houden"
    (`canKeepPieces`, `setLinePerPiece(id, true)`) keeps the typed number.
    A line that counts per piece shows its switch "Stolp | Omdoos"
    (`perPieceSwitch`, `app-segmented`, unit first like the product editor;
    also on a saved choice just switched back, until it is saved - there
    the switch is the way back and "houden" is not drawn beside it), the
    phone tints the quantity field (`input--per-piece`, state on the
    figure), the meta says "11 dozen, laatste niet vol" (`partCartonNote`; a
    part omdoos still counts as a full one). The switch is deliberately NOT
    on every line (all products are per omdoos: it would sit on every line
    for a rare choice); a number off the step always brings the notice and
    its "houden". Per piece does matter on a line at whole cartons too (the
    customer's quote link then takes any number for it, his documents count
    it in pieces), and there the way in is a detour: a number off the step,
    "houden", then the number wanted. To put the switch on every line that
    can switch: `perPieceSwitch` returns `mobileCommercialEditable() &&
    perPieceChoice(id)`; `canKeepPieces` then never draws "houden" (the
    switch is the way out). "houden" also waits while its own line's number
    is typed (`typedLine` + `figuresWaiting`, cleared where the figures
    come back), so the 44 px button does not come and go per digit; the
    notice still shows at once. A press that removes the pressed control
    moves focus to what took its place (`keepPerPieceFocus`: the switch's
    chosen side, else "houden", else the quantity field when focus sat on
    the control; both controls carry `data-per-piece-line`). Desk: the
    remark and the switch stand in `.desk-per-row` UNDER
    `.desk-product__meta`, not in it - at 1070 px the product copy is only as wide as its widest unbroken meta (about 100 px;
    the table is 800 px in a 792 px wrap) and one more meta child gives the
    cartons a "·" that widens the column and pushes the name under the
    quantity field; `.desk-per` has inline-size containment and asks for
    96 px, so it never widens the column (looked at in a headless browser at
    1070 px, and the phone at 382, 669 and 867 px with hover none).
    `unitsPerStep` returns 1 for a per-piece draft line at once (the
    answer lags a press by 250 ms); `stepWhenRounded` is the step without
    the choice. `announceRounding` runs after every preview answer and in
    `adopt` (which now also clears `linePending`): a quantity the server
    rounds up that nothing announced (a picker line, a container's exact
    pieces on a quote made from a purchase order) gets the same notice;
    only on `perPieceChoice` lines and only while `mobileCommercialEditable`
    - a fixed version previews with today's step and is never rounded.
    `salesLineWithPerPiece` drops the key when a never-saved choice is taken
    back, so the draft is not dirty. `layoutKey` includes the choice. The
    typing pause, blur and Enter are untouched. Nothing here for the quote
    link: the server presents such a line as UNIT / step 1 there.
  - Product picker, selling (`enforceCartons()` true): a pick starts on one
    order step (`defaultQuantity`, also for a whole family), single mode
    snaps to it, and the carton notices show only for CARTON products. The
    sales screens use multi mode, which never rounds: its hint ends "Per
    stuk kies je daarna op de regel." only where the line offers it - the
    editor's `perPieceOnLines` (a priced line carries `perPieceChoice`, not
    a partner deal or container-cost draft) bound to `[perPieceOnLine]`,
    and a picked product that rounds; else "Aantal stuks per product; start
    op één doos." (an exempt document, an empty one, an older server).
    Buying keeps "Een halve doos mag bij inkoop.". Purchasing is unchanged.
  - Analyses "Minder dan één outer carton" lists CARTON products only.
  - Rollout: no production product leaves CARTON before the website build
    that sends `quantity` items is live - the older site drops or inflates
    a non-carton line when a customer changes an order.

### Translation workspace (Codex, 2026-08-21)
- Settings → translation workspace (`content-translation-workspace.ts`):
  site copy, legal pages and category texts per language, 8 languages,
  saved through the revisioned content-translation endpoints. The
  `website-sync-status.ts` badge shows the rebuild outbox state
  (NOT_CONFIGURED / QUEUED / TRIGGERED / LIVE / FAILED_OR_STALE) and keeps
  polling while Vercel builds.
- Products: `product-translation-editor.ts` (+ adapter) edits a product's
  name/colour per language against the strict-language contract;
  the publication editor lists every missing path before a family may go
  READY/PUBLISHED. Exports can be made per locale, strictly.
- Maat is not translated (owner, 2026-09-28): one `variantSize` for every
  language, edited only in the product editor (hint "Geldt voor alle
  talen"). No translation screen, gap, publish-fix row or AI brief asks for
  it (the website brief gives it as "maat (niet vertalen, ...)"), and a
  variant reads "Rood · 4.8*4.8cm". `texts[].variantSize` is never shown or
  edited but goes back as loaded on every write: the size-neutral backend
  returns null and ignores it, an older one keeps its rows.
  Deploy order: the backend size-neutral change (with the 2026-09-28
  migration) goes live first on Railway test and production; an older
  backend still demands a per-language size that no ERP screen fills in.
  Against it a `.variants.<v>.<lang>.size` issue reads "Maat van ... geldt
  voor alle talen ...; een oudere server vraagt die nog in FR" and a stray
  `products.<id>.size` export path offers "Maat aanpassen" (product editor),
  never "Vertaling aanvullen".
- Category saves carry the server `revision`; a stale one is refused
  with "Categorie is intussen gewijzigd" - reload, do not retry blindly.
- `unsaved-changes.guard.ts` protects the workspace from navigating away
  with dirty edits; `desktop-viewport.ts` keeps the workspace desktop-only.

### Portal (customer-facing, calm colours)
Quote view in the customer's language (texts from the backend bundle),
order-step rounding parity with the backend (`portalUnitsPerStep`: the
catalogue item's `unitsPerOrderStep` - the step the proposal is rounded
to, also for products already on the quote - else the quote line's (the
step it was last priced with), the carton content from an older server; a step of 1 never snaps or announces; an addition starts on
ten cartons for a CARTON product, one display or unit otherwise; the notice
names a display step with the existing `salesUnitsPerDisplay` key), the
per-line "{n} dozen" stays (logistics), digital signing, change
proposals with "wij kijken ernaar" status, PDF download. Terms/privacy
page NL/EN.

## Producten & voorraad (2026-10-17)
The area round on top of the redesign foundation (`work/redesign-products`,
contract `redesign/products/design.md` + `critique.md`).

- **Styles.** One partial per screen in `src/styles/products/`. The big
  screens' partials (`_list` through the empty `ProductListStyles`
  component at the end of the list's template, `_booking`, `_product-desk` +
  `_product-desk-kept`, `_product-phone`, `_stock`) are the `styleUrl(s)` of
  a component of their screen with `ViewEncapsulation.None`, so they arrive
  with the screen's lazy chunk: the initial bundle sits at its 1 MB error budget and
  every global byte counts. Only `_small-pages` loads globally (through
  `styles/products.scss`, one line in `styles.scss`). Every rule is scoped
  under its host element (`app-product-list`, `app-product-list-table`,
  `app-product-desk`, `app-product-view`, `app-stock-page`,
  `app-stock-booking-sheet`, …); kit classes are never restyled bare; each
  stylesheet stays under the 16 kB component budget. The components
  `ProductList`, `ProductDesk`, `ProductView`, `StockPage`,
  `StockBookingSheet` and the barcode page have no styles array. Each
  screen package touched only its own files; the PAGE_SHORTCUTS rows came in
  one commit of their own, so any screen reverts alone.
- **Producten list** (`product-list.ts`, desk table `product-list-table.ts`,
  presentational with a `ProductListTableHost` interface). State in the
  address bar (`product-list-query.ts`, node-tested): `?q=` (300 ms after
  typing) `&categorie=<id|geen>&status=aandacht|website|orderapp|inactief
  &volgorde=naam|naam-za|sku|voorraad-hoog|voorraad-laag|prijs-laag|
  prijs-hoog|kost-laag|kost-hoog&open=f12,p33`, defaults left out, read once
  and written with `Location.replaceState`. Desk ≥1360: photo · Product ·
  Voorraad · Onderweg · Kostprijs · Catalogusprijs · Marge · Publicatie ·
  actions; 900–1359 Onderweg folds under Voorraad with its date and the
  aandacht/Inactief pills sit after the name; 680–899 the phone rows in
  cards. The whole series head folds (never opens the lead). Aandacht counts
  rows with the filter's own predicate; "Alle" counts every product (as the
  subtitle and "x van y"), the category chips their products outside the
  Demoproducten fold. "Filters wissen" also clears `?q=` at once (cancels
  the typing timer). Keyboard: roving tabindex (`rovingRow`: the first row
  takes Tab once the focused one is deleted, folded or filtered away), ↑ ↓,
  → ←, Enter, E, ⌫/Delete, '/'. Phone: Voorraad and ⋯ in the bar, ios-search +
  filter sheet (Publicatie, Volgorde), category chips + Aandacht, the swipe
  rows laid out as `plp-row` (names never clamped; what is coming is the
  status pill). Search takes every typed word in any order
  (`shared/search-words.ts`), as Voorraad and the product picker do.
  Default order label: "Standaardvolgorde (voorraad eerst)".
- **What is coming: one status** (2026-11-10). `shared/product-incoming.ts`
  (pure) turns `SourcingApi.incomingStock()` (`GET /purchase-orders/
  expected-stock?arrived=true`) into `Incoming`: state, word, figure,
  date, every order behind it. Fixed words: **Besteld** (not departed),
  **Onderweg** (departed: status Vertrokken, or `shippedOn` has come),
  **Binnenkort** (departed and expected within `SOON_DAYS` = 14 days of
  today, either side), **Aangekomen** (received, stock not booked;
  detail "ontvangen dd/mm/jjjj · nog bij te boeken"; the backend lists it
  for 30 days after the receipt). The first arrival leads, by date and
  not by state (`arrivalOf`): what is here, then the earliest date that
  can still hold (`due`: today or later, or a departed container at most
  14 days overdue), then orders without such a date, departed first.
  `quantity` is the pieces of the orders of that first arrival, `later`
  the rest with `laterNote` behind it on the pill: the next date
  ("+12.000 · 15/01", "vanaf 15/01" when several moments follow), else
  the state those orders share ("+200 Onderweg"), else "meer" - never
  "later", which would guess an order of arrival. `total` is everything
  (the filter, "Leeg verbergen"); `compareIncoming` sorts by the same
  arrival. A past date is never printed bare: the pill
  drops it, the detail reads "verwacht sinds dd/mm/jjjj". `incomingSum`
  merges a series' colours (an order counted once). Against a backend
  without `orders` every order reads "Onderweg" and the figure is the
  total. `shared/incoming-pill.ts` (`app-incoming-pill`, variants
  `stack` desk tables, `phone` tinted pill with figure and date - from
  five digits the date moves to the word line, `inline`; `strong` =
  the row has no stock: filled and ringed; `link` = desk tables open
  the first order) draws it on Voorraad, Producten, the sales picker and
  a short sales line; the product page uses the same words in its own
  KPI and one bar per order. `expectedStock()` (no parameter) stays for
  Analyses. A failed call says so with a retry on Voorraad (tile /
  phone banner), Producten (warning line), the product page (KPI /
  bar; "laden…" while the call is out, "niets besteld" only after an
  answer) and the sales screens (see the picker bullet). Every notice
  stays, disabled, while its retry runs, and its phone retry is a 44 px
  target.
- **`product-figures.ts`**: `productMargin` (the desk rounding),
  `locationValues` (a level below zero takes its value off; the total on
  Voorraad is these locations added up), `totalsByProduct`, `locationSplit` (screens render one inline-block part
  per location, so a name never parts from its figure), `knownValueSum`
  (null when nothing has a cost: "—", never € 0),
  `locationStock` (Voorraadlocaties' line, on /stock's basis: active
  products, per level to the cent). Sums are unit-safe: quantities only
  within one product or series, euros across products.
- **Voorraad boeken** (`stock-booking.ts` model, node-tested;
  `app-stock-booking-sheet`): the only booking UI. Hertelling, Beschadigd,
  Te weinig, Demo, Verplaatsen (2+ locations); `parseCount` (whole, not
  negative, "1.000"/"1 000" = 1000); preview before saving; an explicit
  button. Hosts: ProductDesk/ProductView (pass their received containers),
  StockPage (stacked over the product sheet), the editor's Voorraad tab
  ("Verplaatsen", "Stuk / demo", `?action=damaged|demo`). Without
  `containers` the sheet loads them once for damage/shortage. `(booked)`
  carries kind, delta, location, containerId and the returned product.
  The sheet starts a fresh draft only when the host's kind or location
  changes; new levels alone keep the typed count, location and kind
  (`refreshBookingDraft`). Counts show as "6.000" (`countText`).
  Booking on blur exists only in /stock "Aantallen bewerken" (guarded,
  toast with Ongedaan maken that re-reads the live level and books back
  only while the booked figure stands on the server, reference "Ongedaan
  gemaakt") and the editor's stock tiles (text fields through
  `stockCellEdit`, so "1.000" is a thousand there too).
  `received-containers.ts` names containers with `containerName()`.
- **Families cache**: `CatalogApi.productFamilies({ maxAgeMs })`
  (`core/api/request-cache.ts` `cachedOnce`): opt-in 20 s reuse for the
  products screens (list, product page navigation, editor variant group,
  /stock); without options one request per call (a request in flight is
  shared); every CatalogApi POST/PUT/PATCH/DELETE clears it; each caller gets
  a `structuredClone`.
- **Product page, desk** (`product-desk.ts`): light hero card (no
  `.desk-hero`): photo, identity, series chips with all-location totals
  (ProductView's `memberStock`: one `stockLevels()` request for desk and
  phone, patched after a booking, each product's `stockQuantity` when it
  fails), strip of six figure buttons; cards in two
  self-stacking columns from 1200 (`ng-template`s placed by a media signal),
  one column below in a fixed order; Prijs & marge flow (3 + 2 below 1360),
  Omdoos & logistiek its own card (facts in two columns at 900–1199),
  Afspraken folded to 136 px; Documenten summarises managed product photos
  in one row. Keys E, B, ⌥ ← / ⌥ → (off while a photo lightbox is open; not
  listed on /products/new, `PageShortcutSet.except`). Ids
  `pd-price`, `pd-stock`, `pd-web`, `pd-agreements`, `pd-media`, `pd-issues`.
- **Product page, phone** (`product-view.ts`): `app-ios-nav customLarge`
  with the product as its hero card (`pph-card`, 2 × 2 figures), the page
  root `.ios-page.pd-phone` with the bar and every sheet as direct
  children; back from `NavHistory` (capsule, a circle when condensed, which
  is when the card's h1 has gone under the bar; Bewerken becomes a pencil
  circle then); inset sections incl. a read-only
  Website & publicatie (`publication-groups.ts`). No Bewerken dock. Ids
  `product-overview`, `stock-card`, `product-core`, `product-packaging`,
  `product-media`, `product-agreements`, `product-publication`,
  `product-issues`.
- **Voorraad** (`stock-page.ts`): value summary (Waarde tegen kostprijs over
  all locations, per location, Onderweg, Zonder kostprijs), location
  segment, Categorie ▾, Leeg verbergen, kit table with `--wk-cols` bound by
  the component (B4 column sets), group rows with their € value, demo fold
  with its own value (the parts add up to the total), units per product;
  roving tabindex on the rows. Phone rows: line 1 "{n} kleuren" + dots +
  fold chevron (or kleur · SKU), line 2 the location split and the value;
  a ⇄ circle with 2+ locations. `?locatie=&q=&categorie=`. /stock and the screens below it light the Producten phone tab;
  its back falls back to "‹ Producten". The Onderweg tile is a filter
  (`onwayOnly`, in the address as `?onderweg=1` so Back from a purchase
  order returns to it; `onwayShown` = applied only while an answer is in
  hand; phone: chip "Onderweg · N" right after "Alle", and "Alle" is lit
  only when no chip of the row cuts the list and clears them all):
  only products with something coming, one list, first arrival
  first; its N and M are counted from the rows the page shows. The
  status pill sits in the Onderweg column (≥1360), under Totaal (below)
  and in the phone end column; the product sheet has one tile per
  purchase order. Search knows the series name. Inactive products stay
  off this page, also when something is coming for them (Producten
  shows them).
- **EAN-codes**: Vrij (chip grid with × + undo; phone cells) and In gebruik
  (`features/settings/barcode-usage.ts`, node-tested, built from
  `catalog.products()`).
- **Cross-area note (Analyses):** Analyses › Voorraadwaarde multiplies
  `product.stockQuantity` (the warehouse only) by the cost; Voorraad › Waarde
  tegen kostprijs uses every location. They differ by the sales points'
  stock; the Zaltbommel cell of the Voorraad summary equals the Analyses
  figure. The Analyses area should switch to all-location levels.
- **Product bewerken** (`product-editor.ts`): its CSS lives in the global
  `styles/product-editor-workspace.scss`; the first block there holds the
  hero, canvas and rail base rules moved out of the component (P7a, no
  visual change), so the id-scoped rules after it win by order. The
  component's styles may only shrink (now under 16 kB). Every global byte
  counts: the initial bundle is at 989 kB of its 1 MB error budget.
  - Desk toolbar (from 1024, `.editor-toolbar`, 52 px): crumb
    "{productnaam} ›" to the product (max 240 px, full name in its title;
    "Producten" for a new product), h1 "Bewerken" with the save status
    stacked under it at every width; stepper "Kleur i/n" ("Product" for a
    single product); no Bekijken button.
  - Hero: photo, identity (eyebrow "{categorie} · {SKU}", chips status,
    "● kleur · maat", "Niet opgeslagen") and `.pe-strip` with five
    `.pe-fig` buttons: Voorraad, Kostprijs (opens the Kostprijshistoriek),
    Verkoopprijs ("bewaard € x" on its own line while `savedPriceDiffers()`),
    Marge (live from the draft), Publicatie. One row from 1400; below that
    the strip is a second row.
  - Grid: compact tab rail 192 px from 1024 (no descriptions), the summary
    rail (`.editor-rail`: Kostprijs & marge, Omdoos, Nog in te vullen) from
    1400, today's 206 | 1fr | 270 with descriptions from 1800;
    Basisgegevens two-column only from 1800.
  - `sectionSaveHint()` is null for Basisgegevens, Omdoos, Inkoop and
    Verkoopprijs (no note); Voorraad shows the chip "Bewaart meteen" on the
    desk (the sentence is its title; the phone keeps the sentence).
  - Phone: glass bar with the kit's capsules ("‹ Product", folding to a
    circle for names over 16 characters: `phoneBackCompact`), the name
    over "Bewerken", Acties; one compact identity row (photo, kleur ·
    maat, SKU with the colour arrows, "per {unit}" and "voorraad"
    figures); the four tabs in the stacked segmented look. The dock is
    unchanged.
- **Catalogusteksten links**: the Catalogus PDF studio (under
  Documenttaal) and Instellingen › Catalogusdata both open
  `/catalog/texts` with a `returnTo`.

## Gotchas learned the hard way

- A button that is `[disabled]` while saving goes off at the next render only: a double click runs its method twice.
  Every method that writes returns at once while its own write runs (`if (this.saving()) return;`, 2026-12-22).
- A plain `<input type="date">` sends a change per typed digit (the years 0002, 0020, 0202) and none at all halfway:
  a page that writes that back wipes the typing. Read it through `typedDay()` (shared/date-field.ts: null = not
  finished) and bind `?? ''`, never null. `app-week-field` keeps what is typed until the field is left.
- A save refused for an empty field puts the focus in that field. A control that is disabled during a save loses the
  focus to `<body>`; `Sheet.hold` (shared/ui.ts) gives it back in every dialog on a computer.
- The page header starts lower while the strip of open tabs is in view: a drawer under it takes its place from
  `drawerUnderHeader()` (shared/workspace-layout.ts), never from a fixed `top`.
- `DesktopViewport` keeps the screen's answer while the browser prints: the width of paper is no window.
- Initial total after that round: 997.16 kB on `main` (994.76 before); the build stops at 1,000 kB.
- Angular dev server + wholesale file rewrites: scoped component CSS can
  go stale - restart `ng serve` when styles mysteriously stop applying.
- `showPicker()` needs a visible input on iOS; date/week fields overlay a
  transparent native input on the button instead.
- iOS Safari snaps near-miss taps to the nearest button (the "phantom PDF
  downloads" mystery).
- Actions that depend on loaded data must wait for it: the new-order
  sheet decides "no customers yet → add form" only after loading -
  deciding on an in-flight empty list opened the wrong flow.
- Never trust `sessionStorage` auth outside `api.config.ts` helpers.
- `Location.replaceState(path, query)` without a third argument wipes the entry's
  router state: pass `this.location.getState()` (see "A refused back"), and never write
  another path than the router's into the address bar.
- A field's editability or visibility never follows the draft value that same field edits.
  The series identity in `product-publication-editor.ts` (Vaste koppeling & URL) closed itself
  on the first typed character of the URL (2026-11-10): `canEditProductFamilyIdentity(draft,
  saved)` reads the SAVED series (the `savedFamily` input), so key, URL and variant codes stay
  open in any order until the finalising save succeeds. Around it in `product-editor.ts`:
  `save()` plans the identity first (a refusal carries `field`, `showIdentityField` jumps to it,
  server refusals are put in the form's labels by `identityRefusedByServer`), asks "URL
  vastleggen?" once, and `persistFamilyDraft` takes a finalised identity into draft, baseline,
  the `families` list and the product's own key and code at once (`adoptFinalizedIdentity`);
  when the rest of that save is refused the message reads "Vaste koppeling & URL opgeslagen ·
  <reden>". A photo save, a linked or unlinked colour and a copy keep the identity that is
  being typed (`keepTypedVariantKeys`, `keepTypedIdentity`). A series made by linking colours
  is in the same no-URL state as an imported one (`model-<id>-<id>`). Same rule for the
  colour's name field (`setProductColour` keeps `customColour`, reset per product).
  A refused finalisation, or a 422 on the ordinary series PUT, fetches the series once
  (`seriesChangedElsewhere`): when its identity differs from the copy the request was built
  from (finalised in another tab, a lost answer, a colour copied in), `mergeFamilyPhotoState`
  takes it over and the message points at no field; "is gewijzigd; verwacht" is never a key-field
  error. The server finalises only a series stored as concept on every channel: a channel the
  form puts on Concept (or a stored READY, shown as Concept) is saved first
  (`conceptBeforeIdentity`); one still on live is a local message at its select. A wiped URL or
  code of a saved series is null, like the saved value; the tags field keeps its typed text
  while it means the draft's tags.

## Jaarinventaris (2026-10-09)

The yearly stock count and the year-end closing stock with its value for the
accountant, under "Producten & voorraad". The backend computes every figure
(FIFO per receipt lot at acquisition value, never the Enrosed kost); these
screens show them, collect decisions with a reason and build the writes.

- **Routes** (all under `/stock`, so the Producten group and tab light up):
  `/stock/inventaris` (hub, query `jaar`), `/stock/inventaris/telling/:id`
  (count session, query `boeken=1` opens the booking sheet) and
  `/stock/inventaris/afsluiting/:id` (closing, query `stap` =
  `tellen|datum|waarde|apart|afsluiten`, fragment = the row a notice names).
  The Voorraad sidebar link matches its path exactly so it does not light
  together with Jaarinventaris.
- **Files.** `core/api/inventory-models.ts` (the server's types, verbatim)
  and `inventory-api.ts` (`refusalCode` / `refusalDetails` read the `code`
  and `details` of a 409). In `features/inventory/`: the pure modules
  `inventory-count.ts`, `inventory-closing.ts` (node-tested) and
  `inventory-unit.ts` (the one adapter to `productSalesUnit`; no screen
  builds its own unit word); `inventory-page.ts` (hub); `stock-count-page.ts`
  with its three sheets; `stock-closing-page.ts` (shell) with the five
  `closing-step-*` components and their sheets. Area CSS: `styles/
  inventory-count.scss` and `inventory-closing.scss` (`inv-*`); the hub and
  the shell keep their own layout classes (`inv-hub`, `inv-shell`) in the
  component.
- **Count.** Nothing touches stock until "Telling boeken". Every line save
  carries the line's `revision`; a 409 `REGEL_GEWIJZIGD` becomes the conflict
  dialog and "Vervang" resends with the server line's revision. The session
  reloads every 20 s and on focus while open; per line the higher revision
  wins. A difference an unshipped invoice or an unbooked container explains
  is solved in that document, not with a reason. A correction counts only
  the products added to it.
- **Closing shell.** It owns every API call. A CONCEPT is opened with
  `recompute` (after the plain read that tells the status), a final closing
  is read. The steps take `view` and `busy` and only emit; every server
  answer is a NEW `ClosingView`, which is also what closes their sheets, so
  after a refused save the view stays untouched and the sheet stays open.
  After `saveOpeningLayers` and `retireOpeningLayer` the shell recomputes
  (the server computes nothing there). Finalize sends the `dataSha256` of
  the view on screen; `CIJFERS_GEWIJZIGD` and `GEBLOKKEERD` toast and
  recompute, `DEFINITIEF` reads the stored rows. "Corrigeren (nieuwe versie)"
  navigates to the new concept.
- Do not make an ancestor of a step a size container or transform it: the
  steps render their own sheets (trap rule).
- **Wording** (owner rules): Aanschafwaarde (never Kostprijs), Waarde per
  stuk, Waardevermindering (never Afwaardering as a label), Product, Excel,
  Concept / Definitief, "Volgens systeem", "gewijzigd", "de
  voorraadgeschiedenis", Afspraak, and "Bank- en betalingskosten
  ('Bijkomende kosten')" where it names what stays out of the value.
- A phone gets the hub, the count and a summary of the closing (totals, Nog
  te doen, Aandachtspunten, the two files); valuing and finalising need a
  desk (`DesktopViewport.active()`).
- Rollout: backend first. A new ERP on an old backend shows the hub with a
  load error.

## Account-led banking and manual invoices (2026-10-13)

- Superseded on 2026-10-16 (see "Bank cockpit and Kasprognose"): Bank opens
  the cockpit, and Transacties without `account` is one stream over every
  active account (each row names its account, the Saldo column is the total
  of the active accounts). The old `tab=movements&account=...` URLs still
  open one account's register.
- Allocation starts with local documents (costs, sales invoices, purchase terms),
  then existing recorded payments, then missing documents (manual or Odoo/Peppol).
  Purchase terms are expected budgets, not invented invoices; original currency
  is explicit, and commercial invoice attachments can be opened for reference.
- New local costs using a bank transaction call the atomic `cost-registration`
  endpoint with a stable UUID and exact request body. Unknown outcomes keep that
  operation for replay; conflicts reload the existing registration. Files upload
  after a confirmed cost. Never fall back to separate create+payment calls.
- Preserve signed amounts, source authority, existing payments and the aggregate
  two-cent matching tolerance. Only unlinked transactions may acquire a new link.
- Focused validation: `tests/bank*.test.mts`, `tests/cost*.test.mts`,
  `tests/finance*.test.mts`, payment-preference and receipt-account tests.

### Linked document navigation and phone finance (2026-10-13)

- Bank rows open their linked cost, sales document or purchase detail directly;
  more actions have a separate button. Resolve actual saved relationships from
  all cost/purchase payments, deduplicating by document. Multiple documents
  offer a chooser. Imported references never imply a link. On missing/failed
  sources, refresh and check sourceErrors; ignore late responses after leaving.
- Phone bank registers use compact account summaries and document-labelled rows;
  period filters and selection totals remain available. Odoo errors stay visible
  through the connection disclosure. Cost detail has an explicit return trail,
  and editing/payment sheets temporarily replace its phone overlay.
- Mobile navigation uses full subsection labels. Negative supplier credits use
  signed settlement status; do not label an unpaid credit as paid.

### Allocation readiness and paid-cost reuse (2026-10-14)

- Selecting a local document replaces the picker with its preview and focuses
  the heading. The persistent footer explains every blocked action and exposes
  source retry on both local-document and existing-payment tabs.
- A fully paid ordinary cost with exactly one free, same-direction matching
  payment offers “Bestaande betaling koppelen” directly. Submit uses existing
  payment IDs through `linkPayments`; it never creates another payment. Multiple
  matches require explicit selection; historical bank links must first be detached.
- `canLinkLocal` remains the new-payment guard. `allocationReady` composes the
  established routes with source, busy and current-bank checks. Reuse keeps the
  original payment amount and the aggregate two-cent tolerance.

- Settled-cost allocation previews use actual recorded payment amounts even when
  they do not match the bank. Never substitute the bank amount as an existing
  payment: that hides registration mistakes behind a false zero difference.
  Ambiguous/missing payments show no assumed amount; show each recorded payment
  and bank-link status. The original matching guard remains unchanged.
- Bank transaction rows omit the repetitive Odoo badge; source metadata, sync
  controls and the detailed provenance remain available.

## Bank cockpit and Kasprognose (2026-10-16)

Kosten & bank now opens on the bank, every bank transaction has its own
detail, and Analyses gained a cash forecast (Kasprognose). Both pages draw
the expected balance per day from one pure module. Owner choices: Bank
replaces the Overzicht and keeps every figure it had; the forecast lives in
Analyses, with only a short Kaslijn in Kosten & bank; a payment follows the
bank when it is linked, and the screen says what changes first. Backend
counterpart: "Kasprognose en bank (2026-10-16)" in the backend AI-CONTEXT.

### Places and addresses
- `FINANCE_NAV` (finance-sections.ts) drives the desk sidebar, the phone tab
  bar (Bank · Transacties · Betalen · Ontvangen · Kosten; Rapportage behind
  `⋯`) and the keys 1-6. Bank = `view=bank` (`tab=accounts`, the default, so
  `/costs` is the cockpit); Transacties = `view=bank&tab=movements`, with
  `account=<key>` for one account. `financeNavOf` picks the active place.
  Counts (`FinanceShell`): `bank` = accounts without a reading plus stale
  readings, `transactions` = lines to link on active accounts (both
  directions, booked lines excluded). Under Transacties the desk sidebar
  lists every active account (`FinanceShell.accounts`: balance, "{n} d oud",
  its own count) when there are two or more. With exactly one active
  account Transacties is that account (Emre, 2026-10-16): no account row,
  its balance and age stand under Transacties (warn after 14 d), Transacties
  without `account=` shows its card and the phone sub line names it, and a
  transaction's sub line leaves the account out (an archived account's line
  still names its own).
- `line=<id>` (finance-url.ts) opens a transaction on every section: the desk
  inspector (424 px for a line, other kinds keep 360) or the phone sheet. It
  wins the inspector over `cost`/`container`; closing removes it; links and
  toast actions push it, so Back returns. `weeks=4|13` is the Kaslijn's span
  (8 is the default and never written).
- Keys `s` Splitsen…, `c` Boeken als…, `u` Koppeling losmaken, `o` gekoppeld
  document openen work on Transacties and the detail only; `Enter` opens the
  detail, `l` links the best match.
- Analyses: `/analyses` redirects to `/analyses/cash`; Kasprognose is the
  first tab, Website reads "Bezoekers", the desk sidebar shows a "nieuw" pill
  until the end of 2026, Meer lists it first.

### Bank cockpit (`bank-cockpit.ts`, `bank-panel.ts`)
- Desk: the total tile "Op de bank" (all active accounts, "Vandaag · Deze
  week"), one card per active account (`bank-account-card.ts`: IBAN, 30-day
  sparkline, source, "{n} te koppelen", "telt niet mee in de kasprognose",
  `⋯` with the four account actions plus "Telt mee in de kasprognose"), the
  Geld strip (the old Overzicht tiles Te betalen / Te ontvangen / Uitgegeven
  deze maand / Btw dit kwartaal with every sub-line), the Kaslijn, and
  Transacties beside the rail. The rail starts with "Vooruitblik" (the
  equation, `vooruitblik-equation.ts`; moved there so the first transactions
  stay above the 1440×900 fold), then "Vraagt aandacht" and "Laatst geboekt".
  The phone Bank tab shows the same as hero, account carousel, 2×2 widgets,
  Kaslijn card, "Te koppelen", attention, recent and a Rapportage cell.
- `OdooSyncState` (odoo-sync-state.ts, provided by CostsPage beside
  FinanceState) owns the Odoo import: status, `syncBank()`, the result toast
  ("Import afgerond · {n} nieuw · …", warn with "Details" when incomplete) and
  `attention`, which adds the warn link "Odoo: controle nodig ›". The
  toolbar button, the phone `⋯`, the status bar and the Odoo-verbinding
  sheet all read it, so an import still refreshes the bank after the sheet
  closed.

### Transacties and the transaction detail
- Belgian structured references (2026-12-20). The server supplies `SalesOrder.structuredReference` for newly issued
  invoices. The invoice and receivables inspector let staff copy it. The receipt's own `reference` remains the text
  actually received. `shared/structured-reference.ts` recognises standalone BBA numbers and checks the last two digits.
  `sales-remittance.ts` resolves incoming references before scoring by amount or name. Unknown, conflicting or damaged
  references stay for manual review and bypass AI. A matching existing receipt takes precedence over a new booking.
  Repeated references and partial payments require review. The cash forecast only discounts the specific invoice
  with an unambiguous receipt for its full outstanding amount. Matching itself never writes a payment.
- One stream over every active account (newest first), day groups with
  "Saldo einde dag", a Saldo column (`FinanceState.running` =
  `runningBalances`: the total of the active accounts, or the account's own
  with `account=`; "Saldo onbekend vóór {dd/mm}" before a manual account's
  first reading). Status chips Gekoppeld / the booked label / Suggestie /
  Te koppelen, "In € · Uit €" without internal transfers, a first row
  "Betalingen zonder transactie ({n})" whose "Transactie zoeken" prefills
  dir, ±5 days and the amount.
- `bank-suggestions.ts` (pure, node-tested; the caller hands in
  `bankAllocationTargets` per line): candidates are documents, terms and
  free payments in the line's direction; score amount ±€0,02 +40, PO /
  invoice / reference in the text +30, name +20, still open +10, existing
  payment within 10 days +10. Suggestie from 70 with a matching amount;
  exact = one text signal and no other candidate at 50 or more (only exact
  ones go into "{k} exacte suggesties koppelen", `bank-sheets.ts`, linked one
  by one in booking order, stopping at the first refusal). An outgoing line
  whose counterparty went to costs of one category at least twice in a year
  suggests "Kost · {categorie} · zoals de vorige {n} keer" (never exact).
- Bank matching with Claude (2026-12-08, `bank-match.ts` pure,
  `bank-match-state.ts` provided by CostsPage, `core/api/bank-ai-api.ts` for
  the backend's `/api/bank-ai`): a name also counts without its legal form or
  cut off by the bank (`partyMatches`; a container term found only that way
  reads "naam lijkt op", never exact); a card payment's merchant feeds the cost
  pattern; the incoming Odoo bills of "Nieuw in Odoo" (EUR, the line's amount,
  the line 5 days before to 120 days after the bill, none for a counterparty
  that paid a container) are candidates that open the transaction on Peppol /
  Odoo with the bill chosen, with a dashed "Suggestie dd/mm" chip in Facturen
  and the line preselected in "Registreren bij transactie". For an open line
  no rule places, `BankMatchState` asks the server (12 questions per page
  load, one at a time, stops at the first failure, never a toast; at most 25
  candidates from `aiQuestions`, keys like `cost:12`, `container:7:SUPPLIER`,
  `odoo:88`); the server asks Claude without amounts and stores the answer. A
  pick shows ("AI · naam lijkt op · bedrag exact", "Bekijken", "Niet juist",
  "Wat ziet Claude?") only while its key is one of the line's own fresh
  candidates. `exact` (and so "Koppelen", "Koppel n") needs a link target:
  never a bill or a pick. Nothing here links, books or creates a payment;
  accepting is the existing `linkLine` or "Registreren en koppelen".
- Factuur lezen met AI (2026-12-10, `core/api/invoice-reading-api.ts` for the
  backend's `/api/invoice-reading`, `invoice-match.ts` pure, `invoice-reading-state.ts`
  provided by CostsPage): only on his act (a drop anywhere on Kosten & bank or on a
  transaction detail, "Kost uit bestand", the '+' photo, the home '+' photo via
  `FinanceState.takeIntakeFiles`, a file put into a new cost sheet, "Opladen…" at a
  transaction, "Factuur toevoegen…" of a container part) one file goes to Claude, which
  only reads it; `proposeInvoice` ties it to Aan wie (VAT number, IBAN, name), a container
  (PO/alias/container number printed, else the supplier's one open order) and its likely
  payee, a free bank line (amount 50, reference/number 40, IBAN 30, name 20, day ≤ 10; a
  pick needs 60 and a 15-point lead, EUR only) and an existing cost (same number + party or
  amount). The popup opens prefilled (cost, cost on its transaction with the bank's amount
  unless the totals agree, the existing cost with the file queued, Inkoop's invoice sheet
  via `InvoiceSheetAction.prefill`, or a recommendation card in the transaction detail);
  `app-ai-fill-note` (shared) says "Ingevuld uit … — controleer even" with reasons and
  warnings, read fields carry `is-ai` until edited. Several files: "Facturen lezen"
  (`invoice-reading-sheets.ts`, read one by one). Never saves or links by itself; without
  reading (no key, error, cap) everything opens as before plus "Niet automatisch gelezen".
  A new Aan wie takes the invoice's VAT number/IBAN/country after the save (PUT
  cost-parties). Container invoices on Kosten & bank save through `container-invoice-save.ts`.
- Factuur boeken (2026-12-17, replaces the flow above where they differ): ONE popup `cost-sheet.ts` for every entry
  (drop, "Kost met document", '+' photo, home '+' photo and the tile "Kost boeken" without photo, mail "Boeken",
  "Opladen…"/drop/"Gebruiken" at a transaction, "Facturen lezen" Openen, cost menu). `handleFiles`/`readForLine` open it
  AT ONCE with the file (`CostNoteEntry.readFile`) and the popup reads it itself; a proposal from Facturen lezen comes as
  `CostNoteEntry.proposal`. No progress card, no container recommendation, no `ContainerInvoiceHost` any more. Desk
  (popup >= 720 px, container query, so his 866 px browser pane too, 720 to 899 px a little tighter; sheet
  min(1180px, 94vw)): form left, `invoice-document.ts` right (PDF frame from a blob URL `#navpanes=0`, photo as
  img, file chips, "Toevoegen", drop; no document: drop area + `app-mail-invoice-card searchKey="sheet"`,
  searched once by itself through `MailInvoiceState.searchFor`, deep false); tab "Gelezen n" = `invoice-facts.ts`
  (every fact grouped, lines table, copy on IBAN/mededeling/number, doubtful amber). Phone/narrow: one column, the
  document behind the row "Factuur bekijken" (`showDocument`: it starts at its top, the form comes back where he left it,
  "Apart openen" gives a phone its own PDF viewer). A read invoice fits 1070 x 800 without scrolling (checked).
  Order: AI line ("Ingevuld door AI", "n gegevens ›"; "Nieuw bestand lezen" only for a file not read yet, "Opnieuw
  lezen" after a failure "Niet automatisch gelezen"), one amber box of at most 3 lines (server `checks`, doubtful fields
  no check names already, another IBAN than the known one while unpaid, invoice vs transaction, credit
  note/sales/other, container VAT, regime conflict, "Lijkt al geboekt"), "Deze factuur staat al geboekt" (cost or
  container invoice; Openen, "Die kost koppelen" on a transaction, "Toch als nieuwe kost"), Leverancier (combo of Aan
  wie + Leveranciers = `FinanceState.invoicePartySuggestions`, fact line "Bekend · NL0012…B01" / "Nieuw · land" /
  "Leverancier · land" / "Komt in Leveranciers" / "Bekend als Ea Ncode.Nl"), Waarvoor chips (`invoice-purpose.ts`: Kost, Goederen, Vracht &
  douane, Keuring, Investering) with beside them Categorie (+ fair chips, + the one-line fair question for an unknown
  organiser), Container select (own open first, then live ones, "Zonder container"; always in view for
  Goederen, Vracht & douane and Keuring, `startContainer`: printed on the invoice, the supplier's only open one, or for
  freight and inspection the one open part of exactly this amount is chosen; several of his own, or an invoice that says
  it is for a container, asks, amber; else "Zonder container" with the category it books on beside the label) or
  "Afschrijven over" years; Excl. btw | Btw select | Totaal; Factuurnummer | Factuurdatum | Vervalt op; payment row
  (on a transaction "Betaald met transactie dd/mm" + Wijzigen; else Nog te betalen / Al betaald + date + "Transactie
  kiezen"; a likely transaction from the reading is OFFERED in violet with "Koppelen", never linked by itself); "Meer"
  (Btw-regeling block, Kanaal/beurs, Betaalreferentie, Notities; summary names what differs). Foot: what Boeken does,
  or the one thing missing (Boeken disabled). Violet (`is-ai`, `.ks__ai`, chips) = filled for him by the reading or a
  known name until he edits it (`touched`); `is-doubt` amber.
  Money (`invoice-money.ts`, pure; proof script outside the repo in work/kosten-ai/checks/fe-popup/money-proof.mjs):
  state {excl, incl, pct, split, totalFixed, totalGiven, onBank}. ONE source in `cost-sheet.ts`: `own` is what the invoice
  says in euro, as read, typed or stored; `money` (what he sees and books) is computed from `own` and the linked
  transaction (`bankRole` total/part/ask/off, `moneyOnBank`). Linking a transaction, "Wijzigen" and "Wat boek je?" write
  no amount: never add a second copy of the figures (the copies of 2026-12-17 brought old amounts back). `onBank`:
  excl. typed while only the transaction gives a total, so the VAT is the difference there. The field he types in shows
  exactly what he typed until he leaves it (`typing`), and whether the total is held is settled at his first key. A
  container invoice in euro is the same total (`cAmount` is computed), only dollars and yuan keep a figure apart. Excl. is the main figure: a typed excl. or its rate moves the
  total; a total that a transaction holds (`totalFixed`) or that was printed or typed (`totalGiven`) stays, and a rate
  moves excl. A receipt, an exempt or out-of-scope invoice is booked at what was paid (incl., its VAT included); verlegd
  at excl.; import VAT at the printed VAT alone, never stretched to the bank (amber names the rest). Missing totals come
  from the rows of the VAT summary; only a total and no rate anywhere: the rate is asked ("Kies het btw-tarief"), never
  0 %; foreign VAT without a rate is cost in full. Excl. + VAT below the total = a charge outside the VAT (the printed
  VAT stays); above it = an advance taken off (the invoice is excl. + VAT). A regime change rebuilds the amounts from the
  reading while he did not touch them. Stored: a typed excl at a plain rate stores no amountInclEur; a printed, typed or
  bank total is stored with a rate that explains it (effective rate, 2 decimals, for a mix). Another currency: on a
  transaction the bank is the euro total and excl follows the invoice's proportion; off one a printed euro total is used,
  else he types the euro. The server allows the rounding of a two-decimal rate (excl x 0,00005 + € 0,02) for every rate,
  as `storedOf`/`serverProblem` do.
  A transaction of another amount than an invoice in euro (more than 5 cents) never rewrites the invoice: the popup asks
  "Factuur € x, transactie € y. Wat boek je?" (`gapChoice` holds only his answer): "Hele factuur,
  deels betaald" books it whole and then links the transaction as the part it paid (`linkPart`, cost-payment; a larger
  transaction opens for his own link), "Alleen € y" books the paid amount in the invoice's proportion. On a stored cost a
  smaller transaction is a part paid without asking; import VAT on a larger transfer books the VAT whole and opens the
  transaction after that. An invoice in another currency asks only when the transaction is more than a tenth off.
  One popup per opening (`FinanceState.costOpening`, `@for` in costs-page), so nothing of an earlier invoice stays; a
  second file read first puts back what the first one filled (`unread`, `READ_KEYS`, `forgetReading`), taking off the
  file whose reading stands there (`filledFrom`) does the same. Another invoice number: the facts of the paper he
  corrected (`PAPER`: name, dates, number, amounts, rate, regime) go too, his own choices (Waarvoor, container,
  categorie, omschrijving) stay; a Waarvoor he picked keeps its own category, kind and years (`mayFill`). A reading that
  was overtaken is dropped (`readTicket`). "Deze factuur staat al geboekt" is looked up live with the number in the
  field (`invoice-match.bookedCostOf`), also after a save without an answer (`unsure`: the list is asked again before a
  second POST). "Lijkt al geboekt" compares the figures on screen and the numbers without signs
  (`cost-suggestions.sameInvoiceNumber`, also inside an old bank text; 2026-12 is not 2026-1); two other numbers on two
  other days are two invoices. A check or doubt of the reading disappears once he changed that field. "Facturen lezen" matches a row again when it is opened.
  The Btw select = rate and regime in one (21/12/6/0/Ander tarief…/"6 % en 21 %"/Btw verlegd/Buitenlandse btw/
  Vrijgesteld/Niet in de aangifte/Invoer-btw/Bonnetje zonder factuur); verlegd picks EU_GOODS/EU_SERVICES/
  NON_EU_SERVICES from country + purpose and asks the country inline only when unknown. Booking confirms the regime;
  it stays "te bevestigen" only when the reading/rule was unsure and he did not touch it, or the fair question stands.
  A known name fills category, rate and regime also on a transaction (at open and on pick). A card payment's party
  is the merchant (`bankTextOf(line).title`), the printed name wins over both.
  Purposes: Goederen without container = cost, category GOEDEREN (new in cost-categories), costKind GOODS, supplierId;
  a goods supplier that is not in Leveranciers yet (also one Aan wie knows from the bank) is created there at Boeken
  (`SourcingApi.createSupplier` with the reading's address, e-mail, phone, currency). Picking the category Goederen picks
  the purpose; a cost of that category without a kind counts as goods (grid 81/86, here and on the server). Vracht/Keuring without container: cost TRANSPORT/ANDERE. With a container the
  popup shows only Container, Bedrag + EUR/USD/CNY (+ In euro), the Afspraak comparison, number, date, Notitie;
  Boeken = `saveContainerInvoice` (now returns the PurchaseInvoice; payee SUPPLIER/LOGISTICS/SEPARATE) with the file;
  on a transaction an equal euro invoice is also paid + linked (`POST /bank-statements/{id}/purchase-payment` with
  invoiceId), otherwise `FinanceState.containerToLink` is set and the line opens for its own linking step. A credit
  note cannot be booked here. Kept: bank registration retry (a pending one re-sends exactly `costBankCreatePending.cost`),
  Odoo lock (amounts, date, party, number read-only; regime via Meer), TICA redirect, duplicates, document rule.
  PUT sends supplierId 0 / paymentReference '' only to take a stored one off.
  Names: Odoo cuts them ('Ea Ncode.Nl'). `partyByKey`/`costPartyLookup` also find a stored cut name by its whole
  spelling, a proposal takes the printed name (`isCutName`), and at Boeken `FinanceState.mendedParty` renames the stored
  entry first (PUT cost-party, the server renames its bookings along), so no second name appears. The bank text is never
  the invoice number: `invoiceNumberIn` takes one only when the text names it ('FACTUUR 3024508'). A copy of a cost
  keeps neither the due day nor the payment reference.
- Extra AI op Bank en Transacties (2026-12-10, `core/api/bank-assist-api.ts` for the backend's `/api/bank-assist`,
  `bank-assist-state.ts` provided by CostsPage, `bank-assist-cards.ts` for the three pieces). Claude is asked only on his
  act, one request at a time, ≤ 25 lines: "Wat is dit?" in a transaction's hero (offered on a cryptic line, `crypticLine`,
  and on a line still to link without any match) shows one Dutch line, the merchant and "privé?" / "bankkosten?" pills;
  answers are cached per tab (`sessionStorage['enrosed.bank.assist.proposals']`, keyed `lineId:hash(counterparty+reference)`);
  `proposalFor(lineId)` is the seam for a later "Factuur zoeken in je mail". NO booking from a proposal: the owner
  ruled (2026-12-10) a cost needs its invoice, so the planned "Zonder factuur boeken" sheet was dropped. "Vraag het je
  bank": a field under Bank's account card with three example chips, and the Transacties search (desk toolbar and phone
  field): text that `isBankQuestion` (ends with "?" or starts with hoeveel, wat, welke, wie, toon, laat, wanneer,
  grootste, som) filters nothing and Enter asks it; Claude gets only the question, today and the Aan wie names, and
  `bank-question.ts` (pure) computes the answer over the official lines of the active accounts plus the linked costs'
  party/category (internal transfers and cancellations left out); "Toon in Transacties" only when one word, no
  parties/categories/amounts and not "linked only". "Opvallend" (`bank-oddities.ts`, pure, no AI) in Vraagt aandacht:
  double payment (≤ 10 days; two card payments only same/next day; last 60 days), higher than usual (> 2× the median
  of ≥ 3 earlier payments in 12 months; never a container counterparty), a card subscription in ≥ 3 of the last 4
  months without a vaste kost (opens the recurring sheet prefilled); at most 3, "Klopt zo" in
  `localStorage['enrosed.bank.oddities.dismissed']`.
- Factuur zoeken in je mail (2026-12-10; one search, one card since 2026-12-17). `core/api/mail-invoices-api.ts`:
  `status`, `find(query, words)` (GET `/api/mail-invoices/search` with raw `name`/`ref` (≤ 8), `amount`, `day`, `deep`
  and, for an older server that knows only those, `words`), `match(lines)` (POST `/match`, ≤ 150; older server 404),
  `file` (also `attachmentId`, and `partId=mail` = the mail itself as a PDF made by the server). `mail-invoice-state.ts`
  (provided by CostsPage, no AI): `lineQuery(line)` (names raw: typed, "Wat is dit?" merchant/party, the Aan wie in the
  bank text, the repaired bank title, the counterparty unless a card line; refs: the clean mededeling (bank-text sub,
  not on a card line) and the raw reference; amount; bank day), `costQuery`, `searchFor(key, query)` (the one way in;
  `mailWords` of the names go along as the old words), `searchDeeper` ("Verder zoeken in Gmail" = the same query with
  deep), `searchTyped` (his own field: `typedAmount` with decimals or € = amount, a digit = ref, else a name; deep),
  `autoSearchLine` (stored mail only, once per line and visit), `lineMatch(line)` (one POST /match after the open
  outgoing lines of 120 days are in; the certain hit per line). Hits are kept certain-first; `searchedFor` and `deep`
  come from the server (old server: the words, deep). `mailWords` repairs each source first (bank-text `repairName`) and
  glues a domain without its suffix ('Eancode.nl' → eancode, never 'eancodenl'). No file is read by itself any more:
  the server says why (reasons) and whether it is certain; "Gebruiken" = `useForLine` = `readForLine` with the file
  (the popup reads), "Toevoegen" on a cost = `attach` + `afterRowAttach`, in the popup `take`.
  `app-mail-invoice-card` (`mail-invoice-cards.ts`): at a transaction under "Factuur" without a head of its own; per hit
  sender · subject, dd/mm · files, reasons as `wk-pill tone-ai`, a certain hit in a violet box with "Gebruiken" as the
  main button, then "Bekijken" and "Mail openen"; kind TEXT "Geen bijlage, de mail zelf is het bewijs" + "Mail
  gebruiken"; LINK "De factuur staat achter een link in de mail" + "Mail openen"; three shown, "Nog n tonen"; nothing:
  "Geen factuur gevonden in je mail" + "gezocht op …"; without a certain hit a field "Naam, nummer of bedrag"; under it
  "Verder zoeken in Gmail" (stored search without a certain hit) and "Opladen…" (transaction). Desk buttons `wk-btn
  wk-btn--sm`, phone `btn`. Rows: "Factuur in je mail ›" in violet instead of "Zoek een match ›" (desk Koppeling, colour
  inline because the ledger's rule sits under `#finance-workspace`), `.fin-txrow__mail` in the phone row and the
  cockpit's Te koppelen rows. "Facturen zoeken in mail": lines with a match first and found at once, the rest searched
  one by one in the stored mail; LINK rows offer "Mail openen". Cost-sheet rule (no new cost without its file, "Bonnetje
  zonder factuur" by hand, `costStatementDocument` for Bankkosten/Rente) is the popup's (`cost-sheet.ts`).
- `transaction-detail.ts` is a BankMovementPanel, so the old allocation
  state machine and its tests carry over. Hero: the clean mededeling with the
  bank's raw text folded under it (`.fin-txd__raw`, raw `<code>` only when
  cleaning changed nothing). An open outgoing line (no charge) shows "Factuur"
  first: the mail card (searched by itself 400 ms after the line opened,
  stored mail, once per line and visit, so J / K stay quick), "Verder zoeken
  in Gmail", "Opladen…"; an incoming line keeps "Zoek in inkomende mail"
  (`bank-mail-review.ts` + `bank-mail-match.ts`, names also compared glued).
  The steps no longer carry "Factuur of bon zelf opladen" nor a second mail
  card. By status: Suggestie (Beste match with "Wat verandert", the old
  preview under "Details", other candidates), Te koppelen (Factuur of uitgave,
  Al genoteerd, Peppol / Odoo), then one row "Splitsen… · Boeken als…";
  Gekoppeld (every part, the one container's state row and the history line
  in the same section, the invoice; Betaalbewijs only with a file), Geboekt
  als (label, other leg or quarter, "Ongedaan maken"). The read-invoice
  recommendation (`InvoiceReadingState.advice`) is gone from the detail: the
  popup handles containers and sets `FinanceState.containerToLink`; the
  detail of that line opens its linking step on that container's term of
  that payee (the line's amount first) and clears it. Linking stays his click.
- "Wat verandert" (`bank-change-preview.ts`, pure, node-tested) compares
  "Betaling nu" with "Na koppelen" (Bedrag, Betaald/Ontvangen op, Rekening,
  In USD/CNY and Koers for foreign purchase payments, Bewijs). The switch
  "Betaling volgt de bank" is on by default: the payment takes the line's
  amount, day and account, the button reads "Koppelen en aanpassen" and the
  toast "Bedrag en datum gevolgd van de transactie: … (was …)" with
  "Ongedaan maken" (unlinks and deletes payments the link created; it never
  restores old amounts). A smaller line on a purchase payment carves its
  part out ("Rest … blijft open als tweede transactie"); a larger line offers
  "Bedrag aanpassen" or "Rest als inspectie via leverancier"; with follow off
  only a purchase payment under a larger line (and no other payment on it)
  may keep its amount and book the difference as Bankkosten or
  Koersverschil. The recorded amount is always
  shown as "Betaling nu", so a registration mistake stays visible before it
  follows the bank.
- `bank-link-actions.ts` holds one call per target kind; `followPurchaseLink`
  is the only caller of round 2's bank-part follow (R2-2).
- "Boeken als…" (`book-as-sheet.ts`): Bankkosten and Rente are costs (the
  cost registration, prefilled); Interne overboeking (the other leg: another
  active account, exact opposite amount, within 5 days, or "Andere kant staat
  niet in Enrosed"), Btw (quarter, stored `YYYY-Qn`), Lening, Kapitaal, Privé
  and Andere (note required) are classifications on the line itself
  (`classify`/`unclassify`); a booked line counts as allocated and leaves
  every "Te koppelen". `bank-markers.ts` never guesses a booked line as a
  payment.
- "Verdelen over containers" (`container-split.ts`) and Inkoop's "Deze
  transactie dekt ook andere containers" (`purchase-also-containers.ts`): one
  transfer for a term of several containers, one POST `/purchase-payment`
  whose parts each carry their own `purchaseOrderId`; the line reads
  "Inkoop · 3 containers (PO-…, …)", each container's payments "zelfde
  transactie als PO-… en PO-…". Since 2026-10-16 a container whose
  instalment is noted but not on the bank is listed too and starts on that
  payment ('Bestaand: € x', `container-split-rows.ts` picks each row's
  payee and term); with any such row Koppelen sends POST `/purchase-share`
  (the payment follows its part, the others are new payments), the toast
  'Verdeeld over n containers: …' has no 'Ongedaan maken' (undo would delete
  the linked payments); 'Koppeling losmaken' on the line stays. The
  detail's 'Transactie is € x hoger' question offers 'Verdelen over
  containers' first and chooses nothing beforehand.
- Op de bank (Inkoop & kosten › Containers and the container inspector):
  strip "Betaald, op de bank" / "Betaald, nog niet op de bank", column "{k}
  van {n} betalingen · {m} zonder transactie" or "aanbetaling verwacht {d}",
  payment nodes link to their line ("op de bank · {account} · {d} ›") and
  show "aangepast aan de bank (was € x op dd/mm)" from the payment's
  `bankAdjustedFromEur`/`bankAdjustedFromOn`. The cost inspector and Te
  ontvangen › Ontvangen link payments to their line too.
- Cost sheet "Vervalt op" (`dueDate`): sent in the POST of a new cost and
  through PUT `/costs/{id}/due-date` after the PUT of an existing one (the
  server owns the field); empty = the cost date counts in the Kaslijn.

### Suggestion colour, supplier costs, Betalen (kosten-ai round, 2026-12-17, Part F)
- One colour for every proposal he has not confirmed yet (a rule's match, a read invoice, a stored name): fixed violet,
  the `--ai`, `--ai-ink`, `--ai-soft`, `--ai-line`, `--ai-edge` tokens of `styles/_materials.scss` (light and dark, never
  under `.theme-*`), `tone-ai` in the kit. Never brand rose, never grey; green "exact" stays green, amber stays "check".
  Where: the Suggestie pill and dot (`bank-movement-panel.statusTone` = `tone-ai`; the transaction detail follows), the
  suggested target in the Koppeling cell (`bank-ledger.scss`, `.fin-tx:has(.fin-tx__status > .tone-ai)`), the phone row
  (`bank-phone.scss`: the word on its violet tint, the target after it in violet ink), the detail's match cards
  (`bank-detail.scss` `.fin-txd__match`: Beste match, advice, found bill), Facturen's suggested chip and on the phone a
  violet line "Suggestie · transactie dd/mm" (`invoices-panel.suggestedLine`), `app-ai-fill-note`, "Vraag het je bank"
  and "Wat is dit?" (`bank-assist-cards.ts`, send button `--ai`), and Inkoop's invoice popup fields
  (`purchase-invoice-sheet.ts`: `@include ai.fields` plus an override, see the gotcha below). Not changed on purpose:
  Analyses, ⌘K, Klant-inzicht, Offerte uit tekst, the Mail app (still rose; a later consistency step).
- Gotcha: the shell paints every control inside a `.field` surface-2 with
  `.shell:not(.shell--bare) .field :is(.select,.textarea,.input):not(:focus):not([aria-invalid]):not(:disabled)` (0,7,0).
  The `ai.fields` mixin (0,3,0 with the component attribute) loses there: a popup with `.field` wrappers needs the
  stronger rule `purchase-invoice-sheet.ts` has (`.field .input.is-ai:not(:focus)` with `!important`).
  Contrast (checks/fe-colours/contrast.py): violet text 7.2 to 10:1 in light and dark; field edge 3.25:1 (light) and
  3.01:1 (dark) against the sheet.
- Leveranciers: "Facturen zonder container" (desk under Containers, phone sheet after Containers) lists the costs whose
  `supplierId` is that supplier, newest first: date, number, description, excl. btw, a row opens the cost
  (`/costs?view=costs&tab=company&cost=`). `FinanceApi.costsOfSupplier` asks `GET /api/costs?supplierId=` and filters
  again in the browser (an older server answers every cost). Admin only: without the costs the section stays away.
- The cost detail (`finance-inspector.ts`): "Leverancier" (link to `/suppliers?q=`), and on an unpaid cost (not a refund,
  not TICA) "Betalen" with the IBAN of its Aan wie and the mededeling (the cost's `paymentReference`, else its invoice
  number), each with a copy button (IBAN copied without spaces).
- Bank matching (`bank-suggestions.ts`): a cost's `paymentReference` with eight or more digits whose digits stand in the
  bank text (signs inside a reference taken out) gives +30 and the reason "betaalreferentie in mededeling"; with the
  amount it is exact even beside rivals, unless a rival carries the same reference.

### Kaslijn (`kaslijn-card.ts`)
- `FinanceState.kaslijn` = `buildCashForecast(cashInput(), { scenario: false,
  pastDays: 28, horizonEnd: today + weeks × 7, … })`: the counted accounts 4
  weeks back and 4 / 8 / 13 weeks ahead, base items only (no sales), buffer,
  "Laagste" and "Verwacht" markers, three facts (lowest point, under the
  buffer, largest outflow) and "Per dag in Kasprognose ›". Kosten & bank
  loads complete statements (`statementsFrom: null`) and no products.
- Double-count banner: an unlinked line that likely already paid an open
  item ("{€} telt mogelijk dubbel …") with Koppelen (`line=`, the item as
  Beste match) and "Niet deze" (`cash-dismissed.ts`, per browser in
  `localStorage['enrosed.cash.dismissed']`; nothing else touches that key).
- The buffer ("buffer € x · aanpassen") is one company amount
  (PUT `/api/cash-forecast/settings`), shared with the Kasprognose.
- "Telt mee in de kasprognose" (account `⋯`, PUT
  `/api/bank-accounts/{key}/cash`): an account that does not count stays on
  Bank and in every bank total, but leaves the Kaslijn and Kasprognose start.

### Kasprognose (Analyses, `features/analyses/cash-*.ts`)
- `CashData` (cash-sources.ts, root; `CashSources` is its old name, kept
  for one release) is shared by Analyses and the home's Kas card. It loads
  lazily: `ensure(today)` fetches when nothing is loaded, when the last
  round was for another day, is older than 2 minutes
  (`CASH_DATA_MAX_AGE_MS`) or left something out (a warning, the bank
  missing: `cashDataStale`), else does nothing; `reload(today)` ("Opnieuw",
  "Vernieuwen") always fetches, and returns at once while a round runs
  (read `state()`, `refreshing()`, `generation()`, `loadedAt()`). It
  fetches the bank first, then statements from `statementsFromOf` = the
  first day of the month three months back, earlier when an active
  account's latest reading is older (`banking.list(from)`), recurring
  costs, purchase payments, advance schedules (`loadSchedules(financings,
  round)`, once per round; call it only after the partner financings
  loaded), company, stored choices and settings; purchase orders, sales,
  products and costs come from the page's own load. Each source fails on
  its own, keeps its last good data and names itself in "Niet alle actuele
  cijfers konden laden: …". `CashState` (cash-state.ts, scoped to
  AnalysesPage) holds the address, the forecast, the PO sheet and the
  order-date hint; the Overzicht card ("Op de bank … · laagste stand … ·
  Kasprognose ›") shares it, so nothing loads twice. `cash-options.ts`
  `cashOptionsOf(location, today, dismissed)` is the one ForecastOptions
  builder (`pastDays: 42`); the home uses it with `DEFAULT_CASH_LOCATION`
  so its lowest point equals Analyses'. `features/dashboard/home-cash.ts`
  (pure) turns a forecast into the home's Kas headline and sparkline.
  `cash-view.ts` builds every text and grouping (node-tested through a
  transpile harness).
- Address (`cash-url.ts`, pure): `h` 3/6/12 (default 6), `po` (the open
  container sheet; opening and closing push, everything else replaces),
  link defaults `prijs` opslag|stuk|lijst|historisch, `opslag`, `stuk`,
  `basis` ext|enr, `weken`, `verloop` vlak|seizoen, `termijn`,
  `voorraad=0`, `uit` (comma list facturen, offertes, partner, containers,
  kosten, btw) and `open=1`. Invalid values fall back to the default. The
  buffer is never in the link; "Link kopiëren" copies the address.
- Desk: one tool row (since the 2026-10-17 redesign: horizon, Buffer ·
  "Hoe gerekend", Link kopiëren; the old eyebrow, heading and paragraph live
  in "Hoe gerekend"); krap banner (period and causes only; "Toon die dagen"
  filters the register); four light figures since 2026-10-21 (Op de bank,
  Laagste stand, Op {d}, Zonder verkoop "onder nul op 3 jan"; four columns
  only when `.cf` is at least 960 px wide, else two by two; values in words
  carry `data-kind="text"` and wrap at 19 px; "Scenario binnen" is the
  panel's "Binnen op de bank" on the desk, the phone keeps it as a figure and
  drops it from its result card); past bank rows show
  `bankTextShort()` with the full text in the title; "Saldo per dag" with pins,
  the month strip (fixed 104 px columns in their own scroller) and "Per
  maand ›"; "Komende bewegingen" (past bank rows, the black today bar, month
  groups, filters, CSV); the scenario column (360 px, sticky; the container
  sheet replaces it while `po` is set; source amounts read "binnen tot {d}"
  and "kost € y excl."); "Wat telt mee" (the label goes with its switch, the
  amount is its own button) and "Aansluiting met de Vooruitblik" (a
  `<details>` folded while it matches, open on a mismatch) with the
  data-quality lines under it. Register month heads read "n bewegingen · in
  · uit" (laagste and einde are the strip's and Per maand's); Per maand rows
  "Verkoop containers (scenario)" and "Klanten en voorraad", its note only
  the "n nog te koppelen (€ x) ›" link. Below 1120 px of page (a container
  query on `.cf`) the scenario stays beside the chart and scrolls in the
  chart's height, and the register takes the full width; a container sheet
  opened from the register is scrolled into view after the router's scroll to
  the top (only scenario sales rows open the sheet; other container rows go
  to `/costs?container=`). Under 760 px everything stacks. Texts wrap;
  nothing ends in "…".
- Phone: one `ios-page` with its own nav and the Analyses tabs as chips (the
  page renders neither its header nor its tab row then; since 2026-10-17 the
  nav's back is the page's origin (`backLabel` / `(back)`) and its trail
  starts with the bell proxy (`bellCount`, `bellLabel`, `(bell)`)): hero, banner,
  compact chart (short marker labels "Laagste € x", "Onder nul · 3 jan"),
  four figures, scenario cells with their sheets, result, order-date card,
  movements (8, then "Alle {n} bewegingen") and cells for Per maand, Wat telt
  mee and Aansluiting. Since 2026-10-21 the trail is [bell · ↻ · ⋯] like the
  other tabs; ⋯ = Link kopiëren · Buffer instellen · Hoe gerekend
  (`HOW_TEXTS.cash`, one text for desk and phone).
- Drill-downs (2026-10-21, design/analyses2 §B.8): Laagste stand, Zonder
  verkoop, a rule amount, Uitkomst Verkoop / Marge (phone: the result card),
  "Huidige voorraad" (`ScenarioSource.products`), a Per maand month and the
  Aansluiting line "Lijkt al betaald" call `AnDrillHost.open([view])`; the
  views are pure builders in `drill-cash.ts` (type-only imports, helpers
  through `CashDrillContext`; tests/analyses-drill-cash.test.mts holds them
  to the figures). The page renders the dialog once, outside `.cf`;
  `app-cash-months` has no sheet of its own any more (it sat inside the size
  container). "Op {d}" opens Per maand (desk) or the months sheet (phone).
  `CashForecast.ruleItems` holds the items behind `ruleTotals` (also of a
  switched-off rule). The same kit serves Markt: "Open containers ›" under
  Koopkracht and "Per container ›" after "Onze laatste offerte" fetch
  `sourcing.purchaseOrders()` on the first open (`drill-market.ts`, rows in
  `market-math.ts`); that offer line compares with Drewry of the quote's own
  week, else FBX11 (`alignedQuoteVsMarket`, `marketOnOrBefore`), never the
  newest point.
- Container sheet (`cash-po-sheet.ts`): net and "Terugverdiend op …", the
  lane chart, Betaald / Nog uit / Terug, price (Opslag % chips, € / stuk,
  Lijst, Historisch), cost basis, weeks, payment days, season, "In het
  scenario", Vertrek (BESTELD) or "Bestellen op" (CONCEPT), the money flow
  with "Lijkt al betaald" (Koppelen / Niet deze) and per product (a paid row
  opens its bank line, an open one `/costs?container=`, a product
  `/products/:id`; "Bewaard bij de container."). Every
  control writes the order's full `PurchaseOrderForecastWrite`
  (PUT `/api/purchase-order-forecasts/{id}`) 600 ms after the last change,
  last write wins, a refusal shows inline and reverts; "Terug naar
  standaard" deletes the row. A stored choice wins over the link default,
  which wins over history.
- First build waits for the advance schedules (2026-10-17, critique N13):
  `CashData.schedulesFor` records the round whose schedules have loaded
  (also on failure), only while it is still the latest round (an older round
  answering last never pulls it back, and its schedules are dropped);
  `CashState.attach(page, loading, today, schedulesNeeded)`
  builds the first forecast only once `forecastReady(generation,
  schedulesFor, needed)` (cash-view.ts); later rounds keep the last figures.
  `today` is a Signal now (the page's), so the forecast rolls over at
  midnight.
- Scenario default (2026-10-17, critique B4): `history.realisedMarkupPct`
  is null unless the last year holds at least 3 issued regular invoices
  (concept and cancelled ones are no sample, like documentAccounting) and
  € 10.000 recognised revenue (`REALISED_MIN_INVOICES`,
  `REALISED_MIN_REVENUE_EUR` in cash-forecast-input.ts); then the default is
  50 %. The raw figure stays in `history.realisedSample { invoices,
  revenueEur, markupPct }`: the hint ("12 mnd: -2,5 % (1 factuur, te weinig
  om op te rekenen) · standaard: te weinig verkoophistoriek (1 factuur)",
  `realisedHint` / `standardMarkupNote`) and the container sheet's chip
  "vorig jaar -2,5 %" read it. The home's Kas uses the scenario and can move
  with it; the Kaslijn in Kosten & bank does not.

### `cash-forecast.ts` and its input (shared by both pages)
- Both pages compute every forecast figure as
  `buildCashForecast(cashForecastInput(sources), options)`; nothing else
  computes one. `cash-forecast.ts` is pure and node-tested (only `import
  type`, local helpers, integer cents inside, euros out).
  `cash-forecast-input.ts` builds the input from the API data with the
  helpers Kosten & bank already trusts (reconciledBank, containerPayables,
  receivableTotals, vatReturn, …) and exports `vooruitblikOf`, the one
  Vooruitblik formula (`FinanceState.outlook` uses it), so Bank, Kaslijn and
  Kasprognose never disagree. Its test (tests/cash-forecast-input.test.mts)
  is a transpile harness that rewrites the imports of the modules it pulls
  in: a new runtime import there breaks it.
- Titles name a container by `forecastContainerName()` (containerName():
  Herkenbare naam, else the PO number, else 'Inkoop #id'; a local copy):
  container terms, Douane & transport, Inspectie, Bijkomende kosten, btw
  bij invoer, the scenario's sales weeks and the partner advances
  ("Valentijn 2027 · 70% bij vertrek"). `references` keep the PO number, so
  the bank still matches it; the PO sheet's title stays "PO-… · alias" and
  its lines drop the name; an advance whose order the input lacks keeps the
  input's number (the home's `containerTitleOf` renames those). Kasprognose,
  the Kaslijn and the home agenda all show the name.
- `statementsFrom` (Analyses only): movements before it are dropped, an
  account's opening is the balance before its first kept movement, day ends
  before it are null; older unlinked lines stay in `bankLines` for the
  double-count check. An older server ignores `?from=`; the builder
  truncates itself.
- Start = Σ current balance of active accounts that count and have a
  reading or a line; any of them without a balance → relative mode
  (differences from today, no buffer or krap). Constants: buffer € 10.000,
  transit 38 d, lead time 35 d, inspection 7 d before departure, logistics
  2 d after arrival, slow band +28 d, krap runs merge within 3 days,
  likely-paid window 90 d, pins from € 5.000 (4 largest groups).
- Date rules (a date before today becomes today with " · nu"):

  | Source | Day | Certainty |
  |---|---|---|
  | open cost | `dueDate`, else the cost date | Vast / Verwacht |
  | recurring cost | each occurrence (domiciliëring noted) | Vast |
  | container term ORDERED | today (CONCEPT: the order day) | Vast (Scenario) |
  | term SHIPPED / FREIGHT | departure: shipped, stored `expectedShipOn`, ETA − transit, or order day + lead time | that rule's |
  | term ARRIVED | arrival: received, ETA, or departure + transit | that rule's |
  | logistics / inspection / other streams | arrival + 2 d / departure − 7 d / arrival | that rule's |
  | import VAT (BE customs, not deferred, not covered by a cost: below) | arrival | that rule's |
  | open invoice | due date + the customer's usual delay (mean of ≥ 2 paid invoices) | Vast / Geschat |
  | partner advance row | its due date | Vast |
  | accepted quote | delivery (week) + payment terms; prepay today; parts over "/" that make 100: the first today, the rest at delivery; once an advance invoice is issued only the rest, whole | Geschat |
  | open quote (off by default) | valid until + 30 d, value × conversion % | Geschat |
  | VAT return | the 25th after the quarter (§ below) | Vast / Geschat |
  | scenario sales | sale day + payment days, weekend → Monday | Scenario |

- Import VAT is covered (`importVatCovered`) by an import-VAT cost within 30
  days of the arrival that names the PO number or equals the estimate to 2
  cents. Such a cost that no container claims covers the container it fits
  (half to double the estimate), unless more containers fit than there are
  such costs: then their estimates stay.
- `likelyPaid`: an open container, cost, invoice or advance item and an
  unlinked, unbooked line of the same sign within € 0,02 and 90 days, backed
  by the order / invoice / reference in the bank text (beats) or the party's
  name; ties match nothing, each line once; a paid VAT return is matched to
  a line after its quarter naming FOD Financiën or btw. A match leaves the
  forecast (`excludedItems`) and shows as "Lijkt al betaald"; "Niet deze"
  dismisses it.
- VAT rows: the previous quarter (until a line is booked as that quarter's
  VAT; past its deadline an amount to pay counts as paid, a credit still
  counts), the current one, then later quarters up to the horizon: known
  return − output VAT of expected receipts + deductible import VAT, a credit
  carried forward. Only a payable return is an item;
  scenario sales add a "btw op scenarioverkoop" item.
- Scenario: sources are the current stock and every non-archived BESTELD,
  ONDERWEG or CONCEPT order (partner orders listed, locked, never selling;
  CONCEPT off by default, its terms and import VAT scenario items when
  included). `resolveChoice`: stored → link → history (realised markup or
  50 %, external cost, `defaultSellWeeks` from pace 2..52, customers' mean
  payment days or 30, season when 12 months of revenue exist). Sales start
  7 days after arrival (stock: today), one item per week, cents spread with
  `distributeCents`; the slow band shifts them 28 days.
- Reconciliation (asserted by a node test): from the Vooruitblik "als alles
  betaald en ontvangen is" through named lines (rekeningen die niet
  meetellen, vaste kosten na 30 dagen, btw, btw bij invoer, offertes,
  partnervoorschotten, "Na {horizon}", "Lijkt al betaald", "Uitgezet in Wat
  telt mee") to "Wat vastligt op {horizon}", which must equal the base
  series' last day; otherwise the page says "De aansluiting klopt niet; meld
  dit."
- `poSheet` and `suggestOrderDate` (the first Monday from which ordering a
  CONCEPT keeps the lowest point above the buffer, or no lower than now).
  A sales window that runs into another year names both years.
- The chart (`shared/cash-chart.ts`, `app-cash-chart`; `full` on the
  Kasprognose desk, `compact` on the phone and the Kaslijn, `lane` in the
  container sheet): past, base, with and slow series, the slow band, buffer,
  krap columns, pins, markers and a tooltip (touch-and-hold on a phone).
  Where the labels go is `shared/chart-labels.ts` (pure, node-tested in
  `tests/cash-chart-labels.test.mts`): "Vandaag", then the markers' labels
  on the free spot nearest their point, then the buffer's along its line.
  A label never covers another label, a dot, a flag or any drawn line (each
  piece of every series, dashed ones too, the buffer, today's line, the
  lane's zero); with no free place on the plot it is listed under the chart
  (`.cc-notes`) instead. A change to the chart shows on both pages: check
  the Kaslijn's compact look too.

### Ownership and module rules
- Shared (one change serves both pages, so check both): `cash-forecast.ts`,
  `cash-forecast-input.ts`, `cash-format.ts` (nl-BE money and day words for
  the Kasprognose), `cash-dismissed.ts`, `shared/cash-chart.ts`,
  `shared/chart-labels.ts`,
  `core/api/cash-forecast-api.ts` and the round's additions to
  `banking-api.ts`, `finance-api.ts` and `models.ts`.
- Kosten & bank: the rest of `features/finance/` and
  `shared/bank-transaction-picker.ts`; styles `bank-cockpit.scss`,
  `finance-workspace.scss`, `finance-bank.scss`, `finance-phone.scss`.
  Analyses: `features/analyses/cash-*.ts`, the routes and tabs; styles only
  `styles/cash-forecast.scss`. `finance-format.ts` stays Kosten & bank's.
- Node-tested with only `import type`: cash-forecast.ts, cash-url.ts,
  bank-change-preview.ts, bank-suggestions.ts, finance-sections.ts,
  finance-url.ts, finance-shortcuts.ts. cash-forecast-input.ts and
  cash-view.ts have runtime imports and are loaded through transpile
  harnesses.
- The desk page `.cf` is a size container: never put an `app-sheet`, a
  context menu or another `position: fixed` layer inside it (trap rule).

### Older-server guards (a new ERP on an old backend)
- Kosten & bank: `FinanceState.cashRound` = GET `/api/cash-forecast/settings`
  answered (404 → null → false). False hides or disables: Boeken als beyond
  Bankkosten and Rente (with a hint), "Telt mee in de kasprognose", "Vervalt
  op", the buffer link, "Verdelen over containers" and Inkoop's "dekt ook
  andere containers" ("Kan zodra de server bijgewerkt is.": an older server
  books every part on the request's order). `followBank` and
  `keepDifferenceAs` are sent only with `cashRound`; without it an existing
  cost or sales payment must match within € 0,02, and a purchase payment
  still follows through round 2's bank-part.
- Analyses: `CashSources.cashRound` needs the stored choices and the
  settings to have answered at least once (a 404 counts) and settings to
  exist; `choicesFailed` (a load finished without both) blocks every write,
  because a write is the order's full row and would wipe what is stored.
  Without the round the container controls work on the link defaults,
  "In het scenario" and the dates last for the visit, the sheet's foot reads
  "Bewaren bij de container kan zodra de server bijgewerkt is." and the
  buffer is disabled.
- `?from=` on an older server returns every line; the payments round's own
  guard (`paymentRoundOnServer`) is unchanged.
- Catalogus PDF (round 3): a request with a customer, a free name, a validity
  or one-off prices is exported only when the preflight answers `prices`; an
  older server would drop them silently (see "Catalogus PDF: prijzen voor een
  klant").
- Catalogus PDF (2026-11-26): a request with a pallet height, a kar height or a spill of its own is exported only
  when the preflight answers `load` with the same three values; an older server would print the standard figures
  (see "Catalogus PDF: Laadhoogte en spill").
- Verkoop (round 3b): without `priceSource`, `standardUnitPriceEur` and
  `customerUnitPriceEur` from the server no line wears the K; an older
  server ignores the `priceSource` a typed price or a popover choice sends.
- Klantprijzen on the product (round 3b): an older server answers 404 on
  `GET /api/products/{id}/customer-prices`; the product screens and the
  editor then simply show no chip.

### Kosten & bank refinements (2026-10-17)
Design `redesign/finance/design.md` amended by its critique; one commit per
package (K0 pure helpers and additive state, K1 text, K3 cockpit, K4
Transacties, K6 chrome, K2 payables and attention, K5 ledger lists).
- **`bank-text.ts` `bankTextOf(line)`** → `{ title, sub }`: a card payment
  reads the merchant (postal token cut, CCV*/SUMUP */SQ */ZETTLE_/PAYPAL */
  MOLLIE * and " * code" stripped) over "{Correctie · }{wallet} · {d mmm}{
  hh.mm} · {Town}"; any other line the counterparty repaired by `repairName`
  (Odoo cuts at capitals: "Gmb H" → "GmbH", a lone suffix glues the domain:
  "Ea Ncode .nl" → "Eancode.nl"; `domainOfName` gives "eancode.nl") over
  the reference without its leading copy, transfer words, IBAN, BIC, clock
  and "KBC Mobile/Touch". Rows, the cockpit and the detail's h2 read it; the
  raw reference stays in the detail's `<code>`. `BankMovementPanel.textOf /
  titleOf` cache it per line.
- **Container names**: everything rendered goes through `containerName()`
  (alias, else number) with `containerNumberHint()` as small print
  (`.fin-hint-number`). Search still finds containers by PO number
  (`payableSearchTexts`, `LinkedDocument.number`). **`CostLedgerRow.reference`
  keeps "PO-… · alias"**: the CSV export and the Boekhouderspakket match on
  PO numbers.
- **`financeAttention` inputs stay optional** (the home calls it): `vatDue?`
  adds kind `'vat-deadline'` (30 days before the closed quarter's deadline,
  info until its last 7 days, then warn; gone once `paidVatPeriods` has the
  quarter); `receivables[].dueDate? / number? / customer?` switch the late
  invoices to their due date and "{n} vervallen facturen" (without them:
  today's words); every unlinked item carries `split { inEur, outEur }` while
  `amountEur` stays the gross sum for sorting and the home. Sort: tone, then
  `dueInDays`, then amount.
- **`containerDueDates(input)`** (cash-forecast.ts) gives every open container
  row the Kaslijn's own day; `payablesFor({ …, containerDates })` dates
  container terms (`date`, `dateCertainty`, `dueWord`, `plannedDate`) and
  fills Binnenkort (`containerSoonEur`). `vooruitblikOf` passes no map, so the
  Vooruitblik equation is unchanged. `containerPayables()` is unchanged
  (Inkoop imports it).
- `recurringCandidates(costs, parties, today)`: ≥ 3 bookings in ≥ 3 months
  (≥ 2 for BOEKHOUDER/SOFTWARE/HUUR/VERZEKERING), interval from the median gap,
  `nextDate` = newest + one interval, never today or earlier.
  `meerBetaaldOf(reconciliation)` = open − (afspraak − betaald), split into
  `moreEur` and `otherEur` (Bijkomende kosten). `reverseChargeOf(row)` = the
  "verlegd" VAT.
- **The band** (one active account): one row from a 1150 px pane, two rows
  600–1149, stacked below 600 (beside a docked line at 1100). Several
  accounts keep the cards beside a light total tile.
- **Cockpit grid**: DOM order Vraagt aandacht → Kaslijn + Transacties →
  Vooruitblik + Laatst geboekt (= tab order). ≥ 1024 pane: two columns, the
  attention on top of the rail. < 1024 without a docked detail: one page,
  attention first in two columns, main/rail `display: contents`. Beside a
  docked detail: one column, the list before the rail, and a clicked compact
  row is scrolled back to where it was clicked (`keepInPlace`).
- **Transacties track states** (bank-cockpit.scss): full list, one account —
  ≥ 1024 `party · status · koppeling(+action) · bedrag · saldo · ⋯`;
  720–1023 status as a dot; docked ≥ 720 no Koppeling; docked < 720 party ·
  bedrag · ⋯; < 720 party · koppeling · bedrag · ⋯. Several accounts add the
  10 px account dot first. The compact list keeps its action cell (auto
  track). Head, rows and empty cells always match the tracks.
- A transaction docks beside the list from an 840 px host (`LINE_DOCK_MIN_PX`,
  costs-page); other inspector kinds keep the kit's 1000.
- `FinanceState.flash(lineId)` / `flashLine`: set after link, undo, unlink,
  unclassify, book-as and cost-from-bank; the row flashes 900 ms (none under
  reduced motion). `FinanceState.showHistorical / historicalCount`: the
  "Eerdere registraties" switch of the toolbar ⋯, the phone ⋯ and the chip.
  `FinanceState.accountMenu(account, anchor)`: the account ⋯ of the band and
  the phone hero.
- Phone: one account lives in Bank's hero (the Transacties tab then starts
  with its search); rows are two-line `fin-txrow`s without saldo or ⋯; the
  transaction sheet has its own ⋯ (Intrekken).
- **Styles budget**: the initial bundle has a 1 MB error budget and Kosten &
  bank's partials are global (load-css). Unused finance rules were removed in
  K0; check `npx ng build`'s "Initial total" when adding rules.
- Copy: "Afspraak", never "begroot"; "Verschil − € 0,01" (signed); moments
  "8 okt · 23:21" (`paymentMomentLabel(payment, today)`), dates "11 sep 2026";
  texts wrap, only a cleaned reference, a link and its why line end in "…"
  (with a title).

## Website beheren (2026-10-17)

The `/website*` workspace moved onto the workspace kit (contract: scratchpad `redesign/website/design.md` + `critique.md`; the critique wins).

**Frame.**
- `app-website-admin-nav` (rendered by app.ts, unchanged) is a tiny entry that `@defer`s `website-nav-panel.ts`: the side, the phone tab bar, `WebsiteStore` and the workspace CSS load with `/website`, not with every ERP screen (the initial bundle stays under its 1 MB error budget).
- Desk (≥680): the kit's dark `wk-side` (`.ws-side`): brand + env pill + "Website bekijken ↗", Overzicht · Inhoud (Homepage, Producten, Categorieën, Teksten, SEO) · Publiceren (Publicatie) · Elders in het ERP (Prijzen op de website, Afhalen & locaties), `app-wk-side-foot`. Counts only where work is: Producten = Aandacht, Categorieën = categories with missing languages, Teksten = empty required fields, SEO = live reeksen with an SEO point, "concept" on Homepage, "bezig" / "!" on Publicatie. No Overzicht count.
- Phone (<680): one website tab bar (`website-tabbar.ts`: Overzicht, Homepage, Producten, Teksten; tabs carry `info: { nav: 'tab' }`, `IosTab.info` is new and additive) plus the "…" sheet "Website" (SEO, Categorieën, Publicatie, Prijzen, Afhalen, the site, "Terug naar …"). Rendered outside `.main` for every website page, converted or not. Tab roots use `WebsitePhoneBack` (screenLabel of `WorkspaceReturn.phoneUrl()`).
- `/website` is in `isWorkspaceUrl()`, so "Terug naar …" names the screen the workspace was opened from.
- Every converted desk screen is `.wk-page.ws-page` with `app-website-status-bar` (sync pill · the page's line · keys or environment; keys hidden below a 1000 px main). Long/short text pairs use `.ws-long` / `.ws-short` (short below a 1100 px main = viewport < 1348).
- CSS: no load-css line in styles.scss. Each page attaches its partials with `encapsulation: ViewEncapsulation.None` + `styleUrls`: `styles/website-workspace.scss` (shared), `website-overview.scss`, `website-products.scss`, `website-homepage.scss`, `website-texts.scss` (the workspace's split/inline markup), `website-texts-page.scss`, `website-publication.scss`, `website-categories.scss`. All selectors are `ws-*` or `app-website-*` hosts; kit classes are used, never restyled bare. Keep each partial under the 16 kB component budget.

**Data.**
- `WebsiteStore` (root): `families`, `categories`, `content` (the 654 WEBSITE text groups, ~700 kB), `homepage`; `ensure()` loads what is missing or older than 60 s (one request per part), `refresh()` forces, `refreshStale()` runs when the workspace is entered; writes patch it (`patchFamily`, `setHomepage`, `setContent`, `patchContentGroup`, `removeContentGroup`). `familiesVersion` moves on full loads only.
- Pure helpers (node-tested, `import type` only): `website-attention.ts` (attention rule, Te doen rows, SEO check `seoAttention`/`looksDutch`, category gaps, counts), `website-text-areas.ts` (area = first key segment, site order, homepage sub-areas, `displayLabel`), `website-preview-url.ts`, `website-homepage.ts` (`normalizeSections`, summary, differences, `differenceLine`), `website-products-view.ts` (filters and groups of Producten), `website-categories-view.ts` (category codes, save payload, order moves, menu line, reeksen count, deep link), `settings/website-sync-copy.ts` (status words for every variant, `shortMoment`, `rebuildTimeline`).
- **The attention rule equals the dashboard's**: "Nog niet publicatieklaar" = active reeksen with publication points (home-data.ts), so the home's "n niet publicatieklaar" equals the Producten group. Aandacht = inactive-but-live + those + ready concepts + live reeksen with text/SEO below 9.

**Screens.**
- Overzicht: figures strip (5 links), Te doen (one row per reeks/category/text group; the Codex brief format is unchanged, Codex parses it), Recent gewijzigd (logbook `PRODUCT_FAMILY`), Live op de website (state only when not live), texts per language. "Recent" moves right once when the left column would end 240 px lower.
- Producten: opens on Aandacht (`?filter=`, `?reeks=`, both `replaceUrl`); a reeks fixed after the load keeps its place until the next load; switching off a live reeks asks and offers "Ongedaan maken" only when switching on can succeed; a server notice that the site is not updated stays as a banner.
- Homepage: list · inspector · preview (three columns from a 1100 px main, else "Indeling · Voorbeeld"). The inspector lists the block's texts from the store; the inline editor (`ContentTranslationWorkspace layout="inline"`) mounts per block on demand. The preview always loads the Dutch root (`/nl/?builderPreview=n#anchor`), only while visible, and reloads after a publish once the site is live on a newer revision. `HOMEPAGE_SITE_GAPS` and the `siteGap` row lines describe where the live site differs (16 Oct 2026): delete them when the website follows the builder again. Phone: list, block view `?blok=`, preview sheet, save bar.
- Teksten / SEO: `ContentTranslationWorkspace` has `layout = card | split | inline`; card stays for Cataloguslabels (`/catalog/texts`). split/inline take the WEBSITE groups from the store when younger than 60 s, emit the saved group (`contentSaved`), keep rows enabled while dirty (toast), save on ⌘S, switch language on `[` `]`. SEO: Productpagina's table (live first) and Algemene pagina's (split locked to `meta`). Phone texts: parts, `?gebied=` area, `?key=` editor (stays mounted so its save bar survives a step back; `returnTo` leads back to e.g. a homepage block); its "…" menu copies the Codex brief and opens Geavanceerd (no "Nieuwe tekstgroep" in the inline layout).
- Publicatie: update state + four moments of the current cycle, concept next to live with differences, recent changes.
- Categorieën: `website-categories-page.ts` (route `/website/categories`, off `SettingsPage`): kit table (Volgorde with ↑ ↓ on hover/focus, photo, name + code, menu names as one 2-line text, Uitgelicht or "—", Reeksen by category id else name, Talen x/9), the form (`website-category-form.ts`, no Volgorde field; `CategoryTranslationEditor` unchanged in behaviour) in a docked inspector or a drawer; phone list with a Volgorde mode and an iOS sheet (foot "Opslaan"). Deep links `?code=` (Te doen) and `?category=` (older links, Instellingen) plus `?language=` / `?focus=`; the open category is written back as `?code=` with `replaceUrl`. Keys: ↑↓ rows, ⌥↑/⌥↓ move (refused while the form has changes), Enter opens, Esc closes (asks when changed), ⌘S saves. Writes go through `WebsiteStore.setCategories`. The rules are copied by name from settings-page.ts into the pure `website-categories-view.ts`; settings-page's `websiteCategoryMode` branch is now unused (company round removes it).

**Words.** Opslaan (never "Bewaren"), Herstellen for reverting unsaved edits, Live · Concept · Verborgen · Niet actief in ERP, webadres, uitgelicht product, blok, "je", real plurals, "Update geaccepteerd".

**Keys (desk).** Lists are one tab stop with roving focus. Homepage block list: ↑↓ choose, ⌥↑/⌥↓ move (the Hoger/Lager rules), Space shows or hides (not on fixed blocks), Enter goes to the inspector's switch. Teksten / SEO › Algemene pagina's and the Homepage inline editor: ↑↓ / Home / End through the visible rows (the editor follows; refused with a toast while the text is not saved), Enter goes to the text field, `[` `]` change the language, ⌘S saves. The Sneltoetsen rows (`PAGE_SHORTCUTS`) and the status-bar hints say the same.

**Open for Emre (not in this round).**
- Backend W11: `WebsiteRebuildService.updateLiveRevision()` moves `liveAt` on every poll while LIVE, so "sinds" is the last check. One-line guard `if (state.status != WebsiteRebuildStatus.LIVE) applyLive(state, now);` + test; needs his go for the Railway test environment.
- Website repo (Codex): G1/G6 skip the language dialog when `builderPreview` is in the URL (then the preview can offer other languages again, EN without a redirect); G2 decide block "Offerte aanvragen"; G3 "Beurzen" and the FAQ in the footer; G4 which section uses `home.catalog` / `home.tradeFlow`; G5 handle typos and Dutch handles, the active "TEST PRODUCT".

## Instellingen, Logboek en Verwijderde items (company area, 2026-10-17)

Contract: scratchpad redesign/company/design.md + critique.md (the critique wins).

**Instellingen** (`features/settings/`):
- `/settings` without `?sectie=` is the overview (`settings-overview.ts`):
  every setting with its live value, six self-stacking cards on the desk,
  the iOS Settings root on the phone. Each value loads on its own and is
  re-read every time the overview shows again or the tab becomes visible;
  the old value stays until the new one lands (critique B6). No call to
  `/api/product-families` here.
- One view per `?sectie=` (`settings-sections.ts`, pure): company, legal,
  website, duties, discounts (also order-discounts), catalog-data, device
  (also appearance, notifications). `categories` redirects to
  `/website/categories` with only the params present; `duties` redirects to
  `/douane` once that route exists (purchasing owns Douane; until then
  today's Douane card renders unchanged in the duties view). The view
  follows the query live; visited views stay mounted and hidden
  (`[hidden]` + an explicit `display:none` rule), so a draft survives a tab
  switch. Desk: a `wk-subbar` tab strip (replaceUrl); phone: pushed screens
  (`info: {nav: 'push'}`; a row to another tab's page, Douane or
  Categorieën, names none: `rowInfo`, a tab switch), back = history, else the overview. The way up
  (desk crumb, phone fallback, Verwijderde items' phone fallback) is
  `/settings/overzicht`: its own path, because NavHistory keys "the last URL
  seen" by path and a parent on the open view's path would resolve to the
  view itself. A canMatch (`settings-overview-up.ts`) sends it on to
  `/settings` with replaceUrl: up takes the view's place in the history, so
  the overview's back leads below the view or to Meer, never back into it
  (pushed, a deep link looped). The phone "Alle instellingen" row goes back
  when the overview lies below (`isSettingsOverviewUrl`), else up the same
  way. `screenLabel()` names a view below by its title ("‹ Kortingen",
  "Terug naar Bedrijfsgegevens"); its map is held equal to SETTINGS_VIEWS by
  a test.
- Phone sheets (`variant="ios"`): the kit's iOS sheet body has no side
  padding (it expects inset groups). Text, fields and fact lists inside one
  bring their own 16 px gutter under 680 px (trash detail, legal read/edit,
  Voettekst); never restyle the kit sheet.
- `websiteCategoryMode` (`/website/categories`) renders exactly what it did.
- Save model: `SettingsEditor` (`settings-editor.ts`): dirty, dirtyCount,
  saving, save(), revert(). The page shows "n wijzigingen niet opgeslagen ·
  Wijzigingen wissen · Opslaan" in the toolbar (dot + count below 1280 px),
  an Opslaan capsule + a "Wissen" banner on the phone, ⌘S on the desk, a dot
  on the tab of a dirty view, and `confirmLeave` when /settings is left.
  Editors: Bedrijfsgegevens (`settings-company.ts`), the legal edit sheet
  (`settings-legal.ts`), Kortingen (`settings-discounts.ts`).
- `CompanyStore` (`company-store.ts`, provided by the page): the one saved
  profile; `save(patch)` PUTs `{...saved, ...patch}`. The backend saves the
  whole profile, so every editor sends only its own changed fields and
  rebases its draft when `saved` changes (`rebaseCompanyDraft`). Two staff
  saving at the same moment still overwrite each other until backend B5.
  A re-read that started before or during a save is dropped when it answers
  (`read-after-write.ts`, also in `WebsitePriceStore`): the overview's
  refresh must never put the pre-save profile or price state back.
- Bedrijfsgegevens tidies the phone and website on blur only after typing
  in that field (`tidiedOnBlur`); tabbing through never makes it dirty. The
  embedded staff phones save through `saveAll()`, which trusts each row's
  `save()` answer. ⌘S is always taken on /settings (never the browser's
  "Save page as…"); in the legal edit sheet it saves that text.
- `WebsitePriceStore` (root): the website price switch as one fact; the
  Website view writes it, the overview reads it. Turning prices on asks
  first; every switch toasts "Ongedaan maken", which works after leaving.
  `app-website-quote-settings variant="ios"` is the phone's inset group with
  the kit switch (the click is prevented, so the switch only moves when the
  store does); the sync status stays inside it, once.
- Phone Website, Catalogusdata and Dit toestel are inset groups (`.set-ios`),
  the desk keeps its cards; the import result is one `ng-template` for both.
  Theme is a radio list, push one switch over the same enable/disable flow.
- Defaults are said, never faked (`company-fields.ts`, `COMPANY_DEFAULTS`):
  "Standaard: ENR", "Standaard: 24/7 Customs BV"; partner patterns the
  backend ignores (no `{nr`, the old `partner/{jaar}/{nr:3}`) warn.
- Kortingen (`settings-discounts.ts`, its own component with its own
  styles, so they load with the lazy settings chunk): `discount-tiers.ts`
  counts changes against the saved tiers per order and per product
  (removing the last tier is a change). Removing a product's discount and
  "Opruimen" save at once and move only that product's baseline. Thresholds
  count in the product's own unit (`productSalesUnit().plural`). Never give
  a settings view a class name another view uses through a global rule: a
  shared `.set-input` once right-aligned every Bedrijfsgegevens field.
- Voorwaarden & privacy: a text identical to the built-in proposal saves as
  null. `/voorwaarden` shows staff the page header (NL | EN, Bewerken) and a
  status line; customers keep the dark bar.

**Logboek** (`features/activity/`):
- `activity-format.ts` (pure): values like the rest of the ERP (money only
  with a known currency: EXW prices are USD), bursts (same person, action
  and record within 15 min; CREATED, DELETED, STATUS_CHANGED stand alone),
  day counts count events, URL filters `?soort=&wie=&type=&id=`.
- The backend has no FINANCE category yet: "Kosten & bank" asks FINANCE
  once, on 400 (remembered for the visit) its cost and bank kinds one by one,
  merged by id (`financePage`: under OTHER they stand between every sent
  mail); with a record filter it asks OTHER. "Overig" drops them; a short
  filtered page fetches on (max 4), and "Meer laden" stands under an empty
  list too while there are older events.
  Cost and bank events are always Kosten & bank (`activity-copy.ts`).
- `ActivityNames` (root): purchase orders by `containerName()`, suppliers by
  name; loaded after the first page, shared with the settings overview, and
  read again after a failed lookup, after 10 min, or when the rows name an
  unknown purchase order (at most once a minute; `namesReloadDue`).
- Detail (`activity-inspector.ts`): docked beside the list from 1000 px of
  page width (sticky column), else a drawer at page-host level; a sheet on
  the phone. With nothing selected the dock shows the Overzicht. The detail
  is keyed by the selected row (`@for` over one row), so it fades in on
  every selection; "Meer aan dit record" lists rows (`relatedRows`), a
  burst once. Phone rows wrap in full (no clamp: a phone has no title).
  Money from `nlMoney` keeps a no-break space after the symbol.

**Verwijderde items** (`deleted-items-page.ts`, `deleted-items-state.ts`):
kit table / inset list with counts per type, "door …", "nog n dagen";
`deletedFieldValue` formats snapshot fields on the frontend (dates, euro,
statuses, %, rates, country names), also for old snapshots. A PO's detail
is titled by its container name from the snapshot field "Naam".

**Backend follow-ups (not built; the frontend adopts each when it lands)**:
B1 `DeletedItemDtos.Summary.name` (trash rows by container name); B2
`GET /api/company/next-numbers`; B3 log company/HS/tier/category/price
changes; B4 a per-change `kind` (money+currency/number/date/status/ref);
B5 CompanyProfile `revision` + 409 and required-field validation; B6 the
push subscription `username`; B7 `ActivityCategory.FINANCE` for
COMPANY_COST, RECURRING_COST, BANK_BALANCE, BANK_STATEMENT; B8 deleted
sales snapshots with the line's own sales unit (not a fixed "stuks").

**Cross-area notes**: purchasing owns `/douane` (no edit of
`settings-page.ts` there); `sales-receipts.ts:130` should link the missing
IBAN to `/settings?sectie=company`; an "Alle instellingen" row in NAV_GROUPS
(Meer and the sidebar) waits for the foundation (its active state needs a
navItemActive rule for a bare `/settings`). Until it lands, every phone
settings view ends with its own "Alle instellingen ›" row (settings-page,
`.set-all`); drop that row once Meer has one.

## Palletberekening (2026-11-04)

**Deense kar elsewhere (2026-11-15):** the product page's Omdoos & logistiek (desk
`product-desk.ts`, phone `product-view.ts`, shared `carrierLoads`) shows "Per europallet"
and "Per Deense kar" next to 20ft/40ft: a full carrier (`catalogueCartons` in catalog-load.ts,
since 2026-11-27; see "Full carrier" below; before: `palletFit` upright) at the standard heights
(260 / 230 cm) with the standard spill (`STANDARD_SPILL_CM`, 2 cm since 2026-11-26; the kar
across its width only), as a standard catalogue PDF prints them, with the omdozen and the
loaded height under it and how they stand ("op de zij", "zo vol mogelijk, deels gekanteld":
`fullLoadWords`), or why nothing fits. Where the spill decides the figure (another
count than on the floor itself) the line ends in "· met 2 cm spill"
(14 of 84 products on the pallet, 21 on the kar today); the phone's line wraps (`pph-wrap`)
instead of ending in an ellipsis. A catalogue PDF made for other heights (the studio's
"Laadhoogte en spill") prints other figures than this card. The catalogue studio's Compact overzicht preview
(`catalog-export.ts` `compactRows`) groups like the PDF: one card per family and printed
figures (unit, carton and its size, pallet, kar, 20ft, 40ft, and the price while prices
are on). Since 2026-11-16 it also looks like the PDF's card design: a bordeaux masthead
on the page tint, the first three cards with up to four colours as photos (swatch discs
without photos) and a five-figure ribbon (`COMPACT_PREVIEW_COPY`: carton, pallet, kar,
gp, hc).

Emre (2026-11-04): a Verkoop item to see at the fair how much of one product, or of
several together, fits on a pallet and in a 20ft or 40ft, in omdozen, displays and
pieces. `/palletberekening` (`features/sales/pallet-calculator-page.ts`), the second
row of the Verkoop group (`nav-items.ts`, icon `pallet`, native symbol
`square.stack.3d.up`), so it is also on the long-press Verkoop tab menu and on Meer.
Its path is also in `PHONE_TAB_PAGES.sales` (phone-tabs.ts: lights Verkoop, back to
/sales), the verkoop branch of `sidebarGroupForUrl` (the desk group stays open) and
return-label.ts: every new nav row needs those three, and no test checks them any more.
Frontend only: it reads `GET /api/products` (active, not demo), the categories, the
product families (CatalogApi's 20 s cache) and the unit names in parallel; failing
categories or families fall back quietly (the picker's fallback names, only the
Recent and Alle chips). The picks, pallet type, height and the recent products stay
in localStorage (`enrosed.palletCalculator`: `carrier`, `profile`, `heightCm`, `standardCm`,
`karHeightCm`, `karStandardCm`, `spillCm`, `spillStandardCm` (2026-11-26, the same "saved
under" rule: see "Palletberekening: Spill, and 3D laden draws what the plan counts"),
`turnable`, `rows`, `recent`; `standardCm` is the standard the height was saved under: a height
equal to it was never picked and follows today's standard on the next visit, any
other height was picked and stays, and a state without `standardCm` dates from 7-10
November 2026 when the standard was 220, so a device still on 220 shows 260 once and
a 240 someone chose stays; the pre-2026-11-07 field `maxHeightCm` is not read);
nothing goes to the server. A europallet stops at 260 cm (`palletHeightLimit`: the
"+" dims, a typed or stored higher number shows 260), blok and half go to 300; the
page holds the pick (`pickedHeight`) and shows `min(pick, limit)`, so Blok 280, Euro,
Blok shows 280 again while the page stays open. The settings hint keeps "max 700 kg
per pallet" (no wording beyond the number changes; the caption and the catalogue say
the height includes the pallet). Built for the fair: photo first, one tap
adds, the answer stays in sight.

- **Choosing by photo** (`pallet-browser.ts`, `app-pallet-browser`; pure
  `pallet-browser-model.ts`): photo tiles under chips Recent · Alle · one per
  category, in `productPickerFamilySections` order (Category.position, then the
  range's position and name). **One tile is one carton**: each range is split by
  `cartonSignature`, exactly the inputs of `palletFit`, `productUnits`,
  `containerCapacity`, the carton m³, the weight and the piece word, so colour
  variants that share an omdoos fold into one tile (no colour step) and a range
  with a carton per size gets a tile per carton. Only then a label sits on the
  photo, the first rule that tells every tile apart: size, "12 per omdoos",
  colours, omdoos size, SKU. The tile's lead (the range lead when it is in the
  tile, else its first variant) is the product a new row stores; the photo is
  `salesPhotoUrl`. Every tile shows its answer for the pallet in use, "48
  omdozen", or Maten ontbreken / Past niet / Te hoog of zwaar in warn. A tile in
  the calculation wears a check in its pallet colour; a tap folds the grid and
  rings its card (900 ms, instant under reduced motion). At 12 products the rest
  is disabled ("Maximaal 12 producten"). Once there are cards a chip toggles the
  grid and "Inklappen" folds it.
- **Search** is the second path: every word in any order, accents folded,
  category and range names, SKU and barcodes included, an exact SKU or barcode
  first (`matchPalletTiles`). Phone: the search chip (an icon) swaps the chips
  for the kit's `ios-search` (focused inside the tap so iOS raises the
  keyboard; Annuleer or Esc ends it). Desk: the page's toolbar `wk-search`
  drives the browser's `query` ('/' focuses, Enter adds the first match
  through `chooseFirst()`, Esc clears, a second Esc leaves the field).
- **Recents**: newest first, 12 kept (`rememberRecent`), the chip shows 8;
  written on add only, unknown or inactive ids dropped on load. A stored row
  of an older colour variant resolves to its range's tile (`tilesByProduct`);
  two rows in one tile both stay, each title adding its colour.
- **A new row** goes on top, in the unit the customer orders in (`startUnit`
  in the model, from `effectiveOrderStep` and the display basis: per display →
  displays when the omdoos holds whole ones, per unit → displays on a display
  basis, else pieces; otherwise omdozen), with a haptic, the card's rise and a
  screen-reader "… toegevoegd". Remove (×) and Wissen give "Ongedaan maken"
  toasts; the last card gone opens the browser again.
- **The numbers** live in `pallet-calculator-model.ts` (pure). `palletFit` mirrors
  the backend's `PalletCalculator.fit` exactly (guillotine rows in both pallet
  directions, layers under the total height with the 14.4 cm wood, then 700 kg) on
  the `PalletProfile` footprints and the `SalesSettings` defaults, which production
  does not override (`PALLET_MAX_HEIGHT_CM` 260 cm since 2026-11-10, Emre's "260 cm
  standaard", the standard a new sales document stores; it was 220 from 2026-11-07 to
  2026-11-10, `PALLET_FORMER_STANDARD_CM`, which documents and devices of those days
  may still carry; `PALLET_LEGACY_MAX_HEIGHT_CM` 260 is what a document from before
  2026-11-07 keeps; `EURO_PALLET_HEIGHT_LIMIT_CM` 260 and `palletHeightLimit(profile)`
  are the highest pick, `clampPalletHeight(value, profile)` applies it); keep the two
  in step when the backend changes.
  `floorDiv` snaps near-integers so 245.6 / 24.56 counts 10 like BigDecimal FLOOR.
- **A mix** stacks every product in layers of its own, a started layer as high as a
  full one (the pallet planner's `estimatePalletHeightCm` model). `planPallets` is
  first-fit decreasing and identical, step for step, to the backend's
  `PalletCalculator.mixedPallets` (change both or neither): the lines whose omdozen
  fit a pallet (`placeable`) go tallest carton first, ties in line order; each
  takes its omdozen a layer at a time (`min(perLayer, rest)`) to the first pallet,
  in the order the pallets were made, where that layer stays under the height
  (1e-9 tolerance) and the weight still takes one omdoos, and puts there as many as
  700 kg allows; with no such pallet a new one takes the layer (up to 700 kg). The
  omdozen a weight split leaves behind join the product's next layer instead of
  starting a short one of their own, so one product alone gets exactly its
  `cartonsPerPallet` per pallet: 238 omdozen of 40×40×50 cm at 30.7 kg on a
  Europallet at 260 cm (or 220) make 11 pallets, the strict count (the first version made
  12, 22/20/22/20…; money review 2026-11-04). A plan that still needs more pallets
  than every product on pallets of its own (`separatePallets`) becomes that layout
  (`separateLayout`: per line its full pallets, then its rest; a pallet's layers
  `ceil(omdozen / perLayer)`, its height the wood plus those layers, its weight the
  omdozen's), so a mix never counts more than STRICT. With exact sizes and weights
  that cap never acts (a product's own new pallets each take its
  `cartonsPerPallet`); it catches the planner's carton weight (a line's rounded
  weight over its omdozen) when that comes out a hair heavier. Deliberately
  conservative ("freight never too low"): cartons of two products never share a
  layer. The backend's MIXED rule counts a concept's automatic pallets with this
  same algorithm (see "Pallet planner"), so both screens give one answer. "Past
  nog bij, zonder extra pallet" (`roomWithoutExtraPallet`) is the largest extra
  per product (up to one full pallet of it) for which a fresh plan, the cap
  included, keeps the count, found by re-planning (a binary search that keeps only
  an extra it re-planned), so a "+ N omdozen" button never adds a pallet; worked
  out for plans of at most 30 pallets. "Verdeel 1 pallet" (`shareOnePallet`) hands out
  whole layers to the product with the least height so far; its layers make one
  stack, so the plan puts them on one pallet. Above 200 pallets counted per
  product (`separatePallets`, a seven-digit typo) the plan is skipped: "Meer dan
  200 pallets".
- **Full carrier (2026-11-27, `pallet-full.ts`).** Emre on 12 Steelrozen - Display (omdoos 68 × 50 ×
  40 cm, 3D laden at 230 cm): "Op 3d kan ik meer steelrozen drukken dan de catalogus ... normaal gaan er 13
  steelrozen op een pallet van 230, en jij geeft op catalogus 10 aan", "als ik automatisch laat vullen vergeet
  hij er 4", "die 13 ... heb ik zelf moeten kantelen, dit moet automatisch kunnen", and on Slim: "alle
  producten, ook gecombineerd dus altijd vullen volledig eerste pallet daarna tweede enzo". Whole layers on one
  side count 10 upright and 12 on the side; the packer (pallet-pack.ts) loads 14 at 218,4 cm (two stacks of 4
  on the side, two of 3 on the end). `fullLoad(carton, spec, sides, layer)` is a PER-CARRIER figure that holds
  for any number of carriers: what the packer loads on each carrier from plenty, at least the layers' count
  (`layer`), with how they stand (`how` 'layers' | 'packed', `tipped`, `heightCm`, `limitedBy`), memoised per
  omdoos and spec. Steps (the server's `PalletCalculator.fullLoad` step for step, identical on 6,696 cases;
  keep the two alike): `layer` 0 (nothing fits on any side) gives 0 before any size is converted; bound =
  min(deck volume ÷ omdoos volume, weight limit ÷ weight) in pack units, at most the layers' count or above
  `MAX_SEARCHED` 1500 and the layers stand; the packer's first pallet from bound + 1 omdozen; that count must
  also go on one carrier ALONE (the last carrier of a load is packed from what is left), else one fewer (at most
  8, never below the layers); then no hole just under it: each of the 8 counts below (`HOLE_WINDOW`) must go on
  one carrier alone too, else the figure drops below the highest hole and must again go alone (at most 4 rounds),
  since from F + m omdozen the first carrier takes F and the rest m needs one more (second review: 14,22 × 50,15
  × 72,67 cm read 42 while 83 counted 3 = 42 + 40 + 1; none of the 29 real omdozen had a hole). NO climb above the
  plenty count: the first version climbed while one more went on alone and printed 21 bowls (40 × 30 × 38) per kar
  where the packer loads 20 per kar from plenty, so 42 counted 3 karren (review of 2026-11-27). Proved since: k ×
  the figure (k = 1..5) and every count from 2F − 9 to 2F − 1 never need more than k (2) carriers, for
  Palletberekening's plan (bestPlan, the card's layers and the switch's sides) and for a PACKED quote (the packer,
  capped by MIXED). Beside it `FullLoad.alone`: the most ONE carrier takes on its own (from the plenty count, one
  more at a time while it still goes alone; frontend only), at least the figure, a few more for a few omdozen
  (21 bowls on one kar). Nothing in pallet-pack.ts changed (frozen for PACKED). Where it shows:
  - **Cards and tiles**: `CalcLine.full` (`cardFull`: the switch's sides, the card's own fit as `layer`): the
    Pallet row, the capacity title "14 omdozen per pallet", the tile figure (pallet-browser.ts) and the fit
    line `fitFacts(line)`: "4 per laag × 5 lagen · 229 cm · 280 kg" while the layers give it, else
    "Zo vol mogelijk, gekanteld · 218 cm · 55 kg" (`fullLoadWords`), ending "· één losse pallet: 40" (or kar)
    where `alone` is higher than the figure. `line.fit` stays the layers: the plan's
    whole layers, `separatePallets`, Verdeel's first share and the 3D taps' layer places (`item.up`) read it.
  - **The plan**: `PlanLine.fullCartons` (optional; the sales planner sets none) makes a one-product pallet "vol"
    at the full load (`bestPlan`'s `fullAt`; a plan's ONLY carrier at `aloneCartons`, so 39 typed where one carrier
    takes 40 reads 98 % beside "Past nog bij + 1", not "vol") and its fill the share of it (`packedPlan`: cartons ÷ that, so
    12, 13, 14 steelrozen at 260 cm read 75, 81, 88 % instead of the packer's heights 98, 81, 98 %; several
    products keep the height or weight share), and lets "Past nog bij" offer up to one full carrier
    (`roomWithoutExtraPallet`'s upper bound). 100 steelrozen at 230 cm: 8 pallets (7 × 14 vol, 2), "+ 12 omdozen"
    past nog bij; the 3D pages each carrier ("Pallet 1", 1/8) as counted.
  - **Automatisch on an empty carrier** (`plan3d`) and "Verdeel 1 pallet" (`share()`) both go through
    `shareFullPallet` (pallet-packed-plan.ts): one product at `aloneCartons`, the most one carrier takes (14
    steelrozen, not the layers' 12); several: `shareOnePallet`'s whole layers first, then topped up: the product
    with the least volume on the carrier takes its next step (1, doubling after a kept step, halving after a
    refused one; a refused single omdoos ends it), kept only while the packer still loads all of it on one carrier;
    a step that cannot fit the free volume or weight is refused without the packer. Bounded (review of 2026-11-27: a
    mistyped 3,4 × 2 × 3,5 cm omdoos froze Verdeel for 36 s): no top-up for a share of more than 600 omdozen (3D
    laden draws no more), and the work (omdozen × omdoos sizes per packer run, a refused run three times) at most
    `SHARE_TOP_UP_WORK` 8,000 (a cap on runs alone left 10-12 real cards a fifth less full and 4-6 small omdozen
    still slow; now at most ~0,26 s on a Mac, 2-6 cards as full as unbounded, 10-12 cards a few % less full in a
    quarter of the mixes). 12 Steelrozen + Rose In Dome 15x30 at 230 cm: 7 + 10, 218 cm, 167 kg. A share the packer cannot
    load on one carrier stays as the layers gave it.
  - **Taps in 3D laden** reach the card's full carrier: where no place (tapSpot), or only one partly in the air
    (spotHangs), and no layers (relaidWithOne) take one more on a carrier of one omdoos size, `packedWithOne`
    (pallet-builder-model.ts) loads its omdozen and one more as the packer does (packedFill, the switch's sides;
    the places handed out by height, the lowest standing omdoos with its id and product in the lowest place, the
    new one last, as relaidWithOne; "Opnieuw gestapeld, zo vol mogelijk"). Taps from empty reach the card on every
    real omdoos, never overlap or pass the height; one carrier alone may take its `alone` count.
  - **Kept builds**: the key's tag is 'pc2' since this round (`builderStoreKey`), so a build kept before it
    (Automatisch laid 12 steelrozen) never reopens.
  - **Catalogue** (`catalogueCartons` in catalog-load.ts: `fullLoad` with every side, `palletFit` as the
    layer): the studio's Compact preview (`catalogueUnits`) and the product page's carrier lines, the same
    figures the server's `CataloguePalletFit` prints. This replaces "alleen als het moet" (2026-11-20) for the
    catalogue's capacity only; a quote's own MIXED/STRICT layers and the order 3D's layers still use `palletFit`.
    On the 29 omdozen of 2026-11-26, 48 of the 87 standard figures went up, none down. Known: the figure is not
    monotone in the height or the spill at a few 1 cm steps away from the standards (a forced price of the
    k-carrier rule on the frozen packer: keeping the higher figure would make 2 × it need a third carrier).
- **Containers** take loose cartons per product: 20ft = the confirmed count, else
  28 m³ by volume, else the 40ft HC count × 28/68 (the product screen's "Per 20ft
  GP"); 40ft HC = the hand count, else 68 m³ ("Per 40' HC"); 40ft = scaled from a
  hand count, else 58 m³ (ContainerType). A mix is the sum of cartons ÷ each
  product's own capacity.
- **Units**: `carton.piecesPerCarton` counts sales units (displays for a display
  basis); a display column shows only when the omdoos holds whole displays of 2+.
  A typed quantity in displays or pieces rounds up to whole omdozen and says so
  ("Afgerond: 4 omdozen (…)"); the steppers move one omdoos in the chosen unit.
- **The card**: 52 px photo, range name (plus the label, plus the colour when
  two rows share a tile), colour dots or the one colour; its facts sit behind
  an "i" sheet (Omdoos, Gewicht, Inhoud, Volume, Op de pallet, Containers
  "Geteld: …" / "Op volume: …", Klant bestelt per, Varianten; "Product openen"
  or "Product aanvullen"). The table: rows Omdoos · Pallet · 20ft · 40ft ·
  40ft HC ("geteld" where a hand count counts) under Omdozen / Displays / the
  piece word, the chosen unit's header underlined; then the fit line "8 per
  laag × 6 lagen · 248 cm · 432 kg" (" · gewicht bepaalt"). Desk cards from
  600 px (`@container pc-card`) put the quantity beside the table.
- **The result** ("Resultaat"): the totals, the 20ft / 40ft / 40ft HC tiles,
  the pallet rows (two lines, coloured counts, the names for screen readers),
  products that fit no pallet, "Past nog bij" and "Verdeel 1 pallet". The phone
  leaves it out while empty or with one product without a quantity (the card is
  the answer); the desk says "Wat past erop?" or "48 omdozen per pallet".
- **Layout**: `.content.pc` is the size container `pc`. Below 760 px one column
  in the order settings (narrow desk only) → browser → cards → result
  (`.pc-side{display:contents}` and `order`); from 760 px cards left and the
  side (desk pallet panel + result) sticky right. Phone header: the pallet
  button "Pallet instellen" (one shared settings template, here in an iOS sheet
  with Klaar; changes apply live; since 2026-11-26 a second stepper row "Spill"
  under "Max. hoogte") and the trash; the caption is the pallet
  ("Europallet 120 × 80 · max 260 cm", ending "· spill 2 cm" at a picked spill
  above 0). Desk: subtitle "Pallet, 20ft en 40ft", the search, Wissen; the
  settings are a panel.
- **The capsule** (phone): while there is a plan and the result is out of view
  (IntersectionObserver, 96 px off the bottom for the tab bar) the kit's glass
  `ios-float` reads "2 pallets · 20ft 13 %" (the smallest container that takes
  everything, else "n × 40ft HC", no container part while sizes are missing);
  a tap scrolls to the result. The sheets and the capsule render after
  `.content`, outside the size container (trap rule). Still to check in the
  native host: its placement (`--tabbar-h` is 0 there) and the bottom safe area.
- Styles: the page 12.9 kB compiled, the browser 4.1 kB (16 kB warning each).
  Initial bundle 971.61 kB (188.59 kB transfer) after the pallet round of
  2026-11-04 (the page, the browser and the planner are lazy chunks; only the
  nav row, the icon and the symbol are in the first screen).

## ENROSED freight markup (2026-12-19)

Open `/countries?tab=verzendorganisaties` and choose the ENROSED-marge row. The same row is in
Bewerken. The editor saves independently of the carrier's tariff and sends the previous schedule
for a concurrent edit check. Its example sums slices of the cost including carrier surcharges
in cents × basis points, then rounds once. The initial proposal is 20% through €100, 10% on
the next €100, 8% through €500, 5% through €1,000 and 3% thereafter. Only a save activates it.
The planner reads `priced.carrierQuote` from the server because a document keeps its own schedule.
The quick quote and lane preview ask for today's. Manual extras always sit outside the percentage.

## Pallet planner (2026-11-04)

Verkoop › order › Transport & levering (`app-shipping-planner`), the same
component in the phone editor's sheet (sales-editor.ts) and the desk's
(sales-desk.ts), both `<app-sheet [wide]="true" variant="ios">`. The answer
comes first: a hero with the pallet ("Europallet 120 × 80 · max 260 cm", the
document's own height: 260 on one from before 2026-11-07, 220 on one made, sent
or invoiced from 7 to 10 November, on the
phone a button to the Lading sheet), "4 pallets" with fill words and one state
pill, "102 omdozen · m³ · kg" and the freight (phone: a button to Vracht); then
the Automatisch | Zelf indelen switch with its "i" caption, Nakijken (products
that fit no pallet, "Aanvullen"), Pallets, Producten and Vracht. Phone: rows
(64 px, two lines) and nested iOS sheets. Desk: a hero band, then
`.sp-layout` (`container: sp / inline-size`) with two columns from 720 px, the
main column and a 300 px sticky aside with Lading and Vracht; automatic pallets
are tiles, hand pallets are cards edited in place.

| File | Selector | Role | Styles (raw; 16 kB compiled warning) |
|---|---|---|---|
| `shipping-planner.ts` | `app-shipping-planner` | The shell: hero, switch, sections, the mixed offer, all overlays, desk drag. Public API kept: inputs `view`, `canEdit`, `carriers`, `customerPostcode`, `countryName`, `splitFreight`, `pricing`; outputs `patch` (`ShippingOrderPatch`) and `action` (`ShippingPalletAction`); re-exports `normalizeManualPalletType` | 6.9 kB |
| `shipping-planner-model.ts` | – | Pure: `plannerSpec`, `plannerLines`, `serverPallets` / `autoPallets`, `handPallets`, `placements`, `fillWords`, `mixedLayout`, `mixedRoom`, `checkLayout` / `layoutComplete` / `layoutPill`, `freightStrategy`, `strategyLabel`, `freightGap` | – |
| `pallet-glyph.ts` | `app-pallet-glyph`, `app-pallet-stepper` | Palletberekening's mini pallet (sm/md/lg, red top edge when too high) and the stepper | 1.9 kB |
| `planner-pallet.ts` | `app-planner-pallet` | One pallet: a phone row (a hand pallet opens its sheet) or a desk card (the glyph is the drag handle, ↑/↓ move it, ⋯ menu, "Product" chips put a product's loose omdozen on it); renders no overlays | 4.7 kB |
| `pallet-sheet.ts` | `app-pallet-sheet` | One hand pallet in an iOS sheet: Op deze pallet (steppers), Erbij zetten, Naam, Soort, Gemeten hoogte, Naar voren / Naar achteren, Pallet verwijderen; the desk opens it from "Soort en hoogte…" as a 620 px dialog | 3.4 kB |
| `planner-load.ts` | `app-planner-load` | Lading: Op pallets / Losse dozen, pallet type, max height (±10 cm up to `maxCm`: 260 on a europallet, 300 on blok and half; a higher stored height shows as it is with "+" dimmed; "Standaard" while `heightOverridden`: the document stores a height other than 260, and for a stored 220, the standard of 7-10 November, only on a concept nothing has come from (CONCEPT, never sent, not `issued`: an invoice whose history holds UITGEREIKT or is not loaded yet, `SalesEditor.issuedBefore`; no source quote, no web order, invoice, advance or split) so nothing sent, issued or invoiced on 220 moves by one tap; it and then an emptied field send 260, because the server keeps a document's height when none is sent; a pre-2026-11-07 document has no height, counts 260 and gets no Standaard; a height above the type's limit (an old europallet at 280) comes down only after "Max. hoogte naar 260 cm?" with Verlagen, for "−", typing, Standaard and the switch to Euro alike, since it cannot go back up; Annuleren keeps everything and `fieldKey` renews the field), "incl. pallet 14,4 cm"; under it the Spill row (2026-11-26, `spillShown`: only when the server sends `totals.palletSpillCm`): stepper 0-5 cm, step 1, "cm per kant", on a kar "cm per lange zijde" (`spillUnit`: Palletberekening's wording, the stepper's screen-reader label follows it; no separate note), showing the document's stored pick, "Standaard" while `spillOverridden`, and `spillNote` ("Telt hier zonder spill: dat scheelt een pallet.") while the server priced the document without its pick; no new styles | 1.0 kB |
| `planner-freight.ts` | `app-planner-freight` | Vracht: the five bases, their details, the carrier's "Opbouw" (`SalesApi.carrierQuote` for the shipped pallet count), Later bepalen, the split part's amount | 4.4 kB |
| `pallet-stack.ts` | – | `palletTypeLabel`, `relabelPallets`, `nextPalletLabel`, `trimPallets`, `estimatePalletHeightCm`, `normalizeManualPalletType`, `PALLET_TYPES`, `PALLET_PRODUCT_COLOURS`, and the counts `automaticPallets`, `shippedPallets`, `automaticLinePallets` | – |

- **Automatisch is the server's** count and layout, which the freight follows
  (`PricedOrder.totals`, optional for an older server): `palletRule` MIXED
  stacks the products together with Palletberekening's `planPallets` (new and
  concept documents; Emre 2026-11-04 "Ja, gemengd tellen"; never more pallets
  than STRICT, a plan that would is the separate layout), STRICT keeps every
  product on pallets of its own (documents past concept keep the count and the
  freight they were sent with); `palletsAutomatic` is the count freight, the
  PDF, the portal and the website quote use without a hand layout; `autoPallets`
  the pallets (`items` {productId, cartons, layers}, `heightCm` with the wood,
  `weightKg` 0 when unknown). `serverPallets` shows exactly those, a run of equal
  full pallets of one product as one row ("Pallet 1–2"). An older server sends
  none: `autoPallets()` lays out `palletsStrict` here, shown only when it adds up
  (never two counts on one screen). The "i" caption follows the rule. Producten:
  "n pallets" are the automatic pallets the product stands on; "+n past" is the
  room on its own last pallet (STRICT) or `mixedRoom` (MIXED: Palletberekening's
  `roomWithoutExtraPallet` on this screen's plan, only while that plan gives the
  server's count and at most 30 pallets).
- **Every other count** without a hand layout reads `shippedPallets(totals)` =
  `palletsManual || (palletsAutomatic ?? palletsStrict)`: the desk KPI and
  Levering rail, the phone hero and step 3 (`palletTotal`, `palletFigure`,
  `palletSummary`, `freightBasisLabel`), the sales list rows, `SalesView` and the
  carrier quote. A phone line card counts the automatic pallets the line stands
  on (`automaticLinePallets`, a shared pallet counting for each of its products).
- **Zelf indelen** (`SalesEditor.autoLayout`, after `pricingSettled`; the copy
  itself is the pure `copiedLayout(order, figures)` in shipping-planner-model.ts
  since 2026-11-26) copies
  `autoPallets` one to one ("Pallet n", `palletTypeLabel(profile)`, heightCm
  null) when it holds `palletsAutomatic` pallets, else the strict derivation;
  products that fit no pallet stay loose (Nakijken), nothing fits → one empty
  "Pallet 1". "Indeling bijwerken" (Levering, loose omdozen that fit) and
  "Indeling opnieuw maken" (after a pallet type change) run the same copy, so
  the server must send `autoPallets` with a hand layout present too. On a
  document that stores a spill those two REMAKES copy from the server's answer
  for the draft without its hand layout (`layoutFigures`, see "Spill" below). On a
  PACKED document every copied pallet gets its `source` (see "The copy
  remembered" under Zo vol mogelijk).
- **A hand pallet's weight** (`handPallets`) is its omdozen times the line's
  weight over its omdozen; the server rounds a line's weight to 0.1 kg, so a
  pallet it filled to exactly 700 kg can read 700.04 here. "te zwaar" (the
  pallet's status, the layout pill and Verstuur's "Een pallet weegt meer dan
  700 kg" through `checkLayout`) therefore compares the weight rounded to
  0.1 kg (review, 2026-11-04).
- **The mixed offer** "Gemengd: m pallets · k minder · Indelen" shows only under
  STRICT (or on an older server), on a concept the planner can edit, and when `mixedLayout`
  (the frontend's `planPallets`, skipped above 200 separate pallets) needs fewer
  pallets than the automatic count. It patches a hand layout, which then counts
  for the freight.
- **Undo toasts** instead of window.confirm: "Eigen indeling gewist", "Gemengd
  ingedeeld", "{label} verwijderd" (an empty pallet goes without one), "Indeling
  opnieuw gemaakt", each "Ongedaan maken" patching the snapshot back; the
  planner dismisses its toasts when it goes. An edit made within a toast's
  window is overwritten by its undo.
- **Overlays outside `.sp-layout`**: the pallet sheet, the Lading sheet, the
  "Op welke pallet?" menu and the desk ⋯ card menu render at the root of the
  planner's template, because the container query traps position:fixed;
  `PlannerPallet` and `PlannerFreight` render none. Phone sheets nest on
  Sheet's stack. On the desk a menu is a `.cm` popover inside the sheet's
  dialog: `Sheet.onKeydown` leaves Escape to an open `.cm` in its dialog, so the
  first Escape closes the menu and the second the sheet.
- **Inputs**: `pricing` (the hosts' `pricingStale()`, the figures being worked
  out again) disables Zelf indelen, Indelen and Indeling opnieuw maken, so no
  layout is cut from older figures. `splitFreight` (a financially locked split
  part) shows only "Transport voor dit deel" (patches `manualFreightEur`,
  "Handling blijft behouden"); the hosts' own field for it is gone.
- **Saving**: every patch and action goes through the editor's
  `enqueueShipping` and is autosaved 300 ms later by `flushTransport` (a
  concept's whole draft through `updateOrder`, a sent document's
  `updateShipping`). `transportQueued` marks a transport change of its own that
  no save has taken along yet; each save of the loop clears it, a change made
  meanwhile queues again, a refused save restores it. A hand layout that only
  followed the lines (`removeLine` trims its pallets, "Tijdelijk niet
  beschikbaar" prunes them, a lowered quantity `layoutFollowsLines` at the
  next preview or save) is shipping-dirty without
  being queued: no autosave, Klaar or leaving sends it; Opslaan and the leave
  question do (review, 2026-11-04), and `transportSaveStatus` reads "Indeling
  gaat mee met Opslaan" meanwhile instead of "Transport automatisch opgeslagen"
  (the Levering card, the desk rail and both sheets' foot). Klaar, ×, Escape
  and the backdrop always close the sheet. A refused save (`transportRefused`:
  queued, dirty and a `saveError`) stays in the Levering card and the desk rail
  as "Transport niet opgeslagen" with the reason, Opnieuw and "Wijzigingen weggooien"
  (`discardTransport`: the shipping fields as last saved, the rest of the
  draft kept); leaving then asks the usual question, where Niet opslaan leaves.
  On a sent document a freight basis that cannot price yet (`freightGap`: Per
  m³ without a rate, Vast bedrag without an amount, Landentarief with loose
  cartons) holds as "Nog niet opgeslagen · vul het tarief per m³ in" instead of
  being refused. "Losse dozen" on Landentarief or a carrier prefills Vast bedrag
  with the current freight; straight back to pallets restores the pallet freight.
- **Styles**: the dead global `.pallet`, `.pallet__*`, `.pallet-warn` and
  `.pallet-intro` rules and their touch and coarse-pointer entries left
  styles.scss; each planner component styles only its own classes (`sp-*`,
  `ps-*`, `fr-*`, `ld-*`, `pg-*` / `st-*`) and sizes kit pieces (segmented,
  sheet, context menu) without restyling them. Media queries are written out in full (desk
  `(min-width: 1024px), (min-width: 680px) and (hover: hover)` and the phone
  pair); the columns follow the container query only. Nothing went into the
  styles of sales-editor.ts or sales-desk.ts, both about 18.7 kB compiled and
  over the 16 kB warning since before this round.
- Seen only in headless Chrome so far: the nested phone sheets in iOS Safari
  and the native host, and the desk drag (synthetic pointer events).

### The order's pallets in 3D (2026-11-20)

Emre: "3d pallet ook bij verkoop order bij pallet indelen zetten". `app-order-pallets-3d`
(order-pallets-3d.ts) opens Palletberekening's builder (`app-pallet-builder`, three.js in its
lazy chunk through the wrapper's `@defer`) on the order's pallets, one at a time with ‹ 2/4 ›:
- What it shows (`order-pallets-3d-model.ts`, no Angular): the planner's pallets, i.e. the hand
  layout (`order.pallets`), else `priced.totals.autoPallets` (every pallet of a run on its own),
  else an older server's strict rows; none for loose cartons or when the automatic pallets do not
  add up to the server's count. `palletBuild` lays every product in whole layers of `layerSlots`
  (never more per layer than the order's `cartonsPerLayer`), bottom to top in the pallet's order,
  a short layer as high as a full one, on the side `palletFit` stands it (upright; on its side
  only when it fits no pallet upright, as the server counts since 2026-11-20), then `settle`.
  Omdoos sizes come from the
  catalogue (the priced line has none): the planner gets `[products]` from the editor. Checked on
  real orders: count, height and weight per pallet equal the planner's.
- Builder inputs added for it: `storeKey` optional (null keeps nothing; since 2026-11-26 it is
  no longer the carrier but Palletberekening's `builderStoreKey`, and the order's 3D passes
  none), `initialBoxes` (since 2026-11-26 also what Palletberekening's view starts from when
  nothing is kept), `buildKey` (a change restarts from initialBoxes: next pallet, or other
  omdozen), `fixed` (omdozen turn and move, none comes or goes; Automatisch reads "Zoals
  berekend" and lays initialBoxes again; no Leeg, +1, Weg or +), `heading`, `pages`/`page`/`paged`,
  `autoBoxes` and `countedNote` (2026-11-26, Palletberekening only: see "Palletberekening: Spill,
  and 3D laden draws what the plan counts"),
  `notice` (omdozen without sizes not drawn, sizes changed since pricing, measured height, own
  pallet type). The builder now hides the app's tab bar like a sheet (HostBridge.overlay,
  counted), keeps Tab inside, focuses Sluiten and gives the focus back on close.
- Entries: planner "Pallets" head `3D`; automatic and locked rows are buttons (cube icon);
  a hand card's ⋯ menu "Bekijk in 3D"; the phone pallet sheet "Bekijk in 3D"; and outside the
  planner "Pallets in 3D bekijken" in the desk Levering rail, the phone editor's transport card
  and the phone read view, so an accepted or shipped order can be viewed too. Disabled while
  the figures are being priced again (planner rows stay buttons then; `open3d` waits).
- Over a sheet: the Sheet leaves Escape and Tab to an open `.pb3` or `app-order-pallets-3d`
  (the host exists while "3D laden…" shows, and its own Escape closes the view then); global
  shortcuts count both as an overlay (key-context.ts), so "?" no longer opens under the 3D.
  The screens close their 3D in `reload`/`load` and `canDeactivate`: it never opens again by
  itself on the next document, and the leave question is never hidden under it.
- The notice says why omdozen are not drawn: "zonder maten" or "te groot voor deze pallet"
  (a hand pallet may hold an omdoos the planner marks "Omdoos te groot").
- `layerSlots` rounds its centring once (0.01 cm): rounded slot by slot, 33,33 cm neighbours
  overlapped by 0.01 cm and settle stacked one on the other (no catalogue size has two decimals
  today).

### Zo vol mogelijk, Kantel in place, the Duo's tablet canvas (2026-11-25)

Emre on VF-2026-0017 (sales/125): "bij een order van 3 pallets eerst de eerste proberen helemaal te
vullen en je mag kantelen", "omdraaien gaat precies maar kantelen niet zo goed", "omkantel knop
ontbreekt", "kan beter en mooier op iPhone Duo in webvorm".
- `pallet-pack.ts` (no Angular, integer units: hundredths of a cm and of a kg, so a server port can
  count the same): pallet by pallet, the lowest free floor rectangle (fully carried by the deck or a
  flat top) gets a block of one omdoos kind on one side (rows along, rows across, layers up). Up to
  8 candidate blocks are each tried by finishing the pallet the quick way (largest block each time);
  a try that takes everything still to load wins (89 omdozen went on 2 pallets where 88 and 90 go on
  1), and a pallet that could take all that is left but leaves omdozen over is tried again from every
  first block (17 of 81 × 54,5 × 26,5 went on 2 where 16 and 18 go on 1); then the fullest end, a box
  on its side counting 5 % less (`TIP_COST`: the 24 domes of pallet 1
  stay upright, 81 cm half hearts and 90 × 60 × 73 bears lie down); on a tie the lowest end, so the
  last pallet stands low and wide. A full block is also tried as its `lower` twin, only as high as
  the floor's best pattern of rows needs (`floorPattern`, both turns), so the rest of a layer goes
  beside it (24 × 50 × 30 × 30: 120 cm, not a 180 cm tower). Colours with the same omdoos size are
  one kind (the heaviest colour's weight) and share layers. Weight limit per pallet; what fits no
  side stays in `left`. Checked on 3000 random loads (no overlap, nothing floating or off the deck,
  every omdoos once); 60 different omdozen pack in ~40 ms. VF-2026-0017: 90 % · 91 % · 41 %
  (was 56 % · 93 % · 70 % on the server's layers), still 3 pallets.
- `orderLoad3d` (order-pallets-3d-model.ts) replaces `palletBuild`: a MIXED document without a hand
  layout is loaded again with the packer, used only when it needs no more pallets than
  `autoPallets`, nothing is left and every product has sizes; fewer reads "Past op 2 pallets · de
  order telt er 3". STRICT documents, hand layouts and a failing plan keep the listed pallets, each
  as `handLoads` lays it, else in whole layers from the floor (past the height in orange/red). The
  count, the planner's rows, Zelf indelen, the PDF's pallet column and the freight stay the
  server's (`mixedPallets`): 3D and the list can differ per pallet; the subtitle says "zo vol
  mogelijk". A 3D button on a planner row from the second one opens on the packed pallet that carries
  most of that row (`pageForListed`); the general button starts on pallet 1.
- PACKED (same day, Emre: "Ja, ook telling en vracht"): new documents count with the server's
  `PalletPacker`, this packer step for step (see the backend's AI-CONTEXT "PACKED"); `PalletRule` gained
  'PACKED'. For a PACKED document `autoPallets` are the packed pallets, so the planner's rows and the 3D
  pages carry the same omdozen; MIXED documents (sent before, or an invoice of a MIXED quote) still list
  the layered pallets while 3D shows them packed. The planner explains PACKED and shows no "+N past"
  under it: packed, the count is not monotone (a few omdozen more can take a pallet less), so "+N"
  would promise room for fewer that the count may not keep. `pallet-packed-plan.ts`: `packedPlan`
  (PlannedPallet from the packer: parts in first-laid order, layers = start heights) and `bestPlan`
  (packed unless whole layers need fewer, as the server's guard). Palletberekening's plan is `bestPlan`
  on the cards' own fits (its switch "Omdozen mogen kantelen" stays its own, Emre 2026-11-15/20; a quote
  may count a pallet more where whole layers decide), its "+ N omdozen" buttons add exactly what was
  tried, packed up to 10 pallets and 6 cards (beyond: layers; each try is a whole re-pack on every keystroke). With
  the switch off the packer can need more than layers (VF-2026-0017 upright: 4) and the layers stand.
- FROZEN since the push of 2026-11-25: `pallet-pack.ts` counts PACKED documents on the server (PalletPacker,
  identical, with PalletCalculator.packedPallets, mixedPallets and fit around it). A change in its behaviour
  re-counts every sent and paid PACKED document; it needs a new rule value (PACKED_2) and copies of both packers.
  3D tuning goes elsewhere (`pallet-hand-load.ts`, the builder), never into the counting steps. Release order:
  the frontend first, the backend 20-30 minutes later (an open tab takes a new build only after 10 minutes).
  The spill (2026-11-26) is no change of the steps: it is the deck they are given (`packDeck` = the floor plus the
  document's spill, as `PalletPacker.deck`), an input like the profile and the height; without spill the deck is
  the floor itself and every PACKED count is what it was. No PACKED_2. See "Spill" at the end of this file.
- Hand pallets (`pallet-hand-load.ts`, `handLoader`, worked out per pallet only when asked): the packer is greedy, so
  some of the server's PACKED pallets do not go on one pallet packed alone. A listed pallet of the order's own type on a
  PACKED document is tried with the pallets after it (as the server loads a list: a Zelf indelen copy comes out as the
  server's pallet), alone (weight left to the row's own check, so a heavy pallet reads "te zwaar", not "te hoog"), then
  with omdozen put back: every waiting product one or two more, then one product 1-40 more or fewer (a lowered
  quantity takes its omdozen off the last pallets, `trimPallets`; a raised one puts its extra on later pallets), a few
  on every product first, 320 packs per pallet at most, a memo of 300 pallets keyed on every carton size. Each kind
  weighs its heaviest colour over the whole order (the server's rule). Extra boxes of a larger load come off the top
  and what stood on them comes down (settled). Any try that works is a real arrangement of the pallet's own omdozen,
  so more tries never make a pallet fit that does not. Planner (PACKED, own type): a pallet that carries what an
  `autoPallets` pallet carries takes the server's height; else `handLoader`'s top; else, when it holds no more of any
  product than the pallet Zelf indelen copied it from (its `source`, below), that part of the copied pallet; else, when
  it holds no more of any product than a server pallet (`within`), that part of the server's pallet (`partOf`), at most
  its height; else whole layers (the layer estimate, which may say "te hoog" and block Versturen). MIXED/STRICT
  documents and other pallet types keep the layer estimate and whole-layer glyphs, as before. On the reviewers' 4,600
  orders after a server re-price, before the copy was remembered: 0 false "te hoog" for fresh copies, one product
  lowered by any amount, raised with the extra on a new or the last pallet, reversed, split, moved, retyped or measured
  pallets; 0.02-0.09 % for two lowered, all lowered by one or a product removed; 1 % for a reorder followed by a lowered
  quantity. With the copy remembered: 0 in all 18 flows.
- 3D listed branch: on PACKED a pallet of the order's own type that carries what server pallet j carries is drawn from
  `handLoader` over the server's own list at j (whatever its place in a hand list), else from the hand list's tries,
  else as `partOf` the pallet it was copied from (its `source`), else as `partOf` a server pallet that holds it; any
  other pallet (MIXED, STRICT, another type) is packed on its own, as before (a STRICT part pallet stays one low layer);
  where nothing takes it, whole layers per product from the floor, as the planner estimates it. Checked: nothing drawn
  above the height where the planner says it fits (47,000 pallets, PACKED and MIXED, copies, trims, automatic), no new
  STRICT towers. A PACKED document loaded otherwise than the server listed reads "Omdoosmaten gewijzigd sinds de
  berekening" on every page.
- The copy remembered (2026-11-26, `OrderPallet.source`; backend `sales_pallet.copy_source`, varchar(4000)). The packer
  is greedy, so once a quantity is lowered or the pallets are reordered neither the server's new run nor `handLoader`
  always rebuilds a pallet the server loaded at copy time. `SalesEditor.autoLayout` (Zelf indelen, Indeling bijwerken,
  the planner's Indeling opnieuw maken) therefore writes on every copied pallet of a PACKED document
  `PACKED|<profile>|<loaded height>|<run: productId:omdozen,… in line order>|<place in the run>|<its own omdozen>`, e.g.
  `PACKED|EURO_120X80|260|12:24,15:8|0|12:20,15:8` (`copySources` in pallet-hand-load.ts; a source past 4,000
  characters is not written). `copiedLoader` reads it back (`readCopySource`, strict; anything else is no source):
  only while the order's profile and loaded height (`plannerSpec`) are the source's (and, since 2026-11-26, the
  spill the order counts with is at least the source's: see "Spill", "The copy source"), it loads the run again as
  `PalletCalculator.packedPallets` does (`copyRun`: one kind per omdoos size in line order, the heaviest colour's weight,
  every side, the colours handing out a size's boxes in turn; memo of 24 runs keyed on deck, sides, run and catalogue),
  on today's deck with today's catalogue, so it is always a real load; and it counts only when the pallet at the
  source's place carries exactly the source's own omdozen (a run the server laid out in layers instead, MIXED
  fallback, or sizes changed since the copy: nothing). A hand pallet that holds no more of any product than that is
  `partOf` it, never higher; one that holds more of any product gets nothing from its source. The step comes after
  `handLoader`, which loads a trimmed pallet fully carried where it can (`partOf` lets what stood on a box that came off
  come down, so a box may stand partly carried: 3D shows that only where handLoader finds nothing). Edits keep the
  source (the editor's pallet actions spread the pallet, `trimPallets`, `relabelPallets`; the server's reconcile, prune,
  renumber, Factuur maken and Kopie maken carry it); a pallet made by hand (+ Pallet, Gemengd indelen, MIXED/STRICT
  copies, an older server's strict derivation) has none. Checked on the reviewers' 4,600 orders (the PACKED round's
  scen10.ts and 3d-model/hand.ts with copies that carry their source, plus neg.ts; kept in the hand-source notes next
  to the session notes): the run loaded again equals the server's pallet, omdozen and height, on all 24,154 pallets of
  documents the server packed (the 281 of MIXED-fallback documents get no use of their source); 0 false "te hoog" in
  all 18 edit flows (production before: 1 % after reorder + lower, up to 0.09 % for a product removed); every pass from
  a source is a real load (22,026 trimmed and shuffled pallets: no overlap, nothing off the deck or above it); a pallet
  with 1-3 omdozen more than its copy reads exactly as without a source (4,600 pallets), one loaded past the deck's
  volume by hand always reads "te hoog" and blocks (4,600); 3D draws nothing above the height where the planner says it
  fits. Release order is free: an older backend ignores the field (Jackson's FAIL_ON_UNKNOWN_PROPERTIES is off), an
  older frontend keeps it on pallets it loads and writes none.
- Glyphs (`glyphBlocks`): whole layers per product where those add up to the pallet's height (MIXED,
  PACKED's fallback to layers, a layer estimate), else each product's share of the load's volume.
- Builder: the order's view now has Kantel (`turnable` true). `reshape` acts in place: same base
  and middle, `ridersOf` (what stands on it, transitively) goes up by the height it gains, a
  collision with anything else (also of what rises with it) lifts it out to `nearestSpot` (its level first) and only then on
  top. `animateNext` tweens the moved boxes for 280 ms (none under prefers-reduced-motion). "Zoals
  berekend" is disabled while nothing moved (`pristine`). Palletberekening's Automatisch filled one
  carrier with `packedFill` from every omdoos on the cards (`builderParts`) until 2026-11-26; since
  then it lays the plan's page (`builderView().auto`, `builderParts` is gone) and `packedFill` remains
  for the 'full' try of `planPage` and above 200 carriers; `computedFill` is gone.
- Layout: `.pb3` resets `--safe-*` to env() (the side rail's lane of the page below leaked in as 88 px
  of padding). Tablet canvas `(hover: none) and (orientation: landscape) and (min-width: 760px) and
  (max-width: 1023.98px) and (min-height: 560.02px)` = `TABLET_QUERY` (the `tablet` signal follows it
  live): the load left, the panel right with the chosen box (`#pick` template) at its top; with
  `html[data-duo]` or host device duo (`pb3--duo`) the columns meet on the hinge, 475.5 px. Wide
  phones upright (600-1023): the chosen box's bar is one row. Narrow (<= 420): the subtitle may
  wrap, disabled tools wait out of sight, the card drops its count line. Folded sideways: two short
  lines per product in the side column.
- Checked locally (backend of main on a restored test dump; quote 114 = VF-2026-0017's lines) on
  desk 1280 and the Duo's 867 × 669, 669 × 900, 382 × 678 and 594 × 406 with touch, real mouse and
  touch input: open, choose, Kantel, Draai, page; a hand pallet (103), VF-2026-0010 (519 omdozen,
  STRICT: listed pallets), Palletberekening's Automatisch.

### One draw a frame while the view turns (2026-12-07)

`BuilderScene` (pallet-builder-scene.ts) draws on demand: `render()` marks the view dirty and asks
for one animation frame; `tick` draws once and asks for the next frame only while the camera or a
box moves, and only when none is asked for yet. Until 2026-12-07 `tick` asked again although the
controls' change event inside `controls.update()` had just asked through `render()`, so the ticks
doubled every frame of a turn: 60-64 draws a frame on a desk with 150 omdozen (frames of 50-83 ms),
up to 69 on a phone profile (390 × 844, DPR 2, CPU 4×; p95 417 ms). Now one draw a frame while
turning (16.7 ms frames in the same runs) and none at rest. The OrbitControls damping (0.12) now
plays as set: the camera trails the finger a little and settles about a second after letting go
(the extra updates used that glide up within a frame or two). `frameView` (Beeld terugzetten, a
carrier switch) first ends what is left of the glide with one update without damping, as the
website's `cargo/scene.ts` does, so the view still lands exactly where it is put.

## Catalogus PDF: prijzen voor een klant (round 3, 2026-11-06)

Emre (2026-11-06): pallet always next to 20ft and 40ft in the PDF; with "Prijzen
tonen" on, a "Prijzen aanpassen" popup to change prices once, an optional target
customer so the ERP keeps who got which price, and stored prices per customer that
an export for that customer takes. The backend decides every printed price
(`CatalogExportService`, out-ports implemented in sales); the studio previews,
collects and checks. Order per product: one-off (this PDF) > the customer's stored
price (status ACTIVE: not expired, basis still the product's) > catalogue price
(`computedSalesPriceEur`) > "Prijs op aanvraag". Every amount is EUR excl. VAT on
the product's own sales unit (per display when sold per display), at most 2
decimals (more is refused, never rounded), 0 < price < 1 000 000.

| File | Role | Styles (budget size) |
|---|---|---|
| `catalog-export.ts` | The studio: the block under Prijzen tonen, request, guards, errors, preview, tab storage | 16.0 kB of 16 (no room: new styles go in a child component) |
| `catalog-price-sheet.ts` | `app-catalog-price-sheet`, the Prijzen aanpassen popup: prices, taking products in, "Alle n gevonden"; `mode="customer"` for the customer's Klantprijzen | ~10 kB |
| `catalog-product-selection-state.ts` | Pure: selection helpers and the catalogue search (`catalogSearchKey`, `catalogSearchWords`, `catalogSearchText`, `catalogSearchMatch`), shared by step 03 and the sheet | – |
| `catalog-prices.ts` | Pure: `priceBasis`, `pricePrintable`, `basisChanged`, `standardPrice`, `printedPrice`, `changesPrint`, `requestOverrides`, `priceProblem`, `percentPrice`, `oneOffPrice`, `storedOverride`, `recipientSlug`, `todayIso` | – |
| `core/api/catalog-api.ts` | `CatalogExportRequest` + `customerId`, `recipientName`, `pricesValidUntil`, `priceOverrides` (`CatalogPriceOverride`); `CatalogPreflightResult` + `prices`, `priceWarnings`, `recipient`; `CatalogPricesInvalid` | – |
| `core/api/customer-price-api.ts` | `CustomerPriceApi` (list, save, history, exports, exportDetail), shared with the customer sheet's block | – |

- **Pallet, 20ft, 40ft** in the compact preview, in that order, one line:
  "Pallet: 144 · 20ft: 1.794 Auto · 40ft HC: 4.356" (grouped in the document
  language, "-" when unknown). Pallet and kar = `catalogueUnits(product,
  carriers().pallet | .kar)` (catalog-load.ts): whole omdozen of `palletFit`
  × `piecesPerCarton` on the heights and the spill picked under "Laadhoogte en
  spill" (standard 260 / 230 / 2), the frontend copy of what the server's
  `CataloguePalletFit` counts with; 40ft is the carton's
  `hcCapacity`. If `enrosed.pallet.*` is ever set on the server, preview and
  PDF disagree.
- **Under Prijzen tonen** (only while on): "Voor klant (optioneel)" (Geen
  klant, the customers as "company — city" from `SalesApi.customers()`, loaded
  the first time prices are on, and "Andere naam…" with "Naam op de
  prijslijst", max 120, for a fair lead without a customer record and without
  stored prices), "Geldig tot (optioneel)" (`app-date-field`; "Ligt in het
  verleden" under it) and "Prijzen aanpassen (n)" with "n klantprijzen" (the
  chosen customer's ACTIVE prices among the selected products, from
  `CustomerPriceApi.list`). n counts the one-off prices the request carries.
  Another choice in the select clears the one-off prices after "Andere klant
  kiezen?" (Annuleren puts the select back). The prices remember who they
  were typed for (`pricesFor`: 'c<id>' or 'n:<name>', case and spacing aside,
  kept in the tab state with them): a free name left by blur or Enter that
  differs asks the same question, with "Zelfde klant" (keeps them, a
  corrected spelling) and Annuleren (puts the previous name back); Download
  and Prijzen aanpassen ask first while a new name is still in the field.
  Prices typed before any name follow the first name given. The action bar
  reads "Met prijzen · voor {klant}" (the phone drops the language for it);
  the preview prints "Prijslijst voor {klant}" in the document language on
  the cover and under the compact title (`COMPACT_PREVIEW_COPY.priceListFor`;
  the PDF has its own copy keys) and shows the printed price with its unit
  ("€ 21,60 per display"; in Dutch the product's own unit, "per stolp", in
  the other languages `perPiece` / `perDisplay`, the PDF's words).
- **Never in the device draft**: customer, free name, validity and one-off
  prices live in sessionStorage `enrosed.catalogBuilder.prices.v1` (this tab,
  read back field by field), so the next customer cannot inherit them; the
  builder state in localStorage keeps only `includePrices`. A stored customer
  that no longer exists is dropped with a toast once the list loads, and its
  one-off prices with it (they must not reach a general price list).
- **The request** carries the new fields only when set and prices are on, so
  without them it is the request every server knows. One-off prices go for
  selected products only and only when they change what the PDF would print
  (`requestOverrides`); one typed on another unit than the product's now goes
  along so the server names it.
- **Prijzen aanpassen** (`app-sheet variant="ios"`, wide on the desk): the
  colours of one product stand below it (Emre, 2026-11-07). A product is one
  family + variant size + sales unit (`groupKey`: sizes and units have prices
  of their own, so another size is another product); a product with one
  colour in the list, or without a family, stays a plain row. The product's
  line: its name (the family's name when its colours carry different names;
  the size only while the family is in the list in more sizes, kept whole),
  "4 kleuren · per stolp" (phone "€ 54,00 / display · 4 kleuren"), Catalogus
  and Klant ("verschillend" when the colours differ) and one field: typing
  there puts that price on every colour (`setGroupPrice`), emptying it puts
  every colour back to its standard; it shows a price only while every colour
  has the same typed one, else empty with what they all print or
  "Verschillend". Its ⋯ ("Op aanvraag", "Terug naar standaard") acts on every
  colour. Below it each colour: smaller photo set in, "Rood" only (the full
  label when the colours do not tell them apart: "3 varianten"), its own
  field; on the phone a colour named by its colour alone is one line
  (`.cps-row--compact`, field 100 px like the product's) unless it has a chip
  or a message (`.has-note`); variants with names of their own keep the row's
  two lines with the SKU.
  A search for the product keeps all its colours, one for a colour or SKU
  shows the colours it finds under "1 van 4 kleuren"; while a search or
  "Alleen aangepast" hides some colours the product's line has no field and
  no ⋯ (a price there would reach colours out of sight). A price typed on all
  colours that they refuse (unit changed since, the server's word) puts the
  colours' message on the product's line too ("Nakijken per kleur" when they
  differ); "Op aanvraag" on all of them marks it changed. Each row: photo, name · variant (a size the name already ends
  with is not repeated), then "SKU · per stolp" (desk;
  Catalogus, Klant and In deze PDF columns, Klant only with a stored customer,
  a stored price that does not apply struck through with "verlopen" or
  "prijsbasis gewijzigd") or "€ 4,96 / stolp · SKU" (phone: the name has line
  1 to itself, the field and the meta line 2; the price and its unit never
  shrink, the SKU takes only the room left, and the row shows one chip, the
  most urgent: "onvolledig", "onder kost", else the stored price's "klant",
  "verlopen" or "nakijken", the customer block's word for a changed basis). The
  field's placeholder is what the PDF prints without a change; "onder kost"
  compares the shown price with `landedCostEur` and stops nothing. Row menu
  (⋯, `app-context-menu` inside the sheet body so the desk popover is above
  the overlay): "Op aanvraag" and "Terug naar standaard". Tools: search,
  "Alleen aangepast", a −/+ toggle (the phone's decimal keypad has no minus),
  a percentage and "% op alles" (from what each row prints without a change,
  never compounding, whole cents half up; on the rows on screen: "% op 8"
  while a search or the chip narrows the list), "Alles terug". Nothing applies
  until "Toepassen (n)"; closing with changes asks first. With a stored
  customer, "Ook bewaren als klantprijzen van {klant}" (hint "Ook op offertes,
  facturen en de website", no date: a typed price equal to the colour's own
  active price is not sent, so its end date stays; Emre asked what the box
  was for) first PUTs the typed prices
  (not "Op aanvraag") with source CATALOG_EXPORT: product, price and the unit
  it was typed on (`basis`, `piecesPerUnit`, round 3c), plus
  `validUntil` when the PDF has a validity that is not past, so a stored note
  and end date stay (the backend keeps a field a change leaves out); without
  such a validity a stored end date that already passed is sent as null, so
  the kept price applies again instead of staying "verlopen"; the
  answered list replaces the customer's prices, so the same prices stop being
  one-offs. A display sold per display without its piece count prints "Prijs
  op aanvraag" whatever it is given (the server's printable(),
  `pricePrintable`): its row reads "Op aanvraag" instead of a field, with the
  chip "onvolledig" and the reason in its title and row menu, and the compact
  preview says "Prijs op aanvraag". A row with an invalid price or a unit
  changed since it was typed blocks Toepassen until it is typed again or
  reset.
  **Taking in and one price for what is found** (Emre, 2026-11-07: "alle
  domes van 12x25 kunnen kiezen in 1x om dan de prijs te zetten", instead of
  adding products one by one in step 03 between two visits to the sheet). The
  sheet gets the whole catalogue (`catalogue` = `orderedProducts()`,
  `selected`) and opens even with an empty PDF ("Zoek een product om op te
  nemen."). Its search ("Zoek in de hele catalogus…", the desk's first focus;
  Enter goes to the found field or the first price) finds what the PDF does
  not have yet under "Niet in deze PDF", above the list so it stays in sight
  above a keyboard: one line per product built from the matching colours
  only, the whole line takes them in (pill "Opnemen"), "Alle n opnemen" all of
  them. Taken in (`added`) they are rows like the others with the chip "nieuw"
  (on the product's line when all its colours are new), count in "Toepassen
  (n)" and under "Alleen aangepast", and leave again through "Niet opnemen" in
  a ⋯ (only what was taken in here; a product already in the PDF leaves in
  step 03). A one-off left from an earlier PDF does not come back with a
  product taken in. Toepassen emits `included` (after the keep PUT, before
  `applied`; the page adds the ids with `selectProductIds`) and one toast
  ("8 prijzen bewaard voor X · +8 varianten in de PDF"). While a search shows
  rows of more than one product, or part of one, the list starts with "Alle 8
  gevonden" (tinted, a magnifier for a photo, "7 producten · per stolp"): its
  field types one price on exactly the printable rows on screen, never one a
  search hides, and exists only while they share one unit basis (`unitKey`:
  `priceBasis` basis + pieces per display; a stolp and a stuk are both per
  piece, the words then show in warn colour) — else "Eenheden verschillen";
  its ⋯ has Op aanvraag, Terug naar standaard and Niet opnemen; "n onder kost"
  as a chip with its count. Never with "Alleen aangepast" on (rows would come
  and go while typing). The refusal of a kept price (409 BASIS_CHANGED) holds
  per `catalogue()` identity, so taking a product in does not drop it. On the
  phone a product's line may take two lines (the end of a name tells "… 25 cm"
  from "… 20 cm"). The search (also step 03's): no case or accents, 12x25 =
  12*25 = 12×25 = 12 x 25, "30 cm" = "30cm", words in any order, a size word
  never inside a larger number ("2x25" does not find "12x25"), a word of 4+
  letters ending in s also finds its singular; it reads the product's, the
  family's and the Dutch catalogue name and colour, Maat, colour, category,
  SKU and barcodes.
- **Download**: preflight first. Old-server guard: a request with a customer,
  a free name, a validity or one-off prices is refused on the screen when the
  preflight has no `prices` ("De server kent prijzen per klant nog niet…"); a
  plain request with prices still exports. `ready` keeps meaning translations
  only. 409 `CATALOG_PRICES_INVALID` shows its `priceIssues` as a list in the
  error card with "Prijzen aanpassen" (instead of "Opnieuw proberen"); the
  sheet then opens on "Alleen aangepast" with the server's words on the rows
  as sent; a BASIS_CHANGED reloads the products quietly (`refreshProducts`,
  not `load()`, which would clear the card). After the PDF, `priceWarnings`
  stay in a card "PDF gemaakt met n opmerkingen" until the request changes.
  The file is `enrosed-prijslijst-<slug>-<lang>.pdf` with a recipient (the
  preflight's `recipient.name`, else the screen's; the slug as the server's
  Recipient.fileSlug: NFD, every \p{M} dropped, lower case, other runs one
  dash, 60 at most, "klant" when empty), the usual names without.
- **Round 3c (2026-11-06)**: a kept price on a unit the product has left since
  the tab loaded is refused (409 CUSTOMER_PRICE_BASIS_CHANGED, nothing stored):
  one toast "Niets bewaard: de prijsbasis is gewijzigd", the sheet stays open,
  the page reloads the products (`productsStale` → `refreshProducts`) and the
  row reads "Nu per stolp · vul opnieuw in" and blocks Toepassen until typed
  again. A row's name gives way on the phone, never its variant (a size the
  name ends with goes along); the row menu's title and the field's aria-label
  carry the variant (the title wraps, `.cps-menu`). No € before the
  "Op aanvraag" placeholder (12.5 px on the phone, whole). The compact preview
  shows a one-off on a changed unit as "Prijsbasis gewijzigd · vul opnieuw in".
  A single CATALOG_PRICES_INVALID says its sentence once (the card, no list;
  the toast "PDF niet gemaakt: kijk de prijzen na"), and a remark or refusal
  that names the SKU gets no product name in front.
- **Reference prices** in the selection name the product's own unit ("€ 21,60
  / display", "/ bowl"; `productSalesUnit().singular`); the studio now loads
  the unit names itself.
- Not in this screen: the customer sheet's price block and its journal
  (`customer-price-block.ts`, the same `CustomerPriceApi`) and the Logboek
  label `CATALOG_EXPORTED`. Seen on the harness mock only (headless Chrome,
  375/390/1080/1280/1440, no overflow); not yet against the real backend or in
  iOS Safari.

## Catalogus PDF: PDF verkleinen (2026-11-07)

Emre: "pdf compresser toggle om pdf rond 10 mb te krijgen zet dit standaard aan". Step 02 has a switch
"PDF verkleinen" ("Rond 10 MB, makkelijk te mailen") under Productfoto's, on by default, kept with the
other choices in the builder state (`compressPdf`, missing reads on). `CatalogApi.exportCatalog(request,
compress)` sends `?compress=false` only when it is off; the server (`PdfCompressor`, backend 2bdba9f)
then leaves the photos as rendered. With it on, every photo becomes at most 1400 px as a JPEG (alpha
kept): the whole range goes from 65-70 MB to about 10 MB, the export journal records the PDF that leaves.

## Klanten: landen, CRM-status, sortering en gehanteerde prijzen (2026-11-07)

Emre's first step towards a CRM menu, in one round (backend commits "Klanten:
CRM status and contact moments" and "Klanten: the prices charged per product").

- **Countries.** `core/api/geo.ts` holds every ISO 3166-1 country (250 with
  Kosovo) with Dutch names and aliases people type (Saudi, UK, USA, Dubai,
  Holland…), `countryFlag()` and `searchCountries()`. `shared/country-picker.ts`
  (`<app-country-picker>`) is the one country field: a trigger shaped like the
  house `.select`, on the desk an anchored popover with a search box and
  keyboard, on the phone an iOS sheet with a sticky search; `preferred` lists
  the countries of Landen & vracht first. Used in the customer form, the
  supplier form and Landen & vracht; the prospects page keeps its plain select
  and simply gets the longer list.
- **Status and contact moments.** `Customer.crmStatus` (NIEUW, IN_GESPREK,
  ACTIEF, SLAPEND, VERLOREN; null on older rows reads "Geen status") and
  `Customer.touchpoints` (GEMAILD, GEBELD, GESPROKEN, CATALOGUS_GESTUURD,
  STAAL_GESTUURD; the server stamps `at`/`by`, the client only sends kinds).
  Vocabulary and pure helpers in `customers/customer-form.ts`
  (`CRM_STATUSES`, `TOUCHPOINT_KINDS`, `sortCustomers`, `filterCustomers`,
  `customerSince`, `metaLine`). The Klanten list has a status filter (desk
  segmented, phone chips), a sort (Naam, Nieuwste eerst, Oudste eerst, Laatste
  contact, Land, Status; remembered in localStorage `enrosed.customers.sort`),
  `?status=` deep links, "klant sinds" and the status badge with the ticked
  moments as quiet pills. The sheet opens with the Opvolging block: status
  control and a checklist of pressable rows ("7 nov · Emre"), saved with
  Opslaan.
- **Gehanteerde prijzen.** `CustomerPriceApi.appliedPrices()` /
  `appliedPriceEntries()`; `customers/customer-applied-prices.ts` lists per
  product what the customer was charged (last price, document, count), and
  `customers/customer-price-popup.ts` is the one popup (klantprijs,
  standaardprijs, laatst gehanteerd, every document as a link). It opens from
  those rows, from the product's "n klantprijzen" rows
  (`products/product-customer-prices.ts`, with "Naar klant ›") and from the
  K marker's popover on a line (`sales/line-price-source.ts`, "Eerder
  gehanteerd" + "Alle documenten ›", desk table and phone editor alike). A
  line that followed the catalogue shows the catalogue price with the pill
  "standaard".
- Checked live against a dev jar with the Nov-6 H2 dataset (desk at 800 px,
  phone at 375 px): list, filter, sort, sheet, picker, popup, K marker.

## Track & trace: what the field reads, one status, moved arrivals (2026-11-10)

Emre: "Bekijk ook of de track trace beter kan." No paid provider: everything works with the Evergreen
date lookup and a ship linked by hand. Backend side: its AI-CONTEXT and
`docs/integrations/container-tracking.md` (section 2026-11-10).

- **`features/purchasing/tracking-reference.ts`** (pure, erasable TypeScript so Node can load it) is
  the rule the backend also runs (`ContainerTracking.recognise`): change both or neither.
  `recogniseTrackingReference`, `trackingReferenceHint` (the line under the field),
  `trackingReferenceAsBill` ("Dit is een B/L"), `stepTrackingReference` (what "Container vertrokken"
  saves: one number from the B/L field, also typed in groups, as `BL: number`; other text is never
  glued into one number; behind a filled Track & trace text an Evergreen bill as it is, another B/L
  as ` BL: number`, in front of a text that is not recognised; never behind a link, or when the row
  read for the saved text has a ship). `recogniseTrackingReference` first asks a copy of the
  backend's parser of 2026-10-26 (`strictReading`), as the tracker does, so the line names what is
  followed.
- **`tracking-reference-hint.ts`** (`app-tracking-reference-hint`) stands under the four inputs: desk
  form, desk "Container vertrokken" prompt (one line after both fields), phone editor, phone step
  sheet. What was read shows at once; a warning only 900 ms after the last keystroke. The phone
  tints the field from the line's state (`.mpo-input:has(+ app-tracking-reference-hint
  .tt-hint--warn)` in `styles/purchase-phone.scss`), no glyph. `quiet` (received orders): no warning
  and no button. `offerBill` false in the step prompt while its B/L field holds text (the button
  rewrites the Track & trace field).
- **`container-tracking-model.ts`** holds the shared answers: `trackingStatus` (one status for the
  overview list and the panel), `trackingArrival`, `trackingFailure`, `trackingMove` (`news` = two
  days or more and moved under 14 days ago: only news is tinted), `trackingAge`, `trackingListLine`,
  `trackingProblems`, `trackingRefreshNotice` (reads the server's `refreshOutcome`).
  `trackingStale` reads the last attempt; an error is its own notice.
- **Overview** (`container-tracking.ts`): rows of three lines (name + expected arrival, status,
  reference + age of the last check; "12 → 15 nov" and "+3 d" while a move is news), one summary
  "Controle niet gelukt bij N containers" (a labelled section, not a live region: its ages change
  every minute; pressing a line focuses the panel), no header "Vernieuwen" (it only re-read stored rows).
- **Panel** (`container-tracking-panel.ts`): "was … · 3 dagen later" under the expected arrival, the
  age under "Gecontroleerd", the check button until the container is finished (disabled with a
  title when there is nothing to check), the refresh message from the outcome. That message goes
  when the row shows a newer check or its time passed (`trackingRefreshNoticeUntil`: "Opnieuw kan
  vanaf 14:32" at 14:32). No failure notice for an arrived container (as the list). "Gegevens
  bewaard van" reads `failureDataAt` (the failing source's own last success).
- **Order pages**: `purchase-tracking.ts` reads `?orderId=` every minute, also with the sheet closed,
  because `PurchaseDesk` keeps its order equal to dates tracking wrote (`PurchaseTrackingBaseline`);
  without that read the next save would put the old date back. `arrivalMove` on `PurchaseDesk`
  (Ontvangen step + "Verwacht op" fact) and `PurchaseView` (step date tint + the Track & trace row).
- **Bell**: container section is "Containers"; a moved arrival is a `CONTAINER_AANKOMST` row
  ("Aankomst 15/11/2026 · 3 dagen later", detail "was 12/11/2026"; the tone reads the title's end).
- **Older backend**: every new row field is optional. Without them: status and hint are computed
  here, failure is the error of a linked source, no move is shown, the refresh message is the old
  one, and `?orderId=` is ignored (the whole feed comes back and the row is found in it).
- **Native app**: untouched. It reads the feed itself with its own port of the rules; host
  messages, the today snapshot and `tools/host-contract.json` did not change.

## Partnerportaal (Verhoeven): round 2 (2026-11-12)
Emre's round 2 (design `BRIEF-R2.md`, contract `CONTRACT-R2.md` v2). The backend AI-CONTEXT
"Partnerportaal (Verhoeven)" section holds the server rules; this is where the screens live.
- **Deploy rule**: every round-2 response field is optional in `core/api/partner-portal-api.ts` and
  `partner-sales-api.ts` (a round-1 server reads fine). The screens that build round-2 bodies
  (`partner-melden.ts`, `partner-sales-entry-page.ts`) refuse to save with "De server wordt
  bijgewerkt; probeer het zo opnieuw." unless the overview / staff page or summary answers
  `apiVersion: 2`. Backend first, frontend after one green check.
- **Count units** (`features/partner/partner-units.ts`, pure mirror of the server's
  `PartnerCountUnits`): STUK (the piece noun: roos, bowl, stuk), VERPAKKING (display of 2+), OMDOOS
  (known carton content > 1); sales units = count x pieces / piecesPerSalesUnit and must be whole
  (the stepper steps keep it whole). The offer rule itself (which units, pieces per sales unit, the
  order) is ONE module, `shared/partner-count-units.ts` (`buildCountUnits`, `countFactsOf` for a staff
  `Product`); `partner-units.ts` re-exports it and the staff screens (`settings/partner-unit-choices.ts`,
  the staff melding page, Analyses) read it. Change it only together with the server.
- **Money** (`features/partner/partner-money.ts`, BigInt cents, half up): the same arithmetic as the
  server's `PartnerSaleMoney`, so the form's Netto is the booked Netto to the cent (piece price at 4
  dp x pieces per sales unit, gross = round2(Q x unit price); PCT extra lines per sale entry, AMOUNT
  lines allocated once by gross; a buyback carries commission + transport, terugkoopkost = -net).
  An edit on the server's money-only path (same date, same sales units per product and side, same
  channel or no buyback) keeps what a side was booked with while its piece price stays (`MoneyPart.booked`,
  `MeldingDraft.keptMoney`): a sale its gross (costs follow from it), a buyback its gross, commission and
  transport, so a round-1 melding reads in the form as the server keeps it. Change it only together
  with the backend.
- **Portal** (`features/partner/*`, lazy, desk first 1280/1070, phone stacks): shell with tabs
  Overzicht · Melden · Meldingen · Containers; Overzicht = action buttons, costs line, Komt eraan,
  grouped stock table (`partner-product-table.ts`), latest meldingen; Melden = one page
  (`?soort`, `?product`, `?bewerk=<id>`): collapsible product choice + entry table (desk) / cards
  (phone), buyback as an indented sub-row, side column with kind, date, Klant (direct: search
  `/api/partner-portal/customers`, "Niet gevonden? Nieuwe klant"), extra kost lines, Netto, Opslaan.
  Edit loads `GET /api/partner-portal/reports/{id}` into `MeldingDraft.loadReport` (the melding's own
  percents; the shelf checked as the server's rebook does: the net change, sale minus buyback against
  stock + own old sale - own old buyback (`shelfShort`; the sale row is blamed when it grew, else the
  buyback row "minstens n terug"); `dirty` against the loaded snapshot) and
  PUTs with `expectedToken`. Meldingen = table with the partner's status words (Ingediend /
  Bevestigd / Deels gefactureerd / Gefactureerd / Ingetrokken), Bewerken on `canEdit`, Ongedaan
  maken on `canUndo`. Never an inkoopkost or profit split in the portal.
- **Portal details (review round 1)**: a buyback on the clock starts per piece (`emptyPart(…,
  'buyback')`; a sale starts in Enrosed's default unit) and says in amber when it books more pieces
  than the same row sold (not a refusal: it may take back an earlier sale). An Aantal that is no whole
  count ("2,5") stays in the field, red, with "Alleen hele …" (`DraftPart.unreadable`, set from
  `unreadableChange` of `appPartnerCount` / the stepper). Products of one melding with different piece
  nouns: the head says "Prijs", each field "/ roos". A changed date must lie within today - 90
  (`bound`), whatever the picker's min. After a refused or lost PUT Melden re-reads the melding: a new
  `editToken` with the form's exact content = saved (`MeldingDraft.sameAs`); else the entry shows the
  `notice` "VV-n is intussen gewijzigd door … (what changed, `reportChanges`)" with "Nieuwe versie
  laden" and Opslaan waits. Klant search: Enter takes the first hit of what is typed now (waits for
  that answer; one letter picks nothing). Same name + colour twice (`partner-twins.ts`): every list
  adds the SKU (the product table on the phone on a line of its own). Portal amounts below zero read
  "− € x" (`partner-format.ts` `euro` uses `signedEur`). The product table groups by category (tile `categoryName`/`categoryOrder`, else the
  containers answer's spec through `withCategories`), then series (a series of one is a plain row).
  The melding sheet's buyback line is count x clock price (commission and transport sit in
  Terugkoopkost).
- **Staff** (`features/partner-sales/*`): Veilingverkopen page with Status / Soort / Periode /
  Partner filters in the address, the table by sold-on date (fold plan: under 900 px card width
  Datum, Melding, Producten, Netto, Status; Stuks/Bruto/Kosten from 900, Terugkoop from 1100), one
  "Totaal · n meldingen" row from `filteredTotals`, bulk Bevestigen / Terugzetten / Factureren with
  edit tokens. Factureren sheet: step 1 Kies de meldingen (confirmed open only), step 2 Controleren
  (`partner-sales-figures.ts`: Netto opbrengst − Inkoopkost, split → partner x % / → Enrosed y % by
  who paid it, = Winst → Enrosed z % / → partner; Onze waarde (never "Ons deel": the Documentnotitie
  uses that for our profit share), − Voorschot verrekend (also € 0,00 when the partner financed part of
  the cost), = Te factureren); step 1 counts a partly invoiced melding's open part (from its parts'
  `open`, "van € x" beside it), and once the preview of the ticks is in, a melding the server takes
  along (a sale and a confirmed buyback of another melding that mirrors it: `preview.reportIds`, the
  reason from its warnings) shows ticked and fixed, "gaat mee · hoort bij VV-n", in the footer count. An opened melding shows the same split per source as "Inkoop en winst"
  (`partner-sales-profit.ts`, the invoice preview of that melding alone with `includeUnconfirmed`).
  Kosten carries the terugkoopkost while Terugkoop is folded; Ingetrokken has no total row;
  `?meldingen=2,4` shows exactly those (a document's Meldingen links). Amounts below zero read
  "− € x" (`shared/signed-eur.ts`, the Analyses way). "Stuks" are pieces everywhere, Analyses and the
  home card included (the server's salePieces, else sales units × pieces per sales unit; the home
  leaves stuks out while the summary has no pieces). Melding toevoegen / Bewerken are pages `/veilingverkopen/melding` and
  `/veilingverkopen/melding/:id` around the shared `app-partner-entry` (staff buyer search = the
  ERP customers, new buyer with the VAT number); a refused PUT re-reads the melding as Melden does
  (lost answer = saved; changed = the notice with "Nieuwe versie laden").
- **Elsewhere in the ERP**: report-backed sales documents hide Levering (tab, column, phone step;
  hero KPIs Meldingen and Netto opbrengst) and the margin click opens `app-report-backed-cost-sheet`
  on `GET /api/partner-sales/documents/{id}/breakdown`; Instellingen › Partnerportaal has
  "Eenheid per product" (`settings-partner-units.ts`, the SKU on look-alike rows, stock in pieces); a
  partner-made customer shows its origin row with Nagekeken (ticked on the sheet, sent after its own
  Opslaan, needs the VAT number) and a "via Verhoeven" pill, `/customers?klant=<id>` opens it; the
  margin popup reads per gefactureerd stuk with the auction's own price under Bruto; the bell has
  PARTNER_KLANT (keyed by notificationId) and the home has "Veilingverkopen bevestigen" and
  "Veilingverkopen factureren".

## Partnerportaal (Verhoeven): Containers (round 2, 2026-11-12)
- **What**: the portal tab `/partner/containers` (`features/partner/partner-containers.ts`) and the
  "Komt eraan" strip on the Overzicht (`partner-coming.ts`, next 3 still coming, links to
  `?container=<id>`), both on `GET /api/partner-portal/containers` through `PartnerContainersData`
  (provided by `PartnerShell`, shared, read again on every visit).
- **Allowlist rule** (same as the backend's `PartnerContainerViews`): a partner sees every container
  of Enrosed's except concepts, as the PO number (never the "Herkenbare naam"), own or not ("Samen
  met jou"), status/state, type, dates, ports, the location only for his own container or MAIN,
  quantities, pieces, cartons, m³, fill, ± pallets, weight and the product card's sizes. Never a
  price, cost, amount, supplier or free text: nothing in the partner code may add one.
- **Words**: Besteld (grey) / Onderweg (blue) / Binnenkort (teal) / Aangekomen (green); the
  server's `state`, else the ERP rule of `shared/product-incoming` (copied in
  `partner-containers-model.ts`, pure). "± do 20 nov · over 8 dagen"; overdue reads "nog niet
  binnen" in amber; "verschoven (was 12/11)" from `arrivalMovedFrom`.
- **Calendar** (`partner-calendar.ts`): Monday-first month from `features/dashboard/agenda-days.ts`
  (import-free, keep it so or copy it), container chips on the expected day (the receipt day once
  in), ‹ › Vandaag, "PO-011" below 1100 px card width; on the phone a tinted day button. Beside it
  "Komt eraan" (5 desk / 3 phone) with a thin bar from departure (or order day) to arrival.
- **Table** (`partner-container-table.ts`, `partner-container-lines.ts`): Container · Type ·
  Lading · ± Pallets · Vertrek · Aankomst · Status, Type and Vertrek fold under 900 px; a row opens
  the products grouped by category · family (photo, colour, Afmeting = the product's own B × D × H,
  weight and packaging, Aantal in the partner's default count unit + "= n stuks", Dozen, m³, ±
  Pallets, Omdoos + "± n dozen per pallet"; Afmeting folds into the product cell under 980 px table
  width, Omdoos under 820). A photo opens the product larger (medium photo) with its whole
  specification. "Ook oude containers" adds `old` ones.
- **Address**: a pick writes `?container=` with `Location.replaceState` (a router navigation would
  scroll to the top: `scrollPositionRestoration: 'top'`); arriving with it, the row is opened and
  scrolled to after the router's `Scroll` event.

## Aankomst met de hand: container en Zaltbommel, op dag en uur (2026-11-15)

Emre: "aankomst container ook manueel kunnen zetten en aankomst Zaltbommel manueel op dag en uur van de
inkooporders; Verhoeven moet het op zijn portaal terugzien." Backend side: its AI-CONTEXT (same date).

- **`features/purchasing/purchase-arrival-sheet.ts`** (`app-purchase-arrival-sheet`, title Aankomst, "Vertrek en
  aankomst" while the departure shows, see below) saves itself through `SourcingApi.setArrival` (PUT
  `/api/purchase-orders/{id}/arrival`) and emits the order as it stands. Two arrival parts: "Container in
  {aankomsthaven}" (day = `order.expectedArrival`, optional hour) and
  "Aankomst {Lossen op}" (Zaltbommel for the main warehouse; day and hour). With a track & trace reference the
  container part has two modes: **Track & trace** (the day shown read-only, "Zelf instellen") and **Met de
  hand** (day and hour editable, "Track & trace volgen", and the source's own date when the tracking row names
  one, `sourceArrival`). Without a reference there is no mode: the day is planning that tracking may replace
  later, as it always was. A warehouse day before the port day is said, not refused.
- `PurchaseOrderView.arrival` (`PurchaseArrival`: containerAt, containerByHand, warehouseOn, warehouseAt; hours
  "08:30") is optional; `orderArrival()` reads it also from an older server. `arrivalText()` writes
  "do 26/11/2026 · 09:15" or "Nog niet gepland".
- **Where it opens**: desk Order facts (Aankomst container and Aankomst {plaats}, both links; the old "Verwacht
  op" fact is gone), desk edit form (a full-width Aankomst button; the form no longer edits the day), phone
  view (two pressable rows under Betaalplan, the value under the title), phone editor (one Aankomst row). Not
  for a received order (Ontvangen op stays). Since 2026-11-16 also the Vertrek row / cell (below).
- **Draft safety**: `PurchaseEditor.onArrivalSaved` moves only the day (and shippedOn) and the arrival block
  into the draft AND its clean baseline (`savedOrder`), so the sheet never marks the form dirty and the next
  Opslaan carries the new day (also after a departure-only save). The desk and the phone view patch the tracking
  row because the pages read their days from it: one helper, `arrivalSavedRow(row, fresh)` in
  `purchase-tracking-model.ts` (= `billAppliedRow` + the container's `arrivalByHand`, `sourceArrival: null`: the
  departure, the arrival, the ship's `portArrivedOn` and a dropped move come from the answer). Desk
  `afterArrivalSaved` takes `trackingPanel()?.row() ?? lastTrackingRow()`, and for this order's row (same
  `orderId` and the reference the server has) ALWAYS sets `lastTrackingRow` to the patched row, then
  `panel.reloadNow(patched)` when a panel exists. **Edit-mode repair (2026-11-16)**: while the desk edits there
  is no `<app-purchase-tracking>`, the method used to return there, and `arrivalView()` laid the row read before
  Bewerken over the fresh draft: the sheet opened a second time showed the days from before the save and, in
  hand mode, wrote them back. The phone view's `onArrivalSaved` uses the same helper. The desk's "Container
  vertrokken" (`confirmAdvance`, also offered while the desk edits) patches the same kept row after its save,
  with `billAppliedRow` (the step changes no hand mark or source date), and the panel's when there is one: the
  step writes the departure day, and a row from before Bewerken without it opened the sheet without its Vertrek
  part while the form already read "Vertrek en aankomst" (2026-11-17).
- The tracking panel says "met de hand gezet · track & trace meldt …" under Verwachte aankomst container.
- **Vertrek met de hand (2026-11-16)**. Emre, asked "Zal ik een vertrekdag met de hand toevoegen aan het
  Aankomst-venster?": "Ja, voeg toe". The server rules (a day by hand stays until a bill of lading's day or a
  status step back; an arrival outside the new voyage goes) are in the backend AI-CONTEXT; the contract and its
  critiques in `work/arrivals/departure/` (CONTRACT.md v2, CRITIQUES.md).
  - **The one rule**, in `purchase-arrival-sheet.ts`: `orderDepartureDay(view, order)` = `order.shippedOn` when
    `departureOnServer(view)` (`typeof view.arrival.departureByHand === 'boolean'`, read raw: `orderArrival()`
    copies `=== true`), `order.status === 'ONDERWEG'` and the day is a real yyyy-mm-dd; else null. It alone
    decides the sheet's section and title, the desk's Vertrek row, the phone's Vertrek cell, the desk's
    "vertrokken …" small it replaces and the editors' label. On a server without the release (it ignores an
    unknown `shippedOn` and answers the old day) it answers null and every screen is as before, so no
    "Vertrek opgeslagen" for a day that was not stored.
  - **The sheet**: a first section "Vertrek uit {`costLabels.loadingPort`, else `order.departurePort`}" (just
    "Vertrek" without either) with one Dag field (`arr-departure-day`; no `data-initial-focus`, the close button
    keeps the first focus so the phone keyboard stays shut). `departureTyped` (null until the field's
    `valueChange`) is the only draft: NO copy in ngOnInit and none in `start`, because `start` follows the live
    view the hosts re-emit when the minute's tracking read brings another day; a copy compared with it would send
    a stale day and pin it by hand. The field shows `departureTyped() ?? stored`; the departure is **changed**
    only when the section shows and the typed day differs from the stored one. Only a changed departure lights
    Opslaan, is sent as `shippedOn` (else the property is left out; a request carrying it means "by hand" to the
    server), shows the tag "Met de hand" early, blocks ("Kies de vertrekdag.", "De vertrekdag kan niet in de
    toekomst liggen." against `brusselsToday()` read in the computed; the order date is the server's rule, its
    refusal shows in the toast), warns and is named in the toast ("Vertrek opgeslagen", "Vertrek en aankomst
    opgeslagen", else "Aankomst opgeslagen"; failure fallback "Opslaan mislukt"). The tag (`arr__tag--hand`)
    shows only with a saved reference (`tracked()`), for a stored day by hand or a changed one; no "Track &
    trace" tag, no explaining line and no way back (a day by hand nobody trusts is typed again; a final B/L
    taken over replaces it). One quiet warning (`arr__note--warn`) for a changed valid day D while the ship is
    in and that day lies before D + 7 or after D + 180: "Let op: met deze vertrekdag vervalt 'schip aangekomen'
    (…)" (`ARRIVAL_EARLIEST_DAYS` / `ARRIVAL_LATEST_DAYS`, the server's `TrackingDateSync` pair: change both
    sides or neither). A save that changed the departure runs the tracking check on the server, so Opslaan can
    say "Bezig…" a few seconds.
  - **Where it shows**: desk Order facts (read mode) `@let departureDay = orderDepartureDay(data, trackedOrder)`
    under `@let trackedOrder`; a row "Vertrek" above Aankomst container (the day as a link to the sheet,
    `<small>met de hand</small>` when `trackingReference && arrival.departureByHand`); the Track & trace row's
    small only `@if (trackedOrder.shippedOn && !departureDay)`, so the day is said once and every other order
    (Besteld with a bill's day, received, older server) keeps it. Phone view: `trackedDeparture` (the rule on
    `purchaseTrackedOrder(order, row)`, as the progress strip) and a pressable cell "Vertrek" above Aankomst
    container (" · met de hand" on the same condition). Both hosts hand the sheet `arrivalView()` (the order with
    the row's fresher dates); the phone editor hands it its draft, which is what it shows (it has no row). The
    editors (desk `dk-arrival`, phone `po-arrival`) read "Vertrek en aankomst" while the rule answers a day, and
    their "Vertrokken op …" line ends with " · met de hand" (`PurchaseEditor.departureMarked`: the rule, a
    reference and the stored flag). No viewChild of the sheet anywhere (its `view` input is required: NG0950).
  - Not changed: the progress strip, the tracking panel ("Vertrokken volgens order" reads the patched row), the
    bill sheet, the partner portal, the native app. Looked at live on 2026-11-17 against a local backend: on the old server every screen reads as before (no section, no row, the small stays, label 'Aankomst'); on the new one 26/10 -> 20/10 by hand (row 'di 20/10/2026 › met de hand', strip, phone cell), the two refusals, the 'schip aangekomen' warning and its lapse, desk edit mode (save, reopen: the new day), desk 1070 and phone 390.
- **Partnerportaal**: `PartnerContainer.expectedArrivalTime`, `warehouseArrivalOn`, `warehouseArrivalTime`,
  `PartnerContainerPage.warehouseName`. `partner-containers-model`: `warehouseDay`, `hourText`; `calendarDay`
  puts a container on its warehouse day first; `isLate` uses that day; `arrivalWords` gives `warehouse` /
  `warehouseSub`; `arrivalLine` reads "In Zaltbommel vr 27 nov · 13:45" once planned; `portLine` "Haven
  Rotterdam ± do 26 nov" beside it. An hour at the port drops the "±". The container table has a column "In
  {warehouseName}" (Type and Vertrek fold under 1100 px table width now), the phone row a Haven line, the chip
  title the hour, the detail "lost in Zaltbommel op …".
- Checked locally on a dev jar (desk 1280/1070, phone 375; portal desk and phone; edit-mode draft with an
  unsaved name, then the sheet, then Opslaan).

## Track & trace uit de bill of lading (2026-11-16)

Emre, with the "Schip koppelen" block of the panel (IMO number only): "Moet ook met bill of lading kunnen, bekijk
onze documenten en pas alles fatsoenlijk aan zodat alle track traces nu wel correct zijn." The server reads the B/L
PDFs in the order's dossier, proposes what to take over and stores a linked ship's own arrival; this is where the
screens live. Backend side: its AI-CONTEXT (same title) and `docs/integrations/container-tracking.md`.

- **API** (`core/api/models.ts`, `sourcing-api.ts`): `SourcingApi.billOfLading(orderId)` (GET
  `/api/purchase-orders/{id}/bill-of-lading` → `BillOverview`: `current`, `documents` (`BillDocumentReading`, one
  per listed document; `readable` or a Dutch `note`), `proposals` (`BillProposal`, one per readable bill) and
  `bestDocumentId`) and `applyBillOfLading(orderId, { documentId, imo, expectedReference })` (POST → the
  `PurchaseOrderView` after the tracking check that follows). The server works every proposal out, and again on the
  apply; the client only shows it. Never change these names without the backend.
- **`features/purchasing/purchase-bill-sheet.ts`** (`app-purchase-bill-sheet`, title Bill of lading; input
  `orderId`, outputs `applied`, `uploaded`, `closed`) loads and saves itself, as the Aankomst sheet does. It shows
  one bill (starts on `bestDocumentId`; a chooser when several read): B/L, Container, Schip, Route, Aan boord /
  Uitgegeven; then "Wat verandert" with only what changes (Referentie, Vertrek, Schip "wordt gekoppeld · IMO",
  Schip op de B/L), the server's `portNote` and `warnings` in amber, documents without a reading as quiet lines
  (name · note), and "Andere B/L toevoegen" (uploads as kind BILL_OF_LADING, emits `uploaded`, reads again).
  A ship the ERP never linked has no IMO number (there is no keyless lookup by name): one optional field
  "IMO-nummer van {schip}" with a VesselFinder search link, typed once per ship. Overnemen is enabled when the
  proposal changes something or a valid IMO is typed that is not the linked one; text that is no IMO number blocks
  it until put right or emptied. The request sends `expectedReference` (the reference the sheet read; the server
  refuses when it changed) and the IMO as the seven digits of `normalizedVesselImo`.
- **Where it opens**: the tracking panel has an output `bill` and the button "Uit de bill of lading" in the call to
  action "Je schip op de kaart" and above the IMO form in BOTH states of the section (unlinked and "Schip en bron"),
  only for `orderStatus` BESTELD or ONDERWEG (`billOffered`; the server refuses the rest). `purchase-tracking.ts`
  passes it on. The desk and the phone view host the sheet AFTER `<app-purchase-tracking>` in their template: every
  overlay has the same z-index, the later element is on top, and the sheet opens from inside the Track & trace
  sheet. An order without a reference has no Track & trace sheet: the desk's Order fact "Track & trace" shows
  "— Uit de bill of lading ›" and the phone view a row "Track & trace / Uit de bill of lading". Not while the desk
  edits or saves; the phone editor has none. `/purchasing/tracking` hosts it for the selected row (`billOrderId`).
- **After Overnemen** the hosts never call `load()` (it empties the page). Desk `onBillApplied`: the reference and
  the two dates go into the order AND into the clean baseline `savedOrder` (as `onArrivalSaved`), `arrival` and
  `attention` come from the answer, then `loadDocuments`. Phone view: order, `arrival` and `attention` from the
  answer, documents read again (`reloadDocuments`, without emptying the list). Both close the Track & trace sheet
  and call `trackingPanel().reloadNow(billAppliedRow(row, fresh))` (`purchase-tracking-model.ts`): the pages read
  their dates from the tracking row, so a row from before the apply would show the old departure and arrival.
  The tracking page reads the feed again past a read in flight and keeps the order selected: the search is
  cleared when the new reference no longer matches it, the filter goes back to Alles when the row left it.
- **The ship's arrival** (`portArrivedOn`: the day the linked ship reached the port of destination, from its port
  calls; "schip aangekomen", never "gelost"). `container-tracking-model.ts`: `trackingShipArrived(row)` (null once
  received), `trackingInPort` (the list filter and its counts), `trackingStatus` answers "Schip aangekomen" (ok
  tone), `trackingListLine.arrivalTitle` ("Aankomst"). `trackingArrived` is NOT changed: checks, failure notices
  and the check age go on until the container is received. Panel: the fact reads "Aankomst container" with
  "schip aangekomen", a note above the map, "Uit B/L: {schip} · reis {reis}" under the ship's name and an amber
  line when `vesselDiffers` (then the server takes no arrival over). Order pages: `orderShipArrivedOn(view, row)`
  (the tracking row's day when one is loaded, else `view.arrival.portArrivedOn`) and `shipArrivedText` in
  `purchase-arrival-sheet.ts`; the day of the words is always the ship's, so beside a date by hand they carry it:
  "schip aangekomen zo 15/11 · met de hand" (desk fact, phone cell). The Aankomst sheet says "Schip aangekomen op
  …" instead of "Track & trace zet deze datum.", and as an extra line in hand mode; "Track & trace volgen" then
  shows that day at once (the server puts the container on it). The progress strip (desk and phone) says "schip
  aangekomen" before the day under Ontvangen once the ship is in on that day (`shipIsIn`); a day by hand that is
  another day stays "verwacht". On the desk the words stand on their own line (`.pdk-step__lead`) so the step keeps
  its width; the phone's step lets the date take a third line.
- **Partnerportaal** (`partner-containers-model.ts`): `shipInDay(container)`; for such a container the port day is
  that day, not `expectedArrival`: `portCell` and `arrivalWords` give the day without ± and hour and "schip is
  binnen", never late for the port (`isLate` still counts a passed warehouse day), `arrivalLine` "za 15 nov · schip
  is binnen", `portLine` adds the words beside a planned warehouse day, Komt eraan sorts on that day, the bar is
  full, the calendar puts it on the warehouse day first, else that day.
- **Older backend**: every new field is optional and reads as absent (no "schip aangekomen", no "Uit B/L"). The
  buttons show; without the endpoint the sheet shows its load error with the server's message and nothing else
  changes. **Native app**: untouched (it reads the feed with its own port of the rules).
- Looked at on 2026-11-16 against a local backend with the real documents of PO-2026-004, -006, -007 and -011
  (same references and dates): the sheet in every state, Overnemen from the order page (desk, phone) and from the
  tracking page, the partner portal with a ship that is in; desk 1280 and 1070 px, phone 375 and 390 px.

## De klant vanuit een verkoopdocument (2026-11-20)

Emre: "Verkoop order op de titel klant kunnen drukken om popup te hebben en details van klant te kunnen zien of
wijzigen."

- **One customer sheet.** `customers/customer-sheet.ts` (`<app-customer-sheet>`) is the sheet Klanten always had
  ("Klant bewerken" / "Nieuwe klant": Opvolging, the fields, partner and fiscal representative, Websitelogin,
  Klantprijzen, Gehanteerde prijzen, notes), moved out of `customer-list.ts` unchanged. Inputs: `customer` (null for
  a new one; read ONCE in ngOnInit, so a list read again behind it never resets what is typed), `countries`
  (Landen & vracht; a new customer whose sheet opened before them gets the default country when they arrive) and
  `removable` (Verwijderen; true in Klanten). It saves and deletes itself and toasts, then emits `saved(Customer)`
  / `removed`; the host closes it and reads its lists again. `touchpointStamp()` in `customer-form.ts` is the
  "7 nov · Emre" stamp for the sheet and the list row's title.
- **Klanten** opens it from a row, `+ Nieuw` / `+ Klant`, `?klant=<id>` and `?nieuw=1`, as before (`sheet` signal).
- **Verkoop.** The customer's name in the dark hero is a `.hero-customer` button (global `styles.scss`: the title's
  own type, a quiet "›" glued to the last word, an underline under a mouse; a long name wraps on the phone, on the
  desk it ellipsises and the chevron stays): desk
  `.desk-hero__who h1`, phone view `h1#sales-overview-title` and its Contact detail (both used to leave for
  `/customers?q=`), phone editor `.quote-hero__customer`. No customer (or the list not in yet): plain text. It opens
  the sheet over the document (`customerSheet` in `SalesEditor`, inherited by `SalesDesk`, and in `SalesView`),
  placed beside the PDF sheet, outside `<main>` (its `anim-rise` transform would trap the fixed overlay), and
  without Verwijderen (the document itself keeps the customer). A move to another document in the same screen
  (a link in the customer's price popup) closes it.
- **After Opslaan** (`customerSaved`): the customer list is read again (name, contact, language, terms), and the
  document too, because the server prices it with the customer's record (VAT treatment, the address notice): a clean
  document is re-read and adopted; with unsaved edits the draft is re-priced (`schedulePreview`, the answer keeps
  the draft); while a write is under way only `invoiceCustomer` is taken over, that write's answer reads the new
  record. The phone view simply shows the re-read document.
- Duo landscape (`styles/host-r5/_sales-doc.scss`): the two-column customer sheet rules now target
  `app-customer-sheet`, so they hold from Klanten and from a sales document alike.
- Looked at on 2026-11-20 against a local prod-profile backend on the 2026-11-15 test backup: desk 1280 and 1070 px,
  phone 390 px (view and editor, touch), unfolded Duo 669 × 951, short and very long names; open, Escape, ×,
  Annuleren, Opslaan with the new name in the title at once, a fiscal-representative change turning the VAT treatment with and without unsaved
  edits, Klanten row / new / `?klant=` / `?nieuw=1`.

## Factuur maken achteraf: akkoord buiten de link (2026-11-20)
Emre: "ik wil van deze offerte een factuur maken waarom zie ik dit knop niet?? Fix het dat ik achteraf hier een factuur
van kan maken" (ENR-2026-0028, a website order Berat had taken, changed and sent for approval; the customer never
opened the link). Before, `canCreateInvoiceFromQuote` allowed only Concept and Geaccepteerd, and a website order only
with ordered or approved figures.
- `canCreateInvoiceFromQuote` now also allows a quote that waits for the customer's answer (Verzonden, Bekeken), and a
  taken website order whose figures the customer never approved (Concept with ORDER_DIFFERENT / ORDER_UNKNOWN /
  RESEND_REQUIRED, Verzonden / Bekeken with AWAITING_APPROVAL / RESEND_REQUIRED). Still never: Wijziging gevraagd (the
  proposal comes first), Afgewezen / Verlopen / Geannuleerd (Heropenen first), an approved version whose figures moved
  (Nieuwe kopie), an order the customer can still change.
- `invoiceNotesAgreement(view)` says when the invoice notes that agreement. `invoiceConfirmOptions(view, escape,
  agreement)` then asks "Ging de klant toch akkoord, per telefoon, mail of op de beurs?" (title "Akkoord buiten de
  link?", short enough for the phone sheet; button "Akkoord noteren en factuur maken"; a website order names up to two
  changes, more as a count, plus the total line; a slotfactuur gets the same question on top), and
  `SalesApi.createInvoiceFrom(id, revision, true)` posts `{ agreedOutsideLink: true }`. The server records the agreement
  (quote Geaccepteerd, unsigned, history "Akkoord van de klant buiten de link genoteerd · <naam>"), closes the link and
  holds a website order's invoice to those figures when it is issued.
- `webOrderInvoiceFirst` stays false for a changed website order: "Versturen ter goedkeuring" is still the primary step,
  the invoice the secondary one.
- Where the button shows: desk header (any status but Geaccepteerd, which has its own primary) and the Acties list (small
  line "Ging de klant buiten de link akkoord? …"); phone view under the next-step card of a sent quote, and the Concept
  card's secondary button; phone and desk editor status actions (they already followed `canCreateInvoice`).
- An accepted quote that already has its invoice no longer reads as a to-do (this was so before too, e.g. a
  slotfactuur quote showed "Slotfactuur maken · getekend door de klant" while its invoice was paid): the desk tile reads
  "Gefactureerd · VF-… › <nog in concept|uitgereikt|betaald> · <who agreed>", the desk header and the phone card button
  "Naar factuur VF-…", the phone title "Gefactureerd", the editor dock "Naar factuur" (`quoteSettlement`). Who agreed
  comes from `acceptedBy(order)`: "getekend door <naam>" for an online signature, else "akkoord genoteerd" (never "de
  klant" for a signature that does not exist).

## Factuur onder de minimumorder: toch versturen (2026-11-25)

Emre: "minimum order waarde bij onze factuur moet je gewoon popup geven dat we alsnog kunnen verzenden indien minimum
ook niet genoeg is".
- `sales-invoice-minimum.ts`: `leaveInvoice(ui, 'mail' | 'mark' | 'issue', call)` runs the call without the flag; when
  the server answers 409 `MINIMUM_NOT_MET` (`minimumRefusal`), the confirm "Minimumorder niet bereikt" ("Er ontbreekt
  nog € 314,90 tot de minimumorder van € 1.500,00. De historiek noteert dat.") asks once, and "Toch versturen" /
  "Toch op verstuurd zetten" / "Toch uitgeven" repeats the call with `belowMinimumAccepted`. Annuleren returns null:
  nothing changes and the send sheet stays open.
- The server decides (it checks the minimum after every hard rule, so the question comes only when the minimum is the
  last thing left); the screen asks nothing beforehand. Used by `SalesEditor.send` (desk + phone editor),
  `SalesDesk.markSent`, `SalesView.sendFromView` / `markSent` and `SalesReceipts.issue` ("Uitgeven zonder e-mail").
- `SalesApi.sendQuote`, `markInvoiceSent` and `issueInvoice` take `belowMinimumAccepted` (default false). Quotes and a
  web order's "Factuur versturen" stay blocked by `sendIssues` as before.

## Deense kar op orders (2026-11-25)

Emre, on a quote's Transport & levering (Lading: Euro | Blok | Half): "Daarna moet ik ook hier deense kar kunnen
selecteren. Ook bij 3d weergave kunnen switchen." His answers: the freight on a kar is "Vracht met de hand" (choosing the
kar puts it on Vast bedrag and he types the amount); the 3D switch is "Alleen bekijken" (view only, never changes the
order, always opens on the order's own carrier, nothing stored). The backend part (enum, check-constraint migration,
pricing, freight guard, documents in every language) is in the backend's AI-CONTEXT.
- **One profile value**, `DEENSE_KAR`, in `PalletProfile` (models.ts) and the backend enum; `PortalQuote.palletProfile`
  (optional) tells the portal. The kar is `loadMode` PALLETS. Release the backend first: an older backend answers 400 to
  the value. Rollback: an image without DEENSE_KAR cannot boot while a row stores it, so move kar rows to EURO first
  (backend AI-CONTEXT); an older ERP would show a kar order as a europallet and offer Landentarief, so roll the two back
  together.
- **Figures and words, one place** (`pallet-calculator-model.ts`): the kar is `karSpec` and the `KAR_*` constants (127 ×
  54,5 cm, base 16,5, standard 230, limit 300, 450 kg), identical to `PalletSpec.deenseKar()`; never copy the numbers.
  `KAR_CHOICE` and `ORDER_LOAD_CHOICES` (the three pallets, then the kar) are the order screens' list; `PALLET_CHOICES`
  stays pallets only (Palletberekening's Pallettype segment and its stored state read it beside its own Pallet | Deense
  kar switch). `loadChoice`, `carrierOf(profile)`, `standardHeightCm` (230 / 260), `minHeightCm` (18 / 16); `palletSpec`,
  `palletHeightLimit` and `clampPalletHeight` have a kar branch (karSpec, 300, `clampKarHeight`). `CARRIER_WORDS` moved
  here from the page and gained `label` ("Pallet 2", "Kar 2"): one / other / title / list / label = pallet / pallets /
  Pallet / Pallets / Pallet and kar / karren / Deense kar / Karren / Kar; `CARRIERS`, `carrierWords(profile)`,
  `carrierNoun(count, words)`.
- **Counting unchanged**: `pallet-pack.ts`, `pallet-hand-load.ts`, planPallets/palletFit are untouched; `plannerSpec`
  (shipping-planner-model.ts, via `specFor(profile, base, max)`) gives a kar order the kar's floor, the server's base and
  height (`?? 16,5 / ?? the order's height ?? 230`) and 450 kg, and every count, packed height, room hint, "te hoog" /
  "te zwaar", glyph and 3D deck follows. `isKarOrder(order)`; `standardSpec('kar' | 'pallet')` is the 3D's other
  carrier (kar at 230, europallet at 260).
- **Words**: on a kar order every screen says kar / karren where a pallet order says pallet / pallets, and pallet orders
  keep every word byte for byte: planner hero "3 karren", rows "Kar 1" / "Kar 1–2", "lege kar", Nakijken "Omdoos te groot
  voor deze kar", the "i" captions (without "telt de vracht jouw pallets"), "Karren" section, "Kar toevoegen", "Op welke
  kar?", "Nieuwe kar", "Kar verwijderen", announcements, the product rows, the mixed offer, the kar glyph
  (`app-pallet-glyph [kar]`: grey base and posts, as `.pc-stack--kar`), the pallet sheet ("Op deze kar", Soort with the
  Deense kar first: `carrierTypes`), Lading "Op karren" and "incl. kar 16,5 cm"; the editor's and desk's hero, KPI,
  Levering card and rail, line cards, `palletSummary`, `freightBasisLabel`, "Karren in 3D bekijken" and the send checks
  ("Wijs alle dozen toe aan de handmatige karren", "Een kar weegt meer dan 450 kg" from the spec, "Controleer de
  omdoosmaten: niet elk product past op de Deense kar", "Vernieuw de karindeling…"; `fixIssue` routes
  `/\bkar(ren|indeling)?\b/`, never "karton"); `SalesView`; the Verkoop list's Inhoud; the portal (`loadShort()`: the
  server's `portalKarrenShort` in the customer's language, else "pallets" from an older server). Hand units: type
  "Deense kar" (`palletTypeLabel`, `normalizeManualPalletType` maps "deense kar"), labels "Kar n" (Zelf indelen,
  `nextPalletLabel(pallets, word)`); `relabelPallets` renumbers "Pallet n" and "Kar n" each in its own word (so a
  hand-typed "Kar 3" on a pallet order now follows its position too) and takes a word when the carrier changes.
- **Lading** (`planner-load.ts`): a fourth choice after Euro | Blok | Half: desk "Kar"; phone two lines per segment
  ("Euro" over "120×80", "Kar" over "127×54,5", `SegmentOption.sub`), since four "Euro 120×80" segments ellipsise at
  343 px. Label "Pallettype" kept (his word). Height on a kar: 18-300 cm (`minCm`, `maxCm`), "Standaard" whenever it is
  not 230 and it sends 230 (the 220 / issued rules are pallets only).
- **The switch** (`ShippingPlanner.setPalletProfile` → `switchCarrier` when pallet ↔ kar): one patch. Onto the kar:
  `palletProfile: 'DEENSE_KAR'`, `maxPalletHeightCm: 230` (sent explicitly: the server keeps a document's height when
  none is sent; a Blok at 280 comes down without the lowering question), `freightPricingStrategy: 'FIXED'`,
  `freightRatePerCbmEur: null`, `manualFreightEur` kept only when the order was already on FIXED, else null (he types
  it; the server's "Vul het vaste vrachtbedrag in" shows as "nakijken", the Levering card and rail say "nog in te
  vullen" (`karFreightOpen`), a sent document's save waits for the amount: `freightGap` / `transportHold`). Back onto a
  pallet: its standard 260 and the freight left as it is, except: the basis the kar replaced (Landentarief, staffel,
  Per m³ with its rate, Afhalen) is remembered in `karSwitch` while the planner is open, and comes back on a straight
  switch back when no amount was typed in between (my call, "keep it simple": a reload forgets it; FIXED then stays).
  The switch also clears `looseSwitch`, so only one memo restores. Hand pallets: the old carrier's type becomes the new
  one's, numbered labels take the new word, and "Indeling opnieuw maken" is offered ("Nu op karren" / "Nu op pallets").
- **Freight**: `freightStrategy`, `shippingSnapshot` and the editor's / view's own copies read a kar without a stored
  strategy as FIXED; Vracht (`planner-freight.ts`) offers no Landentarief and no staffel on a kar (Per m³, Vast bedrag,
  Afhalen stay), never asks the staffel's Opbouw, and `freightGap` says "Kies Vast bedrag voor karren" for a kar left on
  either; Verstuur says "Kies voor karren een vast vrachtbedrag".
- **3D, view only** (`order-pallets-3d.ts`): the builder now gets the order's own carrier (`[carrier]`, the kar model for
  a kar order) and `[carrierSwitch]="true"`: `app-segmented` "Pallet | Deense kar" (Palletberekening's names,
  `.pb3-switch`, ios look on every pose) as the first row of `.pb3-top`, inside the dialog and its Tab trap, left of the
  Duo hinge, never in the bar; `carrierPicked` goes back to the wrapper only. It opens on the order's carrier; the other
  one shows `orderLoadOn(lines, products, standardSpec(kind))` (order-pallets-3d-model.ts): every line's omdozen
  (also those the own carrier cannot take, and a hand layout's loose ones) packed with `packPallets` on `packDeck`,
  every side allowed, at most `MAX_PLANNED_PALLETS` (200), labels "Kar n" / "Pallet n", always "· zo vol mogelijk", no
  sizes-changed check, computed only while shown. Notice `otherNotice3d`: "Alleen bekijken · de order telt 3 pallets"
  (the order's own count and words), then "meer dan 200 karren, niet alles getekend", "n omdozen te groot voor deze
  kar, niet getekend", "n omdozen zonder maten niet getekend", also with nothing drawn. Switching goes to the other
  carrier's first page and back to the own page it left; `buildKey` starts with the carrier. Pager words follow the
  carrier ("Kar 2 van 5", "Vorige kar"). A passing `.pb3-note` on the desk now sits under the measured top
  (`--pb3-inset`, at least the old 56 px). Not stored, nothing emitted to the order.
- Not changed: Palletberekening (only its words' import), the product page and catalogue (karSpec at 230 as before), the
  website and the iOS shell (customers never choose a kar).
- Checked: `npx tsc -p tsconfig.app.json --noEmit` and `npx ng build --configuration production` (the six known
  warnings, no new one; initial 988.21 kB). Not yet seen live: every changed screen on desk 1280 and phone 375 (and the
  Duo poses for the 3D switch) on a backend that knows DEENSE_KAR: Euro ↔ kar on a concept and on a sent document (the
  hold), a hand layout with "Indeling opnieuw maken", MIXED / PACKED / STRICT documents, the 3D switch both ways with the
  pager and a large order (the other carrier is packed on the main thread when chosen), long product names.

## Spill: omdozen mogen over de rand (2026-11-26)

Emre: "Je mag ook standaard maximaal 2cm spill doen. De spill willen wij ook kunnen aanpassen." His decisions (question
cards, do not reopen): 2 cm per kant; overal, maar alleen NIEUWE documenten (an existing document keeps its count until he
sets a spill on it himself in Pallets indelen); on the Deense kar alleen de lange zijden (posts at the short ends); the
3D must show what the count says. Main's calls: the standard is a constant on both sides (no Instellingen field), whole
centimetres 0 to 5, never on the height, staff screens say "Spill". This section is the counting model, the sales planner
and the order's 3D. Palletberekening's own Spill setting, the builder's interactions and 3D laden are in "Palletberekening:
Spill, and 3D laden draws what the plan counts" right after it; the catalogue studio and the product page in "Catalogus
PDF: Laadhoogte en spill" after that.

- **The one rule** (`pallet-calculator-model.ts`, the backend's `PalletSpec` / `PalletCalculator` / `PalletPacker.deck`
  must give the same number): `s` = spill in cm per side. The count reads the LOAD floor, the real floor plus `s` on both
  sides of an axis: Europallet (120 + 2s) × (80 + 2s), Blokpallet (120 + 2s) × (100 + 2s), Halve pallet (80 + 2s) ×
  (60 + 2s), Deense kar 127 × (54,5 + 2s): across its width only. Nothing else in the counting changes, and with s = 0
  every figure is exactly what it was. `STANDARD_SPILL_CM = 2`, `SPILL_LIMIT_CM = 5`, `clampSpill`.
- **The spec carries it per axis**: `PalletSpec.spillLengthCm` / `spillWidthCm` (optional; absent = 0, and a spec without
  spill has neither key, so it is the object it always was). `spillAxes(profile, spillCm)` puts a spill on the axes (both
  on a pallet, the width only on DEENSE_KAR); `palletSpec(profile, height, spillCm = 0)`, `karSpec(height, spillCm = 0)`,
  `specFor(profile, base, height, spillCm = 0)`, `standardSpec(kind, spillCm = 0)` take it; `specSpillCm(spec)` gives the
  setting back ("spill 2 cm"). `lengthCm` / `widthCm` stay the real floor: names, labels and the 3D's wood never read
  124 × 84.
- **What reads the load floor**: `loadFloor(spec)` = `{ lengthCm, widthCm, offsetXCm, offsetZCm }` is the one helper.
  Readers: `palletFitUpright` (so `palletFit`, `palletFitTurnable`, the 3D's `stackAbove` and `sizesChanged`),
  `layerSlots` (counts on the load floor, centres on the real one: a place may be down to minus the spill), `packDeck`
  (pallet-pack.ts: the only line of that frozen file that changed, plus its comments), and `packedFill`'s deck
  (pallet-builder-model.ts). Everything else gets the floor through those: `planPallets`, `packPallets`, `bestPlan`,
  `handLoader`, `copiedLoader`, the planner's hand heights (`packDeck(spec)` ×3 in `handPallets`), `orderLoad3d`,
  `orderLoadOn`. Never widen a spec's `lengthCm` instead: the 3D would draw a 124 cm pallet and mark no overhang.
- **Positions**: the packer measures from the load floor's corner; the real floor's corner lies the spill further on
  each axis. `packedPlace(box, deck)` (pallet-builder-model.ts) takes it off, in pack units before the division:
  drawn place = packed place − offset. Used by `packedFill`, `buildOf` and the hand loads in order-pallets-3d-model.ts.
  The packer centres a load on its deck, so a load narrower than the real floor stays inside it and a wider one hangs
  over evenly, never more than the spill. A `layerSlots` place is on the real floor already.
- **null = 0** (`core/api/models.ts`): `SalesOrder.palletSpillCm` is the stored value: null on every document from
  before the round (counts as 0, NEVER as the standard), 2 on documents the server makes since; in a write absent or
  null keeps what is stored, a number (0 included) sets it. `PricedOrder.totals.palletSpillCm` is what the server counted
  with (0 for null); its PRESENCE means "this server knows spill".
- **The PICK and the spill USED are two values; never write one where the other belongs.** The server prices a document
  WITHOUT its stored spill when with it the automatic count would need a carrier more than without (the packer is a
  search and the layers are first-fit: on a slightly larger floor either can need one more; proof round, finding F1).
  Then `order.palletSpillCm` is still the owner's pick (2) and `totals.palletSpillCm` is 0, and every figure of that
  answer was counted on the floor itself. The server does this only for a document WITHOUT hand pallets, and only when
  the bare floor takes every product the floor with the spill takes; with a hand layout it counts on the stored spill
  again (backend `SalesPricingCalculator.floorFor`). So the spill used can move between the pick and 0 whenever the
  lines change, and when a hand layout is made or cleared.
  - **Reads the spill USED** (`totals.palletSpillCm ?? 0`, only through `plannerSpec`): everything computed or drawn.
    The planner's spec, lines and rows, `handPallets` and `checkLayout`, the room hints and Gemengd indelen, the
    order's 3D (`orderLoad3d`, `sizesChanged`, the deck's allowance, the view-only other carrier), the basis line's
    "· spill 2 cm" (`ShippingPlanner.spillUsed` in `specText`), the 3D's subtitle (`palletLabel3d`), a hand pallet's
    measured-height bounds, and the spill `autoLayout` writes into a copied pallet's SOURCE (the floor that run stood
    on). An older server sends none and counted without, whatever a draft holds.
  - **Reads the PICK** (`order.palletSpillCm`, `pickedSpillCm(view)` in shipping-planner-model.ts: 0 for a document
    that stores none and on a server that does not know spill): the Spill stepper's number, the "Standaard" rule
    (`spillOverridden`), `setSpill`'s "nothing changed" test, and every write: the transport patch, `shippingSnapshot`,
    the preview's body, the full save's "changed since the last saved document" test, "Wijzigingen weggooien",
    `layoutKey`. Nothing copies `totals.palletSpillCm` onto the order: shown as the pick, that 0 would be stored by the
    next step ("−" from a pick of 2 must send 1), and a save that did not touch the spill would change it.
  - **`layoutKey`** (sales-editor.ts: "the figures on screen belong to this draft") holds the draft's inputs, so the
    pick, and on a document that stores a spill also whether it has a hand layout (that decides the floor too). Right
    after Automatisch the figures on screen are still the hand layout's (the automatic pallets beneath it, counted with
    the spill: 4 where the document without hand pallets counts 3); the key makes them stale until the preview answers,
    so Zelf indelen (blocked while `pricing`, and `pricingSettled` waits) never copies them. A document that stores no
    spill has the key it always had.
  - **The line**: `spillSetAside(view)` (pick above 0, counted with 0, on pallets or karren) gives one muted line under
    the Spill row, "Telt hier zonder spill: dat scheelt een pallet." (on the kar "een kar"; `ShippingPlanner.spillNote`
    → `PlannerLoad.spillNote`). It shows only while the figures on screen were counted for the pick on screen:
    `pricedPick` (a `linkedSignal` over the pick and the planner's `pricing` input) keeps the pick of the last settled
    figures while new ones are awaited, so stepping an old document from 0 to 1 never flashes the line against the
    figures of 0, and a quantity typed under a set-aside pick does not make it blink. No other new text.
- **Saving**: `palletSpillCm` is in `shippingFields` and `shippingSnapshot` (sales-shipping.ts). Mandatory: without it a
  spill change would be a document change, `shippingDirty` would never see it, the transport save would never run and a
  sent document would refuse the save; "Wijzigingen weggooien" restores it through the same list. `layoutKey`
  (sales-editor.ts) includes it, so Zelf indelen never copies pallets priced with another spill. The save sends it only
  when it differs from the last saved document (else null: the server keeps its own), as the height; no query mark.
  There no stored spill and 0 count the same (`?? 0` on both sides in `persistOrder`): a draft back at 0 ("+" then
  "−" before a save, on a document from before) sends nothing, so it never gets a first stored spill, a "Spill: leeg
  → 0" log line or "Standaard"; a stored 2 stepped to 0 differs and is sent. (At normal tempo the "+" is autosaved
  first: the 1 was really stored, then the 0 is too.)
  `ShippingOrderPatch.palletSpillCm`. All of these carry the PICK (see above); only `setSpill` ever changes it.
- **The Spill row** (`planner-load.ts`, fed by `ShippingPlanner.spillKnown / spillCm / spillOverridden / spillNote /
  setSpill`): under "Max. hoogte" and its "incl. pallet" note, the shared `app-pallet-stepper`, 0 to 5, step 1, unit
  "cm per kant"; on a kar the unit reads "cm per lange zijde" (`PlannerLoad.spillUnit`, Palletberekening's wording; the
  catalogue studio sets pallet and kar at once and keeps "per kant · kar: alleen lange zijden"). Shown only when the server sends
  `totals.palletSpillCm`. It shows the document's PICK (`spillCm` = `pickedSpillCm`), also where the server counted
  without it. "Standaard" (and an emptied field) only while the document stores its own spill and it is not 2: a
  document that stores none shows 0 and never gets the button (one tap would re-count a sent document). Stepping or
  typing is allowed wherever the height is (`canEdit`); a number equal to the pick on screen changes nothing (a typed 0
  does not turn a stored null into 0). The carrier switch keeps the spill: it is the document's, not the carrier's.
- **Words**: the planner's basis line and the 3D's subtitle name the spill the figures were counted with, above 0, and
  nothing at 0: "Europallet 120 × 80 · max 260 cm · spill 2 cm" (`ShippingPlanner.specText`, `palletLabel3d`); a
  document priced without its pick therefore reads no spill there, and the line under the Spill row says why.
  On a phone the planner's line is wider than the hero once it names a spill (311 px of text in 293 at 375 px; in the
  iOS app a sheet is 16 px narrower still): there it WRAPS (`.sp-hero__spec span{white-space:normal}` in the phone
  rule; the desk keeps one line with an ellipsis), and only between its parts, after the dot: `specText` joins the
  parts with a no-break space before each dot and no-break spaces inside a part ("… · max 260 cm ·" over "spill 2 cm
  · zelf ingedeeld", never a lone "cm" or a dot at the start of a line). The editable line stays inside its 44 px
  button (hero 128 px); the read-only line grows the hero by 11 px. The 3D's subtitle wraps over three lines at most
  on a phone (pallet-builder.ts, next section); `palletLabel3d` and Palletberekening's `labelWith` join their parts
  with `joinUnbroken` (pallet-calculator-model.ts): a number stays with its unit and the word before it, a dot with
  what it follows, and a floor name may break between its words ("Deense" / "kar 127 × 54,5": as one piece it was
  wider than the title at 375 px). The passing note (`.pb3-note`) wraps inside the screen (it ran off both edges).
- **The order's 3D** (`order-pallets-3d-model.ts`, `order-pallets-3d.ts`): `Deck` (pallet-builder-model.ts) keeps the
  real floor and knows the allowance per axis (`spillXCm`, `spillZCm`; `deckOf(spec)`). `spillOf` measures against the
  real floor and judges only what is past the allowance (`pastCm`): within it no warning and not in "n steken uit",
  up to 5 cm past it orange, more red; the height keeps its own rule; `sideCm` is still the whole overhang. The box
  card says "Steekt n cm uit" as a warning only once `pastCm` > 0 (`spillText` in pallet-builder.ts); within the
  allowance it says it as a fact, in the card's own colour (`allowedText`, see the next section). The view-only other
  carrier stands at its standard height with the spill the document counts with (`standardSpec(kind,
  specSpillCm(ownSpec))`: 0 where the server left the pick out); `buildKey` includes the spill. `stackAbove` lives in
  pallet-builder-model.ts since the next section's round (`stackListed` in the order's model calls it).
- **The copy source** (`pallet-hand-load.ts`): a run counted with a spill writes it as a seventh part,
  `PACKED|EURO_120X80|260|12:24,15:8|0|12:20,15:8|2`, only when it is not 0; six parts read as spill 0, so every source
  ever written stays valid byte for byte. `CopySource.spillCm` is the spill the run was COUNTED with:
  `copiedLayout` passes `specSpillCm(plannerSpec(figures))` of the figures it copies from, never the pick (a document
  priced without its spill writes six parts). The backend keeps the text as it is (its charset and the 4,000 cap allow it); an older tab reads
  seven parts as "no source" and falls back to the other judges.
- **A copy at a larger spill keeps counting** (`copiedLoader`, proof round F3): a copy is used while the profile and the
  height are the copy's and the spill the order counts with is AT LEAST the copy's (the floor only got larger, so the
  load still stands on it). The run is always loaded again on the deck of ITS OWN spill (`packDeck` of the same carrier
  with `spillAxes(profile, copy.spillCm)`), never on today's larger one: the packer is a search, and the same omdozen
  can end higher on a larger deck (a real halve pallet copied at 2 cm read 215 cm on a 200 cm document at 5 cm: four
  false "te hoog"). Its boxes are then moved by the difference of the two floors' offsets (in pack units), so
  `packedPlace(box, deckOf(spec))` draws each where it stood on the real floor, hanging over no further than the copy's
  spill. So a copy made while the server counted without spill stays good when the document later counts with 2, and
  one made at 2 when he sets 5. BELOW the copy's spill the copy is not used (the load would pass the edge by more than
  the document allows): the pallet is judged by the other tries and may read "te hoog", as for another profile or
  height; "Indeling opnieuw maken" copies again. (Only his own step down brings a hand layout below its copies' spill:
  the server never sets a pick aside under a hand layout.)
- **The judges of a hand pallet, in order** (`handPallets` in the planner, the listed builds of `orderLoad3d`; keep the
  two alike): (1) a pallet the server's own list names (same omdozen) has the server's height; (2) NEW: a pallet copied
  on a SMALLER floor than the document counts on now that still carries exactly what was copied
  (`copiedOnSmallerFloor`) stands as it was copied, its run loaded on the floor of that day; (3) `handLoader` on
  today's deck; (4) a part of its copy (`partOf`); (5) a part of a server pallet that holds it; (6) whole layers.
  Step 2 is what makes "Zelf indelen starts from the automatic pallets, a copied pallet as high as the server counted
  it" hold across the server's guard: the F1 quote (80 omdozen Rose In Dome 7*23 + 17 omdozen Flowerbox 16, pick 2,
  priced without) shows 256,9 / 256,9 / 202,4 cm; after Zelf indelen the server counts on 2 cm again and without step
  2 the third pallet was packed again on the larger deck and read 184,4 cm with 13 omdozen over the edge, the moment
  the layout was made. With the same spill step 2 never applies (the server's list still names the copied pallets), so
  nothing moved there.
- **Known, by rule, not by this change**: (1) `palletFit` (the quote's rule: upright, lying down only when it fits no
  pallet upright) can count FEWER with more spill: an omdoos that lay down starts to fit upright and then stands. None of
  today's 42 omdoos sizes does on any carrier (at the standards 0 → 2 cm: 8 sizes take more per europallet, 7 per kar,
  none fewer); among 2,000 random sizes it happens in 203 of 160,000 size × carrier height × 1 cm steps. (2) The frozen
  packer is a heuristic: one omdoos with kantelen can lose a box or three on a larger deck (4 of 6,720 steps on today's
  sizes, none from 0 to 2 cm on a europallet at 260 or a kar at 230; e.g. FH-15 53 × 16,8 × 31,5 on a blokpallet at
  220: 75 → 72 from 0 to 1 cm). The document count still never passes the whole-layers count (the server's guard).
  (3) A whole plan can need a carrier MORE on a larger floor (same causes; in the proof round 3.9 % of the 1 cm steps
  of mixed PACKED loads, e.g. 80 × DOM-7X23 + 17 × BOX16 on a europallet at 260: 3 at 0 cm, 4 at 2 cm). No screen shows
  that: the server prices such a document without its spill (the pick and the spill used, above), and Palletberekening's
  plan does the same on its own (`countedPlan`, next section).
  (4) A hand layout made AGAIN from under a hand layout ("Indeling opnieuw maken" after a type change, "Indeling
  bijwerken" on the Levering card): the automatic pallets the server sends beneath a hand layout are counted on the
  stored spill (it sets a pick aside only without hand pallets), so on a document whose pick would be set aside a
  remake copied the spill's own count: one carrier more than Automatisch followed by Zelf indelen (the F1 quote: 4
  against 3). Built 2026-11-26 (`SalesEditor.layoutFigures`): when the draft has a hand layout AND stores a spill
  above 0, `autoLayout` asks the server once for the same draft WITHOUT its hand layout (`previewOrder` with
  `pallets: []`: read only, nothing saved, the answer never goes on screen) and `copiedLayout` copies from that
  answer; the sources carry the spill of that answer (six parts where the pick was set aside), and the untouched
  copies then stand as copied (the judges above). If the draft changed while the server answered, or the call fails,
  a toast says so and the layout stays. Every other case (no hand layout: Zelf indelen from Automatisch; no stored
  spill: every document from before) copies from the figures on screen as it always did, without a call.
- **Release order**: the frontend first, the backend 20-30 minutes later, never the other way: an older frontend
  would judge a document that stores a spill on the bare floor (false "te hoog", "Omdoosmaten gewijzigd"). This
  frontend reads both shapes: no field = 0, the row hidden until the server echoes the spill; an older backend ignores
  the field in a body. Rollback of the backend: an older image counts spill documents without it; fix forward.
  The pick / spill-used split needs nothing from the order of release either: on a backend that never sets a pick
  aside the two values are equal, the line never shows and every screen reads as before.
- **Checked** (throwaway Node drivers outside the repo, the model files bundled per tree): spill 0 = the base commit
  (776f35f) value by value on today's 42 omdoos sizes + 2,000 random ones × 16 carrier heights (fits, layer places,
  planPallets, packPallets box by box, bestPlan, the 3D helpers, the copy source): 0 differences; the 48 real documents
  (base views, no spill field) through the planner and order-3D models: identical, every box; spill 1-5: no layer place
  or packed box further out than the spill, none along the kar's length; europallet at 2 cm: 34 × 20 × 35 → 98 and
  62 × 42 × 39 → 24 per pallet, kar: 58,5 × 40 × 36 → 15; 3,492 documents with a spill built with the frontend's twins
  of the server's count: 0 pages where the count fits and the 3D does not show it, 0 "Omdoosmaten gewijzigd", 0 copied
  layouts "te hoog". `npx ng build`: the six known warnings, no new one. Not checked here: the frontend against the
  backend at a spill above 0 (packPallets vs PalletPacker, palletFit vs PalletCalculator.fit on the same decks; the
  proof round did that afterwards on BE-1's and FE-1's heads: 0 differences on 294,456 order cases), and no screen was
  looked at in a browser.
- **Checked, the pick, the copies** (the fix round; drivers in scratchpad/fix-fe-check, "before" = the merged head
  26e0bd5, text = everything the planner's and the order 3D's models return, every box):
  - nothing old moved: the 48 real documents in three shapes (as sent, totals 0 / no pick, totals 0 / stored 0) and
    BE-1's 228 real answers (its ten new quotes at spill 0 to 5, the existing documents, their previews at 1, 2, 5):
    the same text before and after, byte for byte; FE-1's 3,492 synthetic documents with a spill: one hash over
    220,362 boxes, equal;
  - pick 2, counted with 0 (644 views: BE-1's real answers at spill 0 with the pick set to 2, the 48 real documents,
    582 synthetic ones, automatic and Zelf indelen): the spec has no spill axis, the text equals the same view with pick
    0, null and no pick field (nothing reads the pick), 29,298 boxes all inside the real floor, no "Omdoosmaten
    gewijzigd", no label names a spill, all 1,258 sources written in that state have six parts, `pickedSpillCm` 2,
    `spillSetAside` true, the transport snapshot carries 2;
  - a copy made at 0, 1, 2, 3 read at 0 to 5, untouched and after a lowered quantity (5,178 views, 27 sets of real
    omdozen × 6 carriers): at the copy's spill (863 views) and at a smaller one (1,308 views; 309 of them read "te
    hoog", as before) the same text as before; at a larger one (3,007 views) 0 rows "te hoog" (20 views before), 0
    boxes past the allowance or above the height, every copy that counts stands box for box where it stood on the day
    of the copy (35,773 pallets compared), the 7,015 untouched pallets the server's list does not name read the height
    they were copied at and are drawn as those very boxes (19,675 it does name read its height); 805 of those views
    changed against before, by rows standing as copied instead of packed again;
  - BE-1's six real hand layouts copied at 2: read at 5 all "compleet", every row as copied (ENR-2026-0053 read "te
    hoog" on 4 of 15 before: 215 cm, now 189,4 cm), read at 2 and at 0 the same text as before;
  - the guarded backend's own answers (BE-FIX's jar, its saved views): the F1 quote storing 2 and priced without:
    stepper 2, the line shown, no spill in the label, the same text as that quote storing 0; the same quote hand-laid
    (six-part sources, the server back on 2 cm): "compleet", rows 256,9 / 256,9 / 202,4 as copied and no box over the
    edge (184,4 and 13 over the edge before); its 48 existing documents: the text of the base backend's views;
  - `pricedPick` walked with Angular's own signals through 19 steps (step, await, answer, type under a set-aside pick,
    a failed preview): the line never shows against the figures of another pick. Mind its comment: it is read on every
    pass on purpose; short-circuited behind `spillSetAside` its first look came too late and the line flashed on the
    very first step of an old document.
  Not run in a browser: the stepper showing the pick, the line and the basis line are component code, type-checked by
  the build only; so is the layout key's wait (Automatisch, then Zelf indelen at once on a document that stores a spill).

## Palletberekening: Spill, and 3D laden draws what the plan counts (2026-11-26)

Emre: "Alsook de 3d pallet is vreemd want bij calculatie niet 3d zie ik bijvoorbeeld op sommige inkoop orders dat dat
past en als ik op 3d druk dan heeft die geen ruimte. Je mag ook standaard maximaal 2cm spill doen. De spill willen wij
ook kunnen aanpassen." What was wrong (all in Palletberekening › 3D laden, never on a sales order): the plan is
`bestPlan` (the packer's, unless whole layers need fewer carriers) while Automatisch always filled ONE carrier with the
packer, so wherever the layers stood it left omdozen on the panel (Verdeel 1 pallet for two real products: 9 % of the
pairs on a europallet, 44 % on a kar with kantelen uit); a tap looked for a corner and stopped below the card's own
count wherever a layer needs both turns (the 90 × 60 × 73 bear: card 4, taps 2); the view showed one carrier while the
cards counted five; and it opened on the build last kept per carrier, whatever height it was made at.

- **Spill in the settings** (`pallet-calculator-page.ts`): signal `spill` (whole cm, 0 to `SPILL_LIMIT_CM`, starts at
  `STANDARD_SPILL_CM`), one figure for the pallet and the kar. A row "Spill" under "Max. hoogte" in the shared settings
  template (desk panel and the phone's sheet): the page's own `.pc-step` (− input +, the buttons off at 0 and 5, a typed
  number clamped, nonsense shows what stays), hint "cm per kant", on the kar "cm per lange zijde": the hint stands
  UNDER the label (a `small` in `.pc-set__label`, as the kantelen switch has its hint) and the two stepper rows' labels
  share one width (`.pc-set__row:not(.pc-set__switch) .pc-set__label{min-width:106px}`), so both steppers start at the
  same place (116 px; before, the Spill stepper stood 51 px left of Max. hoogte's). No label width fits the unit beside
  the stepper in the 302 px desk panel: keep it under the label. It is in the page's
  one spec: `pallet = karSpec(karHeight, spill)` / `palletSpec(profile, palletHeight, spill)`, so the cards, the browser's
  tiles and Verdeel count with it, and so do the plan, "Past nog bij" and 3D laden unless the spill costs a carrier
  (the next bullet). `palletLabel` names the picked spill above 0: "Europallet 120 × 80 · max 260 cm · spill 2 cm" (the
  phone's caption); the 3D's subtitle is `builderLabel`, the same line with the spill its pages stand on. No
  "Standaard" button (the heights have none here either).
- **Never more carriers with the spill than without** (`counted`, the ONE place the page asks for its plan;
  `countedPlan` in pallet-packed-plan.ts). A spill gives every layer more room, yet a plan can need a carrier more
  with it: the packer is a search and another first block can win on a slightly larger deck, the layers are first-fit
  and an omdoos that stands on another side changes their order (80 × DOM-7X23 + 17 × BOX16 on a europallet at 260: 3
  carriers at 0 and 1 cm, 4 at 2 and 3 cm). `countedPlan(own, bare, sides)` takes `bestPlan` on the page's spec and,
  when that has two or more carriers and the spec a spill, `bestPlan` of the same cards on the same carrier without
  spill (the page hands over the cards' fits on the bare floor, by the same `cardFit` / `planLine` / `packOf` the
  cards use; not beyond `MAX_PLANNED_PALLETS`). Where the bare plan carries the very same omdozen on FEWER carriers it
  stands, and the answer says so: `{ plan, pallet, layers, packs, saved }` is the plan WITH the basis it was counted
  on, `saved` the carriers it spares (0: the picked spill counts). A bare plan that leaves omdozen behind (an omdoos
  that fits only with the spill) never stands. The server does the same to a document (it prices it without its
  spill), so page and quote keep agreeing.
  - **Whatever shows the plan reads the basis from `counted()`**, never `pallet()`: `plan`, `palletGroups` (a layer's
    height is the plan's own fit's), `room` ("Past nog bij": on the floor the plan stands on, so an offer never
    promises room only the spill would give), `builderPlan` / `builderLoads` / `builderView` (the cards' sides come
    from `counted().layers` where `saved`), the builder's `[spec]` and `builderLabel` (no "· spill 2 cm", no band, no
    allowance on pages counted without), and the kept build's key (the spill the plan was counted with).
  - **The cards and the tiles keep the picked spill** (`lines()`, `pallet()`): a card may say 98 per pallet while the
    plan under it was counted on the bare floor. One muted line under the result's figures says so (`spillNote`):
    "Geteld zonder spill: dat scheelt een pallet." / "… dat scheelt 2 pallets." (on the kar "een kar", "karren").
  - Compared with spill 0 only, as the server does: where a pick of 3 needs as many carriers as no spill and a pick of
    2 would need one fewer, the plan is the one at 3.
- **Kept per device**: `enrosed.palletCalculator` gains `spillCm` and `spillStandardCm` (the standard it was saved
  under). As for the heights: a spill equal to the standard it was saved under was never picked and follows today's
  standard; a state without the two fields (before 2026-11-26) takes the standard. So every device starts at 2.
- **The plan in 3D** (`pallet-plan-3d.ts`, no Angular, no three.js; nothing in it counts):
  `plan3d(cards, counted, pallet, sides)`: with quantities on the cards the page's own plan (`paged`); without, one
  carrier as the count would fill it: one product at its card's `cartonsPerPallet`, several as `shareOnePallet` shares
  them, then `bestPlan`. `planLoads` = `packedLoads` when the plan is the packer's. `planPage(planned, loaded, items,
  spec, sides)` lays one carrier, in this order:
  1. `'packed'`: the plan's carrier is the packer's: its own boxes (`packedLoads`, the same run as `packedPlan`).
  2. `'full'`: counted in whole layers, but its omdozen go on one carrier as full as it goes (`packedFill`) AND that
     stands no higher than the plan says this carrier is: those boxes. (The height test is FE-2's, not DESIGN's: the
     packer can build a tower where the layers lie low; without it 163 of the 1,936 such pages in the random
     mixes stood higher than their row in the plan, e.g. 234 cm beside a row of 156 cm.)
  3. `'layers'`: else whole layers bottom to top (`stackAbove`, each product on its card's side), settled. Up to four
     products every order of the products is tried and the one with the fewest omdozen partly carried stands (the
     count's own order, tallest first, on a tie); it halves the partly carried omdozen. Same layers, same height.
  Invariants (checked): a page holds exactly its carrier's omdozen of the plan; none above the height; none past the
  spill; none through another; never higher than its row in the plan. In `'layers'` an omdoos need not be carried in
  full by the layer under it, as the count does not ask it either: about 12 % of the omdozen on such pages, 0,1 % by
  less than half. The page then shows "In hele lagen gestapeld, zoals geteld" while it stands as counted.
- **The page's side** (`builderPlan`, `builderLoads`, `builderView`, all on `counted()`): `builderView` gives the builder its items (the
  panel's "van n" is what THIS carrier holds), `pages` ("Pallet 2" / "Kar 2", only with more than one carrier), `page`,
  `heading` (the page's name, else "3D laden"), `start` (the page as counted, only with quantities), `auto` (what
  Automatisch lays), `note`, and `key`. `openBuilder()` opens on page 0. Above `MAX_PLANNED_PALLETS` (no plan) the old
  behaviour stays: one carrier, Automatisch fills it with `packedFill` from everything on the cards.
- **Builder inputs** (`pallet-builder.ts`): `parts` is GONE. `autoBoxes`: what Automatisch lays in free mode (the fixed
  mode still lays `initialBoxes`); the button rests while the page stands so (`asCounted`). `initialBoxes` now also
  serves the free mode: what the view starts from when nothing is kept under `storeKey`. `countedNote`: a line under
  the figures only while `asCounted()`. `storeKey` and `buildKey` get the same string from Palletberekening; a sales
  order's 3D passes no `storeKey` and no `autoBoxes` and is as it was.
- **A tap, "+" or "+1"** (`PalletBuilder.addBox`, both model functions in pallet-builder-model.ts):
  1. `tapSpot`: the next place of the count's own layer (`patternSpot`: the places of `layerSlots` for the product on
     that side, each where it rests, the lowest first), UNLESS the corner search (`nextSpot`) has a place that rests
     lower: then that one. `patternSpot` takes a layer place wherever it rests, also on boxes that stand otherwise (a
     page the packer laid, a box dragged by hand); alone it put an omdoos on top of them, partly in the air, with room
     on the floor. From an empty carrier no corner is ever lower, so nothing changed there.
  2. When `tapSpot` has no place, OR its place is partly in the air (`spotHangs`: `carriedShare` of the new box under
     1; added after the final look of 2026-11-26, where Rose in Dome 12x20 typed 1 built a tower of 13 on the
     packer's one centred box, lying across it): `relaidWithOne`. If EVERY omdoos on the carrier has the tapped one's sizes (by
     size, not by product: the colours of a tile and other products in the same omdoos share its layers), the same
     omdozen and one more are laid in the count's own layers on the side the card counts them (`stackAbove`), each
     keeping its id and product (the lowest standing in the lowest places, so the meshes glide: `animateNext`), the
     new one last; one step for Ongedaan; the note says "Opnieuw gestapeld in hele lagen" (the weight note wins).
     Only when that holds under the height. Else the place of step 1 stands (also when it hangs), or, without one,
     "Geen plaats meer op deze pallet".
  So the card's count is reachable by tapping from an empty carrier AND from the page as counted (a page the packer
  laid stands centred, often on another side than the card: before, the bear with 4 on the card and 3 typed said
  "Geen plaats meer" at the first tap). Checked on 9,847 pages as counted (13 settings): 0 below the card, 0 tapped omdozen carried by
  less than half (29 to 104 per setting before `spotHangs`). Not covered: a carrier that holds several omdoos sizes is
  never laid again, so there a tap can still rest partly in the air.
  A drag from the panel (`trayMove`, `trayTurned`) lies straight unless only a quarter turn fits within the floor and
  its allowance (58 × 59 across the kar's 54,5 + 2 × 2 landed 59 across, orange, while the card counts it turned). Past the
  weight limit the omdoos stands and the note says "Meer dan 700 kg op deze pallet".
- **The bar on a phone** (pallet-builder.ts, `@media (hover: none) and (max-width: 440px)`): since the pager came to
  Palletberekening, pager + three tools left the title 31 to 58 px ("Pallet" over "5"). Now the bar wraps
  (`flex-wrap`), the title keeps `flex:1 1 120px` and the tools go to a second row on the right as soon as the title
  would get under 120 px; the subtitle may take three lines. One tool beside the pager (a page as counted: Leeg)
  stays on the first row from 375 px. The rules reach 440 px (the widest upright iPhones; the chosen box's card rules
  stay at 420 px in their own block). Also the order's fixed 3D: after a move its two tools go to the second row
  below 430 px, where the title had 77 to 104 px and a cut subtitle.
- **Weights read alike**: the 3D's "n / 700 kg" adds box by box and the plan's row multiplies; both round to
  hundredths before whole kilograms (`stats` in pallet-builder.ts, `palletGroups`), so 5 × 14,5 + 15 × 9,6 kg reads
  217 in both (it was 216 beside 217). `tooHeavy` keeps the unrounded sum.
- **The kept build**: `enrosed.palletBuilder` is now `{ v: 2, builds: [{ key, boxes }] }`, newest first, at most 8
  builds and 2,400 boxes (`loadBuild`, `saveBuild`, `dropBuild`). The key is `builderStoreKey(...)`: carrier, pallet
  type, height, the spill the plan was counted with (0 where it was left out: the same pages as at a picked 0), the
  kantelen switch, every card's product, omdoos sizes, weight and omdozen, and the page. Only
  a build the user changed is kept: one that stands as the page starts, or holds nothing, drops its entry (so Leeg on
  a counted page opens on the plan next time). A value of the old shape (`{ kar: [...], EURO_120X80: [...] }`) reads as
  nothing kept and is removed on the first read. Adding something the count depends on? Put it in the key.
- **The builder with a spill** (pallet-builder-model.ts): `landing`, `snap`, `nearestSpot`, `nextSpot` accept places
  down to minus the allowance and up to the floor plus it (the kar: across its width only). Inside the real floor
  first: a dragged box takes the place within the allowance only where it rests LOWER there than inside (beside its
  neighbour instead of on it); `nextSpot` hangs over only where no place inside is as low; `nearestSpot` prefers its
  own level, then inside, then near; a turn or tip in place tries inside, then within the allowance (`placesNear`,
  `insideFirst`) so a box of a layer that hangs over stays in its row. A box larger than the floor and its allowance
  stays centred and warns. Without spill every function gives what it gave. By hand a row that needs BOTH ends to hang
  (two 62 cm boxes on 120 cm) cannot be made by dragging the first box (it lands flush, inside); a tap lays it.
- **What a box says**: within the allowance no warning and not in "n steken uit"; its card says "Steekt 1,5 cm uit" in
  the card's own colour (`allowedText`, class `pb3-card__spill--ok`). Past it "Steekt n cm uit" in orange, red beyond
  5 cm more; the passing note only for warnings.
- **The scene** (`pallet-builder-scene.ts` `spillOutline`): the carrier is drawn as it is; a faint band on the floor's
  level from the edge out to the spill, closed by a dashed line: around a pallet, along the two long sides of a kar.
  `setCarrier` draws again when the spill changes; `frameView` frames the floor with its spill.
- **Shared**: `stackAbove(rest, boxes, fromY, spec)` and `LayerStock` live in pallet-builder-model.ts now; the order's
  3D calls it through `stackListed` (the side from `palletFit`, as before). `pallet-packed-plan.ts`: `packedPlan` and
  the new `packedLoads` share one run of the packer (`packedRun`); no counting step changed.
- **Checked** (throwaway drivers under scratchpad/fe2-check, the model files bundled; a headless Chrome on a local dev
  build + the base backend on the production copy): `packedPlan` / `bestPlan` against FE-1's head on 52,800 plans, the
  builder's searches without spill on 1,500 random builds, the order's 3D on the 48 real documents and on 3,492
  synthetic ones with a spill (220,362 boxes, one hash): no difference. Taps: 3,484 omdoos × carrier × height × switch
  × spill cases, 0 short of the card (the corner search alone: 9 of 40 on a europallet at 260). Plans: 109,808 mixes
  (Verdeel pairs and triples, random quantities, other heights; spill 0 and 2), 152,114 pages, 2.83 million boxes: 0
  pages not drawing the plan, 0 boxes above the height or past the spill. The 25 purchase orders typed in: pages = the
  plan's carriers, every omdoos drawn. `npx ng build`: the six known warnings; three.js only in the pallet-builder
  chunk. Looked at on desk 1280 / 1070 and a phone of 390 (also on its side).
- **Checked, `countedPlan`** (scratchpad/fix-fe-check, a twin of the page's `counted` and 3D): every pair of the 42 real
  omdozen with typed quantities and the proof round's 3,033 line sets, four carriers at their standard heights, both
  switches, spill 0 to 5: 152,912 comparisons with spill 0, **0 with more carriers** for the same omdozen (13,014 carry
  more omdozen with the spill and are not compared); the spill was left out on 3,112 plans (7,339 carriers spared, 25
  on one plan; at the standard 2 cm on a europallet 122 of 2,970 sets with kantelen aan, 1 of 861 real pairs), each of
  them text-equal to the page's own plan and pages at spill 0, every other plan text-equal to `bestPlan` as before;
  1,026,400 pages drawn (15.6 million boxes): 0 not drawing their carrier, 0 boxes above the height, past the
  allowance, overlapping or floating, 0 boxes over the edge on a page counted without spill; 1,730 "Past nog bij"
  offers on such plans, none takes a carrier more; the slowest plan 37 ms.
- **Checked, the review round** (scratchpad/apply-fe-check; "before" = 4334ecf). Taps from the PAGE AS COUNTED: one
  product typed 1 up to its card's count, every real omdoos, europallet 260 and kar 230, kantelen aan and uit, spill 0
  and 2, plus five other settings: 9,847 pages, before 4,556 ended below the card (492 said "Geen plaats meer" at the
  first tap), now 0 and 0; no box above the height, past the allowance or through another after any tap; the first
  tap never rests higher than the corner search's place (before on 855 pages); 2,332 part-filled last carriers of
  larger quantities: 1,191 short before, 0 now. Taps from an empty carrier, the plan's pages (152,114), the purchase
  orders, the searches and the kept build: FE-2's own outputs again, byte for byte. The order's 3D and the planner's
  models on the 48 real documents and BE-1's 228 answers: the same text as the fix round's; the 3,492 synthetic
  documents: the same hash. The phone bar measured with the component's own styles at 375 / 382 / 390 / 402 / 430 /
  440 px in 15 states (with and without pager, 0 to 3 tools, the order's fixed 3D): 0 headings broken, 0 basis lines
  cut, the title never under 123 px (before: 12 and 60 of 90, down to 27 px). The basis line of the planner: 336
  replicas (7 widths, browser and iOS-app sheet, four carriers, with and without spill, editable and read-only): 0
  cut (before 148 of the 168 with a spill). In the real app (a development build, the local guarded backend, a
  headless Chrome as a 375, 382 and 430 px phone and a 1280 desk): the bear typed 3 takes a fourth by one tap, the
  bar with pager and three tools, the settings' steppers at one place, the studio's bar line, the hero and Lading on a
  kar quote, and "Indeling opnieuw maken" on a copy of the hand-laid F1 quote (one preview with `pallets: []`, then 3
  hand pallets saved, six-part sources). `npx ng build`: the six known warnings.
- **Not done**: the order's fixed 3D against a backend that sends a spill (FE-1's open point stands); the Duo's poses
  and the iOS shell were not looked at in this round; the catalogue studio and the product page are in the next
  section; the line "Geteld zonder spill" and a 3D page of a plan counted without spill were not looked at in a browser.

## Catalogus PDF: Laadhoogte en spill (2026-11-26)

Emre: "Catalogus pdf zowel korte en lange daar moet ik ook eigenlijk kunnen aanpassen op pallet en deense car de hoogte
zodat dan de aantallen kunnen veranderen ook dynamisch want sommige klanten hebben andere standaard hoogtes en die willen
dan een andere overzicht van ons", and of the spill: "De spill willen wij ook kunnen aanpassen". One catalogue PDF can
count its per-pallet and per-kar figures on its own pallet height, kar height and spill. The backend counts and prints
(both layouts, the basis sentences name the height and a spill above 0); the studio picks, previews and guards.

| File | Role | Styles (budget size) |
|---|---|---|
| `catalog-load.ts` | Pure: `CatalogLoad` { palletHeightCm, karHeightCm, spillCm }, `CATALOG_LOAD_STANDARD` (260 / 230 / 2), `CATALOG_LOAD_BOUNDS`, `catalogCarriers`, `catalogueUnits`, `catalogLoadFields`, `catalogLoadProblem`, `catalogLoadSummary`, `catalogLoadDeviation`, `boundedLoadValue`, `storeCatalogLoad` / `restoreCatalogLoad` | – |
| `catalog-load-settings.ts` | `app-catalog-load-settings`: the card "Laadhoogte en spill" | 2.4 kB |
| `catalog-export.ts` | `loadChoice` (the pick), `carriers` (the two specs), `loadExample`, `loadNote` (the deviation on the action bar and in the toast), the request fields, the guard in `download()` | unchanged: at its 16 kB budget, see below |
| `core/api/catalog-api.ts` | `CatalogExportRequest` + `palletHeightCm`, `karHeightCm`, `spillCm`; `CatalogPreflightResult` + `load` (`CatalogLoadEcho`) | – |

- **The card** sits under "Volgorde in PDF", in BOTH modes (both PDFs print the figures), collapsed like its neighbour.
  Its line always says the three values, "Pallet 260 cm · Deense kar 230 cm · spill 2 cm", and is tinted (accent, heavier;
  class `load--set`) while one differs from the standard, so a deviation is seen without opening anything. Open: three
  rows with the shared `app-pallet-stepper` (label and a muted hint left, stepper and "cm" right; 'md' on the desk, 'lg'
  on a phone): Pallet ("incl. pallet", 16 to 260, step 10), Deense kar ("incl. kar", 18 to 300, step 10), Spill
  ("per kant · kar: alleen lange zijden", 0 to 5, step 1). Any whole number within the bounds can be typed; one outside
  comes back as the nearest bound (the stepper's rule). A europallet's standard is its ceiling, so its "+" is off at 260.
  `allowEmpty` stays off: an emptied field shows its value again. Under the rows: the example line and "Standaard"
  (all three back at once), which is there only while something differs.
- **The example line** ("Bijv. {naam} · n per pallet · n per kar") is the live feedback where the preview shows no
  figures (Handelscatalogus) or has scrolled away (a phone, and a desk window where the studio is one column: at
  1070 px it is, at 1280 px it has two). It names the
  first selected product, in the PDF's order, that has a per-pallet figure on the STANDARD (so the same product stays
  there while a value is stepped), by the name the preview's card uses (the family's name in the document language),
  with its figures in the staff format nl-BE ("3.920 per pallet": the line is a Dutch sentence, and "3,920" in an
  English catalogue read as 3,92; the Compact preview beside it keeps the document's format, it imitates the paper);
  "–" where nothing fits. One line on a card of 520 px
  or more (the name ends in an ellipsis, the figures never give way; the full name is the `title`), two lines below
  that. The longest names (91 characters in Polish, 74 in Greek) were looked at.
- **The preview follows live**: `carriers()` = `catalogCarriers(loadChoice())` = `palletSpec('EURO_120X80', height,
  spill)` and `karSpec(height, spill)`, so the kar takes the spill across its width only through FE-1's `karSpec`
  (never write that rule again here). `compactRows` reads `catalogueUnits(product, carrier)` (whole omdozen of
  `palletFit` × `piecesPerCarton`), and its card signature still holds the two figures, so the grouping follows too.
  No server call, no debounce. The two module constants `CATALOGUE_PALLET` / `CATALOGUE_KAR` are gone.
- **The request**: `catalogLoadFields(loadChoice())` adds `palletHeightCm`, `karHeightCm`, `spillCm`, EACH only when it
  differs from the standard; `spillCm: 0` is a value and travels. A request without them is the one every server knows
  and means the standard. `requestKey` holds them, so a pick clears an old error card like any other change.
- **Older-server guard** (`catalogLoadProblem`, next to the prices guard in `download()`): a request that carries one
  of the fields is exported only when the preflight answers `load: { palletHeightCm, karHeightCm, spillCm }` AND those
  three are what is on screen (the picked value, the standard for a field that did not travel; read strictly: a
  number, or a number as text, 0.001 tolerance; a null, an empty text, false or a list is no answer and holds the
  export, where `Number()` read each as 0). No `load`: "De server kent een eigen laadhoogte en spill nog niet. Zet Laadhoogte en spill op
  Standaard, of probeer het later opnieuw." Another load than the one on screen: "De server telt met een andere
  laadhoogte of spill dan hier staat. …". The red card says the sentence in full; the toast only "PDF niet gemaakt:
  kijk Laadhoogte en spill na" (the same sentence twice lay over each other on a phone). A server from before the
  round drops unknown fields silently and would print
  the standard figures in a PDF made for another height. A STANDARD request is never held: it exports on any server.
- **Kept in this tab only**: sessionStorage `enrosed.catalogBuilder.load.v1` (`{ version: 1, …only what differs }`,
  removed again on "Standaard"), read back value by value (a whole number within the bounds, else the standard). Never
  in the device draft (`enrosed.catalogBuilder.v3`), like the recipient and the one-off prices: the next customer must
  not inherit a height unseen. A tab that picked nothing follows the standard of the day.
- **Said at the download** (`loadNote` = `catalogLoadDeviation(loadChoice())`): within one tab the pick DOES stay for
  the next customer (the recipient changes, the load does not, and a catalogue without prices has no recipient), and
  the card's tinted line is some 2,300 px up a phone's page. So a deviating load is named where the download happens:
  a line of its own on the action bar under "n groepen · n varianten", only what differs ("pallet 180 cm", "pallet
  180 cm · kar 200 cm · spill 0 cm"; the existing class `action-bar__value`, no new style; the phone's bar grows from
  70 to 76 px, 94 px with all three, inside the page's 102 px), and in the toast ("Catalogus gedownload · pallet 180
  cm"). Never reset the load on a recipient change: a height picked before the customer would be lost unseen.
- **Styles**: the studio's own stylesheet did not change by a byte (measured 16 006 B outside the build with the map's
  script, before and after; the production build shows no warning for it in either). Its room is zero: every new style
  for the studio goes in a child component, as this card's did.
- **Release order**: frontend first is safe for a picked height (the guard holds the export until the backend answers
  `load`). In the window between the two deploys a STANDARD export is not held, and its preview already counts with the
  standard spill of 2 cm while the older server's PDF still counts without: 11 of the 84 products' pallet figures and
  21 kar figures differ for those minutes (e.g. Bowl M: preview 3.920, PDF 3.360 per pallet).
- **Not built**: no per-customer stored height, nothing in the file name, no question when the recipient changes
  while a load is picked (the line on the action bar covers that, and the catalogue without prices too).

## Partnerportaal: desk-first shell, Inkooporders with pakbon, Voorraad page (2026-11-28)

Emre: "Verhoeven must see all our purchase orders, no prices; the container's pakbon, when it left and when it
arrives; the dashboard much more DESKTOP like, easier, clear and not double."

- **Shell** (`partner-shell.ts`): on a desk (`DESK_MEDIA`) a side bar like the ERP's: Enrosed, the green **Melden**
  button, Overzicht · Inkooporders · Voorraad · Meldingen with counts (containers still coming, products in stock,
  meldingen waiting on Enrosed = OPEN and not confirmed), at its foot whom to call, who is signed in, Afmelden. 200 px
  from 1024, 216 px from 1200, an 84 px rail between 680 and 1023 with a mouse ("Inkoop" as the rail word). The phone
  keeps the top bar with the tabs in a row (Melden second). `.has-side` scopes the grid: the iOS host shows no side bar
  and keeps the one-row top bar (`--pp-head-h` / `--pp-sticky-top` 60 px there, the safe top only beside the side bar).
- **Routes** (`partner.routes.ts`): `/partner/inkooporders` (the page that was Containers), `/partner/voorraad` (new);
  `/partner/containers` redirects to inkooporders with its query (`?container=` keeps working).
- **Overzicht** (`partner-home.ts`): three cards, each subject once with one way on: Volgende container (the first of
  `PartnerContainersData.coming()`: its way via `app-partner-route`, the cargo, its product families, Pakbon, Bekijk →
  `?container=`, "Daarna nog n onderweg en n besteld"), Meldingen (waiting / confirmed-not-invoiced counts and net, the
  last melding, the cost percents) and Voorraad (products per category). The old three kind banners, the Komt eraan
  strip (`partner-coming.ts`, deleted), the 33-row stock table with a Melden button per row and the latest-meldingen
  table are gone from it. Classes are `ov-card*`: the global `.card` / `.card + .card { margin-top: 12px }` of
  styles.scss pushed the right column down.
- **Inkooporders** (`partner-containers.ts`, `partner-container-table.ts`): Alle · Komt eraan · Aangekomen (Alle by
  default; old received containers are simply in the list, no "Ook oude containers" chip any more) and Lijst |
  Kalender (one view at a time; the calendar lost its "Komt eraan" side list). Columns: Inkooporder (state dot + word,
  "Samen met jou") · Vertrokken (never folds away: it used to vanish under 1100 px, i.e. in Emre's 1070 pane) · Aankomst
  haven · In Zaltbommel · Lading (± pallets; dozen · m³; folds under 740 px table width) · Pakbon. Phone: a card per
  container with its route, Pakbon and Inhoud.
- **Pakbon** (`partner-pakbon-button.ts`): `PartnerPortalApi.pakbon(id)` → `saveBlob` as `pakbon-PO-2026-011.pdf`; its
  click stops propagation (a row never opens or closes from it); 404 says the container no longer exists.
- **Route** (`partner-route.ts` + `routeStops()` in the model): Besteld → Vertrokken → Haven {port} → In {place}
  ("Magazijn" where the place may not be named), the words of `portCell` / `stockCell`; the track fills to the voyage's
  share at sea (`progressOf`, at most 95 % of that leg until the ship is in).
- **Families** (`partner-families.ts`, `foldFamilies`): products folded per family. A family whose products share one
  name (often not the family's own: "Glass Bowl - M" in "Bowl Rozen M - Display") is titled by that name once and its
  variants read as colour and size; otherwise the family name with each product's own name in its label. Used by the
  Voorraad page and the Overzicht card. `lineGroups()` follows the same rule (`LineGroup.shared`): the opened container
  and the pakbon no longer repeat the name on every colour row.
- **Voorraad** (`partner-voorraad.ts`): one row per family: photo, title, colour chips with their pieces (a chip is a
  button: Melden with that product, kind Veiling), the total in the piece noun, and Komt eraan (pieces on containers not
  received, the nearest calendar day). Search and "Ook uitverkocht" (recent sales now at 0).
- **Melden at 1070**: beside the side bar the form is 822 px wide, under `partner-entry`'s 1008 px two-column point, so
  the totals and Opslaan stand under the table on the right (as on the staff page beside the ERP sidebar); from 1280 px
  they stand beside it.
- **Review fixes (same day, before release)**: the Overzicht's "Wacht op Enrosed" / "Bevestigd, nog niet gefactureerd"
  and the side bar's Meldingen count read `overview.meldingen` (the server's summary over ALL his meldingen; the
  `reports` list holds only the 10 newest), the old list count only as a fallback for an older server. The Overzicht's
  "Vragen?" line shows below 1024 px (phone and the rail, where the side bar has no contact) and hides from 1024 px. In
  the rail range the Inkooporders table drops its column floors below 614 px table width and `partner-entry-table`
  (shared with the staff melding page) shares the room below 718 px. Phone tabs print the rail word ("Inkoop") and the
  shell scrolls the current tab into the strip after every navigation (`revealTab`, never the page).

## Partnerportaal Melden: categories as an accordion (2026-11-30)

Emre: "Tabladen automatisch opengeklapt zorgt ervoor dat je die andere tablad niet ziet van de product accordion".
All categories of the Melden product choice started open, so the first one's rows (Display, 16) filled the scroll
box and Domes, Boxes, Foam lay out of sight below.

- `partner-product-table.ts`, pick mode only: the categories start closed and open one at a time (`openKey`);
  a single category, or a search, shows everything (headers then do not fold, `sectionFixed`). The whole header
  row is the button; it says "n gekozen" when products of that category are ticked. Stock mode keeps its folded set.
- Desk (scroll box): each header sticks in its own slot, above the open one (`top` = thead + i x 34 px) or below it
  (`bottom` = (n - 1 - i) x 34 px), so every category stays visible and one click away. After a click,
  `reveal()` puts the opened header where it sticks when it lay above that spot or low in the view (box or page).
- `partner-entry.ts`: `.pick__body` room at the bottom is a `::after` spacer instead of padding (a sticky row stops
  at the padding, which let rows show under the bottom headers); the box may grow to min(560px, 60vh).
- Phone: only the open header sticks (under the top bar); the others follow in the page.
- `partner-shell.ts`: the phone top bar is 92 px (44 + 48 tabs), not 108; `--pp-head-h` now says so, so sticky rows
  sit flush under it instead of 16 px lower.
- Checked locally on the prod-copy DB (partner login, 1440 / 1070 / 390, clicks with a real mouse): no console
  errors, no horizontal overflow; `npx ng build` with the six known budget warnings only.

## Mail: an app of its own beside the ERP (2026-12-07)

Emre (2026-12-07): the ERP should read and answer all company mail and group it per customer ("soort CRM"),
then: the conversation "beetje zoals WhatsApp", then: "precies als een aparte email app … buiten de app", and an
iOS app of it once the web is good. So mail is **not a screen of the ERP**: it is an app of its own at `/mail`,
inside this build (same login, same API client, same design tokens), with its own shell, manifest and icons.
The server side is the backend package `be.enrosed.inbox` (`/api/inbox`); read its AI-CONTEXT section for the
rules (states, matching, sync, security). On the test environment only at the time of writing.

**Since round 7 (2026-12-08) the mail is chats per correspondent** (last section of this chapter). The map and rules
below are current; the round sections after them say how the app grew, corrected where round 7 changed them.

**Since round 9 (2026-12-10) the view layer is new** (WhatsApp-like frame, bubbles, one scroller, outbox): read
"Enrosed Mail, round 9" at the very end of this chapter first. Where the older text below disagrees about the shell,
the list, the chat, the writing bar, the styles or the Duo, round 9 wins; the data layer and the API contracts below
are still true.

**Where things are** (`src/app/features/inbox/` unless said otherwise)
- Contracts with the backend (keep each in step): `core/api/inbox-api.ts` (conversations, mailboxes, the summary with
  `unreadChats`, `toAnswer`, `tasksDue`, `aiAvailable`), `core/api/chat-api.ts` (`ChatApi`: chats, chat keys,
  senders, AI settings, streamed translations, template rendering), `core/api/crm-api.ts` (relations, notes, tasks,
  proposals, templates), `core/api/contacts-api.ts` (the ERP's contacts).
- `mail.routes.ts`: `/mail` is a lazy route tree; `mailListMatcher` makes `/mail` and `/mail/<id>` ONE route (the
  second is the old address of one conversation, turned into its chat), so the list survives. `relationsMatcher` does
  the same for `/mail/relaties` and `/mail/relaties/<klant|leverancier|prospect|contact>/<id>`; `/mail/opvolgen`,
  `/mail/offertes` (`/mail/pijplijn` redirects) and `/mail/instellingen` are plain routes. `/inbox` redirects.
- `mail-app.ts` + `.scss`: the shell. `app.ts` treats `/mail` as a bare route (no ERP sidebar, no ERP tab bar; the
  staff touch policy still applies). Desk side bar: the brand "CRM", Nieuw bericht; Chats, Ongelezen n, Te
  beantwoorden n, Afgehandeld, Meldingen; a line; Relaties, Opvolgen n, Offertes; the mailboxes when there are two or
  more; Instellingen, ERP; under 1100 px a rail of glyphs. Phone: no shell chrome, the screens bring the kit's
  `app-ios-nav` and `app-ios-tabbar`. It hosts "Nieuw bericht" (`chat-picker.ts`, `@defer (on immediate)`), turns a
  push toast's conversation into its chat, and swaps the manifest (`core/platform/app-manifest.ts` →
  `public/mail.webmanifest`), the home-screen title and the icons (`public/icons/mail-*.png`) while it is open, so
  "Zet op beginscherm" from `/mail` makes a mail icon.
- `mail-store.ts`: `MailStore` (summary, mailboxes, clock, `changes`, `picking`, `writing`, `pendingInsert`,
  `templates`; `compose`, `write`, `writeTo`, `openChat`, `tabs`) and the tables `SHOWS` (`?toon=`) and `KINDS`
  (`?soort=`). The shell polls `GET /api/inbox/summary` every 20 s while the app is in view; `changes` counts up when
  the server's change token moved, and then the list reads itself again quietly and the open chat reads itself again
  (`InboxChat.refresh()`: it compares, redraws only what differs and keeps unchanged mails as the same objects, so
  their frames are not written again).
- `inbox-page.*`: the chat list. It hosts `app-inbox-chat` beside the list (desk, the Duo held sideways; inside the
  scrolling `.ibx-pane`) or as the next screen (phone), and translates old addresses (`readAddress`).
- `inbox-chat.ts/.html/.scss`: one chat (head, bubbles, the ERP's moments, notes, tasks, translations, the "…" menu,
  linking). `chat-composer.ts`: the writing bar and `ChatDrafts`. `chat-picker.ts`: Nieuw bericht.
  `inbox-link-sheet.ts`: Koppelen for a whole chat. `inbox-avatar.ts`: the mark of a correspondent.
- `inbox-body.ts`: a mail's text. HTML mail is the server's sanitised HTML in an `<iframe sandbox="allow-same-origin
  allow-popups allow-popups-to-escape-sandbox">` (no script permission) with its own CSP; pictures on other servers
  stay away until "Afbeeldingen tonen"; `cid:` pictures arrive as `img[data-inbox-cid]` and are fetched with our
  login; the frame is as tall as its text and, in a bubble, as wide as its text; a wider mail is zoomed to fit.
  Quoted earlier mail is folded behind "•••". A mail is a shell (its first words) until its body arrives, and the
  frame is made only once the bubble came near the view (`near`). **Never** give that frame `allow-scripts`, and
  never put mail HTML in the page itself.
- Words and small rules: `inbox-model.ts` (times, moments, reminder days, `searchWords`, `markWords`, `partyRoute`),
  `crm-model.ts` (CRM words, `TO_ANSWER`, `waitsOnUs`, `fillTemplate`). The CRM screens: `crm-relations.*`,
  `crm-card.*`, `crm-tasks.*` (Opvolgen), `crm-pipeline.*` (Offertes), `crm-sheets.ts`, `crm-settings.ts`;
  `mail-settings.ts` (`/mail/instellingen`), `mail-push.ts`.
- `features/settings/settings-mailboxes.ts`: the mailbox cards (connect through Google, state, visibility, signature,
  the ERP's sender, "Mijn afzender", the sync warning, example mailbox where offered); shown by `mail-settings.ts` at
  `/mail/instellingen`. The server returns from Google to that address with `?koppeling=ok|geweigerd|fout`.
- `features/contacts/`: `contact-sheet.ts` (the contact form, `app-contact-sheet`) and `contacts-page.ts` (`/contacten`).
- In the ERP: the door "Mail" in `NAV_WORKSPACES` with the count `inboxOpen` (a `WorkQueue` signal fed with
  `summary.toAnswer`, also behind the phone's Meer badge and the native `badges.more`), the home row "Mail
  beantwoorden" (`home-priority.ts` source `inbox`), "Gesprekken" in the customer sheet
  (`customers/customer-conversations.ts`, hidden while no mailbox is connected or on a backend without the package),
  Instellingen › Contacten and › Mailboxen (a link).

**Rules**
- One word per thing: a chat is Afgehandeld or not; "Te beantwoorden" is the one mark of what waits on us
  (`TO_ANSWER`, `waitsOnUs`: OPEN, or WAITING whose day has come, Brussels); "Herinner mij" is a day. The
  conversation states Open, Wacht, Afgehandeld stay in the data (counts, Opvolgen) but no screen offers them as a
  control any more. No synonyms on buttons or pills.
- Desk and phone are chosen by `DesktopViewport`; the stylesheets carry no bare 680 px query.
- Fixed bars (the phone's writing bar) are never inside a size container; sheets and menus render at host level, never
  inside a row, a scrolling, transformed or blurred element.
- The unfolded iPhone Duo held sideways (a PWA with its rail, or a native host that reports the Duo): list and chat
  side by side, meeting on the hinge (475.5 px), `.mail--split`; the box height is measured (`--mail-top`), not
  assumed, so a native bar above it is taken into account.
- Phone and Duo screens use the kit's `ios-page`, `app-ios-nav` and `app-ios-tabbar` on purpose: a native shell can
  draw those itself (host mode), which is the route to the later iOS app (start URL `/mail`).
- Mail code stays in the lazy `/mail` chunk; nothing of it is imported from the ERP shell (the initial bundle is near
  its budget).

**Checked** (2026-12-07, local: this build behind `work/mail-crm/harness/static-real.mjs`, a prod-profile
backend on a copy of the test database with the example mailbox; an own headless Chrome with real mouse and touch
input, no page errors): desk 1280 and 1070, iPhone 390, Duo folded 382, unfolded 669 and sideways 867 (side by
side). **Not checked:** Safari on a real iPhone or Duo, the native iOS shell, real Gmail (the connection needs
the owner's Google client first), dark mode (the ERP has none).

**The ERP's moments in the mail (2026-12-07, round 3).** Emre: "Als wij factuur opsturen vanuit erp, of een aanvraag
komt, offerte enzo, ook gekoppeld worden hier in de CRM." What the ERP did with a contact comes from
`GET /api/inbox/moments` and from `moments` on every conversation (`InboxMoment` in `core/api/inbox-api.ts`; the
server reads the documents' history, nothing is copied). Words, glyphs, tones and the ERP link live in
`inbox-model.ts` (`momentTitle`, `momentFacts`, `momentNote`, `momentIcon`, `momentTone`, `momentRoute`).
- In a chat (`inbox-chat`; until round 7 the conversation, `inbox-thread`): mails, moments, notes and tasks in time
  order (`ChatItem` = `MailItem | MomentItem | NoteItem | TaskItem`, tracked by `key`). A moment is a quiet card in
  the middle (`.ibx-m`, tone in `data-tone`): what happened, the number and total, who it went to, the time; the card
  opens `/sales/<id>` (a contact form opens `/contactaanvragen?open=<id>`), the PDF button beside it makes the
  document's PDF (`SalesApi.quotePdf`). A moment ends a run of one sender: the next bubble names its sender again.
- One relation's view is its chat since round 7: `/mail?klant=<id>` (and `leverancier`, `prospect`, `contact`)
  becomes `?chat=customer-<id>` (`supplier-`, `prospect-`, `contact-`), and each page of the chat brings the moments
  of its stretch of time. The block "Documenten en aanvragen" (`.mail-erp`) and "Alles van deze klant" in the "…" are
  gone. A relation without mail opens an empty chat ("Nog geen mail met <name>") with its writing bar.
- The change token includes the newest history id, so a document sent from the ERP shows up in an open chat within
  one poll (a reader at the end follows it).
- The Duo held sideways has no page bar for the chat beside the list (the phone carries the "…" there):
  `InboxChat.ownMore` puts a round "…" in the chat's head.

**Open**
- A native iOS app: point a copy of the iOS shell at `/mail`; the ERP's own native shell does not list Mail in its
  native menus (Mail is reached through the web Meer page there).
- Round 4 (2026-12-07, "Ja, uitwerken op test"): Mailboxen has "Offertes en facturen" (an `ios-switch` per team
  mailbox the caller connected; one at a time): the ERP's customer mail then leaves through that mailbox and stands
  as a conversation with the customer, the answer in the same one (backend `MailboxRoute`). Such a mail carries
  `erpDocumentId/erpDocumentNumber`: the bubble shows "<number> in het ERP" (`.ibx-b__doc`, 44 px on a phone) and
  its pictures without asking (`InboxBody.imagesShown`; our own content). The example mailbox can take it on test
  (nothing leaves; its customer answers after half a minute). Not built: the ERP's send sheet does not yet say which
  address the mail leaves from.
- Per customer one continuous chat over all its conversations (round 7), AI (rounds 6 and 7) and a board of the
  open quotes (round 6, Offertes since round 7) are built since; bulk actions in the list are not.

**The CRM round (2026-12-07, round 5).** Emre: "het moet echt een CRM systeem worden. Ik moet ook dit als aparte web
app kunnen toevoegen op android en ios. Met meldingen voor mail etc. Alsook slimme functionaliteiten per email, enzo
automatisch aan klant koppelen, ook goede ui ux met uitgebreide functies." The app is now called **Enrosed CRM**
(manifest name, home-screen title "CRM", the side bar's brand); the address stays `/mail` and the ERP's door stays
"Mail". Contract: `core/api/crm-api.ts` (relations, card, timeline, notes, tasks, proposals, templates, push test)
beside `inbox-api.ts` (thread rows carry `topic`, `urgent`, `language`; a detail carries `insight`, `notes`, `tasks`,
`partyContact`; the summary carries `tasksDue`). Words and small rules: `features/inbox/crm-model.ts`.
- **Relaties** (`crm-relations.*`): every customer, prospect and supplier (and contact, round 7), the newest contact
  first; chips per kind with counts (`?soort=`), a selection and the order behind the filter button
  (`?selectie=contact|open|opvolgen|stil|nieuw`, `?volgorde=naam`), search, paging. A row shows what waits (a
  conversation on us, tasks, quotes on them). Desk: list beside the card; phone: list, then the card; the unfolded Duo
  held sideways: both on the hinge (`.crm--split`, the rule of the inbox; the card then carries its own "…",
  `CrmCard.ownMore`).
- **The card** (`crm-card.*`): status pill and where/since/language, Mail · Bellen (phone) · Notitie · Taak, four
  figures for a customer (open quotes, "Omzet 12 mnd" excl. VAT, Openstaand incl. VAT, conversations), the contact
  facts (an address writes a mail, the telephone is a `tel:` link), open tasks with a tick, and the timeline
  (conversations, the ERP's moments, notes, finished tasks, contact moments ticked in the ERP) with the chips Alles ·
  Mail · Documenten · Notities and "Oudere laden". The party's own data stays the ERP's: "Gegevens bewerken" opens
  the customer's sheet in place (a contact's sheet since round 7; a supplier's or prospect's ERP page). Since round 7
  Mail and every address open the relation's chat with the writing bar ready (`store.compose`), the "…" has "Chat
  openen", and the timeline marks only what waits on us ("Te beantwoorden").
- **Opvolgen** (`crm-tasks.*`): "Voorstellen" on top (read from the ERP's documents: a quote without reaction, one
  looked at without answer, a website request without a quote; Herinneren writes the reminder template in the
  quote's chat or as a new mail, since round 7 in the customer's language as the server renders it, Taak makes a
  task of it, the cross waves it away for everyone), then the tasks by day (Te laat, Vandaag, Deze week, Later,
  Zonder dag), Mij · Iedereen, a tick with an undo toast, "Afgewerkte taken tonen". `?taak=<id>` opens that task (a
  tapped reminder).
- **Forms** (`crm-sheets.ts`): `app-crm-note-sheet` (Notitie · Gebeld · Gesproken, never sent; only the writer
  changes or removes one) and `app-crm-task-sheet` (what, day chips + `app-date-field`, the hour through
  `app-time-field` — never a native time input —, for whom, a relation by search when nothing gives one).
- **The smart conversation** (round 5 in `inbox-thread.*`, since round 7 in the chat): an unknown sender that
  resembles a party gets "Lijkt op <naam> (<waarom>)" with Koppelen (since round 7 under the newest mail, linking the
  whole chat and remembering the address), a telephone or website from the signature to tap; "Nieuwe klant" starts
  with the person, company, telephone and VAT number the signature gave away; internal notes (yellow) and tasks stand
  among the mails. Round 7 removed the head's chips (topic, language, Dringend), the desk's row of three quick
  answers and `InboxComposer`: templates are in the writing bar's "+" › Sjabloon, each once, put in the chat's
  language by the server and filled by `fillTemplate` (`{naam}` is the signer's first name, else the ERP's contact
  person). `MailStore.pendingInsert` carries a text from Opvolgen into a chat (by `key`, or by `threadId`). A list
  row keeps only "Dringend" (`.ibx-row__tag`), no topic word.
- **Instellingen** (`mail-settings.ts`, `crm-settings.ts`): "Deze app" (`AppInstall` in core/platform: a button where
  the browser offers to install, the steps of Safari's Deel menu on an iPhone; `MailPush`: one switch for this
  device, then Alle mail · Alleen relaties · Geen mail, "Taken op hun uur" and a test banner), Mailboxen (as before),
  Sjablonen (a tab per language until round 7; now one list, one Dutch text per template).
- **Notifications.** `public/mail-sw.js` is a second service worker, registered with scope `/mail` beside
  `push-sw.js` (scope `/`): its own registration gives the mail app its own push subscription (`app: 'MAIL'`), so
  the server sends it the mail app's news only. In view the worker posts `enrosed-mail-push` and the shell toasts
  ("Openen") and polls; out of view the banner shows (tag = one per conversation) and the icon gets a dot;
  `MailPush.badge` sets the number of chats with unread mail (`unreadChats`; the open count before round 7) while the
  app runs. It keeps no caches and handles no fetch. iOS: only inside the Home Screen app (the row says so in
  Safari). `vercel.json` serves it `no-cache`.
- **Checked** (local, own headless Chrome with real mouse and touch, no page errors; `harness/s-crm.mjs` in the
  poses desk 1280, narrow 1070, phone 390, Duo folded/unfolded/sideways, `s-crm2.mjs`, `s-push.mjs` with a push
  handed to the worker through the debugger, and the earlier walk-throughs): everything above. **Not checked:** a
  real iPhone or Android phone (installing, the permission question, a banner from Apple's or Google's push
  service), the native iOS shell, real Gmail.

**Round 6 (2026-12-07): Claude on a click, the Pijplijn and what a CRM still missed.** Emre: "Ja, AI erbij" and "maak
ook extra features die wij zijn vergeten voor de crm tool". Contract additions in `core/api/crm-api.ts` (`CrmPipeline`,
`CrmDeal`, `CrmFile`, `CrmBuying`, `CrmPerson`, `CrmAiDraft`; `CrmFollowUp` has two more kinds and a nullable party
and document) and `InboxSummary.aiAvailable`.
- **AI help** (only where `store.summary().aiAvailable`; the server holds the key, the screens never do). As it stands
  since round 7: **Concept van Claude** in the writing bar's "+" (`chat-composer.ts`) writes a draft in the
  customer's language into the field; what was already typed counts as notes on what to say and comes back with "Mijn
  tekst terug" in a strip above the field, which reads "Zo leest het in het Nederlands" when the draft is not Dutch
  (the round-6 toast, `InboxComposer.replace` and `.ibx-ai-nl` are gone). **Vertalen** became the "Vertaal" pill
  under a foreign mail (streamed, kept on the server; the Dutch in `.ibx-b__nl`). **Samenvatten** in the chat's "…"
  opens `app-crm-ai-sheet`; "Als notitie bewaren" keeps it as an internal note. On a card: **Briefing** (desk button;
  phone "…"), the same sheet. Nothing is sent by a click on any of them; errors are the server's Dutch sentences in a
  toast or the sheet.
- **Pijplijn** (`crm-pipeline.*`; called **Offertes** since round 7, at `/mail/offertes`, `/mail/pijplijn`
  redirects; fourth item of the side bar and fourth phone tab): three figures (open at customers excl. VAT, agreed in
  30 days, share won in 90) over the stages Aanvraag, Concept, Verstuurd, Bekeken, Wijziging gevraagd, Akkoord.
  Desk: a board of six equal columns that fits a 1070 px window (the title on its own line, the count and sum under
  it; a card is the name on two lines at most, whole euros, how long it stands there); a card opens the quote in the
  ERP, its "…" or a right click the conversation, the relation or a task.
  Phone: one group per stage that has quotes, a tap opens the same actions. Stages that wait on someone show the
  longest wait first; a week or longer is tinted (the figure itself on the phone); the last days of a quote's
  validity say so. Nothing is dragged: a quote moves when the ERP does.
- **Opvolgen**: two more proposals, "Wacht n dagen op ons antwoord" (Antwoorden opens the conversation; may have no
  relation) and "Tijd voor een nieuwe bestelling?" (a customer past the usual time between two invoices; Mail writes
  to them). Icon, tone and link per kind live in `crm-model.ts` (`followUpIcon`, `followUpTone`, `followUpLink`).
- **The card, more** (`crm-card.*`): the status of a customer is a button (the ERP's five; saved through the ERP's
  own customer call with `touchpoints: undefined` so the contact moments stay), labels under the name
  (`app-crm-tag-sheet`), a line on how the customer buys (`.crm-buy`, "Tijd om te bellen" when due), the website
  login, "Contactpersonen" (who wrote to us), the timeline chip "Bestanden" (the files of the mail with this
  relation, a tap fetches one), WhatsApp in the "…" (`wa.me`), "Gebeld?" as a toast when the app comes back after
  Bellen, and for a prospect "Klant maken": the ERP's own customer form filled from the prospect
  (`CustomerSheet.prefill` now also takes telephone, VAT number and country), after which `convertProspect` moves the
  CRM's data to the new customer and its card opens.
- **Relaties**: `?label=` narrows to a label (a chip shows and removes it); the selection menu also lists the five
  most used labels, "Deze lijst exporteren (CSV)" and "Nieuwe klant" (every row one line: the menu must fit a phone
  held sideways, where it scrolls).
- **Inbox**: the time of a conversation that has waited more than two days for our answer is tinted
  (`.ibx-row__time.is-late`; since round 7: a chat with a person, Te beantwoorden, whose newest mail is theirs).
- **Instellingen**: "Ochtendoverzicht op werkdagen, 08:00" beside "Taken op hun uur" (`MailPushPrefs.digest`), and a
  row "AI-hulp (Claude)" that says Aan or Uit (since round 7 part of the Claude block, which also holds the team's
  switch for the automatic reading).
- **Checked** (local, own headless Chrome, real mouse and touch, no page errors, all against a local stand-in for
  Claude that gives canned answers): `harness/s-crm4.mjs` in the six poses (desk 1280, narrow 1070, phone 390, Duo
  folded, unfolded, sideways), `s-crm5.mjs` (a prospect becomes a customer), `s-crm6.mjs` (no key: no AI anywhere),
  and the earlier walk-throughs again. **Not checked:** what the real Claude writes (no key on this machine), a real
  phone, real Gmail.

**Round 7 (2026-12-08): chats per correspondent.** Emre, after an evening on his real Gmail: "het moet echt gelijk
whatsapp zijn", "alles aanelkaar wiren", "nieuwe mail is raar, doe gelijk iMessage/WhatsApp", "voor afgehandeld moet
ik naar rechts kunnen slepen", Pijplijn is "een raar woord", "die sjablonen met al die talen lijst is ook raar",
"Email boekhouder enzo moet ik ook kunnen toevoegen". A chat is every conversation with one correspondent (the
relation, else the address); Gmail threads stay underneath, and a small subject line marks where one changes.
Contract: `core/api/chat-api.ts` (keys `customer-12`, `contact-4`, `e-rick@esta.nl`; `chatKeyOfParty`,
`chatKeyOfAddress`, `parseChatKey`, `chatLink`) and `core/api/contacts-api.ts`; the server's rules are in the backend
AI-CONTEXT, "Inbox round 7"; decisions and the builders' reports in `work/mail-crm/ronde7/`.
- **The address** (`inbox-page.ts`, `readAddress`): `/mail` is the list; `?chat=<key>` opens a chat beside it (desk,
  the Duo held sideways) or over it (phone) without reading the list again; `?m=<mailId>` stands at one mail;
  `?toon=ongelezen|beantwoorden|afgehandeld|ster` (none = Alle); `?soort=klanten|leveranciers|contacten|prospects|
  onbekend|meldingen` (meldingen = the notifications scope); `?box=<id>`. Old addresses are translated once and
  replaced (`replaceUrl`): `/mail/<id>` asks `ChatApi.ofThread` (a waiting screen meanwhile) and becomes
  `?chat=<key>&m=<mail>`; `?klant=`, `?leverancier=`, `?prospect=`, `?contact=<id>` become `?chat=<kind>-<id>`;
  `?map=klaar` becomes `?toon=afgehandeld`, `?map=ster` `?toon=ster`, other `?map=` values go; `?nieuw=1` opens the
  chat `?chat=` or the relation names ready to write, else the chat of `?aan=` (its relation's when the server knows
  the address), else the picker. Push banners, Opvolgen, Offertes, the card's timeline and the ERP customer sheet's
  rows keep linking `/mail/<threadId>`; the phone's back from a chat returns where the chat was opened from.
- **The list** (`ChatApi.list`, 40 a page; a quiet refresh keeps up to 100 rows and the open chat's row in place).
  Row: avatar, name (bold while unread), time (tinted when a person's chat has waited 48 h on us); second line = the
  automatic reading's `summary`, else subject · snippet (a reply glyph first when the newest mail is ours); then
  Dringend, a clip, the unread count, else a clock for a reminder; an "Afgehandeld" pill only where handled chats mix
  in (a search, beside the open chat). Phone: large title "Chats", search, one chip row (the active filters, each
  taking itself away, then Alle · Ongelezen n · Te beantwoorden n · Afgehandeld, counts from the summary), a filter
  button (Klanten, Leveranciers, Contacten, Prospects, Onbekend, Meldingen, Met ster, the mailboxes when there are two
  or more), and the tab bar Chats (`unreadChats`) · Relaties · Opvolgen (`tasksDue`) · Offertes with the pencil =
  Nieuw bericht. Swipe right (a full swipe commits) = Afgehandeld, or Terugzetten on a handled chat, with an undo
  toast; swipe left = Gelezen/Ongelezen and Meer (the row menu: Afgehandeld, read, Ster, Herinner mij with its days).
  Desk (the four views are places in the side bar): heading, filter button, search, the active filters as chips; an
  Afgehandeld button under the pointer; right click = the row menu; keys J/K, E (through the chat's `archive()`), R
  (writing bar), C (Nieuw bericht), U (read or unread), "/" (search), never while typing or under a sheet.
  Afgehandeld from the list also marks the chat read (the Chats badge counts handled chats too) and its "Ongedaan
  maken" makes the newest conversation unread again; E and the chat's own menu do not mark read.
- **Searching**: from 2 characters, 260 ms after typing; the rows stay until the answer is in (no skeleton per
  keystroke). It looks through every chat, the handled ones too, and the text of the mails: the mails found (`hits`)
  stand under the chats as "In mails" with the words marked (`markWords`), and one opens its chat at that mail. While
  hits stand the list does not page by itself ("Meer laden" does). "Zoek in Meldingen" asks the same there. Paging
  watches a sentinel with an IntersectionObserver whose root is the scrolling list on a desk and in the Duo split.
- **The chat** (`app-inbox-chat`; inputs `chatKey`, which can change on the same instance, `preview`, `focusMessage`,
  `writing`, `ownMore`; outputs `changed` (its row, after loading and after every change), `moved` (a new key: the page
  replaces the address), `closed`; methods `refresh()`, `focusComposer()`, `archive()`, `openMore()`). Head: avatar,
  name (opens the relation card, or Koppelen for an address), one quiet line (person · address, or "N adressen"), "…";
  on a phone one slim line that sticks under the page bar, which carries the "…". Body: theirs left, ours right, day
  lines, "Nieuw" above the subject line of the first unread mail, the sender's name where it changes, "aan A, B · cc
  C" on mail to several people, a centred subject line where the conversation changes, the ERP's moments (PDF button),
  notes and tasks at their moment, files, "<nummer> in het ERP", a ring around the mail a hit pointed at. It opens at
  `focusMessage`, else "Nieuw", else the newest mail, holds that place 2.5 s while heights settle, and marks itself
  read. Under the newest mail: Afgehandeld and the reminder as quiet words; "Automatisch gekoppeld · Klopt niet"
  (`ChatApi.unlink(key, { onlyAi: true })`); for an address "Lijkt op <naam>" or "<adres> is nog niet gekend" with
  Koppelen, Andere, Nieuw contact and what the signature gives away. A chat that cannot send says its mailbox must be
  connected again.
- **Loading**: the newest 40 mails first (with `through` back to `focusMessage`, tried again without it after a 4xx);
  older pages load as the top line comes near, keeping the reader's place (the browser's scroll anchoring where it
  exists; by hand on Safari, with a ResizeObserver). A mail is a shell with its snippet until its bubble is within
  600 px of the view; then `ChatApi.bodies` (8 mails of at most 6 conversations a call, one call at a time, each mail
  twice at most) and its frame is made once. `refresh()` compares and redraws only what changed; older pages stay
  above the fresh first page only when they overlap (more than 40 new mails starts again from the fresh page).
- **Their mail in Dutch**: a "Vertaal" pill under incoming mail of a chat that is not Dutch (in a chat of unknown
  language only with Altijd vertalen); the Dutch streams in (`ChatApi.translateMail`) and the server keeps it; a kept
  one shows folded behind "Vertaling". A one-line Dutch gist (`ChatMessage.summary`) stands under foreign mail.
  "Altijd vertalen" (the "…"; not offered in a Dutch chat) shows them open and asks for missing ones, two at a time,
  as mails come near.
- **The "…"**: Afgehandeld or Terugzetten (undo toast; on a phone the chat closes), Als (on)gelezen markeren, Ster,
  Herinner mij (Morgen, Over 3 dagen, Over een week, Over twee weken; Geen herinnering), Altijd vertalen, Notitie
  schrijven, Taak maken, Samenvatten (Claude), Relatiekaart, Gegevens bewerken (customer sheet, contact sheet, or the
  ERP page), Koppelen / Anders koppelen / Ontkoppelen (asks first when the chat holds more than one conversation: it
  unlinks them all and forgets remembered addresses), Voor mij / Voor <naam> / Voor niemand. `inbox-link-sheet.ts`
  links the whole chat (`ChatApi.link`): all four kinds, then Dit adres / Deze adressen, the company domain when every
  address shares a non-public one, or Alleen nu; Nieuw contact and Nieuwe klant. After a new contact whose e-mail
  holds the chat's address the chat goes to `contact-<id>` (the server linked it on save; a `link` call with NONE
  follows for mail unlinked by hand).
- **The writing bar** (`chat-composer.ts`, `app-chat-composer`, styles inline; shown when `canSend`): "+" (Bijlage,
  Sjabloon, Concept van Claude, Notitie, Taak), the text field (grows to 40 % of the visible height, 16 px on a phone;
  Enter is a new line, Cmd/Ctrl+Enter sends), Vertaal and the send button. One folded line above it, "Re: <onderwerp>
  · van <adres>", opens the details: Onderwerp (one of the chat's conversations, or Nieuw onderwerp, which may stay
  empty), Aan and Cc chips, Van (when there is more than one sender). Untouched recipients follow the conversation;
  the sender starts as `defaultFrom`. Vertaal (with a key and text; `ChatApi.translateText`) streams the text into
  the chat's language, asking which one (Engels ... Grieks, Nederlands) when it is unknown or Dutch; "Je tekst ·
  Terugzetten" keeps the own words one tap away; the server's 409 over 6,000 characters is the toast. A template is
  put in the chat's language by the server (`ChatApi.renderTemplate`) and filled (`fillTemplate`); when that fails
  the Dutch text goes in with a toast. Files up to 25 MB, also dropped. `ChatDrafts` keeps text, subject choice,
  recipients, sender and the strip per chat while the app is open (not files) and follows a new key. A sent mail
  shows once the server answered; on failure the text stays.
- **The phone's keyboard**: the window scrolls; the head sticks under the page bar; the writing bar is fixed above the
  keyboard: `fit()` in `inbox-chat.ts` reads `visualViewport` (covered = innerHeight − height − offsetTop, a keyboard
  when 80 px or more) and hands `--ibx-kb`, `--ibx-vh`, `--ibx-end-pad`, `--ibx-stick` and `--ibx-top` down; while
  typing (`.is-typing`) toasts move under the page bar (the one global rule in `inbox-chat.scss`). In an `.ibx-pane`
  (desk, Duo sideways) head and bar are sticky instead.
- **Nieuw bericht** (`chat-picker.ts`): a sheet on a phone, a dialog on a desk; the field has the cursor; "Recent"
  (`ChatApi.recipients('')`, the 12 newest people chats) until 2 characters are typed, then the people the server
  finds; a typed address nobody has offers "Nieuw adres"; "Nieuw contact" opens `ContactSheet` with what was typed
  (an address as e-mail, else the name) and then that contact's chat; arrows and Enter from the field. Choosing someone
  opens their chat with `writing` on. `MailStore.compose(to, party, text?, subject?)` keeps its signature: a party or
  an address opens that chat at once (text and subject through `pendingInsert {key, text, subject}`; an address goes
  to its relation's chat when `recipients(address)` returns that relation with that very address), neither the picker.
- **Contacts**: `app-contact-sheet` (inputs `contact`, `prefill`, read once; outputs `saved` with the stored contact,
  `removed`, `closed`): Naam (required), Persoon, Rol (`CONTACT_ROLES` chips plus free text), E-mail (several, each
  checked), Telefoon, Taal, Notitie; it saves and deletes itself (`ContactsApi`; PUT sends every field), Opslaan is
  off while saving, a 409 shows its Dutch message. `/contacten` (lazy ERP route in `app.routes.ts`): a kit table on a
  desk that fits 1070 px, an inset list on a phone with a "+ Contact" button; search over name, person, role, address
  and phone; a row opens the sheet; "Mail" → `/mail?chat=contact-<id>`; `?open=<id>`; reached from Instellingen
  (a Contacten row with the count). In the mail app: a Contacten chip and "Nieuw contact" in Relaties, a contact's
  card without status, figures or buying line (its role where a place would stand), `PARTY_LABEL.CONTACT` "Contact",
  `partyRoute` → `/contacten?open=<id>`; the Logboek lists contact changes under Relaties (`activity-copy.ts`).
- **Offertes** (`crm-pipeline.*`): every "Pijplijn" a user reads is now "Offertes"; the ERP home figure
  (`home-verkoop.ts`) and the Analyses › Verkoop hint (`nav-items.ts`) say "Open offertes".
- **CRM screens**: one mark, "Te beantwoorden" (`waitsOnUs`), on the card's timeline, the Relaties segment, the
  conversations figure and the ERP customer sheet's Gesprekken (its Mail and "Alle gesprekken" open
  `/mail?chat=customer-<id>`). Opvolgen's "Herinnering schrijven" asks `renderTemplate` for the customer's language
  and, with a conversation, opens `/mail?chat=<key>&m=<mail>` with `pendingInsert {key, threadId, text}`.
- **Instellingen** (`mail-settings.ts`): Sjablonen is one list (title, first line, topic) and a form with Naam, Voor
  and Tekst, no language anywhere; the Claude block (`crm-settings.ts`): AI-hulp Aan/Uit and, with a key, the team's
  switch "Nieuwe mail laten lezen door Claude" (`ChatApi.aiSettings`/`setAiSettings`; a 409 is shown and the switch
  goes back) with today's count; the mailbox card (`settings-mailboxes.ts`): the addresses it can send from as chips
  under "Mijn afzender" when there are several (`ChatApi.senders`/`setPreferredSender`; pressed = own choice, else
  Gmail's default, else the primary), `syncProblem` as one quiet line, and the 409 of "Nu bijwerken" during the
  server's wait as a calm note on the card (a second press tries now).
- **Counts**: `MailStore.poll` sets `WorkQueue.inboxOpen` to `summary.toAnswer` (`open` on an older backend) and the
  icon badge to `unreadChats`; `core/api/work-queue.ts` does the same on ERP screens, so the ERP's Mail count, the Meer
  badge and home's "Mail beantwoorden" count chats that wait on us. A push toast for mail in the chat being read
  stays quiet; "Openen" goes to the mail.
- **Duo**: sideways the list stands left of the hinge and the chat right of it, 16 px off the hinge; in the PWA with
  its rail the app's sheets (the picker, menus, a chat's forms) are cards in the first column (`mail-app.scss`, the
  rule of `styles/host-r5/_fold-sheets.scss`).
- **Gone**: `inbox-thread.ts/.html/.scss`, `inbox-composer.ts` (`InboxComposer`, `InboxDrafts`), `FOLDERS`,
  `folderOf`, `MailFolder`, `MailStore.composing`, `FILTERS`, `STATE_TABS`, the phone's glass dock, the head's chips
  and the quick template row; nothing imports them.
- **Traps**: `app.ts` keeps the fresh-build reload off on `/mail` (a bare route): `ChatDrafts` holds unsent text in
  memory without a `[data-unsaved]` marker, so the installed mail app does not pick up a new build by itself; giving
  `ChatDrafts` a "has text" signal and the `MailApp` host `[attr.data-unsaved]` comes first, then the gate in `app.ts`.
  `ChatApi.stream` uses `fetch` with the login header, not `HttpClient` (no interceptors; a 401 logs out itself).
  `inbox-chat.scss` is near the 16 kB component-style warning and `crm.scss` near the 24 kB error: new rules go into
  new stylesheets. `MailStore.compose` ignores `to` when a party is given (the chat's own recipient applies). The
  phone bar's `visualViewport` sums, the scroll keeping without anchoring and the 2.5 s hold are what most likely
  misbehave on a real iPhone; iOS may not raise the keyboard for a focus given after an async step (the picker, the
  bar after choosing someone). A desk without hover (touch laptop, iPad sideways) has no swipe and no hover button.
- **Checked** before the merge: each stream's development build clean; the production builds of fe-chat and fe-list
  found no mail code in the initial chunks. Nothing was seen in a browser then; the live look on desk, phone and the
  Duo poses follows the merge.

## Enrosed Mail, round 9 (2026-12-10)

Emre (2026-12-09): "ik wil dat de ERP Mail beter gelijk whatsapp is […] Ook de webversie op dekstop en op iphone duo
is momenteel helemaal niet ok. Maak een moderne ui ux […] glass efects en snappy." Round 9 rewrote the view layer of
`/mail` (data layer and contracts kept). The binding design: `work/mail-r9/design/web-architecture.md` (structure,
behaviour), `work/mail-r9/design/reference/` (the look: `SPEC-visual.md`, `tokens.json`/`tokens.css`, check shots),
`work/mail-r9/design/be-contract.md` (the round-9 API, every field optional), `work/mail-r9/design/DECISIONS.md`.
Built in nine packages (web-frame, web-erp-duo-sheets; web-list, web-chat, web-reader, web-composer, web-crm,
web-settings; web-proof merged them into `r9/web` and ended the freeze). Light only, 24-hour times, Dutch words.

**The frame** (`ui/mail-frame.ts`, `ui/styles/mail-frame.scss`). `app-mail-app` is one fixed box that follows the
visual viewport (`MailViewport`: `--mf-vvt`, `--mf-vvh`, `.is-kb` while a touch keyboard is up); the document never
scrolls, every pane has its own scroller. Inside: `app-mail-nav` (a rail, or a floating glass tab bar), the routed
place, `app-mail-undo` (the one 5 s undo bar), `app-mail-overlays` (the one layer for menus and sheets, last child).
Every place renders exactly one `app-mail-frame [open] [drawer] [span] [root] (back)` with three slots: `mfList`,
`mfMain`, `mfDrawer`. The slots are always mounted; a turn, fold or resize only changes attributes and CSS moves the
panes (never an `@if` on the layout around a slot, the list or the chat). One pane: the panes lie on top of each other,
the hidden ones `visibility: hidden` + `inert` (scroll kept), the push is two transforms (280 ms), the home-screen app
has an edge swipe back (24 px). Stacking: pane content < 10, the card drawer over the chat 10, reader and gallery 20 /
21, overlay layer 50, ERP sheets 100; no pane makes its own stacking context (an ERP `app-sheet` inside must reach the
viewport).

**Seven layout states** (`MailLayout.state`, written as `data-layout` on `app-mail-app`; first match wins):
`duo-side` (DuoCanvas pose side), `duo-up` (pose up, or a touch window 640–1023 px upright), `compact` (touch,
landscape, under 500 px high), `desk-wide` (DesktopViewport, ≥ 1440), `desk` (≥ 1280), `laptop` (≥ 900), `stack`
(the rest). `panes` 2 for desk-wide, desk, laptop, duo-side, duo-up. Drawer: beside (desk-wide, desk), over (laptop),
push (others). `pointer()` = hover + fine pointer (hover chevrons, right-click, "Enter verstuurt"). Also on the box:
`data-panes data-input data-front data-tabs data-nav data-hosted data-unsaved data-status`, `.mail--desk`,
`.mail--plain` (wallpaper off); `<html data-mail-layout>` while a `/mail` address is open. Widths: rail 72 (64 under
1100, 64 on duo-side, 56 in compact), list 340 / 360 from 1280 / 400 from 1440 / 420 from 1680, drawer 360, conversation
column ≤ 820; duo-side: rail + list end on `--hinge-x` (DuoCanvas, the one constant; never type 475.5), nothing to
press within 12 px of the fold (16 on the right page in practice: Chrome hits a box at exactly 12.0 px from 0.6 px
nearer); duo-up list 288.

**Tokens** (`ui/styles/mail-tokens.scss` = the reference's `tokens.css` pasted as is, on `app-mail-app`; change values
in `design/reference/tokens.json` and re-run its `build.mjs`, never by hand here): `--em-c-*` colours (ground `#efe9e1`,
ours `#d3f0de`, accent `#1f7a4d`, accent-deep `#17603c` for accent text on any tint), `--em-fs/lh-*` six sizes per
surface (desk 20/16/14.5/13.5/12/11, touch 34/17/15/13/12/11), three weights, `--em-r-*`, `--em-sp-*`, `--em-sz-*`,
`--em-t-*` motion (press 90, quick 160, move 240, settle 320, push 280, swap 120; 150 under reduced motion), glass
(`--em-glass-*`). Contrast rules: no text under 4.5 : 1; muted text only on white (never on the wallpaper or glass).
Rules outside the box (body ground, toasts, the Duo's `.safe-paint`) carry the literal values with the token named,
keyed on `body:has(app-mail-app…)` and on `data-status` (ground with the chat in front on one pane, page under
Instellingen, else white). Kit remaps (`--rose`, `--accent`, `--line`) give ERP sheets inside mail the mail look.

**Styles** (all lazy, `ViewEncapsulation.None`, every selector under `app-mail-app` or the component's tag; target ≤ 14 kB
minified, none may reach the 16 kB warning): the four shell sheets in `ui/styles/` (tokens, frame, kit `mu-*` atoms,
overlay `mx-*`), `list/list.scss` (`ml-`), `chat/thread.scss` + `chat/bubble.scss` (`mt-`, `mb-`), `chat/reader.scss`
(`rd-`), `composer/composer.scss` + `composer-details.scss` (`mc-`), CRM: one carrier `crm/crm-styles.ts`
(`MailCrmStyles`, renders `crm-base.scss` once; each screen renders `<app-mail-crm-styles hidden />` first) plus one
sheet per screen (`crm-`). Glass: the blur sits on `::before`, at most three blurred elements on screen (chat header,
writing field, one open overlay; on a phone list the collapsed title bar and the tab bar); day pills, capsules, the
jump button and the plus disc are capsule paint without blur; nothing that scrolls is blurred. Glyphs: `app-mail-icon`
(`ui/mail-icon.ts`, one sprite rendered by MailApp; `H/icon.ts` is initial and gets no mail glyph). Script helpers of
the kit: `ui/mail-kit.ts` (time words `chatTime`/`reminderWords`, chip fade `markCut`/`watchCut`/`revealPressed`,
`watchLargeTitle`).

**The chat: ONE bottom-anchored scroller** (`chat/chat-scroller.ts`, web-architecture 4.5). `.mt-scroll` is
`display: flex; flex-direction: column-reverse; overflow-anchor: none` with one child (`.mt-thread`, oldest first):
`scrollTop` 0 is the newest, negative upward, in Chrome and WebKit alike. The header (glass) and the writing row
(`app-chat-composer.mc`, three floating shapes) lie OVER it (absolute), never inside (a sticky bar in a reversed
scroller scrolls away in WebKit); the bottom padding is `--mc-h` from one ResizeObserver. The only script that moves
the view: at the bottom nothing (the layout keeps the bottom); scrolled up, when the thread changes size, the first item
in sight goes back where it stood (`scrollBy` in the same frame); `hold(el)` keeps one element ("Lees meer", a
translation flip); `reveal(el)` for a hit or the unread marker; `toNewest()`. Positions from `getBoundingClientRect`,
never `scrollTop` arithmetic, no timers, no `wheel`/`touchmove` listeners. The thread is drawn from
`chat/thread-model.ts` (pure): bubbles from the server's clean fields (`ownText`, `chain`, `subjectLine`,
`inReplyToId`; round-8 fallbacks), runs with one tail, earlier-mail bubbles, jump lines, ERP capsules, notes, tasks,
the unread marker, and pending sends (`MailOutbox.pending`, keyed `c<clientId>` so the waiting bubble becomes the
stored mail). A bubble (theirs, ours, a waiting send, a Dutch reading) draws its text exactly as it left or arrived,
line for line (enters round 2026-12-15, replacing "a closing with a short name on one line"): the same line breaks, the
blank lines (a run as one, as the sent html shows it), the closing as written; nothing joined, no comma added. OUR mail
also shows the whole signature it carried under the words (`signatureText`, else one of our mailbox signatures found at
the end of the words), after the gap it left with (a blank line, as InboxService.textBody/htmlBody compose it); a send on
its way (`asSent(body)` + `ThreadInput.signatureOf(entry)`, the mailbox's signature) draws the same. THEIR separated
signature block still folds away (splitClosing, "Handtekening tonen") and earlier mails stay their own bubbles.
`bubbleParagraphs(text, names, signature, gap)` marks the sign-off at the end (and our signature) as `soft` parts
(`.mb__soft`, also on a link there) with the detectors in `mail-words.ts`, which the list shares (`greetingEnd`,
`signOffAt` for its one-line previews; `mailParts` for bubbles); the mark is for the clamp only, all words keep the same
ink. In a bubble the sign-off is whole lines at the end: a
closing line, or a closing with the name on its line, with at most three name lines and two address or phone lines
under it, or the writer's own name alone on the last line(s); else the list's closing or own name after the last
sentence of the last line. What follows a closing must be a name (up to four capitalised words or particles, or the
writer's name as the server knows it): "Groeten, Griet. Bel je me?", "Groeten doorgegeven aan Berat.", a PS under the
name and "Bloemen zijn beschadigd." from "Bloemen De Smet" stay the writer's words. Thanks ("Thanks",
"Bedankt", "Merci d'avance", "Teşekkürler") close a mail only with the writer's own name after them or a name line under
them ("Teşekkürler Emre Bey." thanks the reader). "Dag", "Beste", "Liebe", "Lieber" greet only someone ("Dag 3 van de
beurs!" and "Beste prijs tot nu toe!" are words). A one-line preview also ends at a capitalised closing with a name
after any word (its line breaks are gone). An answer of files whose only text is our signature shows no words.
Kopiëren, the labels and the reader keep the text as written. The clamp
counts the lines as drawn; "Lees meer" only when words of the writer pass it: when nothing but the marked sign-off or
signature (over one or more paragraphs; `onlySignOffBeyond`) would be hidden the bubble is drawn whole (`InboxChat.whole`, `.mb.is-whole`, measured with the clamp on). The reply
strip quotes the answered mail's first sentence after its greeting; a send on its way reads without greeting and
sign-off in its list row too; a search hit's line keeps a greeting, sign-off, quote or signature that holds the
searched word.
Pictures vs tiles: `MailMedia.pictured` (a picture refused for good becomes a tile). The scroll edge: a
mask on `.mt-scroll` fades the conversation out under the writing row (from 6 px above the row to its middle; no blur).
A long press slides `.mt-thread` (a transform, back when the menu closes) so the tray fits above the lifted bubble and
the menu under it; a bubble taller than that is cut above the menu with a fade (`.mx-spot.is-cut`). It slides only as
far as the tray or the menu needs, never down for the menu (`roomForMenu`'s shift is clamped at 0: a bubble with room
under it stays put; it slid down by up to ~450 px before the release review, R1), and the menu and its spot are placed
once the slide has ended (`thread.getAnimations()`, a timer only as the fallback: a bare 160 ms timer could fire before
the last frame and leave the spot where the bubble had been); inside the app the tray's room starts under the native
bar (`--safe-t`), and MailOverlay never places a tray or a menu above `--safe-t` + 8 (F2).

**Sending** (`data/mail-outbox.ts`): every send goes through `MailOutbox.enqueue`, the field is empty in the same frame,
the bubble has a clock and the state line "Ongedaan maken · 10 s" under it; then one grey tick. Two transports per
send: the server outbox (`outbox` capability: `POST /outbox` with the draft's `clientId`, countdown from the server's
`sendAt - now`, cancel, retry, dismiss) or the legacy hold (10 s on the client, one `ChatApi.send`). Refused: red mark,
"Niet verzonden · Opnieuw" (only when retryable) and "Bewerken"; maybe sent: amber, "Mogelijk toch vertrokken" and
"Wissen", never "Opnieuw". Bewerken gives the text back (`composer.takeBack`); Wissen does not (the mail may have left:
its text in the field would be one Enter from a second mail). While `summary.outbox.failed + maybeSent` (or this device's
own failed or doubtful sends) is above 0 the list shows one amber line "Een mail is niet vertrokken" that opens that
chat. A chat that moves (Koppelen, Ontkoppelen, its mail followed) takes its open sends along (`MailOutbox.move`; what
was asked stays `input.key`) and its draft (`ChatDrafts.move`: the words being typed win over an older draft there).
The round button's Claude sparkle ignores a press within 1 s of a send (a double-click on Send). A server undo hides
the bubble at once and gives the text back on the server's yes. Drafts are per user per chat in localStorage
(`data/chat-drafts.ts`, 400 ms after a change, at once on pagehide); `unsaved` (a write waiting, files in a bar, a send
the server does not have) is `data-unsaved`, which the fresh-build reload waits for.

**Capabilities** (`MailStore.can(word)` over `summary.capabilities`, read again at every summary): `clean` (server
text cleaning), `fast` (light pages `bodies=40&html=0&files=1&stamp=`, 204 when unchanged, 10 s token poll, counts),
`outbox`, `forward`, `thumbs`, `legs`. A production backend without round 9 has none of them: every view works without
(round-8 fallbacks), so the web can go live before the backend.

**Second in line (4.15)**: Doorsturen (capability `forward` with `outbox`: the bubble menu or tray, or the reader's foot
(the reader closes first, as for Beantwoorden) → "Nieuw bericht" titled "Doorsturen" → that chat's writing row shows
the forward bar; the send is a new conversation with `forwardOfMessageId`, the server makes "Fwd: …";
`MailStore.forward`, `ChatComposer.forwardOf`) and Zoek in chat (capability `fast`: the
desk header's first disc, the "…" on touch; `GET /chat/search`, "1 van 2", ↑/Enter older, ↓ newer; not offered inside
the native app on one pane, where its place, the web's header, is the native bar: `InboxChat.findable`). Toon hele
gesprek (`legs`) is not wired: the switch is off on the round-9 stack.

**Places**: Chats (`inbox-page.ts`: address, data, actions, descriptors; the list is `list/chat-list.ts` with view-models
from `list/list-model.ts` and one delegated swipe `list/list-swipe.ts`; the drawer `&kaart=1` holds `app-crm-card
mode="drawer"` with its link lines bound, or `app-crm-unknown-card`), Relaties (`crm-relations.*`, split), Opvolgen
(`crm-tasks.*`), Offertes (`crm-pipeline.*`), Instellingen (`mail-settings.ts`, `crm-settings.ts`; switches "Enter
verstuurt" and "Achtergrond" in `MailPrefs`, per user; "Enter verstuurt" is OFF by default since the release check (M4,
as before round 9): Enter is a new line and Cmd/Ctrl+Enter sends until someone turns it on; only a choice made there is
stored, never a default, so a saved choice keeps its value); on a desk the three share one 1,200 px column, so their titles
stand at one x. "Nieuw bericht" is `chat-picker.ts` (its own chunk). The reader (`chat/chat-reader.ts`, its own chunk;
its actions in a white foot strip: Afgehandeld for a Meldingen mail, Doorsturen, Beantwoorden) shows the original
through `inbox-body.ts`, the existing sandboxed frame:
`sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"`, its own CSP, remote pictures only after
"Afbeeldingen tonen". Never `allow-scripts`, never mail HTML through `innerHTML`. Host mode (inside the ERP's iOS app):
explicit descriptors per place, the web hides its own bars (`[data-hosted]` rules in `mail-frame.scss`). Release
check (B1, M1): an old shell decodes no `children` and sends a parent row's own id; `pickMore` then opens its choices
at the chat's right edge under the scroller's top padding (the web's "…" has no box there), and every
`MailOverlay.menu` that answers a native item (`request.host`: those choices, Chats' "Toon alleen", Relaties'
Selectie, Opvolgen's "Van wie", the card's Status from the native "…") tells the host overlay(true) on open and
overlay(false) once on every close (a pick, a press beside it, Esc, a turn, a NavigationStart, the layer or the owning
chat going). Menus the web opens itself (a bubble's long press, "+", Sjabloon, Vertaal naar, a row's) do not tell, as
on production: the 6bd6f79 shell answers overlay(true) by hiding its tab bar (`WebScreen.tabBarHidden`), the web
view's bottom inset then drops from 83 to 34 on a bars pose (the Duo open upright, a plain iPhone's lists) and a
bottom-anchored chat slid under a menu placed once (release review F1). Every hosted menu, told or not, starts no
higher than `--safe-t` + 8 and keeps 8 off the side insets (the Duo's strip); one that opens upward (`side: 'above'`)
without room above or below stays as high as that allows instead of dropping over its own button (R2: "+" folded
sideways). A `/mail` page whose own descriptor sets `tabBar:
'hidden'` (a chat, a relation card, Instellingen) publishes no `workspaceTabs` (host-bridge-impl `compose`): the round-8
shell 6bd6f79 reads "hidden + mail tabs" as the mail tab bar; a page without its own tabBar (the probe) keeps the
contributed tabs (P10). Two panes in the app: the header's buttons are the native bar's, Zoek in chat keeps its own.
Release check, ERP side: the workspace foot's "Terug naar …" ends in an ellipsis (`workspace-kit.scss`); the card a
`Sheet` focuses on a touch screen draws no ring on every touch screen (`styles.scss`, `@media (pointer: coarse)`; it
was host/Duo only, so a deep link such as `/customers?klant=64` in a phone browser drew Chrome's ring round the whole
card); the sales document's facts may hyphenate (`hyphens: auto`, the page is `lang="nl"`: "584 verkoopeenheden" ran
7 px past its cell on a phone and 16 on the open Duo, now "verkoopeenhe-den" in Chrome).

**Budgets** (production, `run/web-frame/lazy-sizes.py`): nothing of mail is in the initial bundle (Initial total
996.13 kB with the merged tree; the error budget is 1,000 kB: no mail file may be imported from an initial file, and
no lazy file may import a main-only module, see web-architecture 0.1). Lazy at the merge (KiB): shell 114.8, `/mail`
page 329.7 beyond the shell (the design's cap of 200 is not met: the new chat, writing bar, outbox and list),
Relaties 117.8, Opvolgen 49.4, Offertes 46.9, Instellingen 76.9, "Nieuw bericht" 20.1, the reader chunk 33.2 kB and the
gallery 12.5 kB on first use; after the review round shell 114.9, `/mail` page 338.1, Instellingen 76.2, the reader 33.3 kB (InboxPage imports the picker's and the reader's files 0.8 s after its first render, so
their first use does not wait for the network: the same chunks, nothing initial); after web-polish (the muted greeting
and sign-off, Doorsturen in the reader) shell 114.9, `/mail` page 340.3, Instellingen 76.2, "Nieuw bericht" 20.1, the
reader 33.6 kB and the gallery 12.5 kB; after web-polish's review round (the sign-off as whole lines, more closings,
the whole bubble instead of "Lees meer", the kept name, the search hits) the `/mail` page 345.5, the others unchanged.
After the release check's fixes (B1: MailOverlay tells the host and keeps hosted menus clear of its chrome; the toasts'
side insets) the shell is 115.75 KiB, 0.75 over its cap (reported for the orchestrator's yes), the `/mail` page 345.9;
Initial total 996.17 kB (the workspace foot's ellipsis, initial CSS). After the release review's round (only host menus
tell, the tray and upward menus under the bar, the long press clamp and its wait for the slide; P48 on every touch
screen, initial CSS) the shell is 115.78 KiB (still 0.78 over its cap, for the orchestrator's yes or a cap of 116), the
`/mail` page 346.1, Relaties 117.8, the card 74.3; Initial total 996.23 kB (styles 562.56).
**The orchestrator accepts these lazy chunks over their design caps**
(2026-12-10): the `/mail` page (cap 200 KiB), the reader with the gallery (cap 25 kB together), Instellingen (cap 72
KiB) and "Nieuw bericht" (cap 18 KiB). The shell's cap is 116 KiB since the release (raised from 115 on 2026-12-10 for
B1's host code in MailOverlay; 115.78 at the release) and the initial bundle stays at about 996.2 kB (budget error 1,000):
new mail code goes in the lazy chunks. A row press reads its chat at once
(`ChatCache.prefetch`; a mouse at pointerdown, a finger after a 40 ms rest) and the chat that opens waits for that read
(`ChatCache.flying`) or shows a page read moments ago (`fresh`): one GET per open. The closure check (`run/web-frame/closure.py` on a development build): the shell holds
no composer, chat or body; no `/mail` route holds `H/ios-nav`, `H/ios-tabbar`, `H/swipe-actions` or `H/context-menu`.

**The freeze is over** (web-architecture 11.2). Gone with web-proof: every `LEGACY r9` line, `InboxChat.ownMore /
openMore / openWho`, `ChatComposer.fixed / short / resized / sent`, `ChatDrafts.dirty / holdFiles`, `MailLayout.split`,
`<html data-mail-split>`, `MailStore.tabs`, InboxBody's bubble mode (it is the reader's body only), the dead exports of
`inbox-model.ts`, `crm.scss`, `inbox-chat.scss`, `inbox-page.scss`, `chat-calm.scss`, `mail-app.scss`. Mail views use
no `H/ios-nav`, `H/ios-tabbar`, `H/swipe-actions` or `H/context-menu` any more (menus go through `MailOverlay.menu`,
sheets of mail's own through `MailOverlay.sheet`, ERP forms stay `app-sheet`).

**Traps.** A keyboard opening of a menu is decided by the last input (`MailOverlay` listens to keydown and pointerdown),
not by `:focus-visible` (a focused text field always matches it). DuoCanvas reads the screen once at start: a page that
starts as a phone or a desk never becomes duo-side (walk the Duo poses from a Duo start). `content-visibility: auto`
keeps 2,000 rows cheap; one DOM change still restyles the page because of the global `:has()` rules (72 in the ERP's
initial CSS, about 19 in mail's), 22–41 ms with 2,000 rows. Only headless Chrome and a desktop WebKit checked the
scroller and the keyboard: momentum, the real iOS keyboard, `backdrop-filter` cost on the Duo and the home-screen app's
gestures need his phone (web-architecture 12.2). The round's logs, scripts and screenshots: `work/mail-r9/run/web-*`
(per package) and `work/mail-r9/run/web-proof/` (the merged walk).

## Enrosed Mail, UX round after round 9 (2026-12-10 evening)

Emre's six points after using the live round-9 mail (plan: `work/mail-r9/run/ux/PLAN.md`; merge and checks:
`work/mail-r9/run/ux/MERGE.md`). Branch `r9ux/web` = lane web-a (composer, three lines, Claude's sheet, our own words,
the folded Duo's writer sheet) + lane web-b (pose latch, strip mode, search with files) + origin/main. The backend half
is `r9ux/be` (contract: `work/mail-r9/design/be-contract.md` section 13): capabilities `ai-options`, `files`,
`ai-search`; every new feature hides itself on a server without them.

**Budgets after the merge (production build):** Initial total 997.27 kB (hard limit 1,000 kB; origin/main 996.97);
the mail shell 115.99 KiB (cap 116, 10 bytes left: the next shell change needs a trim or a decision on the cap).
New code goes in lazy chunks: Claude's sheet, the writer sheet, the search panel, the strip rules, `data/ai-api.ts`,
`data/search-api.ts`.

**How the lanes meet.** The writer sheet (web-a) relies on web-b's latch: a folded Duo upright stays `stack` while the
keyboard shrinks the page, so the sheet never sees the left rail. With strip mode on, the sheet runs over the strip
and the strip's chat actions (`.ml-stripacts`, z 6) stay under the sheet's scrim (dimmed, not pressable) until it
closes.

### The reply field opens (point 1)

- `app-chat-composer` gets `is-open` while the text has the focus, holds text, streams, or Claude's sheet is open.
  Open: the text is at least `--mc-open-h` (touch 3 lines = 88 px, compact 2 = 66, desk 112 px). At rest and empty it
  is the 44 px row again (decision 24 holds at rest).
- Caps: touch `--mc-lines: 8`; desk 14 lines and at most 45 % of the chat pane (`--mc-pane`, written on the host by
  `read()` from the parent's clientHeight); compact 2. The field's own cap (`max-height` from `--mf-vvh`, 120 px of
  conversation) and `fold()` are unchanged.
- The text, its placeholder, ⤢ and the send hint live in `.mc__write` (the placeholder now sits at the text's top).
- Desk only (`desk() && pointer()`): ⤢ / ⤡ (`large`, class `is-large`: about 70 % of the pane, within the field's cap;
  Esc closes it first, then the reply bar, then blur) and "⌘ Enter" as a line of its own under the text while focused
  and "Enter verstuurt" is off.
- `menuFrom` and `openClaude` lend the focus (`lending`): the field does not collapse while a menu of the row is open.

### Three lines (point 2)

- Card (`card: 'rich' | 'notice'`): `.mb__card-line` is a 4-line clamp of `cardWords(item)` (notice: summary first;
  rich: `item.text` with its own line breaks, a blank line as one break, `white-space: pre-line`, ≤ 400 characters,
  no sentence cut; a shell shows its preview until the body is read, then the own text). The clamp is measured with the bubbles' clamps
  (`measure()` now also reads `.mb__card-line`); a cut card shows "Lees meer" (`.mb__card-more`). The whole card opens
  the reader as before.
- List: the row's measures live in list.scss (`--em-sz-row` also sizes Relaties' rows and the kit's `.mu-row`):
  `--ml-n: 3`; since the fix round a row follows its words (see below); compact and under 480 px
  high 1 line / 60; search hits 64 / 2; the pinned Meldingen row 60 / 1; Meldingen screen rows: subject + 2 lines of
  words. `PREVIEW_MOST` 330.

### Claude's sheet (point 3)

- `composer/claude-sheet.ts` (+ .scss): its own lazy chunk, loaded by `openClaude` with a dynamic import together with
  `GET /threads/{id}/ai/options` (capability `ai-options`) BEFORE `MailOverlay.sheet` opens it: MailOverlay places a
  popover once, by the size it has at that moment, so nothing in the sheet may grow after it opened (Andere… is a native
  `<select>` over its chip for that reason; "Mag gebruiken" shows for every task).
- Drawn through `MountBar` (`[mcMount]`/`[mcBar]`, a 10-line directive in chat-composer.ts) instead of
  NgComponentOutlet: NgComponentOutlet puts 2.5 kB into the initial bundle (@angular/common is one module there).
- Openers: the round button on an empty field (Claude's sparkle), "+" › "Claude…" (with a conversation, and an
  incoming mail or text), and the field's own sparkle `.mc__spark-in` (with text and AI; it replaced the globe and the
  globe's direct translation: Vertalen is a task now).
- Requests (new lazy file `data/ai-api.ts`, never core/api/crm-api.ts): with `ai-options` the whole choice (task,
  language, languageCode for OTHER, formal, useHistory/useErp/useNotes; REPLY sends `hint` = the text or the notes
  line, the other tasks `text`); without it exactly `{ hint }`, and Vertalen goes through the field's own
  translate-text into the mail's or the chat's language when that is known and not Dutch (else Vertalen is not offered).
- The result lands as round 9's concept (reveal, Dutch reading, "je tekst"); a Claude translation is a translation
  (`kind: 'translated'`, its Dutch goes with the send).
- Remembered per user in localStorage `enrosed.mail.claude.v1.<username>`: language (+ code), formal, the switches.
  The user comes from the bar (`claudeUser`), not from Auth in the sheet.

### Our own words (point 5)

- Replaced by the enters round (2026-12-15): our mail is drawn exactly as it left, the whole signature included
  (`closingOf`/`joinedSignOff` and the `keep` part are gone). Waiting bubble: `ThreadInput.signatureOf(entry)` = the
  chosen mailbox's signature (the client always sends signature FULL by default): mailbox from `input.mailboxId`, the
  conversation's (its mails' `mailboxId`), or the one the sender address belongs to. A send on its way is watched and
  measured for the clamp like a stored mail (`.mb.is-pending[data-k]`).
- list-model `ownWords(..., { ours: true })` keeps greeting and sign-off (only our signature block goes) for rows whose
  newest mail is ours and for a waiting send. The server's own OUT preview rule (be lane) makes old rows say the same.

### The folded Duo's writer sheet (point 6.3)

- When: on focus of the text, `!layout.hosted && state in (stack, compact) && <html data-duo>`; never on the open Duo,
  a phone, a desk or in the native app. Waits for the frame's `is-moving` push to end.
- How: the composer itself gets `is-sheet`; `composer/writer-sheet.ts` (lazy, dynamic import, drawn by MountBar) adds
  the scrim, the ground and the grabber row; writer-sheet.scss lays out the bar's own field / "+" / Send as a grid and
  keys every rule on `app-chat-composer.is-sheet:has(> app-writer-sheet)` (nothing changes before the chunk is in).
  Fixed over the visual viewport (`--mf-vvt`, `--mf-vvh`), x 0 to the page's right edge; the strip's paint
  `.safe-paint--side` steps aside and `app-mail-nav` is hidden while it is open. The field: 4 lines or the room
  (`--ws-room`: 64 px of conversation kept), grows to the room, then scrolls; the ground is solid (no extra blur).
- Closes: a pull down on the grabber row (> 72 px or a flick), a press on the dimmed conversation, Esc, the ⌄ button,
  Send (after the waiting bubble stands), and the layout leaving stack/compact (WriterSheet's effect). Closing blurs
  the text; the draft stays.
- inbox-chat hands the scroller `.ws__ground` as the bar while the sheet is open (`--mc-h` = the sheet's height).

### Bundle rule learned here

Any NEW dynamic-import entry from the inbox page whose module graph does not reach @angular/common's location module
splits that module out of the initial main chunk (+0.2 kB of import glue in the initial bundle). Both sheets inject
MailLayout (which reaches Router), for real uses (WriterSheet closes on unfold; ClaudeSheet focuses the notes line with
a pointer), and the initial total stays 996.96 kB. Check `Initial total` after adding any lazy component.

### The folded Duo: pose latch, strip mode (point 6.1, 6.2)

**The pose latch (duo-canvas.ts).** `typing` (an exported signal) is true while an `input` or `textarea` has the focus,
and for 600 ms after it lost it. `watchWindow` skips its `apply` while `typing()` holds and `innerWidth` is the width of
the last apply; a width change (a turn, a fold) always goes through, and the focusout timer schedules a fresh apply.
So the canvas (pose, compact) and the rail (`data-nav-rail`) never follow a keyboard that shrinks the layout
viewport. `compactPose` needs `width >= 540`; MailLayout's compact media query and `RAIL_LANDSCAPE_MEDIA` carry
`(min-width: 540px)`: the folded Duo upright (382) is never compact and never gets the sideways rail. MailLayout has
no freeze of its own (the shell had no bytes for it): on a Duo its inputs are the latched pose and widths.
`MailViewport` reads `typing` too: a window 80 px or more lower than at the focus, at the same width, is a keyboard
(`is-kb`). Cost: initial +302 bytes of JS.

**Strip mode (ui/mail-strip.ts).** A stylesheet chunk of its own (2.3 kB), injected once as `<style id="mail-strip">`,
imported by `MailViewport.start` on touch screens only. Every rule starts with `:root[data-side-strip]` (nav-rail.ts's
mark, from a one-sided inset of 72 or more), so nothing changes without the strip; `app-mail-app` gets no attribute of
its own. With the strip: `app-mail-nav` stands in the strip (`grid-area: auto`, absolute, top 24 for the status
area), places as a bottom-aligned column with their words and counts; `--em-sz-tab-bar: -8px` takes the tab bar's room
back in every place's foot padding; in compact the rail's foot (Instellingen, ERP) stays under the places; the ERP's
`.safe-paint--side` steps aside (it covered the strip's buttons; the mail's own fixed box paints the strip). In a chat
on one pane `.ml-stripacts` (inbox-page.html: Afgehandeld/Terugzetten, Zoek in chat with `fast`, Meer) is fixed at the
strip's top and the head's `.mt-head__tools` hide; it carries `hidden` so it never shows without these rules.
Instellingen has one quiet line `Scherm <w> × <h> · rand rechts <r>` (`· links <l>` when non-zero), kept current on
resize: Emre's screenshot tells whether his iOS gives the home-screen app the strip (memory: today it does not).

### Search with files and a Claude ask (point 4)

**Search (data/search-api.ts, list/search-panel.ts).** `MailSearchApi` (lazy, never in core/api): `files()`,
`chats()` with after/before, `ask()` (POST /ai/search; the answer is checked again: unknown kind/direction null, bad
dates dropped, after <= before, note cut at 120). `MailSearch` is provided by InboxPage (one per visit): `show`
(ALL, FILES or a kind), `direction`, `period`, Claude's `person`/`chat`/`note`, `asked` (the field Claude filled and its
words), `fileTotal`; it resets when the search is left. The list's period goes to `/chats` through
`MailSearchApi.chats` only while a period is set. `SearchPanel` is one lazy chunk (17.2 kB) mounted three times by
chat-list.html while searching (`part`: 'chips' inside the chip bar, 'top' above the chats, 'files' between the chats
and In Meldingen); only the 'files' part asks `/files` (260 ms after the words settle; 6 tiles, 40 a page for the
files-only chips). Tiles open through `InboxApi.attachment` + `saveBlob` (as the chat does), thumbs through
`MailMedia.thumb(file, 's')`. File tiles and the ask row carry `data-walk`: ChatList's walk takes `a[data-open],
[data-walk]:not(:disabled)` and Enter clicks a data-walk item. While files are found the Chats group shows 5 rows
("Alle chats" for the rest), so the files stay near. Van mij / Van hen narrow `hits` client-side by direction (also on
an old server). Capability gates: `files` (Bestanden, type chips, date chip, /files, after/before), `ai-search` plus
`aiAvailable` (sparkle, ask row).


### Fix round after the reviews (2026-12-10 night, `work/mail-r9/run/ux/RESULT.md`)

- **List rows follow their words** (list.scss): `.ml-rows:not(.is-found) > .ml-row` is `height: auto; min-height:
  var(--ml-h)` with rows `1fr name auto 1fr` and `--ml-py` 5 (desk 6). `--ml-h` is `--em-sz-row` (72) again: one line =
  72 centred, three lines = 92 touch / 88 desk; compact 60. The swipe underlay already reads `offsetHeight`.
- **Draft previews** keep 330 characters (`ChatDrafts`); list-model cuts a full one back to a word with "…" (that code
  stays out of the mail shell).
- **Claude's sheet**: a half sheet holding it opens at content height up to the top inset (`:has(app-claude-sheet)` in
  claude-sheet.scss; "Klaar" hidden for it; the open Duo's `is-tall` puts Schrijven at the foot); the foot is sticky in
  the popover too. Language chips: "Taal van klant en mail · X" when both are one; Vertalen offers no Dutch target and
  Andere… leaves Dutch out; a translation's target is not remembered as the language. "Mag gebruiken": "geen" in place
  of a greyed switch; the switches of an answer (`reply`) and of a rework (`text`: mail on, ERP and notes off) are
  remembered apart. The request sends `languageCode` for every choice that shows one (the server uses it where it
  knows none). An emptied field drops Claude's "Concept van Claude" line.
- **Writer sheet (folded Duo)**: under 300 px visible (`is-low`, from visualViewport) it is all field: no conversation
  strip, no grabber row, ⌄ beside Send. While open on a Duo without the strip inset, html/body take the sheet's ground
  colour (Safari paints the side bar in the page colour; device-only), restored on close.
- **Search**: while searching (or looking at files) the row shows the list's own narrowing first (kind, mailbox,
  the view chip, each removable); on a desk the search chips wrap; `SearchPanel` re-runs `markCut` when its chips change.
  A "Bestanden" chip in the normal row shows the newest files without words (`ChatList.browsingFiles`, `/files` with no
  q); touch shows 3 found chats before the files (desk 5). Nothing found with 3+ words: the empty list itself has
  "Vraag Claude" (the ask row steps aside); a files question with no files offers "Ook in berichten" (Alles, Claude's
  person joins the words). `/files` gets `mailboxId`/`chatKind`; `/chats` gets `direction` (server-side, client filter
  kept as fallback); a direction change reloads like a period change.
- **Pose latch** (`duo-canvas.ts` FIELD): only text inputs and textareas latch; switches, boxes and buttons do not.
- Budgets after the fix round: Initial 997.37 kB, mail shell 115.99 KiB.

### Duo round after the UX round (ux2, 2026-12-10 late, `work/mail-r9/run/ux2/WEB.md`)

Emre on the Duo's home-screen app, plus two points from the coordinator:
- **Open pose by width** (`duo-canvas.ts duoOpenPose`): 860-960 wide is 'side', 640-674 wide (300 high or more) is 'up',
  whatever the height; `data-compact-h` never with an open pose. A keyboard that shrinks the layout viewport (669 x ~600)
  no longer reads as "no open pose". That was the white screen on unfolding: the folded writer sheet stayed open over
  the whole unfolded page (stack), with the fix round's F1 lever painting html/body near-white, and the latch froze it.
- **F1 lever removed** (writer-sheet.ts): html/body keep the chat's ground. The writer sheet also closes on any width
  change and on an open pose; it opens only folded (`sheetable` needs no `data-duo-open`).
- **The open Duo upright is the stack** (`MailLayout.state`: any open pose but 'side' is 'stack'; `duo-up` stays for
  other upright touch windows 640-1023): one pane at a time, the tab bar 440 wide at most, centred.
- **Status bar translucent over the mail** (touch rules in `ui/mail-strip.ts`, a lazy `<style>`): `.safe-paint--top` is
  off outside the native host; the heads pad by the inset and run under the bar. On the open Duo sideways the body is
  the chat's ground (Safari paints the strip with it), and with a chat open the list steps back to 280 px (transition
  on the frame's columns; back on the hinge without a chat). index.html sets `black-translucent` on a Duo screen before
  the app's script (the same sizes as duo-status-bar.ts).
- **Claude on the open Duo** (touch): mode 'dialog'; claude-sheet.scss makes it one card in the middle, 600 wide, from the
  top inset to the foot; the notes field is a textarea (`roomy`, 4 lines or more, Enter writes, Shift+Enter new line).
- **Placeholder**: the empty field shows "Bericht" instead of "Antwoord: <onderwerp>" (`placeholderShown`); its label
  and the reply are unchanged.
- **Globe by the tick** (`InboxChat.globeOf`, bubble.scss `.mb__globe`): only for a mail whose words read as neither
  Dutch nor English (chat-language's guess; none when unsure); a press is `flipDutch` (translate once, then flip
  without a call); tinted when a Dutch reading exists; our own mail only with a kept Dutch reading; 44 px press area.
- **ERP line in Claude's sheet** (`AiOptions.erpShared`, backend r9ux2/be): the switch shows what it shares, 12 px at
  0.6; `[]` (no relation) hides the row; an older server keeps hasErpFacts. Defaults: answer and reworks ERP on,
  Vertalen off (its own switch set `translate`; the reworks' set is remembered as `text2`, so the old off default of
  `text` is not carried over).
- Budgets: Initial 997.37 kB (unchanged), mail shell 118,779 bytes of 118,784 (116 KiB): 5 bytes left.

### Third Duo round (ux3, 2026-12-11, `work/mail-r9/run/ux3/WEB.md`)

Emre on the folded Duo's home-screen app (Safari PWA, not the native shell), plus point D:
- **His PWA gets the strip.** On the chat list the places stand in the right-hand bar (strip mode, `ui/mail-strip.ts`), so
  the page has a one-sided inset of 84 there. In a chat the strip was app-mail-app's white padding with three bare discs
  at its top: his "witte zijbalk". Now, strip mode with a chat in front on one pane (`data-status=ground`): app-mail-app's
  own background is the chat's ground and pattern (it lies under the strip and lines up with the chat's); the strip
  (`.ml-stripacts` in inbox-page.html) holds the back ("Chats") at its top (`--ml-st-top`: 170 folded upright, where
  native controls start under the status area; 24 sideways) and the actions at its foot as labelled items like the
  places (`.ml-si`: Afgehandeld/Terugzetten, Zoeken with `fast`, Kaart, Meer). With a mail in the reader: back "Chat"
  closes it (`InboxChat.closeReader`, the reader's own ✕ with its leave), then Antwoorden, Doorsturen, Afgehandeld for a
  Meldingen mail (`InboxChat.readerActs`, `readerArchive`). The head's back and tools, the reader's ✕ and its foot's
  buttons step aside in strip mode. Without the strip (382 wide) nothing changed: theme colour and body are the chat's
  ground in a chat, as since ux2.
- **Keyboard up (point B):** the header is one line (`.mt-who__line` and the quiet line hide under `.is-kb` on touch);
  the tab bar steps aside (mail-strip.ts). The writer holds one text field: a new subject is a line (`.mc__subject--label`)
  until pressed, then the input (`subjectEditing`); iOS's ✓ ↑ ↓ bar itself cannot be hidden by a page.
- **One shape on touch (point C):** "+" at the field's leading edge, Claude's sparkle and Send at its trailing edge, all
  36 in a 44 reach, absolutely placed in the bar (composer.scss, `--mc-in`, `--mc-in-o` = the field's offset, the
  writer sheet's padding). A desk keeps its three shapes (geometry identical). The writer sheet lost its foot row: its
  head is the subject line in the chat name's place (`WriterSheetHost.subjectLine/editSubject/doneSubject`): "Re: <subject>"
  for an answer (as the server makes it), "Onderwerp" for a new mail, "Fwd: …" for a forward; pressed it is a field
  (focused in the same press: `ChangeDetectorRef.detectChanges` then focus, so iOS keeps its keyboard). The send API takes
  a subject only for a new conversation and a forward (backend `InboxService`: an answer's subject is always
  `replySubject(...)`); an answer's subject changed to another makes it a new conversation to the same people from the
  same address (`doneSubject`); while it is being changed, and after, one calm line stands under it in the sheet
  (`subjectNote`: "Nieuw onderwerp: dit wordt een nieuw gesprek"), the send is never held back.
- **Choosing chats (point D, capability `bulk`, backend r9ux3/be):** `list/chat-select.ts` (`ChatSelect`, provided by
  InboxPage), `data/bulk-api.ts` (`POST /api/inbox/chats/bulk {chatKeys ≤ 200, action TRASH|SPAM, dryRun}`, `POST
  /bulk/undo {undoToken}`, 410 = expired). Starts with a long press on a touch row (480 ms; the click and the browser's
  context menu after it are swallowed; touch rows are never text-selectable and have no iOS link menu), the avatar's ring (hover/focus) or Shift-click with a pointer, or "Selecteren"
  first in a row's menu and in the list's "…" / Toon alleen menu. While on: rows toggle (Shift = range), a ring on each
  avatar (filled with a check when chosen), the head "3 geselecteerd" with Alles/Geen and Klaar (a desk ✕, trash and
  spam discs in the head); touch has an action bar (Verwijderen, Spam, 48 high) at the list's foot, in the bottom tab bar's place (a side rail and
  the strip's places stay). A press: dryRun
  → a sheet with the counts ("37 mails van 3 chats naar de prullenbak van Gmail. Je kan dit 30 dagen terughalen in
  Gmail.") → the run → the rows leave (FLIP, `InboxPage.dropRows`, an open chat among them closes) → the undo bar
  "3 chats verwijderd · Ongedaan maken" (8 s; undo POSTs the token and reads the list again). A chat the server leaves
  alone (`OUTBOX`: a mail still on its way) is named ("1 chat niet: er vertrekt nog een mail") and stays chosen.
- Budgets: Initial 997.38 kB; the mail shell 118,413 bytes of 118,784 (origin/main c9cb00dd had 118,794, ±15 bytes of
  chunk-name noise per build): the open Duo upright's sheet, undo bar and toast rules moved from the shell's stylesheets
  to mail-strip.ts (touch only). The new code is in the /mail page's chunk and the writer sheet's.
## Laadindeling en pakbon per pallet (2026-12-10)

Emre: the pakbon must follow what is really on each pallet, marked on the pakbon screen or kept from 3D. His answers:
both pakbon forms as a choice; marking never changes price, freight or pallet count (a separate *laadindeling*, allowed in
every status, also after acceptance or payment); 3D Bewaren keeps contents and placement. Design and backend contract:
`work/laadindeling/DESIGN.md` (EnrosedProgram); the backend keeps `sales_load_record` apart from the order.
- **API** (`sales-api.ts`): `loadRecord(id)` (null on 204), `saveLoadRecord(id, units, baseSavedAt?)` (null when an empty
  list removed it; `baseSavedAt` = the savedAt the screen opened on, null when there was none; 409 "De laadindeling is
  intussen gewijzigd…"), `clearLoadRecord(id)`. Models `LoadRecordView`, `LoadUnit`, `LoadBox` (= BuilderBox's shape).
  `PackingSlipPdfOptions.layout` 'combined' | 'per-pallet' → `layout=per-pallet` only when chosen, remembered per browser
  (`enrosed.packingSlip.layout`, like the design); the editor's quick pakbon download sends it too.
- **Pure model** `load-record-model.ts`: `packingUnits(view, record)` = the server's pick (loose cartons none, else the
  record, else hand pallets, else `autoPallets` with "Pallet n"/"Kar n", the profile's type, the height rounded up),
  `orderedProducts`, `palletsOnSlip` (no credit note, no loose cartons, goods with omdozen), `recordWarnings` ("2 omdozen
  Rose staan op geen pallet", "Rose: 3 omdozen meer dan de order"), `unitLine`, `savedAtText` ("10 dec 14:20", 24 h),
  `sourceText`, `sameItems`, `relabelUnits`.
- **Pakbon instellen** (`sales-pdf-sheet.ts`, inputs `view` and `products` from sales-desk, sales-view, sales-editor):
  under Ontwerp, only where `palletsOnSlip`: **Vorm** (Eén pakbon / Per pallet een blad; "kar" words on a kar) and
  **Pallets op de pakbon** (source line, at most 8 `unitLine`s + "en nog n", record warnings in orange, buttons
  Aanduiden · In 3D · Laadindeling wissen (undo toast that PUTs the units back with baseSavedAt null)). The record is
  fetched once when the pakbon settings open; a failed fetch disables Aanduiden and In 3D. The editor and the 3D render
  inside the sheet's body (the Sheet leaves Escape/Tab to `app-order-pallets-3d` in its dialog; the editor is a nested
  sheet on the stack). The download sends per-pallet only while the section shows.
- **Aanduiden** (`load-record-editor.ts`, `app-load-record-editor`, `<app-sheet title="Aanduiden" variant="ios" wide>`:
  nested iOS sheet on the phone, 940 px dialog on the desk with cards in `auto-fill minmax(280px,1fr)`): starts from
  `packingUnits`; per pallet a card with `app-pallet-stepper` (md) per product (+ capped at the order's loose omdozen,
  0 removes the product), the move icon opens an inline row "[n] naar [Pallet 2 ▾ / Nieuwe pallet] Verplaats", "Product
  erbij" (a select of products with loose omdozen: all of them go on, the stepper takes some off), the trash on an
  empty pallet, "Pallet toevoegen"; then Producten: placed / ordered with "n los" (orange) / "n te veel" (red) / "alles".
  Bewaren is on when something changed or no record exists (keeping the automatic layout as it is). A unit whose items
  equal its origin keeps origin's boxes and height; a changed one goes with boxes and height null. Labels "Pallet n"
  follow their place. 409: the message + "Hieronder staat de nieuwste.", the newest is loaded and the sheet's summary
  follows. Annuleren/×/Escape with changes asks "Wijzigingen weggooien?".
- **3D** (`order-pallets-3d.ts`): input `record` (alias of `given`; undefined → fetched in ngOnInit, "3D laden…" until
  then). With record units it opens on `recordLoad3d` (order-pallets-3d-model.ts): boxed units exactly as kept (an
  omdoos whose product has no sizes now left out and named), list units as a listed hand pallet (orderLoad3d over a view
  whose `order.pallets` are the units, heights null so no "Gemeten"); the notice starts "Laadindeling · 10 dec 14:20".
  Edit mode (own carrier, saved non-credit order on pallets, record known): `PalletBuilder.edit` = `{ resume, dirty,
  tools, pick }`; the builder emits `edited` on every boxes change (and when a page opens) and the host keeps a
  `DraftPage[]` (label, type, boxes, `missing` = omdozen 3D cannot draw, `rev`); `buildKey` carries the page's rev and an
  `epoch`, so a page is laid again only when a box left or came (Naar…), on Zoals berekend (`resetAsked` → draft null)
  and after Bewaren. Naar… (wrapper's template in the chosen box's bar) opens a small menu "Naar Pallet n / Naar nieuwe
  pallet / Annuleren" (`.op3-layer`, z-index 195, over the builder's 190); the box goes where `tapSpot` puts one more,
  else on top in the middle (`landing`), the source page settles. Bewaren (rose button in the bar's tools, only while
  dirty; icon-only on the phone) saves every non-empty page: items counted from its boxes (+ its `missing`, then without
  boxes), heightCm = ceil(base + highest top), type = the page's own type or `palletTypeLabel`; toast "Laadindeling
  bewaard · prijs en vracht blijven", `saved` output to the host. Closing (×/Escape) with changes: own question
  Bewaren / Weggooien / Annuleren in `.op3-layer` (not `ui.confirm`: its sheet can sit under the 3D when no sheet is
  open), keys stopped with stopImmediatePropagation while the menu or question shows (the wrapper's document listener
  is registered before the deferred builder's). The other-carrier switch passes `edit` null: view only as before.
- **Builder** (`pallet-builder.ts`): only `edit` (default null), `edited`, `resetAsked` and two `ngTemplateOutlet`s (the
  host's tools and pick buttons, styled by the host: no new builder styles, still ~40 B under its 16 kB warning).
  Without `edit` every path is as before (Palletberekening's 3D laden, storeKey, Zoals berekend on `pristine`).
- Known limits: undo history is cleared when a box goes to another page (the page is laid again); a host that closes
  its 3D on reload/leave (`pallets3d.set(null)`) drops an unsaved 3D draft without asking; the planner's row 3D button
  opens on that index of the record's pages when a record exists.
- Checked: production and development builds (the six known warnings and the initial-budget warning, no new one;
  initial 993.6 kB, the error budget is 1 MB). Not yet seen live.

## Laadindeling past niet meer + de grond in 3D (2026-12-10)

Emre on ENR-2026-0043 (sales/138): "6 pallets nodig en maar 5 pallets in 3d". A laadindeling saved at 21:27 on 5
pallets (116 omdozen); the 15x30 line grew from 44 to 66 omdozen after it, so the 3D (record first) and the pakbon left
22 omdozen out. Then: "maak ook mogelijkheid om die cartonen even op de grond te slepen leuk om anders te bouwen".
- **Fits or not** (`load-record-model.ts`): `recordFits(view, units)` = the record's omdozen per product equal those of
  the order's own pallets (`plannedUnits`: hand pallets, else autoPallets; with none to compare, it stands), the same
  rule as the backend's `QuoteService.recordFits`. On a concept pallet by pallet, unless its pallets are fixed
  (`layoutFixed`, "Live bug round"). `packingUnits` uses the record only when it fits.
  `recordMismatchText` gives "116 omdozen, de order telt er 138" (or "andere omdozen dan de order").
- 3D (`order-pallets-3d.ts`): a record that does not fit is not drawn; the order's pallets are, with the notice
  "Bewaarde laadindeling (10 dec 21:27) past niet meer: 116 omdozen, de order telt er 138 · berekend getoond". Bewaren overwrites it.
- Pakbon sheet: such a record gives the one warning "Bewaarde laadindeling past niet meer bij de order (…) · de pakbon
  toont de berekende pallets"; the list shows what will print. Aanduiden starts from what prints, Bewaren is on while
  the base record is stale, and refuses ("Zet eerst elke omdoos van de order op een pallet: …") a list that does not
  carry every omdoos of the order.
- **De grond** (pallet-builder*.ts, all builders: sales 3D, Palletberekening, the other carrier): `groundLayout` puts
  omdozen set down in front of the carrier (+z, 30 cm past its spill), piles of three, rows as long as the carrier (at
  least two piles); y = -base. The scene draws a light mat with a dashed edge (`setGround`), `groundAt` says whether the
  pointer is on it (a ground box, or the mat + 20 cm; a carrier box in the way: no); `frameView` frames carrier + mat.
  The builder keeps `ground` apart from `boxes` (figures, spills, panel counts are the carrier's only); drag a box onto
  the mat (ghost on its next ground place) or "Grond" (G) to set it down, drag it back or "Terug" (G: `tapSpot`, else on
  top in the middle). Ongedaan snapshots both lists. Chip "n op de grond". Automatisch / Zoals berekend / Leeg clear
  the ground. Edit mode: `BuilderEdit.resumeGround`, `edited` emits `{ boxes, ground }`, the host's DraftPage has
  `ground` (dirty while any), Naar… takes a ground box too, the panel's "van n" counts the ground, and Bewaren refuses
  while omdozen lie on the ground ("Zet eerst de omdoos van de grond op een pallet"). Elsewhere the ground lasts while
  the page shows (Palletberekening's kept build stores the carrier only).

## AI in Verkoop en Klanten (2026-12-11, `work/invoice-ai/SPEC4-erp-ai.md` stream FE-SALES)

**Offerte uit tekst of bestand**: in Verkoop's "Nieuwe offerte" sheet (only once `ErpAiAvailability`, shared/erp-ai-availability.ts, has
had a yes from GET /api/erp-ai/status) and as "Offerte uit tekst" on the home's '+' (`/sales?nieuw=tekst`). `quote-from-text.ts` (its
own chunk through `@if` + `@defer (on immediate)`; a `when` trigger put its runtime in the initial bundle, +0.23 kB) posts the text
and/or one PDF/picture (≤ 20 MB) to `orderLines`; the review shows each line as written, the product (picker, `selectionOnly`), the
quantity in the product's sales unit and the order-step notice; `quote-from-text-model.ts` converts (CARTON × carton.piecesPerCarton,
which is in sales units; DISPLAY/PACKAGE × the display's pieces on a piece basis; PIECE ÷ them on a display basis; anything unsure is
kept and marked), matches the read customer name by words, and merges lines of one product. "Offerte maken" = `createOrder` (OFFERTE)
+ one `updateOrder` with `unitPriceEur: null` lines (klantprijzen apply), then the editor opens. **Klant-inzicht**: a folded "Inzicht"
row in the customer sheet of a stored customer; opening it loads `customer-insight.ts` (own chunk) and GET /api/sales-orders (kept
60 s); figures by `salesAnalysis` (the Analyses revenue rule): last order (issued invoice without voorschot, or an accepted quote
without invoice), rhythm over 12 months, invoiced this year vs the same days last year, open/overdue incl. btw, average days to pay,
top 3 products, open quotes. "AI-advies" sends exactly those figures (no customer name) to `explain` (screen CUSTOMER). Not yet seen live.

## Laadplan in 3D op offerte en factuur (2026-12-11)

Emre: "Wanneer ik offerte of factuur pdf doe wil ik optie om de pallet vulling ook in 3d te kunnen tonen op de pdf".
- **Option**: the PDF sheet's document settings get a group "Lading" with "Pallets in 3D" ("Karren in 3D" on a kar),
  only where the pakbon shows pallets (`palletsShown`: no credit note, no loose cartons, goods with omdozen). Off by
  default, for this download only (`SalesPdfOptions.includeLoadPlan`, never in the query).
- **Drawing** (`order-load-snapshot.ts`, loaded with `import()` on download, so three.js stays out of the sales chunk):
  the pallets of "Pallets in 3D bekijken" (`recordLoad3d` while the kept laadindeling fits, else `orderLoad3d`), each
  `settle`d, photographed with a `BuilderScene` in print mode (constructor's 4th argument: `preserveDrawingBuffer`,
  pixel ratio 1, no dashed loading height or spill band) on a hidden 960 × 960 host: `snapshot()` frames the carrier and
  its boxes from the usual corner (`frameLoad`), draws once without an animation frame and returns a JPEG on white
  (~90 kB). Photos come as blobs through `CatalogApi.photoBlob` (small rendition), the logo from `logo-ui.png`. Pallets
  with an automatic name and the same omdozen in the same places go as one picture with all their numbers (174 pallets
  of ENR-2026-0014 → 5 pictures); more than 60 different pictures throws.
- **Download**: "3D tekenen…" then "PDF maken…"; `SalesApi.quotePdfWithLoadPlan` POSTs `{loadPlan}` to
  `/api/sales-orders/{id}/pdf?<same query>`. No pallets to draw: the normal PDF with the toast "· geen pallets om in
  3D te tonen". A failure to draw reads "3D tekenen lukte niet: …"; a server refusal shows its sentence (`pdfFailure`
  reads the JSON out of the blob error body).
## Versturen met AI on a quote (2026-12-11, `work/mail-r9/run/sq/RESULT.md`)

The send sheet of a quote (desk `sales-desk.ts`, phone editor `sales-editor.ts`, phone read view `sales-view.ts`) has a
second button beside the plain send, which stays the primary: "Versturen met AI…" (desk) / "Met AI…" (phone). It shows
only for a quote that leaves as a quote (not an invoice, credit note or the web-order "Factuur" choice) and while
`QuoteSendAiStatus` (core/api/quote-send-ai-api.ts, one GET /api/quote-send-ai/status per 10 min, checked when the send
sheet opens) says yes. It closes the plain sheet and opens `app-quote-send-ai` (features/sales/quote-send-ai.ts, its own
~15 kB chunk through `@if` + `@defer (on immediate)`; the first bundle stays 997.39 kB, SalesApi untouched).
- The sheet: facts from GET `/facts` as tick boxes grouped (Aanvraag, Voorraad, Levering, Lading, Klant, Offerte; a
  group of more than 4 shows 3 and "+ N meer · aangevinkt"); hovering a fact on the desk shows the sentence Claude gets.
  Right column: language (the customer's, "· klant"), a wish field (Enter writes), "Schrijven" / "Opnieuw" (one POST
  `/message` per click, never by itself), the editable "Extra bericht" (another tick marks it "feiten gewijzigd";
  "Vorige tekst" undoes one rewrite), "Voorbeeld van de mail" (POST `/preview`, the server's own mail in an
  iframe `sandbox="allow-same-origin"`, no scripts, `pointer-events: none`, as tall as the mail). Blockers (the send's
  own refusals) show red and disable Versturen.
- Versturen ("Versturen + login" when `login-new` is ticked) emits `{extraMessage, mailLanguage, grantLogin}`; the host sends through
  `QuoteSendAiApi.send` (POST /api/sales-orders/{id}/send `{message: '', extraMessage, mailLanguage}`, with the web-order revision
  query as the plain send) behind the same guards as its plain send, then, when asked, the customer sheet's own
  `LoginRequestApi.grantLogin(customerId, null)` with the usual `linkToast` words. The plain send's body is unchanged
  (`{message}`).
- **Dutch drafts and review (2026-12-19)**. "Zelf schrijven" keeps the Dutch source separate from the editable
  customer text. It uses Mail's standalone `/api/inbox/ai/translate-text` or `/api/inbox/ai/rewrite-text` in the
  selected language, without mailbox, recipient or facts. The style buttons work on the latest customer text.
  Every generated non-Dutch version gets its own Dutch reading of that actual result. Manual edits hide the old
  reading until "Vertaling bijwerken". Each mode keeps its own draft and undo step. A changed language or Dutch
  source requires a fresh customer text before sending. Preview and send receive only the customer text and the selected
  `mailLanguage`. The latter covers the subject, greeting, delivery terms, closing and ENROSED signature. It never
  updates the customer or changes the language of the attached PDF.

- **Fill per pallet (same day)**: every picture sends `fillPct` = `fillOf(top, weight, spec.usableCm, spec.maxWeightKg)`:
  the loaded height or the weight against the carrier's limit, whichever is more (Palletberekening's "72 % vol"), 100
  from 99,5 % up. The server prints it as "99 % gevuld" beside the pallet's head; it also prints every quote/invoice PDF's
  lines in this screen's order (category → range → colour, see the backend's AI-CONTEXT).
- **A page of an older build (same day, Emre on production: "3D tekenen lukte niet: 'text/html' is not a valid
  JavaScript MIME type for module script …chunk-DWR-sBDw.js")**: two other releases came within the hour, so his open
  tab's 3D chunk was gone and Vercel answered index.html. `isStaleChunkError` now also knows WebKit's wording ("is not a
  valid JavaScript MIME type", Safari and the iOS shell), so the app's own stale-chunk reload (app.config.ts) covers
  those browsers too. The sheet loads the 3D part as soon as the option is ticked (`snapshotModule`, retried after a
  failure) and, on a stale chunk, shows "De ERP is intussen bijgewerkt" with a "Pagina herladen" button instead of a
  technical error. Checked by hiding the chunk under an open page: the notice shows on ticking, the button reloads, the
  download with 3D then works.

## 3D Bewaren maakt de eigen indeling op een concept (2026-12-11)

Emre on sales/140: "als ik bijvoorbeeld zelf net op 4 pallets heb gekregen ipv 5 in de 3d, Lading 5 pallets automatische
indeling ... moet dit ook veranderen naar 4 en ook meteen manueel ingedeeld worden".
- On a CONCEPT whose host takes a hand layout, Bewaren in 3D and in Aanduiden first emits `layout` (OrderPallet[] from
  `layoutFromUnits`: label, type, items, the 3D height clamped into base..max, source null; a page clearly above the
  document's height is refused by name), then keeps the laadindeling (boxes) as before, so 3D reopens as built. Toast
  "Eigen indeling bewaard · 4 pallets, vracht volgt". Sent/accepted documents keep the 2026-12-10 behaviour (record
  only, price and freight untouched).
- Hosts: shipping planner (`set-layout` ShippingPalletAction → editor `enqueueShipping`), editor and desk (3D and the
  pakbon sheet, `[handLayout]` = canEditShipping and not financially/report locked), the phone read view
  (`layoutable()`: concept, not archived, not the customer's web order; `saveLayout` → `updateShipping` with height and
  spill null so the server keeps the document's own).
- `recordFits` on a CONCEPT compares pallet by pallet with the order's own pallets (hand, else automatic), so a layout
  changed after it, or Automatisch again, wins ("past niet meer: andere indeling dan de order"); other statuses keep the
  totals rule. Aanduiden's completeness guard is `recordComplete` (totals). Backend `QuoteService.recordFits` the same.


## Pakbon zonder pallets + transportkosten deels crediteren (2026-12-15)

Emre: "Ik moet ook zonder pallet kunnen 1 pagina" and "Creditnota moet ook op transportkost kunnen gedeeltelijk terug geven".

- **Pakbon instellen → Vorm** has a third form, "Zonder pallets" ("karren" on a kar): `PackingSlipLayout` `'plain'`, sent as
  `layout=plain`, remembered like the others (`enrosed.packingSlip.layout`). While it is chosen "Pallets op de pakbon" is
  hidden and "Altijd zichtbaar" leaves out palletindeling. On an order without pallets a remembered `plain` is sent too
  (the server fits its list on one page); `per-pallet` still falls back to `combined` there.
- **Creditnota maken → Transportkosten** (own block, also for an invoice without product lines, never on an advance): tick,
  then the amount excl. btw, prefilled with everything left (`creditFreightLeft` = freightEur − freightCreditedEur). More than
  that is capped while typing and written back on blur. `creditRequestFrom` sends `creditFreight` + `freightEur`.
- `.cn-sheet--ios` has the side inset of the other phone sheets (its content stood against the screen's edge).

## Stock while adding sales products (2026-12-21)

- In the grouped multi-pick on quotes and invoices, every quantity row and its product preview show
  the active temporary count when present (including zero). A blank entry or the disabled switch uses
  the product's confirmed stock. An unknown count remains unknown. Arrivals are separate from stock.
- `ProductPicker` refreshes the stock fields via the shared product list when opening, moving to
  quantities and returning to the tab. `PickerStock` compares sales units and shows full outer cartons
  plus any remainder. Shortages are advisory. The picker never reserves stock or changes the guide.
- A variant photo in the search results, or the product and photo in the quantity step, opens
  `PickerDetails` above the current selection. The full product opens in a separate tab.
  Purchasing retains its own quantity inputs and does not consult the sales stock guide.

## Verkoop per omdoos invoeren + kiezen uit de tijdelijke voorraad (2026-12-15)

Emre: "Factuur / offerte invoeren ook mogelijkheid om per omdoos in te voeren. Die tijdelijke voorraad producten selecteren kan ook beter".

- **`shared/sales-quantity-entry.ts`** (`SalesQuantityEntry`, root): what the quantity boxes of a sale count, "Stuks | Omdozen",
  one choice for the lines, the picker and the temporary stock list, remembered as `enrosed.sales.quantityUnit` (purchasing
  keeps its own `enrosed.purchase.quantityUnit`). Only typing and showing change: the draft, the server, the order step and
  the prices keep sales units. `cartonUnits` is 1 when the omdoos content is unknown.
- **Lines** (`sales-editor.ts`, used by the desk): `entryByCarton()` (editable, never a credit note), `entryQuantity(line)`,
  `typeLineQuantity`. `showServerQuantities` gets the quantities in that unit: it writes the fields by hand after every
  answer, so it must never be handed plain pieces while the boxes count omdozen. Per omdoos the desk column, the series rows
  and the total count omdozen too, with "= 600 stuks" under each box.
- **Picker** (`shared/product-picker.ts`): with temporary stock on, "Tijdelijke voorraad | Alle producten" is the first choice
  and the temporary list opens first (remembered as `enrosed.sales.pickerScope`), its series unfolded, only what is left
  (> 0). No hit offers "Zoek in alle producten", for that time only. `[cartonEntry]` (sales only) puts "Stuks | Omdozen"
  above the numbers; switching to omdozen rounds the chosen numbers up to full ones.
- **Tijdelijke verkoopvoorraad** (`sales-stock-settings.ts`): per series with photo and colour, typed in pieces or omdozen.
- The sales table fits a 1070 px window again (900-1199 px: narrower figures, the product's copy wraps in its own column).

## Tijdelijke voorraad: eigen overzicht, aan/uit in Instellingen (2026-12-15)

Emre: "Ook voorraad overzicht van de tijdelijke voorraad, die tijdelijke voorraad knop moet ik wel op instellingen aan uit zetten
niet zo groot van boven als het uit staat dan hoeft het daar geen plek te nemen".

- **Instellingen › Tijdelijke voorraad** (`settings-temporary-stock.ts`, `?sectie=temporary-stock`, tab "Voorraad"): the only
  switch. It saves by itself, for every colleague (PUT `/api/sales-stock-guide` with the list as it stands); the list can be
  filled here too, also while it is off. The settings overview has a row with "Aan · 11 ingevuld" / "Uit".
- **Voorraad** (`stock-page.ts`): off, nothing about it. On, a small "Voorraad | Tijdelijk" above the list; "Tijdelijk" shows
  `temporary-stock.ts` (per series: temporary count, omdozen, ordinary stock, uitverkocht) and the header button becomes
  "Aantallen wijzigen". In the address as `?soort=tijdelijk`.
- `sales-stock-settings.ts` became **`sales-stock-sheet.ts`**: only the list to type in, opened by its host (`open()`), with the
  host's own `salesStockGuide()`. It keeps `enabled` as saved.

## Niet constant opnieuw laden: gedeelde lijsten en foto's achteraf (2026-12-15, `work/mail-snel`, stream fe-erp)

Emre: "Product fotos achteraf laden ... zodat je scherm al ziet maar fotos achteraf zo meekomen". Design in
`work/mail-snel/notes/web-cache.md` §3-5, binding choices in `notes/BESLUITEN-ERP.md` ("Web, ERP side"), result in
`notes/resultaat-fe-erp.md`.

- **`core/api/erp-lists.ts` (`ErpLists`, lazy)**: one in-memory copy per heavy list (sales-orders, purchase-orders, products,
  product-families, customers, suppliers, partner-financing, countries, categories, costs, incoming-payments, bank-statements,
  purchase-payments, bank-balances, bank-accounts, recurring-costs). `fresh(name, maxAgeMs?)` always asks the server (a request in
  flight is shared within one generation; `If-None-Match` with the copy's ETag, a 304 keeps the copy); `read(name)` gives the old
  copy at once (`stale`, only for drawing) plus the answer (`changed` vs that copy); `peek`, `keep`/`kept` (other answers kept
  only to draw a next visit). Every hand-out is a fresh `JSON.parse`: nobody shares objects. An old server without ETag still
  works: the text is compared by length + two FNV hashes. Never imported from an initial file (`sales-api.ts` is initial).
- The lazy APIs route their plain list GETs through it: `CatalogApi.products()/productFamilies()/categories()` (the old
  `request-cache.ts` and the `clearingOnWrite` proxy are gone), `SourcingApi.suppliers()/purchaseOrders()/partnerFinancings()/
  purchasePayments()`, `FinanceApi.costs()/recurringCosts()/bankBalances()`, `BankingApi.accounts()/list()`. `SalesApi` stays
  direct; its callers on the heavy screens use `lists.fresh('salesOrders' | 'customers' | 'incomingPayments' | 'countries')`.
- **Writes**: `InFlight.wrote` (signal) + `wroteUrl`, bumped by `authInterceptor` when a staff change starts and when it ends.
  Every copy is then unconfirmed and no request from before is shared or stored as confirmed. Another tab's change
  (`enrosed.workspace.changed`) and a new session do the same; logout or another user drops every copy.
- **Where an old copy may draw** (web-cache §3.4): Verkoop, Inkoop and ⌘K draw at once; their row actions that write
  (archive, delete, split, container menu) stay disabled while `loading()`/`confirming()`. Sales and purchase documents draw
  their lookups from copies when every one is there (only the document holds the first paint); a cold start still waits for
  all. Kosten & bank draws its 16 sources from copies on a second visit with `FinanceState.confirming`: the content is
  `inert`, dimmed (.55), shortcuts and the create buttons off, `loadedAt` stays null until the server answered. Editors that
  copy prices keep calling `catalog.products()`, which always asks the server.
- **Home / CashData**: cleared on logout and another user (an `epoch` drops loads from before). After a change Home fetches
  everything again with its figures dimmed (`HomeData.unconfirmed`, `.home-unconfirmed` in `home-widgets.scss`); CashData
  reloads on `ensure` after a change.
- **Photos** (`core/api/photo-cache.ts` + `auth-image.ts`): one queue for every `img[appAuthSrc]`, at most 4 at a time, only
  after the first paint and when no data read runs (or 600 ms after the last one started: `InFlight.data/dataAt/quiet`).
  On screen first, then near (600 px) or `appAuthEager`; out of reach waits and loses its turn. `appAuthFirst` (and every
  `appAuthKeepSize` or original) skips the queue: lightbox, quick look, agreement viewer, file inspector, photo sheet stage.
  Lazy is the default; `appAuthLazy` stays as a no-op. Pallet-builder images (3D textures) are `appAuthEager`. One object
  URL per photo, ref-counted, 48 MB desk / 24 MB phone, LRU; dropped on logout and per product/family/media after a change
  to it; a failed photo is asked again when shown again. A medium waits behind a small copy already held. The place gets
  `auth-img--wait` (calm `--surface-2` fill, alt text hidden) and fades in (`auth-img--in`, none with reduced motion).
- `Auth.recheckSession` also forgets the mail previews when another tab signed out.
- Initial bundle 996.71 → about 997.1 kB (limit 1 MB): only `in-flight.ts`, `auth.interceptor.ts`, `auth.ts` grew.

## Mail: Betalingen and Verkoopkansen from the server, lists kept (2026-12-15)

Base: `work/mail-snel/notes/BESLUITEN-MAIL.md`, `mail-categorieen.md` 8, `web-cache.md` 2, contract `notes/CONTRACT-MAIL.md`.
Everything new waits for the capability word `categories`; without it the old client rules over loaded chats stay.

- **Category in the address**: `?cat=betalingen|verkoopkansen|belangrijk|tica|esta|containers|overig`
  (`CATEGORY_WORDS`, `categoryOf` in `list/mail-priority.ts`). `InboxPage.chosen` is the address, `category` the one in force
  (null while searching). Turns, folds and the compact head no longer drop it. Meldingen has its own; Back 'Chats' brings the
  chats' one again.
- **Betalingen** (`billMode`): one row per bill from `GET /api/inbox/bills` (`data/bills-api.ts`, `list/bill-list.ts`
  `app-mail-bill-rows`): name and day; "Factuur <nr>" and the amount right-aligned (`money()` prints "EUR 1,234.50" as
  "€ 1.234,50", else as written); the file with its name cut before the extension, "+2"; one word (Herinnering, Op de bank
  12 dec, Geboekt). Opens `?chat=&m=` at that mail; current row = chat and mail. Afgehandeld by swipe or hover button, undo
  sends back exactly the ids the server answered. Chips: Alle and Afgehandeld (`toon=afgehandeld` = `state=done`);
  "Afgehandelde tonen" under the last row; "Ouder dan 30 dagen afhandelen" in the head menu and the host's '…'. Its first
  page is read in idle time once the list stands, so the first press is instant. Bill styles live in the component (list.scss
  is at its 24 kB budget).
- **Other categories**: `/chats?category=` (also in Meldingen with `scope=notifications`); server `tags` win in
  `categories()`; a sales `hit` makes the row open at the asking mail.
- **Figures**: `MailStore.figures` = `summary.counts.categories`, else the last ones per user in localStorage
  (`enrosed.mail.figures.<user>`, numbers only), which also lets `can('categories')` answer before the first summary.
- **Lists kept**: `data/mail-list-memory.ts` (MailApp provider, with `HiddenSenders` and `ChatCategories`): per place the rows
  or bills, pages loaded, stamp and scroll, plus the list's address words for the Chats tab. `data/chat-list-copy.ts`: the
  encrypted first page per place in IndexedDB `enrosed-mail-lists-v1` (same gate and key scheme as the excerpts; 8 records,
  3 days, 256 kB), deleted with the excerpts by `forgetMailPreviews()`. No skeleton while the copy is read; rows from a copy
  do not act until the server answered. First pages ask with `stamp` (204 = current).
- Scroll paging everywhere; "Meer laden" only after a failed page (`moreFailed`). `inbox-chat.ts` opens from the cache also
  with `m` when the kept page holds that mail.
- Not done here (other stream's file): `Auth.recheckSession` should also call `forgetMailPreviews()` (web-cache 2.6).

## Turning at one place, AI faults F3-F9, desk overview (2026-12-15, `work/mail-snel`, stream fe-duo)

Base: `notes/duo-web.md` D1-D7, `notes/ai-ontwerp.md` F3, F4, F5, F8, F9, `notes/EIGEN-BLIK.md` 1, 4, 5, 6. Proof:
`notes/duo-web-probe/defects.mjs` + `ai-faults.mjs`, before/after in both engines, report `notes/resultaat-fe-duo.md`.

- **One cause**: work done in the resize event saw the old pose marks (DuoCanvas and the rail write them a frame later and
  again at 300 ms). Now:
  - `turned` (core/platform/duo-canvas.ts, a signal) ticks after a width change once the marks stand (second frame and
    320 ms). Written by `core/platform/turn-anchor.ts` (`installTurnAnchor`, its own chunk, imported by app.ts after the
    canvas and the rail; the initial bundle is at 997.6 kB of 1 MB). A keyboard (height only) is no turn.
  - Rows marked `data-turn-anchor="<key>"` (mail chat rows and bill rows, Verkoop/Inkoop rows phone and desk, Producten
    rows and series heads) are noted while their list scrolls; after a width change the same row is put back in whatever
    scrolls it now (the window or the open Duo's pane), keeping the share of the row above in sight, at 2 frames, 150,
    320, 480 ms and on any size change of the row, until a pointer, wheel, touch or key. `data-turn-top` marks a sticky
    bar rows pass under (the mail list's chips); the scroller's padding-top counts as head. chat-list keeps its own
    anchor only for opening/closing a chat in place.
  - MailOverlay: `MailSheetOptions.pick?()` gives mode and width for the pose of the moment (Claude: the open Duo's
    600 card; the bar's details and "In het Nederlands": `sheetMode()`); on `turned` every open sheet is reshaped and
    placed again; a sheet that grows or shrinks is placed again (popover above its anchor). Placing lives in
    `ui/mail-sheet-place.ts` (`SheetPlacer`, own chunk read 1.5 s after the layer stands or with the first sheet: the
    mail shell is at its budget, +270 bytes now). The focus moves only at the first placing.
  - Menus: the focus goes back to the menu's button also when the tap gave it none (WebKit); when a turn removed or hid
    it, `focusTwin` (same chunk) focuses the visible control with the same name, the one with the same aria-haspopup first.
  - Writer sheet (folded Duo): no resize listener any more. chat-composer's effect on `layout.state()` + `turned`: a
    folded turn keeps the sheet, an unfold makes the bar inline with focus and selection kept (`unsheet()`), a fold
    while the field has the focus makes the sheet. `closeSheet()` is only his own close.
  - MailViewport: the resting height per width (a map); a width first seen while writing takes its first height, in the
    home-screen app the screen's side for that orientation (a turn with the keyboard up). In a Safari tab that case
    stays without `is-kb` (no way to know the resting height).
  - D7: `_fold-sheets.scss` compact `.overlay > .sheet { margin-bottom: 0 }` (studio.scss's desk-actions margin doubled
    the inset).
- **AI faults** (the Claude window itself is the next stream's): F3 the error scrolls the sheet to its foot
  (`claude-sheet.ts` `focus(selector, end)`) and the popover is placed again when it grows; F4 Vertalen of his own text
  sets `kind: 'translated'` with his Dutch (sent as `dutch`), the line reads "Vertaald naar Engels · je tekst"; F5
  `ComposerAside.given` = what Claude put in the field, "in het Nederlands" only while the field still says that; F8
  "Mijn tekst" has a fixed foot (sticky `.buttons`); F9 Agenda uses `app-date-field` and `app-time-field`.
- **Desk overview** (EIGEN-BLIK 1): Betalingen beside the list shows every open bill oldest first with its days open
  (Afzender, Factuur, Bedrag right-aligned and never cut, Open "N dagen"); all pages are read while it is in view, so it
  holds as many rows as the tab counts. Afgehandeld: newest first with the date. Other categories with `categories`: the
  server's rows as they are; paging by scrolling (`#deskEnd`), "Meer laden" only after a failed page.
- **"Ouder dan 30 dagen afhandelen"** (EIGEN-BLIK 6): the figure is `olderThan30` of the open bills page when the server
  sends it (`InboxPage.billOld`, CONTRACT-MAIL "Claude"); an older server: the question goes without a number, the web never counts itself.
- EIGEN-BLIK 4 and 5: logout and another user on the same page loaded his list in every run here (report);
  `forgetMailPreviews` deletes `enrosed-mail-lists-v1` too, `MailListMemory` empties on another user, and
  `Auth.recheckSession` now also forgets when another user signed in elsewhere (not only on a sign-out).

## Claude in Mail: one panel, the suggestion row, Versturen only (2026-12-15, `work/mail-snel`, stream fe-ai part 1)

Base: `notes/ai-ontwerp.md` 5.1, 5.2, 5.4-5.7, 5.10-5.12 and 6, `notes/BESLUITEN-AI.md`. Report `notes/resultaat-fe-ai.md`;
server use in CONTRACT-MAIL "Claude: fe-ai readings". Steps (5.3, 5.8, 5.9: Factuur, Offerte maken, Dossier, agenda,
search) are part 2: the ERP's proposal chip stays and stands first in the row as the step.
- **`claude/claude-desk.ts` (`ClaudeDesk`, root)**: the state, never in the window. Host = the chat on screen
  (`InboxChat.claudeHostOf(key)`, attached per key, detached on destroy) or a relation on its own page (`CrmCard`,
  `rel:<type>:<id>`). Keeps per host: view (home/result/summary), the result with its versions (Opnieuw and the
  adjustments add one; "Vorige tekst" swaps the last two), Engels|Nederlands, the summary per scope (topic per thread,
  relation) with the newest mail id ("Er is nieuwere mail."). Forgotten on another user. Choices (taal, u/je, mails,
  ERP, notities off) per user in `enrosed.mail.claude.v2.<user>`; a changed choice makes Opnieuw the filled button.
  `place()`: beside (desk-wide, desk with the narrow menu), list (desk with the wide menu, laptop), page (duo-side),
  lower (open Duo upright), sheet (phone, folded upright, duo-up, stack), side (compact). Calls: see the contract.
  Gaps = `[…]` Claude wrote that were not in his own words (`gapsIn`).
- **`claude/claude-panel.ts` + `.scss`**: draws the desk; its own lazy chunk (`@defer` in `claude-seat.ts`). Seats:
  `<app-claude-seat where="drawer|list|float">` in inbox-page (drawer = the relation card's seat: the frame's drawer opens
  for it, the card waits; list = over the list, which stays alive and hidden; float after the frame) and crm-relations
  (`[beside]="false"`). The open Duo sideways: the panel floats on the left page (above the wide writer, whose panes
  are dimmed), the list widens to the hinge and the wide writer moves to the right page without its original pane. A sheet
  carries the result's head (the sparkle there goes back to the actions); the phone's sheet is 54 % (no dim, the chat's
  foot room grows so the mail stays above it) or the whole height by the grip (dimmed); opened with the sparkle it sizes
  to its actions. Keys: Cmd/Ctrl+Enter = the filled button, Esc = run, wish, choices, info, panel; Cmd/Ctrl+J closes.
- **`claude/claude-row.ts`**: the pills (32 mouse / 36 touch, 44 press) and the sparkle. Under the newest mail of theirs
  (`InboxChat.claudeRow`): [step][Vertalen (only where the globe would ask)][Antwoord] cut to two pills. At the field's
  foot (`ChatComposer.claudePills`, when open): Antwoord on an empty field, Verbeteren + Vertalen with text.
- **Composer**: the round button is always Versturen (`go`: send | idle (dim, aria-disabled) | stop for a template);
  `useClaude()` (Gebruiken) puts the text in, the line reads "Concept van Claude", "Verbeterd" or "Vertaald naar Engels"
  with "· vorige tekst" when there was text before; the cursor goes to the first gap; Versturen with a gap still in the
  text asks (`Ui.confirm`, title only: "Er staat nog [laadreferentie] in je mail." Invullen / Toch versturen).
  `ComposerAside.kind` gained `improved`, `gaps`. Cmd/Ctrl+J in the field opens the panel.
- **Entries**: the header sparkle (desk, `A`), "Claude" in the chat's "…" and a mail's "…" (no submenu), the row, the
  field's row, Samenvatten on the relation card (fifth disc; it replaced "Briefing van Claude" in Meer).
- **Gone**: composer/claude-sheet.ts + .scss, composer/own-text-sheet.ts, CrmAiSheet, the tools line above the text, the
  sparkle in the field, "Claude…" in "+", both submenus, the summary sheet of the chat, the card's briefing sheet,
  `CLAUDE_AFTER_SEND_MS`, "in het Nederlands" popover in the field, the overlay's scrim hole for the old shortcut.
- `ChatApi.stream` is public with an AbortSignal and reads `dutch` from the done line. `CrmNoteSheet.startBody`.
- Budgets (production, not served): initial 997.70 kB (997.69 before); the mail shell's closure 146,447 -> 146,068
  bytes; the panel chunk 42 kB; claude-panel.scss warns at 17.5 of 16 kB (error at 24).

### Part 2: steps, cards, Offerte maken, agenda, search (2026-12-15, stream fe-ai part 2)
Base: ai-ontwerp 5.3, 5.8, 5.9, 8 (B4, B5/C2, B6). Merged `snel-erp` and `snel-mail` first (EIGEN-BLIK 12; `billOld` is
snel-mail's: the number only from the server's `olderThan30`).
- **`claude/mail-step.ts`**: `stepOf(mail, cue, newest)` = at most one step in the order bill, TICA, price, container.
  With `asksPrice` non-null (C2 present) the server decides bill and price; else `data/mail-suggestion.ts` (now only a
  reader: kind, label, number, amount; `reason`/`taskTitle`, `openMailTask`, `suggestedSale` gone). TICA and "Bij dossier
  bewaren" (newest mail, container papers with a PDF) stay local rules. A bill's pill shows its state
  (`billState`: Betaald, "Op de bank 12 dec", Geboekt, Afgehandeld) else "Factuur boeken". `ChatMessage.bill/asksPrice`.
- **Rows**: `InboxChat.claudeRows` (Map per mail): the newest mail of theirs gets step + pills (two at most) + sparkle;
  older mails only their step; without AI the step alone. `ClaudeRow.step` (soft accent ground, id 'step').
  `takeStep`: quote -> `/sales?nieuw=tekst&mail=<id>`; bill/tica/dossier -> `ClaudeDesk.card()` (the bill's mail with
  the PDF, a reminder without one takes the invoice's mail).
- **Cards** (`claude/claude-cards.ts`, in the panel's chunk): `ClaudeBill` (sender · day, amount, PDF(s), state, one
  filled button Boeken or Bekijken, Afgehandeld = `POST /bills/done` with `categories`; without C2 one invoice-finder
  lookup by the read number), `ClaudeDossier` (PDF, order, kind, "Bewaren bij PO-…"; never written twice), TICA =
  `MailTicaReview`. View 'card' in ClaudeDesk; `usable()` = AI or a card, so cards stand without a key (seat, drawer).
  Closing a card returns the panel to its actions.
- **B6 in the ERP**: `FinanceState` reads `?factuur=<attachmentId>` (`InboxApi.attachmentFile`: name from
  Content-Disposition, PDF check, same user) and hands it to `InvoiceReadingState` like a drop; the canonical address
  drops the id. `QuoteFromText.mail` (from `SalesList` `?nieuw=tekst&mail=<id>`): `/chat/bodies` + `/threads/{id}/chat`,
  a customer's chat fills Klant, reading starts at once. `finance/mail-invoice.ts`, `chat/chat-suggestion.ts`,
  `data/mail-erp-review.ts` and the `.mb-proposal` chip are gone.
- **Agenda** (`agenda/mail-agenda.*`): Inplannen from a mail opens the normal form and `fill()`s it (PLAN) with
  "Ingevuld door Claude"; the header sparkle ("Inplannen") gives one field "Wat wil je inplannen?" (Enter fills).
  Dagplan: one tap, BRIEF result in the sheet, foot Opnieuw / Kopiëren. "Plannen met AI", "AI-dagplan", "Voorstel
  bekijken/invullen" and the AI sentence are gone.
- **Search**: one sparkle: the field's is gone; `app-mail-search-panel part="ask"` is the last row "Zoek met Claude"
  (3+ words, `ai-search-query-only`); nothing found: the empty list's filled button "Zoek met Claude".
- Calm: the category chip is left out while Betalingen/Verkoopkansen shows it pressed; a row's tag equal to the chosen
  category is left out.
- Budgets (production, not served; JS closure of the chunk minus the initial set, before -> after): initial 997.77 kB
  (unchanged); mail shell 766,042 -> 761,402; panel 99,090 -> 163,262 (cards, TICA review, finder); agenda 148,779 ->
  150,637. claude-panel.scss 18.5 kB (warning 16, error 24).
### Part 2, review fixes (2026-12-15, stream fe-ai)
- **Held keys**: `ClaudePanel.key` and `ChatComposer.bodyKey` ignore `event.repeat`: a held Cmd/Ctrl+Enter (or Enter on
  a focused Gebruiken with "Enter verstuurt") can no longer press Gebruiken and then Versturen.
- **Own words**: `useClaude` keeps the first `restore` and the Dutch (`aside.text`, sent as `dutch`) while the field
  holds Claude's text; "vorige tekst" swaps (`ComposerAside.swapped`, line "Je tekst · nieuwste tekst"); a swapped
  field sends no `dutch` and asks about no gap. `ClaudeWriter.givenGaps()`: Claude's earlier gaps still in the field
  count as gaps on the next Verbeteren/Vertalen.
- **Which conversation**: `ClaudeDesk.act(action, opener, threadId)`; the row's Antwoord passes its mail's thread, the
  field's text is a hint only for its own subject. `elsewhere()` (result for another subject than the writer's):
  "Dit antwoord hoort bij een ander onderwerp.", Opnieuw filled and answers the writer's subject; Gebruiken hidden while
  the field holds text (`blocked()`), on an empty field it moves the writer to the answer's subject first
  (`ClaudeGiven.threadId`). Tweaks keep the result's thread.
- **Opnieuw** rereads base, notes and newest; "Wat moet erin?" is used only with an empty field and cleared once its
  answer is in (Opnieuw takes `result.notes`). `changed()` is false while the field holds one of the result's versions.
- **Options first**: `optionsFor(threadId)` (one promise per thread) is awaited before the first question; `request()`
  reads that thread's options (useErp, useNotes, MAIL/OTHER).
- **Faults**: `retry()` reruns the failed question (`lastAsk`); a failed fresh question keeps the earlier result; a
  failed wish reopens "Wat moet anders?". A relation summary also says "Er is nieuwere mail."; the stamp shows the day
  when it is not today. (i) on Relatie names what the briefing reads.
- Vertalen: the choice line shows with his text too, so a language can be chosen for a Dutch relation or a new subject.
- Inplannen reads the panel's subject (`InboxChat.topicMail`); the planned text joins with a real newline.
- `ClaudeBill`: the invoice's own mail out of the loaded page: its PDF from `GET /api/inbox/chat/files` (the bill's
  `messageId`, else a PDF named like the number); amount through `list/bill-list.ts money()`. The dossier card gets
  the same PDF.
- Agenda `fill()` keeps a title or note he typed (`given` = what the mail or Claude put there).
- Keyboard: open Duo upright with `is-kb`: the panel stands on the upper page; a phone sheet takes the visible height;
  a tapped panel field scrolls into sight. Relation card: `.crm-act` `min-width: 44px` (Samenvatten fits).
- Budgets (production, not served): initial 997.77 kB unchanged; Claude panel chunk 69.5 kB raw.

### Review fixes (2026-12-15, stream fe-erp)
- `ErpLists.gen()/current()` read `InFlight.wrote` and `Auth.workspaceSession` **untracked**: a caller inside an effect
  (the phone sales document's load) was rerun by every staff write and reloaded the whole document twice. `SalesView.load`
  also runs untracked and carries a `loadSeq`, so a late older load draws nothing.
- Phone sales document: each lookup is applied when it answers (no `Promise.all` behind the slowest). The customer sheet
  saves the whole record, so `openCustomer()` opens it only from `lists.fresh('customers')`, never from the drawn copy.
- `ErpLists.ask`: a refused preflight (status 0) with `If-None-Match` sent (an older server after a rollback) forgets the
  tag and asks once more plainly. Error bodies (fetched as text) are parsed back to JSON so `messageOf` shows the sentence.
- Kosten & bank draws only the 16 main sources from copies; containers and the Kaslijn sources stay empty until their own
  answer, as before the shared lists (no old Nog te betalen or Kaslijn at full strength).
- Photo cache: keyed on `Auth.identity` (moves at every sign-in/out, partners included; `workspaceSession` is null for
  partners) with an epoch, so a photo still loading at logout is never stored. `/api/media-assets/{id}/…` keeps one URL
  across versions: such photos are kept only while shown, and a write to `media-assets/{id}` drops them.
- Verkoop: row actions use `rowsLocked` (loading or the last refresh not confirmed), so a refused refresh keeps them off.



- Review fixes (2026-12-15): a quiet bill refresh keeps rows past the first hundred by position (`takeBills`), never by
  `sentAt`; "Ouder dan 30 dagen" uses the server's `olderThan30` (`billOld`), no own count; an empty `/bills/done` answer
  changes nothing on screen; chat rows from the copy do not act (swipe, menu, hover, E, selection); Betalingen with `?box=`
  is chat rows (`/bills` has no mailbox).

### "Eerder bericht" without "onbekend" (2026-12-15)
`earlierCaption` (chat/thread-model.ts) leaves out what the mail does not say: "Eerder bericht", never "· onbekend". The cause was
on the server (MailChain VERSION 8: Dutch Gmail's attribution line has no colon).

## One agenda for ERP and Mail: the shared engine (2026-12-15, `work/mail-snel`, CONTRACT-AGENDA.md)

- `features/dashboard/agenda-engine.ts` is the ERP home's agenda as one pure function of plain data (`computeAgenda`, `agendaModelOf`): the same steps as `HomeData.agenda()` (purchasePlannerMilestones, cashForecastInput + buildCashForecast with cashOptionsOf(DEFAULT_CASH_LOCATION), cashHeadline, vatOf, agendaInputOf, agendaModel). No Angular, no DOM, no storage (no Kasprognose "Niet deze" list).
- `npm run agenda-engine` bundles it with esbuild to one IIFE, `dist-engine/agenda-engine.js` (git-ignored; the iOS repo commits its copy with the web commit it came from). JavaScriptCore finds `globalThis.EnrosedAgenda`: `statementsFrom(json)`, `scheduleIds(json)`, `compute(json)` (contract §4). Every `data` field is optional: missing = not loaded or failed, with HomeData's warnings (bank missing -> invoices and recurring costs on their due day; a missing forecast source -> partial -> the same fallback).
- `AgendaInput.mail`: open mail follow-ups become 'taak' entries, key `mail:<id>`, plannerId null, sub "Mail opvolgen", late before today, link `/mail/<threadId>` else `/mail/opvolgen`; a task with an hour keeps it in `atTime` (tasks stay in the rest of today whatever their hour). They never count in `openTaskCount`, Te doen or pins.
- `AgendaModel.moneySource` hands the input's source through. `statementsFromOf` moved to `analyses/cash-statements-from.ts` (pure), re-exported from cash-sources.ts.
- In sync (contract §5): HomeData loads the mail follow-ups quietly with the planner (`loadMailTasks`, a plain GET; 403/404 = no mailbox, not asked again this session; a failure keeps the last list, never an error on the home). `keepAgendaFresh()` in an agenda surface's constructor (desk agenda card, phone home strip, Agenda page, Mail agenda) joins one 30 s timer (`HomeData.watchAgenda`) that re-reads the planner and the follow-ups, also on focus and when the page comes back; it skips while any `app-sheet` is open.
- Mail agenda (`inbox/agenda`) reads `enterHome().agenda()`: the ERP's entries, order, markers (afspraak, taak, container, geld from EUR 5,000; late task orange; krap underline) and muted/late rules, in Mail's own layout. Existing ERP points open the ERP's own sheets (`<app-planner-cards section="none">`: notes, sub-tasks, attachments, delete); follow-ups keep their Mail sheet; containers and money open their ERP link. The Mail form stays for new points (and Claude's Inplannen). Dagplan sends only appointments, tasks and follow-ups (`isPlanned`), never money.
- Deleting a planner point now asks first (planner-cards `removeItem` -> Ui.confirm).
- `dashboard/month-picker.ts` (`app-month-picker`): one year/month picker under the month title on the ERP desk month, the ERP phone Agenda page and the Mail agenda. A year goes there at once (same month and day, 29 Feb -> 28 Feb) and stays open; a month or Vandaag goes there and closes; arrows move over months, PageUp/PageDown change the year, Escape closes; 44 px targets on touch; colours from `--mp-*` (Mail sets its own). On the Mail phone the week/whole-month toggle moved to a bar under the dates.

## Omdoosbarcodes en omdoosetiketten (2026-12-17)

- **EAN-codes › Omdozen** (`barcode-pool-page.ts`) still assigns free barcodes with "Barcodes toekennen" (demo pieces aside).
- The supplier groups there, product pages (desk, phone, Duo) and **Inkooporder exporteren › Delen met leverancier**
  use the same three downloads in `shared/carton-labels.ts`. SHEET gives two A4 pages per product. The first
  shows the logo and label on the front and the black sketch on both short sides in 3D. The second has the separate sketch,
  photo when available and actual-size label. LABEL remains a PDF for the 100 × 80 mm label printer.
- **Losse bestanden (ZIP)** requests `format=ZIP` on the same product and purchase endpoints. The archive includes
  the 3D preview, sketch, label and available product photo. A PDF from an older server is never saved as a ZIP.
  `readableFailure` still recovers error details from refused downloads.
- **Leveranciersorder** in `purchase-pdf-sheet.ts` serves the desk and both phone views. For v2 the server
  automatically includes the label and available carton artwork in the agreements per product with a valid
  carton EAN-13. This uses the existing SUPPLIER portrait preset. Only Klassiek sends `design=v1`.
  The internal PDF switches and the separate inspection and carton downloads remain independent.

### Reopening a shipped invoice (2026-12-17)

sales-reopen allows an ordinary shipped invoice back into the editor. Its
shipment stays visible in the journey. The phone opens the editor on success.
Transport joins the explicit save on this draft. saveWithShipmentCheck asks
about the server's rounded stock differences and retries the same draft once
with its confirmation. Cancelling leaves the local edits on screen.

## Inspectiedossier (2026-12-17)

The purchase PDF sheet sends three independent switches, all on by default.
Product photos appear in the manifest and per line. Supplier notes and their
evidence remain separate from `includeCartonSheets`, which adds the English
carton artwork and actual-size labels even for lines without a manual agreement.

## Mail · Meldingen and Afgehandeld (2026-12-19)

Meldingen offers Alle, Ongelezen and Afgehandeld in the list and the compact menu. Its category button
is in the header. Internal notices and an explicit empty tag list suppress all local classification.
The list and the open chat return the archive response's `undoToken` even for an empty list of states.
The delayed read is bound to the same action. Terugzetten is a separate manual action. A notification
keeps its own subject and archive state when the detail for its address returns the people row.

## Staff company checks (2026-12-19)

Login-aanvragen and Contactaanvragen show the optional researchHint on each
open row. The same CompanyResearchCard is expanded in request details and
collapsed in a draft website sale (desk, detail and editor). It reads the saved
buyer and stays out of an unsaved buyer switch. Password resets and spam do
not trigger a lookup. The server selects the original application, never the
later submissions or a customer selected for approval.

POST /api/company-research/{LOGIN|CONTACT|SALE}/{id} reuses the work prepared
on receipt. The optional refresh=true is an explicit new check. GET polls the
same staff-only URL while the report is being prepared. This POST changes no
business records, so auth.interceptor does not invalidate workspace tabs or
directory reads for it. No report is saved on the device or sent to the
customer. A website source must be opened with no referrer. The VIES flag is
only for intra-EU validation. Nothing here changes VAT treatment, approval,
quotes, stock, prices, mail or contacts.

## Customer document mail in chats (2026-12-19)

The sales Mail row opens the customer's chat directly. Individual messages use their own /mail?m= link so
an internal team notification never becomes a reply addressed to the customer. Customer mail precedes
internal notices. A send already represented by a message with the same erpDocumentId and corresponding
timestamp is shown once. A recoverableId from the server offers a staff action to fetch an older original
and reload the dossier without sending. In the chat, website requests remain visible beside their sent quote.

## Mail app signatures (2026-12-19)

The backend signs new mail and replies from ENROSED senders at send time. An optional `mailLanguage`
on both outbox and direct chat requests describes only the outgoing words. An unchanged Claude draft
can supply it even for a short answer. Edited text is assessed again and uncertainty falls back to the
server. A pending message hides the old mailbox signature until the signed mail arrives. See
`tools/mail-signature.test.mjs`.

## Inzicht in Klanten (2026-12-19)

The visible customer inspector and edit sheet share CustomerInsightStore per
signed-in staff session. Each dossier starts its own lightweight read at mount.
Opening the section never waits for the full sales list or the AI. A visible
saved result stays during a background financial refresh. The capped memory
cache is session-scoped, no customer insight is written to browser storage.
Vernieuwen reads current figures. AI-advies maken / Nieuw AI-advies is an
explicit request for a durable answer on the ERP. Eerdere adviezen shows each
one with its original figures. A historical company check is an input to
CompanyResearchCard in CUSTOMER mode and never starts another company lookup.
See the backend's saved customer insight contract. This supersedes ordersOnce,
the browser-side sales calculation and the one-off explain call on this card.

## Pallet scanning (2026-12-19)

Open a saved sales order, its Levering section or the packing slip settings to start `PalletScanPanel`.
The entry loads the scanner lazily. The browser decodes the centre of the video locally, with the native
detector when it supports both formats or the bundled ZXing reader. Camera access ends on pause, leaving
the page or switching to Code. A keyboard scanner ends each code with Enter.

The backend supplies the exact packing-slip units and is authoritative for every confirmation. One presentation
of a label gives one scan. Identical cartons use the same GTIN, so allow a clear frame interval in between.
Ambiguous labels, an unexpected unit and extra cartons never update a local total. A lost response is retried
using the same request ID. The last selected unit is only resumed for the same operator, plan and round.
See `tools/pallet-scan.test.mjs` for executable label and carton examples.

Volgens plan uses the effective packing slip. Zelf vullen preserves the counted cartons and lets staff add
pallets or load any remaining order carton onto the selected pallet. A change of mode applies to the whole
order. In free mode `activeUnit` combines physical placements with the order-wide remainder, part-filled
boxes and revision. Hier geladen filters to the selected pallet. A completed order offers the packing slip
for this exact scan revision. Downloading it leaves the original pallet arrangement intact.

### Los scannen and Scansessies

The sales list offers a standalone counter and a saved session list. A client UUID identifies the first
start and every accepted action on `/api/sales-orders/pick-sessions/{id}` is saved immediately. The same
camera and panel handle both workflows. Standalone totals have no target. Order koppelen explicitly
creates a new concept for a customer or fills a selected empty concept, then provides a link to the
confirmed order. The order number and original tally remain in Gekoppeld. Counting alone does not
invalidate the shared ERP lists or photos. The ORDER command refreshes them as an ordinary sales write.

## Customer company checks (2026-12-21)

Klanten has a direct Bedrijfscheck on every row and a separate card near the top of the selected customer
and edit form. Search accepts formatted VAT numbers. GET loads a saved snapshot, even for an old customer
without a website request. An explicit action starts or refreshes the check. Website intake still starts
its own checks. The research panel is independent of Inzicht and works with zero sales documents.
The current report alone offers field-level differences and an explicit handoff to the customer form.
A new or changed identity can check a draft VAT number before saving. Overnemen only patches the draft.
Opslaan retains the existing edit workflow. Older reports are read-only. No checks go into browser storage.
On a pending login request the Nieuwe klant aanmaken form supports optional street, postal code and town.
Overnemen can fill the selected differences when the draft still matches the original application. Changing
that identity offers the number-only preview instead. No action on a proposal can grant access or send mail.

## Saved reports and field provenance (2026-12-21)

Klanten reads a single staff-only status index. Only an active investigation schedules another status read.
Opening a dossier reads its latest saved report and offers an explicit update for an older version.
A confirmed correction can reuse its report. Vorige controles shows up to three prior reports for that
identity. The report distinguishes per-field sources, missing turnover, retained facts with original dates
and optional AI interpretation. Neither a trade-name-only result nor a model recollection is VAT evidence.

## Live bug round (2026-12-22)

Two rounds of bug hunting on the production app, about 170 files, no redesign.
What a later change has to keep:

**Numbers and money**
- `shared/number-text.ts` is installed from `main.ts` and reads what is typed or
  pasted in every `input type="number"`: "12,5" stays 12,5 in any interface
  language. Counts of pieces (credit note, receipt, damage, container lines,
  product picker, year count, pallets) are text fields read by `parseCount`
  (`products/stock-booking.ts`): "1.200" is 1200; the typed text stays, what is
  no whole count is said, blocks the button and never becomes 0. Prices, costs
  and rates of a container are still number fields.
- `formatMoney` writes an amount below zero in Dutch as "− € 221,00" (Intl gives
  "€ -221,00"). Screens that print their own sign pass a positive amount.
- A tier or order discount shows one decimal (2,5 % read "3 %").
- Quantities of free lines keep their decimals (pipe `quantity`), product lines
  are whole.

**A save never writes back what somebody else changed meanwhile**
- Whoever sends a whole record reads it again first and puts only what was typed
  on it: the customer sheet (Klanten and the sales document), Klaar / Morgen /
  undo on Home and Planning, a supplier row of a product (`takeNewerRow`), a
  container that is ONDERWEG or ONTVANGEN (`onTopOfStored`, also for the payment
  plan; a report adds to the line as just read, `reportedLine`, and its sheet is
  `inert` until the answer). A container
  save also keeps what was typed while it ran (`preservePurchaseDraft`). When it
  was received meanwhile the old status goes out on purpose: the server refuses.
- A refused save keeps the text on screen: temporary-stock sheet (merges, never
  saves by itself), appointment sheet, supplier row, quote from text (the second
  call alone is repeated with "Lijnen toevoegen (n)"), partner portal.
- Leaving asks when typed text would be lost: beginwaarden of the yearly closing
  (`openingDraft` lives in the page), counted numbers of the year count that are
  not bewaard yet, "Facturen lezen" with rows that are not booked, "Laatste
  versie laden" of a translation. The customer page closes a sheet only when
  nothing is left to send.
- A failed read is never shown as an empty list or a zero: stock and movements
  of a product (`retryStock`), customers in the partner panel, documents of a
  container, TICA in the forecast, Landen & vracht, Voorraadlocaties.

**Sales**
- A concept invoice has no number: test `invoicedAsId`, never `invoicedAs`.
  `statusOf` reads "Factuur in concept", links say "Conceptfactuur"
  (`shared/sales-number.ts`).
- `layoutFixed` / `recordFits` (`sales/load-record-model.ts`) are the twin of
  the server's `SalesOrderService.layoutFixed`: a concept whose pallets nobody
  can change (half of a split, a quote with its invoice, agreed payments, a
  settlement, report-backed, paid, shipped, signed) compares a laadindeling with
  the totals per product; every other concept pallet by pallet. Release backend
  first or together.
- Price 0 or an emptied price shows the charged price once the field is left.
  The hidden Geldig tot of an invoice or credit note follows the document date.
  Own payment terms open with their text field.
- Advances count minus their issued credit notes; each percentage advance gives
  half a cent of slack; without a number: "Reik eerst de conceptvoorschotfactuur
  uit of verwijder ze."
- "Aangevuld" stays on a sent quote through later freight changes. The cancel
  switch starts on only for a website order, an unanswered website request or a
  quote the customer received (`customerHasQuote`).
- Quote from text: cut at 20.000 characters with a line break counted as two, as
  the server counts; a note says when a text was cut or 80 lines came back; a
  forward with fewer than 40 characters of its own is read with the mail it
  carries; exactly one PDF or picture of a mail goes along.
- `.hero-facts` columns have no `min-width: 0` on purpose. "waarvan …" rows do
  not count in Afronding.

**Purchasing**
- A changed or deleted duty rate recalculates every container on the server,
  also ordered and received ones: Douane reads the containers first and asks
  with their names.
- A suggested payment follows the Munt at the order rate, to the nearest cent
  (`suggestionIn`: rounding up would come back a cent above the term); a typed
  amount stays. An unreadable "Afgeschreven in euro" holds the save.
- A price basis or currency chosen before there are lines waits in the editor
  (`chosenBasis`, `chosenCurrency`), is not stored, and goes with Annuleren.
- A new supplier invoice starts in the supplier's currency. "Afspraak wijzigen"
  of a partner container starts from the container's own agreement. Euro fields
  of a melding read "45,-" and "45 euro".

**Money**
- VAT return: a received credit note lowers 81–83 as before, and its base also
  stands in 84 or 85 and the VAT that had been deducted in 63 (whether both: a
  question for the accountant). Rapportage counts every list as `expenseOf`; the
  totals of Inkoop & kosten are the sum of the rows. A VAT credit counts in the
  forecast until that quarter is booked on the bank; the VAT of a late quote
  falls on today.
- Payment terms with parts over "/" that add up to 100 are split ("50% voorschot
  / 50% bij levering"); an issued advance, less its issued credit notes, is
  already off the amount (`advanceBilled`).
- `FinanceState.resumeBacklog` returns the past days the server would book when
  a vaste kost is saved: the form asks first. Hervatten on an ended one opens
  the form.
- A bill is late by its own "Vervalt op" (`costLateDays`), on Home too. Home's
  Kas card "Te betalen" is open costs, container terms due now and 30 days of
  fixed costs; container terms only expected within 30 days are not in it. A new
  credit note gets no transaction offer. A day or month outside this year
  carries its year (`yearMark`, `dayName`).
- `cash-forecast.ts` and `cash-forecast-input.ts` are bundled into the iPhone's
  agenda engine: rebuild that after a change (`npm run agenda-engine`).

**Products and stock**
- A new product has its start state at once; the lists that load later only fill
  supplier and currency (`patchSaved` keeps a server answer out of "Niet
  opgeslagen"). In a series Categorie shows the series' category: the PUT sends
  `categoryId: null` unless it was changed (a category that is sent moves the
  whole series).
- Two levels of one product never get the same free EAN. A location below zero
  takes its value off the total. A location that still holds stock cannot be
  made inactive.
- Phone Voorraad with a location chosen: euros are that location's, what lies
  there comes first, and the order stands still while counting.
- Catalogue: the introduction belongs to the recipient and to the tab; a full
  range stays full when products are added; products left out for a missing text
  come back with another language.
- Teksten: a saved text keeps its place; Highlights and Tags keep what is typed
  while it means the same list. A category's missing translation links to
  `/website/categories`, whose back control follows `returnTo`.
- `linkLabel` (`files/`) is the one label of a file link.

**Mail, Planning, Logboek**
- The forward line is part of the chat's draft; undo of a send lands in its own
  chat (`OutboxDraft.bar`). Opening a chat reads all its unread mail in before
  the "nieuw" line is placed.
- `splitClosing` (`inbox/data/mail-closing.ts`) folds a signature only when an
  address stands in it. Under its last telephone, address or site every line
  shows unless it reads as a disclaimer or publicity: an order or remark that a
  customer types under the own signature must never stay folded away; a slogan
  that shows is harmless.
- An address in Login-aanvragen, Contactaanvragen, Klanten and Leveranciers opens
  the ERP's own Mail: `/mail?nieuw=1&aan=…&onderwerp=…`.
- "Kosten & bank" in Logboek asks each finance kind by itself (`financePage`),
  because they stand between every sent mail under OTHER.
- "Alleen ik" asks when that mailbox sends the quotes and invoices.

**Phone**
- Text links keep their size and answer around their words up to 44 px high,
  more below than above (`styles.scss`, pointer: coarse): of two links under
  each other the lower one lies on top. Never sideways: that could make a box
  scroll.
- Three amounts beside each other: `ios-figures--fit` (columns as wide as their
  amounts), `ios-figures--3` is for counts.

## Company dashboard (2026-12-21)

The row and the customer preview open the same wide report. The edited customer keeps its existing draft
identity guards. Overzicht, Cijfers, Gegevens and Bronnen work on narrow screens and on desktop.
The annual graph uses original EUR account values only. Changing a metric or year never starts research.
The Bij ENROSED panel reuses CustomerInsightStore. Its ERP figures and order details are never inputs to
the external company check. Only staff can see public reports and internal figures.

## Website login clipboard action (2026-12-21)

Staff can copy from the customer form, grant a new login and copy, or approve and copy from Login-aanvragen.
The action always asks for confirmation. It has a dedicated endpoint and never falls back to the mail action.
ClipboardItem receives the data promise during the gesture to support WebKit. When the browser blocks it,
offer direct selection of the same short-lived link just within that sheet. Do not retain response bodies
or include URLs in logs, notifications, analytics, local storage, the customer object or navigation.

## New customers and online presence (2026-12-21)

A new customer starts with company, VAT and country. On an explicit AI lookup, prefill only empty fields from
the current verified result. An edited identity invalidates worker replies. Keep user edits on undo. A duplicate
VAT warning in the customer register links to /customers?bedrijfscheck={id}. The existing free VIES action
remains available separately. No form patch persists until Save. A mismatch requires a separate checkbox and
only offers address components. A prior or expired proposal cannot be adopted. Existing invitation approvals
have the same manual check with no implicit grant. Online presence uses actual provider links and explicitly
labelled manual searches. Supplemental sources are scoped to one saved customer and never shown as historic
evidence. The customer form and check use theme-aware text in desktop and compact views.

If the VAT holder name differs and a staff reference states a second full office for this same
number, show both sources in the customer form. Switching address clears confirmation. The selection
can change only street, postcode and town. No reference can change legal identity or VAT status.

## International company profiles (2026-12-21)

The Handel en advies action opens an explicit Handel tab for reports with trade findings or an opening
question. The detail panel pairs source-linked operating information with a distinct AI assessment and
an optional copyable question in the local language plus its Dutch translation. No messages are sent.
The registration panel handles multiple establishments and UK filings. A Companies House number
does not confirm VAT. Charts require like currencies. Average staff counts are distinct from VTE.
Opening a dossier never starts paid enrichment. The Uitbreiden met AI action upgrades older reports.

## A receipt in another currency (2027-01-01)

- `cost-currency.ts` has the choices of Munt and `ecbRate` (Frankfurter, only currency and day are sent). Factuur boeken shows
  "Bedrag op de bon", Munt and "Koers" only in another currency; in euro Munt is the small select beside "Totaal".
- **One source**: `own` is still the euro the invoice, the bank or his hand gave. Without one, `rated` gives it from `cTyped` and
  `rateBase` (his rate, else the one on the receipt near the ECB's, else the ECB's); `base = rated ?? own` is what role and
  money read. Never write `rated` into `own`: another amount, rate or date has to move it.
- **Who wins**: a linked transaction, then a typed euro, then the rate. In the first two cases the rate shown is the quotient
  (`rateFollows`) and is sent as null; the server works it out.
- A container invoice keeps its own rule: only EUR, USD and CNY (`cCurrency`), its euro from "In euro" or the order's rate.
