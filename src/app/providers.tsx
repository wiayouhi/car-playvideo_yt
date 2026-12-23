'use client';

import { SessionProvider } from 'next-auth/react';
import React from 'react';
import { MaterialProvider } from '@/components/MaterialProvider';
import { CookieBanner } from '@/components/CookieBanner';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <MaterialProvider>
        {children}
        <CookieBanner />
      </MaterialProvider>
    </SessionProvider>
  );
}
