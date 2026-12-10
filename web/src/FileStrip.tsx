import {useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent} from 'react';
import {ChevronDown, Plus} from 'lucide-react';
import {ActionMenu, useActionMenu, type MenuAction} from './ActionMenu';
import './FileStrip.css';

export type FileTab = {
  id: string;
  name: string;
  actions: MenuAction[];
  onSelect: () => void;
  onDragOut?: () => void;
  onClose?: () => void;
};

type FileStripProps = {
  items: FileTab[];
  activeId: string | undefined;
  onMove?: (id: string, target: string, after: boolean) => void;
  onAdd: () => void;
  addDisabled?: boolean;
  onCloseAll: () => void;
  closeAllDisabled: boolean;
  readerControls?: {visible:boolean; onChange:(visible:boolean)=>void};
  onMenuChange?: (open: boolean) => void;
};

type Copy = {name: string; number: number};
function numberCopies(items: FileTab[], previous: Map<string, Copy>) {
  const copies = new Map<string, Copy>();
  const counts = new Map<string, number>();
  for (const item of items) {
    const copy = previous.get(item.id);
    if (copy?.name === item.name) {
      copies.set(item.id, copy);
      counts.set(item.name, Math.max(counts.get(item.name) ?? 0, copy.number));
    }
  }
  // The attachment lane displays newest first, including within a single import batch.
  for (const item of [...items].reverse()) {
    if (copies.has(item.id)) continue;
    const number = (counts.get(item.name) ?? 0) + 1;
    copies.set(item.id, {name: item.name, number});
    counts.set(item.name, number);
  }
  return copies;
}

