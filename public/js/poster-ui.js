// "Make a poster": a 1080 × 1350 social-media poster of a practitioner (photo, name, sessions,
// rating, booking link and the BookMyHour logo), drawn in the browser. Three looks to pick from.
import { api } from './api.js';
import { $, esc, icon, openModal, toast } from './ui.js';
import { pageUrl } from './handle-ui.js';

const W = 1080, H = 1350;
const FONT = '"Plus Jakarta Sans", system-ui, sans-serif';
const C = { ink: '#0e0f12', blue: '#1f5eff', blueText: '#1a4fd6', yellow: '#ffc83d', amber: '#f2a200', muted: '#5d6478', soft: '#eef2ff', white: '#ffffff' };

export const TEMPLATES = [
  { id: 'royal', name: 'Royal', hint: 'Blue frame, round photo' },
  { id: 'sunny', name: 'Sunny', hint: 'Yellow, photo print' },
  { id: 'night', name: 'Night', hint: 'Dark and bold' },
];

// ---------- drawing helpers ----------
const font = (w, px) => `${w} ${px}px ${FONT}`;
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
/** Text wrapped to `maxW`, at most `lines` lines (the last one ends in … if cut). Returns the y after it. */
function wrap(ctx, text, x, y, maxW, lineH, lines = 2, align = 'left') {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const out = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width <= maxW || !cur) cur = t;
    else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  const shown = out.slice(0, lines);
  if (out.length > lines) {
    let last = shown[lines - 1];
    while (last && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
    shown[lines - 1] = `${last.trim()}…`;
  }
  ctx.textAlign = align;
  shown.forEach((l, i) => ctx.fillText(l, x, y + i * lineH));
  ctx.textAlign = 'left';
  return y + shown.length * lineH;
}
/** Fit one line of text into maxW by shrinking the font (down to minPx). */
function fitText(ctx, text, weight, px, minPx, maxW) {
  let s = px;
  do { ctx.font = font(weight, s); s -= 2; } while (ctx.measureText(text).width > maxW && s >= minPx);
  return s + 2;
}
function loadImg(src) {
  return new Promise((ok) => {
    if (!src) return ok(null);
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => ok(null);
    i.src = src;
  });
}
const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
/** Their photo (or coloured initials) clipped to a circle or rounded square. */
function photo(ctx, img, m, x, y, size, { round = true, radius = 40 } = {}) {
  ctx.save();
  if (round) { ctx.beginPath(); ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2); } else rr(ctx, x, y, size, size, radius);
  ctx.clip();
  if (img) {
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, x, y, size, size);
  } else {
    const hue = Number.isFinite(Number(m.avatar_hue)) ? Number(m.avatar_hue) % 360 : 25;
    ctx.fillStyle = `hsl(${hue} 85% 86%)`; ctx.fillRect(x, y, size, size);
    ctx.fillStyle = `hsl(${hue} 55% 32%)`; ctx.font = font(800, size * 0.36); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(initials(m.name), x + size / 2, y + size / 2 + size * 0.02);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();
}
/** The BookMyHour logo: clock mark + "BookMyHour.in". */
function logo(ctx, x, y, h, { word = C.ink, hour = C.blueText, dot = C.muted } = {}) {
  const r = h / 2;
  ctx.fillStyle = C.amber; ctx.beginPath(); ctx.arc(x + r, y + r + h * 0.05, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = C.yellow; ctx.beginPath(); ctx.arc(x + r, y + r, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = C.ink; ctx.lineWidth = h * 0.09; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(x + r, y + r * 0.47); ctx.lineTo(x + r, y + r); ctx.lineTo(x + r * 1.33, y + r * 1.2); ctx.stroke();
  let tx = x + h * 1.25;
  const base = y + h * 0.78;
  ctx.font = font(800, h * 0.82);
  ctx.fillStyle = word; ctx.fillText('BookMy', tx, base); tx += ctx.measureText('BookMy').width;
  ctx.fillStyle = hour; ctx.fillText('Hour', tx, base); tx += ctx.measureText('Hour').width;
  ctx.font = font(700, h * 0.42); ctx.fillStyle = dot; ctx.fillText('.in', tx + 2, base);
}
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const sessionLine = (s) => `${money(s.price)} · ${s.duration} min${s.mode === 'online' ? ' · Online' : s.mode === 'in_person' ? ' · In person' : ''}`;
function stars(ctx, x, y, size, rating, color) {
  const full = Math.round(Number(rating) || 0);
  for (let i = 0; i < 5; i++) {
    const cx = x + i * size * 1.15 + size / 2, cy = y + size / 2;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5, rad = k % 2 ? size * 0.22 : size * 0.5;
      ctx[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fillStyle = i < full ? color : 'rgba(150,150,160,.35)'; ctx.fill();
  }
  return x + 5 * size * 1.15;
}
const place = (m) => [m.locality, m.city].filter(Boolean).join(', ');
const shortLink = (m) => pageUrl(m).replace(/^https?:\/\//, '');

// ---------- templates ----------
const DRAW = {
  /** Royal: blue frame, white card, round photo with a yellow ring, sessions list, dark link band. */
  royal(ctx, m, img) {
    ctx.fillStyle = C.blue; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.beginPath(); ctx.arc(980, 120, 260, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.white; rr(ctx, 40, 40, W - 80, H - 80, 48); ctx.fill();
    logo(ctx, 92, 92, 56);
    ctx.font = font(700, 26); const pill = 'Book a session';
    const pw = ctx.measureText(pill).width + 48;
    ctx.fillStyle = '#fff3cf'; rr(ctx, W - 92 - pw, 92, pw, 56, 28); ctx.fill();
    ctx.fillStyle = '#7a5200'; ctx.fillText(pill, W - 92 - pw + 24, 129);
    // photo with ring
    ctx.fillStyle = C.yellow; ctx.beginPath(); ctx.arc(W / 2, 380, 178, 0, Math.PI * 2); ctx.fill();
    photo(ctx, img, m, W / 2 - 162, 218, 324);
    ctx.fillStyle = C.ink; const np = fitText(ctx, m.name, 800, 76, 46, W - 200);
    ctx.font = font(800, np); ctx.textAlign = 'center'; ctx.fillText(m.name, W / 2, 640); ctx.textAlign = 'left';
    ctx.font = font(500, 30); ctx.fillStyle = C.muted;
    let y = wrap(ctx, m.tagline || (m.skills[0] ? m.skills[0].title : ''), W / 2, 690, W - 240, 40, 2, 'center');
    const meta = [place(m), m.review_count ? `${Number(m.rating).toFixed(1)}★ from ${m.review_count} review${m.review_count === 1 ? '' : 's'}` : ''].filter(Boolean).join('  ·  ');
    if (meta) { ctx.font = font(600, 26); ctx.fillStyle = C.blueText; ctx.textAlign = 'center'; ctx.fillText(meta, W / 2, y + 4); ctx.textAlign = 'left'; y += 36; }
    // sessions (up to three, as many as fit above the link band)
    y = Math.max(y + 14, 800);
    for (const s of m.skills.slice(0, 3)) {
      if (y + 80 > H - 256) break;
      ctx.fillStyle = C.soft; rr(ctx, 110, y, W - 220, 80, 22); ctx.fill();
      const priceTxt = sessionLine(s);
      ctx.font = font(600, 26); const pw2 = ctx.measureText(priceTxt).width;
      ctx.fillStyle = C.ink; ctx.font = font(700, 31); wrap(ctx, s.title, 140, y + 51, W - 220 - 90 - pw2, 36, 1);
      ctx.font = font(600, 26); ctx.fillStyle = C.blueText; ctx.textAlign = 'right'; ctx.fillText(priceTxt, W - 140, y + 50); ctx.textAlign = 'left';
      y += 92;
    }
    // link band
    ctx.fillStyle = C.ink; rr(ctx, 40, H - 250, W - 80, 210, 48); ctx.fill(); ctx.fillRect(40, H - 250, W - 80, 60);
    ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.font = font(600, 28); ctx.fillText('Book me in a minute on', 92, H - 172);
    ctx.fillStyle = C.yellow; const lp = fitText(ctx, shortLink(m), 800, 54, 30, W - 184); ctx.font = font(800, lp); ctx.fillText(shortLink(m), 92, H - 106);
  },

  /** Sunny: yellow, the photo as a tilted print, sessions as white chips, link in a dark pill. */
  sunny(ctx, m, img) {
    ctx.fillStyle = C.yellow; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.arc(120, 1230, 300, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(1010, 90, 200, 0, Math.PI * 2); ctx.fill();
    // the yellow clock would vanish on yellow: the logo sits on a white badge
    ctx.font = font(800, 58 * 0.82); const lw = 58 * 1.25 + ctx.measureText('BookMyHour').width + 40;
    ctx.fillStyle = C.white; rr(ctx, 52, 56, lw + 48, 90, 45); ctx.fill();
    logo(ctx, 76, 72, 58, { word: C.ink, hour: C.blueText, dot: C.muted });
    // the print
    ctx.save(); ctx.translate(W - 300, 400); ctx.rotate(0.05);
    ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 18;
    ctx.fillStyle = C.white; rr(ctx, -230, -230, 460, 520, 26); ctx.fill(); ctx.shadowColor = 'transparent';
    photo(ctx, img, m, -200, -200, 400, { round: false, radius: 16 });
    ctx.fillStyle = C.ink; ctx.font = font(700, 26); ctx.textAlign = 'center'; ctx.fillText(m.city || 'BookMyHour.in', 0, 255); ctx.textAlign = 'left';
    ctx.restore();
    // text column
    ctx.fillStyle = '#5b4a00'; ctx.font = font(700, 28); ctx.fillText('BOOK AN HOUR WITH', 72, 240);
    // the name fits beside the print: shrink it until its longest word fits
    const longest = String(m.name).split(/\s+/).sort((a, b) => b.length - a.length)[0] || '';
    const np = fitText(ctx, longest, 800, 84, 52, 440);
    ctx.fillStyle = C.ink; ctx.font = font(800, np);
    const nameEnd = wrap(ctx, m.name, 72, 330, 450, np * 1.08, 3);
    ctx.font = font(500, 30); ctx.fillStyle = '#3b3000';
    let y = wrap(ctx, m.tagline || '', 72, nameEnd + 10, 450, 40, 2);
    if (m.review_count) { const sx = stars(ctx, 72, y + 4, 30, m.rating, C.ink); ctx.font = font(700, 26); ctx.fillStyle = C.ink; ctx.fillText(`${Number(m.rating).toFixed(1)} (${m.review_count})`, sx + 12, y + 30); y += 44; }
    // sessions as chips, below whatever came before, as many as fit above the link
    y = Math.max(780, y + 64);
    ctx.fillStyle = C.ink; ctx.font = font(800, 34); ctx.fillText('Sessions', 72, y); y += 30;
    for (const s of m.skills.slice(0, 3)) {
      if (y + 96 > H - 210) break;
      ctx.fillStyle = C.white; rr(ctx, 72, y, W - 144, 96, 48); ctx.fill();
      ctx.fillStyle = C.ink; ctx.font = font(700, 32);
      ctx.font = font(600, 26); const pt = sessionLine(s); const pw = ctx.measureText(pt).width;
      ctx.font = font(700, 32); wrap(ctx, s.title, 116, y + 60, W - 144 - 130 - pw, 36, 1);
      ctx.font = font(600, 26); ctx.fillStyle = C.blueText; ctx.textAlign = 'right'; ctx.fillText(pt, W - 116, y + 59); ctx.textAlign = 'left';
      y += 112;
    }
    // link pill
    ctx.fillStyle = C.ink; rr(ctx, 72, H - 190, W - 144, 120, 60); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = font(600, 24); ctx.fillText('Book now', 124, H - 140);
    ctx.fillStyle = C.yellow; const lp = fitText(ctx, shortLink(m), 800, 44, 26, W - 260); ctx.font = font(800, lp); ctx.fillText(shortLink(m), 124, H - 94);
  },

  /** Night: dark background with soft blue and yellow glows, big name, sessions with yellow ticks. */
  night(ctx, m, img) {
    ctx.fillStyle = '#0b0d14'; ctx.fillRect(0, 0, W, H);
    const glow = (x, y, r, col) => { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); };
    glow(900, 260, 520, 'rgba(61,116,255,.55)'); glow(120, 1200, 520, 'rgba(255,200,61,.28)');
    logo(ctx, 72, 72, 54, { word: C.white, hour: '#8fb0ff', dot: 'rgba(255,255,255,.6)' });
    // photo, top right, with a gradient ring
    const ring = ctx.createLinearGradient(640, 170, 1010, 540); ring.addColorStop(0, C.yellow); ring.addColorStop(1, '#3d74ff');
    ctx.fillStyle = ring; ctx.beginPath(); ctx.arc(822, 360, 196, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b0d14'; ctx.beginPath(); ctx.arc(822, 360, 184, 0, Math.PI * 2); ctx.fill();
    photo(ctx, img, m, 822 - 172, 360 - 172, 344);
    ctx.fillStyle = C.yellow; ctx.font = font(700, 28); ctx.fillText('Book an hour with', 72, 250);
    const longest = String(m.name).split(/\s+/).sort((a, b) => b.length - a.length)[0] || '';
    const np = fitText(ctx, longest, 800, 86, 52, 540);
    ctx.fillStyle = C.white; ctx.font = font(800, np);
    const nameEnd = wrap(ctx, m.name, 72, 345, 560, 92, 3);
    ctx.font = font(500, 30); ctx.fillStyle = 'rgba(255,255,255,.72)';
    let y = wrap(ctx, m.tagline || '', 72, Math.max(nameEnd + 6, 600), W - 144, 42, 2);
    const meta = [place(m), m.review_count ? `★ ${Number(m.rating).toFixed(1)} · ${m.review_count} review${m.review_count === 1 ? '' : 's'}` : ''].filter(Boolean).join('   ·   ');
    if (meta) { ctx.font = font(600, 26); ctx.fillStyle = '#8fb0ff'; ctx.fillText(meta, 72, y + 4); y += 30; }
    y = Math.max(y + 50, 760);
    ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(72, y - 30); ctx.lineTo(W - 72, y - 30); ctx.stroke();
    for (const s of m.skills.slice(0, 3)) {
      ctx.fillStyle = C.yellow; ctx.beginPath(); ctx.arc(92, y + 18, 18, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = C.ink; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(83, y + 18); ctx.lineTo(90, y + 25); ctx.lineTo(102, y + 11); ctx.stroke();
      ctx.fillStyle = C.white; ctx.font = font(700, 36); wrap(ctx, s.title, 136, y + 30, W - 220, 40, 1);
      ctx.fillStyle = 'rgba(255,255,255,.65)'; ctx.font = font(500, 26); ctx.fillText(sessionLine(s), 136, y + 70);
      y += 120;
    }
    // link block
    ctx.fillStyle = C.yellow; rr(ctx, 72, H - 210, W - 144, 140, 32); ctx.fill();
    ctx.fillStyle = '#5b4a00'; ctx.font = font(700, 24); ctx.fillText('BOOK ME ON', 112, H - 156);
    ctx.fillStyle = C.ink; const lp = fitText(ctx, shortLink(m), 800, 48, 26, W - 224); ctx.font = font(800, lp); ctx.fillText(shortLink(m), 112, H - 102);
  },
};

/** Draw one template for this member onto a new 1080 × 1350 canvas. */
export async function drawPoster(templateId, m, img) {
  await Promise.all(['800 80px', '700 30px', '600 26px', '500 30px'].map((f) => document.fonts?.load(`${f} "Plus Jakarta Sans"`).catch(() => {})));
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  (DRAW[templateId] || DRAW.royal)(ctx, m, img);
  return c;
}

const caption = (m, mine) => {
  const s = m.skills.slice(0, 3).map((k) => `• ${k.title} (${money(k.price)}, ${k.duration} min)`).join('\n');
  return `${mine ? 'Book a session with me' : `Book a session with ${m.name}`} on BookMyHour.in 🙌\n\n${s}\n\n👉 ${pageUrl(m)}\n\n#BookMyHour #BookYourHour`;
};

/** The poster maker: pick a look, then download or share the image, and copy a caption. */
export async function openPosterMaker(memberId, { mine = true } = {}) {
  const modal = openModal(`<h2>${icon('camera', 22)} ${mine ? 'Your poster' : 'Poster'}</h2>
    <p class="muted">Share it on WhatsApp, Instagram, LinkedIn or Facebook. It has your photo, sessions and booking link.</p>
    <div class="poster-maker"><p class="muted">Getting your details…</p></div>`, { wide: true });
  const box = $('.poster-maker', modal.el);
  let m;
  try { ({ member: m } = await api(`/members/${memberId}`)); } catch (e) { box.innerHTML = `<p class="place-status bad">${esc(e.message)}</p>`; return; }
  if (!m.skills?.length) {
    box.innerHTML = '<p class="muted">Add a session first (title, price and length) so your poster has something to show.</p><a class="btn btn-primary" href="/profile#my-sessions">Add a session</a>';
    return;
  }
  const img = await loadImg(/^\/uploads\/[\w-]+\.jpg$/.test(m.photo || '') ? m.photo : '');
  let current = TEMPLATES[0].id;
  box.innerHTML = `
    <div class="pm-grid">
      <div class="pm-preview"><canvas aria-label="Poster preview"></canvas></div>
      <div class="pm-side">
        <p class="label">Choose a look</p>
        <div class="pm-choices">${TEMPLATES.map((t) => `<button type="button" class="pm-choice" data-t="${t.id}" aria-pressed="false"><canvas></canvas><b>${t.name}</b><small>${t.hint}</small></button>`).join('')}</div>
        ${img ? '' : '<p class="muted small">Tip: add a profile photo for a better poster. Your initials show for now.</p>'}
        <div class="pm-actions">
          <button type="button" class="btn btn-primary" id="pm-download">${icon('arrowRight', 16)} Download image</button>
          <button type="button" class="btn" id="pm-share">${icon('send', 16)} Share</button>
        </div>
        <label class="field"><span>Caption to paste with it</span><textarea id="pm-caption" rows="6">${esc(caption(m, mine))}</textarea></label>
        <button type="button" class="btn btn-sm" id="pm-copy">${icon('copy', 16)} Copy caption</button>
      </div>
    </div>`;
  const preview = $('.pm-preview canvas', box);
  const canvases = {};
  for (const t of TEMPLATES) canvases[t.id] = await drawPoster(t.id, m, img);
  // small previews on the choice buttons
  box.querySelectorAll('.pm-choice').forEach((b) => {
    const c = b.querySelector('canvas'); c.width = 216; c.height = 270;
    c.getContext('2d').drawImage(canvases[b.dataset.t], 0, 0, 216, 270);
    b.addEventListener('click', () => show(b.dataset.t));
  });
  function show(id) {
    current = id;
    preview.width = W; preview.height = H;
    preview.getContext('2d').drawImage(canvases[id], 0, 0);
    box.querySelectorAll('.pm-choice').forEach((b) => { b.classList.toggle('active', b.dataset.t === id); b.setAttribute('aria-pressed', String(b.dataset.t === id)); });
  }
  show(current);
  const fileName = () => `bookmyhour-${(m.handle || m.name).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${current}.png`;
  const blob = () => new Promise((ok) => canvases[current].toBlob(ok, 'image/png'));
  $('#pm-download', box).addEventListener('click', async () => {
    const url = URL.createObjectURL(await blob());
    const a = document.createElement('a'); a.href = url; a.download = fileName(); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('Poster downloaded', 'ok');
  });
  $('#pm-share', box).addEventListener('click', async () => {
    const file = new File([await blob()], fileName(), { type: 'image/png' });
    const text = $('#pm-caption', box).value;
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], text, title: m.name }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); } catch { /* ignore */ }
    $('#pm-download', box).click();
    toast('Downloaded. The caption is copied: attach the image in WhatsApp, Instagram or LinkedIn and paste.', 'ok', 7000);
  });
  $('#pm-copy', box).addEventListener('click', async () => {
    const t = $('#pm-caption', box);
    try { await navigator.clipboard.writeText(t.value); } catch { t.select(); document.execCommand('copy'); }
    toast('Caption copied', 'ok');
  });
}
