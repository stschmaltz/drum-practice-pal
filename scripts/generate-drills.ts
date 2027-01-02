/**
 * Writes each drill's Guitar Pro file (Unit 33) from the catalogue in
 * src/features/drills, and removes files whose drill has gone. The screens
 * load them like any song's file.
 * Run with: npm run drills
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as alphaTab from '@coderline/alphatab';
import { DRILLS } from '../src/features/drills/catalogue.ts';
import { drillScoreTex } from '../src/features/drills/drillTex.ts';

const directory = fileURLToPath(new URL('../src/features/drills/scores/', import.meta.url));
const settings = new alphaTab.Settings();
const { Warning } = alphaTab.importer.alphaTex.AlphaTexDiagnosticsSeverity;

/** As for the fixtures: a warning means the tex was read differently than written. */
function scoreFromTex(key: string, tex: string): alphaTab.model.Score {
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(tex, settings);
  let score: alphaTab.model.Score | null = null;
  let failure: unknown = null;
  try {
    score = importer.readScore();
  } catch (error) {
    failure = error;
  }
  const lines = [
    ...importer.lexerDiagnostics,
    ...importer.parserDiagnostics,
    ...importer.semanticDiagnostics,
  ]
    .filter((diagnostic) => diagnostic.severity >= Warning)
    .map((d) => `  line ${d.start?.line}:${d.start?.col} ${d.message}`);
  if (!score || lines.length > 0) {
    throw new Error(`alphaTex problems in the drill "${key}":\n${lines.join('\n')}`, {
      cause: failure,
    });
  }
  return score;
}

// Every score is read before any file is touched, so a mistake leaves the last good set.
const files = DRILLS.map((drill) => ({
  name: `${drill.key}.gp`,
  bytes: new alphaTab.exporter.Gp7Exporter().export(
    scoreFromTex(drill.key, drillScoreTex(drill)),
    settings,
  ),
}));

mkdirSync(directory, { recursive: true });
for (const { name, bytes } of files) writeFileSync(join(directory, name), bytes);

const current = new Set(files.map((file) => file.name));
const stale = readdirSync(directory).filter((name) => name.endsWith('.gp') && !current.has(name));
for (const name of stale) rmSync(join(directory, name));

const total = files.reduce((sum, file) => sum + file.bytes.length, 0);
console.log(`wrote ${files.length} drills to ${directory} (${total} bytes)`);
if (stale.length > 0) console.log(`removed ${stale.join(', ')}`);
