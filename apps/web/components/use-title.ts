'use client';

import { useEffect } from 'react';
import { tabTitle } from '@/lib/title';

/** Sets the browser tab title for client pages, which can't export metadata. */
export function useTitle(page: string | undefined, site?: string) {
  useEffect(() => {
    if (page !== undefined) document.title = tabTitle(page, site);
  }, [page, site]);
}
