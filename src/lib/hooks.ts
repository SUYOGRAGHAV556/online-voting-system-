"use client";

import { useSyncExternalStore } from "react";

let currentTime = 0;
let intervalId: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

function subscribeToTime(listener: () => void) {
  listeners.add(listener);
  if (!intervalId) {
    currentTime = Date.now();
    intervalId = setInterval(() => {
      currentTime = Date.now();
      listeners.forEach((notify) => notify());
    }, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && intervalId) {
      clearInterval(intervalId);
      intervalId = undefined;
    }
  };
}

export function useCurrentTime() {
  return useSyncExternalStore(subscribeToTime, () => currentTime, () => 0);
}

function subscribeToNothing() {
  return () => undefined;
}

function getBrowserOrigin() {
  return window.location.origin;
}

export function useBrowserOrigin() {
  return useSyncExternalStore(subscribeToNothing, getBrowserOrigin, () => "");
}
