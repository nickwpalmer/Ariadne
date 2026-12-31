/**
 * Client API & demo fixtures for Ariadne's unified Google Drive archive (My Drive / Ariadne/),
 * System Index.md auto-regeneration, direct uploads, Inbox triage, and yearly Journal Docs.
 *
 * Guardrail: Zero destructive / delete endpoints. All mutations either create, upload, or move
 * inside Ariadne/ and trigger System Index.md regeneration on the backend.
 */
import {
  cacheDriveFolder,
  cacheDriveTree,
  clearDriveStorageCaches,
  readCachedDriveFolder,
  readCachedDriveTree,
  removeCachedDriveFolder,
} from './cache'
import { STAGE, gasCall } from './gas'
import { detroitYear } from './dates'
import { getState, setState } from './store'
import type { DriveFileItem, DriveFolderNode, DriveSummary, DriveTreePayload, JournalDocInfo } from './types'

export type DriveFolderListing = {
  folder: { id: string; name: string; path: string; url: string }
  folders: { id: string; name: string; url: string; path: string; direct_files: number; updated_at: string }[]
  files: DriveFileItem[]
}

const MAX_CLIENT_UPLOAD_BYTES = 8 * 1024 * 1024

// Synthetic demo archive matching Ariadne's architecture (strictly zero personal data)
function demoTreePayload(): DriveTreePayload {
  const now = new Date().toISOString()
  const mk = (id: string, name: string, path: string, depth: number, direct: number, children: DriveFolderNode[] = []): DriveFolderNode => ({
    id,
    name,
    path,
    url: `https://drive.google.com/drive/folders/${id}`,
    depth,
    direct_files: direct,
    total_files: direct + children.reduce((s, c) => s + c.total_files, 0),
    total_folders: children.reduce((s, c) => s + 1 + c.total_folders, 0),
    children,
  })

  const records = mk('demo-records', 'Records', 'Ariadne / Records', 1, 0, [
    mk('demo-edu', 'Education', 'Ariadne / Records / Education', 2, 0, [
      mk('demo-uni', 'University', 'Ariadne / Records / Education / University', 3, 0, [
        mk('demo-fall', 'Fall Semester', 'Ariadne / Records / Education / University / Fall Semester', 4, 0, [
          mk('demo-c101', 'Course 101', 'Ariadne / Records / Education / University / Fall Semester / Course 101', 5, 3),
          mk('demo-c204', 'Course 204', 'Ariadne / Records / Education / University / Fall Semester / Course 204', 5, 4),
          mk('demo-c310', 'Course 310', 'Ariadne / Records / Education / University / Fall Semester / Course 310', 5, 2),
        ]),
        mk('demo-win', 'Winter Semester', 'Ariadne / Records / Education / University / Winter Semester', 4, 0, [
          mk('demo-c220', 'Course 220', 'Ariadne / Records / Education / University / Winter Semester / Course 220', 5, 2),
          mk('demo-c340', 'Course 340', 'Ariadne / Records / Education / University / Winter Semester / Course 340', 5, 1),
        ]),
      ]),
      mk('demo-cc', 'Community College', 'Ariadne / Records / Education / Community College', 3, 0, [
        mk('demo-sum', 'Summer Term', 'Ariadne / Records / Education / Community College / Summer Term', 4, 2),
        mk('demo-pre', 'Prerequisites', 'Ariadne / Records / Education / Community College / Prerequisites', 4, 5),
      ]),
      mk('demo-self', 'Self-Study', 'Ariadne / Records / Education / Self-Study', 3, 9),
      mk('demo-aid', 'Scholarships & Grants', 'Ariadne / Records / Education / Scholarships & Grants', 3, 4),
    ]),
    mk('demo-health', 'Health & Medical', 'Ariadne / Records / Health & Medical', 2, 0, [
      mk('demo-hins', 'Health Insurance', 'Ariadne / Records / Health & Medical / Health Insurance', 3, 3),
      mk('demo-med', 'Medical Records', 'Ariadne / Records / Health & Medical / Medical Records', 3, 6),
      mk('demo-dent', 'Dental', 'Ariadne / Records / Health & Medical / Dental', 3, 2),
    ]),
    mk('demo-home', 'Home & Auto', 'Ariadne / Records / Home & Auto', 2, 0, [
      mk('demo-housing', 'Housing', 'Ariadne / Records / Home & Auto / Housing', 3, 4),
      mk('demo-veh', 'Auto', 'Ariadne / Records / Home & Auto / Auto', 3, 5),
    ]),
    mk('demo-id', 'Identity & Legal', 'Ariadne / Records / Identity & Legal', 2, 0, [
      mk('demo-cred', 'Credentials', 'Ariadne / Records / Identity & Legal / Credentials', 3, 4),
      mk('demo-leg', 'Legal & Business', 'Ariadne / Records / Identity & Legal / Legal & Business', 3, 3),
    ]),
    mk('demo-fin', 'Finance', 'Ariadne / Records / Finance', 2, 0, [
      mk('demo-bank', 'Banking', 'Ariadne / Records / Finance / Banking', 3, 4),
      mk('demo-tax', 'Taxes', 'Ariadne / Records / Finance / Taxes', 3, 6),
    ]),
    mk('demo-work', 'Work', 'Ariadne / Records / Work', 2, 5),
    mk('demo-maker', 'Projects & Maker', 'Ariadne / Records / Projects & Maker', 2, 0, [
      mk('demo-cad', 'Hardware & CAD', 'Ariadne / Records / Projects & Maker / Hardware & CAD', 3, 8),
    ]),
    mk('demo-j', 'Journal', 'Ariadne / Records / Journal', 2, 1),
    mk('demo-ref', 'Reference & Captures', 'Ariadne / Records / Reference & Captures', 2, 3),
  ])

  const tree = mk('demo-root', 'Ariadne', 'Ariadne', 0, 2, [
    mk('demo-inbox', 'Inbox', 'Ariadne / Inbox', 1, 2),
    records,
    mk('demo-lib', 'Libraries', 'Ariadne / Libraries', 1, 0, [
      mk('demo-arch', 'Personal Archives', 'Ariadne / Libraries / Personal Archives', 2, 4),
    ]),
    mk('demo-sys', 'System & Admin', 'Ariadne / System & Admin', 1, 2),
  ])

  return {
    tree,
    root_files: [
      { id: 'demo-db', name: 'Ariadne DB', mimeType: 'application/vnd.google-apps.spreadsheet', kind: 'sheet', url: 'https://docs.google.com/spreadsheets/d/demo/edit', size: 0, updated_at: now, path: 'Ariadne' },
      { id: 'demo-ov', name: 'Ariadne System Overview', mimeType: 'application/vnd.google-apps.document', kind: 'doc', url: 'https://docs.google.com/document/d/demo/edit', size: 0, updated_at: now, path: 'Ariadne' },
    ],
    inbox_files: [
      { id: 'demo-in1', name: '2026-12-22 - Insurance Summary.pdf', mimeType: 'application/pdf', kind: 'pdf', url: 'https://drive.google.com/file/d/demo-in1/view', size: 245000, updated_at: now, path: 'Ariadne / Inbox' },
      { id: 'demo-in2', name: '2026-12-21 - Lab Notes.md', mimeType: 'text/markdown', kind: 'text', url: 'https://drive.google.com/file/d/demo-in2/view', size: 4200, updated_at: now, path: 'Ariadne / Inbox' },
    ],
    total_inbox_count: 2,
    index: { id: 'demo-idx', name: 'System Index.md', url: 'https://drive.google.com/file/d/demo-idx/view', updated_at: now },
    built_at: now,
  }
}

