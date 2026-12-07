import { useId, useState, type FormEvent } from 'react';
import { ErrorAlert } from '@/components/ErrorAlert';
import { OfflineNote } from '@/components/OfflineNote';
import { LoadErrorAlert } from '@/components/LoadErrorAlert';
import { PageHeader } from '@/components/PageHeader';
import { EmptyState, LoadingLine } from '@/components/StatusMessages';
import { Icon } from '@/components/icons';
import {
  buttonClass,
  cardClass,
  primaryButtonClass,
  sectionHeadingClass,
} from '@/components/styles';
import { failureCopy } from '@/lib/errorCopy';
import { isOnline, useOnline, waitsForNetwork } from '@/lib/network';
import { SignOutButton } from '@/features/auth/SignOutButton';
import { saveCharacterKeysOn } from '@/features/shortcuts/characterKeysPreference';
import { characterKeysLabel } from '@/features/shortcuts/shortcuts';
import { useCharacterKeysOn } from '@/features/shortcuts/useCharacterKeysOn';
import { COUNT_IN_BARS_LABELS, COUNT_IN_MODE_LABELS } from '@/features/player/countInLabels';
import { MetronomeSampleButton } from '@/features/player/MetronomeSampleButton';
import { MetronomeVoiceFields } from '@/features/player/MetronomeVoiceFields';
import { metronomeVoiceFromSettings } from '@/features/player/playerOptions';
import { COUNT_IN_BAR_OPTIONS, type CountInMode } from '@/lib/schema';
import { WEEKDAY_NAMES } from '@/lib/weekStart';
import {
  WEEK_START_CHOICES,
  changedSettings,
  metronomeVoiceSettings,
  percentToVolume,
  validateSettings,
  volumeToPercent,
  type Settings,
  type SettingsErrors,
} from './settingsForm';
import { useSettings, useUpdateSettings } from './useSettings';

export function SettingsPage() {
  const settings = useSettings();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Settings" />
      {waitsForNetwork(settings) ? (
        <EmptyState icon="offline">
          You're offline, and your settings haven't been opened on this device yet. They show once
          you're back online.
        </EmptyState>
      ) : settings.isPending ? (
        <LoadingLine>Loading settings…</LoadingLine>
      ) : // Only a failed first load blocks the form. A failed background refetch
      // keeps the cached row, and unmounting the form would drop unsaved edits.
      settings.isLoadingError ? (
        <LoadErrorAlert onRetry={() => void settings.refetch()}>
          Couldn't load your settings. {failureCopy(settings.error)}
        </LoadErrorAlert>
      ) : (
        <SettingsForm saved={settings.data} />
      )}
      <KeyboardSection />
      <section className={`${cardClass} flex max-w-xl flex-col items-start gap-3 p-5`}>
        <h2 className={sectionHeadingClass}>Account</h2>
        <SignOutButton />
      </section>
    </div>
  );
}

/** A radio drawn as a pill. The radio is visible, so its own focus ring shows; the pill shows which is chosen. */
const pillClass =
  'flex min-h-touch cursor-pointer items-center gap-2 rounded-control border border-field-line px-4 transition-colors duration-150 hover:bg-raised has-[:checked]:border-selected-line has-[:checked]:bg-selected';

/** What each fieldset needs: the values on screen, their errors, and a way to edit them. */
interface FieldsetProps {
  values: Settings;
  errors: SettingsErrors;
  edit: (changes: Partial<Settings>) => void;
}

