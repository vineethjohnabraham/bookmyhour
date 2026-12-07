// 100 sample practitioners across (mostly north) Bengaluru, created from the admin page.
// Their emails are plus-addresses of one mailbox (dummy+001@bookmyhour.in …), so every
// booking email for them arrives in a single inbox. The password is typed by the admin
// on the admin page; it is never stored in this file.

// Small seeded random generator, so the same 100 people are created every time.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const LOCALITIES = [
  'Hennur', 'Hebbal', 'Indiranagar', 'Marathahalli', 'Devanahalli', 'Yelahanka', 'Thanisandra', 'Kalyan Nagar',
  'HBR Layout', 'Banaswadi', 'RT Nagar', 'Sahakar Nagar', 'Jakkur', 'Kogilu', 'Hegde Nagar', 'Kammanahalli',
  'Ramamurthy Nagar', 'Horamavu', 'Frazer Town', 'Sanjay Nagar', 'Vidyaranyapura', 'Bagalur', 'Nagawara',
  'Yelahanka New Town', 'Kothanur', 'Hennur Bande', 'Sadashivanagar', 'Malleshwaram', 'CV Raman Nagar', 'Whitefield',
];

const FIRST = [
  'Aarav', 'Aditi', 'Akash', 'Ananya', 'Anil', 'Anjali', 'Arjun', 'Bhavana', 'Chetan', 'Deepa', 'Deepak', 'Divya',
  'Farhan', 'Gayathri', 'Harish', 'Ishita', 'Jaya', 'Karthik', 'Kavya', 'Kiran', 'Lakshmi', 'Madhu', 'Manoj', 'Meghana',
  'Mohan', 'Nandini', 'Naveen', 'Neha', 'Nikhil', 'Pallavi', 'Pooja', 'Pradeep', 'Prakash', 'Priya', 'Rahul', 'Rakesh',
  'Ramya', 'Ravi', 'Rekha', 'Rohan', 'Sahana', 'Sandeep', 'Sangeetha', 'Santosh', 'Shilpa', 'Shreya', 'Siddharth',
  'Sneha', 'Srinivas', 'Sunil', 'Swathi', 'Tanvi', 'Tejas', 'Uma', 'Varun', 'Vidya', 'Vikram', 'Vinay', 'Yash', 'Zoya',
  'Ayesha', 'Imran', 'Joseph', 'Maria', 'Thomas', 'Sara', 'Rohit', 'Asha', 'Girish', 'Suma',
];
const LAST = [
  'Rao', 'Reddy', 'Nair', 'Iyer', 'Shetty', 'Gowda', 'Kumar', 'Sharma', 'Menon', 'Pillai', 'Hegde', 'Kamath',
  'Bhat', 'Patil', 'Naidu', 'Krishnan', 'Prasad', 'Joshi', 'Pai', 'Desai', 'Fernandes', "D'Souza", 'Khan', 'Thomas',
  'Mathew', 'Murthy', 'Acharya', 'Kulkarni', 'Srinivasan', 'Varghese',
];
const LANGS = ['English, Kannada', 'English, Hindi', 'English, Kannada, Hindi', 'English, Tamil', 'English, Telugu, Kannada',
  'English, Malayalam', 'Kannada, Hindi, English', 'English, Hindi, Urdu', 'English, Konkani, Kannada'];

