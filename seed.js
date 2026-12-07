import './env.js';
// Sample members so the site looks alive on first run.
// `npm run seed` wipes the database and re-creates this sample data.
// Every sample account uses the password below (local demo data only).
process.env.TZ ||= 'Asia/Kolkata';

import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import { one, tx, resetData, closeDb, uploadDir } from './db.js';
import { todayStr, addDays, weekdayOf } from './time.js';

export const DEMO_PASSWORD = 'demo1234';

const WEEKDAYS = [1, 2, 3, 4, 5];
const MON_SAT = [1, 2, 3, 4, 5, 6];
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const WEEKENDS = [0, 6];

const PROVIDERS = [
  {
    name: 'Arjun Mehta', email: 'arjun@example.com', city: 'Bengaluru', locality: 'Indiranagar', hue: 12,
    tagline: 'Certified strength coach · 9 years helping people get stronger',
    bio: "I'm an ACE-certified personal trainer who believes fitness should feel good, not punishing. I coach complete beginners, busy professionals and athletes. Sessions are at my studio in Indiranagar, at your home nearby, or live on video.",
    languages: 'English, Hindi, Kannada', interests: ['yoga'],
    avail: [[MON_SAT, 6, 10], [WEEKDAYS, 17, 21]],
    skills: [
      ['fitness', '1:1 Strength & Fat-loss Coaching', 'A personalised workout with form correction, progress tracking and a simple plan to follow between sessions.', 1200, 60, 'both'],
      ['fitness', 'HIIT Bootcamp (small group)', 'High-energy interval training in a group of up to 6. Great for stamina and fun!', 600, 45, 'in_person'],
    ],
  },
  {
    name: 'Rhea Kapoor', email: 'rhea@example.com', city: 'Mumbai', locality: 'Bandra West', hue: 285,
    tagline: 'Intuitive tarot reader · Clarity with kindness',
    bio: 'Tarot has been my companion for over a decade. My readings are gentle, practical and focused on helping you make your own decisions with confidence. No fear-mongering, only clarity.',
    languages: 'English, Hindi', interests: ['meditation', 'sound'],
    avail: [[EVERY_DAY, 11, 20]],
    skills: [
      ['tarot', 'Love & Relationship Reading', 'Explore what is happening in your love life and where it might be heading.', 1500, 45, 'online'],
      ['tarot', 'Career Clarity Reading', 'Stuck at a crossroads? A focused spread on work, growth and timing.', 1800, 60, 'online'],
    ],
  },
  {
    name: 'Kabir Nair', email: 'kabir@example.com', city: 'Goa', locality: 'Assagao', hue: 190,
    tagline: 'Sound healer · Himalayan singing bowls & gongs',
    bio: 'Trained in Kathmandu and Rishikesh, I hold deeply relaxing sound baths using hand-beaten Himalayan bowls, gongs and chimes. Perfect for stress, sleep trouble and anyone who needs a reset.',
    languages: 'English, Malayalam, Hindi', interests: ['meditation'],
    avail: [[[2, 3, 4, 5, 6, 0], 8, 12], [[3, 5, 6], 16, 20]],
    skills: [
      ['sound', 'Himalayan Singing Bowl Bath', 'Lie back and let the vibrations of seven bowls melt the tension away.', 2000, 60, 'in_person'],
      ['sound', 'Online Sound Journey', 'A guided sound meditation you can join from your own bed. Headphones recommended.', 900, 45, 'online'],
    ],
  },
  {
    name: 'Meera Iyer', email: 'meera@example.com', city: 'Chennai', locality: 'Adyar', hue: 150,
    tagline: 'Hatha yoga teacher · Gentle classes for every body',
    bio: 'I have taught yoga for 15 years to students aged 8 to 80. My classes are slow, safe and full of modifications, so nobody gets left behind.',
    languages: 'English, Tamil', interests: ['sound'],
    avail: [[MON_SAT, 6, 9], [WEEKDAYS, 16, 19]],
    skills: [
      ['yoga', 'Hatha Yoga for Beginners', 'Build flexibility and calm with classic postures and breathing.', 700, 60, 'both'],
      ['meditation', 'Guided Breathwork', 'Simple pranayama techniques to calm your mind in under 30 minutes.', 500, 30, 'online'],
    ],
  },
  {
    name: 'Vikram Singh', email: 'vikram@example.com', city: 'Delhi', locality: 'Hauz Khas', hue: 0,
    tagline: 'Boxing coach & former state-level boxer',
    bio: 'Boxing is the best workout I know: cardio, strength and confidence in one. I teach complete beginners and teens as well as competitive fighters.',
    languages: 'Hindi, English, Punjabi', interests: [],
    avail: [[MON_SAT, 7, 11], [MON_SAT, 18, 21]],
    skills: [
      ['fitness', 'Boxing & Conditioning', 'Pad work, footwork and conditioning in a fun, safe session.', 1400, 60, 'in_person'],
    ],
  },
  {
    name: 'Zoya Sheikh', email: 'zoya@example.com', city: 'Hyderabad', locality: 'Banjara Hills', hue: 320,
    tagline: 'Tarot & Reiki practitioner · Healing with heart',
    bio: 'I combine tarot guidance with Reiki energy work to help you feel lighter and clearer. I am a certified Usui Reiki Master.',
    languages: 'Urdu, Hindi, English, Telugu', interests: ['yoga'],
    avail: [[[1, 3, 5, 6], 10, 18]],
    skills: [
      ['tarot', 'Full Life Spread', 'A deep 10-card reading covering love, career, health and spiritual growth.', 2000, 75, 'both'],
      ['reiki', 'Reiki Healing Session', 'A hands-on or distance session to restore balance and calm.', 1600, 60, 'both'],
    ],
  },
  {
    name: 'Rohan Das', email: 'rohan@example.com', city: 'Kolkata', locality: 'Salt Lake', hue: 225,
    tagline: 'Gong master & meditation guide',
    bio: 'After 20 years in IT, I found peace in sound. Now I share it through gong baths and meditation for beginners and seniors.',
    languages: 'Bengali, English, Hindi', interests: [],
    avail: [[[0, 2, 4, 6], 7, 11], [[1, 3, 5], 17, 20]],
    skills: [
      ['sound', 'Gong Bath Meditation', 'Deep, immersive gong vibrations for full-body relaxation.', 1600, 75, 'in_person'],
      ['meditation', 'Meditation for Seniors', 'A gentle, chair-friendly class focused on calm and better sleep.', 400, 45, 'both'],
    ],
  },
  {
    name: 'Priya Sharma', email: 'priya@example.com', city: 'Pune', locality: 'Koregaon Park', hue: 340,
    tagline: 'Dance fitness instructor · Sweat, smile, repeat',
    bio: "Bollywood beats + fitness = my happy place. I also coach new mothers safely through pre and post natal fitness. You don't need to know how to dance, just come!",
    languages: 'Hindi, Marathi, English', interests: ['yoga', 'meditation'],
    avail: [[WEEKDAYS, 9, 13], [WEEKENDS, 10, 14]],
    skills: [
      ['dance', 'Bollywood Dance Fitness', 'Burn calories dancing to your favourite Bollywood hits.', 800, 60, 'both'],
      ['fitness', 'Pre & Post Natal Fitness', 'Safe, doctor-friendly workouts for expecting and new mothers.', 1300, 45, 'both'],
    ],
  },
  {
    name: 'Dev Malhotra', email: 'dev@example.com', city: 'Gurugram', locality: 'Golf Course Road', hue: 32,
    tagline: 'Mobility & strength for 50+ · Move better, live better',
    bio: 'I specialise in training older adults: balance, joint health and everyday strength. Patient, careful and always fun.',
    languages: 'Hindi, English', interests: [],
    avail: [[MON_SAT, 8, 12], [[1, 3, 5], 16, 19]],
    skills: [
      ['fitness', 'Senior Mobility & Strength', 'Low-impact exercises to improve balance, posture and confidence.', 1000, 45, 'both'],
    ],
  },
  {
    name: 'Tara Fernandes', email: 'tara@example.com', city: 'Goa', locality: 'Panjim', hue: 265,
    tagline: 'Tarot + astrology readings under the Goan sky',
    bio: 'I read tarot alongside your birth chart for a fuller picture of where you are and where you are heading.',
    languages: 'English, Konkani, Hindi', interests: ['sound', 'dance'],
    avail: [[EVERY_DAY, 14, 21]],
    skills: [
      ['tarot', 'Tarot + Astrology Combo', 'A combined reading using your birth chart and a tarot spread.', 2200, 75, 'online'],
      ['tarot', 'Quick Question Reading', 'One burning question, one focused 3-card answer.', 600, 30, 'online'],
    ],
  },
  {
    name: 'Aisha Khan', email: 'aisha@example.com', city: 'Bengaluru', locality: 'Koramangala', hue: 172,
    tagline: 'Vinyasa yoga & crystal bowl healing',
    bio: 'Energetic flows in the morning, crystal bowls in the evening. I love helping busy people find both strength and stillness.',
    languages: 'English, Hindi, Urdu', interests: ['tarot'],
    avail: [[WEEKDAYS, 6, 9], [[2, 4, 6], 18, 21]],
    skills: [
      ['yoga', 'Power Vinyasa Flow', 'A dynamic, sweaty flow that builds strength and focus.', 900, 60, 'both'],
      ['sound', 'Crystal Bowl Healing', 'Soothing crystal bowl tones to unwind your nervous system.', 1700, 60, 'in_person'],
    ],
  },
  {
    name: 'Sameer Joshi', email: 'sameer@example.com', city: 'Ahmedabad', locality: 'Satellite', hue: 205,
    tagline: 'Mindfulness coach for stress & anxiety',
    bio: 'I teach practical mindfulness you can actually use at work and home. Clients include students, doctors and CEOs.',
    languages: 'Gujarati, Hindi, English', interests: ['yoga'],
    avail: [[WEEKDAYS, 19, 22], [WEEKENDS, 9, 13]],
    skills: [
      ['meditation', 'Mindfulness for Stress', 'Learn simple techniques to handle stress in daily life.', 600, 45, 'online'],
    ],
  },
  {
    name: 'Nandini Rao', email: 'nandini@example.com', city: 'Hyderabad', locality: 'Jubilee Hills', hue: 48,
    tagline: 'Kids fitness & Kathak teacher',
    bio: 'I make movement magical for kids aged 5-14 with games, dance and lots of laughter. I also teach Kathak basics to all ages.',
    languages: 'Telugu, Hindi, English', interests: [],
    avail: [[WEEKDAYS, 16, 19], [WEEKENDS, 9, 12]],
    skills: [
      ['fitness', 'Kids Fitness & Fun', 'Games-based fitness that builds coordination and confidence.', 500, 45, 'in_person'],
      ['dance', 'Kathak Basics', 'Footwork, hand gestures and rhythm: the beautiful basics of Kathak.', 900, 60, 'both'],
    ],
  },
  {
    name: 'Ishaan Verma', email: 'ishaan@example.com', city: 'Jaipur', locality: 'C-Scheme', hue: 300,
    tagline: 'Distance Reiki & tarot guidance',
    bio: 'Reiki works wherever you are. I offer distance healing and tarot sessions for people across India and abroad.',
    languages: 'Hindi, English', interests: ['sound'],
    avail: [[EVERY_DAY, 10, 13], [EVERY_DAY, 19, 22]],
    skills: [
      ['reiki', 'Distance Reiki Healing', 'Relax at home while I send healing energy your way. Includes a short follow-up call.', 1100, 45, 'online'],
      ['tarot', 'Yes/No + Guidance Reading', 'Clear answers with practical guidance.', 700, 30, 'online'],
    ],
  },
  {
    name: 'Kavya Iyer', email: 'kavya@example.com', city: 'Hyderabad', locality: 'Gachibowli', hue: 30,
    tagline: 'Product leader & career mentor · 15 years in tech',
    bio: 'I have hired and grown dozens of people in product and engineering. I help students, early-career folks and first-time founders with career moves, interviews, resumes and building a startup idea. Honest, practical and encouraging.',
    languages: 'English, Tamil, Telugu', interests: ['meditation'],
    avail: [[WEEKDAYS, 19, 22], [WEEKENDS, 10, 14]],
    skills: [
      ['mentoring', 'Career Mentoring (1:1)', 'Plan your next move, prepare for interviews and get unstuck, with a clear action list after every call.', 1500, 60, 'online'],
      ['mentoring', 'Startup Founder Office Hours', 'Talk through your idea, customers, pricing or first hires with someone who has built products from zero.', 2500, 60, 'both'],
      ['mentoring', 'Resume & LinkedIn Review', 'A detailed review of your resume and profile, live together, so you leave with a sharper version.', 900, 45, 'online'],
    ],
  },
];

