import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  ApertureIcon,
  ArrowsClockwiseIcon,
  ClockCounterClockwiseIcon,
  CodeIcon,
  CornersOutIcon,
  DownloadSimpleIcon,
  FilmSlateIcon,
  HandIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  PauseIcon,
  PlayIcon,
  SparkleIcon,
  StopIcon,
  TrashIcon,
  WarningCircleIcon,
  XIcon,
} from '@phosphor-icons/react'
import { Alert, AlertAction, AlertDescription, AlertTitle } from 'skytrack-ui/alert'
import { Badge } from 'skytrack-ui/badge'
import { Button } from 'skytrack-ui/button'
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from 'skytrack-ui/slider'
import { Switch } from 'skytrack-ui/switch'
import { Tabs, TabsList, TabsTab } from 'skytrack-ui/tabs'
import {
  CYCLES_DURATION_PRESETS,
  CYCLES_QUALITY_PRESETS,
  CYCLES_RESOLUTION_PRESETS,
  CYCLES_TURNTABLE_PRESETS,
  cancelCyclesJob,
  captureStudioGlbAndCamera,
  deleteCyclesHistoryItem,
  downloadDataUrl,
  evaluateVideoSmoothness,
  fetchActiveCyclesJobs,
  fetchCyclesHistory,
  fetchCyclesStatus,
  getCyclesExportUrl,
  pollCyclesJob,
  startCyclesJob,
  triggerFileDownload,
  type CyclesExportFormat,
  type CyclesHistoryItem,
  type CyclesMode,
  type CyclesQualityId,
  type CyclesStatusResponse,
} from '../core/cycles-client.ts'
import type { StudioRenderMode } from '../core/types.ts'

export interface CyclesPreviewPanelProps {
  open: boolean
  onClose: () => void
  objectId: string
  objectName: string
  renderMode: StudioRenderMode
  onRunningChange?: (label: string | null) => void
}

const QUALITY_ORDER: CyclesQualityId[] = ['draft', 'standard', 'final']

function formatDuration(ms: number): string {
  const sec = Math.max(0, ms / 1000)
  if (sec < 60) return `${sec.toFixed(1)}s`
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return `${m}m${String(s).padStart(2, '0')}s`
}

function formatDeviceBadge(device?: string, durationMs?: number): string {
  const label = device ? device.toUpperCase() : 'CYCLES'
  return typeof durationMs === 'number' && durationMs > 0
    ? `${label} · ${formatDuration(durationMs)}`
    : label
}

const CHECKERBOARD_STYLE = {
  backgroundColor: 'var(--muted)',
  backgroundImage:
    'linear-gradient(45deg, color-mix(in srgb, var(--foreground) 8%, transparent) 25%, transparent 25%), ' +
    'linear-gradient(-45deg, color-mix(in srgb, var(--foreground) 8%, transparent) 25%, transparent 25%), ' +
    'linear-gradient(45deg, transparent 75%, color-mix(in srgb, var(--foreground) 8%, transparent) 75%), ' +
    'linear-gradient(-45deg, transparent 75%, color-mix(in srgb, var(--foreground) 8%, transparent) 75%)',
  backgroundSize: '20px 20px',
  backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
} as const

