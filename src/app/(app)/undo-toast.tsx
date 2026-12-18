"use client";

/**
 * The "… deleted · Undo" toast at the bottom of a Focus, shared by Today,
 * the Calendar and Notes. The status region stays mounted so screen readers announce it.
 */
export function UndoToast({
  label,
  shown,
  onUndo,
}: {
  label: string;
  shown: boolean;
  onUndo: () => void;
}) {
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-6 z-30 flex justify-center px-6"
    >
      {shown && (
        <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-foreground px-4 py-2 text-sm text-background shadow-lg">
          <span>{label}</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            className="font-medium underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
            onClick={onUndo}
          >
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
