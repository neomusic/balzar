import { useEffect, useState } from 'react';
import type { Branch, CommitSearchCriteria } from '../../shared/model';
import { Button, Checkbox, Select, inputClass } from '../components';
import { cx } from '../cx';

/** Searching contents reads every change in the history, so it waits for Enter rather than follow each key. */
const ContentInput = ({ value, onSearch }: { value: string; onSearch: (value: string) => void }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className={`${inputClass} font-mono`}
      placeholder="Text added or removed, then Enter"
      title="Can take a while in a long history"
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        if (!e.target.value) onSearch('');
      }}
      onKeyDown={(e) => e.key === 'Enter' && onSearch(draft)}
      onBlur={() => draft !== value && onSearch(draft)}
    />
  );
};

/**
 * A right-edge drawer, not an inline panel: search has enough fields (text,
 * author, hash, date range, branch) that keeping them inline would crowd the
 * commit list on every render, not just while actively searching.
 */
export const CommitSearchPanel = ({
  criteria,
  onCriterionChange,
  onClear,
  branches,
  dateRangeInvalid,
  isSearching,
}: {
  criteria: CommitSearchCriteria;
  onCriterionChange: <K extends keyof CommitSearchCriteria>(key: K, value: CommitSearchCriteria[K]) => void;
  onClear: () => void;
  branches: readonly Branch[];
  dateRangeInvalid: boolean;
  isSearching: boolean;
}) => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <>
      <Button
        small
        variant={isSearching ? 'primary' : 'default'}
        icon="search"
        aria-label="Search commits"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      />
      {open && <div className="absolute inset-0 z-10 bg-[#05060a]/40" onMouseDown={() => setOpen(false)} />}
      <div
        inert={!open}
        className={cx(
          'absolute inset-y-0 right-0 z-20 flex w-[320px] flex-col gap-3 border-l border-line-strong bg-raised p-4',
          'shadow-[0_24px_60px_rgba(0,0,0,0.5)] transition-transform duration-200 ease-out motion-reduce:transition-none',
          open ? 'translate-x-0' : 'translate-x-full',
        )}
      >
        <div className="flex items-center justify-between">
          <h2 className="m-0 text-[15px] font-semibold">Search commits</h2>
          <Button small variant="ghost" icon="close" aria-label="Close search" onClick={() => setOpen(false)} />
        </div>
        <input
          className={inputClass}
          placeholder="Search commit messages…"
          value={criteria.message ?? ''}
          onChange={(e) => onCriterionChange('message', e.target.value || undefined)}
        />
        <input
          className={inputClass}
          placeholder="Author"
          value={criteria.author ?? ''}
          onChange={(e) => onCriterionChange('author', e.target.value || undefined)}
        />
        <input
          className={`${inputClass} font-mono`}
          placeholder="Hash"
          value={criteria.hash ?? ''}
          onChange={(e) => onCriterionChange('hash', e.target.value || undefined)}
        />
        <input
          className={`${inputClass} font-mono`}
          placeholder="File path"
          value={criteria.path ?? ''}
          onChange={(e) => onCriterionChange('path', e.target.value || undefined)}
        />
        <ContentInput value={criteria.content ?? ''} onSearch={(value) => onCriterionChange('content', value || undefined)} />
        <div className="flex gap-2">
          <input
            type="date"
            className={`${inputClass} min-w-0`}
            value={criteria.dateFrom ?? ''}
            onChange={(e) => onCriterionChange('dateFrom', e.target.value || undefined)}
          />
          <input
            type="date"
            className={`${inputClass} min-w-0`}
            value={criteria.dateTo ?? ''}
            onChange={(e) => onCriterionChange('dateTo', e.target.value || undefined)}
          />
        </div>
        {dateRangeInvalid && <span className="text-xs text-danger">From date must be before the to date.</span>}
        <Select value={criteria.ref ?? ''} onChange={(e) => onCriterionChange('ref', e.target.value || undefined)}>
          <option value="">All branches</option>
          {branches.map((b) => (
            <option key={b.name} value={b.name}>
              {b.name}
            </option>
          ))}
        </Select>
        <Checkbox checked={criteria.hideMerges ?? false} onChange={(value) => onCriterionChange('hideMerges', value)}>
          Hide merges
        </Checkbox>
        <Checkbox
          checked={criteria.firstParent ?? false}
          onChange={(value) => onCriterionChange('firstParent', value)}
          title="Leaves out the commits that came in through merges"
        >
          First parent only
        </Checkbox>
        {isSearching && (
          <Button small variant="ghost" onClick={onClear}>
            Clear search
          </Button>
        )}
      </div>
    </>
  );
};
