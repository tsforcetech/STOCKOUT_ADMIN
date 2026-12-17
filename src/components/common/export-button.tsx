import { UploadSimpleIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/** Figma "Export" header button. Exports exactly the rows currently loaded/filtered. */
export function ExportButton({ onExport, disabled, className }: { onExport: () => void; disabled?: boolean; className?: string }) {
  return (
    <Button variant="secondary" size="lg" className={cn("h-12 rounded-md px-4 text-base", className)} onClick={onExport} disabled={disabled}>
      Export <UploadSimpleIcon className="size-5" />
    </Button>
  );
}
