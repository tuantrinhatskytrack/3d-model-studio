import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PanelImperativeHandle } from 'react-resizable-panels'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from 'skytrack-ui/resizable'
import { ToastProvider, useToastManager } from 'skytrack-ui/toast'
import { MATERIAL_PRESET_DEFAULTS } from './core/materials.ts'
import { fetchActiveCyclesJobs } from './core/cycles-client.ts'
import type {
  CameraAngles,
  CameraPreset,
  CameraProjectionMode,
  ExportFormat,
  ExportRequest,
  MaterialPresetId,
  MaterialSlotOverride,
  ObjectDefinition,
  StudioRenderMode,
} from './core/types.ts'
import { OBJECT_REGISTRY } from './objects/registry.ts'
import type { StudioViewerProps } from './core/StudioViewer.tsx'
import type { CameraAnglePreset } from './ui/CameraPresetControl.tsx'
import { InspectorPanel, type SidebarTab } from './ui/InspectorPanel.tsx'
import { ModelSidebar } from './ui/ModelSidebar.tsx'
import { PublishSvgDialog } from './ui/PublishSvgDialog.tsx'
import { StudioHeader } from './ui/StudioHeader.tsx'
import { Toaster } from './ui/Toaster.tsx'
import { ViewportPane } from './ui/ViewportPane.tsx'

const STORAGE_PREFIX = 'threejs-glb-studio:v1:'

interface PersistedObjectState {
  params: Record<string, number | boolean | string>
  slotOverrides: Record<string, MaterialSlotOverride>
}

function buildDefaultParams(def: ObjectDefinition): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {}
  for (const p of def.params ?? []) {
    out[p.id] = p.defaultValue
  }
  return out
}

function loadObjectState(def: ObjectDefinition): PersistedObjectState {
  const defaults: PersistedObjectState = {
    params: buildDefaultParams(def),
    slotOverrides: {},
  }
  try {
    const raw = sessionStorage.getItem(STORAGE_PREFIX + def.id)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Partial<PersistedObjectState>
    return {
      params: { ...defaults.params, ...(parsed.params ?? {}) },
      slotOverrides: parsed.slotOverrides ?? {},
    }
  } catch {
    return defaults
  }
}

