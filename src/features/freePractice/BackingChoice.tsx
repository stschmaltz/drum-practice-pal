import { buttonClass, pressedButtonClass } from '@/components/styles';
import { GROOVES, type Groove } from './grooves/catalogue';

/**
 * The backing to play with, or none: a button that says the one chosen, over a
 * native picker with each band under its style. The metronome's page and a
 * drill's screen (Unit 38) both draw it.
 */
export function BackingChoice({
  groove,
  grooves = GROOVES,
  ready = true,
  disabled,
  compact = false,
  onChange,
}: {
  groove?: Groove;
  /** The bands on offer; a drill offers the ones that fit it. */
  grooves?: readonly Groove[];
  /** A band can be chosen and its practice kept. */
  ready?: boolean;
  disabled: boolean;
  /** One line, as high as any control, where the row is short. */
  compact?: boolean;
  onChange: (key: string) => void;
}) {
  const styles = Array.from(new Set(grooves.map((item) => item.style)));
  const shape = compact
    ? 'w-44 min-w-0 justify-between px-3! whitespace-nowrap'
    : 'h-14 w-full max-w-40 flex-col gap-0! px-1!';
  // If schema support disappears during playback, None still lets the drummer leave the band.
  return (
    <label
      className={`${groove ? pressedButtonClass : buttonClass} relative ${shape} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus has-[:disabled]:opacity-50`}
    >
      <span className="text-sm">Backing</span>
      <span className={`${compact ? 'truncate text-sm' : 'text-xs'} text-ink-soft`}>
        {groove?.style ?? 'None'} ▾
      </span>
      <select
        aria-label="Backing"
        className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0"
        disabled={disabled || (!ready && !groove)}
        value={groove?.key ?? ''}
        onChange={(e) => onChange(e.currentTarget.value)}
      >
        <option value="">None</option>
        {styles.map((style) => (
          <optgroup key={style} label={style}>
            {grooves
              .filter((item) => item.style === style)
              .map((item) => (
                <option key={item.key} value={item.key} disabled={!ready}>
                  {item.name}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
