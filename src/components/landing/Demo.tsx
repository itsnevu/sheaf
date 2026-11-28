"use client";

import { useId, useState } from "react";
import { Rings } from "./Rings";
import { distanceFromHealth, nextAction } from "@/lib/ladder";

export function Demo() {
  const [health, setHealth] = useState(100);
  const id = useId();
  const distance = distanceFromHealth(health);
  const next = nextAction(distance);

  return (
    <div className="demo">
      <div className="ringbox" data-calm>
        <Rings health={health} inner={0.12} />
      </div>
      <div data-calm>
        <h2>Watch the rings close in.</h2>
        <p className="lead">Drag health down. The rings crowd toward liquidation and the next action is what your locked rule would do at that distance.</p>
        <label htmlFor={id} className="label">Health</label>
        <input
          id={id}
          type="range"
          min={5}
          max={100}
          step={1}
          value={health}
          onChange={(e) => setHealth(Number(e.target.value))}
          aria-valuetext={`Health ${health}, ${distance.toFixed(1)} percent from liquidation, next action ${next.label}`}
        />
        <div className="readout" data-dotform aria-live="polite">
          <div>
            <div className="k">Health</div>
            <div className="v">{health}</div>
          </div>
          <div>
            <div className="k">To liquidation</div>
            <div className="v">{distance.toFixed(1)}%</div>
          </div>
          <div>
            <div className="k">Next action</div>
            <div className="v">{next.label}</div>
          </div>
        </div>
        <p className="small">{next.detail}</p>
      </div>
    </div>
  );
}
