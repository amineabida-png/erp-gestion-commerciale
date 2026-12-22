import { mailConfigured } from "@/platform/mail/mailer";
import { LoginForm } from "./login-form";

// Only same-site paths are followed after login (no open redirect).
const safeNext = (v: string | undefined) => (v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : null);

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  // Without email, "forgot password" could never deliver its link: it is not offered.
  return <LoginForm canResetPassword={mailConfigured()} next={safeNext(next)} />;
}
