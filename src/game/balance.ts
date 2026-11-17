/**
 * Economy tuning knobs, all in one place. Change them here, or live from the browser console
 * (e.g. `game.balance.photoReward = 0.3`); live changes last until the page reloads.
 */
export const BALANCE = {
  /** Multiplies every photo's sale value: creatures, plants, landmarks, views and rare events. */
  photoReward: 0.2,
  /** A better photo (more stars) of something you've already photographed pays this share of the difference in value. */
  betterShot: 1,
  /** Value of a repeat photo of the same thing (no more stars): 0 makes repeats worthless, so one critter can't be farmed. */
  duplicate: 0,
  /** Value of a repeat photo of a view or rare event you've already got. */
  repeatScenery: 0,
  /** Multiplies the bonus for completing a catalog section (and the whole catalog). */
  catalogReward: 0.5,
  /** Multiplies request board payouts. (Halved once photos themselves paid less.) */
  requestReward: 0.3,
  /** Multiplies shop prices. */
  prices: 1,
  /** Paid when you first see each new star. */
  firstLight: 500,
  /** Each Warp Drive Charge you buy puts the next one up by this much (free ones don't)… */
  warpStep: 1000,
  /** …until it reaches this. */
  warpCap: 6000,
};

export const priceOf = (it: { price: number }) => Math.round(it.price * BALANCE.prices);

/** What an item costs you right now: each warp drive charge you've bought puts the next one up (✦1000, then ✦1500…, to ✦6000). */
export const costOf = (it: { id: string; price: number }, chargesBought: number) =>
  priceOf(it.id === 'warpCharge' ? { price: Math.min(BALANCE.warpCap, it.price + BALANCE.warpStep * chargesBought) } : it);
