export const opticalPreset = { strength: 0.9, density: 0.88, balance: 0.58, bias: 0.3 };
export const soloOptical = { strength: 0.97, density: 0.88, balance: 0.46, bias: 0.23, miss: 4.7 };
export const sequencePreset = {
  separate: true,
  insert: 1.16,
  remove: 1.39,
  replace: 0.64,
  cut: -1.04,
  trust: 0.87,
  guard: 0.8,
};
export const soloPreset = {
  lm: 0.71,
  word: 0.47,
  tolerance: -0.92,
  bonus: -0.05,
  prune: 0.36,
  guard: 0.48,
};
export const directContext = {
  gain: 0.85,
  strength: 1.55,
  discount: 0.66,
  lexicon: 0.85,
  neural: 0.51,
};
export const hybridContext = {
  frequency: 0.9,
  price: 3.5,
  image: 0.95,
  optical: 2.04,
  neural: 0.53,
  strength: 1.88,
  discount: 0.92,
  lexicon: 0.74,
};