export function demoDriveSummary(): DriveSummary {
  const now = new Date().toISOString()
  return {
    root_id: 'demo-root',
    root_url: 'https://drive.google.com/drive/folders/demo-root',
    inbox_id: 'demo-inbox',
    inbox_url: 'https://drive.google.com/drive/folders/demo-inbox',
    inbox_count: 2,
    records_id: 'demo-records',
    records_url: 'https://drive.google.com/drive/folders/demo-records',
    record_categories: 9,
    libraries_id: 'demo-lib',
    libraries_url: 'https://drive.google.com/drive/folders/demo-lib',
    system_id: 'demo-sys',
    system_url: 'https://drive.google.com/drive/folders/demo-sys',
    index_id: 'demo-idx',
    index_url: 'https://drive.google.com/file/d/demo-idx/view',
    index_updated_at: now,
    journal_year: detroitYear(),
    journal_url: 'https://docs.google.com/document/d/demo-journal/edit',
  }
}

let cachedTree: DriveTreePayload | null = null
let treeFreshInSession = false
let inflightTree: Promise<DriveTreePayload> | null = null
const cachedFolders = new Map<string, DriveFolderListing>()
const freshFoldersInSession = new Set<string>()
const inflightFolders = new Map<string, Promise<DriveFolderListing>>()

