import { test, expect, signIn } from './auth';
import { navLink } from './practicePage';
import { bpm } from './freePracticePage';

test('Free practice switches out of Routines on the same route without resetting the player or draft', async ({
  page,
  user,
}) => {
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await signIn(page, user);
  await navLink(page, 'Free practice').click();
  await press('Routines');
  const draft = page.getByLabel('Instruction (optional)');
  await press('Add current');
  await draft.fill('Leave room on beat four');
  await navLink(page, 'Free practice').click();
  await expect(page.getByRole('region', { name: 'Metronome' })).toBeVisible();
  await press('Faster by 5 BPM');
  await expect(bpm(page)).toHaveText('125');
  await press('Routines');
  await expect(draft).toHaveValue('Leave room on beat four');
  await navLink(page, 'Free practice').click();
  await expect(bpm(page)).toBeVisible();
  await expect(bpm(page)).toHaveText('125');
  await press('Routines');
  await expect(draft).toHaveValue('Leave room on beat four');
});
