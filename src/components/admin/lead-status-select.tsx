"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setLeadStatusAction } from "@/app/actions/waitlist";

export const LEAD_STATUS_LABELS: Record<string, string> = {
  not_contacted: "Not Contacted",
  contacted: "Contacted",
  interested: "Interested",
  onboarding: "Onboarding",
  live: "Live",
  declined: "Declined",
};

/** Recruitment status for a requested business, saved as soon as it changes. */
export function LeadStatusSelect({ leadId, status, name }: { leadId: string; status: string; name: string }) {
  const [value, setValue] = useState(status);
  const [pending, start] = useTransition();
  return (
    <select
      aria-label={`Recruitment status for ${name}`}
      value={value}
      disabled={pending}
      onChange={(e) => {
        const next = e.target.value;
        const prev = value;
        setValue(next);
        start(async () => {
          const res = await setLeadStatusAction(leadId, next);
          if (!res.ok) {
            setValue(prev);
            toast.error(res.error);
          }
        });
      }}
      className="h-9 rounded-lg border border-line bg-white px-2 text-base font-semibold sm:text-sm"
    >
      {Object.entries(LEAD_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}
