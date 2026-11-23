import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { Result } from '../result';
import { charLength, MIN_QUERY_LENGTH, normalizeName, type RankedPlace } from '../search/searchIndex';
import { placeTypeLabel } from '../search/placeType';

/** Debounce so a fast typist does not download a shard per keystroke. */
const SEARCH_DELAY_MS = 150;

interface PlaceInputProps {
  /** Text shown while not editing: place/road name or coordinates; '' for an empty row. */
  value: string;
  placeholder: string;
  /** Whether the next map click fills this row. */
  selected: boolean;
  label: string;
  /** Runs a place search; resolves with ranked places or an error. */
  search: (query: string, signal: AbortSignal) => Promise<Result<RankedPlace[]>>;
  /** Focusing the field selects the row, so a map click still works as an alternative. */
  onActivate: () => void;
  onPlace: (place: RankedPlace) => void;
}

type SearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; places: RankedPlace[] }
  | { status: 'error'; message: string };

/**
 * Stop field that accepts typed place names (combobox with a result list).
 *
 * Keyboard: ↑／↓ move through results, Enter picks (the first result if none is highlighted),
 * Esc restores the previous text.
 *
 * Args:
 *   props: See PlaceInputProps.
 *
 * Returns:
 *   The input with its result dropdown.
 */
export function PlaceInput({ value, placeholder, selected, label, search, onActivate, onPlace }: PlaceInputProps) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [state, setState] = useState<SearchState>({ status: 'idle' });
  const [highlight, setHighlight] = useState(-1);
  // 滑鼠點進欄位時，mouseup 會把 focus 時的全選收合成游標 → 這一次的 mouseup 要攔下
  const keepSelection = useRef(false);

  // search 每次 render 都是新函式；放 ref 避免輸入框以外的狀態變化重新觸發查詢
  const searchRef = useRef(search);
  searchRef.current = search;

  useEffect(() => {
    if (!editing || !text.trim()) {
      setState({ status: 'idle' });
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setState({ status: 'loading' });
      void searchRef.current(text, controller.signal).then((result) => {
        if (controller.signal.aborted) return;
        setHighlight(-1);
        setState(result.error ? { status: 'error', message: result.error.message } : { status: 'done', places: result.data });
      });
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [editing, text]);

  const places = state.status === 'done' ? state.places : [];
  const open = editing && state.status !== 'idle';

  const stopEditing = (): void => {
    setEditing(false);
    setState({ status: 'idle' });
    setHighlight(-1);
  };

  const choose = (place: RankedPlace): void => {
    onPlace(place);
    stopEditing();
    inputRef.current?.blur();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (places.length === 0) return;
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setHighlight((h) => (h + step + places.length) % places.length);
    } else if (e.key === 'Enter') {
      const place = places[highlight] ?? places[0];
      if (place) {
        e.preventDefault();
        choose(place);
      }
    } else if (e.key === 'Escape') {
      stopEditing();
      inputRef.current?.blur();
    }
  };

  return (
    <div className="place-input">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={highlight >= 0 ? `${listId}-${highlight}` : undefined}
        className={`stop-field${selected ? ' selected' : ''}`}
        placeholder={placeholder}
        value={editing ? text : value}
        autoComplete="off"
        spellCheck={false}
        onFocus={(e) => {
          onActivate();
          setEditing(true);
          setText(value);
          // 已有地點時全選，直接打字即取代；當下的 DOM 值已等於 value，重新 render 不會改變選取範圍
          e.currentTarget.select();
          keepSelection.current = true;
        }}
        onMouseUp={(e) => {
          if (keepSelection.current) e.preventDefault();
          keepSelection.current = false;
        }}
        onBlur={stopEditing}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {open && (
        <ul id={listId} role="listbox" className="place-results" aria-label={`${label}搜尋結果`}>
          {state.status === 'loading' && <li className="place-note">搜尋中…</li>}
          {state.status === 'error' && <li className="place-note">⚠ {state.message}</li>}
          {state.status === 'done' && places.length === 0 && (
            <li className="place-note">{charLength(normalizeName(text)) < MIN_QUERY_LENGTH ? '請至少輸入兩個字' : '找不到符合的地點'}</li>
          )}
          {places.map((p, i) => (
            <li
              key={`${p.name}|${p.type}|${p.lng}|${p.lat}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === highlight}
              className={i === highlight ? 'active' : ''}
              // mousedown 先於 input blur；不攔截的話 blur 會先關掉清單、click 不會觸發
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(p)}
              onMouseEnter={() => setHighlight(i)}
            >
              <span className="place-name">{p.name}</span>
              <span className="place-meta">
                {placeTypeLabel(p.type)}
                {p.area ? ` · ${p.area}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
