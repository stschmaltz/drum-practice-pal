import { useState } from 'react';
import { offlineGeneration } from './offlineData';

/**
 * The sign-in a signed-in screen mounted under (offlineData.ts's generation,
 * which every sign-out moves on before the guard unmounts anything). A queued
 * write made from the screen is queued with it (`putOutboxEntry`), so one that
 * starts in the moment after a sign-out, before the screen has gone, is kept
 * for the user's next sign-in and not held as the next sign-in's.
 */
export function useSignedInAt(): number {
  return useState(offlineGeneration)[0];
}
