import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// data.ts keeps what it has loaded: each test imports it afresh
const reload = vi.fn();
beforeEach(() => {
  vi.resetModules();
  reload.mockReset();
  const items = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  });
  vi.stubGlobal('location', { reload });
  vi.stubGlobal('navigator', { onLine: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const respond = (body: string, type: string) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, { headers: { 'content-type': type } }))
  );

describe('the travel JSON', () => {
  it('is there at once once it has come', async () => {
    respond('{"1":[]}', 'application/json');
    const { loadTravelLinks } = await import('./data');
    expect(loadTravelLinks.now()).toBeUndefined();
    expect(await loadTravelLinks()).toEqual({ 1: [] });
    expect(loadTravelLinks.now()).toEqual({ 1: [] });
  });

  it("takes the response the page's head asked for, once", async () => {
    respond('{"2":[]}', 'application/json');
    vi.stubGlobal('window', {
      __earlyTravelLinks: Promise.resolve(
        new Response('{"1":[]}', {
          headers: { 'content-type': 'application/json' },
        })
      ),
    });
    const { loadTravelLinks } = await import('./data');
    expect(await loadTravelLinks()).toEqual({ 1: [] });
    expect(fetch).not.toHaveBeenCalled();
    expect(window.__earlyTravelLinks).toBeUndefined();
  });

  it('reloads the page when a redeploy has removed it', async () => {
    // the rewrite in vercel.json gives the app's page for a file that's gone
    respond('<!doctype html>', 'text/html; charset=utf-8');
    const { loadTravelLinks } = await import('./data');
    const settled = vi.fn();
    loadTravelLinks().then(settled, settled);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    await new Promise((done) => setTimeout(done, 10));
    expect(settled).not.toHaveBeenCalled();
  });

  it('fails instead when a reload a moment ago did not help', async () => {
    respond('<!doctype html>', 'text/html; charset=utf-8');
    sessionStorage.setItem('reloaded-for-chunk', String(Date.now()));
    const { loadTravelLinks } = await import('./data');
    await expect(loadTravelLinks()).rejects.toThrow('newer build');
    expect(reload).not.toHaveBeenCalled();
  });
});
