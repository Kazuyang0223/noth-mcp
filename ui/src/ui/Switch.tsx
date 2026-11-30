/** iOS-style ON/OFF switch. */
export function Switch({ on, onChange, small, label }: { on: boolean; onChange: (v: boolean) => void; small?: boolean; label?: string }) {
  return (
    <div
      role="switch"
      tabIndex={0}
      aria-checked={on}
      aria-label={label}
      className={`switch${on ? " on" : ""}${small ? " sm" : ""}`}
      onClick={() => onChange(!on)}
      onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); onChange(!on); } }}
    >
      <span className="knob" />
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup">
      {options.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={o.v === value} className={o.v === value ? "on" : ""} onClick={() => onChange(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
