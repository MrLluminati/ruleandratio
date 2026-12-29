import assert from 'node:assert/strict';
import test from 'node:test';
import {load} from './html-dom.mjs';

test('document selectors, attributes, siblings and mutations preserve the build contract', () => {
  const $=load('<!doctype html><html><head><title>Old</title><meta name="robots" content="noindex"></head><body><main id="main" data-pagefind-body><p>Before</p><figure class="card"><img alt="&lt;alt&gt;" src="/media/x.webp"><figcaption><span>Credit &amp; attribution</span></figcaption></figure><p>After</p></main><script>globalThis.__rrShouldNotRun=1</script></body></html>');
  const card=$('.card');
  assert.equal(card.length,1);
  assert.equal(card.prev().text(),'Before');
  assert.equal(card.next().text(),'After');
  assert.equal(card.closest('main').attr('id'),'main');
  assert.deepEqual(card.find('img').attr(),{alt:'<alt>',src:'/media/x.webp'});
  assert.equal(card.find('img').attr('loading'),undefined);
  assert.equal(card.find('figcaption span').text(),'Credit & attribution');
  assert.equal(card.children().length,2);
  assert.equal($('main > *').filter((_,node)=>node.localName==='figure').length,1);
  assert.equal(card.find('img').toArray()[0].ownerDocument.defaultView.__rrShouldNotRun,undefined);
  $('head title, head meta[name="robots"]').remove();
  $('head').append('<!--RR_PUBLIC_READER_HEAD-->');
  $('main').removeAttr('data-pagefind-body').html('<!--RR_PUBLIC_READER_BODY-->');
  const html=$.html();
  assert.match(html,/<!DOCTYPE html>/i);
  assert.ok(html.includes('<!--RR_PUBLIC_READER_HEAD-->'));
  assert.ok(html.includes('<!--RR_PUBLIC_READER_BODY-->'));
  assert.equal($('title').length,0);
  assert.equal($('main').attr('data-pagefind-body'),undefined);
});

test('fragment and empty selections preserve existing assertions', () => {
  const $=load('<p>A</p><figure><img alt="x"></figure><p>B</p>',{},false);
  assert.equal($('figure').prev().text(),'A');
  assert.equal($('figure').next().text(),'B');
  assert.equal($('figure').find('img').first().attr('alt'),'x');
  assert.equal($('missing').length,0);
  assert.equal($('missing').attr('id'),undefined);
  assert.equal($('missing').text(),'');
  assert.ok(!$.html().includes('<html>'));
});
