import { describe, expect, it } from 'vitest';
import { estimateWaitMinutes, medianMinutes } from './queue-tickets.service.js';

describe('Queue ETA', () => {
  it('uses fallback when history is insufficient', () => {
    expect(medianMinutes([10, 12])).toBeNull();
    expect(estimateWaitMinutes(3, [10, 12], 30)).toEqual({
      estimatedWaitMinutes: 90,
      etaBasis: 'FALLBACK',
    });
  });

  it('uses median consultation duration when history exists', () => {
    expect(medianMinutes([8, 10, 12, 14, 90])).toBe(12);
    expect(estimateWaitMinutes(4, [8, 10, 12, 14, 90], 30)).toEqual({
      estimatedWaitMinutes: 48,
      etaBasis: 'HISTORY',
    });
  });

  it('empty queue ahead means zero wait', () => {
    expect(estimateWaitMinutes(0, [10, 10, 10], 30).estimatedWaitMinutes).toBe(0);
  });
});
