import { Fragment } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  createDriveDoc,
  fetchDriveFolder,
  fetchDriveTree,
  flattenFolders,
  fmtBytes,
  moveDriveFile,
  peekDriveFolder,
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
import { refreshThreadAnchors, setThreadBase } from '../thread/store'

function kindBadge(kind: DriveFileItem['kind']): { label: string; color: string; icon: string } {
  switch (kind) {
    case 'doc':
      return { label: 'Doc', color: 'var(--sky)', icon: 'note' }
    case 'sheet':
      return { label: 'Sheet', color: 'var(--mint)', icon: 'layers' }
    case 'slides':
      return { label: 'Slides', color: 'var(--gold-text)', icon: 'layers' }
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
  if (p.includes('education') || p.includes('university') || p.includes('college') || p.includes('school') || p.includes('scholarship')) return 'school'
  return 'other'
}

// ==================== FOLDER INSPECTOR DRAWER ====================

function FolderInspectorSheet({
  folderRef,
  initialMoveFile,
  allFolders,
  onClose,
  onOpenFolder,
  onSaveAsRecord,
  onMutated,
}: {
  folderRef: { id: string; name: string; path: string; url: string } | null
  initialMoveFile?: DriveFileItem | null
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
  const reqIdRef = useRef(0)

  const reload = (id: string, force = false) => {
    const reqId = ++reqIdRef.current
    const cached = force ? null : peekDriveFolder(id)
    if (cached) {
      setListing(cached)
      setLoading(false)
    } else {
      setLoading(true)
    }
    setErr('')
    fetchDriveFolder(id, undefined, { force, revalidate: true })
      .then((res) => {
        if (reqId === reqIdRef.current) setListing(res)
      })
      .catch((e) => {
        if (reqId === reqIdRef.current && !cached) setErr((e as Error).message || 'Could not load folder')
      })
      .finally(() => {
        if (reqId === reqIdRef.current) setLoading(false)
      })
  }

  useEffect(() => {
    if (!folderRef) {
      reqIdRef.current++
      setListing(null)
      setCreatingDoc(false)
      setMovingFile(null)
      setMoveTargetId('')
      return
    }
    setMovingFile(initialMoveFile ?? null)
    setMoveTargetId('')
    reload(folderRef.id)
    return () => {
      reqIdRef.current++
    }
  }, [folderRef?.id, initialMoveFile?.id])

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
      toast(`Uploaded “${res.file.name}”`)
      reload(folderRef.id, true)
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
      toast(`Created “${res.file.name}”`)
      setDocTitle('')
      setDocBody('')
      setCreatingDoc(false)
      reload(folderRef.id, true)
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
      toast(`Moved to ${res.file.path || 'folder'}`)
      setMovingFile(null)
      reload(folderRef.id, true)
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
                  {busy ? 'Creating…' : 'Create'}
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
                  {busy ? 'Moving…' : 'Move'}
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
                  <p class="faint small">No files in this folder.</p>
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
  const [treeErr, setTreeErr] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<DriveFileItem[] | null>(null)
  const [activeFolder, setActiveFolder] = useState<DriveFolderListing | null>(null)
  const [busy, setBusy] = useState(false)

  const loadPickerTree = (silent = false) => {
    if (!silent) setBusy(true)
    setTreeErr('')
    fetchDriveTree(false, { revalidate: true })
      .then(setTree)
      .catch((e) => {
        if (!silent) setTreeErr((e as Error).message || 'Could not load Drive folders.')
      })
      .finally(() => setBusy(false))
  }

  useEffect(() => {
    if (!open) return
    const cached = peekDriveTree()
    if (cached && !tree) setTree(cached)
    loadPickerTree(!!(cached || tree))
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
    const cached = peekDriveFolder(id)
    setResults(null)
    if (cached) {
      setActiveFolder(cached)
      setBusy(false)
    } else {
      setBusy(true)
    }
    try {
      setActiveFolder(await fetchDriveFolder(id, undefined, { revalidate: true }))
    } catch (er) {
      if (!cached) toast((er as Error).message || 'Could not open folder', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Link from Ariadne Drive" drawer>
      <form class="row" style="gap:8px;margin-bottom:12px" onSubmit={runSearch}>
        <input
          class="input grow"
          aria-label="Search Drive files"
          placeholder="Search files in Ariadne…"
          value={query}
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
        />
        <button type="submit" class="btn primary sm" disabled={busy} aria-label="Search Drive">
          <Icon name="search" size={14} />
        </button>
      </form>

      {busy && <div class="center" style="padding:18px 0"><Spinner /></div>}
      {treeErr && !tree && !busy && (
        <div class="alert-banner" style="flex-direction:column;align-items:flex-start;gap:8px">
          <p class="err small" style="margin:0">{treeErr}</p>
          <button type="button" class="btn primary sm" onClick={() => loadPickerTree(false)}>Retry</button>
        </div>
      )}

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

// ==================== MAIN ATLAS VIEW (v5 Progressive Horizontal Mind Map) ====================

type MiniFolder = { id: string; name: string; path: string; url: string; direct_files: number; children: MiniFolder[] }

function toMiniTree(n: DriveFolderNode): MiniFolder {
  return {
    id: n.id,
    name: n.name,
    path: n.path,
    url: n.url,
    direct_files: n.total_files,
    children: (n.children ?? []).map(toMiniTree),
  }
}

function buildColumnData(
  root: MiniFolder,
  selectedIds: string[],
  folderCache: Record<string, DriveFolderListing>,
): { trail: MiniFolder[]; columns: { depth: number; label: string; items: MiniFolder[]; activeId: string | null }[] } {
  const trail: MiniFolder[] = [root]
  const columns: { depth: number; label: string; items: MiniFolder[]; activeId: string | null }[] = []

  // First column: top-level pillars under Archive root
  const firstActive = selectedIds[1] ?? null
  columns.push({
    depth: 1,
    label: 'Archive',
    items: root.children,
    activeId: firstActive,
  })

  let curParent = root
  for (let i = 1; i < selectedIds.length; i++) {
    const targetId = selectedIds[i]!
    const cachedKids = folderCache[curParent.id]?.folders?.map((f) => ({
      id: f.id,
      name: f.name,
      path: f.path,
      url: f.url,
      direct_files: f.direct_files,
      children: [],
    }))
    const pool = curParent.children.length > 0 ? curParent.children : (cachedKids ?? [])
    const match = pool.find((c) => c.id === targetId)
    if (!match) break
    trail.push(match)
    curParent = match

    const leafCached = folderCache[match.id]?.folders?.map((f) => ({
      id: f.id,
      name: f.name,
      path: f.path,
      url: f.url,
      direct_files: f.direct_files,
      children: [],
    }))
    const nextItems = match.children.length > 0 ? match.children : (leafCached ?? [])
    if (nextItems.length > 0) {
      columns.push({
        depth: i + 1,
        label: match.name,
        items: nextItems,
        activeId: selectedIds[i + 1] ?? null,
      })
    }
  }

  return { trail, columns }
}

function defaultSelectedIds(payload: DriveTreePayload | null): string[] {
  if (!payload) return []
  const recs = payload.tree.children.find((c) => c.name === 'Records')
  const edu = recs?.children.find((c) => c.name === 'Education')
  if (recs && edu) return [payload.tree.id, recs.id, edu.id]
  if (recs) return [payload.tree.id, recs.id]
  return [payload.tree.id]
}

export function Atlas({ hub }: { hub?: Hub }) {
  const drive = useStore((s) => s.drive)
  const initialTree = useMemo(() => peekDriveTree(), [])
  const [data, setData] = useState<DriveTreePayload | null>(initialTree)
  const [loading, setLoading] = useState(!initialTree)
  const [err, setErr] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>(() => defaultSelectedIds(initialTree))
  const [folderCache, setFolderCache] = useState<Record<string, DriveFolderListing>>(() => {
    const ids = defaultSelectedIds(initialTree)
    const leafId = ids[ids.length - 1]
    if (!leafId) return {}
    const cached = peekDriveFolder(leafId)
    return cached ? { [leafId]: cached } : {}
  })
  const [cacheEpoch, setCacheEpoch] = useState(0)
  const [leafBusy, setLeafBusy] = useState(false)
  const [leafErr, setLeafErr] = useState('')
  const [inspectFolder, setInspectFolder] = useState<{ id: string; name: string; path: string; url: string } | null>(null)
  const [inspectMoveFile, setInspectMoveFile] = useState<DriveFileItem | null>(null)
  const [query, setQuery] = useState('')
  const [searchRes, setSearchRes] = useState<DriveFileItem[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [rebuilding, setRebuilding] = useState(false)
  const [indexOpen, setIndexOpen] = useState(false)
  const [indexText, setIndexText] = useState<{ url: string; updated_at: string; content: string } | null>(null)
  const [indexErr, setIndexErr] = useState('')
  const [inboxOpen, setInboxOpen] = useState(false)
  const [inboxDest, setInboxDest] = useState<Record<string, string>>({})
  const [triageBusy, setTriageBusy] = useState<string | null>(null)
  const [recordDraft, setRecordDraft] = useState<Partial<Rec> | null>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const scrollRafRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (scrollRafRef.current != null) cancelAnimationFrame(scrollRafRef.current)
    }
  }, [])

  const handleColumnsScroll = () => {
    if (scrollRafRef.current != null) return
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null
      refreshThreadAnchors()
    })
  }

  const miniRoot = useMemo(() => (data ? toMiniTree(data.tree) : null), [data])

  const loadTree = (force = false) => {
    const hasData = !!data
    if (!hasData) setLoading(true)
    setErr('')
    fetchDriveTree(force, { revalidate: true })
      .then((payload) => {
        setData(payload)
        if (force) {
          setFolderCache({})
          setCacheEpoch((n) => n + 1)
        }
        setSelectedIds((prev) => {
          if (prev.length > 0 && !force) return prev
          return defaultSelectedIds(payload)
        })
      })
      .catch((e) => {
        const msg = (e as Error).message || 'Could not load Drive tree.'
        if (!hasData) setErr(msg)
        else if (force) toast(msg, 'error')
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadTree(false)
  }, [])

  const { trail, columns } = useMemo(() => {
    if (!miniRoot) return { trail: [] as MiniFolder[], columns: [] }
    return buildColumnData(miniRoot, selectedIds, folderCache)
  }, [miniRoot, selectedIds, folderCache])

  const activeLeaf = trail[trail.length - 1] ?? null
  const activeLeafListing = activeLeaf ? folderCache[activeLeaf.id] ?? null : null

  // SWR: hydrate files immediately from localStorage cache, then refresh in background
  useEffect(() => {
    if (!activeLeaf) return
    const mem = folderCache[activeLeaf.id]
    const stored = cacheEpoch === 0 ? (mem ?? peekDriveFolder(activeLeaf.id)) : mem
    if (stored && !mem) {
      setFolderCache((prev) => (prev[activeLeaf.id] ? prev : { ...prev, [activeLeaf.id]: stored }))
    }
    let alive = true
    setLeafBusy(!stored)
    setLeafErr('')
    fetchDriveFolder(activeLeaf.id, activeLeaf.path, { revalidate: true, force: cacheEpoch > 0 })
      .then((res) => {
        if (!alive) return
        setFolderCache((prev) => ({ ...prev, [activeLeaf.id]: res }))
      })
      .catch((e) => {
        if (!alive) return
        if (!stored) setLeafErr((e as Error).message || 'Could not load folder contents.')
      })
      .finally(() => {
        if (alive) setLeafBusy(false)
      })
    return () => {
      alive = false
    }
  }, [activeLeaf?.id, cacheEpoch])

  // Drive the persistent living calligraphic gold Thread along the visible mind-map path!
  const visiblePathIds = useMemo(() => trail.slice(1).map((n) => n.id), [trail])
  useEffect(() => {
    const key = `atlas:${visiblePathIds.join('>') || 'root'}`
    setThreadBase({
      role: 'atlas',
      key,
      atlasPath: visiblePathIds.length > 0 ? visiblePathIds : ['root'],
    })
    requestAnimationFrame(() => refreshThreadAnchors())
  }, [visiblePathIds.join('>')])

  // Auto-scroll rightmost column gently into view when drilling deeper
  useEffect(() => {
    const sc = scrollerRef.current
    if (!sc) return
    sc.scrollTo({ left: sc.scrollWidth, behavior: 'smooth' })
  }, [selectedIds.length])

  const allFolders = useMemo(() => (data ? flattenFolders(data.tree) : []), [data])
  const recordFolders = useMemo(() => allFolders.filter((f) => f.path.startsWith('Ariadne / Records')), [allFolders])

  const selectNodeAtDepth = (depthIdx: number, node: MiniFolder) => {
    haptic()
    setSelectedIds((prev) => {
      const next = prev.slice(0, depthIdx)
      next.push(node.id)
      return next
    })
  }

  const pan = (dir: -1 | 1) => {
    scrollerRef.current?.scrollBy({ left: dir * 240, behavior: 'smooth' })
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
      toast(`Index refreshed (${res.inbox_count} in Inbox)`)
      loadTree(true)
    } catch (er) {
      toast((er as Error).message || 'Could not rebuild index', 'error')
    } finally {
      setRebuilding(false)
    }
  }

  async function openIndexViewer() {
    setIndexOpen(true)
    setIndexText(null)
    setIndexErr('')
    try {
      setIndexText(await readDriveIndex())
    } catch (er) {
      setIndexErr((er as Error).message || 'Could not load index.')
    }
  }

  async function triageFile(file: DriveFileItem) {
    const targetId = inboxDest[file.id]
    if (!targetId) {
      toast('Choose a folder first', 'error')
      return
    }
    setTriageBusy(file.id)
    try {
      const res = await moveDriveFile(file.id, targetId)
      haptic('success')
      toast(`Filed to ${res.file.path || 'Records'}`)
      loadTree(true)
    } catch (er) {
      toast((er as Error).message || 'Could not move file', 'error')
    } finally {
      setTriageBusy(null)
    }
  }

  const saveFileAsRecord = (f: DriveFileItem) => {
    setInspectFolder(null)
    setInspectMoveFile(null)
    setRecordDraft({
      name: f.name.replace(/\.[^.]+$/, ''),
      category: guessCategoryFromPath(f.path),
      location: `Google Drive: ${f.path || 'Ariadne / Records'}`,
      link: f.url,
    })
  }

  const openLeafInspector = (moveFile?: DriveFileItem) => {
    if (!activeLeaf) return
    setInspectMoveFile(moveFile ?? null)
    setInspectFolder({ id: activeLeaf.id, name: activeLeaf.name, path: activeLeaf.path, url: activeLeaf.url })
  }

  const inboxCount = data?.inbox_files.length ?? drive?.inbox_count ?? 0

  return (
    <div class="atlas-v5">
      <PageHead
        hub={hub}
        title="Atlas"
        back="#/more"
        icon="branch"
        color="var(--gold)"
        threadHeader={false}
        action={
          <div class="row" style="gap:6px">
            {inboxCount > 0 && (
              <button type="button" class="btn ghost sm" onClick={() => setInboxOpen(true)}>
                <Icon name="inbox" size={14} /> Inbox ({inboxCount})
              </button>
            )}
            <button type="button" class="btn primary sm" onClick={() => openLeafInspector()} disabled={!activeLeaf}>
              <Icon name="plus" size={14} /> Upload
            </button>
            <button type="button" class="icon-btn sm" onClick={openIndexViewer} title="Archive index" aria-label="Archive index">
              <Icon name="note" size={16} />
            </button>
            {data?.tree.url && (
              <a class="icon-btn sm" href={data.tree.url} target="_blank" rel="noopener noreferrer" title="Open Drive" aria-label="Open Drive">
                <Icon name="external" size={16} />
              </a>
            )}
          </div>
        }
      />

      {/* Search + Breadcrumbs + Horizontal Pan */}
      <div class="atlas-v5-bar">
        <div class="atlas-v5-crumbs" aria-label="Folder path">
          {trail.map((node, idx) => (
            <Fragment key={node.id}>
              {idx > 0 && <span class="atlas-v5-sep">›</span>}
              <button
                type="button"
                class={`atlas-v5-crumb ${idx === trail.length - 1 ? 'on' : ''}`}
                onClick={() => setSelectedIds(trail.slice(0, idx + 1).map((n) => n.id))}
              >
                {idx === 0 ? 'Archive' : node.name}
              </button>
            </Fragment>
          ))}
        </div>
        <div class="row" style="gap:6px;flex-shrink:0">
          <button type="button" class="atlas-pan-btn" aria-label="Pan left" onClick={() => pan(-1)}>‹</button>
          <button type="button" class="atlas-pan-btn" aria-label="Pan right" onClick={() => pan(1)}>›</button>
        </div>
      </div>

      <form class="row" style="gap:6px" onSubmit={doSearch}>
        <input
          class="input grow"
          aria-label="Search files"
          style="border-radius:999px;min-height:40px"
          placeholder="Search files…"
          value={query}
          onInput={(e) => {
            const v = (e.target as HTMLInputElement).value
            setQuery(v)
            if (!v.trim()) setSearchRes(null)
          }}
        />
        <button type="submit" class="btn ghost sm" disabled={searching} aria-label="Search">
          <Icon name="search" size={15} />
        </button>
      </form>

      {/* Search results */}
      {searchRes && (
        <section class="card soft">
          <div class="card-h">
            <h2>Results ({searchRes.length})</h2>
            <button type="button" class="btn ghost sm" onClick={() => { setSearchRes(null); setQuery('') }}>Clear</button>
          </div>
          {searchRes.length === 0 ? (
            <p class="faint small">No matching files.</p>
          ) : (
            <div style="display:grid;gap:8px">
              {searchRes.map((f) => {
                const k = kindBadge(f.kind)
                return (
                  <div key={f.id} class="atlas-file-card">
                    <div class="af-top">
                      <Icon name={k.icon} size={14} />
                      <a class="af-name" href={f.url} target="_blank" rel="noopener noreferrer">{f.name}</a>
                      <button type="button" class="btn ghost sm" onClick={() => saveFileAsRecord(f)}>Link Record</button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* Progressive Horizontal Mind Map (Desktop AND iPhone) */}
      {loading && !data ? (
        <div class="card center" style="padding:48px 16px"><Spinner /></div>
      ) : err && !data ? (
        <div class="card soft">
          <p class="err small" style="margin:0 0 10px">{err}</p>
          <button type="button" class="btn primary sm" onClick={() => loadTree(true)}>Retry</button>
        </div>
      ) : data ? (
        <div
          ref={scrollerRef}
          class="atlas-columns-scroll"
          onScroll={handleColumnsScroll}
        >
          {columns.map((col) => (
            <div key={`${col.depth}-${col.label}`} class="atlas-col">
              <div class="atlas-col-label">{col.label}</div>
              {col.items.map((item) => {
                const active = col.activeId === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-atlas-node={item.id}
                    class={`atlas-node ${active ? 'active' : ''}`}
                    onClick={() => selectNodeAtDepth(col.depth, item)}
                  >
                    <span class="an-name">{item.name}</span>
                    <span class="an-meta">{item.direct_files > 0 ? item.direct_files : '›'}</span>
                  </button>
                )
              })}
            </div>
          ))}

          {/* Rightmost live files panel for the currently selected folder */}
          {activeLeaf && (
            <div class="atlas-files-col" data-atlas-node={`files-${activeLeaf.id}`}>
              <div class="row between" style="gap:6px">
                <div style="min-width:0">
                  <div class="atlas-col-label" style="padding:0">Files</div>
                  <div class="small" style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{activeLeaf.name}</div>
                </div>
                <button type="button" class="btn ghost sm" onClick={() => openLeafInspector()}>
                  Manage
                </button>
              </div>
              {leafBusy && !activeLeafListing ? (
                <div class="center" style="padding:18px 0"><Spinner /></div>
              ) : leafErr && !activeLeafListing ? (
                <div style="display:grid;gap:8px;padding:6px 0">
                  <p class="err tiny" style="margin:0">{leafErr}</p>
                  <button type="button" class="btn sm" onClick={() => setCacheEpoch((n) => n + 1)}>
                    Retry
                  </button>
                </div>
              ) : activeLeafListing && activeLeafListing.files.length > 0 ? (
                activeLeafListing.files.map((f) => {
                  const k = kindBadge(f.kind)
                  return (
                    <div key={f.id} class="atlas-file-card">
                      <div class="af-top">
                        <Icon name={k.icon} size={14} />
                        <span class="af-name" title={f.name}>{f.name}</span>
                      </div>
                      <div class="af-actions">
                        <a href={f.url} target="_blank" rel="noopener noreferrer">Open</a>
                        <button type="button" onClick={() => saveFileAsRecord(f)}>+ Record</button>
                        <button type="button" onClick={() => openLeafInspector(f)}>Move</button>
                      </div>
                    </div>
                  )
                })
              ) : (
                <p class="faint small" style="padding:4px 0">No direct files here.</p>
              )}
              <div class="row" style="gap:6px;margin-top:4px">
                <button type="button" class="btn primary sm grow" onClick={() => openLeafInspector()}>
                  + Upload / Doc
                </button>
                <a class="btn ghost sm" href={activeLeaf.url} target="_blank" rel="noopener noreferrer">Drive</a>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Minimal footer utility links */}
      {data && (
        <div class="row between" style="gap:8px;padding:0 4px;justify-content:flex-end">
          <span class="faint tiny">{data.tree.total_folders} folders · {data.tree.total_files.toLocaleString()} files</span>
        </div>
      )}

      {/* Folder Inspector Drawer (handles Uploads, New Google Docs & Moves with zero deletes) */}
      <FolderInspectorSheet
        folderRef={inspectFolder}
        initialMoveFile={inspectMoveFile}
        allFolders={allFolders}
        onClose={() => {
          setInspectFolder(null)
          setInspectMoveFile(null)
        }}
        onOpenFolder={(f) => {
          setInspectMoveFile(null)
          setInspectFolder(f)
        }}
        onSaveAsRecord={saveFileAsRecord}
        onMutated={() => loadTree(true)}
      />

      {/* Inbox Triage Drawer */}
      <Sheet open={inboxOpen} onClose={() => setInboxOpen(false)} title={`Inbox (${inboxCount})`} drawer>
        {data?.inbox_files && data.inbox_files.length > 0 ? (
          <div style="display:grid;gap:10px">
            {data.inbox_files.map((f) => {
              const k = kindBadge(f.kind)
              return (
                <div key={f.id} class="atlas-file-card">
                  <div class="row" style="gap:8px;align-items:flex-start;margin-bottom:6px">
                    <span class="rec-cat-pill" style={`--c:${k.color};flex-shrink:0`}>
                      <Icon name={k.icon} size={11} /> {k.label}
                    </span>
                    <div class="grow" style="min-width:0">
                      <a class="af-name" href={f.url} target="_blank" rel="noopener noreferrer">{f.name}</a>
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
                      <option value="">File into…</option>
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
          <p class="muted small">Inbox clear.</p>
        )}
      </Sheet>

      {/* System Index.md Preview Sheet */}
      <Sheet open={indexOpen} onClose={() => setIndexOpen(false)} title="System Index" wide>
        {indexErr ? (
          <div style="display:grid;gap:10px;padding:12px 0">
            <p class="err small" style="margin:0">{indexErr}</p>
            <button type="button" class="btn primary sm" onClick={openIndexViewer}>
              Retry
            </button>
          </div>
        ) : indexText ? (
          <>
            <div class="row between wrap" style="gap:8px;margin-bottom:10px">
              <span class="faint tiny">Updated {relTime(indexText.updated_at)}</span>
              <div class="row" style="gap:6px">
                <button type="button" class="btn ghost sm" disabled={rebuilding} onClick={handleRebuildIndex}>
                  <Icon name="history" size={13} /> {rebuilding ? 'Indexing…' : 'Rebuild'}
                </button>
                <a class="btn primary sm" href={indexText.url} target="_blank" rel="noopener noreferrer">
                  <Icon name="external" size={13} /> Open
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

