import { redirect } from "next/navigation";
import { getRequestContext } from "@/platform/auth/request-context";
import { NoActiveTenantError, UnauthenticatedError } from "@/platform/auth/context";

// Every page under (app) requires a session AND an active membership, checked on each request.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  try {
    await getRequestContext();
  } catch (e) {
    if (e instanceof UnauthenticatedError) redirect("/login");
    if (e instanceof NoActiveTenantError) redirect("/select-company");
    throw e;
  }
  return <>{children}</>;
}
