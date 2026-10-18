// Pipes keep the exact dots they were dragged between. Every spot on a card has
// an "in" and an "out" dot stacked together; a pipe's start must be an "out" dot
// or React Flow refuses to draw it, so we swap to the out dot at the same spot.
const SOURCE_AT: Record<string, string> = { t: "ls", rt: "s", tt: "st", tb: "sb" };
export const toSourceHandle = (h: string | null | undefined) => {
  const m = /^([a-z]+)(\d)$/.exec(h ?? "");
  if (!m) return "s1";
  const side = m[1] ?? "s";
  return (SOURCE_AT[side] ?? side) + (m[2] ?? "1");
};
const TARGET_AT: Record<string, string> = { ls: "t", s: "rt", st: "tt", sb: "tb" };
export const toTargetHandle = (h: string | null | undefined) => {
  const m = /^([a-z]+)(\d)$/.exec(h ?? "");
  if (!m) return "t1";
  const side = m[1] ?? "t";
  return (TARGET_AT[side] ?? side) + (m[2] ?? "1");
};

