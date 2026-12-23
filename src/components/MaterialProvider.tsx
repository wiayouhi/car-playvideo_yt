'use client';

import { useEffect } from 'react';

let registered = false;

export function MaterialProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (registered || typeof window === 'undefined') return;
    registered = true;

    // Dynamically import all @material/web components on the client
    Promise.all([
      import('@material/web/button/filled-button.js'),
      import('@material/web/button/outlined-button.js'),
      import('@material/web/button/text-button.js'),
      import('@material/web/button/filled-tonal-button.js'),
      import('@material/web/button/elevated-button.js'),
      import('@material/web/iconbutton/icon-button.js'),
      import('@material/web/iconbutton/filled-icon-button.js'),
      import('@material/web/iconbutton/filled-tonal-icon-button.js'),
      import('@material/web/iconbutton/outlined-icon-button.js'),
      import('@material/web/fab/fab.js'),
      import('@material/web/textfield/outlined-text-field.js'),
      import('@material/web/textfield/filled-text-field.js'),
      import('@material/web/chips/chip-set.js'),
      import('@material/web/chips/assist-chip.js'),
      import('@material/web/chips/filter-chip.js'),
      import('@material/web/chips/suggestion-chip.js'),
      import('@material/web/chips/input-chip.js'),
      import('@material/web/switch/switch.js'),
      import('@material/web/tabs/tabs.js'),
      import('@material/web/tabs/primary-tab.js'),
      import('@material/web/tabs/secondary-tab.js'),
      import('@material/web/progress/linear-progress.js'),
      import('@material/web/progress/circular-progress.js'),
      import('@material/web/divider/divider.js'),
      import('@material/web/ripple/ripple.js'),
      import('@material/web/elevation/elevation.js'),
    ]).catch((err) => {
      console.warn('Material Web registration warning:', err);
    });
  }, []);

  return <>{children}</>;
}
