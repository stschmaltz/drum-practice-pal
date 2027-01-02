import { BackLink } from '@/features/song/SongGate';
import type { useStepBack } from './useStepBack';

/** The link above a step's title: back through the routine, as Previous and the browser's Back go. */
export function StepBackLink({ step }: { step: NonNullable<ReturnType<typeof useStepBack>> }) {
  return (
    <BackLink
      to={step.to}
      onClick={(event) => {
        event.preventDefault();
        step.go();
      }}
    >
      {step.label}
    </BackLink>
  );
}
