import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * AGENTS.md and what CLAUDE.md imports load into every agent session, so they stay small
 * and point to the area guides, which are read only when they are needed.
 */
const ALWAYS_LOADED_MAX_BYTES = 32 * 1024;

const read = (path: string) => readFileSync(path, 'utf8');

describe('the agent docs', () => {
  it('keeps AGENTS.md small enough to load everywhere', () => {
    expect(Buffer.byteLength(read('AGENTS.md'))).toBeLessThanOrEqual(ALWAYS_LOADED_MAX_BYTES);
  });

  it('imports nothing but AGENTS.md into CLAUDE.md', () => {
    const imports = read('CLAUDE.md').match(/(?<=^|\s)@\S+/g);
    expect(imports).toEqual(['@AGENTS.md']);
  });

  it('lists every area guide in AGENTS.md, and none that is missing', () => {
    const listed = [...read('AGENTS.md').matchAll(/\]\(docs\/agents\/([\w-]+\.md)\)/g)].map(
      (match) => match[1],
    );
    expect(listed.toSorted()).toEqual(readdirSync('docs/agents').toSorted());
  });

  it('names every section of a guide in its entry, so a mention of one can be found', () => {
    const entries = read('AGENTS.md').split('\n');
    for (const guide of readdirSync('docs/agents')) {
      const entry = entries.find((line) => line.includes(`](docs/agents/${guide})`)) ?? '';
      const sections = [...read(`docs/agents/${guide}`).matchAll(/^## (.+)$/gm)];
      expect(sections.length, guide).toBeGreaterThan(0);
      for (const section of sections) expect(entry, guide).toContain(section[1]);
    }
  });
});
