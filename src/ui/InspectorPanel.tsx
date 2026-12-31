import type { ReactNode } from 'react'
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react'
import { Badge } from 'skytrack-ui/badge'
import { Button } from 'skytrack-ui/button'
import { FieldLabel, FieldRoot } from 'skytrack-ui/field'
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaCorner,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from 'skytrack-ui/scroll-area'
import { Separator } from 'skytrack-ui/separator'
import { Switch, SwitchThumb } from 'skytrack-ui/switch'
import { Tabs, TabsList, TabsPanel, TabsTab } from 'skytrack-ui/tabs'
import { computeCreaseThresholdDeg } from '../core/technical-overlays.ts'
import type {
  CameraAngles,
  MaterialSlotOverride,
  ObjectDefinition,
  StudioRenderMode,
} from '../core/types.ts'
import { AngleSlider, LabeledSlider } from './controls.tsx'
import { FinishesTab } from './FinishesTab.tsx'
import { ParametersTab } from './ParametersTab.tsx'
import { PartsTab } from './PartsTab.tsx'

export type SidebarTab = 'materials' | 'geometry' | 'parts'

interface InspectorPanelProps {
  definition: ObjectDefinition
  renderMode: StudioRenderMode
  sidebarTab: SidebarTab
  onSidebarTabChange: (tab: SidebarTab) => void
  explodePercent: number
  onExplodePercentChange: (value: number) => void
  edgeDetailPercent: number
  onEdgeDetailPercentChange: (value: number) => void
  creasesPercent: number
  onCreasesPercentChange: (value: number) => void
  textureDetailsVisible: boolean
  onTextureDetailsVisibleChange: (value: boolean) => void
  textureBgVisible: boolean
  onTextureBgVisibleChange: (value: boolean) => void
  textureBgOpacityPercent: number
  onTextureBgOpacityPercentChange: (value: number) => void
  dashedGuidesVisible: boolean
  onDashedGuidesVisibleChange: (value: boolean) => void
  calloutsVisible: boolean
  onCalloutsVisibleChange: (value: boolean) => void
  cameraAngle: CameraAngles
  onCameraAngleChange: (patch: Partial<CameraAngles>) => void
  onResetDefaults: () => void
  slotOverrides: Record<string, MaterialSlotOverride>
  onSlotOverride: (slotId: string, patch: MaterialSlotOverride) => void
  onCopyOverridesJson: () => void
  paramValues: Record<string, number | boolean | string>
  onParamChange: (paramId: string, value: number | boolean | string) => void
  parts: Array<{ id: string; label: string }>
  visibleParts: Record<string, boolean>
  onVisiblePartsChange: (next: Record<string, boolean>) => void
}

function InspectorScroll({ children }: { children: ReactNode }) {
  return (
    <ScrollArea className="h-full">
      <ScrollAreaViewport className="h-full">
        <ScrollAreaContent className="p-0">
          {children}
        </ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar>
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
      <ScrollAreaCorner />
    </ScrollArea>
  )
}

