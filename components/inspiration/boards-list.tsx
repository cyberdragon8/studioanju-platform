"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { removeBoard, syncBoardNow } from "@/app/(app)/projects/inspiration-actions";

export type BoardRow = { id: string; title: string; url: string; scope: string; status: string; error: string | null };

export function BoardsList({ projectId, boards }: { projectId: string; boards: BoardRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  async function sync(id: string) {
    setBusy(id);
    const result = await syncBoardNow(projectId, id).catch(() => null);
    setBusy(null);
    if (!result?.ok) toast.error(result?.formError ?? "The board could not be checked. Try again.");
    else toast.success(result.added === 0 ? "No new pins" : result.added === 1 ? "1 new pin imported" : `${result.added} new pins imported`);
    router.refresh();
  }

  async function remove(id: string) {
    const result = await removeBoard(projectId, id).catch(() => null);
    if (!result?.ok) return void toast.error("The board could not be removed. Try again.");
    toast.success("Board unlinked. Pins already imported are kept.");
    setConfirming(null);
    router.refresh();
  }

  return (
    <ul className="divide-y divide-border/70">
      {boards.map((board) => (
        <li key={board.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">
              <a href={board.url} target="_blank" rel="noreferrer noopener" className="underline-offset-4 hover:underline">
                {board.title}
              </a>
              <span className="font-normal text-muted-foreground">, {board.scope}</span>
            </p>
            <p className={board.error ? "text-[13px] font-medium text-destructive" : "text-[13px] text-muted-foreground"}>{board.error ?? board.status}</p>
          </div>
          <div className="flex items-center gap-5 text-sm">
            {confirming === board.id ? (
              <>
                <button type="button" className="inline-flex h-9 items-center rounded-md bg-destructive px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 pointer-coarse:h-11 dark:text-[#1c1a18]" onClick={() => remove(board.id)}>
                  Confirm Unlink
                </button>
                <button type="button" className="underline underline-offset-4" onClick={() => setConfirming(null)}>
                  Keep
                </button>
              </>
            ) : (
              <>
                <button type="button" className="underline underline-offset-4 disabled:text-muted-foreground" disabled={busy === board.id} onClick={() => sync(board.id)}>
                  {busy === board.id ? "Checking" : "Check for New Pins"}
                </button>
                <button type="button" className="underline underline-offset-4" onClick={() => setConfirming(board.id)}>
                  Unlink
                </button>
              </>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
