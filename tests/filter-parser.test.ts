import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  compileFilterLines,
  cosmeticRuleMatchesHost,
  isSafeDnrRegex,
  parseCosmeticLine,
} from '../src/core/filter-parser';

describe('filter-parser', () => {
  it('compiles basic network block and allow exception rules', () => {
    const res = compileFilterLines(
      [
        '! comment',
        '||doubleclick.net^$third-party,script',
        '@@||safe.doubleclick.net^$domain=example.com|~bad.example.com,important',
      ],
      { startingRuleId: 10 },
    );

    assert.equal(res.networkRules.length, 2);

    const blockRule = res.networkRules[0]!;
    assert.equal(blockRule.id, 10);
    assert.equal(blockRule.action.type, 'block');
    assert.equal(blockRule.condition.urlFilter, '||doubleclick.net^');
    assert.equal(blockRule.condition.domainType, 'thirdParty');
    assert.deepEqual(blockRule.condition.resourceTypes, ['script']);

    const allowRule = res.networkRules[1]!;
    assert.equal(allowRule.id, 11);
    assert.equal(allowRule.action.type, 'allow');
    assert.equal(allowRule.priority, 50);
    assert.deepEqual(allowRule.condition.initiatorDomains, ['example.com']);
    assert.deepEqual(allowRule.condition.excludedInitiatorDomains, ['bad.example.com']);
  });

  it('rejects unsafe lookaround/backref regexes for Chrome RE2 DNR', () => {
    assert.equal(isSafeDnrRegex('slot(gacor|maxwin)'), true);
    assert.equal(isSafeDnrRegex('foo(?!bar)'), false);
    assert.equal(isSafeDnrRegex('(foo)\\1'), false);

    const res = compileFilterLines(['/foo(?!bar)/', '/slot(gacor|maxwin)/$script']);
    assert.equal(res.networkRules.length, 1);
    assert.equal(res.networkRules[0]?.condition.regexFilter, 'slot(gacor|maxwin)');
    assert.equal(res.skipped, 1);
  });

  it('parses global, domain-scoped, exception, and procedural cosmetic rules', () => {
    const global = parseCosmeticLine('##.ad-banner');
    assert.ok(global);
    assert.equal(global.selector, '.ad-banner');
    assert.equal(cosmeticRuleMatchesHost(global, 'berita.id'), true);

    const scoped = parseCosmeticLine('berita.id,~sub.berita.id##.sticky-judol');
    assert.ok(scoped);
    assert.equal(cosmeticRuleMatchesHost(scoped, 'berita.id'), true);
    assert.equal(cosmeticRuleMatchesHost(scoped, 'www.berita.id'), true);
    assert.equal(cosmeticRuleMatchesHost(scoped, 'sub.berita.id'), false);
    assert.equal(cosmeticRuleMatchesHost(scoped, 'other.com'), false);

    const wildcardTld = parseCosmeticLine('samehadaku.*##.bannertop');
    assert.ok(wildcardTld);
    assert.equal(cosmeticRuleMatchesHost(wildcardTld, 'samehadaku.care'), true);
    assert.equal(cosmeticRuleMatchesHost(wildcardTld, 'v1.samehadaku.how'), true);
    assert.equal(cosmeticRuleMatchesHost(wildcardTld, 'notsamehadaku.com'), false);

    const proc = parseCosmeticLine('##div.card:has-text(/Slot Gacor/i):upward(2):remove()');
    assert.ok(proc?.procedural);
    assert.equal(proc.procedural.baseSelector, 'div.card');
    assert.equal(proc.procedural.hasText?.pattern, 'Slot Gacor');
    assert.equal(proc.procedural.hasText?.flags, 'i');
    assert.equal(proc.procedural.upward, 2);
    assert.equal(proc.procedural.removeNode, true);
  });

  it('enforces maxNetworkRules and maxRegexRules quotas cleanly', () => {
    const lines = [
      '/regex1/',
      '/regex2/',
      '/regex3/',
      '||ad1.com^',
      '||ad2.com^',
      '||ad3.com^',
    ];
    const res = compileFilterLines(lines, {
      maxNetworkRules: 3,
      maxRegexRules: 1,
    });

    assert.equal(res.networkRules.length, 3);
    assert.equal(res.networkRules.filter((r) => Boolean(r.condition.regexFilter)).length, 1);
    assert.equal(res.skipped, 3);
  });

  it('rejects wildcard domains, invalid mid-pipes, double-$, and handles regex/path $options cleanly', () => {
    const res = compileFilterLines([
      '||badpop.com^$popup',
      '||alltypes.com^$all',
      '/ads/iklan/*$image',
      '/^https:\\/\\/example\\.com\\/loader\\.js$/$script,header=etag:/^W\\/"123"$/',
      '||bk21.net/*.gif$image$domain=juragan.film',
      '||ad.example.com^$domain=example.*',
      '||mid|pipe.com^',
      'example.com##.ad:style(display:none)',
      'example.com##div:-abp-contains(Sponsor)',
    ]);

    assert.equal(res.networkRules.length, 3);
    assert.deepEqual(res.networkRules[0]?.condition.resourceTypes, ['main_frame']);
    assert.equal(res.networkRules[1]?.condition.resourceTypes, undefined);
    assert.equal(res.networkRules[2]?.condition.urlFilter, '/ads/iklan/*');
    assert.deepEqual(res.networkRules[2]?.condition.resourceTypes, ['image']);
    assert.equal(res.cosmeticRules.length, 0);
    assert.equal(res.skipped, 6);
  });
});
