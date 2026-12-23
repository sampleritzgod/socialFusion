import type { SupportedPlatform } from "@/config/platforms";
import { cn } from "@/lib/utils";

/** Compact monochrome SVG brand marks inheriting `currentColor` for crisp dual-theme rendering. */
export function PlatformIcon({
  platform,
  className,
}: {
  platform: SupportedPlatform;
  className?: string;
}) {
  const shared = cn("size-4 shrink-0", className);

  switch (platform) {
    case "INSTAGRAM":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={shared} aria-hidden>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="0.8" fill="currentColor" stroke="none" />
        </svg>
      );
    case "FACEBOOK":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={shared} aria-hidden>
          <path d="M13.5 21v-7.5H16l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.5V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.5V21h3.2z" />
        </svg>
      );
    case "LINKEDIN":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={shared} aria-hidden>
          <path d="M6.9 8.7H4.1V19h2.8V8.7zM5.5 4.4a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM20 13.1c0-2.8-1.5-4.6-4-4.6-1.4 0-2.4.7-2.8 1.5V8.7h-2.7V19h2.8v-5.3c0-1.4.6-2.4 1.9-2.4 1.2 0 1.9.8 1.9 2.4V19H20v-5.9z" />
        </svg>
      );
    case "YOUTUBE":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={shared} aria-hidden>
          <rect x="2.5" y="5" width="19" height="14" rx="4" />
          <path d="m10 9.5 5 2.5-5 2.5v-5z" fill="currentColor" stroke="none" />
        </svg>
      );
    case "X":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={shared} aria-hidden>
          <path d="M17.8 4h2.6l-5.7 6.5L21.4 20h-5.2l-4.1-5.4L7.4 20H4.8l6.1-7L4.4 4h5.4l3.7 4.9L17.8 4zm-.9 14.4h1.4L8.9 5.5H7.4l9.5 12.9z" />
        </svg>
      );
  }
}
