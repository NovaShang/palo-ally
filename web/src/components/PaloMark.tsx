import { cn } from "@/lib/utils";

interface PaloMarkProps {
  size?: number;
  className?: string;
}

/**
 * 2D flat two-drop SVG mark (assistant color + owner partner color).
 * Crisp Soft Minimal vector — zero blur filters or glass shaders.
 */
export function PaloMark({ size = 32, className }: PaloMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      {/* Partner drop ("你") — nestled softly behind */}
      <circle
        cx="23.5"
        cy="19.5"
        r="9"
        fill="var(--accent-partner)"
        opacity="0.92"
      />
      {/* Assistant primary drop ("Palo") */}
      <path
        d="M15.5 7C10.5 7 6.5 11.1 6.5 16.5C6.5 22.8 11.2 28.2 16.8 28.2C21.8 28.2 25.5 24.4 25.5 19.3C25.5 13.6 20.9 7 15.5 7Z"
        fill="var(--accent)"
      />
      {/* Clean flat overlap crescent highlighting the meeting point */}
      <path
        d="M21.2 12.1C18.5 13.2 16.6 15.9 16.6 19.1C16.6 22.6 18.9 25.6 22.1 26.7C24.2 25.1 25.5 22.4 25.5 19.3C25.5 16.6 23.6 13.9 21.2 12.1Z"
        fill="#FFFFFF"
        opacity="0.22"
      />
      {/* Crisp minimal highlight speck */}
      <circle cx="12.6" cy="14.2" r="2.1" fill="#FFFFFF" opacity="0.38" />
    </svg>
  );
}
