"use client";

import { useState } from "react";

const CA = "0xd6db5b3bd24acb476637947a51d7af7628a63bca";

export function CopyCA() {
  const [done, setDone] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CA);
      setDone(true);
      setTimeout(() => setDone(false), 1600);
    } catch {
      /* clipboard blocked; the address stays selectable */
    }
  };

  return (
    <button type="button" className="ca-copy" onClick={copy} aria-label="Copy contract address">
      <span className="ca-label">CA</span>
      <code>{CA.slice(0, 6)}...{CA.slice(-4)}</code>
      <span className="ca-state" aria-live="polite">{done ? "Copied" : "Copy"}</span>
    </button>
  );
}
