import { useEffect, useMemo, useState } from 'react'
import {
  CheckIcon,
  FolderOpenIcon,
  PaperPlaneTiltIcon,
  SpinnerGapIcon
} from '@phosphor-icons/react'
import { Badge } from 'skytrack-ui/badge'
import { Button } from 'skytrack-ui/button'
import { CheckboxIndicator, CheckboxRoot } from 'skytrack-ui/checkbox'
import { ChoiceButton, ChoiceGroup } from 'skytrack-ui/choice-button'
import {
  ColorPicker,
  ColorPickerPopup,
  ColorPickerTrigger
} from 'skytrack-ui/color-picker'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogPortal,
  DialogTitle,
  DialogViewport
} from 'skytrack-ui/dialog'
import { FieldLabel, FieldRoot } from 'skytrack-ui/field'
import { Input, InputAdornment } from 'skytrack-ui/input'
import { useToastManager } from 'skytrack-ui/toast'
import type {
  CameraAngles,
  CameraProjectionMode,
  ObjectDefinition,
  StudioRenderMode
} from '../core/types.ts'
import { SimpleSelect, type SelectOption } from './controls.tsx'

type SvgStyleMode = 'blueprint' | 'outline'

const SVG_STYLE_OPTIONS: Array<SelectOption<SvgStyleMode>> = [
  { value: 'blueprint', label: 'Blueprint (Lines)' },
  { value: 'outline', label: 'Outline (Filled)' }
]

interface ColorPresetOption {
  label: string
  value: string
}

const STROKE_PRESETS: ColorPresetOption[] = [
  { label: 'var(--foreground)', value: 'var(--foreground)' },
  { label: 'currentColor', value: 'currentColor' },
  { label: '#111827', value: '#111827' },
  { label: '#2563EB', value: '#2563EB' }
]

const FILL_PRESETS: ColorPresetOption[] = [
  { label: 'var(--background)', value: 'var(--background)' },
  { label: '#FFFFFF', value: '#FFFFFF' },
  { label: '#F8FAFC', value: '#F8FAFC' },
  { label: '#F1F5F9', value: '#F1F5F9' }
]

const SHADE_PRESETS: ColorPresetOption[] = [
  { label: 'var(--muted)', value: 'var(--muted)' },
  { label: '#E2E8F0', value: '#E2E8F0' },
  { label: '#CBD5E1', value: '#CBD5E1' },
  { label: 'None', value: 'none' }
]

function isHexColor (val: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(val.trim())
}

function ColorTokenControl ({
  label,
  value,
  onChange,
  presets,
  fallbackHex
}: {
  label: string
  value: string
  onChange: (next: string) => void
  presets: ColorPresetOption[]
  fallbackHex: string
}) {
  return (
    <FieldRoot className='min-w-0'>
      <FieldLabel className='mb-0'>{label}</FieldLabel>
      <div className='mb-1 grid grid-cols-1 items-center justify-between gap-2'>
        <ColorPicker
          value={isHexColor(value) ? value : fallbackHex}
          onValueChange={onChange}
          size='sm'
          className='w-full'
        >
          <ColorPickerTrigger
            aria-label={`${label} picker`}
            className='shrink-0'
          />
          <ColorPickerPopup />
        </ColorPicker>
        <div className='text-sm text-muted-foreground text-center'>or</div>
        <div className='flex flex-col gap-1'>
          <Input
            size='sm'
            value={value}
            onChange={e => onChange(e.target.value)}
            aria-label={label}
            className='w-full font-mono text-xs'
          />
          <ChoiceGroup
            value={value}
            onValueChange={(next: unknown) => {
              if (typeof next === 'string') onChange(next)
            }}
            aria-label={`${label} presets`}
            className='mt-1.5 gap-1'
          >
            {presets.map(preset => (
              <ChoiceButton
                key={preset.value}
                value={preset.value}
                size='xs'
                selectedVariant='subtle'
              >
                {preset.label}
              </ChoiceButton>
            ))}
          </ChoiceGroup>
        </div>
      </div>
    </FieldRoot>
  )
}

