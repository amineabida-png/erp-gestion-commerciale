"use client";

import type { ReactNode } from "react";
import { Tabs as T } from "radix-ui";

export function Tabs({ defaultValue, items }: { defaultValue: string; items: { value: string; label: ReactNode; content: ReactNode }[] }) {
  return (
    <T.Root defaultValue={defaultValue}>
      <T.List className="mb-4 flex gap-1 border-b border-border">
        {items.map((i) => (
          <T.Trigger key={i.value} value={i.value} className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted data-[state=active]:border-accent data-[state=active]:text-foreground">
            {i.label}
          </T.Trigger>
        ))}
      </T.List>
      {items.map((i) => (
        <T.Content key={i.value} value={i.value}>{i.content}</T.Content>
      ))}
    </T.Root>
  );
}
