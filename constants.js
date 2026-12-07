// Shared lists used by the server, the seed script and (via /api/meta) the browser.
// Each category id doubles as its icon name in public/js/icons.js.

export const CATEGORIES = [
  { id: 'fitness',    name: 'Personal Training', blurb: 'Strength, fat loss, mobility and conditioning' },
  { id: 'mentoring',  name: 'Mentoring',         blurb: 'Career, business and life guidance from people who have done it' },
  { id: 'yoga',       name: 'Yoga',              blurb: 'Flow, flexibility and balance' },
  { id: 'tarot',      name: 'Tarot Reading',     blurb: 'Clarity on love, career and life' },
  { id: 'sound',      name: 'Sound Healing',     blurb: 'Singing bowls, gongs and sound baths' },
  { id: 'meditation', name: 'Meditation',        blurb: 'Breathwork and mindfulness' },
  { id: 'reiki',      name: 'Reiki & Energy',    blurb: 'Energy healing, in person or remote' },
  { id: 'dance',      name: 'Dance',             blurb: 'Bollywood, Kathak, Zumba and more' },
  { id: 'other',      name: 'Other Skills',      blurb: 'Anything else worth an hour' },
];

export const CATEGORY_IDS = CATEGORIES.map((c) => c.id);

export const CITIES = [
  'Ahmedabad', 'Bengaluru', 'Chandigarh', 'Chennai', 'Delhi', 'Goa', 'Gurugram', 'Hyderabad',
  'Indore', 'Jaipur', 'Kochi', 'Kolkata', 'Lucknow', 'Mumbai', 'Noida', 'Pune',
];

export const MODES = ['online', 'in_person', 'both'];

export const DURATIONS = [30, 45, 60, 75, 90, 120];
