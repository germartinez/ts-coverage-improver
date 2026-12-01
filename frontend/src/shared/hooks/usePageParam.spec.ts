import { describe, expect, it } from 'vitest';
import { readPage } from './usePageParam';

describe('readPage', () => {
  it.each([
    [null, 1],
    ['', 1],
    ['0', 1],
    ['-2', 1],
    ['1.5', 1],
    ['abc', 1],
    ['3', 3],
  ])('reads %j as page %i', (value, page) => {
    expect(readPage(value)).toBe(page);
  });
});