// [category, title, description, [min price, max price], duration, mode]
const SKILLS = [
  ['fitness', '1:1 Personal Training', 'A workout built around your goals, with form correction and a simple plan for the week.', [800, 1800], 60, 'both'],
  ['fitness', 'Strength Training for Beginners', 'Learn the basic lifts safely and build strength step by step.', [700, 1500], 60, 'in_person'],
  ['fitness', 'Weight Loss Coaching', 'Workouts plus simple food habits to lose weight steadily and keep it off.', [900, 2000], 60, 'both'],
  ['fitness', 'HIIT Group Session', 'A fun, high-energy group workout for stamina. Max 6 people.', [400, 800], 45, 'in_person'],
  ['fitness', 'Senior Fitness & Mobility', 'Gentle strength, balance and mobility work for people over 55.', [600, 1200], 45, 'both'],
  ['fitness', 'Pre & Post Natal Fitness', 'Safe exercise for mothers-to-be and new mothers.', [900, 1800], 60, 'both'],
  ['fitness', 'Running Coach', 'Technique, plans and pacing for your first 5K, 10K or half marathon.', [700, 1500], 60, 'in_person'],
  ['fitness', 'Kids Fitness & Games', 'Active games that build coordination and confidence for ages 6 to 14.', [500, 900], 45, 'in_person'],
  ['mentoring', 'Career Mentoring', 'Plan your next move, prepare for interviews and get unstuck.', [1000, 2500], 60, 'online'],
  ['mentoring', 'Interview Preparation', 'Mock interviews with honest feedback for tech and non-tech roles.', [1200, 2500], 60, 'online'],
  ['mentoring', 'Startup Founder Mentoring', 'Talk through your idea, customers, pricing or first hires.', [2000, 4000], 60, 'both'],
  ['mentoring', 'Resume & LinkedIn Review', 'A live review so you leave with a sharper resume and profile.', [700, 1500], 45, 'online'],
  ['mentoring', 'Coding Mentor (Python / JavaScript)', 'Learn to code, fix bugs together and build a small project.', [800, 1800], 60, 'online'],
  ['mentoring', 'Study & Exam Mentoring', 'Study plans, focus techniques and exam strategy for students.', [600, 1200], 60, 'both'],
  ['mentoring', 'Public Speaking Coach', 'Speak with confidence in meetings, interviews and on stage.', [1000, 2000], 60, 'both'],
  ['yoga', 'Hatha Yoga', 'Classic postures and breathing for flexibility and calm.', [500, 1200], 60, 'both'],
  ['yoga', 'Power Yoga', 'A strong, flowing practice that builds strength and stamina.', [600, 1200], 60, 'in_person'],
  ['yoga', 'Yoga for Back Pain', 'Gentle, guided practice to ease back and neck stiffness.', [700, 1400], 60, 'both'],
  ['yoga', 'Prenatal Yoga', 'Calm, safe yoga for each stage of pregnancy.', [800, 1500], 60, 'both'],
  ['yoga', 'Chair Yoga for Seniors', 'Yoga done seated or with a chair for support.', [500, 900], 45, 'both'],
  ['yoga', 'Morning Yoga Group (Park)', 'Start the day with a friendly outdoor group class.', [300, 600], 60, 'in_person'],
  ['tarot', 'Love & Relationship Reading', 'Clarity on where your relationship is and where it might go.', [800, 2000], 45, 'online'],
  ['tarot', 'Career Tarot Reading', 'A focused spread on work, growth and timing.', [900, 2000], 45, 'online'],
  ['tarot', 'Yes / No Quick Reading', 'A short reading for one clear question.', [400, 800], 30, 'online'],
  ['tarot', 'Full Life Reading', 'A detailed reading covering love, work, health and growth.', [1500, 3000], 75, 'both'],
  ['sound', 'Sound Bath', 'Lie back and relax to singing bowls and gongs.', [800, 1800], 60, 'in_person'],
  ['sound', 'Singing Bowl Healing (1:1)', 'A personal session with Tibetan singing bowls placed around you.', [1200, 2500], 60, 'in_person'],
  ['sound', 'Online Sound Journey', 'A guided sound meditation you can join from home with headphones.', [500, 1000], 45, 'online'],
  ['meditation', 'Guided Meditation', 'Simple, guided practice to calm a busy mind.', [400, 900], 45, 'both'],
  ['meditation', 'Breathwork (Pranayama)', 'Breathing techniques for energy, focus and better sleep.', [500, 1000], 45, 'both'],
  ['meditation', 'Mindfulness for Stress', 'Practical tools to handle stress at work and at home.', [700, 1500], 60, 'online'],
  ['meditation', 'Sleep Meditation', 'Wind down with a relaxing practice designed for better sleep.', [400, 800], 30, 'online'],
  ['reiki', 'Reiki Healing Session', 'A calming energy-healing session to help you relax and reset.', [900, 2000], 60, 'both'],
  ['reiki', 'Distance Reiki', 'Relax at home while healing is sent remotely.', [700, 1500], 45, 'online'],
  ['reiki', 'Reiki Level 1 Class', 'Learn the basics of Reiki and how to practise on yourself.', [2500, 5000], 120, 'in_person'],
  ['dance', 'Bollywood Dance', 'Learn fun Bollywood choreography. No experience needed.', [500, 1000], 60, 'both'],
  ['dance', 'Bharatanatyam Basics', 'Footwork, hand gestures and expressions of Bharatanatyam.', [700, 1400], 60, 'in_person'],
  ['dance', 'Zumba Fitness', 'Dance your way to fitness with high-energy Latin moves.', [300, 700], 45, 'both'],
  ['dance', 'Salsa for Couples', 'Learn salsa together, from the basic step to simple turns.', [1000, 2000], 60, 'in_person'],
  ['dance', 'Hip Hop for Teens', 'Grooves, freestyle and a short routine for ages 12 to 18.', [500, 1000], 60, 'in_person'],
  ['other', 'Guitar Lessons', 'Chords, strumming and your favourite songs, for beginners and up.', [600, 1500], 60, 'both'],
  ['other', 'Keyboard / Piano Lessons', 'Learn to read music and play songs you love.', [700, 1500], 60, 'both'],
  ['other', 'Carnatic Vocal Classes', 'Voice training, swaras and simple compositions.', [600, 1300], 60, 'both'],
  ['other', 'Spoken English Coaching', 'Speak English fluently and confidently in daily life and at work.', [500, 1200], 60, 'online'],
  ['other', 'Spoken Kannada for Beginners', 'Everyday Kannada for people new to Bengaluru.', [400, 900], 45, 'online'],
  ['other', 'Art & Sketching', 'Drawing and sketching basics for kids and adults.', [500, 1100], 60, 'in_person'],
  ['other', 'Home Cooking Class', 'Healthy, everyday South and North Indian dishes.', [800, 1600], 90, 'in_person'],
  ['other', 'Maths Tuition (Class 6–10)', 'Clear explanations and practice for school maths.', [500, 1000], 60, 'both'],
  ['other', 'Chess Coaching', 'Openings, tactics and endgames for kids and adults.', [500, 1200], 60, 'online'],
  ['other', 'Swimming Lessons', 'Learn to swim or improve your strokes at a nearby pool.', [700, 1500], 45, 'in_person'],
];

