import type { RefKind } from '../../../shared/model';
import { Field, inputClass } from '../../components';
import { useApp } from '../../context';
import { useRepo } from '../RepoProvider';
import { usePreview } from './usePreview';

/** Checks a name with Git while it is typed; `ready` only once Git has accepted it. `current` is always accepted. */
export const useRefName = (kind: RefKind, name: string, current?: string) => {
  const { api } = useApp();
  const { project } = useRepo();
  const unchecked = !name || name.toLowerCase() === current?.toLowerCase();
  const { preview, error } = usePreview(
    unchecked ? null : async () => ({ problem: await api.refNameProblem(project.id, kind, name) }),
    `${kind}\n${name}`,
  );
  return { problem: preview?.problem ?? error, ready: !!name && (unchecked ? name !== current : preview?.problem === null) };
};

export const RefNameField = ({
  label,
  name,
  onChange,
  onSubmit,
  problem,
  placeholder,
}: {
  label: string;
  name: string;
  onChange: (name: string) => void;
  onSubmit: () => void;
  problem: string | null;
  placeholder?: string;
}) => (
  <Field label={label}>
    <input
      autoFocus
      className={`${inputClass} font-mono`}
      value={name}
      onChange={(e) => onChange(e.target.value.replace(/\s+/g, '-'))}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => e.key === 'Enter' && onSubmit()}
      placeholder={placeholder}
      aria-invalid={problem !== null}
    />
    <span className="min-h-[17px] text-[11.5px] text-danger">{problem}</span>
  </Field>
);
