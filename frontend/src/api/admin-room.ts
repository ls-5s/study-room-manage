import type {
  AdminRoomListQuery,
  AdminStudyRoomPage,
  AdminStudyRoomDetail,
  AdminStudyRoomSummary,
  LayoutElementInput,
  LayoutSeatInput,
  SaveRoomLayoutInput,
  SaveRoomLayoutResult,
  RoomInput,
  RoomMutationResult,
  RoomUpdateInput,
  SeatBatchInput,
  SeatBatchResult,
  SeatUpdateInput,
  SlotMutationResult,
  TimeSlotInput,
  TimeSlotUpdateInput,
} from '../types/study-room'
import { envelopeData, request } from '../utils/request'
import { loadPaginatedOptions } from '../utils/paginated-options'

export async function getAdminStudyRooms(query: AdminRoomListQuery): Promise<AdminStudyRoomPage> {
  const response = await request.get('/admin/study-rooms', {
    params: {
      ...query,
      status: query.status || undefined,
    },
  })
  return envelopeData(response)
}

export async function getAdminStudyRoom(roomId: string): Promise<AdminStudyRoomDetail> {
  const response = await request.get(`/admin/study-rooms/${encodeURIComponent(roomId)}`)
  return envelopeData(response)
}

export async function getGrandLibraryTemplate(): Promise<{
  seats: LayoutSeatInput[]
  elements: LayoutElementInput[]
}> {
  return envelopeData(await request.get('/admin/study-rooms/templates/grand-library'))
}

export function getAdminStudyRoomOptions(): Promise<AdminStudyRoomSummary[]> {
  return loadPaginatedOptions((page, pageSize) => getAdminStudyRooms({ page, pageSize }))
}

export async function createStudyRoom(input: RoomInput): Promise<AdminStudyRoomDetail> {
  const response = await request.post('/admin/study-rooms', input)
  return envelopeData(response)
}

export async function updateStudyRoom(
  roomId: string,
  input: RoomUpdateInput,
): Promise<RoomMutationResult> {
  const response = await request.patch(`/admin/study-rooms/${encodeURIComponent(roomId)}`, input)
  return envelopeData(response)
}

export async function createRoomTimeSlot(
  roomId: string,
  input: TimeSlotInput,
): Promise<{ id: string; room: AdminStudyRoomDetail; autoClosed: boolean }> {
  const response = await request.post(
    `/admin/study-rooms/${encodeURIComponent(roomId)}/time-slots`,
    input,
  )
  return envelopeData(response)
}

export async function updateRoomTimeSlot(
  slotId: string,
  input: TimeSlotUpdateInput,
): Promise<SlotMutationResult> {
  const response = await request.patch(`/admin/time-slots/${encodeURIComponent(slotId)}`, input)
  return envelopeData(response)
}

export async function createSeatBatch(
  roomId: string,
  input: SeatBatchInput,
): Promise<SeatBatchResult> {
  const response = await request.post(
    `/admin/study-rooms/${encodeURIComponent(roomId)}/seats`,
    input,
  )
  return envelopeData(response)
}

export async function updateSeat(
  seatId: string,
  input: SeatUpdateInput,
): Promise<SlotMutationResult> {
  const response = await request.patch(`/admin/seats/${encodeURIComponent(seatId)}`, input)
  return envelopeData(response)
}

export async function saveRoomLayout(
  roomId: string,
  input: SaveRoomLayoutInput,
): Promise<SaveRoomLayoutResult> {
  const response = await request.put(
    `/admin/study-rooms/${encodeURIComponent(roomId)}/layout`,
    input,
  )
  return envelopeData(response)
}
