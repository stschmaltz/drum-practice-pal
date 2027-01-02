/// <reference lib="dom" />
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { createE2eUser, deleteE2eUser, expect, signIn, test, type E2eUser } from './auth';
import { bpm, openFreePractice, pageOverflow, textSize } from './freePracticePage';
import { playButton, uploadFixture } from './playerPage';
import {
  addLoops,
  freeSessionsOf,
  loopsOf,
  navLink,
  sessionCount,
  sessionsOf,
  shortSessions,
  songSessionsOf,
} from './practicePage';

const admin = createAdminClient();
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const saved = (page: Page) => page.getByRole('region', { name: 'Saved routines' });
const step = (page: Page) => page.getByRole('region', { name: 'Current step' });
const click = { kind: 'click', label: 'Even hands', minutes: 5, beatsPerBar: 4, beatUnit: 4 };
const firstCue = 'No band today? Use the spare chart. Skip this if you are tired.';
const meters = {
  version: 1,
  routines: [
    {
      name: 'Two meters',
      steps: [
        { ...click, beatsPerBar: 6, beatUnit: 8, suggestedBpm: 90, cue: firstCue },
        { ...click, suggestedBpm: 90, cue: 'Compare the pulses.' },
      ],
    },
  ],
};

async function choosePlan(page: Page, plan: unknown) {
  await page.getByLabel('Import a plan file', { exact: true }).setInputFiles({
    name: 'coach.json',
    mimeType: 'application/json',
    buffer: Buffer.from(typeof plan === 'string' ? plan : JSON.stringify(plan)),
  });
}

async function routineNames(user: E2eUser) {
  const { data, error } = await admin
    .from('routines')
    .select('name,revision')
    .eq('user_id', user.id)
    .order('name');
  if (error) throw error;
  return data;
}

test('a preview can be cancelled and both fresh clicks retain their own meter when reopened', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await press(page, 'Routines');
  await choosePlan(page, meters);
  await expect(page.getByText(firstCue, { exact: true })).toBeVisible();
  await press(page, 'Cancel');
  await expect(page.getByText(firstCue, { exact: true })).toHaveCount(0);
  expect(await routineNames(user)).toEqual([]);

  await choosePlan(page, meters);
  await press(page, 'Save selected');
  await press(page, 'Done');
  await page.reload();
  await press(page, 'Routines');
  await saved(page).getByRole('button', { name: 'Two meters', exact: true }).click();
  await expect(step(page)).toContainText('6/8');
  await expect(step(page)).toContainText(firstCue);
  await expect(bpm(page)).toHaveText('90');
  await press(page, 'Next');
  await expect(step(page)).toContainText('4/4');
  await expect(bpm(page)).toHaveText('90');
  await expect(step(page)).toContainText('Compare the pulses.');
  await press(page, 'End');
  expect(await freeSessionsOf(user)).toEqual([]);
});

