export type Area = {
  id: string; key: string; name: string; color: string | null; icon: string | null
  sort: number; archived: boolean
}

export type MetricKind = 'boolean' | 'count' | 'number' | 'scale' | 'duration' | 'text'
/** Note: 'vice' kept for backward compatibility with existing views/data. */
export type MetricRole = 'habit' | 'vice' | 'health' | 'track'

export type Metric = {
  id: string; area_id: string | null; key: string; name: string; kind: MetricKind
  unit: string | null; role: MetricRole; target: number | null
  target_period: 'day' | 'week' | 'month' | null; higher_is_better: boolean | null
  icon: string | null; sort: number; active: boolean; show_today: boolean
}

/** source 'daily' = a whole-day entry (occurred_at is local noon); anything else is a timed entry. */
export type Log = {
  id: string; metric_id: string; value_num: number | null; value_text: string | null
  occurred_at: string; note: string | null; source: string; external_id?: string | null
}

export type TaskStatus = 'inbox' | 'open' | 'doing' | 'waiting' | 'done' | 'dropped'
export type Task = {
  id: string; area_id: string | null; goal_id: string | null; title: string; notes: string | null
  status: TaskStatus; priority: number; due_date: string | null; due_time: string | null
  scheduled_for: string | null; estimate_min: number | null
  completed_at: string | null; created_at: string; updated_at?: string; tags: string[]; source?: string; resume?: string
  /** daily, weekdays, weekly, biweekly, monthly, yearly (see lib/repeat). */
  recurrence?: string | null; parent_id?: string | null; external_id?: string | null
}

export type Checkin = {
  id?: string; kind: 'morning' | 'night' | 'weekly'; day: string
  mood: number | null; energy: number | null; stress: number | null; focus: number | null
  sleep_quality: number | null; intention: string | null; top_three: string[]; gratitude: string[]
  win: string | null; lesson: string | null; reflection: string | null; data: Record<string, unknown>
}

export type JournalEntry = {
  id: string; area_id: string | null; title: string | null; body: string; mood: number | null
  tags: string[]; occurred_at: string
  /** Who wrote it: nick, or gemini (accepting legacy claude entries from imports). */
  author?: 'nick' | 'gemini' | 'claude'
  photos?: string[]
}

export type Note = {
  id: string; area_id: string | null; title: string; body: string | null; pinned: boolean
  tags: string[]; updated_at: string
}

export type Goal = {
  id: string; area_id: string | null; title: string; why: string | null
  status: 'active' | 'paused' | 'done' | 'dropped'; target_date: string | null
  suggested?: boolean; next_step: string | null; progress: number | null; sort: number
  horizon: string | null; created_at: string
}

export type Person = {
  id: string; name: string; relation: string | null; birthday: string | null
  contact_every_days: number | null; last_contact: string | null; notes: string | null
  phone?: string | null; email?: string | null; org?: string | null
}

export type Review = {
  id: string; week_start: string; wins: string | null; lessons: string | null
  focus: string[]; rating: number | null; data: Record<string, unknown>
}

export type CalEvent = {
  id: string; uid?: string; title: string; starts_at: string; ends_at: string | null; all_day: boolean
  location: string | null; calendar_name: string | null; writable?: boolean; description?: string | null
}

export type Profile = { id: string; display_name: string | null; timezone: string; settings: Record<string, unknown> }

export type WeatherNow = {
  temp_f: number | null
  code: number
  label: string
  snowfall: number
  precip: number
  wind_mph: number
}

export type CommuteLeg = {
  destination: string
  base_min: number
  weather_extra_min: number
  buffer_min: number
  total_min: number
  reason: string
  source: 'maps' | 'setting'
  distance_mi: number | null
}

export type CommuteBundle = {
  home: string
  school: CommuteLeg
  work: CommuteLeg
  weather: WeatherNow | null
  computed_at: string
}

export type FeedbackItem = {
  id: string
  status: 'open' | 'in_progress' | 'done'
  kind: 'bug' | 'feature' | 'polish'
  route: string
  context: Record<string, unknown>
  message: string
  resolution: string | null
  created_at: string
  updated_at?: string
}

export type CourseSession = {
  day: string
  start: string
  end: string
  type?: string
  room?: string
}

export type CourseCheckItem = {
  id: string
  text: string
  done: boolean
}

export type CourseModule = {
  id: string
  title: string
  weeks?: string
  done: boolean
}

export type CourseDeliverable = {
  id: string
  name: string
  kind?: string
  due?: string
  status?: string
}

export type CourseMeta = {
  color?: string
  icon?: string
  accent?: string
  crn?: string
  section?: string
  lab_crn?: string
  lab_section?: string
  building?: string
  room?: string
  office_hours?: string
  instructor_email?: string
  canvas_url?: string
  canvasUrl?: string
  driveUrl?: string
  syllabus_url?: string
  campusNote?: string
  whyItMatters?: string
  linkedBooks?: string[]
  sessions?: CourseSession[]
  prepChecklist?: CourseCheckItem[]
  modules?: CourseModule[]
  deliverables?: CourseDeliverable[]
  links?: { label: string; url: string }[]
}

export type FileRedundancy = {
  id: string
  logged_at: string | null
  source_location: string | null
  source_name: string | null
  source_url: string | null
  copy_location: string | null
  copy_name: string | null
  copy_url: string | null
  category: string | null
  status: 'pending_review' | 'kept_both' | 'reviewed' | string
  notes: string | null
}

export type VehicleSpecs = {
  year?: string | null
  make?: string | null
  model?: string | null
  trim?: string | null
  vin?: string | null
  plate?: string | null
  registration_expires?: string | null
  color?: string | null
  photo_url?: string | null
}

export type DriveFileKind = 'folder' | 'doc' | 'sheet' | 'slides' | 'pdf' | 'image' | 'video' | 'archive' | 'text' | 'file'

export type DriveFileItem = {
  id: string
  name: string
  mimeType: string
  kind: DriveFileKind
  url: string
  size: number
  updated_at: string
  path: string | null
}

export type DriveFolderNode = {
  id: string
  name: string
  path: string
  url: string
  depth: number
  direct_files: number
  total_files: number
  total_folders: number
  children: DriveFolderNode[]
}

export type DriveSummary = {
  root_id: string
  root_url: string
  inbox_id: string | null
  inbox_url: string | null
  inbox_count: number
  records_id: string | null
  records_url: string | null
  record_categories: number
  libraries_id: string | null
  libraries_url: string | null
  system_id: string | null
  system_url: string | null
  index_id: string | null
  index_url: string | null
  index_updated_at: string | null
  journal_year: number
  journal_url: string | null
}

export type DriveTreePayload = {
  tree: DriveFolderNode
  root_files: DriveFileItem[]
  inbox_files: DriveFileItem[]
  total_inbox_count?: number
  index: { id: string; name: string; url: string; updated_at: string } | null
  built_at: string
}

export type JournalDocInfo = {
  year: number
  id: string
  name: string
  url: string
  folder_url: string
  years: { year: number; id: string; name: string; url: string; updated_at: string }[]
}
