import type { PropsWithChildren } from 'react';

/** A card of the summary pages: its name, a note on the right, and what it
 * shows. */
const Card = ({
  title,
  note,
  className = '',
  children,
}: PropsWithChildren<{ title: string; note?: string; className?: string }>) => (
  <section
    className={`min-w-0 rounded-[20px] border border-line bg-card p-5 lg:p-6 ${className}`}
  >
    <div className="flex items-baseline justify-between gap-4 pb-4">
      <h2 className="eyebrow">{title}</h2>
      {note && <p className="tabular text-xs text-muted">{note}</p>}
    </div>
    {children}
  </section>
);

export default Card;
