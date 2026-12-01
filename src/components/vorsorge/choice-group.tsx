"use client";

import { useId, type ReactNode } from "react";

/** One choice from a short list, as radio buttons with large touch targets. "" means not answered. */
export function RadioChoice<T extends string>({
  legend,
  options,
  value,
  onChange,
  testId,
  allowClear = true,
  help,
}: {
  legend: string;
  options: Record<T, string>;
  value: T | "";
  onChange: (value: T | "") => void;
  testId?: string;
  allowClear?: boolean;
  /** E.g. the ⓘ field help, shown next to the question. */
  help?: ReactNode;
}) {
  const name = useId();
  return (
    <fieldset data-testid={testId}>
      <legend className="font-medium text-sm mb-2 flex flex-wrap items-center">
        {legend}
        {help}
      </legend>
      <div className="space-y-1">
        {(Object.entries(options) as [T, string][]).map(([v, label]) => (
          <label key={v} className="flex items-start gap-3 min-h-[44px] text-sm">
            <input type="radio" name={name} className="mt-1 h-5 w-5 shrink-0" checked={value === v} onChange={() => onChange(v)} data-testid={testId ? `${testId}-${v}` : undefined} />
            <span>{label}</span>
          </label>
        ))}
        {allowClear && value !== "" && (
          <button type="button" className="text-xs underline text-muted min-h-[32px]" onClick={() => onChange("")}>
            Auswahl zurücksetzen
          </button>
        )}
      </div>
    </fieldset>
  );
}

/** Several choices from a short list. An exclusive option (e.g. "Keine besonderen Wünsche") clears the others and is cleared by them. */
export function CheckboxChoice<T extends string>({
  legend,
  options,
  value,
  onChange,
  testId,
  exclusive,
  help,
}: {
  legend: string;
  options: Record<T, string>;
  value: readonly T[];
  onChange: (value: T[]) => void;
  testId?: string;
  exclusive?: readonly T[];
  help?: ReactNode;
}) {
  return (
    <fieldset data-testid={testId}>
      <legend className="font-medium text-sm mb-2 flex flex-wrap items-center">
        {legend}
        {help}
      </legend>
      <div className="space-y-1">
        {(Object.entries(options) as [T, string][]).map(([v, label]) => (
          <label key={v} className="flex items-start gap-3 min-h-[44px] text-sm">
            <input
              type="checkbox"
              className="mt-1 h-5 w-5 shrink-0"
              checked={value.includes(v)}
              onChange={(e) => {
                if (!e.target.checked) return onChange(value.filter((x) => x !== v));
                if (exclusive?.includes(v)) return onChange([v]);
                onChange([...value.filter((x) => !exclusive?.includes(x)), v]);
              }}
              data-testid={testId ? `${testId}-${v}` : undefined}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