const LEARNERS = [
  { name: 'Ananya Gupta', email: 'ananya@example.com', city: 'Bengaluru', locality: 'HSR Layout', hue: 330,
    tagline: 'Software engineer getting back into fitness', bio: 'Looking for a strength coach and curious about sound healing!',
    languages: 'English, Hindi', interests: ['fitness', 'tarot', 'sound'] },
  { name: 'Rahul Menon', email: 'rahul@example.com', city: 'Kochi', locality: 'Kakkanad', hue: 100,
    tagline: 'Want to fix my back pain with yoga', bio: '', languages: 'Malayalam, English', interests: ['yoga', 'fitness'] },
  { name: 'Sunita Agarwal', email: 'sunita@example.com', city: 'Delhi', locality: 'Vasant Kunj', hue: 20,
    tagline: 'Retired teacher, 64 · exploring meditation & sound', bio: '', languages: 'Hindi, English', interests: ['meditation', 'sound', 'yoga'] },
  { name: 'Farhan Ali', email: 'farhan@example.com', city: 'Mumbai', locality: 'Andheri', hue: 240,
    tagline: 'Curious about tarot, love to dance', bio: '', languages: 'Hindi, English', interests: ['tarot', 'dance'] },
];

const REVIEW_TEXTS = [
  [5, 'Absolutely wonderful session. I felt so welcome and left with a big smile!'],
  [5, 'Professional, warm and really knows their craft. Booking again next week.'],
  [4, 'Very good session, learned a lot. Would love it to be a little longer.'],
  [5, 'Exceeded my expectations. Highly recommend to friends and family.'],
  [5, 'So patient and kind. My mother (68) joined too and loved it.'],
  [4, 'Great energy and easy to talk to. Will definitely come back.'],
];

