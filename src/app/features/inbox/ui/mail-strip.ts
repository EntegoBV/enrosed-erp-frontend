/**
 * Strip mode (2026-12-10, Emre on the folded iPhone Duo: "rechts niks; gebruik die verticale bar"). When the page sees
 * the Duo's 84 pt strip as a safe-area inset, nav-rail.ts marks <html data-side-strip="right|left">. The mail then uses
 * the strip as the native Duo apps do, instead of padding it empty:
 * - at a place's root the places (Chats, Relaties, Opvolgen, Offertes, their counts) stand as a column in the strip,
 *   bottom-aligned; the bottom tab bar (or compact's left rail) goes, so the list gains its room (the tab bar's token
 *   is taken back, which every place's foot padding reads);
 * - in a chat on one pane the chat's actions (Afgehandeld, Zoeken, Meer) stand at the strip's top (inbox-page.html
 *   `.ml-stripacts`; the head's own tools step aside); back stays top-left in the head;
 * - the strip's top 24 pt is the status area: nothing stands there;
 * - the ERP's solid paint in the strip (styles/nav-rail.scss .safe-paint--side, which iOS reads for the status bar's
 *   colour) steps aside: the mail's own fixed box paints the strip now, and the paint would cover its buttons.
 * Today's WebKit keeps a home-screen web app out of the strip (memory: iphone-duo-viewports), so this only runs where
 * the page is given it (a later iOS; the native host has native bars there and no web nav). The rules are a stylesheet
 * of their own, read on touch screens only (MailViewport.start imports this file), so the mail shell carries none of it.
 *
 * ux2 (2026-12-10, Emre on the Duo's home-screen app) adds the touch rules of that round here, for the same reason:
 * - the status bar is translucent over the mail: the ERP's solid status paint (.safe-paint--top, a white or beige band
 *   as deep as the top inset) is off outside the native host, so the chat's glass head and the list's own head, which
 *   pad by the inset, run under the bar edge to edge, as iOS apps do;
 * - open landscape puts ERP below the system cluster and the active reader's controls at the foot of the same rail.
 * - the open Duo upright is the stack (one pane); its tab bar keeps a phone's width, centred (440 at most).
 *
 * ux3 (2026-12-11, Emre on the folded Duo's home-screen app, which DOES give the page the strip as an inset: "in een chat
 * en in een mail zie ik nog die witte zijbalk; maak die transparant en zet de terugknop en de menu-items daar"):
 * - with a chat in front on one pane the strip is the chat's ground with its pattern (app-mail-app's own background,
 *   which lies under the strip; the pattern lines up with the chat's), not the box's white;
 * - the strip holds the chat's back at its top (below the status area: 170 folded upright, where native controls start,
 *   24 sideways) and its actions at its foot, as labelled items like the list's places (.ml-si: Afgehandeld, Zoeken,
 *   Kaart, Meer); with a mail open in the reader: back closes the mail, then Antwoorden, Doorsturen (Afgehandeld for a
 *   Meldingen mail). The head's own back and tools, the reader's ✕ and its foot's buttons step aside;
 * - while a touch keyboard is up the tab bar steps aside (point B);
 * - the open Duo upright's sheet, undo bar and toast places moved here from the shell's stylesheets (they are touch only
 *   and the shell had no bytes left).
 *
 * ux4 (2026-12-11, Emre's two folded screenshots: "die blur mag gewoon doorlopen tot naar rechts"):
 * - the chat head's glass runs on under the strip to the page's edge: a band in the strip (.ml-stripacts::before) with the
 *   head's fill, blur, edge and height (+ the quiet line's 44 while it shows; not while the reader sheet is open); the
 *   list's collapsed head the same (app-mail-nav::before). The strip's items stay on top of it;
 * - --ml-st-top is 170 on any page 540 wide or less: a keyboard that shrinks the layout viewport (466 x 378) turned the
 *   folded upright pose "landscape" and put the strip's items at 24, into the status time and the wifi;
 * - the strip's column follows the visible part (--mf-vvt, --mf-vvh) like the box; while a keyboard is up only the back
 *   stays (the foot's items go), and while the writer sheet is open nothing stands in it (the sheet's scrim covers it).
 *
 * ux5 (2026-12-11, Emre: "kan de bovenbalk niet naast de klok komen bij status bar verticaal? zodat je nog meer ruimte
 * krijgt"): the open Duo upright in the home-screen app (standalone, black-translucent bar, a top inset) puts the mail's
 * top bars IN the status bar's row instead of under it: they start at y 0, their content keeps the clock's zone at the
 * left (--ml-sb-l) and the status icons' zone at the right (--ml-sb-r) clear, so each screen gains the top inset. The
 * two reserves are a guess at iOS 27's status bar on the inner display (clock ~90, icons ~110); tune them on his Duo.
 * <html data-sb-row> says it applies: "wide" when the middle part holds the chat's bar (back, name, three buttons),
 * "lists" when it holds only the lists' and settings' bars (the chat keeps its bar under the status row); never in a
 * browser tab (not standalone), in the native app (its bars are native) or on a desk (no Duo pose). Sheets (the
 * reader, the half sheets) are not bars: they keep their place under the status bar.
 */
