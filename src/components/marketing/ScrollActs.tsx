"use client";

import type { ReactNode } from "react";
import { pinCss } from "@/motion/tokens";
import { useScrollAct } from "@/motion/useScrollAct";

/** the world behind the home page: one canvas, mounted after first paint, never carries copy */
export function ScrollWorld() {
  useScrollAct();
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: pinCss() }} />
      <canvas id="acts-gl" className="acts-gl" aria-hidden="true" />
      <div id="acts-plate" className="acts-plate" aria-hidden="true" />
      <div id="acts-notes" className="acts-notes" aria-hidden="true" />
    </>
  );
}

/** an act: a run of sections that share one stage of the scene */
export function Act({ id, children }: { id: string; children: ReactNode }) {
  return <div data-act={id} className="act">{children}</div>;
}

/** holds one section on screen while its timeline plays (pinned only where a stage fits) */
export function Pin({ section, children }: { section: string; children: ReactNode }) {
  return (
    <div data-pin-track={section}>
      <div data-pin-stage>{children}</div>
    </div>
  );
}
