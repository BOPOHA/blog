import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../static/js/regional-consent.js', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
async function setup({ policy = 'opt-in', saved, gpc = false, response, blockedStorage = false, mode = 'ga4' } = {}) {
  const listeners = {};
  const accept = { dataset: { consent: 'granted' }, disabled: false };
  const reject = { dataset: { consent: 'denied' } };
  const banner = {
    dataset: { storageKey: 'site-choice', googleId: mode === 'gtm' ? 'GTM-TEST' : 'G-TEST', googleMode: mode },
    hidden: true, classList: { remove() {} },
    querySelector: () => accept,
    addEventListener: (name, handler) => { listeners[name] = handler; }
  };
  let settingsHandler;
  const settings = { addEventListener: (_, handler) => { settingsHandler = handler; } };
  const storage = new Map(saved === undefined ? [] : [['site-choice', saved]]);
  const tags = [];
  const cookies = new Map([['_ga', '123'], ['essential', 'keep']]);
  let reloads = 0;
  let lookups = 0;
  const document = {
    querySelector: () => banner, querySelectorAll: () => [settings],
    createElement: () => ({}), head: { append: script => tags.push(script) },
    get cookie() { return [...cookies].map(([name, value]) => `${name}=${value}`).join('; '); },
    set cookie(value) { const name = value.split('=')[0]; if (value.includes('Max-Age=0')) cookies.delete(name); }
  };
  const window = {};
  vm.runInNewContext(source, {
    window, document, navigator: { globalPrivacyControl: gpc }, Date, AbortSignal,
    location: { hostname: 'example.com', reload: () => { reloads++; } },
    localStorage: {
      getItem: key => { if (blockedStorage) throw new Error('blocked'); return storage.get(key) ?? null; },
      setItem: (key, value) => { if (blockedStorage) throw new Error('blocked'); storage.set(key, value); },
      removeItem: key => { if (blockedStorage) throw new Error('blocked'); storage.delete(key); }
    },
    fetch: async (url, options) => {
      lookups++;
      assert.equal(url, '/privacy-region'); assert.equal(options.cache, 'no-store'); assert.equal(options.credentials, 'omit');
      return response ? response() : { ok: true, json: async () => ({ policy, version: 1 }) };
    }
  });
  await flush();
  return {
    banner, accept, window, tags, storage, cookies,
    reloads: () => reloads, lookups: () => lookups,
    settings: () => settingsHandler({ preventDefault() {} }),
    click: choice => {
      const target = choice === 'granted' ? accept : reject;
      if (target.disabled) return;
      listeners.click({ target: { closest: () => target } });
    }
  };
}

test('opt-in blocks tags until acceptance; advertising stays denied', async () => {
  const p = await setup();
  assert.equal(p.banner.hidden, false); assert.equal(p.tags.length, 0);
  p.click('granted'); assert.equal(p.tags.length, 1); assert.equal(p.banner.hidden, true);
  p.click('granted'); assert.equal(p.tags.length, 1);
  const defaults = p.window.dataLayer.find(x => x[0] === 'consent' && x[1] === 'default')[2];
  for (const key of ['analytics_storage', 'ad_storage', 'ad_user_data', 'ad_personalization']) assert.equal(defaults[key], 'denied');
  for (const update of p.window.dataLayer.filter(x => x[0] === 'consent' && x[1] === 'update')) assert.deepEqual(Object.keys(update[2]), ['analytics_storage']);
});
test('no-prompt enables analytics without recording implied acceptance', async () => {
  const p = await setup({ policy: 'no-prompt' });
  assert.equal(p.tags.length, 1); assert.equal(p.banner.hidden, true); assert.equal(p.storage.size, 0);
  p.settings(); assert.equal(p.banner.hidden, false);
});
test('saved preferences preserve plain and legacy voronka choices', async () => {
  for (const saved of ['denied', JSON.stringify({ analytics: false }), JSON.stringify({ version: 1, choice: 'denied', updatedAt: Date.now() })]) {
    const p = await setup({ policy: 'no-prompt', saved }); assert.equal(p.tags.length, 0); assert.equal(p.lookups(), 0);
  }
  for (const saved of ['granted', JSON.stringify({ analytics: true })]) {
    const p = await setup({ saved }); assert.equal(p.tags.length, 1); assert.equal(p.lookups(), 0);
  }
});
test('invalid, expired and future preferences trigger fresh lookup', async () => {
  for (const saved of ['broken', JSON.stringify({ version: 1, choice: 'granted', updatedAt: 0 }), JSON.stringify({ version: 1, choice: 'granted', updatedAt: Date.now() + 100000 })]) {
    const p = await setup({ saved }); assert.equal(p.lookups(), 1); assert.equal(p.tags.length, 0);
  }
});
test('GPC overrides acceptance and no-prompt regions', async () => {
  const p = await setup({ policy: 'no-prompt', saved: 'granted', gpc: true });
  assert.equal(p.tags.length, 0); assert.equal(p.accept.disabled, true);
  p.settings(); p.click('granted'); assert.equal(p.tags.length, 0);
});
test('withdrawal persists rejection, clears analytics cookies and reloads', async () => {
  const p = await setup({ policy: 'no-prompt' }); p.settings(); p.click('denied');
  assert.equal(JSON.parse(p.storage.get('site-choice')).choice, 'denied');
  assert.equal(p.reloads(), 1); assert.deepEqual([...p.cookies.keys()], ['essential']);
});
test('outages and malformed responses require opt-in', async () => {
  for (const response of [async () => { throw new Error('timeout'); }, async () => ({ ok: false }), async () => ({ ok: true, json: async () => ({ policy: 'no-prompt', version: 2 }) }), async () => ({ ok: true, json: async () => { throw new Error('bad json'); } })]) {
    const p = await setup({ response }); assert.equal(p.tags.length, 0); assert.equal(p.banner.hidden, false);
  }
});
test('late region response cannot override rejection or open settings', async () => {
  for (const reject of [true, false]) {
    let finish;
    const promise = new Promise(resolve => { finish = resolve; });
    const p = await setup({ response: () => promise }); p.settings(); if (reject) p.click('denied');
    finish({ ok: true, json: async () => ({ policy: 'no-prompt', version: 1 }) }); await flush();
    assert.equal(p.tags.length, 0); assert.equal(p.banner.hidden, reject);
  }
});
test('blocked storage still allows a current-page choice', async () => {
  const p = await setup({ blockedStorage: true }); p.click('denied');
  assert.equal(p.tags.length, 0); assert.equal(p.banner.hidden, true);
});
test('GA4 and GTM retain distinct loader protocols', async () => {
  const ga = await setup({ policy: 'no-prompt' });
  assert.equal(ga.tags[0].src, 'https://www.googletagmanager.com/gtag/js?id=G-TEST');
  assert.ok(ga.window.dataLayer.some(x => x[0] === 'config' && x[1] === 'G-TEST'));
  const gtm = await setup({ policy: 'no-prompt', mode: 'gtm' });
  assert.equal(gtm.tags[0].src, 'https://www.googletagmanager.com/gtm.js?id=GTM-TEST');
  assert.ok(gtm.window.dataLayer.some(x => x.event === 'gtm.js'));
});

test('blocked storage prevents automatic analytics in a no-prompt region', async () => {
  const p = await setup({ policy: 'no-prompt', blockedStorage: true });
  assert.equal(p.tags.length, 0);
  assert.equal(p.banner.hidden, false);
  p.click('granted');
  assert.equal(p.tags.length, 1);
  assert.equal(p.banner.hidden, true);
});
