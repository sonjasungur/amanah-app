"use client";

import { useId, useState } from "react";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { Input, Label, Select } from "@/components/ui/input";

const TYPED = "__typed";

/**
 * One counterpart or contact: a person from "Familie & Kontakte" or a typed name (bank, office,
 * person who is no contact). The name is always kept as text, so a removed contact loses nothing.
 */
export function ContactChoice({
  label,
  id: personId,
  name,
  onChange,
  testId,
  typedLabel = "Name oder Stelle",
}: {
  label: string;
  id?: string;
  name?: string;
  onChange: (next: { id?: string; name: string }) => void;
  testId?: string;
  typedLabel?: string;
}) {
  const uid = useId();
  const members = useAmanahStore((s) => s.familyMembers);
  const linked = personId ? members.find((m) => m.id === personId) : undefined;
  const [typing, setTyping] = useState(false);
  const value = linked ? linked.id : name?.trim() || typing ? TYPED : "";
  return (
    <div data-testid={testId}>
      <Label htmlFor={uid}>{label}</Label>
      <Select
        id={uid}
        value={value}
        onChange={(e) => {
          const v = e.target.value;
          setTyping(v === TYPED);
          if (v === "") return onChange({ name: "" });
          if (v === TYPED) return onChange({ name: linked ? "" : (name ?? "") });
          const m = members.find((x) => x.id === v);
          if (m) onChange({ id: m.id, name: m.name });
        }}
        data-testid={testId ? `${testId}-select` : undefined}
      >
        <option value="">Keine Angabe</option>
        {members.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
            {m.relation ? ` (${m.relation})` : ""}
          </option>
        ))}
        <option value={TYPED}>Andere Person oder Stelle (eintragen)</option>
      </Select>
      {value === TYPED && (
        <div className="mt-2">
          <Label htmlFor={`${uid}-typed`} className="text-xs">{typedLabel}</Label>
          <Input id={`${uid}-typed`} value={name ?? ""} maxLength={200} onChange={(e) => onChange({ name: e.target.value })} data-testid={testId ? `${testId}-typed` : undefined} />
        </div>
      )}
    </div>
  );
}
