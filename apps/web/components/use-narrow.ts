'use client';

import { useEffect, useState } from 'react';
import { PHONE_MAX_WIDTH } from '@/lib/calendar';

/** True on a phone-width screen. False on the server and on the first render, so markup never mismatches. */
export function useNarrow(maxWidth = PHONE_MAX_WIDTH): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${maxWidth}px)`);
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [maxWidth]);
  return narrow;
}
