import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';

const url = new URL('../web/HtmlEditModel.mjs', import.meta.url);
const {EditSource} = existsSync(url) ? await import(url) : {};
const make = source => {
  assert.equal(typeof EditSource, 'function', 'source-backed editor must exist');
  return new EditSource(source);
};
const by = (doc, tag) => [...doc.nodes.values()].find(n => n.tagName === tag);
test('updates one text run while preserving sibling links, entities and script bytes', () => {
  const original = "<p title='x'>Before <a href='#'>unchanged&amp;</a> after</p><!--x--><script>let x='<p>';</script>";
  const doc = make(original);
  doc.text(by(doc,'p').sourceCodeLocation.startOffset, 0, 'A & < ');
  assert.equal(doc.source, original.replace('Before ', 'A &amp; &lt; '));
  doc.undo(); assert.equal(doc.source, original);
  doc.redo(); assert.match(doc.source, /A &amp;/);
});
test('changes style, heading, list, pill, and flow order without serializing surrounding markup', () => {
  const doc = make("<main><p id='q'>Hello</p> <!--between--> <p>Bye</p></main>");
  doc.style(6, 'color', '#123456'); doc.style(6, 'background-color', '#fefefe');
  assert.match(doc.source, /<p id='q' style="[^"]*color: #123456;[^"]*background-color: #fefefe;/);
  doc.heading(6, 'h2'); assert.match(doc.source, /<h2 id='q'.*>Hello<\/h2>/);
  doc.move(6, 1); assert.match(doc.source, /<main><p>Bye<\/p> <!--between--> <h2/);
  const id = by(doc,'h2').sourceCodeLocation.startOffset;
  doc.list(id, 'ul'); assert.match(doc.source, /<ul><li><h2/);
  doc.pill(by(doc,'h2').sourceCodeLocation.startOffset); assert.match(doc.source, /border-radius[^>]*>Label<\/span>/);
});
test('generated, executable and ambiguous source cannot be edited', () => {
  const doc = make("<script>bad()</script><template><p>hidden</p></template><svg><text>x</text></svg><p>yes");
  assert.deepEqual([...doc.nodes.values()].map(n=>n.tagName), ['p']);
  assert.throws(()=>doc.text(0,0,'x')); assert.throws(()=>doc.heading(0,'h1'));
  assert.throws(()=>doc.style(by(doc,'p').sourceCodeLocation.startOffset,'color','red;background:url(x)'));
});
test('refuses source runs merged across markup by HTML parser recovery', () => {
  const doc=make('<p>A</no-such-element>B</p>');
  assert.throws(()=>doc.text(0,0,'replacement'),/source|ambiguous/i);
  assert.equal(doc.source,'<p>A</no-such-element>B</p>');
});
test('styles selected words without re-encoding entities before, inside, or after the range', () => {
  const doc=make('<p>A&nbsp;It&#x27;s &amp; yours.&#32;</p>');
  doc.rangeStyle(0,0,2,8,'font-weight','bold');
  assert.equal(doc.source,'<p>A&nbsp;<span style="font-weight: bold;">It&#x27;s &amp;</span> yours.&#32;</p>');
});
test('moves an article image between blocks and reverses without changing surrounding bytes', () => {
  const s="<article><p>Opening</p> <!--label--> <img src='image.png'>\n<p>Closing</p></article>";
  const doc=make(s);const id=by(doc,'img').sourceCodeLocation.startOffset;
  const dest=doc.move(id,1);assert.match(doc.source,/<p>Closing<\/p>\n<img src='image.png'>/);
  doc.move(dest,-1);assert.equal(doc.source,s);
});
test('drags past multiple flow siblings as one undo step, retaining all intervening comments', () => {
  const s='<article><p>A</p><!--1--><img src="x"><!--2--><p>B</p> <p>C</p></article>';
  const doc=make(s);
  doc.moveTo(9,s.indexOf('<p>C'));
  assert.equal(doc.source,'<article><img src="x"><!--1--><p>B</p><!--2--><p>C</p> <p>A</p></article>');
  doc.undo();assert.equal(doc.source,s);
});
test('styling an unquoted image URL ending in slash preserves the full attribute', () => {
  const doc=make('<img src=photo/>');doc.style(0,'color','#abcdef');
  assert.equal(by(doc,'img').attrs.find(a=>a.name==='src').value,'photo/');
});
test('formatting overrides an existing important declaration', () => {
  const doc=make('<p style="color:red!important">x</p>');
  doc.style(0,'color','#123456');assert.match(doc.source,/color: #123456 !important;/);
});
test('resolves markup resources using the actual document URL and first local base', () => {
  const page='https://project.invalid/~project/lesson/chapter/open.htm';
  const markup='<link rel="stylesheet" href="theme.css"><button hx-get="same.html">Open</button>';
  for(const [base,prefix] of [['','/~project/lesson/chapter/'],['<base href="../answers/">','/~project/lesson/answers/'],['<base href="/assets/">','/assets/']]){
    const doc=new EditSource(base+markup,page);
    assert.deepEqual([...doc.fragments],[prefix+'same.html']);
    assert.deepEqual(doc.stylesheets,[prefix+'theme.css']);
    assert.equal(doc.resource('figure.jpg'),prefix+'figure.jpg');
  }
  const foreign=new EditSource('<base href="https://external.invalid/">'+markup,page);
  assert.deepEqual([...foreign.fragments],[]);assert.deepEqual(foreign.stylesheets,[]);
  assert.equal(foreign.resource('figure.jpg'),null);
});
test('selection follows its original element when a pending earlier text edit shifts source offsets',()=>{
  const doc=make('<p>One</p><p>Two</p><p>Three</p>');
  const id=doc.text(0,0,'Much longer first paragraph',10);
  assert.equal(doc.require(id).childNodes[0].value,'Two');
});
