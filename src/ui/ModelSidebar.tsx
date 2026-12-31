import { useEffect, useMemo, useRef, useState } from 'react'
import { CubeIcon, FunnelIcon, ListIcon, SquaresFourIcon } from '@phosphor-icons/react'
import { Badge } from 'skytrack-ui/badge'
import { Button } from 'skytrack-ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyMedia,
  EmptyTitle,
} from 'skytrack-ui/empty'
import { FilterButton, type FilterButtonOption } from 'skytrack-ui/filter-button'
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaCorner,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from 'skytrack-ui/scroll-area'
import { Search } from 'skytrack-ui/search'
import { Toggle } from 'skytrack-ui/toggle'
import { ToggleGroup } from 'skytrack-ui/toggle-group'
import {
  Tooltip,
  TooltipPopup,
  TooltipPortal,
  TooltipPositioner,
  TooltipProvider,
  TooltipTrigger,
} from 'skytrack-ui/tooltip'
import type { ObjectDefinition } from '../core/types.ts'
import { cx } from './controls.tsx'

type BrowserViewMode = 'grid' | 'list'

const VIEW_STORAGE_KEY = 'threejs-glb-studio:model-sidebar-view'

function formatDimensionsMm(dims: [number, number, number]): string {
  const [w, h, d] = dims.map((v) => Math.round(v))
  return `${w}×${h}×${d} mm`
}

function readStoredViewMode(): BrowserViewMode {
  try {
    const raw = localStorage.getItem(VIEW_STORAGE_KEY)
    return raw === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}

interface ModelThumbnailProps {
  id: string
  name: string
  className?: string
}

function ModelThumbnail({ id, name, className }: ModelThumbnailProps) {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [id])

  if (failed) {
    return (
      <div
        aria-hidden="true"
        className={cx(
          'flex h-full w-full items-center justify-center bg-muted/40 text-muted-foreground',
          className
        )}
      >
        <CubeIcon className="size-6 opacity-70" />
      </div>
    )
  }

  return (
    <img
      src={`./thumbnails/${id}.png`}
      alt={name}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cx('h-full w-full object-contain p-1.5 select-none', className)}
    />
  )
}

interface ModelSidebarProps {
  objects: ObjectDefinition[]
  selectedId: string
  onSelectObject: (id: string) => void
}

