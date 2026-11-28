import { act, render, screen } from '@testing-library/react';
import { tokenRecoveryStarted } from '@/lib/tokenRecoverySignal';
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
});
