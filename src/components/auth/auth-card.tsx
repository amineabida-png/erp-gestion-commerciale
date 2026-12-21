import type { ReactNode } from "react";
import { LocaleSwitcher } from "@/components/shell/locale-switcher";

export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-4">
      <div className="flex w-full max-w-md justify-end"><LocaleSwitcher /></div>
      <div className="w-full max-w-md rounded-xl border border-border bg-background p-8 shadow-sm">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
        <div className="mt-6">{children}</div>
      </div>
    </main>
  );
}

export function Field({
  label, name, type = "text", help, errors, autoComplete, required = true, defaultValue,
}: {
  label: string; name: string; type?: string; help?: string; errors?: string[];
  autoComplete?: string; required?: boolean; defaultValue?: string;
}) {
  const describedBy = errors?.length ? `${name}-error` : help ? `${name}-help` : undefined;
  return (
    <div className="mb-4">
      <label htmlFor={name} className="mb-1 block text-sm font-medium">{label}</label>
      <input
        id={name} name={name} type={type} required={required} autoComplete={autoComplete} defaultValue={defaultValue}
        aria-invalid={errors?.length ? true : undefined} aria-describedby={describedBy}
        className="w-full rounded-md border border-input px-3 py-2 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
      />
      {errors?.length ? (
        <p id={`${name}-error`} className="mt-1 text-sm text-danger">{errors.join(" ")}</p>
      ) : help ? (
        <p id={`${name}-help`} className="mt-1 text-xs text-muted">{help}</p>
      ) : null}
    </div>
  );
}

export function SubmitButton({ children, pending }: { children: ReactNode; pending?: boolean }) {
  return (
    <button
      type="submit" disabled={pending}
      className="w-full rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:bg-accent-hover disabled:opacity-60"
    >
      {children}
    </button>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return <p role="alert" className="mb-4 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger">{message}</p>;
}
