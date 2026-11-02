/**
 * Economy tuning knobs, all in one place. Change them here, or live from the browser console
 * (e.g. `game.balance.photoReward = 0.3`); live changes last until the page reloads.
 */
export const BALANCE = {
  /** Multiplies every photo's sale value: creatures, plants, landmarks, views and rare events. */
  photoReward: 0.3,
  /** A better photo (more stars) of something you've already photographed pays this share of the difference in value. */
  betterShot: 1,
  /** Value of a repeat photo of the same thing (no more stars): 0 makes repeats worthless, so one critter can't be farmed. */
  duplicate: 0,
  /** Value of a repeat photo of a view or rare event you've already got. */
  repeatScenery: 0,
  /** Multiplies the bonus for completing a catalog section (and the whole catalog). */
  catalogReward: 1,
  /** Multiplies request board payouts. */
  requestReward: 1,
  /** Multiplies shop prices. */
  prices: 1,
  /** Paid when you first see each new star. */
  firstLight: 500,
};

export const priceOf = (it: { price: number }) => Math.round(it.price * BALANCE.prices);

/** What an item costs you right now: each warp drive charge costs more than the last (✦1000, then ✦2000…). */
export const costOf = (it: { id: string; price: number }, systemNumber: number) => priceOf(it.id === 'warpCharge' ? { price: it.price * systemNumber } : it);
