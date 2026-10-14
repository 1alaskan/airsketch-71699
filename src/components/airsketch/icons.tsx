import type { NodeType } from "@/lib/airsketch/types";

const p = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function EquipmentIcon({ type, className }: { type: NodeType; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      {type === "compressor" && (
        <g {...p}>
          <rect x="8" y="18" width="40" height="30" rx="3" />
          <circle cx="28" cy="33" r="9" />
          <path d="M28 24v18M19 33h18" />
          <path d="M48 26h8v10h-8" />
          <path d="M12 48v6M44 48v6" />
        </g>
      )}
      {type === "dryer" && (
        <g {...p}>
          <rect x="16" y="6" width="32" height="52" rx="4" />
          <path d="M32 18c-5 7-7 10-7 14a7 7 0 0 0 14 0c0-4-2-7-7-14z" />
          <path d="M22 48h20" />
        </g>
      )}
      {type === "desiccant" && (
        <g {...p}>
          <rect x="12" y="8" width="18" height="48" rx="4" />
          <rect x="34" y="8" width="18" height="48" rx="4" />
          <path d="M21 16v32M43 16v32" />
        </g>
      )}
      {type === "filter" && (
        <g {...p}>
          <path d="M14 10h36l-4 6H18z" />
          <rect x="20" y="16" width="24" height="34" rx="4" />
          <path d="M26 24h12M26 31h12M26 38h12" />
          <path d="M32 50v6" />
        </g>
      )}
      {type === "separator" && (
        <g {...p}>
          <path d="M6 22h14M44 22h14" />
          <path d="M20 14h24v18l-6 18H26l-6-18z" />
          <path d="M26 24c4 3 8 3 12 0" />
          <path d="M32 50v8" />
        </g>
      )}
      {type === "receiver" && (
        <g {...p}>
          <rect x="18" y="4" width="28" height="50" rx="14" />
          <path d="M22 54l-4 6M42 54l4 6" />
          <circle cx="32" cy="18" r="4" />
          <path d="M32 14v-4" />
        </g>
      )}
      {type === "drain" && (
        <g {...p}>
          <rect x="20" y="10" width="24" height="22" rx="3" />
          <path d="M32 32v10" />
          <path d="M32 46c-3 4-4 6-4 8a4 4 0 0 0 8 0c0-2-1-4-4-8z" />
        </g>
      )}
      {type === "nitrogen" && (
        <g {...p}>
          <rect x="10" y="14" width="18" height="36" rx="8" />
          <rect x="36" y="14" width="18" height="36" rx="8" />
          <path d="M28 22h8M28 42h8" />
          <path d="M19 8v6M45 8v6" />
          <path d="M32 50v8M27 54l5 4 5-4" />
        </g>
      )}
      {type === "valve" && (
        <g {...p}>
          <path d="M6 40h52" />
          <path d="M20 32l24 16M20 48l24-16" />
          <path d="M32 40V22M24 22h16M32 22v-8" />
        </g>
      )}
      {type === "other" && (
        <g {...p}>
          <rect x="12" y="12" width="40" height="40" rx="6" />
          <path d="M26 26a6 6 0 1 1 8 5.6c-1.5.6-2 1.6-2 3.4M32 42v.5" />
        </g>
      )}
    </svg>
  );
}

export function PlantIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <g {...p}>
        <path d="M6 56V30l14 8V30l14 8V30l14 8V14h10v42z" />
        <path d="M14 48h6M28 48h6M42 48h6" />
      </g>
    </svg>
  );
}