test('one match binds repeated loops and a lost second response retries only the unfinished write', async ({
  page,
  user,
}) => {
  test.setTimeout(90_000);
  await shortSessions(page, 2);
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  await addLoops(user, [
    { name: 'Intro', firstBar: 1, lastBar: 2 },
    { name: 'Bridge', firstBar: 5, lastBar: 6 },
  ]);
  const bridge = (await loopsOf(user)).find((row) => row.name === 'Bridge')!;
  await navLink(page, 'Free practice').click();
  await press(page, 'Routines');
  const loop = {
    kind: 'loop',
    label: 'Pick a transition',
    minutes: 5,
    startBar: 5,
    endBar: 6,
    targetKey: 'bridge',
  };
  const plans = {
    version: 1,
    routines: [
      { name: 'First pass', steps: [{ ...loop, cue: 'Go slowly.' }] },
      {
        name: 'Retest',
        steps: [{ ...loop, label: 'Same change', cue: 'Listen for the downbeat.' }],
      },
      { name: 'Optional', steps: [click] },
    ],
  };
  const writes: unknown[] = [];
  await page.route('**/rest/v1/rpc/save_routine*', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    writes.push(route.request().postDataJSON());
    if (writes.length !== 2) return route.continue();
    // The second write committed. Only its acknowledgement failed to arrive.
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    await route.abort('failed');
  });
  await choosePlan(page, plans);
  await page.getByRole('checkbox', { name: /Optional/ }).uncheck();
  await press(page, 'Match bridge');
  await page
    .getByRole('region', { name: 'Choose a song' })
    .getByRole('button', { name: /^Multi Track/ })
    .click();
  const choices = page.getByRole('region', { name: 'Choose a source' });
  await expect(choices.getByRole('button', { name: /Intro.*Bars 1 to 2/ })).toBeVisible();
  await expect(choices.getByRole('button', { name: /Whole tab|First listen/ })).toHaveCount(0);
  await choices.getByRole('button', { name: /Bridge.*Bars 5 to 6/ }).click();
  await expect(choices).toHaveCount(0);
  expect(writes).toEqual([]);
  await press(page, 'Save selected');
  await expect(page.getByRole('button', { name: 'Retry remaining' })).toBeEnabled();
  expect(writes).toHaveLength(2);
  await page.reload();
  await press(page, 'Routines');
  await expect(page.getByText(/First pass.*Saved/)).toBeVisible();
  await expect(page.getByText(/Retest.*Unconfirmed/)).toBeVisible();
  await press(page, 'Retry remaining');
  await press(page, 'Done');
  expect(writes).toHaveLength(3);
  expect(writes[1]).toEqual(writes[2]);
  expect(await routineNames(user)).toEqual([
    { name: 'First pass', revision: 1 },
    { name: 'Retest', revision: 1 },
  ]);
  const { data, error } = await admin
    .from('routine_steps')
    .select('loop_id,cue')
    .eq('user_id', user.id)
    .order('cue');
  if (error) throw error;
  expect(data).toEqual([
    { loop_id: bridge.id, cue: 'Go slowly.' },
    { loop_id: bridge.id, cue: 'Listen for the downbeat.' },
  ]);
  await choosePlan(page, plans);
  await expect(page.getByText(/already|same name|conflict/i).first()).toBeVisible();
  await press(page, 'Cancel');
  expect(writes).toHaveLength(3);
  await press(page, 'New routine');
  await press(page, 'Add current');
  const draftCue = page.getByLabel('Instruction (optional)');
  await draftCue.fill('Keep these four bars for later.');
  await saved(page).getByRole('button', { name: 'Retest', exact: true }).click();
  await expect(step(page)).toContainText('Listen for the downbeat.');
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  // The drummer needs both the coach's exercise and the current source once the loop loads.
  const heading = step(page).getByRole('heading');
  await expect(heading).toContainText('Bridge');
  await expect(heading).toContainText('Same change');
  const source = heading.getByText(/Bridge.*Bars 5 to 6/);
  await expect(source).toBeVisible();
  // A truncated source can hide the bar range from a drummer using a touch screen.
  const overflow = await source.evaluate((line) => line.scrollWidth - line.clientWidth);
  expect(overflow, 'hidden source text in pixels').toBeLessThanOrEqual(1);
  await expect(playButton(page)).toHaveText('Play');
  expect(await sessionsOf(user)).toEqual([]);
  expect(await songSessionsOf(user)).toEqual([]);
  expect(await freeSessionsOf(user)).toEqual([]);
  await playButton(page).click();
  await expect(step(page).getByRole('timer')).toHaveText(/4:5[0-6]/, { timeout: 10_000 });
  await press(page, 'End');
  await sessionCount(user).toBe(1);
  expect((await sessionsOf(user))[0]?.loop_id).toBe(bridge.id);
  await press(page, 'Routines');
  await expect(draftCue).toHaveValue('Keep these four bars for later.');
});

test('a bad step refuses the whole file before any save and leaves a fresh pick available @one-size', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await press(page, 'Routines');
  const writes: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/rpc/save_routine') && req.method() === 'POST') writes.push(req.url());
  });
  await choosePlan(page, {
    version: 1,
    routines: [
      ...meters.routines,
      { name: 'Bad', steps: [click, { ...click, kind: 'invalid-private-value' }] },
    ],
  });
  await expect(page.getByRole('alert')).toContainText(/Routine 2, step 2/);
  await expect(page.getByText('invalid-private-value')).toHaveCount(0);
  await choosePlan(page, await readFile('tests/fixtures/plans/unsupported-version.json', 'utf8'));
  await expect(page.getByRole('alert')).toContainText('version 1');
  await choosePlan(page, await readFile('tests/fixtures/plans/conflicting-key.json', 'utf8'));
  await expect(page.getByRole('alert')).toContainText(/Routine 1, step 2.*conflicting/);
  await choosePlan(page, {
    version: 1,
    routines: [{ name: 'Invalid length', steps: [{ ...click, minutes: 181 }] }],
  });
  await expect(page.getByRole('alert')).toContainText(/Routine 1, step 1.*180/);
  await choosePlan(page, '{');
  await expect(page.getByRole('alert')).toContainText(/JSON/);
  await choosePlan(page, ' '.repeat(512 * 1024) + '{}');
  await expect(page.getByRole('alert')).toContainText(/512/);
  const literal = '<strong>Solo</strong>, use the spare chart.';
  await choosePlan(page, {
    version: 1,
    routines: [{ name: 'Recovered', steps: [{ ...click, cue: literal }] }],
  });
  await expect(page.getByText(literal, { exact: true })).toBeVisible();
  await press(page, 'Cancel');
  expect(writes).toEqual([]);
  expect(await routineNames(user)).toEqual([]);
});