function SettingsForm({ saved }: { saved: Settings }) {
  const update = useUpdateSettings();
  // Only the fields the user touched, so every other field keeps showing the
  // latest saved value, including one just refetched from another device.
  const [draft, setDraft] = useState<Partial<Settings> | null>(null);
  const [errors, setErrors] = useState<SettingsErrors>({});
  const values: Settings = { ...saved, ...draft };
  const changes = changedSettings(saved, values);
  const dirty = Object.keys(changes).length > 0;
  // Locked while saving: an edit would reset() the mutation, so the form would
  // stop showing its progress or error and allow a second save alongside it.
  const saving = update.isPending;
  const online = useOnline();

  const edit = (edited: Partial<Settings>) => {
    if (saving) return;
    setDraft({ ...draft, ...edited });
    setErrors({});
    update.reset();
  };

  const discard = () => {
    setDraft(null);
    setErrors({});
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft || saving || !isOnline()) return;
    const found = validateSettings(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    // Edits that undo each other leave nothing to send.
    if (!dirty) {
      setDraft(null);
      return;
    }
    update.mutate(changes, { onSuccess: () => setDraft(null) });
  };

  const fieldsetProps: FieldsetProps = { values, errors, edit };
  const saveModelId = useId();

  return (
    <form
      className={`${cardClass} flex max-w-xl flex-col gap-8 p-5`}
      onSubmit={onSubmit}
      aria-busy={saving}
      aria-describedby={saveModelId}
      noValidate
    >
      {/* Two ways of saving on one page: each section says which it is (12 UX pass). */}
      <p id={saveModelId} className="flex items-start gap-2 text-sm text-ink-muted">
        <Icon name="settings" className="mt-0.5 size-4" />
        For your account, on every device. Saved when you press Save settings.
      </p>
      <MetronomeFieldset {...fieldsetProps} />
      <CountInFieldset {...fieldsetProps} />
      <DrumsFieldset {...fieldsetProps} />
      <WeekFieldset {...fieldsetProps} />

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={primaryButtonClass} disabled={!dirty || saving || !online}>
          {saving ? 'Saving…' : 'Save settings'}
        </button>
        {dirty && (
          <button type="button" className={buttonClass} disabled={saving} onClick={discard}>
            Discard changes
          </button>
        )}
        <p role="status" className="text-sm text-ink-muted">
          {update.isSuccess && !dirty ? 'Saved' : ''}
        </p>
      </div>
      {!online && (
        <OfflineNote>You're offline. Settings can be saved once you're back online.</OfflineNote>
      )}
      {update.isError && (
        <ErrorAlert>Couldn't save your settings. {failureCopy(update.error)}</ErrorAlert>
      )}
    </form>
  );
}

function MetronomeFieldset({ values, errors, edit }: FieldsetProps) {
  const volumeId = useId();
  const volumeErrorId = `${volumeId}-error`;
  const volumePercent = volumeToPercent(values.metronome_volume);
  const voiceError =
    errors.metronome_sound ?? errors.metronome_accent_sound ?? errors.metronome_subdivision;
  const voice = metronomeVoiceFromSettings(values);

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className={`mb-2 ${sectionHeadingClass}`}>Metronome</legend>
      <label className="flex min-h-touch items-center gap-3">
        <input
          type="checkbox"
          className="size-5 accent-brand"
          checked={values.metronome_on}
          onChange={(event) => edit({ metronome_on: event.target.checked })}
        />
        Metronome on when playback starts
      </label>
      <div className="flex flex-col gap-1">
        {/* The output sits outside the label, so the slider's name is just "Metronome volume". */}
        <div className="flex justify-between">
          <label htmlFor={volumeId}>Metronome volume</label>
          <output htmlFor={volumeId} className="tabular-nums text-ink-soft">
            {volumePercent}%
          </output>
        </div>
        <input
          id={volumeId}
          type="range"
          className="min-h-touch accent-brand"
          min={0}
          max={100}
          step={5}
          value={volumePercent}
          aria-valuetext={`${volumePercent}%`}
          aria-invalid={errors.metronome_volume ? true : undefined}
          aria-describedby={errors.metronome_volume ? volumeErrorId : undefined}
          onChange={(event) =>
            edit({ metronome_volume: percentToVolume(event.target.valueAsNumber) })
          }
        />
        {errors.metronome_volume && (
          <span id={volumeErrorId} className="text-sm text-danger">
            {errors.metronome_volume}
          </span>
        )}
      </div>
      <MetronomeVoiceFields voice={voice} onChange={(next) => edit(metronomeVoiceSettings(next))} />
      {voiceError && <p className="text-sm text-danger">{voiceError}</p>}
      <MetronomeSampleButton voice={voice} volume={values.metronome_volume} />
    </fieldset>
  );
}

