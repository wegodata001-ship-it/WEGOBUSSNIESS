/* eslint-disable @next/next/no-img-element */

/** The WEGO Business round logo (navy + gold). */
export function BrandLogo({
  size = 44,
  className = "",
  ring = false,
}: {
  size?: number;
  className?: string;
  ring?: boolean;
}) {
  const src = size > 120 ? "/brand/wego-logo-512.png" : "/brand/wego-logo-192.png";
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full ${ring ? "p-[3px] brand-gold-bg shadow-[0_8px_30px_rgba(229,169,60,0.35)]" : ""} ${className}`}
      style={{ width: size, height: size }}
    >
      <img
        src={src}
        alt="WEGO Business"
        width={size}
        height={size}
        className="h-full w-full rounded-full object-cover"
        draggable={false}
      />
    </span>
  );
}
