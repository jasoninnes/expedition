/**
 * Economy tuning knobs, all in one place. Change them here, or live from the browser console
 * (e.g. `game.balance.photoReward = 0.3`); live changes last until the page reloads.
 */
export const BALANCE = {
  /** Multiplies every photo's sale value: creatures, plants, landmarks, views and rare events. */
  photoReward: 0.5,
  /** Multiplies the bonus for completing a catalog section (and the whole catalog). */
  catalogReward: 1,
  /** Multiplies request board payouts. */
  requestReward: 1,
  /** Multiplies shop prices. */
  prices: 1,
};

export const priceOf = (it: { price: number }) => Math.round(it.price * BALANCE.prices);
