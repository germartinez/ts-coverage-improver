import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lastPage, readPage, usePageParam } from './usePageParam';

const mocks = vi.hoisted(() => ({
  setParams: vi.fn(),
  search: { value: '' },
  effects: [] as Array<() => void>,
}));

vi.mock('react', () => ({
  useCallback: (fn: unknown) => fn,
  useEffect: (fn: () => void) => {
    mocks.effects.push(fn);
  },
}));

vi.mock('react-router', () => ({
  useSearchParams: () => [new URLSearchParams(mocks.search.value), mocks.setParams],
}));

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

describe('lastPage', () => {
  it('rounds up and never goes below 1', () => {
    expect(lastPage(0, 10)).toBe(1);
    expect(lastPage(10, 10)).toBe(1);
    expect(lastPage(11, 10)).toBe(2);
  });
});

describe('usePageParam', () => {
  beforeEach(() => {
    mocks.setParams.mockReset();
    mocks.effects.length = 0;
    mocks.search.value = '';
  });

  it('returns page and offset from the URL', () => {
    mocks.search.value = 'page=3';
    const { page, offset } = usePageParam(10, undefined);
    expect(page).toBe(3);
    expect(offset).toBe(20);
  });

  it('defaults to page 1 with offset 0', () => {
    const { page, offset } = usePageParam(10, undefined);
    expect(page).toBe(1);
    expect(offset).toBe(0);
  });

  function applyUpdate(search: string, next: number) {
    mocks.search.value = search;
    const { setPage } = usePageParam(10, undefined);
    setPage(next, { replace: true });
    const [updater, opts] = mocks.setParams.mock.calls[0];
    return { result: updater(new URLSearchParams(search)) as URLSearchParams, opts };
  }

  it('setPage sets the param for pages above 1 and keeps others', () => {
    const { result, opts } = applyUpdate('q=x', 4);
    expect(result.get('page')).toBe('4');
    expect(result.get('q')).toBe('x');
    expect(opts).toEqual({ replace: true });
  });

  it('setPage removes the param for page 1', () => {
    const { result } = applyUpdate('page=3&q=x', 1);
    expect(result.has('page')).toBe(false);
    expect(result.get('q')).toBe('x');
  });

  it('setPage without options passes undefined replace', () => {
    const { setPage } = usePageParam(10, undefined);
    setPage(2);
    expect(mocks.setParams.mock.calls[0][1]).toEqual({ replace: undefined });
  });

  it('effect does nothing when total is undefined', () => {
    mocks.search.value = 'page=9';
    usePageParam(10, undefined);
    mocks.effects[0]();
    expect(mocks.setParams).not.toHaveBeenCalled();
  });

  it('effect does nothing when page is within range', () => {
    mocks.search.value = 'page=2';
    usePageParam(10, 20);
    mocks.effects[0]();
    expect(mocks.setParams).not.toHaveBeenCalled();
  });

  it('effect redirects to the last page with replace when out of range', () => {
    mocks.search.value = 'page=9';
    usePageParam(10, 25);
    mocks.effects[0]();
    expect(mocks.setParams).toHaveBeenCalledTimes(1);
    const [updater, opts] = mocks.setParams.mock.calls[0];
    expect((updater(new URLSearchParams('page=9')) as URLSearchParams).get('page')).toBe('3');
    expect(opts).toEqual({ replace: true });
  });

  it('effect removes the param when total is 0', () => {
    mocks.search.value = 'page=5';
    usePageParam(10, 0);
    mocks.effects[0]();
    const [updater] = mocks.setParams.mock.calls[0];
    expect((updater(new URLSearchParams('page=5')) as URLSearchParams).has('page')).toBe(false);
  });
});