async function insertUser(run, u, hash, isProvider) {
  const r = await run(
    `INSERT INTO users (name, email, password_hash, tagline, bio, city, locality, languages, interests, avatar_hue, is_provider, email_verified, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    u.name, u.email, hash, u.tagline, u.bio, u.city, u.locality, u.languages, u.interests.join(','), u.hue, isProvider ? 1 : 0,
    new Date(Date.now() - Math.floor(Math.random() * 300) * 864e5).toISOString().slice(0, 19) + 'Z',
  );
  return r.insertId;
}

const nextDateOn = (from, weekdays) => {
  let d = from;
  for (let i = 0; i < 14 && !weekdays.includes(weekdayOf(d)); i++) d = addDays(d, 1);
  return d;
};
const ago = (min) => new Date(Date.now() - min * 60000).toISOString().slice(0, 19) + 'Z';

async function seed() {
  const hash = bcrypt.hashSync(DEMO_PASSWORD, 10);
  const today = todayStr();

  await tx(async ({ run }) => {
    const learnerIds = [];
    for (const u of LEARNERS) learnerIds.push(await insertUser(run, u, hash, false));
    const providers = [];
    for (const [i, p] of PROVIDERS.entries()) {
      const id = await insertUser(run, p, hash, true);
      for (const [days, s, e] of p.avail) for (const d of days) {
        await run('INSERT INTO availability (user_id, weekday, start_hour, end_hour) VALUES (?, ?, ?, ?)', id, d, s, e);
      }
      const skillIds = [];
      for (const [category, title, description, price, duration, mode] of p.skills) {
        skillIds.push((await run(
          'INSERT INTO skills (user_id, category, title, description, price, duration, mode) VALUES (?, ?, ?, ?, ?, ?, ?)',
          id, category, title, description, price, duration, mode)).insertId);
      }

      // Past sessions with reviews
      const n = 2 + (i % 4);
      for (let j = 0; j < n; j++) {
        const skillIdx = j % p.skills.length;
        const [, , , price, duration, mode] = p.skills[skillIdx];
        const clientId = learnerIds[(i + j) % learnerIds.length];
        const date = addDays(today, -(5 + j * 9 + i));
        const start = p.avail[0][1] * 60;
        const b = await run(`INSERT INTO bookings (skill_id, provider_id, client_id, date, start_min, end_min, mode, price, status)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'confirmed')`,
          skillIds[skillIdx], id, clientId, date, start, start + duration, mode === 'both' ? 'in_person' : mode, price);
        const [rating, text] = REVIEW_TEXTS[(i * 3 + j) % REVIEW_TEXTS.length];
        await run('INSERT INTO reviews (booking_id, provider_id, client_id, rating, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          b.insertId, id, clientId, rating, text, `${date}T12:00:00Z`);
      }
      providers.push({ id, skillIds, p });
    }

    // Demo conversations and upcoming bookings for Ananya
    const ananya = learnerIds[0];
    const [arjun, rhea, kabir] = providers;

    const d1 = nextDateOn(addDays(today, 1), MON_SAT);
    await run(`INSERT INTO bookings (skill_id, provider_id, client_id, date, start_min, end_min, mode, price, note, status)
         VALUES (?, ?, ?, ?, ?, ?, 'in_person', 1200, 'First session, please go easy on me!', 'confirmed')`,
      arjun.skillIds[0], arjun.id, ananya, d1, 7 * 60, 8 * 60);

    const d2 = addDays(today, 3);
    await run(`INSERT INTO bookings (skill_id, provider_id, client_id, date, start_min, end_min, mode, price, note, status)
         VALUES (?, ?, ?, ?, ?, ?, 'online', 1800, 'Thinking about switching jobs.', 'pending')`,
      rhea.skillIds[1], rhea.id, ananya, d2, 18 * 60, 19 * 60);

    const msg = (from, to, body, minAgo, kind = 'text', read = 1) =>
      run('INSERT INTO messages (from_id, to_id, body, kind, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?)', from, to, body, kind, read, ago(minAgo));

    await msg(ananya, arjun.id, 'Hi Arjun! I have not worked out in 2 years. Is your 1:1 coaching okay for total beginners?', 2900);
    await msg(arjun.id, ananya, "Absolutely! Most of my clients start from zero. We'll begin with basics and build up slowly.", 2880);
    await msg(ananya, arjun.id, 'Amazing. Booking a session now!', 2870);
    await msg(ananya, arjun.id, 'Booking request: 1:1 Strength & Fat-loss Coaching', 2860, 'booking');
    await msg(arjun.id, ananya, 'Booking confirmed: 1:1 Strength & Fat-loss Coaching. See you then!', 2700, 'booking');
    await msg(arjun.id, ananya, 'Bring water and comfortable shoes. Looking forward to it!', 2690);

    await msg(ananya, kabir.id, 'Hello! Do you have sound baths for people who have never tried one?', 400);
    await msg(kabir.id, ananya, 'Hi Ananya! Yes, most people who come are first-timers. You just lie down and relax.', 45, 'text', 0);
    await msg(kabir.id, ananya, 'If you are ever in Goa, do drop by. I also have an online sound journey.', 44, 'text', 0);

    await msg(learnerIds[2], providers[6].id, 'Namaste Rohan ji, is the seniors class okay if I have knee pain?', 1500);
    await msg(providers[6].id, learnerIds[2], 'Namaste! Yes, the whole class can be done seated on a chair.', 1400);
  });
}

/** Adds the sample members to an empty database (not in production unless SEED_DEMO=true). */
export const demoEnabled = () => (process.env.SEED_DEMO ? process.env.SEED_DEMO === 'true' : process.env.NODE_ENV !== 'production');

export async function seedIfEmpty() {
  if (!demoEnabled() || (await one('SELECT COUNT(*) AS n FROM users')).n > 0) return false;
  await seed();
  return true;
}

export async function resetAndSeed() {
  for (const f of fs.readdirSync(uploadDir)) fs.rmSync(path.join(uploadDir, f), { force: true });
  await resetData();
  await seed();
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  await resetAndSeed();
  console.log(`🌱 Reset the database with ${PROVIDERS.length + LEARNERS.length} sample members. Demo password: ${DEMO_PASSWORD}`);
  await closeDb();
}
