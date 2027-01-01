// Keeps an open page current. A phone keeps the game in memory for days and brings it back without loading it again, so
// the page looks for a newer build itself: at start, on every return to it, and on the way to the first screen.

/** This build's script; its name changes with every build. Empty while developing. */
const OWN = document.querySelector('script[type="module"][src*="assets/index-"]')?.getAttribute('src')?.split('/').pop() ?? '';
/** The build already loaded for, so that a stale copy on the way can never cause a loop. */
const TRIED = 'sheqil.update';
const PAUSE = 20_000;

let newer = '';
let askedAt = -PAUSE;

/** Loads the newer build if there is one. Call only when no round would be lost. */
export function refresh(): boolean {
  if (!newer || sessionStorage.getItem(TRIED) === newer) return false;
  sessionStorage.setItem(TRIED, newer);
  location.reload();
  return true;
}

/** Asks the site which build is live, then loads it if `free` says nothing is lost. Offline it does nothing. */
export async function look(free: () => boolean): Promise<void> {
  if (!OWN || document.hidden || performance.now() - askedAt < PAUSE) return;
  askedAt = performance.now();
  try {
    const answer = await fetch(location.pathname, { cache: 'no-store' });
    const live = answer.ok ? /assets\/(index-[\w-]+\.js)/.exec(await answer.text())?.[1] : '';
    newer = live && live !== OWN ? live : '';
    if (free()) refresh();
  } catch { /* no connection: play on */ }
}
