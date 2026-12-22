// @vitest-environment happy-dom
/**
 * useUserPending — holds while a session's user loads, and never longer than the safety timeout.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createApp, defineComponent, h, nextTick, ref, type App } from 'vue';
import { useUserPending } from '../useUserPending';

let app: App | undefined;

function mountProbe(isAuthenticated: boolean, user: unknown) {
  const auth = ref(isAuthenticated);
  const who = ref<unknown>(user);
  let pending: { value: boolean } = { value: false };
  app = createApp(
    defineComponent({
      setup() {
        pending = useUserPending(() => auth.value, () => who.value, 1000);
        return () => h('span');
      },
    }),
  );
  app.mount(document.createElement('div'));
  return { auth, who, pending: () => pending.value };
}

afterEach(() => {
  app?.unmount();
  app = undefined;
  vi.useRealTimers();
});

describe('useUserPending', () => {
  it('is false for a guest and for a loaded user', () => {
    expect(mountProbe(false, null).pending()).toBe(false);
    app?.unmount();
    expect(mountProbe(true, { contactId: 1 }).pending()).toBe(false);
  });

  it('holds while the user loads and releases when it arrives', async () => {
    const probe = mountProbe(true, null);
    expect(probe.pending()).toBe(true);
    probe.who.value = { contactId: 1 };
    await nextTick();
    expect(probe.pending()).toBe(false);
  });

  it('gives up after the timeout when the user never loads', () => {
    vi.useFakeTimers();
    const probe = mountProbe(true, null);
    expect(probe.pending()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(probe.pending()).toBe(false);
  });

  it('holds again for a new wait after an earlier one timed out', async () => {
    vi.useFakeTimers();
    const probe = mountProbe(false, null);
    probe.auth.value = true;
    await nextTick();
    expect(probe.pending()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(probe.pending()).toBe(false);
    probe.who.value = { contactId: 1 };
    await nextTick();
    probe.who.value = null;
    await nextTick();
    expect(probe.pending()).toBe(true);
  });

  it('runs one limit per wait, not one per mounted component', async () => {
    vi.useFakeTimers();
    const first = mountProbe(false, null);
    first.auth.value = true;
    await nextTick();
    vi.advanceTimersByTime(600);
    app?.unmount();
    // A control mounted later in the same wait (a navigation) only gets what is left.
    const later = mountProbe(true, null);
    expect(later.pending()).toBe(true);
    vi.advanceTimersByTime(400);
    expect(later.pending()).toBe(false);
  });
});