function invalidateFolderCaches(folderId?: string): void {
  if (folderId) {
    cachedFolders.delete(folderId)
    freshFoldersInSession.delete(folderId)
    removeCachedDriveFolder(folderId)
  } else {
    cachedFolders.clear()
    freshFoldersInSession.clear()
  }
}

export function clearDriveCache(): void {
  cachedTree = null
  treeFreshInSession = false
  inflightTree = null
  cachedFolders.clear()
  freshFoldersInSession.clear()
  inflightFolders.clear()
  clearDriveStorageCaches()
}

export function peekDriveTree(): DriveTreePayload | null {
  if (STAGE || getState().demo) return cachedTree
  if (cachedTree) return cachedTree
  const stored = readCachedDriveTree<DriveTreePayload>()
  if (stored && stored.tree && stored.tree.id) {
    cachedTree = stored
    return cachedTree
  }
  return null
}

export function peekDriveFolder(folderId: string): DriveFolderListing | null {
  if (!folderId) return null
  if (STAGE || getState().demo) return cachedFolders.get(folderId) ?? null
  const mem = cachedFolders.get(folderId)
  if (mem) return mem
  const stored = readCachedDriveFolder<DriveFolderListing>(folderId)
  if (stored && stored.folder && stored.folder.id) {
    cachedFolders.set(folderId, stored)
    return stored
  }
  return null
}

export async function fetchDriveTree(force = false, opts?: { revalidate?: boolean }): Promise<DriveTreePayload> {
  if (STAGE || getState().demo) {
    cachedTree = demoTreePayload()
    treeFreshInSession = true
    return cachedTree
  }
  if (!force && !opts?.revalidate && cachedTree && treeFreshInSession) return cachedTree
  if (!force && inflightTree) return inflightTree

  const req = gasCall<DriveTreePayload & { ok?: boolean }>('drive_tree', { force })
    .then((res) => {
      const inboxFiles = res.inbox_files ?? []
      const totalInboxCount = typeof res.total_inbox_count === 'number' ? res.total_inbox_count : inboxFiles.length
      const next: DriveTreePayload = {
        tree: res.tree,
        root_files: res.root_files ?? [],
        inbox_files: inboxFiles,
        total_inbox_count: totalInboxCount,
        index: res.index ?? null,
        built_at: res.built_at ?? new Date().toISOString(),
      }
      cachedTree = next
      treeFreshInSession = true
      cacheDriveTree(next)
      // Keep global Drive summary count in sync with latest Atlas tree
      const cur = getState().drive
      if (cur) {
        setState({
          drive: {
            ...cur,
            inbox_count: totalInboxCount,
            index_url: next.index?.url ?? cur.index_url,
            index_updated_at: next.index?.updated_at ?? cur.index_updated_at,
          },
        })
      }
      return next
    })
    .finally(() => {
      if (inflightTree === req) inflightTree = null
    })

  if (!force) inflightTree = req
  return req
}

function findDemoNode(node: DriveFolderNode, id: string): DriveFolderNode | null {
  if (node.id === id) return node
  for (const ch of node.children) {
    const f = findDemoNode(ch, id)
    if (f) return f
  }
  return null
}

