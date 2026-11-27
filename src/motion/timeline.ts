import { gsap } from "gsap";
import { MOTION, type PinDef } from "./tokens";
import { splitWords } from "./words";

/**
 * One scrubbed timeline per pinned section, normalised to duration 1 (= pin progress). Every tween is
 * fromTo, so scrubbing back (fast or slow) restores exactly what scrubbing forward changed.
 */
export function pinTimeline(track: HTMLElement, pin: PinDef, opts: { hero: boolean; last: boolean }): gsap.core.Timeline {
  const section = track.querySelector<HTMLElement>(`#${pin.section}`)!;
  const tl = gsap.timeline({
    defaults: { ease: "none" },
    scrollTrigger: { trigger: track, start: "top top", end: "bottom bottom", scrub: MOTION.scrub, invalidateOnRefresh: true },
  });
  const q = (sel?: string) => (sel ? Array.from(section.querySelectorAll<HTMLElement>(sel)) : []);
  const words = q(pin.words).flatMap((h) => splitWords(h));
  const cards = q(pin.cards);
  const items = q(pin.items).filter((el) => !cards.some((c) => c.contains(el)) && !el.closest(pin.words ?? "-"));

  if (opts.hero) {
    const [a, b] = MOTION.heroOut;
    tl.fromTo(words, { yPercent: 0 }, { yPercent: -110, duration: b - a, ease: "power2.in", stagger: ((b - a) * MOTION.wordShare) / Math.max(1, words.length) }, a);
    tl.fromTo(items, { autoAlpha: 1 }, { autoAlpha: 0, duration: (b - a) / 2 }, a);
  } else {
    const dur = MOTION.revealShare;
    tl.fromTo(words, { yPercent: 110 }, { yPercent: 0, duration: dur, ease: "power2.out", stagger: (dur * MOTION.wordShare) / Math.max(1, words.length) }, 0);
    items.forEach((el, i) => tl.fromTo(el, { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: dur, ease: "power2.out" }, 0.04 + i * MOTION.stagger));
    flyCards(tl, cards, opts.last);
    count(tl, q(pin.counters));
    if (!opts.last) {
      const d = MOTION.leaveShare;
      tl.fromTo(section.querySelectorAll(":scope > *"), { autoAlpha: 1 }, { autoAlpha: 0, duration: d, immediateRender: false }, 1 - d);
    }
  }
  tl.set({}, {}, 1);
  return tl;
}

/**
 * Cards arrive on Z one after another and pass each other, so they occlude and unocclude; at the end
 * of their window every card has landed in its own place in the grid.
 */
function flyCards(tl: gsap.core.Timeline, cards: HTMLElement[], last: boolean) {
  if (!cards.length) return;
  const w0 = 0.12;
  const w1 = 1 - (last ? 0.05 : MOTION.leaveShare) - 0.08;
  const slot = (w1 - w0) / cards.length;
  cards.forEach((card, i) => {
    const side = i % 2 ? 1 : -1;
    tl.fromTo(
      card,
      { z: -1400, x: side * 80, rotationY: side * -16, autoAlpha: 0, transformPerspective: 1100 },
      { z: 0, x: 0, rotationY: 0, autoAlpha: 1, duration: slot * 1.6, ease: "power2.out" },
      w0 + i * slot,
    );
  });
}

/** numbers count with the scroll, both ways (only the leading number of the element changes) */
function count(tl: gsap.core.Timeline, els: HTMLElement[]) {
  els.forEach((el, i) => {
    const node = Array.from(el.childNodes).find((n) => n.nodeType === Node.TEXT_NODE && /\d/.test(n.textContent ?? ""));
    if (!node) return;
    const final = node.textContent ?? "";
    const to = Number(final.replace(/[^\d.]/g, ""));
    const o = { v: 0 };
    // padded with figure spaces to the final width, so nothing beside the number moves while it counts
    const show = (v: number) => { node.textContent = String(Math.round(v)).padStart(final.length, " "); };
    tl.fromTo(o, { v: 0 }, { v: to, duration: 0.4, ease: "power1.out", onUpdate: () => show(o.v), onComplete: () => { node.textContent = final; } }, 0.2 + i * 0.08);
  });
}
