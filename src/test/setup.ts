import { afterEach } from 'vitest';
// Adds DOM matchers such as toBeInTheDocument / toBeDisabled (and their types)
import '@testing-library/jest-dom/vitest';

// Browser-only bits the components use, for tests running in jsdom
if (typeof window !== 'undefined') {
  const { cleanup } = await import('@testing-library/react');
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  if (!window.matchMedia) {
    window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
  }

  if (typeof (window as { ResizeObserver?: unknown }).ResizeObserver === 'undefined') {
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }

  // jsdom doesn't implement scrolling
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
}
