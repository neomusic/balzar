import { useId } from 'react';
import { inputClass } from '../components';
import { useRepo } from './RepoProvider';

/** A free-text ref: suggests branches and tags, and takes any commit as well. */
export const RefInput = ({
  value,
  onChange,
  onSubmit,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  autoFocus?: boolean;
}) => {
  const { overview } = useRepo();
  const listId = useId();
  return (
    <>
      <input
        autoFocus={autoFocus}
        list={listId}
        className={`${inputClass} font-mono`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onSubmit?.()}
        placeholder="main, v1.0 or 3f2a1c9"
      />
      <datalist id={listId}>
        {[...(overview?.branches.map((b) => b.name) ?? []), ...(overview?.tags ?? [])].map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </>
  );
};
