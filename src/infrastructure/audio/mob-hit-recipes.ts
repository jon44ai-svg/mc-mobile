/** Damage at which a mob hit sounds full-strength (iron-sword class). */
export const MOB_HIT_AMOUNT_FULL_SCALE = 7;
export const MOB_HIT_MIN_INTENSITY = 0.25;

/** Landed-hit voicing: thwack snap + low thump + short mob yelp. */
export const HIT_VOICE = Object.freeze({
  snapFromHz: 1100,
  snapToHz: 320,
  snapQ: 0.9,
  snapBaseGain: 0.34,
  snapGainPerIntensity: 0.3,
  snapDecay: 0.11,
  thumpFromHz: 190,
  thumpToHz: 68,
  thumpBaseGain: 0.3,
  thumpGainPerIntensity: 0.25,
  thumpDecay: 0.16,
  hostileYelpFromHz: 240,
  hostileYelpToHz: 110,
  hostileYelpBaseGain: 0.16,
  hostileYelpGainPerIntensity: 0.1,
  hostileYelpDecay: 0.16,
  hostileYelpLowpassHz: 900,
  passiveYelpFromHz: 720,
  passiveYelpToHz: 430,
  passiveYelpBaseGain: 0.1,
  passiveYelpGainPerIntensity: 0.07,
  passiveYelpDecay: 0.13,
  passiveYelpLowpassHz: 1800,
});

/** Kill voicing: heavier thump under a longer falling mob call. */
export const DEATH_VOICE = Object.freeze({
  thumpFromHz: 150,
  thumpToHz: 46,
  thumpGain: 0.5,
  thumpDecay: 0.3,
  noiseLowpassHz: 600,
  noiseQ: 0.7,
  noiseGain: 0.3,
  noiseDecay: 0.22,
  hostileGrowlGain: 0.24,
  hostileGrowlDecay: 0.6,
  hostileGrowlFromHz: 92,
  hostileGrowlToHz: 41,
  passiveCallFromHz: 980,
  passiveCallToHz: 420,
  passiveCallGain: 0.18,
  passiveCallDecay: 0.38,
  passiveTailOffset: 0.14,
  passiveTailFromHz: 640,
  passiveTailToHz: 260,
  passiveTailGain: 0.14,
  passiveTailDecay: 0.42,
});
