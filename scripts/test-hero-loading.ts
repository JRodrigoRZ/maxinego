import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { registerHooks } from 'node:module';
const hooks = registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: 'export default {}', shortCircuit: true };
    return nextLoad(url, context);
  },
});
const {HeroDemoScreen} = await import('../src/components/landing/HeroDemoScreen');
hooks.deregister();

test('initial hero renders only first capture, with eager loading and high priority',()=>{
  for(const reduced of [false,true]){
    const html=renderToStaticMarkup(createElement(HeroDemoScreen,{paused:false,reduced}));
    assert.equal((html.match(/<img\b/g)||[]).length,1);
    assert.match(html,/<img[^>]+src="\/assets\/demo-screens\/[^"]+\.webp"[^>]*>/i);
    assert.match(html,/<img[^>]*loading="eager"[^>]*>/);
    assert.match(html,/<img[^>]*fetchPriority="high"[^>]*>/i);
    assert.match(html,/data-hero-capture-layer="visible"/);
  }
});
