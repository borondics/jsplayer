// Small animation helpers. Everything is skipped when the user prefers reduced motion.

const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
export const reducedMotion = () => motionQuery.matches;

// Run fn once el's CSS transition/animation ends (with a timeout in case no event fires).
export function afterMotion(el, fn, maxMs = 450) {
  if (reducedMotion()) { fn(); return; }
  let done = false;
  const finish = (e) => {
    if (done || (e && e.target !== el)) return;
    done = true;
    el.removeEventListener('transitionend', finish);
    el.removeEventListener('animationend', finish);
    fn();
  };
  el.addEventListener('transitionend', finish);
  el.addEventListener('animationend', finish);
  setTimeout(finish, maxMs);
}

// Show/hide an element that animates via an "off" class, ending with the hidden attribute
// so it's out of the tab order and the accessibility tree when gone.
export function setShown(el, show, offClass = 'is-off') {
  if (show) {
    if (el.hidden) {
      el.classList.add(offClass);
      el.hidden = false;
      void el.offsetHeight; // start from the "off" state so the transition runs
    }
    el.classList.remove(offClass);
  } else if (!el.hidden && !el.classList.contains(offClass)) {
    el.classList.add(offClass);
    afterMotion(el, () => { if (el.classList.contains(offClass)) el.hidden = true; });
  }
}

// Fade an element out (CSS class "leaving"), then remove it.
export function removeAnimated(el, leavingClass = 'leaving') {
  if (!el.isConnected) return;
  el.classList.add(leavingClass);
  afterMotion(el, () => el.remove());
}

// Animate the height of every <details> on the page when it opens or closes.
export function animateDetails(root = document) {
  root.addEventListener('click', (e) => {
    const summary = e.target.closest?.('summary');
    const d = summary?.parentElement;
    if (!(d instanceof HTMLDetailsElement) || summary !== d.querySelector(':scope > summary')) return;
    if (reducedMotion() || !d.animate) return; // native instant toggle
    e.preventDefault();
    d.getAnimations().forEach((a) => a.cancel());

    const closing = d.open;
    const from = d.offsetHeight;
    d.open = !closing; // measure the target height...
    const to = d.offsetHeight;
    d.open = true;     // ...and keep the content visible while it animates
    d.style.overflow = 'hidden';
    const anim = d.animate({ height: [`${from}px`, `${to}px`] }, { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
    anim.onfinish = () => { d.open = !closing; d.style.overflow = ''; };
    anim.oncancel = () => { d.style.overflow = ''; };
  });
}
