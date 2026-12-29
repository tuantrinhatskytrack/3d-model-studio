import { DownloadSimpleIcon, PaperPlaneTiltIcon, SpinnerGapIcon } from '@phosphor-icons/react'
import {
  Menu,
  MenuCheckboxItem,
  MenuCheckboxItemIndicator,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuPortal,
  MenuPositioner,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuTrigger,
} from 'skytrack-ui/menu'
import { SplitButton, SplitButtonAction, SplitButtonTrigger } from 'skytrack-ui/split-button'
import type { ExportFormat } from '../core/types.ts'

const FORMAT_LABELS: Record<ExportFormat, string> = {
  glb: 'GLB (Default)',
  blender: 'Blender (.blend)',
  svg: 'SVG (Vector)',
  png: 'PNG (Transparent)',
}

const ACTION_LABELS: Record<ExportFormat, string> = {
  glb: 'Export .GLB',
  blender: 'Export .BLEND',
  svg: 'Export SVG',
  png: 'Export PNG',
}

const FORMATS = Object.keys(FORMAT_LABELS) as ExportFormat[]

interface ExportControlProps {
  format: ExportFormat
  onFormatChange: (format: ExportFormat) => void
  onExport: () => void
  exporting: boolean
  bakeEdgeLines: boolean
  onBakeEdgeLinesChange: (checked: boolean) => void
  exportExplodedPose: boolean
  onExportExplodedPoseChange: (checked: boolean) => void
  onOpenPublishPipeline: () => void
}

/** Primary export action plus the format and glTF export options in one menu. */
export function ExportControl({
  format,
  onFormatChange,
  onExport,
  exporting,
  bakeEdgeLines,
  onBakeEdgeLinesChange,
  exportExplodedPose,
  onExportExplodedPoseChange,
  onOpenPublishPipeline,
}: ExportControlProps) {
  return (
    <SplitButton variant="default" size="sm">
      <SplitButtonAction onClick={onExport} disabled={exporting}>
        {exporting ? (
          <SpinnerGapIcon aria-hidden="true" className="animate-spin" />
        ) : (
          <DownloadSimpleIcon aria-hidden="true" />
        )}
        {exporting ? 'Exporting…' : ACTION_LABELS[format]}
      </SplitButtonAction>
      <Menu>
        <MenuTrigger render={<SplitButtonTrigger aria-label="Export format and options" />} />
        <MenuPortal>
          <MenuPositioner side="bottom" align="end" sideOffset={4}>
            <MenuPopup>
              <MenuGroup>
                <MenuGroupLabel>Format</MenuGroupLabel>
                <MenuRadioGroup
                  value={format}
                  onValueChange={(next) => {
                    if (typeof next === 'string') onFormatChange(next as ExportFormat)
                  }}
                >
                  {FORMATS.map((option) => (
                    <MenuRadioItem key={option} value={option} inset>
                      <MenuRadioItemIndicator />
                      {FORMAT_LABELS[option]}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuGroup>
              <MenuSeparator />
              <MenuGroup>
                <MenuGroupLabel>glTF export options</MenuGroupLabel>
                <MenuCheckboxItem checked={bakeEdgeLines} onCheckedChange={onBakeEdgeLinesChange} inset>
                  <MenuCheckboxItemIndicator />
                  Bake 1px Edge Lines
                </MenuCheckboxItem>
                <MenuCheckboxItem
                  checked={exportExplodedPose}
                  onCheckedChange={onExportExplodedPoseChange}
                  inset
                >
                  <MenuCheckboxItemIndicator />
                  Export Current Exploded Pose
                </MenuCheckboxItem>
              </MenuGroup>
              <MenuSeparator />
              <MenuGroup>
                <MenuGroupLabel>Workspace Pipeline</MenuGroupLabel>
                <MenuItem onClick={onOpenPublishPipeline}>
                  <PaperPlaneTiltIcon aria-hidden="true" />
                  Export SVG &amp; Send to Agent…
                </MenuItem>
              </MenuGroup>
            </MenuPopup>
          </MenuPositioner>
        </MenuPortal>
      </Menu>
    </SplitButton>
  )
}
