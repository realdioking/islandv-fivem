/*
 * Animationen der Website (WEBSITE 17.12.2026, Betreiber: „mehr Animationen, moderner“).
 * - v-reveal: Element blendet beim Hineinscrollen ein; v-reveal="120" verzögert um 120 ms (Staffelung).
 * Ein gemeinsamer IntersectionObserver, keine Ticks. Bei „Bewegung reduzieren“ ist alles sofort sichtbar.
 */
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const observer = !reduced && typeof IntersectionObserver === 'function'
  ? new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target;
        el.classList.add('in');
        observer.unobserve(el);
        // danach wieder Normalzustand, damit Hover-Effekte ohne Verzögerung greifen
        const d = parseInt(el.style.getPropertyValue('--d'), 10) || 0;
        setTimeout(() => { el.classList.remove('reveal', 'in'); el.style.removeProperty('--d'); }, d + 800);
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 })
  : null;

export const reveal = {
  mounted(el, binding) {
    el.classList.add('reveal');
    if (binding.value) el.style.setProperty('--d', `${Number(binding.value) || 0}ms`);
    if (observer) observer.observe(el);
    else el.classList.add('in');
  },
  unmounted(el) {
    if (observer) observer.unobserve(el);
  },
};


export { reduced as reducedMotion };