test('export the hour and short session offline, preview in a new account and leave missing materials open @one-size', async ({
  page,
  context,
  browser,
  user,
}) => {
  test.setTimeout(90000);
  await openFreePractice(page, user);
  await press(page, 'New');
  await press(page, 'Double strokes');
  await expect(page.getByRole('button', { name: 'Double strokes', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await press(page, 'Routines');
  await choosePlan(page, await readFile('tests/fixtures/plans/coaching-plan.json', 'utf8'));
  await press(page, 'Match paradiddles');
  await page
    .getByRole('region', { name: 'Match practice' })
    .getByRole('button', { name: 'Double strokes' })
    .click();
  await press(page, 'Save selected');
  await press(page, 'Done');
  await expect(saved(page)).toContainText('60 min');
  await expect(saved(page)).toContainText('20 min');

  await context.setOffline(true);
  let json: string;
  try {
    await expect(page.getByTestId('app-banner')).toContainText("You're offline");
    await press(page, 'Export');
    await page.getByRole('checkbox', { name: /Sample hour/ }).check();
    await page.getByRole('checkbox', { name: /Short session/ }).check();
    const download = page.waitForEvent('download');
    await press(page, 'Download JSON');
    json = await readFile(await (await download).path(), 'utf8');
    expect(json).not.toContain(user.id);
    expect(json).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-|https?:|suggestedBpm|capturedBpm|practiceId|writeId/,
    );
    const exported = JSON.parse(json);
    expect(exported).toMatchObject({
      version: 1,
      routines: [{ name: 'Sample hour' }, { name: 'Short session' }],
    });
    const sharedPractice = exported.routines[0].steps[0].targetKey;
    expect(sharedPractice).toEqual(expect.any(String));
    expect(exported.routines[1].steps[0].targetKey).toBe(sharedPractice);
    await press(page, 'Cancel');
    await choosePlan(page, json);
    await expect(page.getByRole('checkbox', { name: /Sample hour/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save selected' })).toBeDisabled();
    await press(page, 'Cancel');
  } finally {
    await context.setOffline(false);
  }
  const second = await createE2eUser('coach-copy');
  try {
    const otherContext = await browser.newContext();
    try {
      const other = await otherContext.newPage();
      await openFreePractice(other, second);
      await press(other, 'Routines');
      await choosePlan(other, json);
      await press(other, 'Save selected');
      await press(other, 'Done');
      await saved(other).getByRole('button', { name: 'Short session', exact: true }).click();
      await expect(step(other)).toContainText('Paradiddles');
      await expect(step(other).getByRole('button', { name: 'Skip' })).toBeEnabled();
      await expect(
        other.getByRole('button', { name: 'Play', disabled: false, exact: true }),
      ).toHaveCount(0);
      expect(await freeSessionsOf(second)).toEqual([]);
    } finally {
      await otherContext.close();
    }
  } finally {
    await deleteE2eUser(second);
  }
});

test('an interrupted import belongs to one tab visit and cannot follow an account change @one-size', async ({
  page,
  user,
}) => {
  const second = await createE2eUser('change-owner');
  try {
    await openFreePractice(page, user);
    await press(page, 'Routines');
    const sent: string[] = [];
    await page.route('**/rest/v1/rpc/save_routine*', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      sent.push(route.request().postDataJSON().p_name);
      if (sent.length === 2) return route.abort('failed');
      return route.continue();
    });
    await choosePlan(page, {
      version: 1,
      routines: ['Saved once', 'Private cue', 'Never sent'].map((name) => ({
        name,
        steps: [click],
      })),
    });
    await press(page, 'Save selected');
    await expect(page.getByRole('button', { name: 'Retry remaining' })).toBeEnabled();
    await expect(page.getByText(/1 of 3 saved/)).toBeVisible();
    await page.reload();
    await press(page, 'Routines');
    await expect(page.getByText(/Private cue.*Unconfirmed/)).toBeVisible();

    // Same tab. Signing the original owner back in must not resurrect their abandoned import.
    await openFreePractice(page, second);
    await press(page, 'Routines');
    await expect(page.getByLabel('Import a plan file', { exact: true })).toBeEnabled();
    await expect(page.getByText(/Private cue|Never sent|Saved once/)).toHaveCount(0);
    await openFreePractice(page, user);
    await press(page, 'Routines');
    await expect(page.getByLabel('Import a plan file', { exact: true })).toBeEnabled();
    await expect(
      saved(page).getByRole('button', { name: 'Saved once', exact: true }),
    ).toBeVisible();
    expect(sent).toEqual(['Saved once', 'Private cue']);
    expect(await routineNames(user)).toEqual([{ name: 'Saved once', revision: 1 }]);
    expect(await routineNames(second)).toEqual([]);
  } finally {
    await deleteE2eUser(second);
  }
});

test('same-name routines have distinct accessible choices on import and export @one-size', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await press(page, 'Routines');
  await choosePlan(page, {
    version: 1,
    routines: ['Left hand', 'Right hand'].map((cue) => ({
      name: 'Same',
      steps: [{ ...click, cue }],
    })),
  });
  const choices = page.getByRole('checkbox', { name: /Same/ });
  await expect(choices.first()).toHaveAccessibleName('1. Same');
  await expect(choices.last()).toHaveAccessibleName('2. Same');
  await press(page, 'Save selected');
  await press(page, 'Done');
  await press(page, 'Export');
  await page.getByRole('checkbox', { name: /Same.*Left hand/ }).uncheck();
  await expect(page.getByRole('checkbox', { name: /Same.*Right hand/ })).toBeChecked();
  const download = page.waitForEvent('download');
  await press(page, 'Download JSON');
  const json = await readFile(await (await download).path(), 'utf8');
  expect(JSON.parse(json).routines).toMatchObject([
    { name: 'Same', steps: [{ cue: 'Right hand' }] },
  ]);
});

test('deleted match stops a partial import and explains rematching after reload @one-size', async ({
  page,
  user,
}) => {
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  await addLoops(user, [{ name: 'Bridge', firstBar: 5, lastBar: 6 }]);
  const bridge = (await loopsOf(user))[0]!;
  await navLink(page, 'Free practice').click();
  await press(page, 'Routines');
  await choosePlan(page, {
    version: 1,
    routines: [
      { name: 'First', steps: [click] },
      { name: 'Second', steps: [{ kind: 'loop', label: 'Bridge', targetKey: 'bridge' }] },
      { name: 'Last', steps: [click] },
    ],
  });
  await press(page, 'Match bridge');
  await page.getByRole('button', { name: /^Multi Track/ }).click();
  await page.getByRole('button', { name: /Bridge.*Bars 5 to 6/ }).click();
  const { error } = await admin
    .from('loops')
    .delete()
    .eq('user_id', user.id)
    .eq('id', bridge.id)
    .select('id')
    .single();
  if (error) throw error;
  await press(page, 'Save selected');
  await expect(page.getByRole('alert')).toContainText(/rematch/i);
  await page.reload();
  await press(page, 'Routines');
  await expect(page.getByRole('alert')).toContainText(/rematch/i);
  await expect(page.getByRole('button', { name: 'Retry remaining' })).toHaveCount(0);
  await expect(page.getByText('1 of 3 saved')).toBeVisible();
  await press(page, 'Stop importing');
  expect(await routineNames(user)).toEqual([{ name: 'First', revision: 1 }]);
});

test('a copy saved without an answer and then edited elsewhere counts as saved, and the import goes on @one-size', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await press(page, 'Routines');
  let sent = 0;
  await page.route('**/rest/v1/rpc/save_routine*', async (route) => {
    if (route.request().method() !== 'POST' || ++sent > 1) return route.continue();
    // Committed, but the answer never arrives.
    expect((await route.fetch()).ok()).toBe(true);
    await route.abort('failed');
  });
  await choosePlan(page, {
    version: 1,
    routines: [
      { name: 'First', steps: [click] },
      { name: 'Second', steps: [click] },
    ],
  });
  await press(page, 'Save selected');
  await expect(page.getByRole('button', { name: 'Retry remaining' })).toBeEnabled();

  // The other device's edit moves the copy on to a new write and revision.
  const { error } = await admin
    .from('routines')
    .update({ name: 'First, edited', revision: 2, write_id: randomUUID() })
    .eq('user_id', user.id)
    .eq('name', 'First')
    .select('id')
    .single();
  if (error) throw error;
  await press(page, 'Retry remaining');
  await expect(page.getByText('2 of 2 saved')).toBeVisible();
  await press(page, 'Done');
  expect(sent).toBe(3);
  expect(await routineNames(user)).toEqual([
    { name: 'First, edited', revision: 2 },
    { name: 'Second', revision: 1 },
  ]);
  await expect(saved(page)).toContainText('First, edited');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('recover unmatched clicks and grooves with a named practice for this run', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await press(page, 'New');
  await press(page, 'Double strokes');
  await expect(page.getByRole('button', { name: 'Double strokes', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await press(page, 'Routines');
  await choosePlan(page, {
    version: 1,
    routines: [
      {
        name: 'Recover',
        steps: [
          { ...click, targetKey: 'hands', beatsPerBar: 6, beatUnit: 8, suggestedBpm: 90 },
          { kind: 'groove', label: 'Play along', grooveKey: 'rock', targetKey: 'hands' },
        ],
      },
    ],
  });
  await press(page, 'Save selected');
  await press(page, 'Done');
  await saved(page).getByRole('button', { name: 'Recover', exact: true }).click();
  for (const sound of ['6/8', 'Straight-eighths rock']) {
    await press(page, 'Replace');
    const choices = step(page).getByRole('group', { name: 'Swap for' });
    await expect(choices).toBeVisible();
    await choices.getByRole('button', { name: 'Cancel' }).press('Enter');
    const replace = step(page).getByRole('button', { name: 'Replace' });
    await expect(replace).toBeFocused();
    await replace.press('Enter');
    await choices.getByRole('button', { name: 'Double strokes' }).click();
    await press(page, 'Just this time');
    await expect(step(page).getByRole('heading')).toContainText('Double strokes');
    await expect(step(page)).toContainText(sound);
    if (sound === '6/8') {
      await expect(bpm(page)).toHaveText('90');
      await press(page, 'Next');
    }
  }
  await press(page, 'End');
  expect(await freeSessionsOf(user)).toEqual([]);
  expect(await routineNames(user)).toEqual([{ name: 'Recover', revision: 1 }]);
});

test('review a month, then choose one session without matching the others', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await press(page, 'Routines');
  const cue = 'Keep the downbeat steady through the fill.';
  await choosePlan(page, {
    version: 1,
    routines: Array.from({ length: 16 }, (_, i) => ({
      name: 'Session ' + (i + 1) + ' · ' + (i % 2 ? 'Build the chorus' : 'Find the pocket'),
      steps: [
        { ...click, cue },
        { ...click, label: 'Single pedal', minutes: 10, targetKey: 'foot' },
        { kind: 'first', label: 'Listen by ear', minutes: 10, targetKey: 'track-' + (i + 1) },
        {
          kind: 'loop',
          label: 'Bridge transition',
          startBar: 15,
          endBar: 21,
          minutes: 20,
          targetKey: 'bridge',
        },
        { kind: 'loop', label: 'Jam over a riff', minutes: 15, targetKey: 'riff-' + (1 + (i % 4)) },
      ],
    })),
  });
  const preview = page.getByRole('region', { name: 'Import routines' });
  const save = preview.getByRole('button', { name: 'Save selected' });
  await expect(preview).toContainText('80 steps · 16 hr');
  await expect(preview).toContainText('0 of 22 items matched');
  await expect(save).toBeEnabled();
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(preview.getByText(cue)).toHaveCount(0);
  await press(page, 'Steps for 1. Session 1 · Find the pocket');
  await expect(preview.getByText(cue)).toBeVisible();
  if (page.viewportSize()?.width === 390) {
    await page.setViewportSize({ width: 320, height: 740 });
    await textSize(page, 125);
  }
  expect((await pageOverflow(page)).across).toBe(0);
  await press(page, 'Clear selection');
  await expect(save).toBeDisabled();
  await preview.getByRole('checkbox', { name: /Session 16/ }).check();
  await expect(preview).toContainText('0 of 4 items matched');
  await press(page, 'Jump to materials (4)');
  const materials = page.getByRole('region', { name: 'Materials' });
  await expect(materials).toBeFocused();
  await expect(materials.getByRole('button', { name: 'Match track-1', exact: true })).toHaveCount(
    0,
  );
  await expect(
    materials.getByRole('button', { name: 'Match track-16', exact: true }),
  ).toBeVisible();
  await press(page, 'Back to selection');
  await expect(save).toBeInViewport({ ratio: 1 });
  await press(page, 'Save selected');
  await press(page, 'Done');
  const heading = page.getByRole('heading', { name: 'Routines', exact: true });
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(heading).toBeFocused();
  expect(await routineNames(user)).toEqual([
    { name: 'Session 16 · Build the chorus', revision: 1 },
  ]);
  expect(await sessionsOf(user)).toEqual([]);
});
