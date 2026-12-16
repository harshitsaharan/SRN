import type { EqPresetName } from '../types/music.ts';

export const EQ_PRESETS: Record<Exclude<EqPresetName, 'Custom'>, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [6.5, 5.5, 4, 2, 0.5, 0, 0.5, 1.2, 1.5, 1.0],
  'Vocal Clarity': [-1.0, -0.5, 0, 0.5, 1.8, 3.4, 4.2, 3.8, 2.6, 1.8],
  Treble: [0, 0, 0, 0, 0.5, 1.5, 2.8, 4.2, 5.5, 6.5],
  Club: [5, 4.5, 2.5, 0.5, -0.5, 0.5, 2.2, 3.5, 4.5, 3.2],
};
