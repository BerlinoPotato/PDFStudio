import {parse} from 'parse5';
import {atlasRecords} from './HtmlRecordLiteral.mjs';
import {EntityDecoder, DecodingMode, htmlDecodeTree} from 'entities/decode';

const tags = new Set(('address article aside blockquote br button caption code dd details div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i b a u s strong label span main nav ol ul li p pre section small sub sup summary table tbody td th thead tr img mark time').split(' '));
const omit = new Set('head script style noscript template svg math iframe object embed textarea xmp plaintext title noembed noframes'.split(' '));
const blocks = new Set('address article aside blockquote dd details div dl dt figure footer h1 h2 h3 h4 h5 h6 header li main nav ol p pre section table ul'.split(' '));
const textEscape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const attrEscape = value => textEscape(value).replaceAll('"','&quot;');
const offset = node => node.sourceCodeLocation.startOffset;
const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value;
const loc = node => node.sourceCodeLocation;
const rules = {
  color: /^#[a-f0-9]{6}$/i, 'background-color': /^#[a-f0-9]{6}$/i,
  'font-weight': /^(bold|normal)$/, 'font-style': /^(italic|normal)$/,
  'font-size': /^(?:[1-9]\d{0,2})px$/, left: /^-?\d{1,7}px$/, top: /^-?\d{1,7}px$/,
  right: /^auto$/, bottom: /^auto$/,
};

