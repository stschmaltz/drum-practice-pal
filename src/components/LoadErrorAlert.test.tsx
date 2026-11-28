import { act, render, screen } from '@testing-library/react';
import { RECOVERY_PATIENCE_MS, tokenRecoveryStarted } from '@/lib/tokenRecoverySignal';
import { LoadErrorAlert } from './LoadErrorAlert';

// 20 batch 6, QA issue 3: one place for every failed first load, so no screen can forget it.
describe('LoadErrorAlert while a refused read’s refresh is out', () => {
  const renderAlert = () =>
    render(<LoadErrorAlert onRetry={() => {}}>Could not load the list.</LoadErrorAlert>);

  it('is the alert with "Try again" when no refresh is out', () => {
    renderAlert();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the list.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('is a loading line, with no alert and nothing to press, until the refresh is answered; then the alert', () => {
    const answered = tokenRecoveryStarted();
    renderAlert();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();

    act(() => answered());
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the list.');
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });

  it('gives way when a refresh goes out while it is on show, and waits for every one that is out', () => {
    renderAlert();
    let first!: () => void;
    let second!: () => void;
    act(() => {
      first = tokenRecoveryStarted();
      second = tokenRecoveryStarted();
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    act(() => first());
    // Answered twice by mistake counts once.
    act(() => first());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    act(() => second());
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  // 20 batch 6, QA after fix round 1, new issue 2: a refresh that is neither answered nor
  // failed left "Loading…" for good, with nothing said and nothing to press.
  describe('when the refresh takes too long', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('gives way to the alert with "Try again" once the refresh has been out for the wait, and stays the alert while it is still out', () => {
      const answered = tokenRecoveryStarted();
      renderAlert();
      act(() => void vi.advanceTimersByTime(RECOVERY_PATIENCE_MS - 1));
      expect(screen.getByText('Loading…')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      act(() => void vi.advanceTimersByTime(1));
      expect(screen.getByRole('alert')).toHaveTextContent('Could not load the list.');
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();

      // A second refusal joining the same slow refresh doesn't put the loading line back.
      let joined!: () => void;
      act(() => {
        joined = tokenRecoveryStarted();
      });
      expect(screen.getByRole('alert')).toBeInTheDocument();
      act(() => {
        answered();
        joined();
      });
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    it('is patient afresh with the next refresh, once the slow one has been answered', () => {
      const slow = tokenRecoveryStarted();
      renderAlert();
      act(() => void vi.advanceTimersByTime(RECOVERY_PATIENCE_MS));
      expect(screen.getByRole('alert')).toBeInTheDocument();
      act(() => slow());

      let next!: () => void;
      act(() => {
        next = tokenRecoveryStarted();
      });
      expect(screen.getByText('Loading…')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      // The old refresh's timer is gone: this one has its own full wait.
      act(() => void vi.advanceTimersByTime(RECOVERY_PATIENCE_MS - 1));
      expect(screen.getByText('Loading…')).toBeInTheDocument();
      act(() => next());
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    it('a refresh answered in time leaves no timer behind to cut the next one short', () => {
      const quick = tokenRecoveryStarted();
      renderAlert();
      act(() => void vi.advanceTimersByTime(RECOVERY_PATIENCE_MS - 1));
      act(() => quick());
      act(() => {
        tokenRecoveryStarted();
      });
      act(() => void vi.advanceTimersByTime(2));
      expect(screen.getByText('Loading…')).toBeInTheDocument();
    });
  });
});
