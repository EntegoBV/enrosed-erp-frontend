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
 * - the open Duo held sideways with a chat open: the list steps back to 280 px, so the conversation gets the room
 *   (it ends on the hinge again when no chat is open); the page's ground there is the chat's (#efe9e1 =
 *   --em-c-ground), which Safari paints in the strip beside the conversation;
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
 */
const RULES = `
:root[data-duo] body:has(app-mail-app:not([data-hosted])) .safe-paint--top{display:none}
body:has(app-mail-app[data-layout=duo-side]){background:#efe9e1}
app-mail-app[data-layout=duo-up] .mx-sheet[data-mode=half]{max-height:45%}
app-mail-app[data-layout=duo-up] .mx-sheet[data-mode=half].is-tall{max-height:none;top:calc(var(--safe-t,0px) + 8px)}
app-mail-app[data-layout=duo-up] app-mail-undo{bottom:calc(max(8px,var(--safe-b,0px) - 12px) + var(--em-sz-tab-bar) + 8px)}
body:has(app-mail-app[data-layout=duo-up]) app-ui-host .toasts{width:264px;bottom:calc(env(safe-area-inset-bottom,0px) + 76px)}
app-mail-app.is-kb:not([data-hosted])[data-nav=tabs] app-mail-nav{visibility:hidden}
:root[data-duo-open=up] app-mail-app[data-nav=tabs] app-mail-nav{left:max(16px,50% - 220px);right:max(16px,50% - 220px)}
app-mail-frame[data-layout=duo-side][data-panes='2']{transition:grid-template-columns var(--em-t-push) var(--em-ease)}
app-mail-frame[data-layout=duo-side][data-panes='2']:not([data-front=list],[data-span=full]){grid-template-columns:280px minmax(0,1fr)}
app-mail-frame[data-layout=duo-side][data-panes='2']:not([data-front=list],[data-span=full])>.mf-list{padding-inline-end:0}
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
:root[data-side-strip] app-mail-app:not([data-hosted])[data-panes='1'] :is(.mt-head__tools,.mt-head__back,app-chat-reader .rd-close,app-chat-reader .rd-acts){display:none}
:root[data-side-strip] app-mail-app:not([data-hosted])[data-status=ground]{background:var(--em-c-ground) var(--em-wallpaper) 0 0/var(--em-wallpaper-size)}
:root[data-side-strip] app-mail-app:not([data-hosted]){--ml-st-top:24px}
@media (orientation:portrait){:root[data-side-strip] app-mail-app:not([data-hosted]){--ml-st-top:170px}}
:root[data-side-strip] app-mail-app:not([data-hosted])[data-panes='1'] .ml-stripacts{display:flex;position:fixed;z-index:6;top:var(--ml-st-top);bottom:calc(var(--safe-b) + 8px);right:0;
  width:var(--safe-r);flex-direction:column;align-items:center;justify-content:space-between}
:root[data-side-strip=left] app-mail-app:not([data-hosted])[data-panes='1'] .ml-stripacts{right:auto;left:0;width:var(--safe-l)}
:root[data-side-strip] app-mail-app .ml-si__foot{display:flex;flex-direction:column;align-items:center;gap:4px}
:root[data-side-strip] app-mail-app .ml-si{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;width:68px;height:58px;margin:0;padding:0;border:0;
  border-radius:16px;background:none;color:var(--em-c-ink2);cursor:pointer;-webkit-tap-highlight-color:transparent;font:600 var(--em-fs-micro)/var(--em-lh-micro) var(--em-font);
  transition:background-color var(--em-t-quick) var(--em-ease),transform var(--em-t-press) ease-out}
:root[data-side-strip] app-mail-app .ml-si .mi{width:24px;height:24px}
:root[data-side-strip] app-mail-app .ml-si:active{background:var(--em-c-pressed);transform:scale(var(--em-press-scale))}
:root[data-side-strip] app-mail-app .ml-si:disabled{opacity:.4}
:root[data-side-strip] app-mail-app .ml-si:focus-visible{outline:2px solid var(--em-c-accent);outline-offset:2px}
:root[data-side-strip] app-mail-app .ml-si--back{color:var(--em-c-accent-deep)}
:root[data-side-strip] app-mail-frame.is-moving .ml-stripacts{visibility:hidden}
`;

const doc = globalThis.document;
if (doc && !doc.getElementById('mail-strip')) {
  const style = doc.createElement('style');
  style.id = 'mail-strip';
  style.textContent = RULES;
  doc.head.append(style);
}

export {};
