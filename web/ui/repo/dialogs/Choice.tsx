export const Choice = ({
  name,
  checked,
  onSelect,
  label,
  hint,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  label: string;
  hint: string;
}) => (
  <label className="flex cursor-pointer items-start gap-2.5">
    <input type="radio" name={name} className="mt-[3px] accent-accent" checked={checked} onChange={onSelect} />
    <span>
      {label}
      <span className="block text-[11.5px] text-faint">{hint}</span>
    </span>
  </label>
);
