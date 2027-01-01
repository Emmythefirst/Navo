// Whether things should keep still: because the phone asks for it, or because someone asked here.
const KEY = 'navo-still';
const phone = window.matchMedia('(prefers-reduced-motion: reduce)');
const watchers = new Set<() => void>();
let asked = false;
try {
  asked = localStorage.getItem(KEY) === '1';
} catch {} // private browsing

const tell = () => {
  document.documentElement.toggleAttribute('data-still', motion.still());
  for (const w of watchers) w();
};
export const motion = {
  still: () => asked || phone.matches,
  /** the phone's own setting wins, so there is nothing to switch */
  phoneAsks: () => phone.matches,
  ask(still: boolean) {
    asked = still;
    try {
      if (still) localStorage.setItem(KEY, '1');
      else localStorage.removeItem(KEY);
    } catch {}
    tell();
  },
  subscribe(w: () => void) {
    watchers.add(w);
    return () => void watchers.delete(w);
  },
};
phone.addEventListener('change', tell);
tell();
