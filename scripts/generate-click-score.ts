/**
 * Builds the combined click and backing score played in Free practice
 * from src/features/freePractice/grooves/catalogue.ts, as a Guitar Pro file the
 * player loads like any song's.
 * Run with: npm run click-score
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as alphaTab from '@coderline/alphatab';
import { combinedScoreTex } from '../src/features/freePractice/grooves/catalogue.ts';

const file = fileURLToPath(new URL('../src/features/freePractice/click.gp', import.meta.url));
const settings = new alphaTab.Settings();

const importer = new alphaTab.importer.AlphaTexImporter();
importer.initFromString(combinedScoreTex(), settings);
const score = importer.readScore();

// As for the fixtures: a warning means the tex was read differently than written.
const { Warning } = alphaTab.importer.alphaTex.AlphaTexDiagnosticsSeverity;
const warnings = [
  ...importer.lexerDiagnostics,
  ...importer.parserDiagnostics,
  ...importer.semanticDiagnostics,
].filter((d) => d.severity >= Warning);
if (warnings.length > 0) {
  const lines = warnings.map((d) => `  line ${d.start?.line}:${d.start?.col} ${d.message}`);
  throw new Error(`alphaTex warnings in the click score:\n${lines.join('\n')}`);
}

const bytes = new alphaTab.exporter.Gp7Exporter().export(score, settings);
writeFileSync(file, bytes);
console.log(`wrote ${file} (${score.masterBars.length} bars, ${bytes.length} bytes)`);
