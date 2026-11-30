import { Fragment } from "react";

/** "$3", "$1,250", "$5.50": a dollar sign followed by a number. */
const MONEY = /(\$\d[\d,]*(?:\.\d+)?)/;

/** Renders text with every dollar amount in the expanded display font (e.g. a deal title like "$3 lattes"). */
export function MoneyText({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  const parts = text.split(MONEY);
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((p, i) => (i % 2 ? <span key={i} className="font-display">{p}</span> : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}
