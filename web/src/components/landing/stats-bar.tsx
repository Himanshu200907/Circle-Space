import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";

function useRollUp(target: number, decimals: number, active: boolean) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const total = 70;
    const step = () => {
      frame += 1;
      const t = Math.min(frame / total, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(target * eased);
      if (t < 1) requestAnimationFrame(step);
    };
    const id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [active, target]);
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

const stats = [
  { target: 148900, decimals: 0, suffix: "+", label: "People connected globally" },
  { target: 2.4, decimals: 1, suffix: "M+", label: "Stories & weekly snaps shared" },
  { target: 41200, decimals: 0, suffix: "+", label: "Private friend circles" },
  { target: 96, decimals: 0, suffix: "", label: "Countries making new memories" },
];

function Stat({ stat, active }: { stat: (typeof stats)[number]; active: boolean }) {
  const display = useRollUp(stat.target, stat.decimals, active);
  return (
    <div className="stat">
      <strong>
        {display}
        <span>{stat.suffix}</span>
      </strong>
      <p>{stat.label}</p>
    </div>
  );
}

export function StatsBar() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-60px" });
  return (
    <div className="stats-strip" ref={ref}>
      {stats.map((stat) => (
        <Stat key={stat.label} stat={stat} active={inView} />
      ))}
    </div>
  );
}
