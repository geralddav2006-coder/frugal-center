"use client";

import { useId, useState } from "react";
import { MoneyText } from "@/components/money-text";

/**
 * Questions on the business page. Not a native <details>: iPhone Safari can leave a closed answer
 * partly drawn on screen. A closed answer here isn't rendered at all.
 */
export function Faq({ items }: { items: [string, string][] }) {
  const [open, setOpen] = useState<number | null>(null);
  const base = useId();
  return (
    <div className="mt-6 divide-y divide-line border-y border-line">
      {items.map(([q, a], i) => {
        const isOpen = open === i;
        return (
          <div key={q} className="py-4 sm:py-5">
            <h3>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={`${base}-${i}`}
                onClick={() => setOpen(isOpen ? null : i)}
                className="flex w-full items-center justify-between gap-4 text-left text-[16px] font-bold sm:text-lg"
              >
                {q}
                <span className={`text-2xl text-muted transition-transform ${isOpen ? "rotate-45" : ""}`} aria-hidden>+</span>
              </button>
            </h3>
            {isOpen ? <p id={`${base}-${i}`} className="mt-2 text-[15px] text-muted"><MoneyText text={a} /></p> : null}
          </div>
        );
      })}
    </div>
  );
}