const RULES = `
:root[data-duo] body:has(app-mail-app:not([data-hosted])) .safe-paint--top{display:none}
body:has(app-mail-app[data-layout=duo-side]){background:var(--bg)}
app-mail-app[data-layout=duo-side] {
  --em-c-rail:transparent;
  background:var(--em-c-ground) var(--em-wallpaper) 0 0/var(--em-wallpaper-size);
}
app-mail-app[data-layout=duo-side] .mn {background:transparent;border:0}
app-mail-app[data-layout=duo-side] .ml-head__row:not(.ml-head__row--search) {gap:5px;padding-inline:8px}
app-mail-app[data-layout=duo-side] .ml-head__row .mu-disc {flex:none;min-width:44px;min-height:44px}
app-mail-app[data-layout=duo-side] .ml-head__row .mu-disc .mi {width:24px;height:24px}
app-mail-app[data-layout=duo-side] .ml-head__row .mu-disc:first-child {margin:0}
app-mail-app[data-layout=duo-side] .ml-head__row .ml-head__mid {min-width:0}
app-mail-app[data-layout=duo-up] .mx-sheet[data-mode=half]{max-height:45%}
app-mail-app[data-layout=duo-up] .mx-sheet[data-mode=half].is-tall{max-height:none;top:calc(var(--safe-t,0px) + 8px)}
app-mail-app[data-layout=duo-up] app-mail-undo{bottom:calc(max(8px,var(--safe-b,0px) - 12px) + var(--em-sz-tab-bar) + 8px)}
body:has(app-mail-app[data-layout=duo-up]) app-ui-host .toasts{width:264px;bottom:calc(env(safe-area-inset-bottom,0px) + 76px)}
app-mail-app.is-kb:not([data-hosted])[data-nav=tabs] app-mail-nav{visibility:hidden}
:root[data-duo-open=up] app-mail-app[data-nav=tabs] app-mail-nav{left:max(16px,50% - 220px);right:max(16px,50% - 220px)}
/* Classic uses bottom tabs. The frame clips to the safe content column,
   so continue its glass on the full-width shell, without a second rail. */
:root[data-duo-classic] app-mail-app[data-status=ground] {
  background:var(--em-c-ground) var(--em-wallpaper) 0 0/var(--em-wallpaper-size);
}
:root[data-duo-classic] app-mail-app:is(:has(.mf-list .ml-head.is-collapsed),[data-status=ground])::after {
  content:'';position:absolute;top:0;right:0;width:var(--safe-r);z-index:3;pointer-events:none;
  height:calc(var(--safe-t) + var(--em-sz-list-header));box-sizing:border-box;
  background:var(--em-glass-fill);-webkit-backdrop-filter:var(--em-glass-filter);backdrop-filter:var(--em-glass-filter);
  border-bottom:var(--em-glass-bar-edge);
}
:root[data-duo-classic] app-mail-app[data-status=ground]::after{height:var(--mt-head-h)}
/* The collapsed list stays mounted behind a chat. Its shorter title
   must not size the continuation of the active conversation header. */
:root[data-duo-classic][data-duo-hybrid] app-mail-app[data-status=ground][data-panes='1']::after{
  height:var(--mt-head-h);background:var(--chat-bar-fill,var(--em-glass-fill));
}
:root[data-duo-hybrid] app-mail-app[data-status=ground]:not(.is-kb):has(.mt.has-quiet)::after{
  height:calc(var(--mt-head-h) + 44px);
}
:root[data-side-strip] app-mail-app:not([data-hosted]){--mf-rail-w:0px;--em-sz-tab-bar:-8px}
:root[data-side-strip] body:has(app-mail-app:not([data-hosted])) .safe-paint--side{display:none}
:root[data-side-strip] app-mail-app:not([data-hosted]) app-mail-nav{grid-area:auto;position:absolute;z-index:6;inset:24px 0 var(--safe-b) auto;width:var(--safe-r);height:auto}
:root[data-side-strip=left] app-mail-app:not([data-hosted]) app-mail-nav{inset:24px auto var(--safe-b) 0;width:var(--safe-l)}
:root[data-side-strip] app-mail-app[data-panes='1'][data-tabs=hide] app-mail-nav{visibility:hidden;opacity:0}
:root[data-side-strip] app-mail-app:not([data-hosted]) .mn{flex-direction:column;justify-content:flex-end;gap:4px;height:100%;padding:0 0 8px;border:0;border-radius:0;background:none}
:root[data-side-strip] app-mail-app .mn::before{content:none}
:root[data-side-strip] app-mail-app .mn__brand{display:none}
:root[data-side-strip] app-mail-app .mn__places{flex:none;flex-direction:column;gap:4px}
:root[data-side-strip] app-mail-app .mn__item{flex:none;display:flex;flex-direction:column;justify-content:center;gap:2px;width:68px;height:58px;border-radius:16px;
  font:600 var(--em-fs-micro)/var(--em-lh-micro) var(--em-font)}
:root[data-side-strip] app-mail-app .mn__item .mi{width:24px;height:24px}
:root[data-side-strip] app-mail-app .mn__label{display:block}
:root[data-side-strip] app-mail-app .mn__item::after{content:none}
:root[data-side-strip] app-mail-app .mn__count{box-shadow:none}
/* A Safari window without the supplied strip uses one internal trailing lane.
   The list ratio, full-width writer and overlays all use the same usable edge. */
:root:not([data-side-strip]) app-mail-app[data-layout=duo-side]:not([data-hosted]){
  --mf-rail-w:0px;--safe-r:calc(env(safe-area-inset-right,0px) + var(--em-sz-rail-narrow))}
:root:not([data-side-strip]) app-mail-app[data-layout=duo-side]:not([data-hosted]) app-mail-nav{
  position:absolute;z-index:6;grid-area:auto;right:env(safe-area-inset-right,0px);width:var(--em-sz-rail-narrow)}
/* Keep ERP below the system cluster and the reply button at the bottom.
   When the keyboard reduces the available height, only the destinations scroll. */
:root app-mail-app[data-layout=duo-side]:not([data-hosted]) app-mail-nav{
  top:var(--rail-head,calc(var(--safe-t) + 10px));bottom:var(--safe-b);overflow:hidden}
:root app-mail-app[data-layout=duo-side]:not([data-hosted]) .mn{
  --mn-cell:clamp(46px,(var(--mf-vvh,100dvh) - var(--rail-head,0px) - var(--safe-b) - 138px) / 6,56px);
  justify-content:flex-start;gap:6px;padding:4px 0 8px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none}
:root app-mail-app[data-layout=duo-side]:not([data-hosted]) .mn__places{
  width:100%;min-height:var(--mn-cell);flex:1 1 auto;gap:3px;overflow:auto;overscroll-behavior:contain;scrollbar-width:none}
:root app-mail-app[data-layout=duo-side]:not([data-hosted]) .mn__item{
  display:flex;flex-direction:column;justify-content:center;align-items:center;gap:2px;flex:none;
  width:min(68px,100% - 4px);height:var(--mn-cell);border-radius:15px;font:600 10px/12px var(--em-font)}
:root app-mail-app[data-layout=duo-side]:not([data-hosted]) .mn__item:focus-visible{outline-offset:-2px}
:root app-mail-app[data-layout=duo-side] .mn__label{display:block;letter-spacing:-.02em}
:root app-mail-app[data-layout=duo-side] .mn__erp{color:var(--em-c-accent-deep);background:var(--em-c-accent-soft)}
:root app-mail-app[data-layout=duo-side] .mn :is(.mc__launch,.mt-jump){flex:none}
:root[data-side-strip] app-mail-app:not([data-hosted])[data-panes='1'] :is(.mt-head__tools,.mt-head__back,app-chat-reader .rd-close,app-chat-reader .rd-acts){display:none}
:root[data-side-strip] app-mail-app:not([data-hosted])[data-status=ground]{background:var(--em-c-ground) var(--em-wallpaper) 0 0/var(--em-wallpaper-size)}
:root[data-side-strip] app-mail-app:not([data-hosted]){--ml-st-top:24px}
@media (orientation:portrait),(max-width:540px){:root[data-side-strip] app-mail-app:not([data-hosted]){--ml-st-top:170px}}
:root[data-side-strip] app-mail-app:not([data-hosted])[data-panes='1'] .ml-stripacts{display:flex;position:fixed;z-index:6;top:calc(var(--mf-vvt,0px) + var(--ml-st-top));
  height:calc(var(--mf-vvh,100dvh) - var(--ml-st-top) - var(--safe-b) - 8px);right:0;width:var(--safe-r);flex-direction:column;align-items:center;justify-content:space-between;
  --ml-band:calc(var(--mt-head-h) + var(--ml-q,0px))}
:root[data-side-strip=left] app-mail-app:not([data-hosted])[data-panes='1'] .ml-stripacts{right:auto;left:0;width:var(--safe-l)}
:root:is([data-side-strip],[data-duo-closed]) app-mail-app .ml-si__foot{display:flex;flex-direction:column;align-items:center;gap:4px}
:root:is([data-side-strip],[data-duo-closed]) app-mail-app .ml-si{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;width:68px;height:58px;margin:0;padding:0;border:0;
  border-radius:16px;background:none;color:var(--em-c-ink2);cursor:pointer;-webkit-tap-highlight-color:transparent;font:600 var(--em-fs-micro)/var(--em-lh-micro) var(--em-font);
  transition:background-color var(--em-t-quick) var(--em-ease),transform var(--em-t-press) ease-out}
:root:is([data-side-strip],[data-duo-closed]) app-mail-app .ml-si .mi{width:24px;height:24px}
:root:is([data-side-strip],[data-duo-closed]) app-mail-app .ml-si:active{background:var(--em-c-pressed);transform:scale(var(--em-press-scale))}
:root:is([data-side-strip],[data-duo-closed]) app-mail-app .ml-si:disabled{opacity:.4}
:root:is([data-side-strip],[data-duo-closed]) app-mail-app .ml-si:focus-visible{outline:2px solid var(--em-c-accent);outline-offset:2px}
:root:is([data-side-strip],[data-duo-closed]) app-mail-app .ml-si--back{color:var(--em-c-accent-deep)}
:root[data-side-strip] app-mail-frame.is-moving .ml-stripacts{visibility:hidden}
:root[data-side-strip] app-mail-app .ml-stripacts::before{content:'';position:absolute;z-index:-1;left:0;right:0;top:calc(-1 * var(--ml-st-top));height:var(--ml-band);box-sizing:border-box;
  pointer-events:none;background:var(--em-glass-fill);-webkit-backdrop-filter:var(--em-glass-filter);backdrop-filter:var(--em-glass-filter);border-bottom:var(--em-glass-bar-edge)}
:root[data-side-strip] app-mail-app:not(.is-kb) .mf-chat:has(.mt.has-quiet) .ml-stripacts{--ml-q:44px}
:root[data-side-strip] app-mail-app:not([data-hosted])[data-panes='1'][data-layout=compact] .ml-stripacts{--ml-band:calc(44px + var(--safe-t) + var(--ml-q,0px))}
:root[data-side-strip] app-mail-app.is-kb[data-layout=compact] .ml-stripacts::before,:root[data-side-strip] app-mail-app .mf-chat:has(app-chat-reader) .ml-stripacts::before{display:none}
:root[data-side-strip] app-mail-app.is-kb .ml-stripacts .ml-si__foot{display:none}
:root[data-side-strip] app-mail-app:has(app-writer-sheet) .ml-stripacts>*{visibility:hidden}
/* Only a single pane's title reaches the strip. A split rail starts below the system controls. */
:root[data-side-strip] app-mail-app:not([data-hosted])[data-panes='1']:has(.mf-list .ml-head.is-collapsed) app-mail-nav::before{content:'';position:absolute;z-index:-1;left:0;right:0;top:-24px;
  height:calc(var(--safe-t) + var(--em-sz-list-header));box-sizing:border-box;pointer-events:none;background:var(--em-glass-fill);-webkit-backdrop-filter:var(--em-glass-filter);
  backdrop-filter:var(--em-glass-filter);border-bottom:var(--em-glass-bar-edge)}
:root{--ml-sb-l:90px;--ml-sb-r:110px}
:root[data-duo-open=up][data-sb-row=wide] app-mail-app:not([data-hosted]) app-inbox-chat .mt{--mt-head-h:var(--em-sz-chat-header)}
:root[data-duo-open=up][data-sb-row=wide] app-mail-app:not([data-hosted]) app-inbox-chat .mt-head{padding:0 max(10px,var(--ml-sb-r)) 0 max(16px,var(--ml-sb-l))}
:root[data-duo-open=up][data-sb-row=wide] app-mail-app:not([data-hosted]) app-inbox-chat .mt-head__back{margin-left:0}
:root[data-duo-open=up][data-sb-row] app-mail-app:not([data-hosted]) :is(app-mail-chat-list .ml-head,.crm-head):not(.is-desk){padding-top:0}
:root[data-duo-open=up][data-sb-row] app-mail-app:not([data-hosted]) :is(app-mail-chat-list .ml-head,.crm-head):not(.is-desk) :is(.ml-head__row,.crm-head__row){padding:0 max(4px,var(--ml-sb-r)) 0 max(4px,var(--ml-sb-l))!important}
:root[data-duo-open=up][data-sb-row] app-mail-app:not([data-hosted]):not(.mail--desk) :is(app-mail-chat-list .ml-scroll,.crm-scroll){padding-top:var(--em-sz-list-header)}
:root[data-duo-open=up][data-sb-row] app-mail-app:not([data-hosted]) app-mail-settings.ms-t .ms-head{padding:0 max(8px,var(--ml-sb-r)) 0 max(8px,var(--ml-sb-l))}
:root[data-duo-open=up][data-sb-row] app-mail-app:not([data-hosted]) app-mail-settings.ms-t .ms-scroll{padding-top:calc(var(--em-sz-chat-header) + 12px)}
`;

