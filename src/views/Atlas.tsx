import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  createDriveDoc,
  fetchDriveFolder,
  fetchDriveTree,
  flattenFolders,
  fmtBytes,
  moveDriveFile,
  peekDriveTree,
  readDriveIndex,
  rebuildDriveIndex,
  searchDrive,
  uploadDriveFile,
  type DriveFolderListing,
} from '../lib/drive'
import { relTime } from '../lib/dates'
import { toast, useStore } from '../lib/store'
import type { DriveFileItem, DriveFolderNode, DriveTreePayload } from '../lib/types'
import { Icon } from '../ui/icons'
import { PageHead, Sheet, Spinner, haptic, type Hub } from '../ui/kit'
import { RecordEditor, type Rec } from './Records'

/** Color accents for Ariadne's top pillars and Records categories. */
const BRANCH_COLOR: Record<string, string> = {
  Ariadne: 'var(--orange)',
  Inbox: 'var(--orange)',
  Records: 'var(--peach)',
  Libraries: 'var(--sky)',
  'System & Admin': 'var(--lilac)',
  Education: 'var(--lilac)',
  'Health & Medical': 'var(--mint)',
  'Home & Auto': 'var(--sky)',
  'Identity & Legal': 'var(--violet)',
  Finance: 'var(--gold)',
  Work: 'var(--orange)',
  'Projects & Maker': 'var(--teal)',
  Journal: 'var(--pink)',
  'Reference & Captures': 'var(--peach)',
}

function colorForNode(node: DriveFolderNode): string {
  if (BRANCH_COLOR[node.name]) return BRANCH_COLOR[node.name]!
  for (const [k, v] of Object.entries(BRANCH_COLOR)) {
    if (node.path.includes(` / ${k}`)) return v
  }
  return 'var(--peach)'
}

function kindBadge(kind: DriveFileItem['kind']): { label: string; color: string; icon: string } {
  switch (kind) {
    case 'doc':
      return { label: 'Doc', color: 'var(--sky)', icon: 'note' }
    case 'sheet':
      return { label: 'Sheet', color: 'var(--mint)', icon: 'layers' }
    case 'slides':
      return { label: 'Slides', color: 'var(--gold)', icon: 'layers' }
    case 'pdf':
      return { label: 'PDF', color: 'var(--coral)', icon: 'file' }
    case 'image':
      return { label: 'Image', color: 'var(--pink)', icon: 'eye' }
    case 'video':
      return { label: 'Video', color: 'var(--violet)', icon: 'play' }
    case 'archive':
      return { label: 'Zip', color: 'var(--muted)', icon: 'folder' }
    case 'text':
      return { label: 'MD/Txt', color: 'var(--teal)', icon: 'note' }
    default:
      return { label: 'File', color: 'var(--muted)', icon: 'file' }
  }
}

function guessCategoryFromPath(path: string | null): string {
  const p = (path || '').toLowerCase()
  if (p.includes('insurance')) return 'insurance'
  if (p.includes('vehicle') || p.includes('auto')) return 'vehicle'
  if (p.includes('housing')) return 'housing'
  if (p.includes('tax')) return 'taxes'
  if (p.includes('credential') || p.includes('identity') || p.includes('legal')) return 'identity'
  if (p.includes('health') || p.includes('medical') || p.includes('dental') || p.includes('immunization')) return 'medical'
  if (p.includes('education') || p.includes('wayne') || p.includes('occ') || p.includes('scholarship')) return 'school'
  return 'other'
}

// ==================== HORIZONTAL NESTED MIND-MAP LAYOUT ====================

type LayoutNode = {
  node: DriveFolderNode
  x: number
  y: number
  w: number
  h: number
  color: string
  expanded: boolean
  hasChildren: boolean
  parentX?: number
  parentY?: number
}

const NODE_H = 44
const ROW_GAP = 12
const COL_X = [24, 236, 466, 738, 1010]
const NODE_W = [172, 188, 228, 228, 228]

function computeMindMapLayout(root: DriveFolderNode, expandedIds: Set<string>): { nodes: LayoutNode[]; width: number; height: number } {
  const nodes: LayoutNode[] = []
  let leafY = 24

  function place(node: DriveFolderNode, depth: number): { y: number } {
    const col = Math.min(depth, COL_X.length - 1)
    const x = COL_X[col]!
    const w = NODE_W[col]!
    const expanded = expandedIds.has(node.id)
    const visibleKids = expanded ? node.children : []

    let centerY: number
    if (visibleKids.length === 0) {
      centerY = leafY + NODE_H / 2
      leafY += NODE_H + ROW_GAP
    } else {
      const childYs: number[] = []
      for (const ch of visibleKids) {
        const res = place(ch, depth + 1)
        childYs.push(res.y)
      }
      centerY = (childYs[0]! + childYs[childYs.length - 1]!) / 2
      // Wire parent coordinates onto immediate children
      const kidSet = new Set(visibleKids.map((c) => c.id))
      for (const ln of nodes) {
        if (kidSet.has(ln.node.id)) {
          ln.parentX = x + w
          ln.parentY = centerY
        }
      }
    }

    nodes.push({
      node,
      x,
      y: centerY - NODE_H / 2,
      w,
      h: NODE_H,
      color: colorForNode(node),
      expanded,
      hasChildren: node.children.length > 0 || node.total_folders > 0,
    })
    return { y: centerY }
  }

  place(root, 0)
  const maxX = nodes.reduce((m, n) => Math.max(m, n.x + n.w), 640) + 48
  const maxY = Math.max(leafY + 24, 320)
  return { nodes, width: maxX, height: maxY }
}