export function FileStrip({onMove, items, activeId, onAdd, addDisabled, onCloseAll, readerControls, closeAllDisabled, onMenuChange}: FileStripProps) {
  const list = useRef<HTMLDivElement>(null);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const markFocusedRemoval = useCallback(() => { restoreFocus.current = true; }, []);
  const menu = useActionMenu();
  const previous = useRef(new Map<string, Copy>());
  const copies = numberCopies(items, previous.current);
  useLayoutEffect(() => { previous.current = copies; });
  const tabButton = (id: string) => document.getElementById('file-tab-' + id);
  const selected = items.find(item => item.id === activeId);
  const targetId = menu.anchor?.returnTo?.dataset.documentId;
  const target = items.find(item => item.id === targetId);
  const fullName = (item: FileTab) => {
    const number = copies.get(item.id)!.number;
    return item.name + (number > 1 ? ' (' + number + ')' : '');
  };
  function select(item: FileTab) {
    item.onSelect();
    tabButton(item.id)?.focus({preventScroll: true});
  }
  const layoutKey = JSON.stringify(items.map(item => [item.id, item.name]));
  useLayoutEffect(() => {
    const button = activeId ? tabButton(activeId) : null;
    const row = list.current;
    if (restoreFocus.current) {
      restoreFocus.current = false;
      if (document.activeElement === document.body && !document.querySelector('dialog[open]') && !row?.closest('[inert],[hidden]')) {
        (button ?? pickerButton.current)?.focus({preventScroll: true});
      }
    }
    if (!button || !row) return;
    function reveal() {
      const visible = row!.getBoundingClientRect();
      const tab = button!.getBoundingClientRect();
      if (tab.left < visible.left) row!.scrollLeft += tab.left - visible.left;
      else if (tab.right > visible.right) row!.scrollLeft += tab.right - visible.right;
    }
    reveal();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(reveal);
    observer.observe(row);
    return () => observer.disconnect();
  }, [activeId, layoutKey]);
  useEffect(() => { onMenuChange?.(menu.open); }, [menu.open, onMenuChange]);
  useEffect(() => () => onMenuChange?.(false), [onMenuChange]);
  useLayoutEffect(() => {
    if (targetId && !target) menu.close();
  }, [targetId, target, menu.close]);

  function key(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.dispatchEvent(new window.MouseEvent('contextmenu', {bubbles: true}));
      return;
    }
    if (event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return;
    let next: number;
    switch (event.key) {
      case 'ArrowDown': next = index + 1; break;
      case 'ArrowRight': next = (index + 1) % items.length; break;
      case 'ArrowUp': next = index - 1; break;
      case 'ArrowLeft': next = (index + items.length - 1) % items.length; break;
      case 'Home': next = 0; break;
      case 'End': next = items.length - 1; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (items[next]) select(items[next]);
  }
  const targetIndex = items.findIndex(item => item.id === targetId);
  const fileActions = target ? [...target.actions] : [];
  if (onMove && target && items.length > 1) {
    fileActions.push(
      {label: 'Move left', groupStart: true, disabled: targetIndex === 0,
        run: () => onMove(target.id, items[targetIndex - 1].id, false)},
      {label: 'Move right', disabled: targetIndex === items.length - 1,
        run: () => onMove(target.id, items[targetIndex + 1].id, true)},
    );
  }
  const picker: MenuAction[] = [
    ...items.map(item => ({label: fullName(item), checked: activeId === item.id, run: () => select(item)})),
    {label: 'Close selected', groupStart: items.length > 0, disabled: !selected?.onClose, run: selected?.onClose},
    {label: 'Close all files', disabled: closeAllDisabled, run: onCloseAll},
  ];
  return <div className="file-strip">
    <div className="file-strip-tabs" role="tablist" aria-label="Open files" ref={list}>
      {items.map((item, index) => <Tab key={item.id} item={item} title={fullName(item)}
        number={copies.get(item.id)!.number} selected={item.id === activeId}
        tabIndex={item.id === (selected?.id ?? items[0]?.id) ? 0 : -1}
        onMove={onMove} onFocusedRemoval={markFocusedRemoval} onContextMenu={menu.context} onKeyDown={event => key(event, index)}/>)}
    </div>
    {readerControls && <label className="reader-controls-toggle"><input type="checkbox" aria-controls="pdf-reading-actions"
      checked={readerControls.visible} onChange={event => readerControls.onChange(event.target.checked)}/>Reader controls</label>}
    <button className="file-strip-add" aria-label="New text draft" title="New text draft" disabled={addDisabled} onClick={onAdd}><Plus size={17}/></button>
    <button ref={pickerButton} className="file-strip-picker" aria-label="Files" aria-haspopup="menu" aria-expanded={menu.open && !targetId}
      aria-controls={menu.open && !targetId ? menu.id : undefined} onClick={menu.button}>Files <ChevronDown size={13}/></button>
    <ActionMenu menu={menu} items={targetId ? fileActions : picker} label={targetId ? 'File actions' : 'Files'}/>
  </div>;
}

function Tab({onMove, item, title, number, selected, tabIndex, onFocusedRemoval, onContextMenu, onKeyDown}: {
  item: FileTab; title: string; number: number; selected: boolean; tabIndex: number;
  onMove: FileStripProps['onMove'];
  onFocusedRemoval: () => void;
  onContextMenu: (event: MouseEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const clip = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element = button.current;
    return () => {
      if (element && document.activeElement === element) onFocusedRemoval();
    };
  }, [onFocusedRemoval]);
  const gesture = useRef<{id: number; x: number; y: number; moved: boolean} | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState(false);
  function measure() {
    const element = clip.current;
    if (!element) return;
    const distance = Math.max(0, (element.firstElementChild?.getBoundingClientRect().width ?? 0) - element.clientWidth);
    element.style.setProperty('--file-name-travel', -distance + 'px');
    element.style.setProperty('--file-name-duration', Math.max(1.5, distance / 45) + 's');
    element.toggleAttribute('data-clipped', distance > 1);
  }
  const pointer = useRef({x: 0, y: 0});
  const [destination, setDestination] = useState('');
  function dropTarget(x: number, y: number) {
    const row = button.current?.parentElement;
    if (!row || !onMove) return;
    const area = row.getBoundingClientRect();
    if (x < area.left || x >= area.right || y < area.top || y >= area.bottom) return;
    const tabs = Array.from(row.querySelectorAll<HTMLButtonElement>('[role=tab]'));
    if (!tabs.length) return;
    // Hit-test by the right edge to include the gap before each tab.
    const target = tabs.find(tab => x < tab.getBoundingClientRect().right) ?? tabs[tabs.length - 1];
    const rect = target.getBoundingClientRect();
    if (target !== button.current) return {id: target.dataset.documentId!, name: target.title, after: x >= (rect.left + rect.right) / 2};
  }
  function describeDrop(x: number, y: number) {
    const target = dropTarget(x, y);
    setDestination(target ? 'Move ' + (target.after ? 'after ' : 'before ') + target.name : '');
  }
  useEffect(() => {
    if (!dragging || !onMove) return;
    const row = button.current?.parentElement;
    if (!row || row.scrollWidth <= row.clientWidth) return;
    const timer = window.setInterval(() => {
      const area = row.getBoundingClientRect(), {x, y} = pointer.current;
      if (y < area.top || y >= area.bottom || x < area.left || x >= area.right) return;
      const delta = x < area.left + 24 ? -12 : x > area.right - 24 ? 12 : 0;
      if (delta) { row.scrollLeft += delta; describeDrop(x, y); }
    }, 32);
    return () => window.clearInterval(timer);
  }, [dragging, onMove]);
  function cancelDrag() {
    const current = gesture.current;
    gesture.current = null;
    if (current && button.current?.hasPointerCapture(current.id)) button.current.releasePointerCapture(current.id);
    setDragging(false);
    setDestination('');
  }
  useEffect(() => {
    if (!item.onDragOut && !onMove) return;
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && gesture.current) {
        event.preventDefault();
        suppressClick.current = true;
        cancelDrag();
      }
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [item.onDragOut, onMove]);
  return <>
    <button ref={button} className="source-select file-strip-tab" data-document-id={item.id} id={'file-tab-' + item.id}
      role="tab" aria-selected={selected} aria-controls="file-workspace" aria-haspopup="menu" aria-label={title}
      tabIndex={tabIndex} title={title} onMouseEnter={measure} onFocus={measure}
      onContextMenu={onContextMenu} onKeyDown={onKeyDown}
      onClick={() => {if (!suppressClick.current) item.onSelect(); suppressClick.current = false;}}
      onPointerDown={event => {
        suppressClick.current = false;
        if (event.button !== 0 || event.pointerType === 'touch' || (!onMove && !item.onDragOut)) return;
        gesture.current = {id: event.pointerId, x: event.clientX, y: event.clientY, moved: false};
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const current = gesture.current;
        if (current?.id === event.pointerId && (current.moved || Math.hypot(event.clientX-current.x, event.clientY-current.y) > 8)) {
          current.moved = true;
          pointer.current = {x: event.clientX, y: event.clientY};
          describeDrop(event.clientX, event.clientY);
          setDragging(true);
        }
      }}
      onPointerUp={event => {
        const current = gesture.current;
        if (!current || current.id !== event.pointerId) return;
        suppressClick.current = current.moved;
        cancelDrag();
        if (!current.moved) return;
        const target = dropTarget(event.clientX, event.clientY);
        if (target) onMove?.(item.id, target.id, target.after);
        else if (event.clientX < 0 || event.clientY < 0 || event.clientX >= window.innerWidth || event.clientY >= window.innerHeight) item.onDragOut?.();
      }}
      onPointerCancel={() => {suppressClick.current = true; cancelDrag();}} onLostPointerCapture={cancelDrag}>
      <span className="file-name-clip" ref={clip}><span className="file-name">{item.name}</span></span>
      {number > 1 && <span className="file-copy-number">({number})</span>}
    </button>
    {dragging && <span className="file-drag-hint" role="status"> {destination || (item.onDragOut ? 'Drag to reorder or release outside to open in a new window' : 'Drag onto a file title to reorder')} &middot; Esc to cancel</span>}
  </>;
}
