import React, { useEffect, useMemo, useRef, useState } from 'react'
import { MATERIAL_PRESET_DEFAULTS, resolveEffectiveSlot } from './core/materials.ts'
import { StudioViewer } from './core/StudioViewer.tsx'
import { computeEdgeThresholdDeg } from './core/technical-overlays.ts'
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

const STORAGE_PREFIX = 'threejs-glb-studio:v1:'

const PRESET_OPTIONS: Array<{ value: MaterialPresetId; label: string }> = [
  { value: 'brushed-silver', label: 'Brushed Silver (Anisotropic)' },
  { value: 'anodized-aluminum', label: 'Anodized Aluminum' },
  { value: 'chrome', label: 'Polished Chrome' },
  { value: 'brass', label: 'Machined Brass' },
  { value: 'cast-iron', label: 'Cast / Forged Iron' },
  { value: 'raw-steel', label: 'Raw Mill Steel' },
  { value: 'carbon-fiber', label: '2x2 Twill Carbon Fiber' },
  { value: 'matte-polymer', label: 'Matte Polymer (ABS)' },
  { value: 'gloss-polymer', label: 'Gloss Polymer' },
  { value: 'tpu-rubber', label: 'Vulcanized TPU / Rubber' },
  { value: 'coated-glass', label: 'Coated Optical Glass' },
  { value: 'clear-glass', label: 'Clear Transmissive Glass' },
  { value: 'ceramic', label: 'Glazed Ceramic' },
  { value: 'natural-wood', label: 'Natural Timber Grain' },
  { value: 'woven-fabric', label: 'Woven Upholstery Fabric' },
  { value: 'leather', label: 'Pebbled Leather' },
  { value: 'emissive-display', label: 'Backlit Display Surface' },
  { value: 'emissive-led', label: 'Emissive Status LED' },
]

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
  const [selectedId, setSelectedId] = useState<string>(() => OBJECT_REGISTRY[0]?.id ?? '')
  const activeDef = useMemo(
    () => OBJECT_REGISTRY.find(d => d.id === selectedId) ?? OBJECT_REGISTRY[0],
    [selectedId]
  )

  const [objState, setObjState] = useState<PersistedObjectState>(() => loadObjectState(activeDef))
  const [renderMode, setRenderMode] = useState<StudioRenderMode>('pbr')
  const [projectionMode, setProjectionMode] = useState<CameraProjectionMode>('perspective')
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('iso')
  const [cameraResetNonce, setCameraResetNonce] = useState<number>(0)
  const [cameraAngle, setCameraAngle] = useState<CameraAngles>(() => ({
    horizontalDeg: activeDef.defaultView?.azimuthDeg ?? 42,
    verticalDeg: activeDef.defaultView?.elevationDeg ?? 32,
  }))
  const [cameraAngleNonce, setCameraAngleNonce] = useState<number>(0)
  const [isoMenuOpen, setIsoMenuOpen] = useState<boolean>(false)
  const isoMenuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!isoMenuOpen) return
    const handlePointerDown = (e: MouseEvent) => {
      if (isoMenuRef.current && !isoMenuRef.current.contains(e.target as Node)) {
        setIsoMenuOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsoMenuOpen(false)
    }
    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isoMenuOpen])

  const isoAnglePresets = useMemo(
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
  const [dashedGuidesVisible, setDashedGuidesVisible] = useState<boolean>(true)
  const [calloutsVisible, setCalloutsVisible] = useState<boolean>(false)
  const [exportFormat, setExportFormat] = useState<ExportFormat>('glb')
  const [bakeEdgeLines, setBakeEdgeLines] = useState<boolean>(false)
  const [exportExplodedPose, setExportExplodedPose] = useState<boolean>(true)

  const [sidebarTab, setSidebarTab] = useState<'materials' | 'geometry' | 'parts'>('materials')
  const [hoveredPartId, setHoveredPartId] = useState<string | null>(null)
  const [exporting, setExporting] = useState<boolean>(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [copiedNotice, setCopiedNotice] = useState<boolean>(false)

  const [partSummaries, setPartSummaries] = useState<Array<{ id: string; label: string }>>([])
  const [visibleParts, setVisibleParts] = useState<Record<string, boolean>>({})

  // Reload persisted overrides when switching active object
  useEffect(() => {
    setObjState(loadObjectState(activeDef))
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
    setDashedGuidesVisible(true)
    setCalloutsVisible(false)
    setVisibleParts(prev => Object.fromEntries(Object.keys(prev).map(k => [k, true])))
    setCameraPreset('iso')
    setCameraResetNonce(n => n + 1)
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
    await navigator.clipboard.writeText(payload)
    setCopiedNotice(true)
    setTimeout(() => setCopiedNotice(false), 1800)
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

  const hoveredLabel = useMemo(
    () => partSummaries.find(p => p.id === hoveredPartId)?.label ?? null,
    [hoveredPartId, partSummaries]
  )

  return (
    <div style={styles.shell}>
      {/* Header Bar */}
      <header style={styles.header}>
        <div style={styles.brandRow}>
          <div style={styles.brandMark}>3D</div>
          <div>
            <div style={styles.title}>3D Object Studio</div>
            <div style={styles.subtitle}>Procedural Three.js &amp; glTF 2.0 Configurator</div>
          </div>

          <select
            aria-label="Select 3D Object"
            value={activeDef.id}
            onChange={e => setSelectedId(e.target.value)}
            style={styles.objectSelect}
          >
            {OBJECT_REGISTRY.map(obj => (
              <option key={obj.id} value={obj.id}>
                {obj.name} ({obj.category})
              </option>
            ))}
          </select>
        </div>

        <div style={styles.toolbarGroup}>
          {/* 3 Render Modes */}
          <div style={styles.segmentedGroup}>
            {(
              [
                ['pbr', 'PBR Studio'],
                ['outline', 'Technical Outline'],
                ['blueprint', 'Technical Blueprint'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                onClick={() => handleSelectRenderMode(mode)}
                style={renderMode === mode ? styles.segActiveBtn : styles.segBtn}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Projection Toggle */}
          <div style={styles.segmentedGroup}>
            <button
              onClick={() => setProjectionMode('perspective')}
              style={projectionMode === 'perspective' ? styles.segActiveBtn : styles.segBtn}
            >
              Persp
            </button>
            <button
              onClick={() => setProjectionMode('orthographic')}
              style={projectionMode === 'orthographic' ? styles.segActiveBtn : styles.segBtn}
            >
              Ortho
            </button>
          </div>

          {/* Camera Presets with Split Iso Angle Menu */}
          <div style={styles.segmentedGroup}>
            <div ref={isoMenuRef} style={styles.splitWrap}>
              <div style={cameraPreset === 'iso' ? styles.splitActiveShell : styles.splitShell}>
                <button
                  onClick={() => {
                    setCameraPreset('iso')
                    setCameraResetNonce(n => n + 1)
                    setIsoMenuOpen(false)
                  }}
                  style={cameraPreset === 'iso' ? styles.splitMainActiveBtn : styles.splitMainBtn}
                >
                  Iso
                </button>
                <span
                  style={{
                    width: 1,
                    height: 14,
                    backgroundColor: cameraPreset === 'iso' ? '#e2e8f0' : '#cbd5e1',
                    alignSelf: 'center',
                  }}
                />
                <button
                  type="button"
                  aria-label="More camera angle views"
                  aria-expanded={isoMenuOpen}
                  onClick={() => setIsoMenuOpen(o => !o)}
                  style={cameraPreset === 'iso' ? styles.splitArrowActiveBtn : styles.splitArrowBtn}
                >
                  <svg
                    width="10"
                    height="10"
                    viewBox="0 0 10 10"
                    fill="none"
                    aria-hidden="true"
                    style={{
                      display: 'block',
                      transform: isoMenuOpen ? 'rotate(180deg)' : undefined,
                      transition: 'transform 120ms ease',
                    }}
                  >
                    <path
                      d="M2.25 3.75L5 6.5L7.75 3.75"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </div>

              {isoMenuOpen && (
                <div role="menu" aria-label="Isometric and camera angle views" style={styles.isoDropdown}>
                  <div style={styles.isoMenuHeader}>ISOMETRIC PRESETS</div>
                  {isoAnglePresets
                    .filter(p => p.section === 'isometric')
                    .map(p => {
                      const isCurrent =
                        cameraPreset === 'iso' &&
                        Math.abs(cameraAngle.horizontalDeg - p.horizontalDeg) < 0.6 &&
                        Math.abs(cameraAngle.verticalDeg - p.verticalDeg) < 0.6
                      return (
                        <button
                          key={p.id}
                          role="menuitem"
                          onClick={() => {
                            setCameraPreset('iso')
                            if (p.isDefault) {
                              setCameraResetNonce(n => n + 1)
                            } else {
                              updateCameraAngleInput({
                                horizontalDeg: p.horizontalDeg,
                                verticalDeg: p.verticalDeg,
                              })
                            }
                            setIsoMenuOpen(false)
                          }}
                          style={isCurrent ? styles.isoMenuItemActive : styles.isoMenuItem}
                        >
                          <span>{p.label}</span>
                          <span style={styles.isoMenuAngles}>
                            H:{p.horizontalDeg}° V:{p.verticalDeg}°
                          </span>
                        </button>
                      )
                    })}
                  <div style={styles.isoMenuDivider} />
                  <div style={styles.isoMenuHeader}>MORE CAMERA ANGLES</div>
                  {isoAnglePresets
                    .filter(p => p.section === 'other')
                    .map(p => {
                      const isCurrent =
                        cameraPreset === 'iso' &&
                        Math.abs(cameraAngle.horizontalDeg - p.horizontalDeg) < 0.6 &&
                        Math.abs(cameraAngle.verticalDeg - p.verticalDeg) < 0.6
                      return (
                        <button
                          key={p.id}
                          role="menuitem"
                          onClick={() => {
                            setCameraPreset('iso')
                            updateCameraAngleInput({
                              horizontalDeg: p.horizontalDeg,
                              verticalDeg: p.verticalDeg,
                            })
                            setIsoMenuOpen(false)
                          }}
                          style={isCurrent ? styles.isoMenuItemActive : styles.isoMenuItem}
                        >
                          <span>{p.label}</span>
                          <span style={styles.isoMenuAngles}>
                            H:{p.horizontalDeg}° V:{p.verticalDeg}°
                          </span>
                        </button>
                      )
                    })}
                </div>
              )}
            </div>

            {(['front', 'side', 'top'] as const).map(preset => (
              <button
                key={preset}
                onClick={() => {
                  setCameraPreset(preset)
                  setCameraResetNonce(n => n + 1)
                  setIsoMenuOpen(false)
                }}
                style={cameraPreset === preset ? styles.segActiveBtn : styles.segBtn}
              >
                {preset.charAt(0).toUpperCase() + preset.slice(1)}
              </button>
            ))}
          </div>

          <div style={styles.exportGroup}>
            <select
              aria-label="Export format"
              value={exportFormat}
              onChange={e => setExportFormat(e.target.value as ExportFormat)}
              style={styles.exportSelect}
            >
              <option value="glb">GLB (Default)</option>
              <option value="blender">Blender (.blend)</option>
              <option value="svg">SVG (Vector)</option>
              <option value="png">PNG (Transparent)</option>
            </select>
            <button onClick={handleExport} disabled={exporting} style={styles.exportBtn}>
              {exporting
                ? 'Exporting...'
                : exportFormat === 'glb'
                  ? 'Export .GLB'
                  : exportFormat === 'blender'
                    ? 'Export .BLEND'
                    : exportFormat === 'svg'
                      ? 'Export SVG'
                      : 'Export PNG'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div style={styles.body}>
        <div style={styles.viewportWrap}>
          <StudioViewer
            definition={activeDef}
            paramValues={objState.params}
            slotOverrides={objState.slotOverrides}
            renderMode={renderMode}
            projectionMode={projectionMode}
            cameraPreset={cameraPreset}
            cameraResetNonce={cameraResetNonce}
            cameraAngle={cameraAngle}
            cameraAngleNonce={cameraAngleNonce}
            onCameraAngleChange={setCameraAngle}
            explodePercent={explodePercent}
            edgeDetailPercent={edgeDetailPercent}
            dashedGuidesVisible={dashedGuidesVisible}
            calloutsVisible={calloutsVisible}
            visibleParts={visibleParts}
            onHoverPart={setHoveredPartId}
            onPartsReady={parts => {
              setPartSummaries(parts)
              setVisibleParts(prev => {
                const next: Record<string, boolean> = {}
                for (const p of parts) {
                  next[p.id] = prev[p.id] !== undefined ? prev[p.id] : true
                }
                return next
              })
            }}
            onExportReady={fn => {
              exporterRef.current = fn
            }}
          />

          {hoveredLabel && (
            <div style={styles.hoverPill}>
              Part: <strong>{hoveredLabel}</strong>
            </div>
          )}

          {exportError && (
            <div
              role="alert"
              style={{
                position: 'absolute',
                top: 14,
                right: 14,
                maxWidth: 420,
                padding: '8px 12px',
                borderRadius: 6,
                backgroundColor: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#991b1b',
                fontSize: 12,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                boxShadow: '0 2px 8px rgba(15, 23, 42, 0.08)',
              }}
            >
              <span>{exportError}</span>
              <button
                onClick={() => setExportError(null)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: '#991b1b',
                  cursor: 'pointer',
                  fontWeight: 700,
                }}
              >
                ×
              </button>
            </div>
          )}
        </div>

        {/* Inspector Sidebar */}
        <aside style={styles.sidebar}>
          {/* Assembly Explode, Guides & Callouts Card */}
          <div style={styles.topControlsBox}>
            <div style={styles.sliderHeader}>
              <span style={styles.sectionTitle}>Exploded Assembly</span>
              <span style={styles.monoValue}>{explodePercent}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={explodePercent}
              onChange={e => setExplodePercent(Number(e.target.value))}
              style={styles.rangeInput}
            />
            <div style={{ ...styles.sliderHeader, marginTop: 10 }}>
              <span style={styles.sectionTitle}>Edge Detail &amp; Creases</span>
              <span style={styles.monoValue}>
                {edgeDetailPercent}% · {Math.round(computeEdgeThresholdDeg(edgeDetailPercent))}°
              </span>
            </div>
            <input
              type="range"
              aria-label="Edge Detail"
              min={0}
              max={100}
              step={1}
              value={edgeDetailPercent}
              onChange={e => setEdgeDetailPercent(Number(e.target.value))}
              style={styles.rangeInput}
            />
            <div style={styles.checkboxRow}>
              <label style={styles.checkLabel}>
                <input
                  type="checkbox"
                  checked={dashedGuidesVisible}
                  onChange={e => setDashedGuidesVisible(e.target.checked)}
                />
                Dashed Guides
              </label>
              <label style={styles.checkLabel}>
                <input
                  type="checkbox"
                  checked={calloutsVisible}
                  onChange={e => setCalloutsVisible(e.target.checked)}
                />
                Callout Labels
              </label>
            </div>

            {/* Camera Angle View (Synced with 3D Orbit) */}
            <div style={styles.cameraAngleSection}>
              <div style={{ ...styles.sliderHeader, marginBottom: 6 }}>
                <span style={styles.sectionTitle}>Camera Angle View</span>
                <span style={styles.syncHint}>Orbit-synced</span>
              </div>
              <div style={styles.miniGrid}>
                <label style={styles.miniLabel}>
                  <span style={styles.angleLabelRow}>
                    <span>Horizontal (°)</span>
                    <input
                      type="number"
                      aria-label="Camera Horizontal Angle"
                      min={-180}
                      max={180}
                      step={0.5}
                      value={cameraAngle.horizontalDeg}
                      onChange={e => {
                        const v = Number(e.target.value)
                        if (Number.isFinite(v)) updateCameraAngleInput({ horizontalDeg: v })
                      }}
                      style={styles.angleNumberInput}
                    />
                  </span>
                  <input
                    type="range"
                    aria-label="Camera Horizontal Slider"
                    min={-180}
                    max={180}
                    step={0.5}
                    value={cameraAngle.horizontalDeg}
                    onChange={e => updateCameraAngleInput({ horizontalDeg: Number(e.target.value) })}
                    style={styles.rangeInput}
                  />
                </label>

                <label style={styles.miniLabel}>
                  <span style={styles.angleLabelRow}>
                    <span>Vertical (°)</span>
                    <input
                      type="number"
                      aria-label="Camera Vertical Angle"
                      min={-85}
                      max={89}
                      step={0.5}
                      value={cameraAngle.verticalDeg}
                      onChange={e => {
                        const v = Number(e.target.value)
                        if (Number.isFinite(v)) updateCameraAngleInput({ verticalDeg: v })
                      }}
                      style={styles.angleNumberInput}
                    />
                  </span>
                  <input
                    type="range"
                    aria-label="Camera Vertical Slider"
                    min={-85}
                    max={89}
                    step={0.5}
                    value={cameraAngle.verticalDeg}
                    onChange={e => updateCameraAngleInput({ verticalDeg: Number(e.target.value) })}
                    style={styles.rangeInput}
                  />
                </label>
              </div>
            </div>

            <div style={{ ...styles.actionRow, marginTop: 10 }}>
              <button onClick={handleResetDefaults} style={styles.ghostBtn}>
                Reset Defaults
              </button>
            </div>
          </div>

          {/* Sidebar Section Tabs */}
          <div style={styles.tabRow}>
            {(
              [
                ...(renderMode === 'pbr' ? ([['materials', 'Finishes']] as const) : []),
                ['geometry', 'Parameters'],
                ['parts', `Parts (${partSummaries.length})`],
              ] as const
            ).map(([tab, label]) => (
              <button
                key={tab}
                onClick={() => setSidebarTab(tab)}
                style={sidebarTab === tab ? styles.tabActive : styles.tabIdle}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={styles.scrollBody}>
            {renderMode === 'pbr' && sidebarTab === 'materials' && (
              <>
                <div style={styles.actionRow}>
                  <button onClick={handleCopyOverridesJson} style={styles.ghostBtn}>
                    {copiedNotice ? 'Copied JSON' : 'Copy Overrides JSON'}
                  </button>
                </div>

                {activeDef.materialSlots.map(slot => {
                  const eff = resolveEffectiveSlot(slot, objState.slotOverrides[slot.id])
                  return (
                    <div key={slot.id} style={styles.slotCard}>
                      <div style={styles.slotHeader}>
                        <span style={styles.slotTitle}>{slot.label}</span>
                        <input
                          type="color"
                          aria-label={`${slot.label} color`}
                          value={eff.color}
                          onChange={e => updateSlotOverride(slot.id, { color: e.target.value })}
                          style={styles.colorSwatch}
                        />
                      </div>

                      <select
                        value={eff.preset}
                        onChange={e =>
                          updateSlotOverride(slot.id, {
                            preset: e.target.value as MaterialPresetId,
                          })
                        }
                        style={styles.fullSelect}
                      >
                        {PRESET_OPTIONS.map(opt => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>

                      <div style={styles.miniGrid}>
                        <label style={styles.miniLabel}>
                          <span>Metalness ({eff.metalness.toFixed(2)})</span>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.02}
                            value={eff.metalness}
                            onChange={e =>
                              updateSlotOverride(slot.id, { metalness: Number(e.target.value) })
                            }
                            style={styles.rangeInput}
                          />
                        </label>
                        <label style={styles.miniLabel}>
                          <span>Roughness ({eff.roughness.toFixed(2)})</span>
                          <input
                            type="range"
                            min={0.02}
                            max={1}
                            step={0.02}
                            value={eff.roughness}
                            onChange={e =>
                              updateSlotOverride(slot.id, { roughness: Number(e.target.value) })
                            }
                            style={styles.rangeInput}
                          />
                        </label>
                      </div>

                      <label style={styles.miniLabel}>
                        <span>Texture Grain Repeat ({eff.grainScale}x)</span>
                        <input
                          type="range"
                          min={1}
                          max={16}
                          step={1}
                          value={eff.grainScale}
                          onChange={e =>
                            updateSlotOverride(slot.id, { grainScale: Number(e.target.value) })
                          }
                          style={styles.rangeInput}
                        />
                      </label>
                    </div>
                  )
                })}
              </>
            )}

            {sidebarTab === 'geometry' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={styles.slotCard}>
                  <div style={styles.sectionTitle}>Nominal Envelope</div>
                  <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                    {activeDef.defaultDimensionsMm[0]} × {activeDef.defaultDimensionsMm[1]} ×{' '}
                    {activeDef.defaultDimensionsMm[2]} mm (exported at 1.0 = 1m glTF scale)
                  </div>
                </div>

                {(activeDef.params ?? []).map(param => {
                  const val = objState.params[param.id] ?? param.defaultValue
                  if (param.type === 'slider') {
                    return (
                      <div key={param.id} style={styles.slotCard}>
                        <div style={styles.sliderHeader}>
                          <span style={styles.slotTitle}>{param.label}</span>
                          <span style={styles.monoValue}>
                            {val}
                            {param.unit ? ` ${param.unit}` : ''}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={param.min}
                          max={param.max}
                          step={param.step}
                          value={Number(val)}
                          onChange={e => updateParam(param.id, Number(e.target.value))}
                          style={styles.rangeInput}
                        />
                      </div>
                    )
                  }
                  if (param.type === 'toggle') {
                    return (
                      <div key={param.id} style={styles.slotCard}>
                        <label style={styles.checkLabel}>
                          <input
                            type="checkbox"
                            checked={Boolean(val)}
                            onChange={e => updateParam(param.id, e.target.checked)}
                          />
                          <span style={styles.slotTitle}>{param.label}</span>
                        </label>
                      </div>
                    )
                  }
                  return (
                    <div key={param.id} style={styles.slotCard}>
                      <div style={{ ...styles.slotTitle, marginBottom: 6 }}>{param.label}</div>
                      <select
                        value={String(val)}
                        onChange={e => updateParam(param.id, e.target.value)}
                        style={styles.fullSelect}
                      >
                        {param.options.map(o => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )
                })}

                <div style={styles.slotCard}>
                  <div style={{ ...styles.sectionTitle, marginBottom: 8 }}>3D Export Options (GLB / .blend)</div>
                  <label style={{ ...styles.checkLabel, marginBottom: 6 }}>
                    <input
                      type="checkbox"
                      checked={bakeEdgeLines}
                      onChange={e => setBakeEdgeLines(e.target.checked)}
                    />
                    Bake 1px Edge Lines (glTF LINES)
                  </label>
                  <label style={styles.checkLabel}>
                    <input
                      type="checkbox"
                      checked={exportExplodedPose}
                      onChange={e => setExportExplodedPose(e.target.checked)}
                    />
                    Export Current Exploded Pose
                  </label>
                </div>
              </div>
            )}

            {sidebarTab === 'parts' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={styles.actionRow}>
                  <button
                    onClick={() => {
                      const next: Record<string, boolean> = {}
                      partSummaries.forEach(p => {
                        next[p.id] = true
                      })
                      setVisibleParts(next)
                    }}
                    style={styles.ghostBtn}
                  >
                    Show All
                  </button>
                  <button
                    onClick={() => {
                      const next: Record<string, boolean> = {}
                      partSummaries.forEach(p => {
                        next[p.id] = false
                      })
                      setVisibleParts(next)
                    }}
                    style={styles.ghostBtn}
                  >
                    Hide All
                  </button>
                </div>

                {partSummaries.map(part => (
                  <label key={part.id} style={styles.partRow}>
                    <input
                      type="checkbox"
                      checked={visibleParts[part.id] !== false}
                      onChange={() =>
                        setVisibleParts(prev => ({
                          ...prev,
                          [part.id]: prev[part.id] === false,
                        }))
                      }
                    />
                    <span style={{ fontSize: 12.5, color: '#1e293b' }}>{part.label}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  shell: {
    display: 'flex',
    flexDirection: 'column',
    width: '100vw',
    height: '100vh',
    backgroundColor: '#f8fafc',
    color: '#0f172a',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: '10px 16px',
    backgroundColor: '#ffffff',
    borderBottom: '1px solid #e2e8f0',
    zIndex: 10,
  },
  brandRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
  },
  brandMark: {
    width: 32,
    height: 32,
    borderRadius: 7,
    backgroundColor: '#0f172a',
    color: '#ffffff',
    fontWeight: 700,
    fontSize: 13,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 14,
    fontWeight: 600,
    lineHeight: 1.2,
  },
  subtitle: {
    fontSize: 11,
    color: '#64748b',
  },
  objectSelect: {
    marginLeft: 8,
    padding: '6px 10px',
    borderRadius: 6,
    border: '1px solid #cbd5e1',
    backgroundColor: '#f8fafc',
    fontSize: 12.5,
    fontWeight: 500,
    color: '#0f172a',
  },
  toolbarGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  segmentedGroup: {
    display: 'flex',
    backgroundColor: '#f1f5f9',
    padding: 2,
    borderRadius: 7,
    border: '1px solid #e2e8f0',
  },
  segBtn: {
    border: 'none',
    background: 'transparent',
    padding: '5px 9px',
    fontSize: 12,
    color: '#475569',
    borderRadius: 5,
    cursor: 'pointer',
    fontWeight: 500,
  },
  segActiveBtn: {
    border: 'none',
    background: '#ffffff',
    padding: '5px 9px',
    fontSize: 12,
    color: '#0f172a',
    borderRadius: 5,
    cursor: 'pointer',
    fontWeight: 600,
    boxShadow: '0 1px 2px rgba(15,23,42,0.08)',
  },
  splitWrap: {
    position: 'relative',
    display: 'flex',
    alignItems: 'stretch',
  },
  splitShell: {
    display: 'flex',
    alignItems: 'stretch',
    borderRadius: 5,
    background: 'transparent',
  },
  splitActiveShell: {
    display: 'flex',
    alignItems: 'stretch',
    borderRadius: 5,
    background: '#ffffff',
    boxShadow: '0 1px 2px rgba(15,23,42,0.08)',
  },
  splitMainBtn: {
    border: 'none',
    background: 'transparent',
    padding: '5px 7px 5px 9px',
    fontSize: 12,
    color: '#475569',
    borderRadius: '5px 0 0 5px',
    cursor: 'pointer',
    fontWeight: 500,
  },
  splitMainActiveBtn: {
    border: 'none',
    background: 'transparent',
    padding: '5px 7px 5px 9px',
    fontSize: 12,
    color: '#0f172a',
    borderRadius: '5px 0 0 5px',
    cursor: 'pointer',
    fontWeight: 600,
  },
  splitArrowBtn: {
    border: 'none',
    background: 'transparent',
    padding: '5px 6px',
    color: '#64748b',
    borderRadius: '0 5px 5px 0',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  splitArrowActiveBtn: {
    border: 'none',
    background: 'transparent',
    padding: '5px 6px',
    color: '#0f172a',
    borderRadius: '0 5px 5px 0',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  isoDropdown: {
    position: 'absolute',
    top: 'calc(100% + 6px)',
    left: 0,
    minWidth: 256,
    padding: 5,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    border: '1px solid #e2e8f0',
    boxShadow: '0 10px 25px -5px rgba(15,23,42,0.14), 0 4px 10px -4px rgba(15,23,42,0.06)',
    zIndex: 40,
    display: 'flex',
    flexDirection: 'column',
    gap: 1,
  },
  isoMenuHeader: {
    padding: '5px 8px 3px',
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: '0.06em',
    color: '#94a3b8',
  },
  isoMenuDivider: {
    height: 1,
    backgroundColor: '#f1f5f9',
    margin: '4px 4px',
  },
  isoMenuItem: {
    border: 'none',
    background: 'transparent',
    width: '100%',
    padding: '6px 8px',
    borderRadius: 5,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    fontSize: 12,
    fontWeight: 500,
    color: '#334155',
    textAlign: 'left',
  },
  isoMenuItemActive: {
    border: 'none',
    backgroundColor: '#eff6ff',
    width: '100%',
    padding: '6px 8px',
    borderRadius: 5,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    fontSize: 12,
    fontWeight: 600,
    color: '#1d4ed8',
    textAlign: 'left',
  },
  isoMenuAngles: {
    fontSize: 10.5,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    color: '#64748b',
    whiteSpace: 'nowrap',
  },
  exportGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
  },
  exportSelect: {
    padding: '6px 8px',
    borderRadius: 7,
    border: '1px solid #cbd5e1',
    backgroundColor: '#f8fafc',
    fontSize: 12,
    fontWeight: 500,
    color: '#0f172a',
    cursor: 'pointer',
  },
  exportBtn: {
    border: 'none',
    backgroundColor: '#2563eb',
    color: '#ffffff',
    padding: '7px 13px',
    borderRadius: 7,
    fontSize: 12.5,
    fontWeight: 600,
    cursor: 'pointer',
  },
  body: {
    display: 'flex',
    flex: 1,
    minHeight: 0,
  },
  viewportWrap: {
    flex: 1,
    position: 'relative',
    minWidth: 0,
  },
  hoverPill: {
    position: 'absolute',
    top: 14,
    left: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.84)',
    color: '#f8fafc',
    fontSize: 12,
    padding: '5px 10px',
    borderRadius: 6,
    pointerEvents: 'none',
  },
  sidebar: {
    width: 336,
    backgroundColor: '#ffffff',
    borderLeft: '1px solid #e2e8f0',
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
  },
  topControlsBox: {
    padding: '12px 14px',
    borderBottom: '1px solid #e2e8f0',
    backgroundColor: '#f8fafc',
  },
  cameraAngleSection: {
    marginTop: 10,
    paddingTop: 10,
    borderTop: '1px solid #e2e8f0',
  },
  syncHint: {
    fontSize: 10.5,
    color: '#64748b',
    fontWeight: 500,
  },
  angleLabelRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
  },
  angleNumberInput: {
    width: 54,
    padding: '2px 4px',
    fontSize: 11,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    color: '#0f172a',
    border: '1px solid #cbd5e1',
    borderRadius: 4,
    backgroundColor: '#ffffff',
    textAlign: 'right',
  },
  sliderHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: 600,
    color: '#0f172a',
  },
  monoValue: {
    fontSize: 11.5,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    color: '#2563eb',
    fontWeight: 600,
  },
  rangeInput: {
    width: '100%',
    accentColor: '#2563eb',
    cursor: 'pointer',
  },
  checkboxRow: {
    display: 'flex',
    gap: 14,
    marginTop: 8,
  },
  checkLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 12,
    color: '#334155',
    cursor: 'pointer',
  },
  tabRow: {
    display: 'flex',
    borderBottom: '1px solid #e2e8f0',
  },
  tabIdle: {
    flex: 1,
    padding: '9px 6px',
    fontSize: 12,
    fontWeight: 500,
    color: '#64748b',
    background: 'transparent',
    border: 'none',
    borderBottom: '2px solid transparent',
    cursor: 'pointer',
  },
  tabActive: {
    flex: 1,
    padding: '9px 6px',
    fontSize: 12,
    fontWeight: 600,
    color: '#2563eb',
    background: 'transparent',
    border: 'none',
    borderBottom: '2px solid #2563eb',
    cursor: 'pointer',
  },
  scrollBody: {
    flex: 1,
    overflowY: 'auto',
    padding: 12,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  actionRow: {
    display: 'flex',
    gap: 8,
  },
  ghostBtn: {
    flex: 1,
    padding: '6px 8px',
    fontSize: 11.5,
    fontWeight: 500,
    color: '#334155',
    backgroundColor: '#f1f5f9',
    border: '1px solid #cbd5e1',
    borderRadius: 6,
    cursor: 'pointer',
  },
  slotCard: {
    border: '1px solid #e2e8f0',
    borderRadius: 8,
    padding: 10,
    backgroundColor: '#fcfcfd',
  },
  slotHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  slotTitle: {
    fontSize: 12,
    fontWeight: 600,
    color: '#1e293b',
  },
  colorSwatch: {
    width: 26,
    height: 22,
    padding: 0,
    border: '1px solid #cbd5e1',
    borderRadius: 4,
    cursor: 'pointer',
    background: 'none',
  },
  fullSelect: {
    width: '100%',
    padding: '5px 8px',
    fontSize: 12,
    borderRadius: 6,
    border: '1px solid #cbd5e1',
    backgroundColor: '#ffffff',
    marginBottom: 8,
  },
  miniGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: 8,
    marginBottom: 6,
  },
  miniLabel: {
    display: 'flex',
    flexDirection: 'column',
    gap: 3,
    fontSize: 11,
    color: '#475569',
  },
  partRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: '6px 8px',
    borderRadius: 6,
    border: '1px solid #f1f5f9',
    backgroundColor: '#f8fafc',
    cursor: 'pointer',
  },
}
