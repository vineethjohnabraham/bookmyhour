import { ABOUT_HTML } from '../legal-content.js';
import { api } from '../api.js';
import { state } from '../state.js';
import { $, esc, icon, avatar, memberCard, cat, money, stars, navigate } from '../ui.js';
import { art } from '../art.js';

export async function home(el) {
  const [{ members }, { reviews }, { pages: popular }, { societies }] = await Promise.all([
    api('/members?type=providers'), api('/reviews/featured'), api('/landing/popular').catch(() => ({ pages: [] })),
    api('/societies').catch(() => ({ societies: [] })),
  ]);
  const { categories, cities } = state.meta;
  const countFor = (id) => members.filter((m) => m.skills.some((s) => s.category === id)).length;
  const first = state.me ? state.me.name.split(' ')[0] : 'there';
  const star = members[0];
  const nextSkill = star?.skills[0];

  el.innerHTML = `
  <div class="hero">
    <div class="container">
      <h1>Book your hour. <em>Feel</em> the difference.</h1>
      <p class="lead">bookmyhour helps you find trainers, mentors, yoga teachers, tarot readers and sound healers near you, book a time that suits you, and chat with them once your booking is accepted.</p>
      <form class="search-bar" id="hero-search" role="search">
        <label>${icon('search', 19)}<span class="sr-only">What are you looking for?</span><input name="q" placeholder="Yoga, tarot, a name…"></label>
        <label>${icon('pin', 19)}<span class="sr-only">City</span><select name="city"><option value="">Any city</option>${cities.map((c) => `<option>${esc(c)}</option>`).join('')}</select></label>
        <button class="btn btn-primary">Search ${icon('arrowRight', 16, 'ic-go')}</button>
      </form>
    </div>

    <div class="hero-stage" aria-hidden="true">
      ${art.clock('a1')}${art.dumbbell('a2')}${art.tarot('a3')}${art.bowl('a4')}
      ${art.star('a5')}${art.star('a6')}${art.calendar('a7')}${art.chat('a8')}
      <div class="phone"><div class="phone-screen">
        <div class="phone-notch"></div>
        <div class="phone-top"><span class="logo-word">bookmy<b>hour</b></span>
          <span class="phone-icons"><span>${icon('search', 14)}</span><span>${icon('message', 14)}</span></span></div>
        <p class="phone-hi">Hi, ${esc(first)}!</p>
        <div class="phone-next"><small>Next session</small>
          <b>Tomorrow · 7:00 AM</b>
          <span>${esc(nextSkill?.title || 'Strength coaching')} with ${esc(star?.name.split(' ')[0] || 'Arjun')}</span></div>
        <div class="phone-actions"><span>${icon('calendar', 16)}</span><span>${icon('message', 16)}</span><span class="go">+ Book</span></div>
        <div class="phone-card">
          <div class="phone-card-head">Quick book <small>View all</small></div>
          <div class="phone-people">${members.slice(0, 5).map((m) => `<span>${avatar(m, 'md')}${esc(m.name.split(' ')[0])}</span>`).join('')}</div>
        </div>
      </div></div>
    </div>
  </div>

  <div class="overlap">
    <div class="container">
      <span class="eyebrow">Features</span>
      <div class="sec-head">
        <h2>Your wellbeing, booked in one place</h2>
        <p>From a first workout to a calming sound bath, bookmyhour makes finding and booking the right person simple, quick and friendly.</p>
      </div>
      <div class="features">
        <div class="feature"><h3>Book in seconds</h3><p>See real open times and request a slot, online or in person.</p>
          <div class="feature-art">${art.calendar('').replace('class="art ', 'style="width:150px;left:50%;bottom:-10px;margin-left:-95px" class="art ')}${art.clock('').replace('class="art ', 'style="width:92px;left:50%;bottom:70px;margin-left:30px" class="art ')}</div></div>
        <div class="feature"><h3>Chat once booked</h3><p>When your booking is accepted, chat directly with your practitioner to share details before you meet.</p>
          <div class="feature-art">${art.chat('').replace('class="art ', 'style="width:150px;left:50%;bottom:-6px;margin-left:-80px" class="art ')}${art.heart('').replace('class="art ', 'style="width:56px;left:50%;bottom:120px;margin-left:-110px" class="art ')}</div></div>
        <div class="feature"><h3>Real reviews</h3><p>Ratings from people who actually booked, so you choose with confidence.</p>
          <div class="feature-art">${art.badge('').replace('class="art ', 'style="width:140px;left:50%;bottom:-4px;margin-left:-70px" class="art ')}${art.star('').replace('class="art ', 'style="width:40px;left:50%;bottom:130px;margin-left:60px" class="art ')}</div></div>
      </div>

      <section>
        <span class="eyebrow">Practices</span>
        <div class="sec-head">
          <h2>What would you like to try?</h2>
          <a class="sec-link" href="/explore">See everyone ${icon('arrowRight', 17)}</a>
        </div>
        <div class="cat-grid">
          ${categories.map((c) => `
            <a class="cat c-${c.id}" href="/explore?category=${c.id}">
              <span class="cat-ic">${icon(c.id, 26)}</span>
              <b>${esc(c.name)}</b>
              <span>${esc(c.blurb)}</span>
              <span class="cat-foot">${countFor(c.id) ? `${countFor(c.id)} ${countFor(c.id) === 1 ? 'practitioner' : 'practitioners'}` : 'Coming soon'} ${icon('arrowRight', 16)}</span>
            </a>`).join('')}
        </div>
      </section>

      <section>
        <span class="eyebrow">Top rated</span>
        <div class="sec-head">
          <h2>Practitioners people love</h2>
          <a class="sec-link" href="/explore?type=providers">View all ${icon('arrowRight', 17)}</a>
        </div>
        <div class="pgrid">${members.slice(0, 6).map(memberCard).join('')}</div>
      </section>

      <section>
        <span class="eyebrow">Apartment societies</span>
        <div class="sec-head"><h2>Societies on bookmyhour</h2><a class="sec-link" href="/explore?view=societies">See all ${icon('arrowRight', 17)}</a><p>Residents book yoga, fitness, tuition, music and more with their neighbours. Each society's committee confirms who lives there.</p></div>
        ${societies.length ? `<div class="soc-grid">${societies.slice(0, 6).map((s) => `
          <a class="soc-card" href="/society/${esc(s.slug)}">
            <span class="soc-ic">${icon('home', 22)}</span>
            <span><b>${esc(s.name)}</b><small>${esc([s.locality, s.city].filter(Boolean).join(', '))}${s.members ? ` · ${s.members} resident${s.members === 1 ? '' : 's'}` : ''}</small></span>
            ${icon('arrowRight', 16)}
          </a>`).join('')}</div>` : ''}
        <p class="muted small">${societies.length ? "Don't see yours?" : "Live in an apartment society?"} <a href="/explore?view=societies">Add your society</a>. We check it, then you invite your neighbours.</p>
      </section>

      <section>
        <span class="eyebrow">How it works</span>
        <div class="sec-head"><h2>Start in three simple steps</h2><p>No apps to install and nothing to pay upfront. Just find, book and connect.</p></div>
        <div class="steps">
          <div class="step"><span class="step-no">01</span>${art.pin('')}<h3>Find</h3><p>Browse by practice, city and locality. Read stories and reviews.</p></div>
          <div class="step"><span class="step-no">02</span>${art.calendar('')}<h3>Book</h3><p>Pick a day and a free time. They confirm your request.</p></div>
          <div class="step"><span class="step-no">03</span>${art.chat('')}<h3>Connect</h3><p>Once they accept, message them directly and take it from there.</p></div>
        </div>
      </section>

      ${reviews.length ? `<section>
        <span class="eyebrow">Reviews</span>
        <div class="sec-head"><h2>Loved by our members</h2></div>
        <div class="quotes">
          ${reviews.map((r) => `<figure class="quote">
            ${stars(5, 16)}
            <blockquote>${esc(r.text)}</blockquote>
            <footer>${avatar({ name: r.client_name, photo: r.client_photo, avatar_hue: r.client_hue }, 'md')}
              <span><b>${esc(r.client_name)}</b>${esc(cat(r.category).name)} with <a class="link-btn" style="padding:0" href="/member/${r.provider_id}">${esc(r.provider_name)}</a></span></footer>
          </figure>`).join('')}
        </div>
      </section>` : ''}

      ${popular.length ? `<section class="popular">
        <div class="sec-head"><h2>Popular searches</h2></div>
        <div class="related-links">${popular.map((p) => `<a href="${esc(p.path)}">${esc(p.label)} <small>${p.count}</small></a>`).join('')}</div>
      </section>` : ''}

      <section class="about-app">${ABOUT_HTML}</section>

      <section>
        <div class="cta on-band">
          ${art.clock('cta-art')}${art.star('cta-art b')}
          <div>
            <h2>Got a skill? <em>Get booked.</em></h2>
            <p>Trainers, mentors, healers, readers and teachers list their sessions for free. From ${money(Math.min(...members.flatMap((m) => m.skills.map((s) => s.price))) || 0)} an hour.</p>
          </div>
          ${state.me
            ? `<a class="btn btn-primary btn-lg" href="/profile">Add my sessions ${icon('arrowRight', 16, 'ic-go')}</a>`
            : `<button class="btn btn-primary btn-lg" data-auth="signup">Join for free ${icon('arrowRight', 16, 'ic-go')}</button>`}
        </div>
      </section>
    </div>
  </div>`;

  $('#hero-search', el).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const p = new URLSearchParams();
    if (f.get('q')) p.set('q', f.get('q'));
    if (f.get('city')) p.set('city', f.get('city'));
    navigate(`/explore${p.size ? `?${p}` : ''}`);
  });
}
