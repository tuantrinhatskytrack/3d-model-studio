import { WarningCircleIcon, XIcon } from '@phosphor-icons/react'
import { Alert, AlertAction, AlertDescription, AlertTitle } from 'skytrack-ui/alert'
import { Badge } from 'skytrack-ui/badge'
import { Button } from 'skytrack-ui/button'
import { StudioViewer, type StudioViewerProps } from '../core/StudioViewer.tsx'

interface ViewportPaneProps {
  viewerProps: StudioViewerProps
  hoveredLabel: string | null
  exportError: string | null
  onDismissExportError: () => void
}

/** 3D viewport with its hover readout and export error overlay. */
export function ViewportPane({ viewerProps, hoveredLabel, exportError, onDismissExportError }: ViewportPaneProps) {
  return (
    <div className="relative h-full w-full overflow-hidden">
      <StudioViewer {...viewerProps} />

      {hoveredLabel ? (
        <div className="pointer-events-none absolute left-4 top-4 z-10">
          <Badge
            count={`Part: ${hoveredLabel}`}
            status="secondary"
            size="sm"
            className="normal-case shadow-sm"
          />
        </div>
      ) : null}

      {exportError ? (
        <div className="absolute right-4 top-4 z-20 w-full max-w-md">
          <Alert variant="destructive" className="p-3 shadow-md">
            <WarningCircleIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            <div className="grid min-w-0 gap-1">
              <AlertTitle>Export failed</AlertTitle>
              <AlertDescription className="break-words">{exportError}</AlertDescription>
            </div>
            <AlertAction>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Dismiss export error"
                onClick={onDismissExportError}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </AlertAction>
          </Alert>
        </div>
      ) : null}
    </div>
  )
}
