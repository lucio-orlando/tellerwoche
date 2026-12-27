export function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="grid max-w-prose gap-5 max-[22rem]:hyphens-auto">
      {steps.map((step, index) => (
        <li key={index} className="flex items-baseline gap-3">
          <span className="min-w-7 shrink-0 text-row font-extrabold tabular-nums" aria-hidden="true">
            {index + 1}
          </span>
          <span className="min-w-0">{step}</span>
        </li>
      ))}
    </ol>
  );
}
