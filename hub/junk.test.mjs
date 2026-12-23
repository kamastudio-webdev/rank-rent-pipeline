// node --test hub/junk.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { junkReason, impossiblePhone } from './junk.mjs';

const junk = (details, phone = '9185550142') => junkReason({ details, phone });

test('marketing pitches are set aside', () => {
  // Paraphrased from real form spam.
  assert.ok(junk('We rank businesses on Google and AI platforms like ChatGPT, Gemini and Perplexity through SEO. Please provide your name and email.'));
  assert.ok(junk('We help businesses rank higher on Google and on ChatGPT, Gemini, Claude. Skilled in Wix, WordPress, Shopify.'));
  assert.ok(junk('Once your website went live we ran a check and found several errors, mainly around SEO. Just reply with your phone number.'));
  assert.ok(junk('Affordable web design services for your business https://example.com'));
});

test('customers get through', () => {
  for (const d of [
    '',
    'Test',
    'Need a quote for a storm shelter in Broken Arrow, garage floor, fits 6.',
    'I came across your website when it showed up on Google. Can you help with my crawl space?',
    'ChatGPT recommended you. My well pump quit last night.',
    'My foundation is not showing any cracks but doors stick. Photos: https://photos.example.com/abc',
    'We run a digital marketing agency in Tulsa and the office foundation is sinking. Need an inspection.',
    'I do SEO from home and my basement smells of mold, please send your price list.',
    'Is this the site for the rebate? I had problems with your site on my phone. Please send me your phone number.',
  ]) assert.equal(junk(d), '', d);
});

test('a bad phone number alone never blocks a lead', () => {
  assert.equal(junk('Need septic pumped this week', '1201201200'), '');
  assert.ok(impossiblePhone('1201201200'));
  assert.ok(!impossiblePhone('+1 (918) 555-0142'));
});
