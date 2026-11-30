"use client";
import { useSyncExternalStore } from "react";

/** One shared clock per tick interval, so many countdowns on a page cost one timer. */
function makeClock(everyMs: number) {
  let current = Date.now();
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | null = null;
  return {
    subscribe(cb: () => void) {
      listeners.add(cb);
      if (!timer) {
        current = Date.now();
        timer = setInterval(() => {
          current = Date.now();
          listeners.forEach((l) => l());
        }, everyMs);
      }
      return () => {
        listeners.delete(cb);
        if (!listeners.size && timer) {
          clearInterval(timer);
          timer = null;
        }
      };
    },
    get: () => current,
  };
}

const slow = makeClock(15000);
const fast = makeClock(1000);

/** Current time that ticks every 15s on the client; null during SSR (avoids hydration mismatches). */
export function useNow(): number | null {
  return useSyncExternalStore(slow.subscribe, slow.get, () => null);
}

/** Current time ticking every second (for live countdowns). `serverNow` is used for the server render and hydration. */
export function useSecondNow(serverNow: number | null = null): number | null {
  return useSyncExternalStore(fast.subscribe, fast.get, () => serverNow);
}
