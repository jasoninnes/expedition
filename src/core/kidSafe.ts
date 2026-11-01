/**
 * A kid-safety check for generated names (creatures, plants, moons, planets). Generators re-roll any name that
 * contains one of these fragments. It errs on the side of caution: blocking a harmless name just means another roll.
 */
const BLOCKED = [
  // profanity and rude words
  'fuck', 'fuk', 'shit', 'sht', 'cunt', 'dick', 'cock', 'cok', 'puss', 'tit', 'twat', 'wank', 'bitch', 'bastard', 'ass',
  'arse', 'anal', 'anus', 'damn', 'hell', 'crap', 'turd', 'piss', 'pis', 'poo', 'pee', 'kaka', 'caca', 'fart', 'butt',
  'bum', 'boob', 'nip', 'cum', 'jizz', 'vag', 'penis', 'semen', 'dildo', 'porn', 'sex', 'slut', 'whor', 'hoe', 'pimp',
  'smut', 'perv', 'rape', 'sado', 'kill', 'dead',
  // slurs and hateful terms
  'nig', 'kike', 'spic', 'chink', 'gook', 'coon', 'jap', 'wop', 'paki', 'kkk', 'nazi', 'hitler', 'fag', 'dyke', 'homo',
  'tard', 'spaz',
  // unkind words
  'dumb', 'stupid', 'ugly', 'fat',
];

/** Is this name fine for kids? (Checks letters only, ignoring case, spaces and punctuation.) */
export function kidSafe(name: string): boolean {
  const s = name.toLowerCase().replace(/[^a-z]/g, '');
  return !BLOCKED.some((w) => s.includes(w));
}
