import { SegmentedControl } from '@/components/SegmentedControl';
import { inputClass } from '@/components/styles';
import { MAX_CUE, MAX_MINUTES } from './savedRoutine';

const quickDurations = [
  ...[5, 10, 15, 20].map((value) => ({ value, label: value + ' min' })),
  { value: 0, label: 'Untimed' },
];

const otherMinutes = Array.from({ length: MAX_MINUTES }, (_, i) => i + 1).filter(
  (minutes) => !quickDurations.some(({ value }) => value === minutes),
);
// Reuse the minute options across steps and while the drummer types an instruction.
const otherOptions = otherMinutes.map((minutes) => (
  <option key={minutes} value={minutes}>
    {minutes} min
  </option>
));

/** How long a step is planned for, in the draft and while it is played. */
export function DurationField({
  minutes,
  onChange,
}: {
  minutes: number | null;
  onChange: (minutes: number | null) => void;
}) {
  const custom = minutes !== null && otherMinutes.includes(minutes);
  return (
    <div className="@container">
      <div className="grid grid-cols-[1fr_1fr_minmax(5rem,1fr)] items-center gap-1 rounded-control border border-line bg-canvas p-1 @[27rem]:grid-cols-[repeat(5,minmax(0,1fr))_6rem]">
        <SegmentedControl
          label="Duration"
          options={quickDurations}
          value={minutes ?? 0}
          className="contents!"
          optionClassName="min-w-touch px-0!"
          onChange={(value) => onChange(value || null)}
        />
        <select
          aria-label="Other duration in minutes"
          className={`${inputClass} min-w-0 px-1! text-sm! @max-[17rem]:text-xs! ${custom ? 'bg-selected! ring-2 ring-selected-line ring-inset' : ''}`}
          value={custom ? minutes : ''}
          onChange={(event) => {
            const selected = Number(event.currentTarget.value);
            if (otherMinutes.includes(selected)) onChange(selected);
          }}
        >
          <option value="" disabled>
            Other
          </option>
          {otherOptions}
        </select>
      </div>
    </div>
  );
}

export function InstructionField({
  cue,
  onChange,
}: {
  cue: string;
  onChange: (cue: string) => void;
}) {
  return (
    <textarea
      rows={2}
      className={`${inputClass} block w-full`}
      aria-label="Instruction (optional)"
      maxLength={MAX_CUE}
      placeholder="Instruction (optional)"
      value={cue}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  );
}
