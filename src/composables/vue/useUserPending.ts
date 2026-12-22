import { computed, onBeforeUnmount, onMounted, ref, watch, type ComputedRef } from 'vue';

/** How long a cart action waits for a signed-in user to load before acting without one. */
export const USER_PENDING_MAX_MS = 8000;

// When the current wait began. Shared by every cart control, so the limit runs once per wait, not
// once per mounted component: controls mounted later in the same wait (a navigation) don't hold anew.
let pendingSince: number | null = null;

/**
 * True while a session exists but its user has not loaded, so a cart action must not start an
 * anonymous cart yet. Gives up after `maxMs` (timer runs client-side only), so a user that never
 * loads can't disable cart actions for good.
 */
export function useUserPending(
  isAuthenticated: () => boolean | undefined,
  user: () => unknown,
  maxMs: number = USER_PENDING_MAX_MS,
): ComputedRef<boolean> {
  const waiting = computed(() => !!isAuthenticated() && !user());
  const expired = ref(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function arm(isWaiting: boolean): void {
    clearTimeout(timer);
    timer = undefined;
    if (!isWaiting) {
      // The wait ended (user loaded, or logged out): a later wait holds again.
      pendingSince = null;
      expired.value = false;
      return;
    }
    pendingSince ??= Date.now();
    timer = setTimeout(() => (expired.value = true), Math.max(0, pendingSince + maxMs - Date.now()));
  }

  onMounted(() => {
    arm(waiting.value);
    watch(waiting, arm);
  });
  onBeforeUnmount(() => clearTimeout(timer));

  return computed(() => waiting.value && !expired.value);
}