function CountInFieldset({ values, errors, edit }: FieldsetProps) {
  // The mode only matters when there's a count-in to play.
  const countInOff = values.count_in_bars === 0;
  const modeNoteId = useId();

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className={`mb-2 ${sectionHeadingClass}`}>Count-in</legend>
      <div role="radiogroup" aria-label="Count-in length" className="flex flex-wrap gap-2">
        {COUNT_IN_BAR_OPTIONS.map((bars) => (
          <label key={bars} className={pillClass}>
            <input
              type="radio"
              name="count_in_bars"
              className="accent-brand"
              checked={values.count_in_bars === bars}
              onChange={() => edit({ count_in_bars: bars })}
            />
            {COUNT_IN_BARS_LABELS[bars]}
          </label>
        ))}
      </div>
      {errors.count_in_bars && <p className="text-sm text-danger">{errors.count_in_bars}</p>}
      <div
        role="radiogroup"
        aria-label="When the count-in plays"
        aria-describedby={countInOff ? modeNoteId : undefined}
        className="flex flex-col gap-1"
      >
        {(Object.keys(COUNT_IN_MODE_LABELS) as CountInMode[]).map((mode) => (
          <label
            key={mode}
            className={`flex min-h-touch items-center gap-3 ${countInOff ? 'text-ink-muted opacity-60' : ''}`}
          >
            <input
              type="radio"
              name="count_in_mode"
              className="size-5 accent-brand"
              checked={values.count_in_mode === mode}
              disabled={countInOff}
              onChange={() => edit({ count_in_mode: mode })}
            />
            {COUNT_IN_MODE_LABELS[mode]}
          </label>
        ))}
      </div>
      {/* Off controls say why they are off (NN/g): otherwise they read as broken. */}
      {countInOff && (
        <p id={modeNoteId} className="text-sm text-ink-muted">
          Choose 1 bar or 2 bars to say when the count-in plays.
        </p>
      )}
      {errors.count_in_mode && <p className="text-sm text-danger">{errors.count_in_mode}</p>}
    </fieldset>
  );
}

function DrumsFieldset({ values, edit }: FieldsetProps) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className={`mb-2 ${sectionHeadingClass}`}>Drums</legend>
      <label className="flex min-h-touch items-center gap-3">
        <input
          type="checkbox"
          className="size-5 accent-brand"
          checked={values.drums_muted_default}
          onChange={(event) => edit({ drums_muted_default: event.target.checked })}
        />
        Mute the drum track by default (play along to the band)
      </label>
    </fieldset>
  );
}

/**
 * The day a week starts on. It moves only what is counted in calendar weeks,
 * and the note says which those are: nobody should have to find out by
 * changing it and reading Stats.
 */
function WeekFieldset({ values, errors, edit }: FieldsetProps) {
  const noteId = useId();
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className={`mb-2 ${sectionHeadingClass}`}>Week</legend>
      <div
        role="radiogroup"
        aria-label="Week starts on"
        aria-describedby={noteId}
        className="flex flex-wrap gap-2"
      >
        {WEEK_START_CHOICES.map((day) => (
          <label key={day} className={pillClass}>
            <input
              type="radio"
              name="week_starts_on"
              className="accent-brand"
              checked={values.week_starts_on === day}
              onChange={() => edit({ week_starts_on: day })}
            />
            {WEEKDAY_NAMES[day]}
          </label>
        ))}
      </div>
      <p id={noteId} className="text-sm text-ink-muted">
        The day your week starts on, for weekly streaks and the practice-days map on Stats.
      </p>
      {errors.week_starts_on && <p className="text-sm text-danger">{errors.week_starts_on}</p>}
    </fieldset>
  );
}

/**
 * The single-letter shortcuts switch (WCAG 2.1.4). Kept on this device, not
 * in `user_settings`, and saved the moment it changes: it isn't part of the
 * account's form, its draft or its Save button, and it is there whether or
 * not the account's settings have loaded.
 */
function KeyboardSection() {
  const on = useCharacterKeysOn();
  // Storage refused the last save: it applies to this page only.
  const [notKept, setNotKept] = useState(false);
  const descriptionId = useId();
  const saveModelId = useId();

  return (
    <section className={`${cardClass} flex max-w-xl flex-col gap-3 p-5`}>
      <div className="flex flex-col gap-1">
        <h2 className={sectionHeadingClass}>Keyboard on this device</h2>
        <p id={saveModelId} className="flex items-start gap-2 text-sm text-ink-muted">
          <Icon name="keyboard" className="mt-0.5 size-4" />
          Saved on this device as soon as you change it.
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <label className="flex min-h-touch items-center gap-3">
          <input
            type="checkbox"
            className="size-5 accent-brand"
            checked={on}
            aria-describedby={`${saveModelId} ${descriptionId}`}
            onChange={(event) => setNotKept(!saveCharacterKeysOn(event.target.checked))}
          />
          Single-letter shortcuts
        </label>
        <p id={descriptionId} className="text-sm text-ink-muted">
          {characterKeysLabel()} on the song page. Turn them off if speech input or a stray key
          press sets them off. Space, the arrow keys and Page Up / Page Down (pedals) keep working
          either way.
        </p>
      </div>
      <p role="status" className="text-sm text-warning">
        {notKept ? 'This browser won’t keep this after the app is closed.' : ''}
      </p>
    </section>
  );
}