export class EditSource {
  constructor(source, documentUrl="https://project.invalid/index.html", fragment=false) {
    this.documentUrl=documentUrl;this.isFragment=fragment;
    this.past = []; this.future = []; this.set(source);
  }
  set(source) {
    this.source = source;
    this.tree = parse(source, {sourceCodeLocationInfo:true});
    this.nodes = new Map(); this.fragments = new Set(); this.css = []; this.stylesheets = [];
    const duplicates = new Set(), bases=[], fragments=[], sheets=[], recordSets=[];
    this.scripted=false;
    const visit = n => {
      if(n.tagName==='script' && n.namespaceURI.endsWith('xhtml') &&
        ['','text/javascript','application/javascript','module'].includes((attr(n,'type')||'').trim().toLowerCase())){
        this.scripted=true;
        const l=loc(n);
        if(l?.endTag && attr(n,'src')===undefined){
          const start=l.startTag.endOffset;
          const records=atlasRecords(source.slice(start,l.endTag.startOffset),start);
          if(records.length)recordSets.push(records);
        }
      }
      if (n.tagName === 'style' && n.namespaceURI.endsWith('xhtml')) this.css.push(n.childNodes.map(v=>v.value).join(''));
      if (n.tagName === 'link' && (attr(n,'rel') || '').toLowerCase().split(/\s+/).includes('stylesheet')) sheets.push(attr(n,'href'));
      if (['script','noscript','template','svg','math','iframe','object'].includes(n.tagName)) return;
      if(n.tagName==='base' && attr(n,'href')!==undefined)bases.push(attr(n,'href'));
      for (const name of ['hx-get','data-hx-get']) if (attr(n,name)) fragments.push(attr(n,name));
      if (tags.has(n.tagName) && loc(n)?.startTag) {
        const id = offset(n);
        if (this.nodes.has(id)) duplicates.add(id);
        else this.nodes.set(id,n);
      }
      n.childNodes?.forEach(visit);
    };
    visit(this.tree);
    this.records=recordSets.length===1?recordSets[0]:[];
    this.baseUrl=null;
    try {
      // A swapped fragment inherits its host document base. Its own base could
      // affect the whole page depending on the swap target and stays unlinked.
      if(bases.length<=1 && !(this.isFragment && bases.length)) {
        const base=new URL(bases[0]??this.documentUrl,this.documentUrl);
        if(base.origin===new URL(this.documentUrl).origin && !base.username && !base.password)this.baseUrl=base.href;
      }
    } catch {}
    this.fragments=new Set(fragments.map(ref=>this.resource(ref)).filter(Boolean));
    this.stylesheets=sheets.map(ref=>this.resource(ref)).filter(Boolean);
    for(const id of duplicates) this.nodes.delete(id);
  }
  resource(ref) {
    if(!ref || !this.baseUrl)return null;
    try {
      const url=new URL(ref,this.baseUrl);
      return url.origin===new URL(this.documentUrl).origin && !url.username && !url.password ? url.pathname : null;
    } catch {return null;}
  }
  require(id) {
    const n = this.nodes.get(id);
    if (!n) throw Error('Choose an element with a unique source location.');
    return n;
  }
  update(next) {
    if(next === this.source) return;
    this.past.push(this.source); this.future = [];
    // Bound retained revisions for large offline lessons.
    let size = 0;
    for (let i=this.past.length-1;i>=0;i--) {
      size += this.past[i].length;
      if ((size>16000000 && i<this.past.length-1) || this.past.length-i>80) { this.past.splice(0,i+1); break; }
    }
    this.set(next);
  }
  replace(start,end,value) { this.update(this.source.slice(0,start)+value+this.source.slice(end)); }
  editRecord(index, changes) {
    const record=this.records[index];
    if(!Number.isInteger(index)||!record)throw Error('Select a mapped record.');
    const edits=[];
    for(const [key,value] of Object.entries(changes)){
      if(!['c','d','s','u','q'].includes(key)||typeof value!=='string')throw Error('Choose a record text field.');
      if(record[key].value===value)continue;
      // This document interpolates fields directly into markup, including
      // attributes. Keep new values plain text across its rendering contexts.
      if(!value.trim()||/[<>"'&\x00-\x1f\x7f\\\x60]/.test(value))
        throw Error('Use plain text without markup, straight quotes, ampersands, backslashes or line breaks.');
      edits.push({...record[key],text:JSON.stringify(value)});
    }
    let next=this.source;
    for(const {start,end,text} of edits.sort((a,b)=>b.start-a.start))next=next.slice(0,start)+text+next.slice(end);
    this.update(next);
  }
  undo() { if(this.past.length) { this.future.push(this.source); this.set(this.past.pop()); } }
  redo() { if(this.future.length) { this.past.push(this.source); this.set(this.future.pop()); } }
  runs(n) { return n.childNodes.filter(v => v.nodeName === '#text' && loc(v) && v.value.trim()); }
  text(id, index, value, targetId=id) {
    const target=this.require(targetId);
    const n = this.require(id), run = this.runs(n)[index];
    const empty=!run && !n.childNodes.length && loc(n).endTag;
    if(!run && !empty)throw Error('Select a source text run.');
    const start=empty?loc(n).startTag.endOffset:offset(run),end=empty?start:loc(run).endOffset;
    const raw = this.source.slice(start,end);
    if(/<[!/?a-z]/i.test(raw))throw Error('This text spans ambiguous source markup.');
    const replacement=textEscape(value);
    this.replace(start,end,replacement);
    const moved=targetId>=end ? targetId+replacement.length-raw.length : targetId;
    if(this.nodes.get(moved)?.tagName!==target.tagName)throw Error('Text applied. Select the intended element again.');
    return moved;
  }
  rangeStyle(id,index,from,to,name,value) {
    if(!rules[name]?.test(value))throw Error('Unsupported style value.');
    const run=this.runs(this.require(id))[index];
    if(!run || from>=to)throw Error('Select words in one text segment.');
    const raw=this.source.slice(offset(run),loc(run).endOffset);
    if(/<[!/?a-z]/i.test(raw))throw Error('This text spans ambiguous source markup.');
    // Map decoded selection offsets onto whole original character references.
    let at=0, decoded='', entity='', start, end;
    const decoder=new EntityDecoder(htmlDecodeTree,cp=>{entity+=String.fromCodePoint(cp)});
    while(at<raw.length) {
      if(decoded.length===from)start=at;
      let size=0;entity='';
      if(raw[at]==='&') {
        decoder.startEntity(DecodingMode.Legacy);
        size=decoder.write(raw,at+1);
        if(size<0)size=decoder.end();
      }
      if(size>0){decoded+=entity;at+=size;}
      else if(raw[at]==='\r'){decoded+='\n';at+=raw[at+1]==='\n'?2:1;}
      else {const point=String.fromCodePoint(raw.codePointAt(at));decoded+=point;at+=point.length;}
      if(decoded.length===to)end=at;
    }
    if(decoded!==run.value || start===undefined || end===undefined)throw Error('Choose whole characters inside one source text segment.');
    const position=offset(run)+start;
    this.replace(position,offset(run)+end,'<span style="'+name+': '+value+';">'+raw.slice(start,end)+'</span>');
    return position;
  }
  style(id, name, value) { this.styles(id, {[name]: value}); }
  styles(id, values) {
    const n = this.require(id);
    for(const [name,value] of Object.entries(values)) if(!rules[name]?.test(value)) throw Error('Unsupported style value.');
    const old = attr(n,'style') || '';
    // Add overrides after existing declarations; keep complex CSS and priorities intact.
    const important = /!\s*important/i.test(old) || this.overridePriority ? ' !important' : '';
    const declarations = Object.entries(values).map(([k,v])=>k+': '+v+important+';').join(' ');
    const value = old + (old ? (old.trimEnd().endsWith(';') ? ' ' : '; ') : '') + declarations;
    const range = loc(n).attrs?.style;
    if(range) this.replace(range.startOffset,range.endOffset,'style="'+attrEscape(value)+'"');
    else {
      const end = loc(n).startTag.endOffset;
      const slashIsAttribute=Object.values(loc(n).attrs || {}).some(a=>a.endOffset===end-1);
      const pos = this.source[end-2] === '/' && !slashIsAttribute ? end-2 : end-1;
      this.replace(pos,pos,' style="'+attrEscape(value)+'"');
    }
  }
  heading(id,tag) {
    const n=this.require(id), l=loc(n);
    if(!/^(p|h[1-6])$/.test(tag) || !/^(p|h[1-6]|div)$/.test(n.tagName) || !l.endTag) throw Error('Choose a paragraph, heading or text block with an explicit end tag.');
    let next = this.source.slice(0,l.endTag.startOffset+2)+tag+this.source.slice(l.endTag.startOffset+2+n.tagName.length);
    this.update(next.slice(0,id+1)+tag+next.slice(id+1+n.tagName.length));
  }
  list(id, tag) {
    const n=this.require(id), l=loc(n);
    if (!['ul','ol'].includes(tag) || !blocks.has(n.tagName) || ['ol','ul','li','table','dl'].includes(n.tagName) || !l.endTag) throw Error('Select a paragraph or block to turn into a list.');
    this.replace(id,l.endOffset,'<'+tag+'><li>'+this.source.slice(id,l.endOffset)+'</li></'+tag+'>');
  }
  pill(id) {
    const n=this.require(id), l=loc(n);
    if(!l.endTag || !/^(p|h[1-6]|div|article|aside|section|main|li|span|td|header|footer|blockquote|button)$/.test(n.tagName)) throw Error('Choose a text block to insert a label.');
    const pos = l.endTag.startOffset;
    this.replace(pos,pos,' <span style="display: inline-block; border-radius: 999px; padding: 2px 12px; color: #164c42; background-color: #def1ed;">Label</span>');
    return pos+1;
  }
  move(id,dir) {
    const n=this.require(id);
    const siblings=n.parentNode.childNodes.filter(v=>v.tagName);
    const other=siblings[siblings.indexOf(n)+dir];
    if(!other)throw Error('No adjacent source block in that direction.');
    return this.moveTo(id,loc(other)?.startOffset);
  }
  movable(n) {return n && this.nodes.get(loc(n)?.startOffset)===n && (n.tagName==='img' || (blocks.has(n.tagName) && loc(n)?.endTag));}
  moveTo(id,targetId) {
    const n=this.require(id), target=this.require(targetId);
    if(n===target)return id;
    if(n.parentNode!==target.parentNode)throw Error('Move blocks within the same container.');
    const siblings=n.parentNode.childNodes.filter(v=>v.tagName);
    const from=siblings.indexOf(n),to=siblings.indexOf(target);
    const group=siblings.slice(Math.min(from,to),Math.max(from,to)+1);
    if(group.some((v,i)=>!this.movable(v) || (i && loc(group[i-1]).endOffset>offset(v))))throw Error('Choose accessible adjacent flow blocks.');
    const order=group.slice();order.splice(order.indexOf(n),1);order.splice(from<to?order.length:0,0,n);
    let replacement='',newId=id;
    for(let i=0;i<group.length;i++){
      if(i)replacement+=this.source.slice(loc(group[i-1]).endOffset,offset(group[i]));
      if(order[i]===n)newId=offset(group[0])+replacement.length;
      replacement+=this.source.slice(offset(order[i]),loc(order[i]).endOffset);
    }
    this.replace(offset(group[0]),loc(group.at(-1)).endOffset,replacement);
    return newId;
  }
  project(doc) {
    const map = new WeakMap();
    const build = n => {
      if(n.nodeName==='#text') return doc.createTextNode(n.value);
      if(omit.has(n.tagName)) return doc.createDocumentFragment();
      const known=tags.has(n.tagName);
      const el=known ? doc.createElement(n.tagName) : doc.createDocumentFragment();
      if(known) {
        for(const a of n.attrs) if(['id','class','style','dir','lang','colspan','rowspan','open','alt','title'].includes(a.name)) el.setAttribute(a.name,a.value);
        if(n.tagName==='img' && this.resource(attr(n,'src'))) el.setAttribute('src','https://editor.pdfstudio.invalid/image?'+encodeURIComponent(this.resource(attr(n,'src'))));
        if(loc(n) && this.nodes.get(offset(n))===n) map.set(el,offset(n));
      }
      for(const child of n.childNodes || []) el.append(build(child));
      return el;
    };
    return {content:build(this.tree),map};
  }
}
