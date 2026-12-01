import type { Paginated } from './api'

export type StudyRoomStatus = 'open' | 'closed' | 'disabled'
export type TimeSlotStatus = 'active' | 'inactive'
export type SeatStaticStatus = 'available' | 'maintenance' | 'disabled'
export type SeatMapStatus = SeatStaticStatus | 'reserved'
export type SeatDensity = 'regular' | 'compact' | 'dense'
export type TableOrientation = 'horizontal' | 'vertical'

export interface SeatBatchPlacement {
  rows: number
  columns: number
  prefix: string
}

export interface TableGroupPlacement {
  orientation: TableOrientation
  seatsPerSide: number
  prefix: string
}

export interface RoomGrid {
  rows: number
  columns: number
}

export interface TimeSlot {
  id: string
  label: string
  startTime: string
  endTime: string
  status: TimeSlotStatus
  bookableFrom: string
}

export interface Seat {
  id: string
  batchPrefix: string
  seatNo: string
  row: number
  column: number
  positionX: number
  positionY: number
  status: SeatStaticStatus
  bookableFrom: string
  remark: string | null
  archivedAt: string | null
}

export interface SeatMapSeat {
  id: string
  seatNo: string
  row: number
  column: number
  positionX: number
  positionY: number
  status: SeatMapStatus
  disabledReason: string | null
}

export interface StudyRoomSummary {
  id: string
  name: string
  location: string
  description: string | null
  status: StudyRoomStatus
  bookableFrom: string
  grid: RoomGrid
  seatCount: number
  bookableSeatCount: number
  matchedSlot?: TimeSlot
  availableSeatCount?: number
}

export interface StudyRoomDetail extends StudyRoomSummary {
  date: string
  timeSlots: TimeSlot[]
  layoutElements: LayoutElementInput[]
}

export interface AdminStudyRoomDetail {
  id: string
  name: string
  location: string
  description: string | null
  grid: RoomGrid
  status: StudyRoomStatus
  bookableFrom: string
  timeSlotCount: number
  layoutVersion: number
  layoutElements: LayoutElementInput[]
  seatCount: number
  bookableSeatCount: number
  archivedSeatCount: number
  timeSlots: TimeSlot[]
  seats: Seat[]
}

export interface SeatMapResult {
  roomId: string
  date: string
  slot: {
    id: string
    label: string
    startAt: string
    endAt: string
  }
  seats: SeatMapSeat[]
  availableSeatCount: number
}

export interface StudyRoomListQuery {
  keyword?: string
  date?: string
  startTime?: string
  endTime?: string
  page: number
  pageSize: number
}

export interface AdminRoomListQuery {
  keyword?: string
  status?: StudyRoomStatus | ''
  page: number
  pageSize: number
}

export type StudyRoomPage = Paginated<StudyRoomSummary>
export interface AdminStudyRoomSummary extends StudyRoomSummary {
  timeSlotCount: number
}

export type AdminStudyRoomPage = Paginated<AdminStudyRoomSummary>

export interface RoomInput {
  name: string
  location: string
  description?: string | null
  gridRows: number
  gridColumns: number
}

export interface RoomUpdateInput extends Partial<RoomInput> {
  status?: StudyRoomStatus
}

export interface TimeSlotInput {
  label: string
  startTime: string
  endTime: string
  status?: TimeSlotStatus
}

export type TimeSlotUpdateInput = Partial<TimeSlotInput>

export interface SeatBatchInput {
  prefix: string
  rows: number
  columns: number
  startRow: number
  startColumn: number
  skip: { row: number; column: number }[]
}

export interface SeatBatchResult {
  roomId: string
  count: number
  room: AdminStudyRoomDetail
}

export interface SeatUpdateInput {
  seatNo?: string
  row?: number
  column?: number
  positionX?: number
  positionY?: number
  status?: SeatStaticStatus
  remark?: string | null
}

export interface RoomMutationResult extends AdminStudyRoomDetail {
  autoClosed?: boolean
}

export interface SlotMutationResult {
  room: AdminStudyRoomDetail
  autoClosed: boolean
}

export interface LayoutSeatInput {
  id?: string
  seatNo: string
  positionX: number
  positionY: number
  status: SeatStaticStatus
  remark?: string | null
}

export interface LayoutDraftSeat extends LayoutSeatInput {
  id?: string
  clientId: string
  pendingRestore?: boolean
}

export type LayoutElementType =
  | 'wall'
  | 'door'
  | 'window'
  | 'label'
  | 'aisle'
  | 'zone'
  | 'board'
  | 'service'
  | 'table'
  | 'shelf'

export interface LayoutElementInput {
  id: string
  type: LayoutElementType
  x: number
  y: number
  width: number
  height: number
  rotation: number
  label?: string | null
}

export interface SaveRoomLayoutInput {
  version: number
  upserts: LayoutSeatInput[]
  removeIds: string[]
  restoreIds: string[]
  elements: LayoutElementInput[]
}

export interface SaveRoomLayoutResult {
  room: AdminStudyRoomDetail
  summary: {
    created: number
    updated: number
    archived: number
    deleted: number
    restored: number
  }
  autoClosed: boolean
}
