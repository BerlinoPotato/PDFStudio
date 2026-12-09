export type TextFormat = 'markdown' | 'json' | 'sql' | 'xml' | 'csv' | 'vtt' | 'text';

export function textFormatForName(name: string): TextFormat {
  const extension = name.toLowerCase().match(/\.([a-z]+)$/)?.[1];
  if (extension === 'md' || extension === 'markdown') return 'markdown';
  if (extension === 'json' || extension === 'sql' || extension === 'xml'
      || extension === 'csv' || extension === 'vtt') return extension;
  return 'text';
}

export type Token = { value: string; kind?: 'literal' | 'word' | 'comment' | 'tag' };
const indent = (depth: number) => '  '.repeat(Math.min(depth, 32));

export function jsonTokens(source: string): Token[] {
  // Validate separately so large numbers, duplicate keys and escapes survive the preview.
  JSON.parse(source);
  const tokens = source.match(/"(?:\\[\s\S]|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[[\]{}:,]/g) || [];
  const result: Token[] = [];
  let depth = 0;
  tokens.forEach((value, index) => {
    const previous = tokens[index - 1];
    if (value === '}' || value === ']') {
      depth--;
      if (previous !== '{' && previous !== '[') result.push({value: '\n' + indent(depth)});
    } else if (previous === '{' || previous === '[' || previous === ',') {
      result.push({value: '\n' + indent(depth)});
    }
    if (value === ':') result.push({value: ': '});
    else result.push({value, kind: value.length > 1 || /^\d$/.test(value) ? (tokens[index + 1] === ':' ? 'word' : 'literal') : undefined});
    if (value === '{' || value === '[') depth++;
  });
  return result;
}

const sqlKeywords = new Set('select distinct as from where and or not null true false join inner left right full outer cross on group by order asc desc limit offset having with union all insert into values update set delete create table alter drop case when then else end returning begin commit rollback fetch top between is like in exists over partition'.split(' '));
const clauses = new Set('from where group order having limit offset union returning values set left right full inner cross'.split(' '));

export function sqlTokens(source: string): Token[] {
  const lex = /--[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:''|\\[\s\S]|[^'\\])*'|"(?:""|[^"])*"|\x60(?:\x60\x60|[^\x60])*\x60|\[(?:\]\]|[^\]])*\]|\$(\w*)\$[\s\S]*?\$\1\$|[A-Za-z_][\w$]*|\d+(?:\.\d+)?|\s+|./gs;
  const result: Token[] = [];
  let previousWord = '';
  let depth = 0;
  for (const [value] of source.matchAll(lex)) {
    if (/^\s+$/.test(value)) { result.push({value}); continue; }
    if ((value.length === 1 && ["'", '"', String.fromCharCode(96), '['].includes(value))
        || (value.startsWith('/*') && !value.endsWith('*/'))) throw Error('An SQL token is incomplete.');
    const lower = value.toLowerCase();
    const keyword = sqlKeywords.has(lower);
    if (depth === 0 && result.length && (clauses.has(lower) || (lower === 'join' && !['inner','left','right','full','outer','cross'].includes(previousWord)))) {
      if (/^[\t ]+$/.test(result.at(-1)!.value)) result.pop();
      if (result.length && !/[\r\n]\s*$/.test(result.at(-1)!.value)) result.push({value:'\n'});
    }
    const kind = keyword ? 'word' : /^--|^\/\*/.test(value) ? 'comment'
      : /^['"\x60$[\d]/.test(value) ? 'literal' : undefined;
    result.push({value, kind});
    if (value === '(') depth++;
    if (value === ')' && --depth < 0) throw Error('An SQL group is incomplete.');
    previousWord = lower;
  }
  if (depth !== 0) throw Error('An SQL group is incomplete.');
  return result;
}

export function xmlTokens(source: string): Token[] {
  // Declarations with entities are readable as source, without entity expansion.
  if (/<!DOCTYPE/i.test(source)) throw Error('This XML declaration is available in Source.');
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  if (doc.getElementsByTagNameNS('http://www.mozilla.org/newlayout/xml/parsererror.xml','parsererror').length
      || doc.documentElement.localName === 'parsererror') throw Error('The XML is incomplete.');
  const serializer = new XMLSerializer();
  function format(node: Node, depth: number): string {
    const raw = () => serializer.serializeToString(node);
    if (node.nodeType !== 1 || depth >= 32) return raw();
    const element = node as Element;
    const children = Array.from(element.childNodes);
    if (!element.childElementCount || element.getAttribute('xml:space') === 'preserve'
        || children.some(child => child.nodeType === 4 || (child.nodeType === 3 && child.textContent?.trim()))) return raw();
    const opening = serializer.serializeToString(element.cloneNode(false)).replace(/\/>$/, '>');
    const lines = children.filter(child => child.nodeType !== 3).map(child => indent(depth + 1) + format(child,depth + 1));
    return [opening,...lines,indent(depth) + '</' + element.tagName + '>'].join('\n');
  }
  const declaration = source.match(/^\s*(<\?xml\s+[^?]*\?>)/i)?.[1];
  const content = [...(declaration ? [declaration] : []),...Array.from(doc.childNodes,node=>format(node,0))].join('\n');
  return Array.from(content.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+|</g), ([value]) =>
    ({value, kind: value.startsWith('<!--') ? 'comment' : value.startsWith('<') ? 'tag' : undefined}));
}

export function csvRows(source: string): string[][] {
  if (!source) return [];
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, closed = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char !== '"') { field += char; continue; }
      if (source[index + 1] === '"') { field += '"'; index++; continue; }
      quoted = false;
      closed = true;
    } else if (char === ',' || char === '\n' || char === '\r') {
      row.push(field);
      field = ''; closed = false;
      if (char !== ',') {
        rows.push(row); row = [];
        if (char === '\r' && source[index + 1] === '\n') index++;
      }
    } else if (char === '"' && !closed && !field) quoted = true;
    else if (closed || char === '"') throw Error('The CSV has an incomplete quoted field.');
    else field += char;
  }
  if (quoted) throw Error('The CSV has an incomplete quoted field.');
  if (row.length || field || closed || source.endsWith(',')) { row.push(field); rows.push(row); }
  return rows;
}

export function vttCues(source: string): { timing: string; text: string }[] {
  const [header,...blocks] = source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trimEnd().split(/\n[ \t]*\n+/);
  if (header.includes('-->') || !/^WEBVTT(?:[ \t]|\n|$)/.test(header)) throw Error('The WebVTT header is missing.');
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    if (/^(?:NOTE(?:[ \t]|$)|STYLE$|REGION$)/.test(lines[0])) continue;
    const timingIndex = lines[0].includes('-->') ? 0 : 1;
    const timing = lines[timingIndex] || '';
    if (!/^(?:\d{2,}:)?\d{2}:\d{2}\.\d{3}[ \t]+-->[ \t]+(?:\d{2,}:)?\d{2}:\d{2}\.\d{3}(?:[ \t].*)?$/.test(timing)) throw Error('The WebVTT cue timing is incomplete.');
    cues.push({timing,text:lines.slice(timingIndex + 1).join('\n')});
  }
  return cues;
}

