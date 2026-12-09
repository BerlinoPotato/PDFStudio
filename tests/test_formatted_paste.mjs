import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from '../web/node_modules/jsdom/lib/api.js';
import {captureMarkdown} from '../web/src/clipboard.ts';

globalThis.document=new JSDOM().window.document;
const capture=(html,plain='Plain copy')=>captureMarkdown({getData:t=>t==='text/html'?html:plain});

test('captures section labels, links and nested lists from a copied fragment',()=>{
 const source=capture('<p><strong>What you gain:</strong></p><ol start="3"><li><a href="https://example.org/file">agent.ts</a><ul><li>one bill</li></ul></li><li>Next</li></ol>');
 assert.equal(source.text,'**What you gain:**\n\n3. [agent.ts](https://example.org/file)\n    - one bill\n4. Next');
 assert.equal(source.formatted,true);
});
test('preserves plain clipboard text including Markdown when HTML adds no formatting',()=>{
 assert.deepEqual(capture('<span># Title</span>','# Title'),{text:'# Title',formatted:false});
});
test('keeps paragraph boundaries and line breaks from HTML',()=>{
 assert.equal(capture('<p>First<br>line</p><p>Second</p>','First line Second').text,'First\nline\n\nSecond');
});
test('resource elements and inactive links contribute only readable labels',()=>{
 const result=capture('<p><b>Local</b> <a href="about:blank">label</a><img src="https://example.invalid/test"></p>');
 assert.equal(result.text,'**Local** label');
});
test('keeps blank lines in multiline code',()=>{
 assert.ok(capture('<pre>one\n\n\nthree</pre>').text.includes('one\n\n\nthree'));
});
