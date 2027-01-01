import { Icon } from '@/components/icons';
import { stepperEndClass, stepperStepClass } from '@/components/styles';
import { TapToType } from '@/features/loops/PracticeSpeed';
import { limitTempo } from './backing';
import type { Groove } from './grooves/catalogue';
import { BPM_FINE_STEP, BPM_STEP, parseBpm } from './freeTempo';

/**
 * Free practice's tempo (Unit 23): the practice screen's stepper
 * (`PracticeSpeed`), in BPM. A pill whose ends step by 5, holding the BPM in
 * large type between steps of 1; the BPM is tapped to type one exactly. Every
 * change is the page's (`onChange` takes how to get the next BPM from the one
 * on show, so two quick presses add up) and is played at once.
 */
export function BpmStepper({
  bpm,
  groove,
  disabled,
  onChange,
}: {
  bpm: number;
  groove?: Groove;
  /** The page's gate for every change of the tempo; its keys go by the same one. */
  disabled: boolean;
  onChange: (next: (bpm: number) => number) => void;
}) {
  const atLowerBound = !!groove && limitTempo(bpm - BPM_FINE_STEP, groove) === bpm;
  const atUpperBound = !!groove && limitTempo(bpm + BPM_FINE_STEP, groove) === bpm;
  const step = (delta: number) => onChange((current) => current + delta);
  return (
    <div
      role="group"
      aria-label="Tempo"
      className="flex items-stretch rounded-full border border-line bg-raised p-1"
    >
      <button
        type="button"
        className={stepperEndClass}
        disabled={disabled || atLowerBound}
        aria-label={`Slower by ${BPM_STEP} BPM`}
        onClick={() => step(-BPM_STEP)}
      >
        <Icon name="minus" />
        <span className="text-xs text-ink-muted">{BPM_STEP}</span>
      </button>
      <div className="flex min-w-0 flex-1 items-center justify-center">
        <button
          type="button"
          className={stepperStepClass}
          disabled={disabled || atLowerBound}
          aria-label={`Slower by ${BPM_FINE_STEP} BPM`}
          onClick={() => step(-BPM_FINE_STEP)}
        >
          −{BPM_FINE_STEP}
        </button>
        <TapToType
          label="BPM"
          tapLabel={`Type a tempo, now ${bpm} BPM`}
          shown={String(bpm)}
          disabled={disabled}
          className="hover:bg-raised-hover"
          inputClassName="w-24 text-3xl font-bold"
          onCommit={(text) => {
            // Text that isn't a tempo sets nothing: the BPM on show stays.
            const typed = parseBpm(text);
            if (typed !== null) onChange(() => typed);
          }}
        >
          <span className="text-4xl leading-none font-bold short:text-3xl" data-testid="free-bpm">
            {bpm}
          </span>
          <span className="text-xs leading-tight text-ink-muted">BPM</span>
        </TapToType>
        <button
          type="button"
          className={stepperStepClass}
          disabled={disabled || atUpperBound}
          aria-label={`Faster by ${BPM_FINE_STEP} BPM`}
          onClick={() => step(BPM_FINE_STEP)}
        >
          +{BPM_FINE_STEP}
        </button>
      </div>
      <button
        type="button"
        className={stepperEndClass}
        disabled={disabled || atUpperBound}
        aria-label={`Faster by ${BPM_STEP} BPM`}
        onClick={() => step(BPM_STEP)}
      >
        <Icon name="plus" />
        <span className="text-xs text-ink-muted">{BPM_STEP}</span>
      </button>
    </div>
  );
}
