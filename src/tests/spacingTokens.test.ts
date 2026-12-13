import { describe, expect, it } from 'vitest';

const componentModules = import.meta.glob<string>('../components/**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
});

describe('Tailwind spacing token compliance', () => {
  it('contains no arbitrary pixel margin, padding, or gap classes except h-[1px]', () => {
    const forbiddenPattern =
      /\b(?:m|mt|mr|mb|ml|mx|my|p|pt|pr|pb|pl|px|py|gap|space-x|space-y)-\[\d+px\]/g;

    const violations: string[] = [];
    const entries = Object.entries(componentModules);
    expect(entries.length).toBeGreaterThan(0);

    for (const [filePath, source] of entries) {
      const matches = source.match(forbiddenPattern);
      if (matches) {
        violations.push(`${filePath}: ${matches.join(', ')}`);
      }
    }

    expect(violations).toEqual([]);
  });
});
