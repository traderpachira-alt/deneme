// The colours of the game: the four shared with the 15-level game, and lilac, which joins during a round. Lilac was
// picked by measuring: it stays apart from the other four for the common kinds of colour blindness too.
import { COLORS as FOUR } from '../tiles';

export const COLORS: readonly { base: string; light: string }[] = [...FOUR, { base: '#b88fea', light: '#e2d0fb' }];
/** Index of the colour that joins later. */
export const FIFTH = FOUR.length;