export function CyclesPreviewPanel({
  open,
  onClose,
  objectId,
  objectName,
  renderMode,
  onRunningChange,
}: CyclesPreviewPanelProps) {
  const [statusState, setStatusState] = useState<'idle' | 'checking' | 'ready' | 'unavailable'>('idle')
  const [statusInfo, setStatusInfo] = useState<CyclesStatusResponse | null>(null)
  const [quality, setQuality] = useState<CyclesQualityId>('standard')
  const [resolutionWidth, setResolutionWidth] = useState<number>(1920)
  const [mode, setMode] = useState<CyclesMode>('still')
  const [frameCount, setFrameCount] = useState<number>(36)
  const [exportDurationSec, setExportDurationSec] = useState<number>(5)
  const [transparent, setTransparent] = useState<boolean>(false)
  const [groundShadow, setGroundShadow] = useState(true)
  const [autoFrame, setAutoFrame] = useState<boolean>(true)

  const [rendering, setRendering] = useState<boolean>(false)
  const [cancelling, setCancelling] = useState<boolean>(false)
  const [activeJobId, setActiveJobId] = useState<string | null>(null)
  const [completedFrames, setCompletedFrames] = useState<number>(0)
  const [totalFrames, setTotalFrames] = useState<number>(1)
  const [elapsedMs, setElapsedMs] = useState<number>(0)
  const [etaMs, setEtaMs] = useState<number | null>(null)
  const [frames, setFrames] = useState<string[]>([])
  const [device, setDevice] = useState<string | undefined>(undefined)
  const [blenderVersionMeta, setBlenderVersionMeta] = useState<string | undefined>(undefined)
  const [durationMs, setDurationMs] = useState<number | undefined>(undefined)
  const [renderedTransparent, setRenderedTransparent] = useState<boolean>(false)
  const [isStylePreview, setIsStylePreview] = useState<boolean>(false)
  const [showRender, setShowRender] = useState<boolean>(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null)

  const [frameIndex, setFrameIndex] = useState<number>(0)
  const [playing, setPlaying] = useState<boolean>(false)
  const [historyOpen, setHistoryOpen] = useState<boolean>(false)
  const [historyItems, setHistoryItems] = useState<CyclesHistoryItem[]>([])

  const [zoom, setZoom] = useState<number>(1)
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [interactMode, setInteractMode] = useState<'spin' | 'pan'>('spin')

  const pollTimerRef = useRef<number | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const dragStateRef = useRef<{
    active: boolean
    mode: 'spin' | 'pan'
    startX: number
    startY: number
    startFrame: number
    startPanX: number
    startPanY: number
  }>({
    active: false,
    mode: 'spin',
    startX: 0,
    startY: 0,
    startFrame: 0,
    startPanX: 0,
    startPanY: 0,
  })

  const resetZoom = () => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setInteractMode('spin')
  }

  const applyZoom = (nextRaw: number) => {
    const clamped = Math.max(1, Math.min(6, Number(nextRaw.toFixed(2))))
    setZoom(prev => {
      if (clamped <= 1.01) {
        setPan({ x: 0, y: 0 })
        setInteractMode('spin')
        return 1
      }
      if (prev <= 1.01 && clamped > 1.01) {
        setInteractMode('pan')
      }
      return clamped
    })
  }

  const clearPollTimer = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current)
      pollTimerRef.current = null
    }
  }

  // Keep header badge synced with live render progress
  useEffect(() => {
    if (!onRunningChange) return
    if (!rendering) {
      onRunningChange(null)
      return
    }
    const label =
      totalFrames > 1
        ? `${completedFrames}/${totalFrames}`
        : formatDuration(elapsedMs)
    onRunningChange(label)
  }, [rendering, completedFrames, totalFrames, elapsedMs, onRunningChange])

  // Check Blender/Cycles availability each time panel opens & auto-reconnect to any live running job
  useEffect(() => {
    if (!open) {
      setPlaying(false)
      return
    }
    const controller = new AbortController()
    setStatusState('checking')
    setErrorMsg(null)

    void fetchCyclesStatus(controller.signal)
      .then(info => {
        if (controller.signal.aborted) return
        setStatusInfo(info)
        setStatusState(info.available ? 'ready' : 'unavailable')
      })
      .catch(err => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        setStatusState('unavailable')
        setStatusInfo({
          available: false,
          error: err instanceof Error ? err.message : 'Unable to check Cycles status.',
        })
      })

    void fetchCyclesHistory(objectId).then(items => {
      if (!controller.signal.aborted) setHistoryItems(items)
    })

    // Reconnect automatically after browser reload if a server render job is still active
    void fetchActiveCyclesJobs(controller.signal)
      .then(jobs => {
        if (controller.signal.aborted) return
        const match = jobs.find(j => j.objectId === objectId)
        if (!match) return
        if (pollTimerRef.current !== null && activeJobId === match.jobId) return
        setActiveJobId(match.jobId)
        setRendering(true)
        setCancelling(false)
        setCompletedFrames(match.completedFrames)
        setTotalFrames(Math.max(1, match.totalFrames))
        setElapsedMs(match.elapsedMs)
        setEtaMs(match.etaMs)
        setRenderedTransparent(Boolean(match.transparentBg))
        if (match.device) setDevice(match.device)
        if (match.blenderVersion) setBlenderVersionMeta(match.blenderVersion)
        if (match.frames.length > 0) setFrames(match.frames)
        setMode(match.totalFrames > 1 ? 'turntable' : 'still')
        setIsStylePreview(false)
        setNoticeMsg('Reconnected to active background Cycles render.')
        beginPollingJob(match.jobId)
      })
      .catch(() => {
        // Ignore transient probe errors
      })

    return () => {
      controller.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, objectId])

  // Cleanup polling on unmount (does NOT kill running server job so work is never lost!)
  useEffect(() => () => clearPollTimer(), [])

  // Reset cached preview when switching object
  useEffect(() => {
    clearPollTimer()
    setRendering(false)
    setCancelling(false)
    setActiveJobId(null)
    setFrames([])
    setCompletedFrames(0)
    setTotalFrames(1)
    setEtaMs(null)
    setDevice(undefined)
    setDurationMs(undefined)
    setIsStylePreview(false)
    setShowRender(false)
    setFrameIndex(0)
    setPlaying(false)
    setErrorMsg(null)
    setNoticeMsg(null)
    resetZoom()
  }, [objectId])

  const hasFrames = frames.length > 0
  const isTurntable = frames.length > 1
  const clampedFrameIndex = hasFrames ? Math.min(Math.max(0, frameIndex), frames.length - 1) : 0
  const activeFrameUrl = hasFrames ? frames[clampedFrameIndex] : null
  const viewingRender = showRender && hasFrames && activeFrameUrl !== null

  // Non-passive wheel zoom over rendered preview stage (smooth 1x..6x)
  useEffect(() => {
    if (!open || !viewingRender) return
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18
      setZoom(prev => {
        const next = Math.max(1, Math.min(6, Number((prev * factor).toFixed(2))))
        if (next <= 1.01) {
          setPan({ x: 0, y: 0 })
          setInteractMode('spin')
          return 1
        }
        if (prev <= 1.01 && next > 1.01) {
          setInteractMode('pan')
        }
        return next
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [open, viewingRender])

  // Smooth turntable playback loop (24fps for >=36f, 12fps for shorter clips)
  useEffect(() => {
    if (!open || !showRender || !playing || frames.length <= 1) return
    const intervalMs = frames.length >= 36 ? 42 : 85
    const timer = window.setInterval(() => {
      setFrameIndex(prev => (prev + 1) % frames.length)
    }, intervalMs)
    return () => window.clearInterval(timer)
  }, [open, showRender, playing, frames.length])

  if (!open) return null

  const preset = CYCLES_QUALITY_PRESETS[quality]
  const blenderVersion = blenderVersionMeta ?? statusInfo?.version
  const canRender = statusState !== 'unavailable' && !rendering
  const playbackFps = frames.length >= 36 ? 24 : 12

  const beginPollingJob = (jobId: string) => {
    clearPollTimer()
    const tick = async () => {
      try {
        const status = await pollCyclesJob(jobId)
        setCompletedFrames(status.completedFrames)
        setTotalFrames(Math.max(1, status.totalFrames))
        setElapsedMs(status.elapsedMs)
        setEtaMs(status.etaMs)
        if (status.device) setDevice(status.device)
        if (status.blenderVersion) setBlenderVersionMeta(status.blenderVersion)
        if (status.frames.length > 0) {
          setFrames(status.frames)
        }

        if (status.state === 'done') {
          clearPollTimer()
          setRendering(false)
          setCancelling(false)
          setDurationMs(status.durationMs ?? status.elapsedMs)
          setShowRender(status.frames.length > 0)
          setPlaying(status.frames.length > 1)
          setNoticeMsg(null)
          void fetchCyclesHistory(objectId).then(setHistoryItems)
        } else if (status.state === 'cancelled') {
          clearPollTimer()
          setRendering(false)
          setCancelling(false)
          setDurationMs(status.durationMs ?? status.elapsedMs)
          if (status.frames.length > 0) {
            setShowRender(true)
            setNoticeMsg(`Stopped after ${status.frames.length} saved frames (kept in cache).`)
          }
          void fetchCyclesHistory(objectId).then(setHistoryItems)
        } else if (status.state === 'error') {
          clearPollTimer()
          setRendering(false)
          setCancelling(false)
          setErrorMsg(status.error ?? 'Cycles render failed.')
          if (status.frames.length > 0) {
            setShowRender(true)
            setNoticeMsg(`Saved ${status.frames.length} rendered frames before error.`)
          }
        }
      } catch (err) {
        clearPollTimer()
        setRendering(false)
        setCancelling(false)
        setErrorMsg(err instanceof Error ? err.message : 'Lost connection to Cycles job.')
      }
    }
    void tick()
    pollTimerRef.current = window.setInterval(() => void tick(), 1500)
  }

  const handleRender = async (overrideMode?: CyclesMode, asStylePreview = false) => {
    if (!canRender) return
    const targetMode = overrideMode ?? mode
    setRendering(true)
    setCancelling(false)
    setPlaying(false)
    setErrorMsg(null)
    setNoticeMsg(null)
    setCompletedFrames(0)
    setElapsedMs(0)
    setEtaMs(null)

    try {
      const capture = await captureStudioGlbAndCamera({
        objectId,
        maxWidth: resolutionWidth,
        autoFrame,
        mode: targetMode,
      })
      const requestedFrames = targetMode === 'turntable' ? frameCount : 1
      setTotalFrames(requestedFrames)

      const start = await startCyclesJob({
        objectId,
        glbBase64: capture.glbBase64,
        camera: capture.camera,
        center: capture.center,
        boundRadius: capture.boundRadius,
        viewportWidth: capture.viewportWidth,
        viewportHeight: capture.viewportHeight,
        quality,
        samples: preset.samples,
        maxWidth: resolutionWidth,
        mode: targetMode,
        frameCount: requestedFrames,
        transparent,
        groundShadow,
      })

      if (!start.ok || !start.jobId) {
        setRendering(false)
        setErrorMsg(start.error ?? 'Failed to start Cycles job.')
        return
      }

      setActiveJobId(start.jobId)
      setFrames([])
      setRenderedTransparent(transparent)
      setIsStylePreview(asStylePreview && targetMode === 'still')
      setFrameIndex(0)
      beginPollingJob(start.jobId)
    } catch (err) {
      setRendering(false)
      setErrorMsg(err instanceof Error ? err.message : 'Failed to prepare scene for Cycles.')
    }
  }

  const handleCancel = async () => {
    if (!activeJobId || !rendering || cancelling) return
    setCancelling(true)
    await cancelCyclesJob(activeJobId)
  }

  const handleLoadHistoryItem = (item: CyclesHistoryItem) => {
    setPlaying(false)
    setActiveJobId(item.jobId)
    setFrames(item.frames)
    setCompletedFrames(item.completedFrames)
    setTotalFrames(item.totalFrames)
    setDurationMs(item.durationMs)
    setDevice(item.device)
    setBlenderVersionMeta(item.blenderVersion)
    setRenderedTransparent(item.transparentBg)
    setIsStylePreview(false)
    setFrameIndex(0)
    setShowRender(true)
    setErrorMsg(null)
    setNoticeMsg(null)
    resetZoom()
  }

  const handleDeleteHistoryItem = async (jobId: string) => {
    const ok = await deleteCyclesHistoryItem(jobId)
    if (!ok) return
    setHistoryItems(prev => prev.filter(it => it.jobId !== jobId))
    if (activeJobId === jobId) {
      setActiveJobId(null)
      setFrames([])
      setShowRender(false)
      setPlaying(false)
    }
  }

  const handleDownloadCurrent = () => {
    if (!activeFrameUrl) return
    const suffix = isTurntable
      ? `-f${String(clampedFrameIndex + 1).padStart(3, '0')}`
      : isStylePreview
        ? '-preview'
        : ''
    downloadDataUrl(activeFrameUrl, `${objectId}-cycles-${quality}${suffix}.png`)
  }

  const handleExportAll = (format: CyclesExportFormat) => {
    if (!activeJobId || frames.length === 0) return
    const ext = format === 'html' ? 'scroll.html' : format
    triggerFileDownload(
      getCyclesExportUrl(activeJobId, format, playbackFps, exportDurationSec),
      `${objectId}-cycles-${frames.length}f-${exportDurationSec}s.${ext}`
    )
  }

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const canPan = zoom > 1.01 && (!isTurntable || interactMode === 'pan' || e.shiftKey)
    if (canPan) {
      dragStateRef.current = {
        active: true,
        mode: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        startFrame: clampedFrameIndex,
        startPanX: pan.x,
        startPanY: pan.y,
      }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    if (!isTurntable) return
    setPlaying(false)
    dragStateRef.current = {
      active: true,
      mode: 'spin',
      startX: e.clientX,
      startY: e.clientY,
      startFrame: clampedFrameIndex,
      startPanX: pan.x,
      startPanY: pan.y,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current
    if (!drag.active) return
    if (drag.mode === 'pan') {
      setPan({
        x: drag.startPanX + (e.clientX - drag.startX),
        y: drag.startPanY + (e.clientY - drag.startY),
      })
      return
    }
    if (frames.length <= 1) return
    const pxPerFrame = Math.max(4, Math.min(24, 380 / frames.length))
    const deltaFrames = Math.round((e.clientX - drag.startX) / pxPerFrame)
    const next = ((drag.startFrame + deltaFrames) % frames.length + frames.length) % frames.length
    setFrameIndex(next)
  }

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return
    dragStateRef.current.active = false
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const handleDoubleClick = () => {
    if (zoom > 1.01) resetZoom()
    else applyZoom(2.5)
  }

  const pct = totalFrames > 0 ? Math.min(100, Math.round((completedFrames / totalFrames) * 100)) : 0
  const angleDeg = isTurntable ? Math.round((clampedFrameIndex / frames.length) * 360) : 0

  return (
    <div
      className={
        viewingRender
          ? 'absolute inset-0 z-30 flex flex-col overflow-hidden text-foreground'
          : 'pointer-events-none absolute inset-x-4 top-4 z-30 flex flex-col items-center gap-2 text-foreground'
      }
      style={viewingRender ? (renderedTransparent ? CHECKERBOARD_STYLE : { backgroundColor: 'var(--muted)' }) : undefined}
      role="region"
      aria-label="Cycles preview"
    >
      {/* Top compact glass control bar */}
      <div
        className={
          viewingRender
            ? 'z-10 mx-auto mt-3 flex max-w-[calc(100%-2rem)] flex-wrap items-center gap-2 rounded-lg border border-border bg-card/95 px-3 py-2 shadow-md backdrop-blur-md'
            : 'pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-border bg-card/95 px-3 py-2 shadow-md backdrop-blur-md'
        }
      >
        <div className="flex items-center gap-2 pr-1">
          <ApertureIcon aria-hidden="true" className="size-4 shrink-0 text-primary" />
          <span className="text-xs font-semibold tracking-tight whitespace-nowrap">Cycles</span>
          {blenderVersion ? (
            <Badge
              count={/^Blender\s/i.test(blenderVersion) ? blenderVersion : `Blender ${blenderVersion}`}
              status="secondary"
              size="sm"
              className="normal-case"
            />
          ) : statusState === 'checking' ? (
            <Badge count="Checking…" status="outline" size="sm" className="normal-case" />
          ) : null}
          {!rendering && (device || durationMs) ? (
            <Badge
              count={formatDeviceBadge(device, durationMs)}
              status="success"
              size="sm"
              className="font-mono normal-case"
            />
          ) : null}
          {viewingRender && isStylePreview && !isTurntable ? (
            <Badge
              count="Style Preview (1f)"
              status="secondary"
              size="sm"
              className="normal-case"
            />
          ) : null}
        </div>

        <div className="h-4 w-px bg-border" aria-hidden="true" />

        <Tabs
          value={quality}
          onValueChange={val => {
            if (val === 'draft' || val === 'standard' || val === 'final') {
              const nextQ: CyclesQualityId = val
              setQuality(nextQ)
              setResolutionWidth(CYCLES_QUALITY_PRESETS[nextQ].maxWidth)
            }
          }}
        >
          <TabsList variant="pill" size="xs" aria-label="Render quality">
            {QUALITY_ORDER.map(id => (
              <TabsTab
                key={id}
                value={id}
                size="xs"
                title={CYCLES_QUALITY_PRESETS[id].description}
                disabled={rendering}
              >
                {CYCLES_QUALITY_PRESETS[id].label}
              </TabsTab>
            ))}
          </TabsList>
        </Tabs>

        <div className="flex items-center gap-1" role="group" aria-label="Render resolution">
          {CYCLES_RESOLUTION_PRESETS.map(r => (
            <Button
              key={r.width}
              variant={resolutionWidth === r.width ? 'default' : 'outline'}
              size="xs"
              disabled={rendering}
              title={`${r.width}px wide · ${r.hint}`}
              onClick={() => setResolutionWidth(r.width)}
              className="h-6 px-1.5 font-mono text-[11px]"
            >
              {r.label}
            </Button>
          ))}
        </div>

        <Tabs
          value={mode}
          onValueChange={val => {
            if (val === 'still' || val === 'turntable') setMode(val)
          }}
        >
          <TabsList variant="pill" size="xs" aria-label="Render mode">
            <TabsTab value="still" size="xs" disabled={rendering}>
              Still
            </TabsTab>
            <TabsTab value="turntable" size="xs" disabled={rendering}>
              360° Turntable
            </TabsTab>
          </TabsList>
        </Tabs>

        {mode === 'turntable' ? (
          <div className="flex flex-wrap items-center gap-1.5 pl-0.5">
            {CYCLES_TURNTABLE_PRESETS.map(p => (
              <Button
                key={p.frames}
                variant={frameCount === p.frames ? 'default' : 'outline'}
                size="xs"
                disabled={rendering}
                title={p.hint}
                onClick={() => setFrameCount(p.frames)}
                className="h-6 px-1.5 text-[11px] font-mono"
              >
                {p.label}
              </Button>
            ))}
            <Slider
              value={frameCount}
              min={8}
              max={120}
              step={1}
              disabled={rendering}
              onValueChange={next => setFrameCount(Array.isArray(next) ? next[0] : next)}
              className="w-16"
            >
              <SliderControl>
                <SliderTrack>
                  <SliderIndicator />
                  <SliderThumb aria-label="Turntable frame count" />
                </SliderTrack>
              </SliderControl>
            </Slider>
            <span className="min-w-8 text-[11px] font-medium tabular-nums text-muted-foreground whitespace-nowrap">
              {frameCount}f
            </span>
          </div>
        ) : null}

        <div className="h-4 w-px bg-border" aria-hidden="true" />

        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-foreground whitespace-nowrap select-none">
          <Switch
            size="sm"
            checked={transparent}
            disabled={rendering}
            onCheckedChange={checked => setTransparent(Boolean(checked))}
            aria-label="Transparent background"
          />
          <span>Transparent BG</span>
        </label>

        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-foreground whitespace-nowrap select-none">
          <Switch
            size="sm"
            checked={groundShadow}
            disabled={rendering}
            onCheckedChange={setGroundShadow}
            aria-label="Ground shadow"
          />
          <span>Ground shadow</span>
        </label>

        <label
          className="flex cursor-pointer items-center gap-1.5 text-xs text-foreground whitespace-nowrap select-none"
          title="Keep your camera angle and automatically zoom tightly onto the 3D object (~86% fill) so pixels are never wasted on empty background"
        >
          <Switch
            size="sm"
            checked={autoFrame}
            disabled={rendering}
            onCheckedChange={checked => setAutoFrame(Boolean(checked))}
            aria-label="Auto-frame camera"
          />
          <span>Auto-Frame</span>
        </label>

        <div className="h-4 w-px bg-border" aria-hidden="true" />

        <div className="flex flex-wrap items-center gap-1.5">
          {viewingRender ? (
            <Button
              variant="outline"
              size="xs"
              disabled={rendering}
              onClick={() => {
                setPlaying(false)
                setShowRender(false)
                resetZoom()
              }}
            >
              Back to 3D Pose
            </Button>
          ) : hasFrames ? (
            <Button
              variant="outline"
              size="xs"
              onClick={() => setShowRender(true)}
            >
              Show {frames.length}f
            </Button>
          ) : null}

          {rendering ? (
            <Button
              variant="destructive"
              size="xs"
              disabled={cancelling}
              onClick={() => void handleCancel()}
            >
              <StopIcon aria-hidden="true" weight="fill" />
              <span>{cancelling ? 'Stopping…' : 'Cancel'}</span>
            </Button>
          ) : mode === 'turntable' ? (
            <>
              <Button
                variant="outline"
                size="xs"
                disabled={!canRender}
                title="Render 1 frame at the current camera pose, quality, and transparency setting to check materials and lighting before committing to a full turntable"
                onClick={() => void handleRender('still', true)}
              >
                <ApertureIcon aria-hidden="true" />
                <span>Preview 1 Frame</span>
              </Button>
              <Button
                variant="default"
                size="xs"
                disabled={!canRender}
                onClick={() => void handleRender('turntable', false)}
              >
                <SparkleIcon aria-hidden="true" />
                <span>{`Render Full ${frameCount}f`}</span>
              </Button>
            </>
          ) : (
            <Button
              variant="default"
              size="xs"
              disabled={!canRender}
              onClick={() => void handleRender('still', false)}
            >
              <SparkleIcon aria-hidden="true" />
              <span>{viewingRender ? 'Re-render' : 'Render Pose'}</span>
            </Button>
          )}

          {hasFrames ? (
            <Button
              variant="outline"
              size="xs"
              onClick={handleDownloadCurrent}
              disabled={rendering}
              aria-label="Download PNG"
            >
              <DownloadSimpleIcon aria-hidden="true" />
              <span>Download PNG</span>
            </Button>
          ) : null}

          {isTurntable && activeJobId ? (
            <>
              <Button
                variant="outline"
                size="xs"
                onClick={() => handleExportAll('zip')}
                disabled={rendering}
                title="Download all rendered PNG frames as a ZIP archive"
              >
                <DownloadSimpleIcon aria-hidden="true" />
                <span>{`Export All (${frames.length}f ZIP)`}</span>
              </Button>
              {statusInfo?.canExportVideo !== false ? (
                <>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => handleExportAll('webm')}
                    disabled={rendering}
                    title="Export VP9 WebM video with alpha transparency"
                  >
                    <FilmSlateIcon aria-hidden="true" />
                    <span>.WebM</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => handleExportAll('mp4')}
                    disabled={rendering}
                    title="Export H.264 MP4 video on studio background"
                  >
                    <FilmSlateIcon aria-hidden="true" />
                    <span>.MP4</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => handleExportAll('mov')}
                    disabled={rendering}
                    title="Export Apple ProRes 4444 .mov video with 16-bit alpha transparency"
                  >
                    <FilmSlateIcon aria-hidden="true" />
                    <span>.MOV</span>
                  </Button>
                </>
              ) : null}
              {statusInfo?.canExportWebp !== false ? (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => handleExportAll('webp')}
                  disabled={rendering}
                  title="Export animated WebP with alpha transparency"
                >
                  <FilmSlateIcon aria-hidden="true" />
                  <span>.WebP</span>
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="xs"
                onClick={() => handleExportAll('html')}
                disabled={rendering}
                title="Export a single self-contained HTML/JS/CSS scroll-driven animation file"
              >
                <CodeIcon aria-hidden="true" />
                <span>Scroll HTML</span>
              </Button>
            </>
          ) : null}

          <Button
            variant={historyOpen ? 'default' : 'outline'}
            size="xs"
            onClick={() => {
              const next = !historyOpen
              setHistoryOpen(next)
              if (next) void fetchCyclesHistory(objectId).then(setHistoryItems)
            }}
            title="Browse and re-download previously rendered Cycles poses and turntables"
          >
            <ClockCounterClockwiseIcon aria-hidden="true" />
            <span>{`History (${historyItems.length})`}</span>
          </Button>

          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onClose}
            aria-label="Close Cycles preview"
          >
            <XIcon aria-hidden="true" />
          </Button>
        </div>

        {/* Live progress bar row (zero blocking / clear ETA!) */}
        {rendering ? (
          <div className="flex w-full items-center gap-3 border-t border-border/60 pt-1.5 text-[11px] font-mono">
            <ArrowsClockwiseIcon aria-hidden="true" className="size-3.5 shrink-0 animate-spin text-primary" />
            <span className="tabular-nums whitespace-nowrap font-medium">
              {`Frame ${completedFrames}/${totalFrames} (${pct}%)`}
            </span>
            <div className="h-1.5 min-w-24 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{ width: `${Math.max(4, pct)}%` }}
              />
            </div>
            <span className="tabular-nums text-muted-foreground whitespace-nowrap">
              {`Elapsed ${formatDuration(elapsedMs)}${etaMs !== null ? ` · ETA ${formatDuration(etaMs)}` : ''}`}
            </span>
          </div>
        ) : null}

        {isTurntable && activeJobId && !rendering ? (() => {
          const rating = evaluateVideoSmoothness(frames.length, exportDurationSec)
          return (
            <div className="flex w-full flex-wrap items-center gap-2 border-t border-border/60 pt-1.5 text-[11px]">
              <span className="font-medium text-muted-foreground whitespace-nowrap">
                Export duration
              </span>
              <div className="flex items-center gap-1">
                {CYCLES_DURATION_PRESETS.map(p => (
                  <Button
                    key={p.sec}
                    variant={exportDurationSec === p.sec ? 'default' : 'outline'}
                    size="xs"
                    onClick={() => setExportDurationSec(p.sec)}
                    className="h-5 px-1.5 font-mono text-[10px]"
                  >
                    {p.label}
                  </Button>
                ))}
              </div>
              <Slider
                value={exportDurationSec}
                min={1}
                max={15}
                step={0.5}
                onValueChange={next => setExportDurationSec(Array.isArray(next) ? next[0] : next)}
                className="w-24"
              >
                <SliderControl>
                  <SliderTrack>
                    <SliderIndicator />
                    <SliderThumb aria-label="Export video duration in seconds" />
                  </SliderTrack>
                </SliderControl>
              </Slider>
              <span className="min-w-8 font-mono tabular-nums text-foreground whitespace-nowrap">
                {`${exportDurationSec.toFixed(exportDurationSec % 1 === 0 ? 0 : 1)}s`}
              </span>
              <Badge
                count={`${rating.fps.toFixed(1)} fps · ${rating.label}`}
                status={rating.status}
                size="sm"
                className="font-mono normal-case"
              />
              <span className="text-[11px] text-muted-foreground">
                {rating.hint}
              </span>
            </div>
          )
        })() : null}

        {!viewingRender && renderMode !== 'pbr' ? (
          <div className="w-full border-t border-border/60 pt-1.5 text-[11px] text-muted-foreground">
            Current viewport is in {renderMode === 'blueprint' ? 'Blueprint' : 'Outline'} mode. Switch to PBR for accurate Cycles material lighting.
          </div>
        ) : null}

        {historyOpen ? (
          <div className="flex w-full items-stretch gap-2 overflow-x-auto border-t border-border/60 pt-2">
            {historyItems.length === 0 ? (
              <span className="py-1 text-[11px] text-muted-foreground">
                No saved Cycles renders for this object yet.
              </span>
            ) : (
              historyItems.map(item => {
                const selected = item.jobId === activeJobId
                const timeLabel = new Date(item.createdAtMs).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })
                return (
                  <div
                    key={item.jobId}
                    className={`group relative flex w-28 shrink-0 flex-col overflow-hidden rounded-md border text-left transition ${
                      selected
                        ? 'border-primary bg-primary/5 ring-1 ring-primary/40'
                        : 'border-border bg-background/70 hover:border-primary/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleLoadHistoryItem(item)}
                      className="flex flex-1 flex-col text-left focus:outline-none"
                    >
                      <div
                        className="relative h-16 w-full overflow-hidden"
                        style={item.transparentBg ? CHECKERBOARD_STYLE : { backgroundColor: 'var(--muted)' }}
                      >
                        <img
                          src={item.thumbnailUrl}
                          alt={`Render ${timeLabel}`}
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute bottom-1 left-1 rounded bg-background/85 px-1 py-0.5 font-mono text-[9px] font-medium">
                          {item.completedFrames > 1 ? `${item.completedFrames}f` : '1f'}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5 px-1.5 py-1 text-[10px]">
                        <span className="truncate font-medium tabular-nums">
                          {`${item.samples}spp · ${item.width}px`}
                        </span>
                        <span className="truncate text-muted-foreground tabular-nums">
                          {`${timeLabel}${item.durationMs ? ` · ${formatDuration(item.durationMs)}` : ''}`}
                        </span>
                      </div>
                    </button>
                    {item.state !== 'running' ? (
                      <div className="absolute right-1 top-1 hidden items-center gap-0.5 group-hover:flex">
                        <button
                          type="button"
                          aria-label={
                            item.completedFrames > 1 ? 'Download render ZIP' : 'Download render PNG'
                          }
                          title={
                            item.completedFrames > 1
                              ? `Download all ${item.completedFrames} frames (.zip)`
                              : 'Download PNG'
                          }
                          onClick={e => {
                            e.stopPropagation()
                            if (item.completedFrames > 1) {
                              triggerFileDownload(
                                getCyclesExportUrl(item.jobId, 'zip', item.completedFrames >= 36 ? 24 : 12),
                                `${objectId}-cycles-${item.completedFrames}f-${item.width}px.zip`
                              )
                            } else if (item.frames[0]) {
                              triggerFileDownload(
                                item.frames[0],
                                `${objectId}-cycles-${item.samples}spp-${item.width}px.png`
                              )
                            }
                          }}
                          className="rounded bg-background/90 p-0.5 text-muted-foreground hover:text-foreground"
                        >
                          <DownloadSimpleIcon className="size-3" />
                        </button>
                        <button
                          type="button"
                          aria-label="Delete saved render"
                          title="Delete saved render"
                          onClick={e => {
                            e.stopPropagation()
                            void handleDeleteHistoryItem(item.jobId)
                          }}
                          className="rounded bg-background/90 p-0.5 text-muted-foreground hover:text-destructive"
                        >
                          <TrashIcon className="size-3" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                )
              })
            )}
          </div>
        ) : null}
      </div>

      {noticeMsg ? (
        <div className="pointer-events-auto mx-auto rounded-md border border-border bg-card/95 px-3 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur-md">
          {noticeMsg}
        </div>
      ) : null}

      {statusState === 'unavailable' ? (
        <div className="pointer-events-auto mx-auto w-full max-w-lg px-4">
          <Alert variant="warning" className="border bg-card/95 p-3 shadow-md backdrop-blur-md">
            <WarningCircleIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <div className="grid min-w-0 gap-0.5">
              <AlertTitle className="text-xs">Cycles unavailable</AlertTitle>
              <AlertDescription className="break-words text-xs">
                {statusInfo?.error ?? 'Blender binary was not detected by the local server.'}
              </AlertDescription>
            </div>
          </Alert>
        </div>
      ) : null}

      {errorMsg ? (
        <div className="pointer-events-auto mx-auto w-full max-w-lg px-4">
          <Alert variant="destructive" className="border bg-card/95 p-3 shadow-md backdrop-blur-md">
            <WarningCircleIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <div className="grid min-w-0 gap-0.5">
              <AlertTitle className="text-xs">Render failed</AlertTitle>
              <AlertDescription className="break-words text-xs">{errorMsg}</AlertDescription>
            </div>
            <AlertAction>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Dismiss Cycles error"
                onClick={() => setErrorMsg(null)}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </AlertAction>
          </Alert>
        </div>
      ) : null}

      {viewingRender && activeFrameUrl ? (
        <div
          ref={stageRef}
          className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 ${
            zoom > 1.01 && (!isTurntable || interactMode === 'pan')
              ? 'cursor-grab select-none active:cursor-grabbing'
              : isTurntable
                ? 'cursor-grab select-none active:cursor-grabbing'
                : 'cursor-zoom-in select-none'
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={handleDoubleClick}
        >
          <img
            src={activeFrameUrl}
            alt={`${objectName} Cycles render${isTurntable ? ` frame ${clampedFrameIndex + 1} of ${frames.length}` : ''}`}
            draggable={false}
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transformOrigin: 'center center',
            }}
            className="max-h-full max-w-full rounded-sm object-contain select-none will-change-transform"
          />

          {isTurntable ? (
            <div
              className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-3 rounded-full border border-border bg-card/95 px-3.5 py-1.5 shadow-md backdrop-blur-md"
              onPointerDown={e => e.stopPropagation()}
              onDoubleClick={e => e.stopPropagation()}
            >
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={playing ? 'Pause turntable' : 'Play turntable'}
                onClick={() => setPlaying(prev => !prev)}
              >
                {playing ? (
                  <PauseIcon aria-hidden="true" weight="fill" />
                ) : (
                  <PlayIcon aria-hidden="true" weight="fill" />
                )}
              </Button>
              <Slider
                value={clampedFrameIndex}
                min={0}
                max={frames.length - 1}
                step={1}
                onValueChange={next => {
                  setPlaying(false)
                  setFrameIndex(Array.isArray(next) ? next[0] : next)
                }}
                className="w-44 sm:w-56"
              >
                <SliderControl>
                  <SliderTrack>
                    <SliderIndicator />
                    <SliderThumb aria-label="Turntable frame" />
                  </SliderTrack>
                </SliderControl>
              </Slider>
              <span className="min-w-24 text-right font-mono text-[11px] tabular-nums text-muted-foreground whitespace-nowrap">
                {`${clampedFrameIndex + 1}/${frames.length} · ${angleDeg}°`}
              </span>
              <span className="hidden text-[11px] text-muted-foreground sm:inline whitespace-nowrap">
                Drag to spin
              </span>
            </div>
          ) : null}

          <div
            className="absolute bottom-4 right-4 z-10 flex items-center gap-1 rounded-full border border-border bg-card/95 px-2 py-1 shadow-md backdrop-blur-md"
            onPointerDown={e => e.stopPropagation()}
            onDoubleClick={e => e.stopPropagation()}
          >
            {isTurntable && zoom > 1.01 ? (
              <>
                <Button
                  variant={interactMode === 'pan' ? 'default' : 'ghost'}
                  size="xs"
                  className="h-6 gap-1 px-2 text-[11px]"
                  onClick={() => setInteractMode('pan')}
                  title="Drag to pan zoomed render (or hold Shift)"
                >
                  <HandIcon aria-hidden="true" className="size-3.5" />
                  <span>Pan</span>
                </Button>
                <Button
                  variant={interactMode === 'spin' ? 'default' : 'ghost'}
                  size="xs"
                  className="h-6 gap-1 px-2 text-[11px]"
                  onClick={() => setInteractMode('spin')}
                  title="Drag to spin turntable frames"
                >
                  <ArrowsClockwiseIcon aria-hidden="true" className="size-3.5" />
                  <span>Spin</span>
                </Button>
                <div className="mx-0.5 h-3.5 w-px bg-border" aria-hidden="true" />
              </>
            ) : null}
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Zoom out"
              disabled={zoom <= 1.01}
              onClick={() => applyZoom(zoom / 1.35)}
            >
              <MagnifyingGlassMinusIcon aria-hidden="true" />
            </Button>
            <button
              type="button"
              onClick={resetZoom}
              title="Reset zoom to 100%"
              className="min-w-11 rounded px-1 py-0.5 font-mono text-[11px] font-medium tabular-nums text-foreground hover:bg-muted"
            >
              {`${Math.round(zoom * 100)}%`}
            </button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Zoom in"
              disabled={zoom >= 5.99}
              onClick={() => applyZoom(zoom * 1.35)}
            >
              <MagnifyingGlassPlusIcon aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Fit render"
              disabled={zoom <= 1.01 && pan.x === 0 && pan.y === 0}
              onClick={resetZoom}
            >
              <CornersOutIcon aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
