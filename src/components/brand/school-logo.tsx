import Image from "next/image";
import { cn } from "@/lib/utils";

export const DEFAULT_SCHOOL_LOGO_URL = "/images/school-logo.jpg";

export function SchoolLogo({
  src,
  alt = "Logo da Escola",
  size = 40,
  className,
  priority = false,
}: {
  src?: string | null;
  alt?: string;
  size?: number;
  className?: string;
  priority?: boolean;
}) {
  const logoSrc = src?.trim() || DEFAULT_SCHOOL_LOGO_URL;

  return (
    <div
      style={{ width: size, height: size }}
      className={cn(
        "relative shrink-0 overflow-hidden rounded-full border border-blue-200/70 bg-[#0b2454] shadow-sm",
        className
      )}
    >
      <Image
        src={logoSrc}
        alt={alt}
        fill
        sizes={`${size}px`}
        priority={priority}
        unoptimized
        className="object-cover"
      />
    </div>
  );
}
