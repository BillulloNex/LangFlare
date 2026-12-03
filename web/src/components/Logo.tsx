export function Logo({ className, ...props }: React.ComponentPropsWithoutRef<"svg">) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className} {...props}>
      <defs>
        <linearGradient id="lf-flame" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#f2541b" />
          <stop offset="1" stopColor="#f5a524" />
        </linearGradient>
      </defs>
      <path d="M16 2c2 6 9 9 9 17a9 9 0 0 1-18 0c0-5 3-7 4-11 1 3 2 4 4 5-1-5 0-8 1-11z" fill="url(#lf-flame)" />
    </svg>
  );
}
