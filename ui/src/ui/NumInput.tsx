// A number box with its up/down buttons on the left (the browser's own tiny arrows are hidden).
import { stepValue } from "./numstep";
import { Icon } from "./Icon";

interface Props {
  value: string | number | undefined;
  onValue: (v: string) => void;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  label?: string;
  style?: React.CSSProperties;
}

export function NumInput({ value, onValue, min, max, step = 1, placeholder, label, style }: Props) {
  const v = value === undefined ? "" : String(value);
  const bump = (dir: 1 | -1) => onValue(stepValue(v, dir, step, min, max));
  return (
    <span className="numin" style={style}>
      <span className="num-steps">
        <button type="button" tabIndex={-1} aria-label="+" onClick={() => bump(1)}><Icon name="up" size={11} /></button>
        <button type="button" tabIndex={-1} aria-label="-" onClick={() => bump(-1)}><Icon name="down" size={11} /></button>
      </span>
      <input className="input num" type="number" inputMode="decimal" aria-label={label} min={min} max={max} step={step}
        placeholder={placeholder} value={v} onChange={(e) => onValue(e.target.value)} />
    </span>
  );
}
