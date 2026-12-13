"use client";

import { DateField, DateRangeField, type DayMark } from "@/components/ui/date-fields";

export type { DayMark };

type Props = {
  /** Latest selectable day (today in the business zone). */
  max: string;
  marks?: Record<string, DayMark>;
  triggerLabel: string;
  triggerTestId?: string;
} & (
  | { mode: "single"; value: string; onSelect: (date: string) => void }
  | { mode: "range"; from: string; to: string; onSelectRange: (range: { from: string; to: string }) => void }
);

/**
 * The work-log date picker: the shared calendar with future days disabled, today
 * outlined and (single mode) green / amber dots for finished / draft days.
 */
export function LogCalendar(props: Props) {
  if (props.mode === "single") {
    return (
      <DateField
        variant="chip"
        value={props.value}
        onChange={(next) => {
          if (next) props.onSelect(next);
        }}
        max={props.max}
        today={props.max}
        marks={props.marks}
        displayText={props.triggerLabel}
        testId={props.triggerTestId}
      />
    );
  }
  return (
    <DateRangeField
      variant="chip"
      from={props.from}
      to={props.to}
      onChange={(range) => {
        if (range.from && range.to) props.onSelectRange(range);
      }}
      max={props.max}
      today={props.max}
      displayText={props.triggerLabel}
      testId={props.triggerTestId}
    />
  );
}
