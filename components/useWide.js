import { useSyncExternalStore } from 'react';

// Keep in step with the dashboard breakpoint in globals.css.
const QUERY = '(min-width: 900px)';

function subscribe(onChange) {
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

export default function useWide() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
}
