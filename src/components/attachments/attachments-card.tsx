import { getLocale, getTranslations } from "next-intl/server";
import { Paperclip } from "lucide-react";
import type { RequestContext } from "@/platform/auth/context";
import { runAction } from "@/platform/actions/define-action";
import { can } from "@/platform/permissions/can";
import { formatDateTime } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { ATTACHMENT_TARGETS, attachmentSpecs } from "@/modules/attachments/specs";
import { Card, CardHeader } from "@/components/ui/card";
import { AttachmentUpload, RemoveAttachment } from "./attachment-controls";

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);

/** Attachments of an object (shown only to members who can see the object; adding and removing need its edit right). */
export async function AttachmentsCard({ ctx, target, entityId }: { ctx: RequestContext; target: string; entityId: string }) {
  const spec = attachmentSpecs[target];
  if (!spec) return null;
  const res = await runAction(spec.list, ctx, { entityId });
  if (!res.ok) return null;
  const t = await getTranslations("attachments");
  const locale = (await getLocale()) as Locale;
  const edit = can(ctx.permissions, ATTACHMENT_TARGETS[target].edit) && ctx.tenantStatus !== "READ_ONLY" && ctx.tenantStatus !== "SUSPENDED";
  return (
    <Card className="mt-4 print:hidden">
      <CardHeader title={t("title")} description={t("help")} actions={edit ? <AttachmentUpload target={target} entityId={entityId} /> : undefined} />
      {res.data.length === 0 ? <p className="px-4 pb-4 text-sm text-muted">{t("none")}</p> : (
        <ul className="divide-y divide-border">
          {res.data.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
              <Paperclip className="h-4 w-4 text-muted" aria-hidden />
              <a href={`/attachments/${target}/${a.id}`} className="text-accent hover:underline">{a.fileName}</a>
              <a href={`/attachments/${target}/${a.id}?inline=1`} target="_blank" rel="noopener" className="text-muted hover:underline">{t("open")}</a>
              <span className="text-muted">{size(a.sizeBytes)} · {formatDateTime(a.createdAt, locale)}{a.author ? ` · ${a.author}` : ""}</span>
              {edit ? <span className="ms-auto"><RemoveAttachment target={target} id={a.id} name={a.fileName} /></span> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
