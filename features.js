// What's new on BookMyHour: every member-facing feature, newest first. The admin page (Emails › What's new)
// lists these so the admin can tick several and email members about them.
//
// ➜ When you add a feature members will notice, add an entry here at the top.
//    id:    short and unique, never changed (it's how "already announced" is remembered)
//    date:  the day it went live (YYYY-MM-DD)
//    title: a few words; text: one or two friendly sentences for the email
//    url:   where the email's button should go (a page of the site)
//    for:   'all' | 'practitioners' | 'members' (people booking) | 'societies'
export const FEATURES = [
  { id: 'google-meet', date: '2026-12-16', for: 'all', url: '/bookings',
    title: 'Google Meet for online sessions',
    text: 'Every online session now comes with its own Google Meet link: in your calendar invite, your booking emails and on your Bookings page, with a one-tap "Join Google Meet" button.' },
  { id: 'booking-details', date: '2026-12-13', for: 'all', url: '/explore',
    title: 'Help your host prepare',
    text: 'When you book, you now tell your host what you would like from the session and a little about yourself (and can add your LinkedIn profile), so they come ready.' },
  { id: 'booked-before', date: '2026-12-13', for: 'members', url: '/explore',
    title: 'Your history with each person',
    text: 'Open the profile of someone you have booked to see every session you have had with them: when, what, and how it went.' },
  { id: 'message-emails', date: '2026-12-13', for: 'all', url: '/messages',
    title: 'Never miss a message',
    text: 'We now email you when someone messages you on BookMyHour, once per conversation, so your inbox stays calm.' },
  { id: 'rate-reminder', date: '2026-12-13', for: 'members', url: '/bookings?tab=mine',
    title: 'Rate a session in one tap',
    text: 'After each session we send a short email with a "Rate it" button that opens the rating straight away. Your stars help great teachers get found.' },
  { id: 'profile-posters', date: '2026-12-10', for: 'practitioners', url: '/profile',
    title: 'Make a poster of your profile',
    text: 'Turn your profile into a ready-to-share poster for WhatsApp, Instagram, LinkedIn and Facebook, with your photo, sessions, rating and booking link. Three looks to choose from, and we write the caption too.' },
  { id: 'society-photos', date: '2026-12-09', for: 'societies', url: '/explore?view=societies',
    title: 'Photos for your society',
    text: 'Society committees can now add a cover photo and a gallery, so residents recognise their society at a glance.' },
  { id: 'add-society', date: '2026-12-09', for: 'all', url: '/explore?view=societies',
    title: 'Add your apartment society',
    text: 'Live in an apartment society that is not on BookMyHour yet? Add it from Explore › Societies. Once we have checked it, you run it and invite your neighbours.' },
  { id: 'societies', date: '2026-12-09', for: 'all', url: '/explore?view=societies',
    title: 'Apartment societies',
    text: 'Book yoga, fitness, tuition, music and more with the talent in your own building. Your committee confirms who lives there, and you choose whether everyone or only your neighbours can see you.' },
  { id: 'area-list', date: '2026-12-09', for: 'all', url: '/profile',
    title: 'Pick your area in a second',
    text: 'Choosing your area is now instant, from our own list of cities and localities across India. Not listed? Add it and everyone can pick it.' },
  { id: 'mobile-login', date: '2026-12-09', for: 'all', url: '/',
    title: 'Log in with your mobile number',
    text: 'You can now log in with your mobile number as well as your email.' },
  { id: 'time-zones', date: '2026-12-09', for: 'all', url: '/explore',
    title: 'See times in your time zone',
    text: 'Abroad, or booking someone who is? Pick your time zone from the globe at the top and every session time shows in it.' },
  { id: 'points', date: '2026-12-09', for: 'all', url: '/profile#points',
    title: 'Points and levels',
    text: 'Every finished session earns points (100 for each half hour) for both of you, from Starter up to Platinum. Show them on your profile, or keep them to yourself.' },
  { id: 'repeat-bookings', date: '2026-12-07', for: 'members', url: '/explore',
    title: 'Book the same time every week',
    text: 'Book once, weekly or every two weeks, up to 12 sessions in one go, with every date in your calendar.' },
  { id: 'page-links', date: '2026-12-07', for: 'practitioners', url: '/profile#page-link',
    title: 'Your own page link',
    text: 'Get a short link like bookmyhour.in/your-name to share anywhere, so people can see your sessions and book you.' },
];
