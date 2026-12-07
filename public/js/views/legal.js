// Privacy policy and terms of use pages.
import { pageBand } from '../ui.js';
import { PRIVACY_HTML, TERMS_HTML } from '../legal-content.js';

const page = (el, eyebrow, title, html) => {
  el.innerHTML = `${pageBand(eyebrow, title)}
    <div class="container"><article class="legal">${html}</article></div>`;
};

export const privacy = (el) => page(el, 'Legal', 'Privacy <em>policy</em>', PRIVACY_HTML);
export const terms = (el) => page(el, 'Legal', 'Terms of <em>use</em>', TERMS_HTML);
