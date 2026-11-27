"use client";

import { useState } from "react";

/** the token contract, with one-click copy and a link to verify it on the explorer */
export const RAQIO_CA = "0xbb43f03ed4bc11fb19ecb2ca377fc5862bebf8ef";
const EXPLORER = `https://elysium.kinetiq.xyz/explorer/address/${RAQIO_CA}`;

export default function CopyCA({ className = "" }: { className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(RAQIO_CA);
    } catch {
      const t = document.createElement("textarea");
      t.value = RAQIO_CA;
      document.body.append(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className={`copy-ca ${className}`}>
      <span className="micro copy-ca-label">CA · ELYSIUM 99901</span>
      <button type="button" className="copy-ca-button" onClick={copy} aria-label={copied ? "Contract address copied" : "Copy contract address"}>
        <code>{RAQIO_CA}</code>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          {copied ? (
            <path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          ) : (
            <path d="M5.5 5.5V2.5h8v8h-3M2.5 5.5h8v8h-8z" fill="none" stroke="currentColor" strokeWidth="1.3" />
          )}
        </svg>
        <span className="micro copy-ca-state" aria-live="polite">{copied ? "COPIED" : "COPY"}</span>
      </button>
      <a className="micro copy-ca-link" href={EXPLORER} target="_blank" rel="noopener noreferrer">VERIFY ↗</a>
    </div>
  );
}
