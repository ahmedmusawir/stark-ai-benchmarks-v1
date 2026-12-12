'use client';
import { useEffect, type RefObject } from 'react';
/** Shared legacy composer behavior: grow with content, clamp to twelve rows. */
export function useAutoGrowTextarea(ref: RefObject<HTMLTextAreaElement | null>, value: string, maximum = 288) {
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, maximum)}px`;
  }, [ref, value, maximum]);
}
