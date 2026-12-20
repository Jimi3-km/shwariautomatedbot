import assert from 'node:assert/strict';
import { pricedItems } from '../priceList.ts';

let failed = 0;
const t = (name, fn) => {
  try { fn(); console.log(`ok  ${name}`); }
  catch (e) { failed++; console.log(`FAIL ${name}\n${e.message}`); }
};
const pairs = (s) => pricedItems(s).map((i) => [i.name, i.price]);

t('reads names and prices, with thousands', () => {
  assert.deepEqual(pairs('Haircuts KES 500, braiding KES 1,500, manicure Ksh 800'),
    [['Haircuts', 500], ['Braiding', 1500], ['Manicure', 800]]);
});

t('reads shillings written after the number', () => {
  assert.deepEqual(pairs('Chapati 20/-\nPilau - 250 bob'), [['Chapati', 20], ['Pilau', 250]]);
});

t('never takes a number without a currency as a price', () => {
  assert.deepEqual(pairs('iPhone 13, laptops and accessories, open 24 hours'), []);
});

t('keeps the currency the owner wrote', () => {
  assert.equal(pricedItems('Consultation $40')[0].currency, 'USD');
});

if (failed) process.exit(1);
