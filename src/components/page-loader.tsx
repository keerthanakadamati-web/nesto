import { BrandLogo } from "@/components/brand-logo";

export function PageLoader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <main className="flex min-h-[75vh] items-center justify-center px-4" aria-busy="true" aria-label={title}>
      <div className="flex flex-col items-center gap-5 text-center">
        <div className="logo-3d-sparkle">
          <BrandLogo sparkle className="h-28 w-auto sm:h-36" />
        </div>
        <div className="h-1.5 w-36 overflow-hidden rounded-full bg-muted">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" />
        </div>
        <div className="space-y-1">
          <p className="text-base font-semibold text-foreground">{title}</p>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
    </main>
  );
}
