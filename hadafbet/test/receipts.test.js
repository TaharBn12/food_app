import test from 'node:test';
import assert from 'node:assert/strict';
import { createReceipts } from '../src/receipts.js';

test('receipts go to Supabase Storage when configured and come back as an image', async () => {
  const calls = [];
  const bytes = Buffer.from('hello-image');
  const dataUrl = `data:image/png;base64,${bytes.toString('base64')}`;
  const fakeFetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (options.method === 'POST') return new Response('{}', { status: 200 });
    return new Response(bytes, { status: 200, headers: { 'content-type': 'image/png' } });
  };
  const receipts = createReceipts({ url: 'https://db.test', key: 'service-key', bucket: 'receipts', fetchImpl: fakeFetch });
  assert.equal(receipts.enabled, true);
  const ref = await receipts.put(dataUrl, 'abc123');
  assert.equal(ref, 'supabase:abc123.png');
  assert.equal(calls[0].url, 'https://db.test/storage/v1/object/receipts/abc123.png');
  assert.equal(calls[0].options.headers.apikey, 'service-key');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer service-key');
  assert.deepEqual([...calls[0].options.body], [...bytes]);
  assert.equal(await receipts.get(ref), dataUrl);
  assert.equal(calls[1].url, 'https://db.test/storage/v1/object/authenticated/receipts/abc123.png');
  assert.equal(await receipts.get(dataUrl), dataUrl);
  const off = createReceipts({});
  assert.equal(off.enabled, false);
  assert.equal(await off.put(dataUrl, 'x'), dataUrl);
});
