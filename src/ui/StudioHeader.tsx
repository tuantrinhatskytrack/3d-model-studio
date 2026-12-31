import { ApertureIcon, MoonIcon, SidebarSimpleIcon, SunIcon } from '@phosphor-icons/react'
import { Badge } from 'skytrack-ui/badge'
import { Button } from 'skytrack-ui/button'
import { Toggle } from 'skytrack-ui/toggle'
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
  activeObject: ObjectDefinition
  sidebarOpen: boolean
  onToggleSidebar: () => void
  inspectorOpen: boolean
  onToggleInspector: () => void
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
  activeObject,
  sidebarOpen,
  onToggleSidebar,
  inspectorOpen,
  onToggleInspector,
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
  return (
    <header className="flex w-full min-w-0 flex-nowrap items-center justify-between gap-3 overflow-x-auto border-b border-border bg-card px-4 py-2">
      <div className="flex min-w-0 shrink items-center gap-3">
        <Toggle
          aria-label={sidebarOpen ? 'Hide model library' : 'Show model library'}
          title={`${sidebarOpen ? 'Hide model library' : 'Show model library'} (\\)`}
          aria-keyshortcuts={'\\'}
          pressed={sidebarOpen}
          onPressedChange={onToggleSidebar}
          variant="outline"
          size="icon-sm"
          className="shrink-0"
        >
          <SidebarSimpleIcon aria-hidden="true" />
        </Toggle>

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

        <div className="hidden h-5 w-px shrink-0 bg-border lg:block" aria-hidden="true" />

        <div className="hidden min-w-0 items-center gap-2 lg:flex">
          <span
            className="max-w-52 truncate text-xs font-medium text-foreground xl:max-w-72"
            title={activeObject.name}
          >
            {activeObject.name}
          </span>
          <Badge
            count={activeObject.category}
            status="outline"
            size="sm"
            className="hidden shrink-0 xl:inline-flex"
          />
        </div>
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
          <Toggle
            aria-label={inspectorOpen ? 'Hide right inspector' : 'Show right inspector'}
            title={`${inspectorOpen ? 'Hide right inspector' : 'Show right inspector'} (Shift+\\)`}
            aria-keyshortcuts={'Shift+\\'}
            pressed={inspectorOpen}
            onPressedChange={onToggleInspector}
            variant="outline"
            size="icon-sm"
            className="shrink-0"
          >
            <SidebarSimpleIcon aria-hidden="true" className="scale-x-[-1]" />
          </Toggle>
        </ToolbarGroup>
      </Toolbar>
    </header>
  )
}
