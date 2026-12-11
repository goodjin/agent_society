// @ts-nocheck
import { describe, expect, it } from 'vitest';

describe('Node.js start entrypoint', () => {
  it('can be imported without starting the server', async () => {
    const entrypoint = await import('../../start.js');

    expect(entrypoint.parseArgs(['--port', '3100', './data'])).toEqual({
      dataDir: './data',
      port: 3100,
      openBrowser: true,
    });
    expect(entrypoint.getBrowserCommand('darwin')).toBe('open');
  });
});