function saveObjectState(objectId: string, state: PersistedObjectState): void {
  try {
    sessionStorage.setItem(STORAGE_PREFIX + objectId, JSON.stringify(state))
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}

export function App() {
  return (
    <ToastProvider>
      <StudioApp />
      <Toaster />
    </ToastProvider>
  )
}

function StudioApp() {
  const toast = useToastManager()
  const [selectedId, setSelectedId] = useState<string>(() => OBJECT_REGISTRY[0]?.id ?? '')
  const selectedIdRef = useRef(selectedId)
  selectedIdRef.current = selectedId
  const activeDef = useMemo(
    () => OBJECT_REGISTRY.find(d => d.id === selectedId) ?? OBJECT_REGISTRY[0],
    [selectedId]
  )

  const [objState, setObjState] = useState<PersistedObjectState>(() => loadObjectState(activeDef))
  const [renderMode, setRenderMode] = useState<StudioRenderMode>('pbr')
  const [projectionMode, setProjectionMode] = useState<CameraProjectionMode>('perspective')
  const [darkMode, setDarkMode] = useState(() => document.documentElement.classList.contains('dark'))
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('iso')
  const [cameraResetNonce, setCameraResetNonce] = useState<number>(0)
  const [cameraAngle, setCameraAngle] = useState<CameraAngles>(() => ({
    horizontalDeg: activeDef.defaultView?.azimuthDeg ?? 42,
    verticalDeg: activeDef.defaultView?.elevationDeg ?? 32,
  }))
  const [cameraAngleNonce, setCameraAngleNonce] = useState<number>(0)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
  }, [darkMode])

  const isoAnglePresets = useMemo<CameraAnglePreset[]>(
    () => [
      {
        id: 'hero-default',
        label: 'Studio Hero Iso',
        horizontalDeg: activeDef.defaultView?.azimuthDeg ?? 42,
        verticalDeg: activeDef.defaultView?.elevationDeg ?? 32,
        isDefault: true,
        section: 'isometric',
      },
      {
        id: 'true-iso-fr',
        label: 'True Iso · Front Right',
        horizontalDeg: 45,
        verticalDeg: 35.3,
        section: 'isometric',
      },
      {
        id: 'true-iso-fl',
        label: 'True Iso · Front Left',
        horizontalDeg: -45,
        verticalDeg: 35.3,
        section: 'isometric',
      },
      {
        id: 'true-iso-rr',
        label: 'True Iso · Rear Right',
        horizontalDeg: 135,
        verticalDeg: 35.3,
        section: 'isometric',
      },
      {
        id: 'true-iso-rl',
        label: 'True Iso · Rear Left',
        horizontalDeg: -135,
        verticalDeg: 35.3,
        section: 'isometric',
      },
      {
        id: 'low-hero',
        label: '3/4 Low Hero',
        horizontalDeg: 28,
        verticalDeg: 8,
        section: 'other',
      },
      {
        id: 'high-overview',
        label: '3/4 High Overview',
        horizontalDeg: 38,
        verticalDeg: 48,
        section: 'other',
      },
      {
        id: 'back',
        label: 'Back View',
        horizontalDeg: 180,
        verticalDeg: 10,
        section: 'other',
      },
      {
        id: 'bottom',
        label: 'Bottom / Underside',
        horizontalDeg: 0,
        verticalDeg: -65,
        section: 'other',
      },
    ],
    [activeDef]
  )

  const [explodePercent, setExplodePercent] = useState<number>(0)
  const [edgeDetailPercent, setEdgeDetailPercent] = useState<number>(50)
  const [creasesPercent, setCreasesPercent] = useState<number>(50)
  const [textureDetailsVisible, setTextureDetailsVisible] = useState<boolean>(true)
  const [textureBgVisible, setTextureBgVisible] = useState<boolean>(true)
  const [textureBgOpacityPercent, setTextureBgOpacityPercent] = useState<number>(100)
  const [dashedGuidesVisible, setDashedGuidesVisible] = useState<boolean>(true)
  const [calloutsVisible, setCalloutsVisible] = useState<boolean>(false)
  const [exportFormat, setExportFormat] = useState<ExportFormat>('glb')
  const [bakeEdgeLines, setBakeEdgeLines] = useState<boolean>(false)
  const [exportExplodedPose, setExportExplodedPose] = useState<boolean>(true)

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true)
  const sidebarPanelRef = useRef<PanelImperativeHandle | null>(null)
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true)
  const inspectorPanelRef = useRef<PanelImperativeHandle | null>(null)
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('materials')
  const [hoveredPartId, setHoveredPartId] = useState<string | null>(null)
  const [exporting, setExporting] = useState<boolean>(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [publishDialogOpen, setPublishDialogOpen] = useState<boolean>(false)

  const handleSelectObject = useCallback((objectId: string) => {
    if (objectId === selectedIdRef.current) return
    const nextDef = OBJECT_REGISTRY.find(def => def.id === objectId)
    if (!nextDef) return
    setObjState(loadObjectState(nextDef))
    setSelectedId(objectId)
  }, [])
  const [cyclesOpen, setCyclesOpen] = useState<boolean>(false)
  const [runningCyclesLabel, setRunningCyclesLabel] = useState<string | null>(null)
  const autoOpenedActiveRef = useRef<boolean>(false)

  // On page load / reload, check if a Cycles render is still running in the background
  useEffect(() => {
    let cancelled = false
    const checkActive = async () => {
      try {
        const jobs = await fetchActiveCyclesJobs()
        if (cancelled) return
        const job = jobs[0]
        if (!job) {
          setRunningCyclesLabel(null)
          return
        }
        const total = Math.max(1, job.totalFrames)
        const sec = Math.max(0, job.elapsedMs / 1000)
        const elapsedText =
          sec < 60 ? `${sec.toFixed(0)}s` : `${Math.floor(sec / 60)}m${String(Math.round(sec % 60)).padStart(2, '0')}s`
        setRunningCyclesLabel(total > 1 ? `${job.completedFrames}/${total}` : elapsedText)

        if (!autoOpenedActiveRef.current) {
          autoOpenedActiveRef.current = true
          if (job.objectId && OBJECT_REGISTRY.some(d => d.id === job.objectId)) {
            handleSelectObject(job.objectId)
          }
          setCyclesOpen(true)
        }
      } catch {
        // Ignore probe failures
      }
    }
    void checkActive()
    const timer = window.setInterval(() => {
      if (!cyclesOpen) void checkActive()
    }, 3000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [cyclesOpen, handleSelectObject])

  const [partSummaries, setPartSummaries] = useState<Array<{ id: string; label: string }>>([])
  const [visibleParts, setVisibleParts] = useState<Record<string, boolean>>({})

  // Reload persisted overrides when switching active object
  useEffect(() => {
    setVisibleParts({})
    setExplodePercent(0)
  }, [activeDef.id])

  // Persist overrides & params across Vite HMR edits
  useEffect(() => {
    saveObjectState(activeDef.id, objState)
  }, [activeDef.id, objState])

  const exporterRef = useRef<((req: ExportRequest) => Promise<void>) | null>(null)

  const handleSelectRenderMode = (mode: StudioRenderMode) => {
    setRenderMode(mode)
    if (mode !== 'pbr' && sidebarTab === 'materials') {
      setSidebarTab('geometry')
    }
    if (mode === 'blueprint' && !calloutsVisible && explodePercent > 0) {
      setCalloutsVisible(true)
    }
  }

  const updateSlotOverride = (slotId: string, patch: MaterialSlotOverride) => {
    setObjState(prev => {
      const current = prev.slotOverrides[slotId] ?? {}
      const nextPatch: MaterialSlotOverride = { ...current, ...patch }
      if (patch.preset && patch.preset !== current.preset) {
        const pDef = MATERIAL_PRESET_DEFAULTS[patch.preset]
        nextPatch.metalness = pDef.metalness
        nextPatch.roughness = pDef.roughness
      }
      return {
        ...prev,
        slotOverrides: {
          ...prev.slotOverrides,
          [slotId]: nextPatch,
        },
      }
    })
  }

  const updateParam = (paramId: string, value: number | boolean | string) => {
    setObjState(prev => ({
      ...prev,
      params: {
        ...prev.params,
        [paramId]: value,
      },
    }))
  }

  const handleResetDefaults = () => {
    const fresh: PersistedObjectState = {
      params: buildDefaultParams(activeDef),
      slotOverrides: {},
    }
    setObjState(fresh)
    saveObjectState(activeDef.id, fresh)
    setExplodePercent(0)
    setEdgeDetailPercent(50)
    setCreasesPercent(50)
    setDashedGuidesVisible(true)
    setCalloutsVisible(false)
    setVisibleParts(prev => Object.fromEntries(Object.keys(prev).map(k => [k, true])))
    setRenderMode('pbr')
    setProjectionMode('perspective')
    setCameraPreset('iso')
    setCameraAngle({
      horizontalDeg: activeDef.defaultView?.azimuthDeg ?? 42,
      verticalDeg: activeDef.defaultView?.elevationDeg ?? 32,
    })
    setCameraAngleNonce(n => n + 1)
    setCameraResetNonce(n => n + 1)
    setSidebarTab('materials')
  }

  const handleCopyOverridesJson = async () => {
    const payload = JSON.stringify(
      {
        objectId: activeDef.id,
        params: objState.params,
        slotOverrides: objState.slotOverrides,
      },
      null,
      2
    )
    try {
      await navigator.clipboard.writeText(payload)
      toast.add({
        title: 'Overrides copied',
        description: `${activeDef.name} parameters and material overrides are on the clipboard.`,
        type: 'success',
      })
    } catch {
      toast.add({
        title: 'Copy failed',
        description: 'The clipboard is unavailable in this context.',
        type: 'error',
      })
    }
  }

  const handleExport = async () => {
    if (!exporterRef.current) return
    setExporting(true)
    setExportError(null)
    try {
      await exporterRef.current({
        format: exportFormat,
        bakeEdgeLines,
        exportExplodedPose,
      })
      toast.add({
        title: 'Export complete',
        description: `${activeDef.name} exported as ${exportFormat.toUpperCase()}.`,
        type: 'success',
      })
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Export failed.')
    } finally {
      setExporting(false)
    }
  }

  const updateCameraAngleInput = (patch: Partial<CameraAngles>) => {
    setCameraAngle(prev => ({
      horizontalDeg:
        patch.horizontalDeg !== undefined
          ? Math.max(-180, Math.min(180, patch.horizontalDeg))
          : prev.horizontalDeg,
      verticalDeg:
        patch.verticalDeg !== undefined
          ? Math.max(-85, Math.min(89, patch.verticalDeg))
          : prev.verticalDeg,
    }))
    setCameraAngleNonce(n => n + 1)
  }

  const handleCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset)
    setCameraResetNonce(n => n + 1)
  }

  const handleCameraIsoAngle = (preset: CameraAnglePreset) => {
    setCameraPreset('iso')
    if (preset.isDefault) {
      setCameraResetNonce(n => n + 1)
    } else {
      updateCameraAngleInput({
        horizontalDeg: preset.horizontalDeg,
        verticalDeg: preset.verticalDeg,
      })
    }
  }

  const hoveredLabel = useMemo(
    () => partSummaries.find(p => p.id === hoveredPartId)?.label ?? null,
    [hoveredPartId, partSummaries]
  )

  const viewerProps: StudioViewerProps = {
    definition: activeDef,
    paramValues: objState.params,
    slotOverrides: objState.slotOverrides,
    renderMode,
    projectionMode,
    cameraPreset,
    cameraResetNonce,
    cameraAngle,
    cameraAngleNonce,
    onCameraAngleChange: setCameraAngle,
    explodePercent,
    edgeDetailPercent,
    creasesPercent,
    textureDetailsVisible,
    textureBgVisible,
    textureBgOpacityPercent,
    dashedGuidesVisible,
    calloutsVisible,
    visibleParts,
    onHoverPart: setHoveredPartId,
    onPartsReady: parts => {
      setPartSummaries(parts)
      setVisibleParts(prev => {
        const next: Record<string, boolean> = {}
        for (const p of parts) {
          next[p.id] = prev[p.id] !== undefined ? prev[p.id] : true
        }
        return next
      })
    },
    onExportReady: fn => {
      exporterRef.current = fn
    },
  }

  const handleToggleSidebar = useCallback(() => {
    const panel = sidebarPanelRef.current
    if (!panel) return
    if (panel.isCollapsed()) {
      panel.expand()
    } else {
      panel.collapse()
    }
  }, [])

  const handleToggleInspector = useCallback(() => {
    const panel = inspectorPanelRef.current
    if (!panel) return
    if (panel.isCollapsed()) {
      panel.expand()
    } else {
      panel.collapse()
    }
  }, [])

  useEffect(() => {
    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey
      ) {
        return
      }

      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest('input, textarea, select, [role="textbox"], [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]'))
      ) {
        return
      }

      const isBackslashKey = event.code === 'Backslash' || event.key === '\\' || event.key === '|'
      if (!isBackslashKey) return

      event.preventDefault()
      if (event.shiftKey) {
        handleToggleInspector()
      } else {
        handleToggleSidebar()
      }
    }

    window.addEventListener('keydown', handleWindowKeyDown)
    return () => window.removeEventListener('keydown', handleWindowKeyDown)
  }, [handleToggleInspector, handleToggleSidebar])

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      <StudioHeader
        activeObject={activeDef}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={handleToggleSidebar}
        inspectorOpen={inspectorOpen}
        onToggleInspector={handleToggleInspector}
        renderMode={renderMode}
        onRenderModeChange={handleSelectRenderMode}
        projectionMode={projectionMode}
        onProjectionModeChange={setProjectionMode}
        isoPresets={isoAnglePresets}
        onCameraPreset={handleCameraPreset}
        onCameraIsoAngle={handleCameraIsoAngle}
        darkMode={darkMode}
        onDarkModeChange={setDarkMode}
        exportFormat={exportFormat}
        onExportFormatChange={setExportFormat}
        onExport={handleExport}
        exporting={exporting}
        bakeEdgeLines={bakeEdgeLines}
        onBakeEdgeLinesChange={setBakeEdgeLines}
        exportExplodedPose={exportExplodedPose}
        onExportExplodedPoseChange={setExportExplodedPose}
        onOpenPublishPipeline={() => setPublishDialogOpen(true)}
        cyclesOpen={cyclesOpen}
        onToggleCycles={() => setCyclesOpen(prev => !prev)}
        runningCyclesLabel={runningCyclesLabel}
      />

      <PublishSvgDialog
        open={publishDialogOpen}
        onOpenChange={setPublishDialogOpen}
        definition={activeDef}
        paramValues={objState.params}
        visibleParts={visibleParts}
        partCount={partSummaries.length}
        explodePercent={explodePercent}
        renderMode={renderMode}
        projectionMode={projectionMode}
        cameraAngle={cameraAngle}
        edgeDetailPercent={edgeDetailPercent}
        creasesPercent={creasesPercent}
        dashedGuidesVisible={dashedGuidesVisible}
      />

      <main className="min-h-0 flex-1">
        <ResizablePanelGroup orientation="horizontal" className="h-full">
          <ResizablePanel
            id="model-library"
            panelRef={sidebarPanelRef}
            defaultSize="328px"
            minSize="240px"
            maxSize="540px"
            collapsible
            collapsedSize={0}
            groupResizeBehavior="preserve-pixel-size"
            onResize={(panelSize) => {
              setSidebarOpen(panelSize.inPixels > 1)
            }}
            className="min-w-0"
          >
            <ModelSidebar
              objects={OBJECT_REGISTRY}
              selectedId={activeDef.id}
              onSelectObject={handleSelectObject}
            />
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel id="viewport" defaultSize="54%" minSize="32%" className="min-w-0">
            <ViewportPane
              viewerProps={viewerProps}
              hoveredLabel={hoveredLabel}
              exportError={exportError}
              onDismissExportError={() => setExportError(null)}
              cyclesOpen={cyclesOpen}
              onCloseCycles={() => setCyclesOpen(false)}
              onCyclesRunningChange={setRunningCyclesLabel}
            />
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel
            id="inspector"
            panelRef={inspectorPanelRef}
            defaultSize="24%"
            minSize="300px"
            maxSize="560px"
            collapsible
            collapsedSize={0}
            onResize={panelSize => setInspectorOpen(panelSize.inPixels > 1)}
            className="min-w-0"
          >
            <InspectorPanel
              definition={activeDef}
              renderMode={renderMode}
              sidebarTab={sidebarTab}
              onSidebarTabChange={setSidebarTab}
              explodePercent={explodePercent}
              onExplodePercentChange={setExplodePercent}
              edgeDetailPercent={edgeDetailPercent}
              onEdgeDetailPercentChange={setEdgeDetailPercent}
              creasesPercent={creasesPercent}
              onCreasesPercentChange={setCreasesPercent}
              textureDetailsVisible={textureDetailsVisible}
              onTextureDetailsVisibleChange={setTextureDetailsVisible}
              textureBgVisible={textureBgVisible}
              onTextureBgVisibleChange={setTextureBgVisible}
              textureBgOpacityPercent={textureBgOpacityPercent}
              onTextureBgOpacityPercentChange={setTextureBgOpacityPercent}
              dashedGuidesVisible={dashedGuidesVisible}
              onDashedGuidesVisibleChange={setDashedGuidesVisible}
              calloutsVisible={calloutsVisible}
              onCalloutsVisibleChange={setCalloutsVisible}
              cameraAngle={cameraAngle}
              onCameraAngleChange={updateCameraAngleInput}
              onResetDefaults={handleResetDefaults}
              slotOverrides={objState.slotOverrides}
              onSlotOverride={updateSlotOverride}
              onCopyOverridesJson={handleCopyOverridesJson}
              paramValues={objState.params}
              onParamChange={updateParam}
              parts={partSummaries}
              visibleParts={visibleParts}
              onVisiblePartsChange={setVisibleParts}
            />
          </ResizablePanel>
        </ResizablePanelGroup>
      </main>
    </div>
  )
}
