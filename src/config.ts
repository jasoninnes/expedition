/**
 * Settings to check before publishing. They're built into the game, so rebuild (npm run build) after changing them.
 */

/** The game's name. */
const GAME_NAME = 'Expedition';

export const CONFIG = {
  /**
   * The game's name: the browser tab, the title screen, the pause menu, the postcard stamp, the thank-you at the end and
   * the names of downloaded postcards. (In the story, "the Expedition" is also your mission; those lines are left as they are.)
   */
  gameName: GAME_NAME,
  /** Where people can play the game: printed at the foot of every postcard and added to its share text. No "https://". */
  postcardLink: 'www.jasoninnes.com/expedition',
  /** The words before the link on a postcard, and in its share text. */
  postcardTag: `${GAME_NAME} Game!`,
};
