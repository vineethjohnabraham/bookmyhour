// Local search pages: /yoga-classes/bengaluru, /city/bengaluru/hennur, /practice/pottery-classes …
// "Yoga teachers in Bengaluru" with the practitioners, an FAQ and related searches.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, icon, avatar, money, setMeta } from '../ui.js';

export async function landing(el) {
  const d = await api(`/landing?path=${encodeURIComponent(location.pathname)}`);
  setMeta({ title: d.title.replace(/ \| bookmyhour\.in$/, ''), description: d.desc });
  const cat = d.category ? state.meta.categories.find((c) => c.id === d.category) : null;

  el.innerHTML = `
  <div class="page-band"><div class="container">
    <nav class="crumbs" aria-label="Breadcrumb">${d.crumbs.map((c, i) => (i < d.crumbs.length - 1
      ? `<a href="${esc(c.href)}">${esc(c.name)}</a>` : `<span aria-current="page">${esc(c.name)}</span>`)).join('<span class="sep">›</span>')}</nav>
    <h1>${esc(d.h1)}</h1>
    <p>${esc(d.intro)}</p>
  </div></div>

  <div class="container landing">
    ${d.members.length ? `<div class="pgrid">${d.members.map((m, i) => `
      <a class="pcard" href="${esc(m.url)}" style="animation-delay:${Math.min(i, 12) * 40}ms">
        <div class="pcard-head">${avatar(m, 'lg')}
          <div style="min-width:0"><h3>${esc(m.name)}</h3><p>${icon('pin', 14)} ${esc([m.locality, m.city].filter(Boolean).join(', ') || 'Online')}</p></div>
        </div>
        ${cat ? `<span class="pcard-kicker c-${esc(cat.id)}">${icon(cat.id, 15)} ${esc(cat.name)}</span>` : ''}
        ${m.tagline ? `<p class="tagline">${esc(m.tagline)}</p>` : ''}
        <div class="tags">${m.titles.slice(0, 2).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}${m.titles.length > 2 ? `<span class="tag">+${m.titles.length - 2} more</span>` : ''}</div>
        <div class="pcard-foot">
          <span class="price">from<b>${money(m.from)}</b></span>
          ${m.review_count ? `<span class="rating">${icon('starFill', 15)} ${Number(m.rating).toFixed(1)} <small>(${m.review_count})</small></span>` : '<span class="muted small">New</span>'}
          <span class="pcard-go">${icon('arrowRight', 18)}</span>
        </div>
      </a>`).join('')}</div>`
    : `<div class="empty">${icon('search', 44)}<h3>No one here yet</h3><p class="muted">Be the first to offer this here.</p>
        <button class="btn btn-primary" data-auth="signup">Join free</button></div>`}

    ${d.faq.length ? `<section class="faq">
      <h2>Frequently asked questions</h2>
      ${d.faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}
    </section>` : ''}

    ${d.related.length ? `<section class="related">
      <h2>Related searches</h2>
      <div class="related-links">${d.related.map((r) => `<a href="${esc(r.href)}">${esc(r.label)} <small>${r.count}</small></a>`).join('')}</div>
    </section>` : ''}

    <div class="cta on-band landing-cta">
      <div>
        <h2>Offer ${esc(cat ? cat.name.toLowerCase() : 'sessions')}${d.city ? ` in ${esc(d.place)}` : ''}?</h2>
        <p>List your sessions for free and get booked by people nearby.</p>
      </div>
      ${state.me ? `<a class="btn btn-primary btn-lg" href="/profile">Add my sessions ${icon('arrowRight', 16, 'ic-go')}</a>`
        : `<button class="btn btn-primary btn-lg" data-auth="signup">Join for free ${icon('arrowRight', 16, 'ic-go')}</button>`}
    </div>
  </div>`;
}
