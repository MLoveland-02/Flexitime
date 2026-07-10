import type { Weekday } from "@/types/models";

// Pill toggles for selecting working days. Rendered as styled checkboxes so the
// submitted form fields (wd_mon … wd_sun) are byte-identical to before — the
// Server Actions that read them are unchanged. Labels are capitalised for
// display; the submitted values stay the lowercase weekday keys.
const DAYS: { key: Weekday; label: string }[] = [
  { key: "mon", label: "Mon" },
  { key: "tue", label: "Tue" },
  { key: "wed", label: "Wed" },
  { key: "thu", label: "Thu" },
  { key: "fri", label: "Fri" },
  { key: "sat", label: "Sat" },
  { key: "sun", label: "Sun" },
];

export function WorkingDaysPicker({ selected }: { selected?: Weekday[] }) {
  // Default to full-time Mon–Fri when no explicit selection is provided.
  const isSelected = (d: Weekday) =>
    selected ? selected.includes(d) : d !== "sat" && d !== "sun";

  return (
    <div className="flex flex-wrap gap-2">
      {DAYS.map(({ key, label }) => (
        <label key={key} className="cursor-pointer">
          <input
            type="checkbox"
            name={`wd_${key}`}
            defaultChecked={isSelected(key)}
            className="peer sr-only"
          />
          <span
            className="inline-flex select-none items-center rounded-full border border-hairline bg-surface px-3.5 py-1.5 text-sm font-medium text-muted transition-colors hover:border-brand/50 peer-checked:border-brand peer-checked:bg-brand peer-checked:text-brand-fg peer-focus-visible:ring-2 peer-focus-visible:ring-accent"
          >
            {label}
          </span>
        </label>
      ))}
    </div>
  );
}
