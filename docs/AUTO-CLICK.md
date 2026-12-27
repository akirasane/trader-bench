# Auto-click (Travel to Hideout)

Part of the browser extension. It works without the desktop app and is **off** until you start it.

**Risk:** automated clicking breaks Grinding Gear Games' Terms of Use. The account can be banned.

## Use
Open a `pathofexile.com/trade2/search` page (normal or live), open the extension popup, press Start.

Stop it with the popup button, `Esc` in the page, or `Alt+Shift+X` (change it in the browser's extension shortcuts page). A "start" shortcut exists with no default key.

## Behaviour
- One armed tab at a time. Starting another tab stops the first. A browser restart leaves it off.
- Looks for `.btn.direct-btn` every 220 ms and clicks after 90-269 ms.
- After a click it waits for the button to disable or disappear, then pauses 1.8 s.
- A listing that does not react is tried at most 3 times, then skipped. Buttons containing "whisper" are never clicked.
- Handled listings are remembered by row `data-id`. The site's page is not changed.
- Stops on: a new error toast, the click limit (default 20, max 200, counted per listing), the time limit (default 30 min, max 240), `Esc`, the shortcut, leaving or reloading the page, closing the tab.
- Badge: `ON` while armed, `!` after an error stop.

## Limits
Browsers slow timers in hidden or covered windows. Keep the armed tab visible.

## If the site changes
Check the selectors in `extension/clicker.js`: `.btn.direct-btn`, `.row[data-id]`, `.poe-toast-trade--type-error`, `.poe-toast-trade__title`.
