"use client";

import { useState } from "react";
import { LADDER } from "@/lib/ladder";

export function Ladder() {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="ladder">
      {LADDER.map((r, i) => {
        const isOpen = open === r.key;
        return (
          <div className="ladder-row" key={r.key}>
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={`rung-${r.key}`}
              onClick={() => setOpen(isOpen ? null : r.key)}
            >
              <span className="name">{r.label}</span>
              <span className={`band dots-${i + 1}`} aria-hidden="true" />
              <span className="at">at {r.bps / 100}%</span>
            </button>
            <p id={`rung-${r.key}`} className="more" hidden={!isOpen}>{r.text}</p>
          </div>
        );
      })}
    </div>
  );
}
