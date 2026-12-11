import { expect, it } from 'vitest';

import { fold } from './text';

it('folds case and accents', () => {
  expect(fold('Évènement ÇA')).toBe('evenement ca');
});
