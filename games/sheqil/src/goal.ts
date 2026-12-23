// The goal bar: three parts, one per star, each ending in its star and the points it takes.
// The first part (up to the target) is the widest, whatever the numbers are, so all three stay readable.

const STAR = '<svg class="star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2 14.5 9.2 21 9.8 16.1 14.1 17.6 20.5 12 17.1 6.4 20.5 7.9 14.1 3 9.8 9.5 9.2Z"/></svg>';
export const starIcon = (on = true) => (on ? STAR.replace('class="star"', 'class="star on"') : STAR);

/** Show `score` against a level's three star thresholds. The bar is built once and then only updated. */
export function setGoal(el: HTMLElement, score: number, stars: readonly number[]): void {
  const key = stars.join();
  if (el.dataset.key !== key) {
    el.dataset.key = key;
    el.innerHTML = stars.map((v) => `<div class="part"><div class="track"><i></i></div><div class="mark">${STAR}<span>${v}</span></div></div>`).join('');
  }
  [...el.children].forEach((part, i) => {
    const from = i ? stars[i - 1] : 0;
    const p = Math.max(0, Math.min(1, (score - from) / (stars[i] - from)));
    (part.querySelector('i') as HTMLElement).style.width = `${p * 100}%`;
    part.classList.toggle('on', score >= stars[i]);
  });
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', `${score} puan. Yıldızlar: ${stars.join(', ')} puan.`);
}
