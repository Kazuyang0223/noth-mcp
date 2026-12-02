// Line icons (no emoji): 16px, drawn with currentColor.
const P: Record<string, string> = {
  chat: "M3 4.5A1.5 1.5 0 0 1 4.5 3h7A1.5 1.5 0 0 1 13 4.5v5A1.5 1.5 0 0 1 11.5 11H7l-3 2.5V11h0.5A1.5 1.5 0 0 1 3 9.5z",
  clip: "M10.5 5.5 6 10a1.4 1.4 0 0 0 2 2l5-5a2.8 2.8 0 0 0-4-4L4 8a4.2 4.2 0 0 0 6 6l4-4",
  send: "M8 13V3M3.5 7.5 8 3l4.5 4.5",
  close: "M4 4l8 8M12 4l-8 8",
  plus: "M8 3v10M3 8h10",
  play: "M5 3.5v9l7-4.5z",
  down: "M4 6l4 4 4-4",
  up: "M4 10l4-4 4 4",
  file: "M4 2.5h5l3 3v8H4z M9 2.5v3h3",
  tool: "M10.5 2.5a3 3 0 0 0-2.8 4L3 11.2 4.8 13l4.7-4.7a3 3 0 0 0 4-2.8l-1.8 1.8-1.6-.4-.4-1.6z",
  spark: "M8 2.5v3M8 10.5v3M2.5 8h3M10.5 8h3M4.2 4.2l1.9 1.9M9.9 9.9l1.9 1.9M4.2 11.8l1.9-1.9M9.9 6.1l1.9-1.9",
  download: "M8 2.5v8 M4.5 7 8 10.5 11.5 7 M3 13.5h10",
  reply: "M6.5 4 3 7.5 6.5 11 M3 7.5h6.5a3.5 3.5 0 0 1 3.5 3.5V12.5",
  eye: "M1.8 8s2.3-4.3 6.2-4.3S14.2 8 14.2 8s-2.3 4.3-6.2 4.3S1.8 8 1.8 8z M8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z",
  copy: "M5.5 5.5V3.5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2 M2.5 6.5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1z",
  check: "M3 8.5l3 3 7-7",
  newchat: "M11 2.5l2.5 2.5L7 11.5H4.5V9z M3 13.5h10",
};

export function Icon({ name, size = 16 }: { name: keyof typeof P | string; size?: number }) {
  const fill = name === "play";
  return (
    <svg className="ico" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true"
      fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d={P[name] ?? ""} />
    </svg>
  );
}
