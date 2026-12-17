/** Prices shown in the visitor's currency: conversion, fallbacks and caching. */
import assert from 'node:assert/strict';
import { showPrice, pickRates, displayCurrencyFor } from '../currency.ts';
import { dollarPrice } from '../pricing.ts';
import { getRates } from '../../server/services/rates.ts';

const rates = { USD: 1, KES: 130, EUR: 0.93, GBP: 0.78 };
assert.equal(showPrice(15000, 'KES', null, rates), 'KES 15,000');
assert.equal(showPrice(15000, 'KES', 'KES', rates), 'KES 15,000');
assert.equal(showPrice(15000, 'KES', 'USD', rates), '≈ USD 115');
assert.equal(showPrice(5000, 'KES', 'EUR', rates), '≈ EUR 35.77');
assert.equal(showPrice(5000, 'KES', 'GBP', rates), '≈ GBP 30.00');
assert.equal(showPrice(10, 'USD', 'KES', rates), '≈ KES 1,300');
assert.equal(showPrice(0, 'KES', 'USD', rates), 'USD 0');
assert.equal(showPrice(15000, 'KES', 'USD', null), 'KES 15,000', 'no rates: price as set');
assert.equal(showPrice(900, 'XXX', 'USD', rates), 'XXX 900', 'unknown currency: price as set');

assert.deepEqual(['US', 'GB', 'DE', 'KE', null].map(displayCurrencyFor), ['USD', 'GBP', 'EUR', null, null]);
assert.equal(pickRates({ result: 'error' }), null);
assert.equal(pickRates({ result: 'success', base_code: 'USD', rates: { USD: 1, KES: 130 } }), null, 'incomplete answer refused');

const PACKAGE = 'Ads that get answered (4 ad videos a month plus Shwari)';
assert.equal(dollarPrice('shwari', PACKAGE), 199);
assert.equal(dollarPrice('another-business', PACKAGE), null, 'only on our own page');
assert.equal(dollarPrice('shwari', 'Shwari only (free website page and AI agents)'), null);
assert.equal(showPrice(199, 'USD', 'USD', rates), 'USD 199', 'a set price is not marked as a guide');

const HOUR = 3600_000;
let calls = 0;
let up = true;
console.warn = () => {};
globalThis.fetch = async () => {
  calls++;
  if (!up) throw new Error('down');
  return { ok: true, json: async () => ({ result: 'success', base_code: 'USD', rates }) };
};
const t = Date.now();
assert.deepEqual(await getRates(t), rates);
await getRates(t + HOUR);
assert.equal(calls, 1, 'fresh rates are reused');
up = false;
assert.deepEqual(await getRates(t + 13 * HOUR), rates, 'source down: last good rates');
await getRates(t + 13 * HOUR + 1000);
assert.equal(calls, 2, 'a failed source is not hammered');
assert.equal(await getRates(t + 80 * HOUR), null, 'old rates are dropped');
console.log('currency: all passed');
