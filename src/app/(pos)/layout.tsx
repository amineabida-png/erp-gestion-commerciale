import { redirect } from "next/navigation";
import { getRequestContext } from "@/platform/auth/request-context";
import { NoActiveTenantError, UnauthenticatedError } from "@/platform/auth/context";
import { Toaster } from "@/components/ui/toast";
import { RegisterServiceWorker } from "@/components/pos/register-sw";
import "./pos.css";

// Full-screen sales screen (no sidebar): session and active membership checked on each request, like (app).
export default async function PosLayout({ children }: { children: React.ReactNode }) {
  try {
    await getRequestContext();
  } catch (e) {
    if (e instanceof UnauthenticatedError) redirect("/login");
    if (e instanceof NoActiveTenantError) redirect("/select-company");
    throw e;
  }
  return (
    <>
      {children}
      <RegisterServiceWorker />
      <Toaster />
    </>
  );
}
