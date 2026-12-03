/** BeeTrace mark: a honeycomb cell with a trace running through it. */
export function Logo({ className, ...props }: React.ComponentPropsWithoutRef<"svg">) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className} {...props}>
      <path d="M16 2.5 27.7 9.25v13.5L16 29.5 4.3 22.75V9.25z" fill="#f5a524" />
      <path d="M16 2.5 27.7 9.25v13.5L16 29.5z" fill="#e8890c" />
      <path d="M8.5 18.5h4l2.2-5 3.1 8 2.2-3h3.5" fill="none" stroke="#18181b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
