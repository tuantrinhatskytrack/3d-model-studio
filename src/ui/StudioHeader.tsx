import { ApertureIcon, MoonIcon, SunIcon } from '@phosphor-icons/react'
import { Button } from 'skytrack-ui/button'
import { Toggle } from 'skytrack-ui/toggle'
import {
  Select,
  SelectIcon,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectList,
  SelectPopup,
  SelectPortal,
  SelectPositioner,
  SelectTrigger,
  SelectValue,
} from 'skytrack-ui/select'
import { Tabs, TabsList, TabsTab } from 'skytrack-ui/tabs'
import { Toolbar, ToolbarGroup } from 'skytrack-ui/toolbar'
import type {
  CameraPreset,
  CameraProjectionMode,
  ExportFormat,
  ObjectDefinition,
  StudioRenderMode,
} from '../core/types.ts'
import { CameraPresetControl, type CameraAnglePreset } from './CameraPresetControl.tsx'
import { ExportControl } from './ExportControl.tsx'

const RENDER_MODES: Array<{ value: StudioRenderMode; label: string }> = [
  { value: 'pbr', label: 'PBR Studio' },
  { value: 'outline', label: 'Outline' },
  { value: 'blueprint', label: 'Blueprint' },
]

const PROJECTION_MODES: Array<{ value: CameraProjectionMode; label: string }> = [
  { value: 'perspective', label: 'Persp' },
  { value: 'orthographic', label: 'Ortho' },
]

interface StudioHeaderProps {
  objects: ObjectDefinition[]
  selectedId: string
  onSelectObject: (id: string) => void
  renderMode: StudioRenderMode
  onRenderModeChange: (mode: StudioRenderMode) => void
  projectionMode: CameraProjectionMode
  onProjectionModeChange: (mode: CameraProjectionMode) => void
  isoPresets: CameraAnglePreset[]
  onCameraPreset: (preset: CameraPreset) => void
  onCameraIsoAngle: (preset: CameraAnglePreset) => void
  darkMode: boolean
  onDarkModeChange: (enabled: boolean) => void
  exportFormat: ExportFormat
  onExportFormatChange: (format: ExportFormat) => void
  onExport: () => void
  exporting: boolean
  bakeEdgeLines: boolean
  onBakeEdgeLinesChange: (checked: boolean) => void
  exportExplodedPose: boolean
  onExportExplodedPoseChange: (checked: boolean) => void
  onOpenPublishPipeline: () => void
  cyclesOpen: boolean
  onToggleCycles: () => void
  runningCyclesLabel?: string | null
}

