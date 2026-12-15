/**
 * The TOS Labs mark. Drawn as a mask over the current text colour, so it is
 * white in the header, ink on light pages, and follows day/night like text does.
 * Source art: assets/TOS Labs logo.png, background removed and traced to a
 * vector (public/assets/brand/tos-mark.svg) so it is sharp at every size.
 */
export function Logo({ className = "size-5", label }: { className?: string; label?: string }) {
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`${/(^|\s)(block|flex|hidden|grid)(\s|$)/.test(className) ? "" : "inline-block "}shrink-0 bg-current ${className}`}
      style={{
        WebkitMaskImage: "url(/assets/brand/tos-mark.svg)",
        maskImage: "url(/assets/brand/tos-mark.svg)",
        WebkitMaskSize: "contain",
        maskSize: "contain",
        WebkitMaskRepeat: "no-repeat",
        maskRepeat: "no-repeat",
        WebkitMaskPosition: "center",
        maskPosition: "center",
      }}
    />
  );
}
