import { Landing } from "@/app/_components/landing";
import { AppShell } from "@/app/_components/app-shell";
import { getTenantId } from "@/server/lib/session";

/**
 * Server-side fork: anonymous visitors (and crawlers) get the fully
 * server-rendered landing page; returning users with a session cookie get
 * the app shell, which verifies the Google connection client-side.
 */
type PageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function Page({ searchParams }: PageProps) {
  const tenantId = await getTenantId();
  if (!tenantId) return <Landing />;
  const params = (await searchParams) ?? {};
  const connected = params.connected;
  const initialFirstRun = Array.isArray(connected)
    ? connected.includes("1")
    : connected === "1";
  return <AppShell initialFirstRun={initialFirstRun} />;
}