interface FolderPreset {
  label: string
  path: string
}

interface OrcaTerminalInfo {
  handle: string
  title: string
  agent: string
  worktreePath: string
  connected: boolean
}

interface OrcaChatInfo {
  orcaSessionId: string
  agent: string
  state: string
  title: string
  worktreePath: string
}

interface CodexSessionSummary {
  sessionId: string
  cwd: string
  updatedAtMs: number
  snippet: string
  liveTerminalHandle?: string
}

interface TargetsResponse {
  repoRoot: string
  presets: FolderPreset[]
  terminals: OrcaTerminalInfo[]
  chats: OrcaChatInfo[]
  cliSessions: CodexSessionSummary[]
}

export interface PublishSvgDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  definition: ObjectDefinition
  paramValues: Record<string, number | boolean | string>
  visibleParts: Record<string, boolean>
  partCount: number
  explodePercent: number
  renderMode: StudioRenderMode
  projectionMode: CameraProjectionMode
  cameraAngle: CameraAngles
  edgeDetailPercent: number
  creasesPercent: number
  dashedGuidesVisible: boolean
}

const LEGACY_PREFS_KEY = 'threejs-glb-studio:publish-pipeline:v1'
const PREFS_KEY = 'threejs-glb-studio:publish-pipeline:v2'

interface StoredPipelinePrefs {
  outputDir?: string
  fileNameMap?: Record<string, string>
  targetRoute?: string
  assigneeValue?: string
  customTarget?: string
  width?: number
  height?: number
  strokeWidth?: number
  fitBounds?: boolean
  svgStyle?: SvgStyleMode
  strokeColor?: string
  fillColor?: string
  shadeColor?: string
}

function readPrefs (): StoredPipelinePrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) return JSON.parse(raw) as StoredPipelinePrefs
    const legacyRaw = localStorage.getItem(LEGACY_PREFS_KEY)
    if (!legacyRaw) return {}
    const {
      strokeWidth: _oldStroke,
      fitBounds: _oldFit,
      ...carried
    } = JSON.parse(legacyRaw) as StoredPipelinePrefs
    return carried
  } catch {
    return {}
  }
}

function savePrefs (patch: Partial<StoredPipelinePrefs>): void {
  try {
    const current = readPrefs()
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...current, ...patch }))
  } catch {
    // Ignore storage quota issues
  }
}

function buildDefaultPrompt (
  fullSvgPath: string,
  routeUrl: string,
  objectName: string
): string {
  const targetLine = routeUrl.trim()
    ? `tại route \`${routeUrl.trim()}\``
    : 'trong project đích'
  return [
    `Hãy cập nhật SVG cho EmptyState ${targetLine} bằng asset SVG mới đã được export từ 3D Object Studio (${objectName}):`,
    '',
    `- File SVG: \`${fullSvgPath}\``,
    '',
    'Yêu cầu:',
    '1. Chỉ thay SVG cho mục tiêu được chỉ định, giữ nguyên layout và các route khác.',
    '2. Tuân thủ UI-QC-LIGHT: chạy typecheck/check liên quan và kiểm tra trực quan route trên trình duyệt nếu khả dụng; không chạy vite build/npm build và không commit/push.',
    '3. Báo ngắn gọn các file đã thay đổi và kết quả kiểm tra.'
  ].join('\n')
}

function encodeAssignee (kind: string, target: string): string {
  return `${kind}::${target}`
}

function decodeAssignee (value: string): {
  kind: 'none' | 'orca-terminal' | 'orca-chat' | 'codex-session' | 'custom'
  target: string
} {
  const idx = value.indexOf('::')
  if (idx === -1) return { kind: 'none', target: '' }
  const kind = value.slice(0, idx)
  const target = value.slice(idx + 2)
  if (
    kind === 'orca-terminal' ||
    kind === 'orca-chat' ||
    kind === 'codex-session' ||
    kind === 'custom'
  ) {
    return { kind, target }
  }
  return { kind: 'none', target: '' }
}