/** Left-hand searchable model browser with pre-rendered thumbnails, category filter, and grid/list modes. */
export function ModelSidebar({
  objects,
  selectedId,
  onSelectObject,
}: ModelSidebarProps) {
  const [query, setQuery] = useState('')
  const [viewMode, setViewMode] = useState<BrowserViewMode>(readStoredViewMode)
  const [selectedCategories, setSelectedCategories] = useState<string[]>([])
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, viewMode)
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, [viewMode])

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const obj of objects) {
      counts.set(obj.category, (counts.get(obj.category) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [objects])

  const categoryOptions = useMemo<FilterButtonOption[]>(
    () =>
      categoryCounts.map(([category, count]) => ({
        value: category,
        label: (
          <span className="flex w-full items-center justify-between gap-2">
            <span className="truncate">{category}</span>
            <Badge count={count} status="outline" size="sm" className="shrink-0 tabular-nums" />
          </span>
        ),
      })),
    [categoryCounts]
  )

  const filteredObjects = useMemo(() => {
    const trimmed = query.trim().toLowerCase()
    const categorySet = new Set(selectedCategories)
    return objects.filter((obj) => {
      if (categorySet.size > 0 && !categorySet.has(obj.category)) {
        return false
      }
      if (!trimmed) return true
      return (
        obj.name.toLowerCase().includes(trimmed) ||
        obj.category.toLowerCase().includes(trimmed) ||
        obj.id.toLowerCase().includes(trimmed)
      )
    })
  }, [objects, query, selectedCategories])

  const isFiltered = query.trim().length > 0 || selectedCategories.length > 0
  const countLabel = isFiltered
    ? `${filteredObjects.length} OF ${objects.length} MODELS`
    : `${objects.length} MODELS`

  const clearFilters = () => {
    setQuery('')
    setSelectedCategories([])
  }

  useEffect(() => {
    const el = itemRefs.current[selectedId]
    el?.scrollIntoView({ block: 'nearest' })
  }, [selectedId, viewMode])

  return (
    <TooltipProvider delay={300}>
      <aside
        aria-label="Model library"
        className="flex h-full min-h-0 flex-col border-r border-border bg-card"
      >
        <div className="flex flex-col gap-2 border-b border-border p-2.5">
          <div className="flex items-center gap-1.5">
            <Search
              size="sm"
              aria-label="Search models"
              placeholder="Search models..."
              value={query}
              onValueChange={setQuery}
              className="min-w-0 flex-1"
            />

            <ToggleGroup
              variant="default"
              size="sm"
              aria-label="Model view mode"
              value={[viewMode]}
              onValueChange={(next) => {
                const picked = next[next.length - 1]
                if (picked === 'grid' || picked === 'list') {
                  setViewMode(picked)
                }
              }}
              className="shrink-0 overflow-hidden"
            >
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Toggle
                      value="grid"
                      aria-label="Grid view"
                      className="h-full w-auto aspect-square p-0"
                    />
                  }
                >
                  <SquaresFourIcon aria-hidden="true" />
                </TooltipTrigger>
                <TooltipPortal>
                  <TooltipPositioner side="bottom" sideOffset={4}>
                    <TooltipPopup>Grid view</TooltipPopup>
                  </TooltipPositioner>
                </TooltipPortal>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Toggle
                      value="list"
                      aria-label="List view"
                      className="h-full w-auto aspect-square p-0"
                    />
                  }
                >
                  <ListIcon aria-hidden="true" />
                </TooltipTrigger>
                <TooltipPortal>
                  <TooltipPositioner side="bottom" sideOffset={4}>
                    <TooltipPopup>List view</TooltipPopup>
                  </TooltipPositioner>
                </TooltipPortal>
              </Tooltip>
            </ToggleGroup>

            <FilterButton
              title="Category"
              clearLabel="Clear category filter"
              variant="outline"
              size="sm"
              aria-label="Filter by category"
              value={selectedCategories}
              onValueChange={setSelectedCategories}
              options={categoryOptions}
              className="shrink-0 gap-1 px-2"
            >
              <FunnelIcon aria-hidden="true" className="size-3.5" />
              {selectedCategories.length > 0 ? (
                <Badge
                  count={selectedCategories.length}
                  status="default"
                  size="sm"
                  className="tabular-nums"
                />
              ) : null}
            </FilterButton>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sub-heading tabular-nums">{countLabel}</span>
            {isFiltered ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={clearFilters}
                className="h-5 px-1.5 text-xs"
              >
                Reset
              </Button>
            ) : null}
          </div>
        </div>

        <ScrollArea className="min-h-0 flex-1 bg-background">
          <ScrollAreaViewport className="h-full overflow-x-hidden">
            <ScrollAreaContent
              className="w-full p-0"
              style={{ minWidth: 0, width: '100%' }}
            >
              {filteredObjects.length === 0 ? (
                <Empty size="sm" className="py-10">
                  <EmptyMedia />
                  <EmptyTitle>No matching models</EmptyTitle>
                  <EmptyDescription>
                    Adjust the search term or selected categories.
                  </EmptyDescription>
                  <EmptyContent>
                    <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : viewMode === 'grid' ? (
                <div
                  role="listbox"
                  aria-label="3D models"
                  className="grid grid-cols-[repeat(auto-fill,minmax(122px,1fr))] gap-2 p-2.5"
                >
                  {filteredObjects.map((obj) => {
                    const isSelected = obj.id === selectedId
                    return (
                      <button
                        key={obj.id}
                        ref={(el) => {
                          itemRefs.current[obj.id] = el
                        }}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => onSelectObject(obj.id)}
                        title={`${obj.name} — ${obj.category}`}
                        className={cx(
                          'group flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-(--radius) border text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                          isSelected
                            ? 'border-primary bg-accent ring-1 ring-primary'
                            : 'border-border bg-card hover:bg-accent'
                        )}
                      >
                        <div className="aspect-[4/3] w-full overflow-hidden border-b border-border bg-muted/40">
                          <ModelThumbnail id={obj.id} name={obj.name} />
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5 p-2">
                          <span className="line-clamp-2 text-xs font-medium leading-snug text-foreground">
                            {obj.name}
                          </span>
                          <span className="truncate text-xs text-muted-foreground">
                            {obj.category}
                          </span>
                          <span className="mt-auto truncate pt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
                            {formatDimensionsMm(obj.defaultDimensionsMm)}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div
                  role="listbox"
                  aria-label="3D models"
                  className="flex flex-col gap-1.5 p-2"
                >
                  {filteredObjects.map((obj) => {
                    const isSelected = obj.id === selectedId
                    return (
                      <button
                        key={obj.id}
                        ref={(el) => {
                          itemRefs.current[obj.id] = el
                        }}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => onSelectObject(obj.id)}
                        title={`${obj.name} — ${obj.category}`}
                        className={cx(
                          'flex w-full min-w-0 cursor-pointer items-center gap-2.5 overflow-hidden rounded-(--radius) border p-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                          isSelected
                            ? 'border-primary bg-accent ring-1 ring-primary'
                            : 'border-border bg-card hover:bg-accent'
                        )}
                      >
                        <div className="aspect-[4/3] h-11 shrink-0 overflow-hidden rounded-(--radius) border border-border bg-muted/40">
                          <ModelThumbnail id={obj.id} name={obj.name} className="p-1" />
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate text-xs font-medium leading-snug text-foreground">
                            {obj.name}
                          </span>
                          <span className="truncate text-xs text-muted-foreground">
                            {obj.category}
                          </span>
                          <span className="truncate font-mono text-xs tabular-nums text-muted-foreground">
                            {formatDimensionsMm(obj.defaultDimensionsMm)}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </ScrollAreaContent>
          </ScrollAreaViewport>
          <ScrollAreaScrollbar>
            <ScrollAreaThumb />
          </ScrollAreaScrollbar>
          <ScrollAreaCorner />
        </ScrollArea>
      </aside>
    </TooltipProvider>
  )
}