export function StudioHeader({
  objects,
  selectedId,
  onSelectObject,
  renderMode,
  onRenderModeChange,
  projectionMode,
  onProjectionModeChange,
  isoPresets,
  onCameraPreset,
  onCameraIsoAngle,
  darkMode,
  onDarkModeChange,
  exportFormat,
  onExportFormatChange,
  onExport,
  exporting,
  bakeEdgeLines,
  onBakeEdgeLinesChange,
  exportExplodedPose,
  onExportExplodedPoseChange,
  onOpenPublishPipeline,
  cyclesOpen,
  onToggleCycles,
  runningCyclesLabel,
}: StudioHeaderProps) {
  const objectItems = objects.map((object) => ({
    value: object.id,
    label: `${object.name} (${object.category})`,
  }))

  return (
    <header className="flex w-full min-w-0 flex-nowrap items-center justify-between gap-3 overflow-x-auto border-b border-border bg-card px-4 py-2">
      <div className="flex shrink-0 items-center gap-3">
        <div
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-md bg-foreground text-xs font-semibold tracking-wide text-background"
        >
          3D
        </div>
        <div className="shrink-0">
          <h1 className="m-0 whitespace-nowrap text-sm font-semibold leading-tight text-foreground">3D Object Studio</h1>
          <p className="m-0 hidden whitespace-nowrap text-xs text-muted-foreground 2xl:block">Procedural Three.js &amp; glTF 2.0 Configurator</p>
        </div>

        <Select<string>
          items={objectItems}
          value={selectedId}
          onValueChange={(next) => {
            if (typeof next === 'string') onSelectObject(next)
          }}
        >
          <SelectTrigger aria-label="Select 3D object" size="sm" className="w-40 2xl:w-[240px]">
            <SelectValue />
            <SelectIcon />
          </SelectTrigger>
          <SelectPortal>
            <SelectPositioner side="bottom" align="start" sideOffset={4} alignItemWithTrigger={false}>
              <SelectPopup>
                <SelectList>
                  {objectItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      <SelectItemIndicator />
                      <SelectItemText>{item.label}</SelectItemText>
                    </SelectItem>
                  ))}
                </SelectList>
              </SelectPopup>
            </SelectPositioner>
          </SelectPortal>
        </Select>
      </div>

      <Toolbar
        aria-label="Studio controls"
        className="shrink-0 border-0 bg-transparent p-0"
      >
        <ToolbarGroup className="flex-nowrap justify-end gap-1">
          <Tabs
            value={renderMode}
            onValueChange={(value) => {
              if (value) onRenderModeChange(value as StudioRenderMode)
            }}
          >
            <TabsList variant="filled" size="sm" aria-label="Render mode">
              {RENDER_MODES.map((mode) => (
                <TabsTab key={mode.value} value={mode.value}>
                  {mode.label}
                </TabsTab>
              ))}
            </TabsList>
          </Tabs>

          <Tabs
            value={projectionMode}
            onValueChange={(value) => {
              if (value) onProjectionModeChange(value as CameraProjectionMode)
            }}
          >
            <TabsList variant="filled" size="sm" aria-label="Camera projection">
              {PROJECTION_MODES.map((mode) => (
                <TabsTab key={mode.value} value={mode.value}>
                  {mode.label}
                </TabsTab>
              ))}
            </TabsList>
          </Tabs>

          <CameraPresetControl
            isoPresets={isoPresets}
            onPreset={onCameraPreset}
            onIsoAngle={onCameraIsoAngle}
          />

          <Button
            variant={cyclesOpen ? 'default' : 'outline'}
            size="sm"
            onClick={onToggleCycles}
            aria-pressed={cyclesOpen}
            title={
              runningCyclesLabel
                ? `Active Cycles render: ${runningCyclesLabel}`
                : 'Render active pose with Blender Cycles'
            }
            className="gap-1.5"
          >
            {runningCyclesLabel ? (
              <span
                aria-hidden="true"
                className={`size-2 shrink-0 rounded-full animate-pulse ${
                  cyclesOpen ? 'bg-primary-foreground' : 'bg-primary'
                }`}
              />
            ) : (
              <ApertureIcon aria-hidden="true" className="size-3.5" />
            )}
            <span>Cycles</span>
            {runningCyclesLabel ? (
              <span className="font-mono text-[11px] tabular-nums opacity-90">
                {runningCyclesLabel}
              </span>
            ) : null}
          </Button>

          <ExportControl
            format={exportFormat}
            onFormatChange={onExportFormatChange}
            onExport={onExport}
            exporting={exporting}
            bakeEdgeLines={bakeEdgeLines}
            onBakeEdgeLinesChange={onBakeEdgeLinesChange}
            exportExplodedPose={exportExplodedPose}
            onExportExplodedPoseChange={onExportExplodedPoseChange}
            onOpenPublishPipeline={onOpenPublishPipeline}
          />

          <Toggle
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            pressed={darkMode}
            onPressedChange={onDarkModeChange}
            variant="outline"
            size="icon-sm"
          >
            {darkMode ? <SunIcon aria-hidden="true" /> : <MoonIcon aria-hidden="true" />}
          </Toggle>
        </ToolbarGroup>
      </Toolbar>
    </header>
  )
}