function AtlasMindMap({
  root,
  selectedId,
  expandedIds,
  onToggleExpand,
  onSelect,
}: {
  root: DriveFolderNode
  selectedId: string | null
  expandedIds: Set<string>
  onToggleExpand: (id: string) => void
  onSelect: (node: DriveFolderNode) => void
}) {
  const [zoom, setZoom] = useState(1)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; sl: number; st: number }>({
    active: false,
    sx: 0,
    sy: 0,
    sl: 0,
    st: 0,
  })

  const { nodes, width, height } = useMemo(() => computeMindMapLayout(root, expandedIds), [root, expandedIds])

  const onPointerDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, a')) return
    const el = scrollerRef.current
    if (!el) return
    dragRef.current = { active: true, sx: e.clientX, sy: e.clientY, sl: el.scrollLeft, st: el.scrollTop }
    el.classList.add('grabbing')
  }
  const onPointerMove = (e: PointerEvent) => {
    if (!dragRef.current.active || !scrollerRef.current) return
    scrollerRef.current.scrollLeft = dragRef.current.sl - (e.clientX - dragRef.current.sx)
    scrollerRef.current.scrollTop = dragRef.current.st - (e.clientY - dragRef.current.sy)
  }
  const stopDrag = () => {
    dragRef.current.active = false
    scrollerRef.current?.classList.remove('grabbing')
  }

  return (
    <div class="atlas-map-shell">
      <div class="atlas-map-tools">
        <span class="faint tiny">Drag canvas to pan · Click node to inspect files · Click chevron to expand</span>
        <div class="row" style="gap:4px">
          <button type="button" class="btn ghost sm" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.65, +(z - 0.12).toFixed(2)))}>
            <Icon name="minus" size={14} />
          </button>
          <button type="button" class="btn ghost sm" onClick={() => setZoom(1)} title="Reset zoom">
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" class="btn ghost sm" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.12).toFixed(2)))}>
            <Icon name="plus" size={14} />
          </button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        class="atlas-canvas-scroll"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stopDrag}
        onPointerLeave={stopDrag}
      >
        <div class="atlas-canvas-stage" style={`width:${Math.round(width * zoom)}px;height:${Math.round(height * zoom)}px`}>
          <div class="atlas-canvas-inner" style={`width:${width}px;height:${height}px;transform:scale(${zoom});transform-origin:0 0`}>
            <svg class="atlas-edges" width={width} height={height} aria-hidden="true">
              {nodes.map((ln) => {
                if (ln.parentX == null || ln.parentY == null) return null
                const x1 = ln.parentX
                const y1 = ln.parentY
                const x2 = ln.x
                const y2 = ln.y + ln.h / 2
                const mx = (x1 + x2) / 2
                return (
                  <path
                    key={`e-${ln.node.id}`}
                    d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke={ln.color}
                    stroke-width={selectedId === ln.node.id ? 2.6 : 1.8}
                    stroke-opacity={selectedId === ln.node.id ? 0.95 : 0.45}
                  />
                )
              })}
            </svg>

            {nodes.map((ln) => {
              const isRoot = ln.node.depth === 0
              const isSelected = selectedId === ln.node.id
              const badgeCount = ln.node.depth === 0 ? ln.node.total_files : ln.node.children.length > 0 ? ln.node.total_files : ln.node.direct_files
              return (
                <div
                  key={ln.node.id}
                  class={`atlas-node ${isRoot ? 'root' : ''} ${isSelected ? 'sel' : ''}`}
                  style={`left:${ln.x}px;top:${ln.y}px;width:${ln.w}px;height:${ln.h}px;--c:${ln.color}`}
                >
                  <button
                    type="button"
                    class="atlas-node-main"
                    onClick={() => {
                      haptic()
                      onSelect(ln.node)
                    }}
                  >
                    <span class="atlas-node-dot" />
                    <span class="atlas-node-name ellipsis">{ln.node.name}</span>
                    {badgeCount > 0 && <span class="atlas-node-cnt">{badgeCount}</span>}
                  </button>
                  {ln.node.children.length > 0 && (
                    <button
                      type="button"
                      class={`atlas-node-exp ${ln.expanded ? 'open' : ''}`}
                      aria-expanded={ln.expanded}
                      aria-label={`${ln.expanded ? 'Collapse' : 'Expand'} ${ln.node.name}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        haptic()
                        onToggleExpand(ln.node.id)
                      }}
                    >
                      <Icon name="chev" size={13} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

// ==================== FAST ACCESSIBLE MOBILE TREE VIEW ====================

function AtlasTreeBranch({
  node,
  selectedId,
  expandedIds,
  onToggleExpand,
  onSelect,
}: {
  node: DriveFolderNode
  selectedId: string | null
  expandedIds: Set<string>
  onToggleExpand: (id: string) => void
  onSelect: (node: DriveFolderNode) => void
}) {
  const expanded = expandedIds.has(node.id)
  const color = colorForNode(node)
  const hasKids = node.children.length > 0
  return (
    <li role="treeitem" aria-expanded={hasKids ? expanded : undefined} aria-selected={selectedId === node.id}>
      <div class={`atlas-trow ${selectedId === node.id ? 'sel' : ''}`} style={`--c:${color}`}>
        {hasKids ? (
          <button
            type="button"
            class={`atlas-texp ${expanded ? 'open' : ''}`}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${node.name}`}
            onClick={() => onToggleExpand(node.id)}
          >
            <Icon name="chev" size={14} />
          </button>
        ) : (
          <span class="atlas-tpad" aria-hidden="true" />
        )}
        <button type="button" class="atlas-tbtn" onClick={() => onSelect(node)}>
          <span class="atlas-node-dot" />
          <span class="grow ellipsis" style="font-weight:600">
            {node.name}
          </span>
          <span class="faint tiny">{node.total_files > 0 ? `${node.total_files}` : ''}</span>
        </button>
        <a
          class="icon-btn xs"
          href={node.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${node.name} in Google Drive`}
          title="Open in Drive"
        >
          <Icon name="external" size={13} />
        </a>
      </div>
      {hasKids && expanded && (
        <ul role="group" class="atlas-tgroup">
          {node.children.map((ch) => (
            <AtlasTreeBranch
              key={ch.id}
              node={ch}
              selectedId={selectedId}
              expandedIds={expandedIds}
              onToggleExpand={onToggleExpand}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

// ==================== FOLDER INSPECTOR DRAWER ====================

function FolderInspectorSheet({
  folderRef,
  allFolders,
  onClose,
  onOpenFolder,
  onSaveAsRecord,
  onMutated,
}: {
  folderRef: { id: string; name: string; path: string; url: string } | null
  allFolders: DriveFolderNode[]
  onClose: () => void
  onOpenFolder: (f: { id: string; name: string; path: string; url: string }) => void
  onSaveAsRecord: (file: DriveFileItem) => void
  onMutated: () => void
}) {
  const [listing, setListing] = useState<DriveFolderListing | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [creatingDoc, setCreatingDoc] = useState(false)
  const [docTitle, setDocTitle] = useState('')
  const [docBody, setDocBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [movingFile, setMovingFile] = useState<DriveFileItem | null>(null)
  const [moveTargetId, setMoveTargetId] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const reload = (id: string) => {
    setLoading(true)
    setErr('')
    fetchDriveFolder(id)
      .then(setListing)
      .catch((e) => setErr((e as Error).message || 'Could not load folder'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (!folderRef) {
      setListing(null)
      setCreatingDoc(false)
      setMovingFile(null)
      return
    }
    reload(folderRef.id)
  }, [folderRef?.id])

  const recordTargets = useMemo(
    () => allFolders.filter((f) => f.path.startsWith('Ariadne / Records') || f.name === 'Inbox' || f.name === 'Libraries'),
    [allFolders],
  )

  async function handleUpload(e: Event) {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file || !folderRef) return
    setBusy(true)
    try {
      const res = await uploadDriveFile(folderRef.id, file)
      haptic('success')
      toast(`Uploaded “${res.file.name}”${res.index_updated ? ' · System Index updated' : ''}`)
      reload(folderRef.id)
      onMutated()
    } catch (er) {
      toast((er as Error).message || 'Upload failed', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateDoc(e: Event) {
    e.preventDefault()
    if (!folderRef || !docTitle.trim() || busy) return
    setBusy(true)
    try {
      const res = await createDriveDoc(folderRef.id, docTitle.trim(), docBody)
      haptic('success')
      toast(`Created “${res.file.name}”${res.index_updated ? ' · System Index updated' : ''}`)
      setDocTitle('')
      setDocBody('')
      setCreatingDoc(false)
      reload(folderRef.id)
      onMutated()
    } catch (er) {
      toast((er as Error).message || 'Could not create Doc', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function handleMove() {
    if (!movingFile || !moveTargetId || !folderRef || busy) return
    setBusy(true)
    try {
      const res = await moveDriveFile(movingFile.id, moveTargetId)
      haptic('success')
      toast(`Filed to ${res.file.path || 'folder'} · System Index updated`)
      setMovingFile(null)
      reload(folderRef.id)
      onMutated()
    } catch (er) {
      toast((er as Error).message || 'Could not move file', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={!!folderRef} onClose={onClose} title={folderRef?.name ?? 'Folder'} drawer>
      {folderRef && (
        <div class="atlas-inspector">
          <div class="atlas-crumb">{listing?.folder.path ?? folderRef.path}</div>

          <div class="row wrap" style="gap:8px;margin:10px 0 14px">
            <a class="btn sm primary" href={listing?.folder.url ?? folderRef.url} target="_blank" rel="noopener noreferrer">
              <Icon name="external" size={14} /> Open in Drive
            </a>
            <button
              type="button"
              class="btn sm ghost"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Icon name="upload" size={14} /> {busy ? 'Working…' : 'Upload file'}
            </button>
            <button
              type="button"
              class="btn sm ghost"
              disabled={busy}
              onClick={() => setCreatingDoc((v) => !v)}
            >
              <Icon name="plus" size={14} /> New Doc
            </button>
            <input
              ref={fileInputRef}
              type="file"
              hidden
              onChange={handleUpload}
              aria-label="Upload file to this Drive folder"
            />
          </div>

          {creatingDoc && (
            <form class="atlas-subpanel" onSubmit={handleCreateDoc}>
              <div class="small w6" style="margin-bottom:8px">New reference Google Doc</div>
              <label class="field">
                <span>Title</span>
                <input
                  class="input"
                  placeholder="e.g. 2027 Coverage Summary"
                  value={docTitle}
                  onInput={(e) => setDocTitle((e.target as HTMLInputElement).value)}
                  required
                />
              </label>
              <label class="field">
                <span>Notes / content (optional)</span>
                <textarea
                  class="input"
                  rows={3}
                  placeholder="Draft notes or cited facts…"
                  value={docBody}
                  onInput={(e) => setDocBody((e.target as HTMLTextAreaElement).value)}
                />
              </label>
              <div class="row" style="gap:8px">
                <button type="submit" class="btn sm primary" disabled={busy || !docTitle.trim()}>
                  {busy ? 'Creating…' : 'Create & index'}
                </button>
                <button type="button" class="btn sm ghost" onClick={() => setCreatingDoc(false)}>
                  Cancel
                </button>
              </div>
            </form>
          )}

          {movingFile && (
            <div class="atlas-subpanel">
              <div class="small w6" style="margin-bottom:6px">Move “{movingFile.name}”</div>
              <p class="faint tiny" style="margin:0 0 8px">Moves inside Ariadne only (never deletes). System Index.md updates automatically.</p>
              <label class="field">
                <span>Destination folder</span>
                <select
                  class="input"
                  value={moveTargetId}
                  onChange={(e) => setMoveTargetId((e.target as HTMLSelectElement).value)}
                >
                  <option value="">Choose a folder…</option>
                  {recordTargets.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.path.replace(/^Ariadne\s*\/\s*/, '')}
                    </option>
                  ))}
                </select>
              </label>
              <div class="row" style="gap:8px">
                <button type="button" class="btn sm primary" disabled={!moveTargetId || busy} onClick={handleMove}>
                  {busy ? 'Moving…' : 'Move & re-index'}
                </button>
                <button type="button" class="btn sm ghost" onClick={() => setMovingFile(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div class="center" style="padding:28px 0"><Spinner /></div>
          ) : err ? (
            <p class="err small">{err}</p>
          ) : listing ? (
            <>
              {listing.folders.length > 0 && (
                <div style="margin-bottom:14px">
                  <div class="rec-detail-k" style="margin-bottom:6px">Subfolders ({listing.folders.length})</div>
                  <div class="atlas-flist">
                    {listing.folders.map((sf) => (
                      <div key={sf.id} class="atlas-frow">
                        <button
                          type="button"
                          class="atlas-frow-main"
                          onClick={() => onOpenFolder({ id: sf.id, name: sf.name, path: sf.path, url: sf.url })}
                        >
                          <Icon name="folder" size={16} />
                          <span class="grow ellipsis">{sf.name}</span>
                          <span class="faint tiny">{sf.direct_files > 0 ? `${sf.direct_files}` : ''}</span>
                          <Icon name="chev" size={14} />
                        </button>
                        <a
                          class="icon-btn xs"
                          href={sf.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${sf.name} in Drive`}
                        >
                          <Icon name="external" size={13} />
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div class="rec-detail-k" style="margin-bottom:6px">Files ({listing.files.length})</div>
                {listing.files.length === 0 ? (
                  <p class="faint small">No files directly in this folder yet. Upload a PDF/photo or create a Doc above.</p>
                ) : (
                  <div class="atlas-flist">
                    {listing.files.map((f) => {
                      const k = kindBadge(f.kind)
                      return (
                        <div key={f.id} class="atlas-file-card">
                          <div class="row" style="gap:8px;align-items:flex-start">
                            <span class="rec-cat-pill" style={`--c:${k.color};flex-shrink:0`}>
                              <Icon name={k.icon} size={11} /> {k.label}
                            </span>
                            <div class="grow" style="min-width:0">
                              <a class="atlas-file-name" href={f.url} target="_blank" rel="noopener noreferrer">
                                {f.name}
                              </a>
                              <div class="faint tiny">
                                {relTime(f.updated_at)}
                                {f.size > 0 ? ` · ${fmtBytes(f.size)}` : ''}
                              </div>
                            </div>
                          </div>
                          <div class="row wrap" style="gap:6px;margin-top:8px">
                            <a class="btn ghost sm" href={f.url} target="_blank" rel="noopener noreferrer">
                              <Icon name="external" size={12} /> Open
                            </a>
                            <button
                              type="button"
                              class="btn ghost sm"
                              onClick={() => onSaveAsRecord(f)}
                            >
                              <Icon name="layers" size={12} /> Link as Record
                            </button>
                            <button
                              type="button"
                              class="btn ghost sm"
                              onClick={() => {
                                setMovingFile(f)
                                setMoveTargetId('')
                              }}
                            >
                              <Icon name="arrow" size={12} /> Move
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </>
          ) : null}

          <p class="faint tiny" style="margin-top:14px">
            Uploads (≤ 8 MB), new Docs, and moves automatically refresh <b>System &amp; Admin / System Index.md</b>. Zero auto-deletes.
          </p>
        </div>
      )}
    </Sheet>
  )
}

// ==================== REUSABLE DRIVE PICKER FOR RECORDS ====================

export function DriveFilePickerSheet({
  open,
  onClose,
  onPick,
}: {
  open: boolean
  onClose: () => void
  onPick: (picked: { name: string; location: string; link: string; category?: string }) => void
}) {
  const [tree, setTree] = useState<DriveTreePayload | null>(() => peekDriveTree())
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<DriveFileItem[] | null>(null)
  const [activeFolder, setActiveFolder] = useState<DriveFolderListing | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (!tree) {
      setBusy(true)
      fetchDriveTree()
        .then(setTree)
        .catch(() => {})
        .finally(() => setBusy(false))
    }
  }, [open])

  const recordFolders = useMemo(() => {
    if (!tree) return []
    const recs = tree.tree.children.find((c) => c.name === 'Records')
    return recs ? flattenFolders(recs) : flattenFolders(tree.tree)
  }, [tree])

  async function runSearch(e: Event) {
    e.preventDefault()
    if (query.trim().length < 2) {
      setResults(null)
      return
    }
    setBusy(true)
    try {
      setResults(await searchDrive(query))
      setActiveFolder(null)
    } catch (er) {
      toast((er as Error).message || 'Drive search failed', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function openFolder(id: string) {
    setBusy(true)
    setResults(null)
    try {
      setActiveFolder(await fetchDriveFolder(id))
    } catch (er) {
      toast((er as Error).message || 'Could not open folder', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Link from Ariadne Drive" drawer>
      <form class="row" style="gap:8px;margin-bottom:12px" onSubmit={runSearch}>
        <input
          class="input grow"
          placeholder="Search files in Ariadne…"
          value={query}
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
        />
        <button type="submit" class="btn primary sm" disabled={busy}>
          <Icon name="search" size={14} />
        </button>
      </form>

      {busy && <div class="center" style="padding:18px 0"><Spinner /></div>}

      {results && (
        <div style="margin-bottom:12px">
          <div class="row between" style="margin-bottom:6px">
            <span class="rec-detail-k">Search results ({results.length})</span>
            <button type="button" class="faint tiny" onClick={() => setResults(null)}>Clear</button>
          </div>
          {results.length === 0 ? (
            <p class="faint small">No matching files inside Ariadne.</p>
          ) : (
            <div class="atlas-flist">
              {results.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  class="atlas-pick-row"
                  onClick={() => {
                    onPick({
                      name: f.name.replace(/\.[^.]+$/, ''),
                      location: `Google Drive: ${f.path || 'Ariadne / Records'}`,
                      link: f.url,
                      category: guessCategoryFromPath(f.path),
                    })
                    onClose()
                  }}
                >
                  <Icon name={kindBadge(f.kind).icon} size={15} />
                  <div class="grow" style="min-width:0;text-align:left">
                    <div class="small w6 ellipsis">{f.name}</div>
                    <div class="faint tiny ellipsis">{f.path}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {activeFolder && (
        <div style="margin-bottom:14px">
          <div class="row between" style="margin-bottom:6px">
            <button type="button" class="btn ghost sm" onClick={() => setActiveFolder(null)}>
              <Icon name="back" size={14} /> Folders
            </button>
            <button
              type="button"
              class="btn sm primary"
              onClick={() => {
                onPick({
                  name: activeFolder.folder.name,
                  location: `Google Drive: ${activeFolder.folder.path}`,
                  link: activeFolder.folder.url,
                  category: guessCategoryFromPath(activeFolder.folder.path),
                })
                onClose()
              }}
            >
              Link this folder
            </button>
          </div>
          <div class="atlas-crumb" style="margin-bottom:8px">{activeFolder.folder.path}</div>
          <div class="atlas-flist">
            {activeFolder.folders.map((sf) => (
              <button key={sf.id} type="button" class="atlas-pick-row" onClick={() => openFolder(sf.id)}>
                <Icon name="folder" size={15} />
                <span class="grow ellipsis" style="text-align:left">{sf.name}</span>
                <Icon name="chev" size={14} />
              </button>
            ))}
            {activeFolder.files.map((f) => (
              <button
                key={f.id}
                type="button"
                class="atlas-pick-row"
                onClick={() => {
                  onPick({
                    name: f.name.replace(/\.[^.]+$/, ''),
                    location: `Google Drive: ${activeFolder.folder.path}`,
                    link: f.url,
                    category: guessCategoryFromPath(activeFolder.folder.path),
                  })
                  onClose()
                }}
              >
                <Icon name={kindBadge(f.kind).icon} size={15} />
                <div class="grow" style="min-width:0;text-align:left">
                  <div class="small w6 ellipsis">{f.name}</div>
                  <div class="faint tiny">{relTime(f.updated_at)}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {!activeFolder && !results && (
        <div class="atlas-flist">
          {recordFolders.map((f) => (
            <button key={f.id} type="button" class="atlas-pick-row" onClick={() => openFolder(f.id)}>
              <Icon name="folder" size={15} />
              <div class="grow" style="min-width:0;text-align:left">
                <div class="small w6 ellipsis">{f.path.replace(/^Ariadne\s*\/\s*Records\s*\/?\s*/, '') || 'Records (root)'}</div>
                <div class="faint tiny">{f.direct_files} direct file{f.direct_files === 1 ? '' : 's'}</div>
              </div>
              <Icon name="chev" size={14} />
            </button>
          ))}
        </div>
      )}
    </Sheet>
  )
}

// ==================== MAIN ATLAS VIEW ====================

export function Atlas({ hub }: { hub?: Hub }) {
  const drive = useStore((s) => s.drive)
  const [data, setData] = useState<DriveTreePayload | null>(() => peekDriveTree())
  const [loading, setLoading] = useState(!peekDriveTree())
  const [err, setErr] = useState('')
  const [mode, setMode] = useState<'map' | 'tree'>(() => (window.innerWidth < 680 ? 'tree' : 'map'))
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const [inspectFolder, setInspectFolder] = useState<{ id: string; name: string; path: string; url: string } | null>(null)
  const [query, setQuery] = useState('')
  const [searchRes, setSearchRes] = useState<DriveFileItem[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [rebuilding, setRebuilding] = useState(false)
  const [indexOpen, setIndexOpen] = useState(false)
  const [indexText, setIndexText] = useState<{ url: string; updated_at: string; content: string } | null>(null)
  const [inboxOpen, setInboxOpen] = useState(false)
  const [inboxDest, setInboxDest] = useState<Record<string, string>>({})
  const [triageBusy, setTriageBusy] = useState<string | null>(null)
  const [recordDraft, setRecordDraft] = useState<Partial<Rec> | null>(null)

  const loadTree = (force = false) => {
    setLoading(true)
    setErr('')
    fetchDriveTree(force)
      .then((payload) => {
        setData(payload)
        setExpandedIds((prev) => {
          if (prev.size > 0 && !force) return prev
          const init = new Set<string>([payload.tree.id])
          const recs = payload.tree.children.find((c) => c.name === 'Records')
          if (recs) init.add(recs.id)
          return init
        })
      })
      .catch((e) => setErr((e as Error).message || 'Could not load Ariadne Drive tree. Make sure Apps Script v4 is deployed and setupAutoSync() has been run.'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadTree(false)
  }, [])

  const allFolders = useMemo(() => (data ? flattenFolders(data.tree) : []), [data])
  const recordFolders = useMemo(() => allFolders.filter((f) => f.path.startsWith('Ariadne / Records')), [allFolders])

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const expandAllRecords = () => {
    if (!data) return
    const next = new Set<string>([data.tree.id])
    for (const f of allFolders) {
      if (f.depth <= 2) next.add(f.id)
    }
    setExpandedIds(next)
  }

  const collapseToPillars = () => {
    if (!data) return
    setExpandedIds(new Set([data.tree.id]))
  }

  async function doSearch(e: Event) {
    e.preventDefault()
    if (query.trim().length < 2) {
      setSearchRes(null)
      return
    }
    setSearching(true)
    try {
      setSearchRes(await searchDrive(query))
    } catch (er) {
      toast((er as Error).message || 'Search failed', 'error')
    } finally {
      setSearching(false)
    }
  }

  async function handleRebuildIndex() {
    setRebuilding(true)
    try {
      const res = await rebuildDriveIndex()
      haptic('success')
      toast(`System Index.md rebuilt (${res.inbox_count} in Inbox)`)
      loadTree(true)
    } catch (er) {
      toast((er as Error).message || 'Could not rebuild System Index.md', 'error')
    } finally {
      setRebuilding(false)
    }
  }

  async function openIndexViewer() {
    setIndexOpen(true)
    try {
      setIndexText(await readDriveIndex())
    } catch (er) {
      toast((er as Error).message || 'Could not read System Index.md', 'error')
    }
  }

  async function triageFile(file: DriveFileItem) {
    const targetId = inboxDest[file.id]
    if (!targetId) {
      toast('Choose a destination folder first', 'error')
      return
    }
    setTriageBusy(file.id)
    try {
      const res = await moveDriveFile(file.id, targetId)
      haptic('success')
      toast(`Filed to ${res.file.path || 'Records'} · System Index updated`)
      loadTree(true)
    } catch (er) {
      toast((er as Error).message || 'Could not move file', 'error')
    } finally {
      setTriageBusy(null)
    }
  }

  const saveFileAsRecord = (f: DriveFileItem) => {
    setInspectFolder(null)
    setRecordDraft({
      name: f.name.replace(/\.[^.]+$/, ''),
      category: guessCategoryFromPath(f.path),
      location: `Google Drive: ${f.path || 'Ariadne / Records'}`,
      link: f.url,
    })
  }

  const inboxCount = data?.inbox_files.length ?? drive?.inbox_count ?? 0
  const indexUpdated = data?.index?.updated_at ?? drive?.index_updated_at ?? null

  return (
    <div class="atlas-page">
      <PageHead
        hub={hub}
        title="Atlas"
        sub="Interactive Google Drive archive · My Drive › Ariadne"
        back="#/more"
        icon="branch"
        color="var(--orange)"
        action={
          <div class="row" style="gap:6px">
            <button type="button" class={`btn ghost sm ${rebuilding ? 'busy' : ''}`} disabled={rebuilding} onClick={handleRebuildIndex} title="Regenerate Ariadne / System & Admin / System Index.md">
              <Icon name="history" size={14} />
              <span class="hide-sm">{rebuilding ? 'Indexing…' : 'Rebuild Index'}</span>
            </button>
            {data?.tree.url && (
              <a class="btn primary sm" href={data.tree.url} target="_blank" rel="noopener noreferrer">
                <Icon name="external" size={14} />
                <span class="hide-sm">Drive</span>
              </a>
            )}
          </div>
        }
      />

      {/* Vault status & quick actions bar */}
      <div class="atlas-stats">
        <button type="button" class={`atlas-stat ${inboxCount > 0 ? 'warn' : ''}`} onClick={() => setInboxOpen(true)}>
          <Icon name="inbox" size={16} />
          <div>
            <b>{inboxCount} in Inbox</b>
            <span>{inboxCount > 0 ? 'Tap to triage into Records' : 'Inbox clear'}</span>
          </div>
        </button>
        <button type="button" class="atlas-stat" onClick={openIndexViewer}>
          <Icon name="note" size={16} />
          <div>
            <b>System Index.md</b>
            <span>{indexUpdated ? `Updated ${relTime(indexUpdated)}` : 'Tap to preview'}</span>
          </div>
        </button>
        {data && (
          <div class="atlas-stat static">
            <Icon name="folder" size={16} />
            <div>
              <b>{data.tree.total_folders} folders</b>
              <span>{data.tree.total_files.toLocaleString()} indexed files</span>
            </div>
          </div>
        )}
      </div>

      {/* Search + Mode Switcher */}
      <div class="atlas-toolbar">
        <form class="row grow" style="gap:6px;min-width:200px" onSubmit={doSearch}>
          <input
            class="input grow"
            style="border-radius:999px"
            placeholder="Search files across My Drive › Ariadne…"
            value={query}
            onInput={(e) => {
              const v = (e.target as HTMLInputElement).value
              setQuery(v)
              if (!v.trim()) setSearchRes(null)
            }}
          />
          <button type="submit" class="btn ghost sm" disabled={searching} aria-label="Search Drive">
            <Icon name="search" size={15} />
          </button>
        </form>
        <div class="row wrap" style="gap:6px">
          <div class="seg" role="tablist" aria-label="Atlas view mode">
            <button type="button" role="tab" aria-selected={mode === 'map'} class={mode === 'map' ? 'on' : ''} onClick={() => setMode('map')}>
              Mind Map
            </button>
            <button type="button" role="tab" aria-selected={mode === 'tree'} class={mode === 'tree' ? 'on' : ''} onClick={() => setMode('tree')}>
              Tree
            </button>
          </div>
          <button type="button" class="btn ghost sm" onClick={expandAllRecords} title="Expand top levels">
            Expand
          </button>
          <button type="button" class="btn ghost sm" onClick={collapseToPillars} title="Collapse to pillars">
            Collapse
          </button>
        </div>
      </div>

      {/* Live Drive search results */}
      {searchRes && (
        <section class="card soft" style="margin-bottom:14px">
          <div class="card-h">
            <h2>Search results for “{query}”</h2>
            <button type="button" class="btn ghost sm" onClick={() => { setSearchRes(null); setQuery('') }}>
              Clear
            </button>
          </div>
          {searchRes.length === 0 ? (
            <p class="faint small">No files found inside Ariadne.</p>
          ) : (
            <div class="atlas-flist">
              {searchRes.map((f) => {
                const k = kindBadge(f.kind)
                return (
                  <div key={f.id} class="atlas-file-card">
                    <div class="row" style="gap:8px;align-items:flex-start">
                      <span class="rec-cat-pill" style={`--c:${k.color};flex-shrink:0`}>
                        <Icon name={k.icon} size={11} /> {k.label}
                      </span>
                      <div class="grow" style="min-width:0">
                        <a class="atlas-file-name" href={f.url} target="_blank" rel="noopener noreferrer">
                          {f.name}
                        </a>
                        <div class="faint tiny ellipsis">{f.path} · {relTime(f.updated_at)}</div>
                      </div>
                      <button type="button" class="btn ghost sm" onClick={() => saveFileAsRecord(f)}>
                        Link Record
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* Main Mind Map or Tree */}
      {loading && !data ? (
        <div class="card center" style="padding:48px 16px">
          <Spinner />
          <p class="faint small" style="margin-top:12px">Mapping My Drive › Ariadne…</p>
        </div>
      ) : err && !data ? (
        <div class="card soft">
          <p class="err small" style="margin:0 0 10px">{err}</p>
          <button type="button" class="btn primary sm" onClick={() => loadTree(true)}>Retry</button>
        </div>
      ) : data ? (
        <>
          {mode === 'map' ? (
            <AtlasMindMap
              root={data.tree}
              selectedId={inspectFolder?.id ?? null}
              expandedIds={expandedIds}
              onToggleExpand={toggleExpand}
              onSelect={(n) => setInspectFolder({ id: n.id, name: n.name, path: n.path, url: n.url })}
            />
          ) : (
            <section class="card atlas-tree-card">
              <ul role="tree" aria-label="Ariadne Drive Archive" class="atlas-tree">
                <AtlasTreeBranch
                  node={data.tree}
                  selectedId={inspectFolder?.id ?? null}
                  expandedIds={expandedIds}
                  onToggleExpand={toggleExpand}
                  onSelect={(n) => setInspectFolder({ id: n.id, name: n.name, path: n.path, url: n.url })}
                />
              </ul>
            </section>
          )}

          {/* Root workspace files (Ariadne DB + Ariadne System Overview) */}
          {data.root_files.length > 0 && (
            <section class="card" style="margin-top:14px">
              <div class="card-h">
                <h2>Root workspace files</h2>
                <span class="faint tiny">My Drive › Ariadne</span>
              </div>
              <div class="row wrap" style="gap:8px">
                {data.root_files.map((f) => {
                  const k = kindBadge(f.kind)
                  return (
                    <a key={f.id} class="btn ghost sm" href={f.url} target="_blank" rel="noopener noreferrer">
                      <Icon name={k.icon} size={14} /> {f.name}
                      <Icon name="external" size={12} />
                    </a>
                  )
                })}
                {data.index && (
                  <a class="btn ghost sm" href={data.index.url} target="_blank" rel="noopener noreferrer">
                    <Icon name="note" size={14} /> System Index.md
                    <Icon name="external" size={12} />
                  </a>
                )}
              </div>
            </section>
          )}
        </>
      ) : null}

      {/* Folder Inspector Drawer */}
      <FolderInspectorSheet
        folderRef={inspectFolder}
        allFolders={allFolders}
        onClose={() => setInspectFolder(null)}
        onOpenFolder={(f) => setInspectFolder(f)}
        onSaveAsRecord={saveFileAsRecord}
        onMutated={() => loadTree(true)}
      />

      {/* Inbox Triage Drawer */}
      <Sheet open={inboxOpen} onClose={() => setInboxOpen(false)} title={`Ariadne Inbox (${inboxCount})`} drawer>
        <p class="faint small" style="margin:-4px 0 14px">
          Weekly Mac sweeps and manual drops land in <b>Ariadne / Inbox</b>. File them into <b>Records</b> below — files are moved safely, never auto-deleted, and <b>System Index.md</b> updates automatically.
        </p>
        {data?.inbox_files && data.inbox_files.length > 0 ? (
          <div class="atlas-flist">
            {data.inbox_files.map((f) => {
              const k = kindBadge(f.kind)
              return (
                <div key={f.id} class="atlas-file-card">
                  <div class="row" style="gap:8px;align-items:flex-start;margin-bottom:8px">
                    <span class="rec-cat-pill" style={`--c:${k.color};flex-shrink:0`}>
                      <Icon name={k.icon} size={11} /> {k.label}
                    </span>
                    <div class="grow" style="min-width:0">
                      <a class="atlas-file-name" href={f.url} target="_blank" rel="noopener noreferrer">
                        {f.name}
                      </a>
                      <div class="faint tiny">{relTime(f.updated_at)}{f.size ? ` · ${fmtBytes(f.size)}` : ''}</div>
                    </div>
                  </div>
                  <div class="row" style="gap:6px">
                    <select
                      class="input grow"
                      aria-label={`Destination folder for ${f.name}`}
                      value={inboxDest[f.id] ?? ''}
                      onChange={(e) => setInboxDest({ ...inboxDest, [f.id]: (e.target as HTMLSelectElement).value })}
                    >
                      <option value="">File into Records…</option>
                      {recordFolders.map((rf) => (
                        <option key={rf.id} value={rf.id}>
                          {rf.path.replace(/^Ariadne\s*\/\s*Records\s*\/?\s*/, '') || 'Records (root)'}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      class="btn primary sm"
                      disabled={!inboxDest[f.id] || triageBusy === f.id}
                      onClick={() => triageFile(f)}
                    >
                      {triageBusy === f.id ? 'Filing…' : 'File'}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <p class="muted small">Inbox is empty — everything is filed.</p>
        )}
      </Sheet>

      {/* System Index.md Preview Sheet */}
      <Sheet open={indexOpen} onClose={() => setIndexOpen(false)} title="System Index.md" wide>
        {indexText ? (
          <>
            <div class="row between wrap" style="gap:8px;margin-bottom:10px">
              <span class="faint tiny">Updated {relTime(indexText.updated_at)}</span>
              <div class="row" style="gap:6px">
                <button type="button" class="btn ghost sm" disabled={rebuilding} onClick={handleRebuildIndex}>
                  <Icon name="history" size={13} /> {rebuilding ? 'Indexing…' : 'Rebuild now'}
                </button>
                <a class="btn primary sm" href={indexText.url} target="_blank" rel="noopener noreferrer">
                  <Icon name="external" size={13} /> Open in Drive
                </a>
              </div>
            </div>
            <pre class="atlas-index-pre">{indexText.content}</pre>
          </>
        ) : (
          <div class="center" style="padding:28px 0"><Spinner /></div>
        )}
      </Sheet>

      {/* Create Record directly from any Drive file */}
      <RecordEditor rec={recordDraft} onClose={() => setRecordDraft(null)} />
    </div>
  )
}