export function PublishSvgDialog ({
  open,
  onOpenChange,
  definition,
  paramValues,
  visibleParts,
  partCount,
  explodePercent,
  renderMode,
  projectionMode,
  cameraAngle,
  edgeDetailPercent,
  creasesPercent,
  dashedGuidesVisible
}: PublishSvgDialogProps) {
  const toast = useToastManager()
  const initialPrefs = useMemo(() => readPrefs(), [])

  const [targets, setTargets] = useState<TargetsResponse | null>(null)
  const [loadingTargets, setLoadingTargets] = useState(false)
  const [outputDir, setOutputDir] = useState<string>(
    () => initialPrefs.outputDir ?? ''
  )
  const [fileName, setFileName] = useState<string>(
    () => initialPrefs.fileNameMap?.[definition.id] ?? `${definition.id}.svg`
  )
  const [assigneeValue, setAssigneeValue] = useState<string>(
    () => initialPrefs.assigneeValue ?? 'none::'
  )
  const [customTarget, setCustomTarget] = useState<string>(
    () => initialPrefs.customTarget ?? ''
  )
  const [targetRoute, setTargetRoute] = useState<string>(
    () => initialPrefs.targetRoute ?? 'http://localhost:5173/starred-missions'
  )
  const [width, setWidth] = useState<number>(() => initialPrefs.width ?? 600)
  const [height, setHeight] = useState<number>(() => initialPrefs.height ?? 450)
  const [strokeWidth, setStrokeWidth] = useState<number>(
    () => initialPrefs.strokeWidth ?? 1.4
  )
  const [fitBounds, setFitBounds] = useState<boolean>(
    () => initialPrefs.fitBounds ?? true
  )
  const [svgStyle, setSvgStyle] = useState<SvgStyleMode>(
    () =>
      initialPrefs.svgStyle ??
      (renderMode === 'outline' ? 'outline' : 'blueprint')
  )
  const [strokeColor, setStrokeColor] = useState<string>(
    () => initialPrefs.strokeColor ?? 'var(--foreground)'
  )
  const [fillColor, setFillColor] = useState<string>(
    () => initialPrefs.fillColor ?? 'var(--background)'
  )
  const [shadeColor, setShadeColor] = useState<string>(
    () => initialPrefs.shadeColor ?? 'var(--muted)'
  )
  const [includeGuides, setIncludeGuides] = useState<boolean>(false)
  const [promptEdited, setPromptEdited] = useState(false)
  const [promptText, setPromptText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [browsingFolder, setBrowsingFolder] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const refreshTargets = async () => {
    setLoadingTargets(true)
    setErrorMsg(null)
    try {
      const res = await fetch('./api/pipeline-targets')
      const data = (await res.json()) as TargetsResponse & { error?: string }
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
      setTargets(data)
      if (!outputDir && data.presets.length > 0) {
        setOutputDir(data.presets[0].path)
      }
      if (assigneeValue === 'none::') {
        const firstCodex = data.terminals.find(t => t.agent === 'codex')
        if (firstCodex) {
          setAssigneeValue(encodeAssignee('orca-terminal', firstCodex.handle))
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not load targets.'
      )
    } finally {
      setLoadingTargets(false)
    }
  }

  useEffect(() => {
    if (!open) return
    const saved = readPrefs()
    setFileName(saved.fileNameMap?.[definition.id] ?? `${definition.id}.svg`)
    if (renderMode === 'outline' || renderMode === 'blueprint') {
      setSvgStyle(renderMode)
    }
    setPromptEdited(false)
    setErrorMsg(null)
    void refreshTargets()
  }, [open, definition.id, renderMode])

  const normalizedFileName = useMemo(() => {
    const base = fileName.trim() || `${definition.id}.svg`
    return base.toLowerCase().endsWith('.svg') ? base : `${base}.svg`
  }, [fileName, definition.id])

  const resolvedPreviewPath = useMemo(() => {
    const dir = outputDir.trim().replace(/\/+$/, '')
    return dir ? `${dir}/${normalizedFileName}` : normalizedFileName
  }, [outputDir, normalizedFileName])

  useEffect(() => {
    if (!promptEdited) {
      setPromptText(
        buildDefaultPrompt(resolvedPreviewPath, targetRoute, definition.name)
      )
    }
  }, [resolvedPreviewPath, targetRoute, definition.name, promptEdited])

  const hiddenCount = useMemo(
    () => Object.values(visibleParts).filter(v => v === false).length,
    [visibleParts]
  )
  const visibleCount = Math.max(0, partCount - hiddenCount)

  const folderPresetOptions = useMemo<Array<SelectOption<string>>>(() => {
    const list: Array<SelectOption<string>> = []
    for (const p of targets?.presets ?? []) {
      list.push({ value: p.path, label: p.label })
    }
    if (outputDir && !list.some(item => item.value === outputDir)) {
      list.push({
        value: outputDir,
        label: `Custom: ${outputDir.split('/').slice(-2).join('/')}`
      })
    }
    return list
  }, [targets, outputDir])

  const assigneeOptions = useMemo<Array<SelectOption<string>>>(() => {
    const opts: Array<SelectOption<string>> = [
      { value: 'none::', label: 'Export SVG only (no agent dispatch)' }
    ]
    for (const t of targets?.terminals ?? []) {
      if (t.agent === 'shell' || t.agent === 'undefined') continue
      const tag = t.agent.toUpperCase()
      opts.push({
        value: encodeAssignee('orca-terminal', t.handle),
        label: `[Live ${tag}] ${t.title}`
      })
    }
    for (const c of targets?.chats ?? []) {
      opts.push({
        value: encodeAssignee('orca-chat', c.orcaSessionId),
        label: `[Orca Chat · ${c.agent}] ${c.title}`
      })
    }
    for (const s of targets?.cliSessions ?? []) {
      const tag = s.liveTerminalHandle ? 'Codex Live' : 'Codex Dormant'
      const labelBody = s.snippet || s.sessionId.slice(0, 12)
      opts.push({
        value: encodeAssignee('codex-session', s.sessionId),
        label: `[${tag}] ${labelBody}`
      })
    }
    opts.push({
      value: 'custom::',
      label: 'Custom Handle or Session UUID…'
    })
    return opts
  }, [targets])

  const handleBrowseFolder = async () => {
    setBrowsingFolder(true)
    setErrorMsg(null)
    try {
      const res = await fetch('./api/pick-folder', { method: 'POST' })
      const data = (await res.json()) as {
        cancelled?: boolean
        path?: string
        error?: string
      }
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
      if (!data.cancelled && data.path) {
        setOutputDir(data.path)
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Folder picker failed.')
    } finally {
      setBrowsingFolder(false)
    }
  }

  const handleSubmit = async () => {
    if (!outputDir.trim()) {
      setErrorMsg('Please select or enter an output folder.')
      return
    }

    const decoded = decodeAssignee(assigneeValue)
    const effectiveAssignee =
      decoded.kind === 'custom'
        ? { kind: 'custom' as const, target: customTarget.trim() }
        : decoded

    if (effectiveAssignee.kind !== 'none' && !effectiveAssignee.target) {
      setErrorMsg('Please enter a terminal handle or Codex session ID.')
      return
    }

    setSubmitting(true)
    setErrorMsg(null)
    try {
      const currentPrefs = readPrefs()
      savePrefs({
        outputDir: outputDir.trim(),
        fileNameMap: {
          ...(currentPrefs.fileNameMap ?? {}),
          [definition.id]: normalizedFileName
        },
        targetRoute: targetRoute.trim(),
        assigneeValue,
        customTarget: customTarget.trim(),
        width,
        height,
        strokeWidth,
        fitBounds,
        svgStyle,
        strokeColor,
        fillColor,
        shadeColor
      })

      const res = await fetch('./api/publish-svg-handoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          objectId: definition.id,
          outputDir: outputDir.trim(),
          fileName: normalizedFileName,
          svgConfig: {
            paramValues,
            visibleParts,
            explodePercent,
            projectionMode,
            cameraAngle,
            edgeDetailPercent,
            creasesPercent,
            strokeWidth,
            width,
            height,
            fit: fitBounds,
            includeDashedGuides: includeGuides && explodePercent > 0,
            svgStyle,
            strokeColor:
              svgStyle === 'outline'
                ? strokeColor.trim() || 'var(--foreground)'
                : 'currentColor',
            fillColor: fillColor.trim() || 'var(--background)',
            shadeColor: shadeColor.trim() || 'var(--muted)'
          },
          assignee: effectiveAssignee,
          subject: `Update SVG asset: ${normalizedFileName}`,
          promptText: promptText.trim()
        })
      })

      const data = (await res.json()) as {
        ok?: boolean
        outPath?: string
        visiblePaths?: number
        dispatch?: { mode?: string; target?: string; messageId?: string } | null
        error?: string
      }
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? `HTTP ${res.status}`)
      }

      const dispatchSummary = data.dispatch?.messageId
        ? `Sent to agent (${data.dispatch.messageId})`
        : data.dispatch?.mode
        ? `Dispatched via ${data.dispatch.mode}`
        : 'Saved SVG only'

      toast.add({
        title: `Published ${normalizedFileName}`,
        description: `${data.visiblePaths ?? 0} paths · ${dispatchSummary}`,
        type: 'success',
        timeout: 4500
      })
      onOpenChange(false)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Pipeline failed.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport>
          <DialogPopup className='flex max-h-[88vh] w-full max-w-4xl flex-col gap-0 overflow-hidden p-0'>
            <DialogHeader className='border-b border-border px-5 py-3.5'>
              <DialogTitle>Export SVG &amp; Send to Agent</DialogTitle>
              <DialogDescription>
                Runs headless vector export with all current Studio parameters,
                visibility, explode, and camera angles, writes to the selected
                folder, and optionally notifies an agent.
              </DialogDescription>
            </DialogHeader>

            <div className='flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 py-4'>
              <div className='grid grid-cols-1 gap-1'>
                <div className='flex items-center gap-2'>
                  <span className='text-sm font-medium'>
                    Properties Snapshot
                  </span>
                </div>
                <div className='flex flex-wrap items-center gap-2'>
                  <Badge count={definition.name} status='default' />
                  <Badge
                    count={`${
                      projectionMode === 'orthographic' ? 'Ortho' : 'Persp'
                    } · H:${cameraAngle.horizontalDeg}° V:${
                      cameraAngle.verticalDeg
                    }°`}
                    status='default'
                  />
                  <Badge
                    count={`Parts ${visibleCount}/${partCount}`}
                    status='default'
                  />
                  <Badge
                    count={`Explode ${explodePercent}%`}
                    status='default'
                  />
                  <Badge
                    count={`Creases ${creasesPercent}%`}
                    status='default'
                  />
                </div>
              </div>

              {errorMsg ? (
                <div className='rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive'>
                  {errorMsg}
                </div>
              ) : null}

              {/* <div className='grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]'>
              </div> */}
              <FieldRoot className='min-w-0'>
                <FieldLabel>Output Folder</FieldLabel>
                {folderPresetOptions.length > 0 ? (
                  <SimpleSelect
                    value={outputDir}
                    options={folderPresetOptions}
                    onChange={setOutputDir}
                    ariaLabel='Output folder preset'
                  />
                ) : null}
                <div className='mt-1.5 flex items-center gap-1.5 w-full'>
                  <Input
                    size='sm'
                    value={outputDir}
                    onChange={e => setOutputDir(e.target.value)}
                    placeholder='/absolute/path/to/assets'
                    aria-label='Output folder path'
                    className='min-w-0 flex-1 w-full'
                  />
                  <Button
                    variant='outline'
                    size='sm'
                    type='button'
                    onClick={handleBrowseFolder}
                    disabled={browsingFolder}
                  >
                    <FolderOpenIcon aria-hidden='true' />
                    {browsingFolder ? 'Picking…' : 'Browse…'}
                  </Button>
                </div>
              </FieldRoot>

              <FieldRoot className='min-w-0 overflow-hidden'>
                <FieldLabel>SVG File Name</FieldLabel>
                <Input
                  size='sm'
                  value={fileName}
                  onChange={e => setFileName(e.target.value)}
                  placeholder={`${definition.id}.svg`}
                  aria-label='Output SVG filename'
                  endAdornment={
                    fileName
                      .trim()
                      .toLowerCase()
                      .endsWith('.svg') ? undefined : (
                      <InputAdornment position='end'>.svg</InputAdornment>
                    )
                  }
                />
                <div
                  title={resolvedPreviewPath}
                  className='mt-1 w-full text-xs text-muted-foreground break-all'
                >
                  {resolvedPreviewPath}
                </div>
              </FieldRoot>

              <div className='grid grid-cols-2 gap-2.5 sm:grid-cols-[minmax(0,1.55fr)_minmax(0,0.85fr)_minmax(0,0.85fr)_minmax(0,0.85fr)_auto]'>
                <FieldRoot className='col-span-2 min-w-0 sm:col-span-1'>
                  <FieldLabel>SVG Style</FieldLabel>
                  <SimpleSelect
                    value={svgStyle}
                    options={SVG_STYLE_OPTIONS}
                    onChange={setSvgStyle}
                    ariaLabel='SVG export style'
                  />
                </FieldRoot>
                <FieldRoot>
                  <FieldLabel>Width (px)</FieldLabel>
                  <Input
                    size='sm'
                    type='number'
                    min={64}
                    max={2400}
                    value={width}
                    onChange={e =>
                      setWidth(Math.max(64, Number(e.target.value) || 600))
                    }
                  />
                </FieldRoot>
                <FieldRoot>
                  <FieldLabel>Height (px)</FieldLabel>
                  <Input
                    size='sm'
                    type='number'
                    min={64}
                    max={2400}
                    value={height}
                    onChange={e =>
                      setHeight(Math.max(64, Number(e.target.value) || 450))
                    }
                  />
                </FieldRoot>
                <FieldRoot>
                  <FieldLabel>Stroke (px)</FieldLabel>
                  <Input
                    size='sm'
                    type='number'
                    min={0.5}
                    max={6}
                    step={0.1}
                    value={strokeWidth}
                    onChange={e =>
                      setStrokeWidth(
                        Math.max(0.5, Number(e.target.value) || 1.4)
                      )
                    }
                  />
                </FieldRoot>
              </div>
              <div className='flex flex-row justify-start gap-6 pb-1'>
                <label className='flex cursor-pointer items-center gap-2 text-sm text-foreground'>
                  <CheckboxRoot
                    checked={fitBounds}
                    onCheckedChange={checked => setFitBounds(Boolean(checked))}
                  >
                    <CheckboxIndicator>
                      <CheckIcon className='size-3' />
                    </CheckboxIndicator>
                  </CheckboxRoot>
                  Tight fit
                </label>
                <label
                  className={`flex items-center gap-2 text-sm ${
                    explodePercent > 0
                      ? 'cursor-pointer text-foreground'
                      : 'cursor-not-allowed text-muted-foreground opacity-60'
                  }`}
                >
                  <CheckboxRoot
                    checked={includeGuides && explodePercent > 0}
                    disabled={explodePercent <= 0}
                    onCheckedChange={checked =>
                      setIncludeGuides(Boolean(checked))
                    }
                  >
                    <CheckboxIndicator>
                      <CheckIcon className='size-3' />
                    </CheckboxIndicator>
                  </CheckboxRoot>
                  Guides
                </label>
              </div>

              {svgStyle === 'outline' ? (
                <>
                  <div className='grid grid-cols-1 gap-1'>
                    <div className='flex items-center gap-2'>
                      <span className='text-sm font-medium'>
                        Outline SVG Colors
                      </span>
                      <span className='text-sm text-muted-foreground'>
                        (CSS tokens or hex)
                      </span>
                    </div>
                    <div className='bg-(--canvas) border border-border p-3'>
                      <div className='grid grid-cols-1 gap-4 sm:grid-cols-3'>
                        <ColorTokenControl
                          label='Stroke Color'
                          value={strokeColor}
                          onChange={setStrokeColor}
                          presets={STROKE_PRESETS}
                          fallbackHex='#111827'
                        />
                        <ColorTokenControl
                          label='Surface Fill'
                          value={fillColor}
                          onChange={setFillColor}
                          presets={FILL_PRESETS}
                          fallbackHex='#FFFFFF'
                        />
                        <ColorTokenControl
                          label='Shade Fill'
                          value={shadeColor}
                          onChange={setShadeColor}
                          presets={SHADE_PRESETS}
                          fallbackHex='#E2E8F0'
                        />
                      </div>
                    </div>
                  </div>
                </>
              ) : null}

              {/* <div className='grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]'></div> */}
              <FieldRoot className='min-w-0'>
                <div className='flex w-full items-center justify-between gap-2'>
                  <FieldLabel>Assignee (Orca / AI CLI)</FieldLabel>
                  <Button
                    variant='link'
                    size='xs'
                    type='button'
                    onClick={() => void refreshTargets()}
                    disabled={loadingTargets}
                    className='h-auto px-0'
                  >
                    {loadingTargets ? 'Refreshing…' : 'Refresh'}
                  </Button>
                </div>
                <SimpleSelect
                  value={assigneeValue}
                  options={assigneeOptions}
                  onChange={setAssigneeValue}
                  ariaLabel='Target AI agent assignee'
                />
                {assigneeValue === 'custom::' ? (
                  <Input
                    size='sm'
                    value={customTarget}
                    onChange={e => setCustomTarget(e.target.value)}
                    placeholder='term_... or Codex session UUID'
                    aria-label='Custom agent handle or session ID'
                    className='mt-1.5'
                  />
                ) : null}
              </FieldRoot>

              <FieldRoot className='min-w-0'>
                <FieldLabel>Target Route / Context</FieldLabel>
                <Input
                  size='sm'
                  value={targetRoute}
                  onChange={e => setTargetRoute(e.target.value)}
                  placeholder='http://localhost:5173/starred-missions'
                  aria-label='Target route'
                />
              </FieldRoot>

              {assigneeValue !== 'none::' ? (
                <FieldRoot className='min-w-0'>
                  <div className='flex items-center justify-between'>
                    <FieldLabel>Prompt to Agent</FieldLabel>
                    {promptEdited ? (
                      <Button
                        variant='ghost'
                        size='xs'
                        type='button'
                        onClick={() => setPromptEdited(false)}
                      >
                        Reset template
                      </Button>
                    ) : null}
                  </div>
                  <textarea
                    rows={16}
                    value={promptText}
                    onChange={e => {
                      setPromptEdited(true)
                      setPromptText(e.target.value)
                    }}
                    aria-label='Handoff prompt to agent'
                    className='w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-xs focus-visible:outline-2 focus-visible:outline-ring'
                  />
                </FieldRoot>
              ) : null}
            </div>

            <DialogFooter className='border-t border-border px-5 py-3'>
              <DialogClose variant='outline'>Cancel</DialogClose>
              <Button
                variant='default'
                type='button'
                onClick={() => void handleSubmit()}
                disabled={submitting}
              >
                {submitting ? (
                  <SpinnerGapIcon aria-hidden='true' className='animate-spin' />
                ) : (
                  <PaperPlaneTiltIcon aria-hidden='true' />
                )}
                {submitting
                  ? 'Running Pipeline…'
                  : assigneeValue === 'none::'
                  ? 'Export SVG to Folder'
                  : 'Export & Send to Agent'}
              </Button>
            </DialogFooter>
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  )
}
