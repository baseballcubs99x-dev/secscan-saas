/**
 * The drawn logo mark — two brackets (the public code we read) closing
 * around a dot (the secret inside). Reused at app/icon.tsx for the favicon,
 * so the mark in the header and the browser tab always match.
 */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="8" fill="#0A0A0A" />
      <path
        d="M12 9H9a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h3M20 9h3a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-3"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <circle cx="16" cy="16" r="3" fill="#FFFFFF" />
    </svg>
  );
}

export function LogoLockup({ size = 28 }: { size?: number }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        fontWeight: 700,
        fontSize: 20,
        letterSpacing: "-0.02em",
        color: "#0A0A0A",
      }}
    >
      <LogoMark size={size} />
      SecScan
    </span>
  );
}
