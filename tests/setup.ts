import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  // 詳細を開くとURLに ?spot=<ID> が付く（I-22）。次のテストへ持ち越さない
  if (typeof window !== 'undefined') window.history.replaceState(null, '', '/');
});
