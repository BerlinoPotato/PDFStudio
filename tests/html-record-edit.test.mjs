import test from 'node:test';
import assert from 'node:assert/strict';
import {EditSource} from '../web/HtmlEditModel.mjs';

const record = '{"n":"Name","c":"Type","d":"Description","s":"Structure","u":"Use","q":"Quality","img":"pic.png"}';
const page = array => '<main></main><script>\nconst data = '+array+'; draw();</script>';
test('record field edits preserve every other source byte and participate in history', () => {
  const original=page('['+record+', '+record+']');
  const doc=new EditSource(original);
  assert.equal(doc.records.length,2);
  doc.editRecord(1,{d:'Revised detail',q:'Checked'});
  assert.equal(doc.source,page('['+record+', '+record.replace('Description','Revised detail').replace('Quality','Checked')+']'));
  doc.undo(); assert.equal(doc.source,original);
  doc.redo(); assert.equal(doc.records[1].d.value,'Revised detail');
  assert.throws(()=>doc.editRecord(0,{img:'other.png'}));
  assert.throws(()=>doc.editRecord(0,{n:'Renamed'}));
  assert.throws(()=>doc.editRecord(0,{d:'<tag>'}));
});
test('unsupported declarations, duplicate keys and ambiguous arrays remain unmapped', () => {
  for(const html of [page('[fetch("x")]'),page('['+record.replace('"n":','"n":"extra","n":')+']'),
    page('['+record+']')+page('['+record+']'),page('['+record+'].map(fn)'),page('['+record+']').replace('const data','// const data')]){
    assert.equal(new EditSource(html).records.length,0);
  }
});
