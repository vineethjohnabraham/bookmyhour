// Flat, playful illustrations drawn for BookMyHour (SVG, no external assets).
// Each returns an <svg> string; pass a class to size/position it.
const svg = (body, cls = '', vb = '0 0 120 120') =>
  `<svg class="art ${cls}" viewBox="${vb}" aria-hidden="true" focusable="false">${body}</svg>`;

export const art = {
  // A golden "hour coin": clock face on a coin
  clock: (cls) => svg(`
    <ellipse cx="60" cy="66" rx="46" ry="46" fill="#f2a200"/>
    <circle cx="60" cy="60" r="46" fill="#ffc83d"/>
    <circle cx="60" cy="60" r="36" fill="#ffd96b"/>
    <circle cx="60" cy="60" r="36" fill="none" stroke="#f2a200" stroke-width="3" stroke-dasharray="2 9.3" stroke-linecap="round"/>
    <path d="M60 36v24l15 9" fill="none" stroke="#1b1c20" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="60" cy="60" r="5" fill="#1b1c20"/>
    <path d="M30 40a36 36 0 0 1 22-14" stroke="#fff3c4" stroke-width="5" stroke-linecap="round" fill="none"/>`, cls),

  dumbbell: (cls) => svg(`
    <g transform="rotate(-28 60 60)">
      <rect x="22" y="54" width="76" height="12" rx="6" fill="#9aa3b5"/>
      <rect x="22" y="54" width="76" height="5" rx="2.5" fill="#c9cfdb"/>
      <rect x="12" y="30" width="22" height="60" rx="9" fill="#4caf24"/>
      <rect x="12" y="30" width="10" height="60" rx="5" fill="#7ad13b"/>
      <rect x="86" y="30" width="22" height="60" rx="9" fill="#4caf24"/>
      <rect x="86" y="30" width="10" height="60" rx="5" fill="#7ad13b"/>
      <rect x="2" y="40" width="12" height="40" rx="6" fill="#3a8f1a"/>
      <rect x="106" y="40" width="12" height="40" rx="6" fill="#3a8f1a"/>
    </g>`, cls),

  tarot: (cls) => svg(`
    <g transform="rotate(12 60 60)">
      <rect x="30" y="14" width="60" height="92" rx="10" fill="#5b2bd1"/>
      <rect x="26" y="10" width="60" height="92" rx="10" fill="#8b5cf6"/>
      <rect x="33" y="17" width="46" height="78" rx="6" fill="none" stroke="#c4b1ff" stroke-width="2.5"/>
      <path d="M56 38l4.5 9.5 10.5 1.4-7.6 7.2 1.9 10.3-9.3-5-9.3 5 1.9-10.3-7.6-7.2 10.5-1.4z" fill="#ffc83d"/>
      <path d="M50 78a9 9 0 1 0 12-11 7 7 0 0 1-12 11z" fill="#fff3c4"/>
    </g>`, cls),

  bowl: (cls) => svg(`
    <path d="M38 34c4-6 4-12 0-18M60 30c4-7 4-14 0-21M82 34c4-6 4-12 0-18" fill="none" stroke="#ff6b8b" stroke-width="5" stroke-linecap="round"/>
    <ellipse cx="60" cy="58" rx="44" ry="11" fill="#7fa8ff"/>
    <path d="M16 58a44 44 0 0 0 88 0z" fill="#1f5eff"/>
    <path d="M24 66a40 40 0 0 0 22 28" fill="none" stroke="#5b8cff" stroke-width="5" stroke-linecap="round"/>
    <ellipse cx="60" cy="58" rx="34" ry="6.5" fill="#123fb8"/>
    <rect x="44" y="98" width="32" height="8" rx="4" fill="#123fb8"/>
    <rect x="84" y="78" width="30" height="7" rx="3.5" fill="#8a5a2b" transform="rotate(-35 99 81)"/>`, cls),

  calendar: (cls) => svg(`
    <rect x="14" y="24" width="84" height="80" rx="14" fill="#d9e3f7"/>
    <rect x="10" y="18" width="84" height="80" rx="14" fill="#fff"/>
    <path d="M10 32a14 14 0 0 1 14-14h56a14 14 0 0 1 14 14v8H10z" fill="#1f5eff"/>
    <rect x="28" y="10" width="7" height="18" rx="3.5" fill="#1b1c20"/>
    <rect x="70" y="10" width="7" height="18" rx="3.5" fill="#1b1c20"/>
    <g fill="#c9d3e8"><circle cx="28" cy="56" r="5"/><circle cx="46" cy="56" r="5"/><circle cx="64" cy="56" r="5"/><circle cx="82" cy="56" r="5"/>
    <circle cx="28" cy="76" r="5"/><circle cx="46" cy="76" r="5"/></g>
    <circle cx="86" cy="86" r="22" fill="#4caf24"/><circle cx="86" cy="86" r="22" fill="none" stroke="#fff" stroke-width="4"/>
    <path d="M76 86l7 7 13-14" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`, cls),

  chat: (cls) => svg(`
    <path d="M22 24h62a14 14 0 0 1 14 14v30a14 14 0 0 1-14 14H52l-20 18v-18h-10A14 14 0 0 1 8 68V38a14 14 0 0 1 14-14z" fill="#1f5eff"/>
    <path d="M22 24h62a14 14 0 0 1 14 14v6H8v-6a14 14 0 0 1 14-14z" fill="#3a74ff"/>
    <circle cx="34" cy="54" r="6" fill="#fff"/><circle cx="53" cy="54" r="6" fill="#fff"/><circle cx="72" cy="54" r="6" fill="#fff"/>
    <path d="M86 86h18a10 10 0 0 1 10 10v8a10 10 0 0 1-10 10h-4v8l-9-8h-5a10 10 0 0 1-10-10v-8a10 10 0 0 1 10-10z" fill="#ffc83d"/>
    <path d="M95 99l3 3 6-7" fill="none" stroke="#1b1c20" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`, cls, '0 0 120 126'),

  star: (cls) => svg(`<path d="M60 6c5 30 24 49 54 54-30 5-49 24-54 54-5-30-24-49-54-54 30-5 49-24 54-54z" fill="#ffc83d"/>`, cls),

  badge: (cls) => svg(`
    <path d="M60 8l13 10 16-1 5 15 14 8-4 16 6 15-12 11-1 16-16 3-9 13-15-6-15 6-9-13-16-3-1-16L4 81l6-15-4-16 14-8 5-15 16 1z" fill="#ffc83d"/>
    <circle cx="60" cy="62" r="34" fill="#ffd96b"/>
    <path d="M60 40l6.5 13.2 14.5 2.1-10.5 10.2 2.5 14.5L60 73.2 47 80l2.5-14.5L39 55.3l14.5-2.1z" fill="#f2a200"/>`, cls),

  cap: (cls) => svg(`
    <path d="M34 60v22c0 12 52 12 52 0V60z" fill="#0e0f12"/>
    <path d="M60 26 10 50l50 24 50-24z" fill="#1f5eff"/>
    <path d="M60 26 10 50l50 24z" fill="#4a7dff" opacity=".55"/>
    <path d="M100 55v26" stroke="#ffc83d" stroke-width="5" stroke-linecap="round"/>
    <circle cx="100" cy="86" r="8" fill="#ffc83d"/>`, cls),
  heart: (cls) => svg(`<path d="M60 104S12 76 12 42a24 24 0 0 1 48-8 24 24 0 0 1 48 8c0 34-48 62-48 62z" fill="#ff6b8b"/><path d="M28 36a12 12 0 0 1 12-10" stroke="#ffc2cf" stroke-width="6" stroke-linecap="round" fill="none"/>`, cls),

  pin: (cls) => svg(`<path d="M60 112S22 72 22 46a38 38 0 0 1 76 0c0 26-38 66-38 66z" fill="#ff6b8b"/><circle cx="60" cy="46" r="15" fill="#fff"/>`, cls),
};

export const CAT_ART = { fitness: 'dumbbell', mentoring: 'cap', yoga: 'heart', tarot: 'tarot', sound: 'bowl', meditation: 'star', reiki: 'star', dance: 'heart', other: 'badge' };
