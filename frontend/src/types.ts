export type State = 'scheduled' | 'sent' | 'closed'
export type Category = 'F' | 'S' | 'E'
export type School = 'GT' | 'Emory' | 'GSU'
export type AfterService = 'F' | 'R' | 'N'

export type AnnouncementSummary = {
  id: string
  title: string
  content_category: Category | null
  state: State
  reactable: boolean
  send_at: string
  end_at: string
  ride_date: string | null
  drivers: number
  riders: number
  seats: number
}

export type Cancellation = {
  cancelled_at: string | null
  cancelled_by?: string | null
  cancel_reason?: string | null
}

export type Announcement = Omit<AnnouncementSummary, 'drivers' | 'riders' | 'seats'> & Cancellation & {
  content: string
  service_week_id: string | null
}

export type Poc = { id: number; name: string; phone: string; label: string }

export type Entry = {
  user_id: string
  role: 'driver' | 'rider'
  school: School
  seats: number | null
  phone: string
  info: string | null
  after_service: AfterService | null
  row_num: number
  auto_assigned: boolean
  name: string
  username: string | null
  in_server: boolean
  driver_id: string | null
}

export type Bucket = {
  drivers: number
  seats: number
  unknown_seat_drivers: number
  riders: number
  unpaired: number
}

export type SchoolShortfall = Bucket & {
  school: School
  short: number
  by_after_service?: Record<AfterService, Bucket>
}

export type ShortfallItem = {
  id: string
  title: string
  state: State
  content_category: Category | null
  ride_date: string | null
  send_at: string
  end_at: string
  schools: SchoolShortfall[]
}

export type Member = {
  user_id: string
  display_name: string
  username: string
  school: School | null
  saved_seats: number | null
  saved_phone: string | null
}

export type Slot = 'open' | 'reminder' | 'recap'
export type ServiceType = 'F' | 'SJ' | 'SC'

export type Post = {
  id: string
  title: string
  content: string
  content_category: Category | null
  state: State
  reactable: boolean
  send_at: string
  end_at: string
  ride_date: string | null
  series_slot: Slot | null
  service_week_id: string | null
  cancelled_at: string | null
  cancelled_by: string | null
  cancel_reason: string | null
  drivers: number
  riders: number
  seats: number
}

export type Week = {
  id: string
  section: 'F' | 'S'
  ride_date: string
  ride_date_text: string
  type: ServiceType
  label: string
  poc: string | null
  status: 'active' | 'skipped'
  created_by: string
  posts: Post[]
}

export type Template = {
  type: ServiceType
  slot: Slot
  title: string
  body: string
  reactable: boolean
  send_offset_days: number
  send_time: string
  end_offset_days: number
  end_time: string
  updated_by: string | null
}

export type SectionData = {
  section: 'F' | 'S'
  settings: { enabled: boolean; default_type: ServiceType }
  types: { type: ServiceType; label: string }[]
  today: string
  weeks: Week[]
  others: Post[]
  templates: Record<string, Record<Slot, Template>>
}

export type EventsData = { section: 'E'; posts: Post[] }