const doc = globalThis.document;
if (doc && !doc.getElementById('mail-strip')) {
  const style = doc.createElement('style');
  style.id = 'mail-strip';
  style.textContent = RULES;
  doc.head.append(style);
}

/* ux5: <html data-sb-row> (see above), kept with the window's size, the Duo's pose and the display mode. */
const win = globalThis.window;
if (doc && win) {
  const root = doc.documentElement;
  const alone = win.matchMedia('(display-mode: standalone)');
  const probe = doc.createElement('i');
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px)';
  doc.body.append(probe);
  const fit = (): void => {
    const style = getComputedStyle(root);
    const mid = win.innerWidth - (parseFloat(style.getPropertyValue('--ml-sb-l')) || 0) - (parseFloat(style.getPropertyValue('--ml-sb-r')) || 0);
    const row = (alone.matches || (win.navigator as { standalone?: boolean }).standalone === true) && root.dataset['duoOpen'] === 'up' && probe.offsetHeight > 0
      && !root.hasAttribute('data-host') && doc.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute('content') === 'black-translucent'
      ? (mid >= 360 ? 'wide' : mid >= 280 ? 'lists' : null) : null;
    /* 2026-12-11: OFF. On his Duo iOS keeps every tap in the status-bar row for itself (scroll to top), so the
       buttons moved up there could not be pressed. The bars stay under the status bar until a tappable way exists. */
    void row;
    root.removeAttribute('data-sb-row');
  };
  win.addEventListener('resize', fit);
  alone.addEventListener('change', fit);
  new MutationObserver(fit).observe(root, { attributes: true, attributeFilter: ['data-duo-open', 'data-host'] });
  fit();
}

export {};