export async function fetchDriveFolder(
  folderId?: string,
  path?: string,
  opts?: { force?: boolean; revalidate?: boolean },
): Promise<DriveFolderListing> {
  if (STAGE || getState().demo) {
    const now = new Date().toISOString()
    const payload = demoTreePayload()
    const node = folderId ? findDemoNode(payload.tree, folderId) : null
    const label = node?.path || path || folderId || 'Ariadne / Records'
    const name = node?.name || label.split('/').pop()?.trim() || 'Records'
    const files: DriveFileItem[] =
      node?.id === 'demo-inbox'
        ? payload.inbox_files
        : node?.id === 'demo-c101'
          ? [
              { id: 'demo-c101-1', name: 'Syllabus.pdf', mimeType: 'application/pdf', kind: 'pdf', url: 'https://drive.google.com/file/d/demo-c101-1/view', size: 280000, updated_at: now, path: label },
              { id: 'demo-c101-2', name: 'Lecture Notes', mimeType: 'application/vnd.google-apps.document', kind: 'doc', url: 'https://docs.google.com/document/d/demo-c101-2/edit', size: 0, updated_at: now, path: label },
              { id: 'demo-c101-3', name: 'Exam Prep.md', mimeType: 'text/markdown', kind: 'text', url: 'https://drive.google.com/file/d/demo-c101-3/view', size: 12400, updated_at: now, path: label },
            ]
          : node?.id === 'demo-hins'
            ? [
                { id: 'demo-hi-1', name: 'Policy Summary.pdf', mimeType: 'application/pdf', kind: 'pdf', url: 'https://drive.google.com/file/d/demo-hi-1/view', size: 412000, updated_at: now, path: label },
                { id: 'demo-hi-2', name: 'Coverage Notes', mimeType: 'application/vnd.google-apps.document', kind: 'doc', url: 'https://docs.google.com/document/d/demo-hi-2/edit', size: 0, updated_at: now, path: label },
              ]
            : [
                { id: 'demo-f1', name: '2026-12-19 - Sample Summary.pdf', mimeType: 'application/pdf', kind: 'pdf', url: 'https://drive.google.com/file/d/demo-f1/view', size: 318000, updated_at: now, path: label },
                { id: 'demo-f2', name: 'Reference Notes', mimeType: 'application/vnd.google-apps.document', kind: 'doc', url: 'https://docs.google.com/document/d/demo-f2/edit', size: 0, updated_at: now, path: label },
              ]
    const listing: DriveFolderListing = {
      folder: { id: node?.id || folderId || 'demo-records', name, path: label, url: node?.url || `https://drive.google.com/drive/folders/${folderId || 'demo-records'}` },
      folders: (node?.children ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        url: c.url,
        path: c.path,
        direct_files: c.direct_files,
        updated_at: now,
      })),
      files,
    }
    if (folderId) {
      cachedFolders.set(folderId, listing)
      freshFoldersInSession.add(folderId)
    }
    return listing
  }

  const key = folderId || (path ? `path:${path}` : '')
  if (!opts?.force && !opts?.revalidate && folderId && cachedFolders.has(folderId) && freshFoldersInSession.has(folderId)) {
    return cachedFolders.get(folderId)!
  }
  if (!opts?.force && key && inflightFolders.has(key)) {
    return inflightFolders.get(key)!
  }

  const req = gasCall<DriveFolderListing & { ok?: boolean }>('drive_folder', {
    ...(folderId ? { folder_id: folderId } : {}),
    ...(path ? { path } : {}),
  })
    .then((res) => {
      const listing: DriveFolderListing = {
        folder: res.folder,
        folders: res.folders ?? [],
        files: res.files ?? [],
      }
      if (listing.folder?.id) {
        cachedFolders.set(listing.folder.id, listing)
        freshFoldersInSession.add(listing.folder.id)
        cacheDriveFolder(listing.folder.id, listing)
      }
      if (folderId && folderId !== listing.folder?.id) {
        cachedFolders.set(folderId, listing)
        freshFoldersInSession.add(folderId)
        cacheDriveFolder(folderId, listing)
      }
      return listing
    })
    .finally(() => {
      if (key && inflightFolders.get(key) === req) inflightFolders.delete(key)
    })

  if (!opts?.force && key) inflightFolders.set(key, req)
  return req
}

export async function searchDrive(query: string): Promise<DriveFileItem[]> {
  const q = query.trim()
  if (q.length < 2) return []
  if (STAGE || getState().demo) {
    return demoTreePayload().inbox_files.filter((f) => f.name.toLowerCase().includes(q.toLowerCase()))
  }
  const res = await gasCall<{ results?: DriveFileItem[] }>('drive_search', { query: q })
  return res.results ?? []
}

export async function rebuildDriveIndex(): Promise<{ url: string; updated_at: string; inbox_count: number }> {
  if (STAGE || getState().demo) {
    const now = new Date().toISOString()
    return { url: 'https://drive.google.com/file/d/demo-idx/view', updated_at: now, inbox_count: 2 }
  }
  clearDriveCache()
  const res = await gasCall<{ url: string; updated_at: string; inbox_count: number }>('drive_rebuild_index')
  const cur = getState().drive
  if (cur) {
    setState({
      drive: { ...cur, index_url: res.url, index_updated_at: res.updated_at, inbox_count: res.inbox_count },
    })
  }
  return res
}

