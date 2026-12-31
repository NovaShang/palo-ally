import * as React from "react";
import { Download, FileText } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Attachment } from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

export function formatBytes(size?: number): string {
  if (size == null || size <= 0) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function ImageAttachmentThumb({ att }: { att: Attachment }) {
  const cached = useAppStore((s) => s.mediaCache[att.id]?.dataUrl);
  const fetchMedia = useAppStore((s) => s.fetchMedia);
  const [url, setUrl] = React.useState<string | null>(cached ?? null);
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (cached) {
      setUrl(cached);
      return;
    }
    let alive = true;
    void fetchMedia(att.id).then((res) => {
      if (alive && res) setUrl(res);
    });
    return () => {
      alive = false;
    };
  }, [att.id, cached, fetchMedia]);

  if (!url) {
    return (
      <div className="flex h-20 w-24 items-center justify-center rounded-[12px] bg-[var(--bg-subtle)] text-[11px]/[16px] text-[var(--ink-tertiary)]">
        图片加载中
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        data-slot="message-image-attachment"
        onClick={() => setOpen(true)}
        className="group relative overflow-hidden rounded-[12px] bg-[var(--bg-subtle)] ring-1 ring-[var(--ring-subtle)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
      >
        <img
          src={url}
          alt={att.name ?? "附件图片"}
          className="h-24 max-w-[180px] object-cover transition-transform duration-150 group-hover:scale-[1.03]"
        />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl overflow-hidden rounded-[22px] p-3">
          <DialogTitle className="sr-only">{att.name ?? "图片预览"}</DialogTitle>
          <img
            src={url}
            alt={att.name ?? "附件图片"}
            className="max-h-[76vh] w-full rounded-[14px] object-contain"
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

function FileAttachmentChip({ att }: { att: Attachment }) {
  const cached = useAppStore((s) => s.mediaCache[att.id]?.dataUrl);
  const fetchMedia = useAppStore((s) => s.fetchMedia);

  const handleDownload = async () => {
    const dataUrl = cached ?? (await fetchMedia(att.id));
    if (!dataUrl) return;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = att.name ?? "attachment";
    a.click();
  };

  return (
    <button
      type="button"
      data-slot="message-file-attachment"
      onClick={() => void handleDownload()}
      className="inline-flex max-w-[240px] cursor-pointer items-center gap-2 rounded-[12px] bg-[var(--bg-sheet)] px-2.5 py-1.5 text-left ring-1 ring-[var(--ring-subtle)] transition-colors hover:bg-[var(--bg-hover)]"
    >
      <FileText className="size-4 shrink-0 text-[var(--accent)]" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px]/[18px] font-medium text-[var(--ink-primary)]">
          {att.name ?? "文件"}
        </span>
        {att.size != null && (
          <span className="block text-[11px]/[16px] tabular-nums text-[var(--ink-tertiary)]">
            {formatBytes(att.size)}
          </span>
        )}
      </span>
      <Download className="size-3.5 shrink-0 text-[var(--ink-tertiary)]" />
    </button>
  );
}

export function MessageAttachments({
  attachments,
  align = "start",
}: {
  attachments: Attachment[];
  align?: "start" | "end";
}) {
  if (attachments.length === 0) return null;
  return (
    <div
      className={`flex flex-wrap gap-1.5 ${align === "end" ? "justify-end" : "justify-start"}`}
    >
      {attachments.map((att) =>
        att.kind === "image" ? (
          <ImageAttachmentThumb key={att.id} att={att} />
        ) : (
          <FileAttachmentChip key={att.id} att={att} />
        ),
      )}
    </div>
  );
}
