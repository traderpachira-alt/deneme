// The trial page (bosalan.html) runs the same game with one other rule: closed tiles leave the board. Its page sets
// data-trial on <html>; the real game's page does not, so nothing here changes the real game.
export const TRIAL = typeof document !== 'undefined' && document.documentElement.dataset.trial === 'bosalan';

/** Keys of saved data that the trial keeps apart from the real game (its scores and "rules seen"). */
export const saveKey = (name: string) => (TRIAL ? `sheqil.bosalan.${name}` : `sheqil.${name}`);