/** Right-hand inspector: assembly settings, camera angles, and the tabbed editors. */
export function InspectorPanel({
  definition,
  renderMode,
  sidebarTab,
  onSidebarTabChange,
  explodePercent,
  onExplodePercentChange,
  edgeDetailPercent,
  onEdgeDetailPercentChange,
  creasesPercent,
  onCreasesPercentChange,
  textureDetailsVisible,
  onTextureDetailsVisibleChange,
  textureBgVisible,
  onTextureBgVisibleChange,
  textureBgOpacityPercent,
  onTextureBgOpacityPercentChange,
  dashedGuidesVisible,
  onDashedGuidesVisibleChange,
  calloutsVisible,
  onCalloutsVisibleChange,
  cameraAngle,
  onCameraAngleChange,
  onResetDefaults,
  slotOverrides,
  onSlotOverride,
  onCopyOverridesJson,
  paramValues,
  onParamChange,
  parts,
  visibleParts,
  onVisiblePartsChange,
}: InspectorPanelProps) {
  return (
    <aside className="flex h-full min-h-0 flex-col border-l border-border bg-card" aria-label="Studio inspector">
      <div className="flex flex-col gap-4 border-b border-border bg-muted/30 p-3">
        {/* <div className="flex items-center justify-between gap-2">
          <div className="m-0 text-sm font-semibold text-foreground">Assembly</div>
          <Badge count={`${parts.length} parts`} status="outline"/>
        </div> */}

        <LabeledSlider
          label={`Exploded assembly (${parts.length})`}
          value={explodePercent}
          min={0}
          max={100}
          step={1}
          onChange={onExplodePercentChange}
          formatValue={(next) => `${next}%`}
          ariaLabel="Exploded assembly percent"
        />

        {renderMode !== 'pbr' ? (
          <>
            <LabeledSlider
              label="Edge detail"
              value={edgeDetailPercent}
              min={0}
              max={100}
              step={1}
              onChange={onEdgeDetailPercentChange}
              formatValue={(next) => `${next}%`}
              ariaLabel="Edge detail percent"
            />

            <LabeledSlider
              label="Creases"
              value={creasesPercent}
              min={0}
              max={100}
              step={1}
              onChange={onCreasesPercentChange}
              formatValue={(next) =>
                next <= 0 ? 'Off' : `${next}% · ${Math.round(computeCreaseThresholdDeg(next))}°`
              }
              ariaLabel="Creases percent"
            />

            <FieldRoot orientation="horizontal" className="flex-row items-center gap-2">
              <FieldLabel className="flex items-center gap-2 text-sm font-normal text-foreground">
                <Switch
                  checked={textureDetailsVisible}
                  onCheckedChange={onTextureDetailsVisibleChange}
                >
                  <SwitchThumb />
                </Switch>
                Texture details
              </FieldLabel>
            </FieldRoot>

            {textureDetailsVisible && (
              <FieldRoot orientation="horizontal" className="flex-row items-center gap-2">
                <FieldLabel className="flex items-center gap-2 text-sm font-normal text-foreground">
                  <Switch checked={textureBgVisible} onCheckedChange={onTextureBgVisibleChange}>
                    <SwitchThumb />
                  </Switch>
                  Texture background
                </FieldLabel>
              </FieldRoot>
            )}

            {textureDetailsVisible && textureBgVisible && (
              <LabeledSlider
                label="Background opacity"
                value={textureBgOpacityPercent}
                min={0}
                max={100}
                step={1}
                onChange={onTextureBgOpacityPercentChange}
                formatValue={(next) => !textureBgVisible ? 'Off' : `${next}%`}
                ariaLabel="Texture background opacity percent"
              />
            )}
          </>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          <FieldRoot orientation="horizontal" className="flex-row items-center gap-2">
            <FieldLabel className="flex items-center gap-2 text-sm font-normal text-foreground">
              <Switch checked={dashedGuidesVisible} onCheckedChange={onDashedGuidesVisibleChange}>
                <SwitchThumb />
              </Switch>
              Dashed Guides
            </FieldLabel>
          </FieldRoot>
          <FieldRoot orientation="horizontal" className="flex-row items-center gap-2">
            <FieldLabel className="flex items-center gap-2 text-sm font-normal text-foreground">
              <Switch checked={calloutsVisible} onCheckedChange={onCalloutsVisibleChange}>
                <SwitchThumb />
              </Switch>
              Callout Labels
            </FieldLabel>
          </FieldRoot>
        </div>

        <Separator/>

        {/* <div className="flex items-center justify-between gap-4.5">
          <div className="m-0 text-xs font-medium text-foreground">Camera Angle View</div>
          <Badge count="Orbit-synced" size="sm" />
        </div> */}

        <div className="grid grid-cols-1 gap-1.5">
          <AngleSlider
            label="Horizontal angle (°)"
            value={cameraAngle.horizontalDeg}
            min={-180}
            max={180}
            step={0.5}
            onChange={(value) => onCameraAngleChange({ horizontalDeg: value })}
            ariaLabel="Camera horizontal angle"
          />
          <AngleSlider
            label="Vertical angle (°)"
            value={cameraAngle.verticalDeg}
            min={-85}
            max={89}
            step={0.5}
            onChange={(value) => onCameraAngleChange({ verticalDeg: value })}
            ariaLabel="Camera vertical angle"
          />
        </div>

        <Button variant="outline" size="sm" className="w-full" onClick={onResetDefaults}>
          <ArrowCounterClockwiseIcon aria-hidden="true" />
          Reset Defaults
        </Button>
      </div>

      <Tabs
        value={sidebarTab}
        onValueChange={(value) => onSidebarTabChange(value as SidebarTab)}
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <TabsList variant="line" width="full" className="px-2">
          {renderMode === 'pbr' ? <TabsTab value="materials">Finishes</TabsTab> : null}
          <TabsTab value="geometry">Parameters</TabsTab>
          <TabsTab value="parts">Parts ({parts.length})</TabsTab>
        </TabsList>

        {renderMode === 'pbr' ? (
          <TabsPanel value="materials" className="min-h-0 flex-1 bg-(--canvas)">
            <InspectorScroll>
              <FinishesTab
                definition={definition}
                slotOverrides={slotOverrides}
                onSlotOverride={onSlotOverride}
                onCopyOverridesJson={onCopyOverridesJson}
              />
            </InspectorScroll>
          </TabsPanel>
        ) : null}

        <TabsPanel value="geometry" className="min-h-0 flex-1 bg-(--canvas)">
          <InspectorScroll>
            <ParametersTab definition={definition} paramValues={paramValues} onParamChange={onParamChange} />
          </InspectorScroll>
        </TabsPanel>

        <TabsPanel value="parts" className="min-h-0 flex-1">
          <InspectorScroll>
            <PartsTab parts={parts} visibleParts={visibleParts} onVisiblePartsChange={onVisiblePartsChange} />
          </InspectorScroll>
        </TabsPanel>
      </Tabs>
    </aside>
  )
}
