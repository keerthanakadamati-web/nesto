import { useParams } from "@tanstack/react-router";
import { useSessionRole } from "@/lib/session";

const ROOT_ONLY_PATHS = new Set([
  "/societies",
  "/license",
  "/auth",
  "/pilot-terms",
  "/reset-password",
  "/",
]);

export function societyPath(path: string, slug?: string | null): string {
  const cleanSlug = typeof slug === "string" ? slug.trim().replace(/^\/+|\/+$/g, "") : "";
  if (!cleanSlug) return path;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (ROOT_ONLY_PATHS.has(normalized)) return normalized;
  if (normalized === `/${cleanSlug}` || normalized.startsWith(`/${cleanSlug}/`)) return normalized;
  return `/${cleanSlug}${normalized}`;
}

export function stripSocietySlug(pathname: string, slug?: string | null): string {
  const cleanSlug = typeof slug === "string" ? slug.trim().replace(/^\/+|\/+$/g, "") : "";
  if (!cleanSlug) return pathname;
  if (pathname === `/${cleanSlug}`) return "/";
  if (pathname.startsWith(`/${cleanSlug}/`)) return pathname.slice(cleanSlug.length + 1);
  return pathname;
}

export function useActiveSocietySlug(): string | null {
  const params = useParams({ strict: false }) as { slug?: string };
  const { role, societySlug } = useSessionRole();
  const urlSlug = typeof params?.slug === "string" && params.slug.trim() ? params.slug.trim() : null;
  if (role === "admin") return urlSlug;
  return urlSlug ?? societySlug ?? null;
}