const TAGLINES = {
  fitness: ['Certified trainer · {y} years helping people get fit', 'Fitness coach for busy professionals', 'Strength & conditioning coach in {loc}'],
  mentoring: ['Mentor with {y} years in the industry', 'Helping people grow their careers', 'Practical guidance from someone who has done it'],
  yoga: ['Yoga teacher · {y} years of practice', 'Calm, gentle yoga for all ages', 'Certified yoga instructor in {loc}'],
  tarot: ['Intuitive tarot reader · clarity with kindness', 'Tarot guidance for love and career', 'Tarot reader with {y} years of practice'],
  sound: ['Sound healer · singing bowls & gongs', 'Relax deeply with sound', 'Sound therapy practitioner in {loc}'],
  meditation: ['Meditation & breathwork guide', 'Helping you find calm in a busy city', 'Mindfulness teacher · {y} years'],
  reiki: ['Reiki master · in person or remote', 'Energy healing to feel lighter', 'Reiki practitioner with {y} years of practice'],
  dance: ['Dance teacher · fun classes for all ages', 'Choreographer & dance fitness coach', 'Dance instructor in {loc}'],
  other: ['Friendly teacher · {y} years of experience', 'Patient classes for kids and adults', 'Teaching in {loc} and online'],
};

const HOURS = [
  [[[1, 2, 3, 4, 5, 6], 6, 10], [[1, 2, 3, 4, 5], 17, 21]],
  [[[1, 2, 3, 4, 5], 18, 22], [[0, 6], 9, 13]],
  [[[0, 1, 2, 3, 4, 5, 6], 10, 18]],
  [[[1, 3, 5], 7, 12], [[2, 4, 6], 15, 20]],
  [[[0, 6], 8, 17]],
  [[[1, 2, 3, 4, 5, 6], 9, 13]],
  [[[1, 2, 3, 4, 5], 19, 22], [[6], 10, 16]],
];

/** The 100 sample practitioners. `emailBase` like "dummy@bookmyhour.in" becomes dummy+001@bookmyhour.in … */
export function demoPractitioners(emailBase, count = 100) {
  const [local, domain] = String(emailBase).split('@');
  const r = rng(20261207);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const between = (min, max, step = 100) => Math.round((min + r() * (max - min)) / step) * step;
  const usedNames = new Set();
  const out = [];
  for (let i = 1; i <= count; i++) {
    let name;
    do { name = `${pick(FIRST)} ${pick(LAST)}`; } while (usedNames.has(name));
    usedNames.add(name);
    // Every area gets at least one person, then the rest are spread across them.
    const locality = i <= LOCALITIES.length ? LOCALITIES[(i - 1) % LOCALITIES.length] : pick(LOCALITIES);
    const main = pick(SKILLS);
    const sameCat = SKILLS.filter((s) => s[0] === main[0] && s !== main);
    const extra = r() < 0.6 ? [pick(sameCat.length ? sameCat : SKILLS)] : [];
    const skills = [main, ...extra].map(([category, title, description, [lo, hi], duration, mode]) => ({
      category, title, description, price: between(lo, hi), duration, mode,
    }));
    const years = 2 + Math.floor(r() * 14);
    const tagline = pick(TAGLINES[main[0]]).replace('{y}', years).replace('{loc}', locality);
    out.push({
      name,
      email: `${local}+${String(i).padStart(3, '0')}@${domain}`,
      city: 'Bengaluru',
      locality,
      tagline,
      bio: `Hi, I'm ${name.split(' ')[0]}. I've been teaching for ${years} years and offer sessions in and around ${locality}${skills.some((s) => s.mode !== 'in_person') ? ', and online' : ''}. ${main[2]} Every session is shaped around what you want to achieve, and beginners are always welcome.`,
      languages: pick(LANGS),
      hue: Math.floor(r() * 360),
      interests: [],
      hours: pick(HOURS),
      skills,
    });
  }
  return out;
}
