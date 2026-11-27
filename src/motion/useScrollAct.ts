"use client";

import { useEffect } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { onLenis } from "@/components/SmoothScroll";
import { ACTS, DEVICE, MOTION, SCENE, pinQuery } from "./tokens";
import { pinTimeline } from "./timeline";
import { Drag } from "./drag";

/**
 * The scroll journey for the home page: pinned sections scrub their timelines; each act reports its
 * progress, and their sum is scene time for the one persistent 3D scene behind the page.
 * Native scroll stays authoritative (Lenis only eases the wheel; keys, scrollbar, touch are native).
 */
export function useScrollAct() {
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const html = document.documentElement;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pinned = matchMedia(pinQuery).matches;
    html.classList.add("acts-on");
    if (pinned) html.classList.add("acts-pinned");

    const offLenis = onLenis((l) => { l?.on("scroll", ScrollTrigger.update); });
    const tls = pinned
      ? ACTS.map((a, i) => pinTimeline(document.querySelector<HTMLElement>(`[data-pin-track="${a.pin.section}"]`)!, a.pin, { hero: i === 0, last: i === ACTS.length - 1 }))
      : [];
    const acts = ACTS.map((a) =>
      ScrollTrigger.create({ trigger: `[data-act="${a.id}"]`, start: "top top", end: "bottom bottom" }),
    );
    const sceneTime = () => acts.reduce((s, st) => s + st.progress, 0);
    const fontsReady = document.fonts?.ready.then(() => ScrollTrigger.refresh());

    // the scene: after first paint, on idle, in its own chunk
    const canvas = document.getElementById("acts-gl") as HTMLCanvasElement | null;
    const notes = document.getElementById("acts-notes");
    const narrow = () => window.innerWidth <= DEVICE.plateMax;
    const mobile = window.innerWidth <= DEVICE.mobileMax || matchMedia("(pointer: coarse)").matches;
    let scene: import("@/scene/Scene").Scene | null = null;
    let dead = false;
    let s = 0;
    let slow = 0;
    let frames = 0;
    let intro = 0;
    const drag = new Drag();
    const plate = () => {
      scene?.dispose();
      scene = null;
      html.classList.add("acts-plate");
    };
    const frame = (_t: number, deltaMs: number) => {
      if (!scene) return;
      const dt = Math.min(0.05, deltaMs / 1000);
      // the real-time intro: the world assembles on load, then scroll takes over from wherever it is
      intro = Math.min(1, intro + dt / SCENE.intro.seconds);
      const lead = SCENE.intro.to * (1 - Math.pow(1 - intro, 3));
      s += (Math.max(sceneTime(), lead) - s) * (1 - Math.exp(-MOTION.damp.scene * dt));
      drag.update(dt);
      scene.update(dt, s, drag.yaw, drag.pitch);
      if (narrow() && ++frames > DEVICE.warmupFrames) {
        slow = deltaMs > DEVICE.slowFrameMs ? slow + 1 : Math.max(0, slow - 2);
        if (slow > DEVICE.slowFrames) plate();
      }
    };
    const onResize = () => scene?.resize();
    const mount = async () => {
      if (!canvas || !notes || dead) return;
      try {
        const { Scene } = await import("@/scene/Scene");
        if (dead) return;
        scene = new Scene(canvas, notes, { mobile, post: !mobile });
      } catch (e) {
        console.warn("3D unavailable, showing the plate", e);
        plate();
        return;
      }
      window.addEventListener("resize", onResize);
      if (reduced) scene.update(0, 2.5);
      else {
        s = sceneTime();
        gsap.ticker.add(frame);
      }
      requestAnimationFrame(() => html.classList.add("acts-scene"));
    };
    const idle = (fn: () => void) => ("requestIdleCallback" in window ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 300));
    const afterPaint = () => requestAnimationFrame(() => idle(mount));
    if (document.readyState === "complete") afterPaint();
    else window.addEventListener("load", afterPaint, { once: true });

    return () => {
      dead = true;
      void fontsReady;
      offLenis();
      gsap.ticker.remove(frame);
      window.removeEventListener("resize", onResize);
      tls.forEach((t) => { t.scrollTrigger?.kill(); t.kill(); });
      acts.forEach((a) => a.kill());
      drag.dispose();
      scene?.dispose();
      html.classList.remove("acts-on", "acts-pinned", "acts-scene", "acts-plate");
    };
  }, []);
}
