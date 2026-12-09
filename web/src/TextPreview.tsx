import {useEffect, useState} from 'react';
import {api} from './api';
import {csvRows, jsonTokens, sqlTokens, vttCues, xmlTokens, type TextFormat} from './textFormats';
import './TextPreview.css';

export type {TextFormat} from './textFormats';

function PlainPreview({text, note}: {text: string; note?: string}) {
  return <div className="text-preview">{note && <p className="source-caption">{note}</p>}
    <pre tabIndex={0}>{text}</pre></div>;
}

function MarkdownPreview({text, documentId}: {text: string; documentId?: string}) {
  const [result, setResult] = useState<{source: string; documentId?: string; html?: string; error?: string}>();
  useEffect(() => {
    let active = true;
    api<{html: string}>('/text-drafts/markdown', {text, documentId}).then(
      value => {if (active) setResult({source: text, documentId, html: value.html});},
      () => {if (active) setResult({source: text, documentId, error: 'Markdown preview is unavailable. Showing the source.'});}
    );
    return () => {active = false;};
  }, [text, documentId]);
  if (!result || result.source !== text || result.documentId !== documentId) return <p role="status">Preparing Markdown preview…</p>;
  if (result.error) return <PlainPreview text={text} note={result.error}/>;
  return <iframe title="Formatted Markdown" className="source-html" referrerPolicy="no-referrer" sandbox="" srcDoc={result.html}/>;
}

export function TextPreview({text, format, documentId}: {text: string; format: TextFormat; documentId?: string}) {
  if (format === 'text') return <PlainPreview text={text}/>;
  // Maintain a complete, selectable source view when rich layout would swamp the window.
  const largePreview = 'This document is large. Showing its complete source.';
  if (text.length > 512 * 1024) return <PlainPreview text={text} note={largePreview}/>;
  if (format === 'markdown') return <MarkdownPreview text={text} documentId={documentId}/>;
  try {
    if (format === 'csv') {
      const [header = [], ...rows] = csvRows(text);
      if (header.length + rows.reduce((count,row) => count + row.length,0) > 20000)
        return <PlainPreview text={text} note={largePreview}/>;
      return <div className="text-preview" tabIndex={0}><table aria-label="CSV preview">
        <thead><tr>{header.map((cell,index) => <th scope="col" key={index}>{cell}</th>)}</tr></thead>
        <tbody>{rows.map((row,index) => <tr key={index}>{row.map((cell,column) => <td key={column}>{cell}</td>)}</tr>)}</tbody>
      </table></div>;
    }
    if (format === 'vtt') {
      const cues = vttCues(text);
      if (cues.length > 5000) return <PlainPreview text={text} note={largePreview}/>;
      return <div className="text-preview" tabIndex={0}><dl aria-label="Timed captions">{cues.map((cue,index) =>
        <div key={index}><dt>{cue.timing}</dt><dd>{cue.text}</dd></div>)}</dl></div>;
    }
    const tokens = format === 'json' ? jsonTokens(text) : format === 'xml' ? xmlTokens(text) : sqlTokens(text);
    if (tokens.length > 50000) return <PlainPreview text={text} note={largePreview}/>;
    return <div className="text-preview"><pre tabIndex={0}>{tokens.map(({value,kind},index) =>
      kind ? <span key={index} className={'text-token-' + kind}>{value}</span> : value)}</pre></div>;
  } catch {
    return <PlainPreview text={text} note={'Couldn’t format this ' + format.toUpperCase() + ' document. Showing the source.'}/>;
  }
}