export async function readDriveIndex(): Promise<{ url: string; updated_at: string; content: string }> {
  if (STAGE || getState().demo) {
    return {
      url: 'https://drive.google.com/file/d/demo-idx/view',
      updated_at: new Date().toISOString(),
      content: '# Ariadne — System Index\n\n_Demo index preview._\n\n- Inbox: 2 pending items\n- Records: 9 categories',
    }
  }
  return gasCall<{ url: string; updated_at: string; content: string }>('drive_read_index')
}

export async function createDriveDoc(folderId: string, title: string, body: string): Promise<{ file: DriveFileItem; index_updated: boolean }> {
  if (STAGE || getState().demo) {
    return {
      file: { id: `demo-${Date.now()}`, name: title, mimeType: 'application/vnd.google-apps.document', kind: 'doc', url: 'https://docs.google.com/document/d/demo-new/edit', size: 0, updated_at: new Date().toISOString(), path: 'Ariadne / Records' },
      index_updated: true,
    }
  }
  cachedTree = null
  treeFreshInSession = false
  freshFoldersInSession.clear()
  invalidateFolderCaches(folderId)
  return gasCall<{ file: DriveFileItem; index_updated: boolean }>('drive_create_doc', {
    folder_id: folderId,
    title,
    body,
  })
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const res = String(reader.result || '')
      const idx = res.indexOf(',')
      resolve(idx >= 0 ? res.slice(idx + 1) : res)
    }
    reader.onerror = () => reject(new Error('Could not read selected file.'))
    reader.readAsDataURL(file)
  })
}

export async function uploadDriveFile(folderId: string, file: File): Promise<{ file: DriveFileItem; index_updated: boolean }> {
  if (file.size > MAX_CLIENT_UPLOAD_BYTES) {
    throw new Error('Files over 8 MB should be dropped into Google Drive › Ariadne / Inbox directly.')
  }
  if (STAGE || getState().demo) {
    return {
      file: { id: `demo-up-${Date.now()}`, name: file.name, mimeType: file.type || 'application/octet-stream', kind: 'pdf', url: 'https://drive.google.com/file/d/demo-up/view', size: file.size, updated_at: new Date().toISOString(), path: 'Ariadne / Records' },
      index_updated: true,
    }
  }
  const data_base64 = await fileToBase64(file)
  cachedTree = null
  treeFreshInSession = false
  freshFoldersInSession.clear()
  invalidateFolderCaches(folderId)
  return gasCall<{ file: DriveFileItem; index_updated: boolean }>('drive_upload', {
    folder_id: folderId,
    filename: file.name,
    mime_type: file.type || 'application/octet-stream',
    data_base64,
  })
}

export async function moveDriveFile(fileId: string, targetFolderId: string): Promise<{ file: DriveFileItem; index_updated: boolean }> {
  if (STAGE || getState().demo) {
    return {
      file: { id: fileId, name: 'Moved file', mimeType: 'application/pdf', kind: 'pdf', url: `https://drive.google.com/file/d/${fileId}/view`, size: 0, updated_at: new Date().toISOString(), path: 'Ariadne / Records' },
      index_updated: true,
    }
  }
  clearDriveCache()
  return gasCall<{ file: DriveFileItem; index_updated: boolean }>('drive_move_file', {
    file_id: fileId,
    target_folder_id: targetFolderId,
  })
}

export async function fetchJournalDocInfo(): Promise<JournalDocInfo> {
  const yr = detroitYear()
  if (STAGE || getState().demo) {
    return {
      year: yr,
      id: 'demo-jdoc',
      name: `${yr} Journal`,
      url: 'https://docs.google.com/document/d/demo-jdoc/edit',
      folder_url: 'https://drive.google.com/drive/folders/demo-j',
      years: [{ year: yr, id: 'demo-jdoc', name: `${yr} Journal`, url: 'https://docs.google.com/document/d/demo-jdoc/edit', updated_at: new Date().toISOString() }],
    }
  }
  return gasCall<JournalDocInfo>('journal_doc_info')
}

export function flattenFolders(node: DriveFolderNode, out: DriveFolderNode[] = []): DriveFolderNode[] {
  out.push(node)
  for (const ch of node.children) flattenFolders(ch, out)
  return out
}

export function fmtBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
