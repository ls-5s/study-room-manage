import { randomBytes } from 'node:crypto';
import { Op } from 'sequelize';
import { createDatabase } from '../src/config/database.js';
import { loadDatabaseConfig } from '../src/config/env.js';
import { hashPassword } from '../src/lib/password.js';
import { buildSlotWindow } from '../src/lib/reservation-time.js';
import { addBusinessDays, toBusinessDate } from '../src/lib/study-room-time.js';
import { createAuthenticationModels } from '../src/models/index.js';
import { createStudyRoomModels } from '../src/models/study-room-models.js';
import { createReservationModels } from '../src/models/reservation-models.js';
import { createStatisticsModels } from '../src/models/statistics-models.js';
import { initViolationModel } from '../src/models/violation.model.js';
import {
  initFeedbackTicketModel,
  type FeedbackStatus,
  type FeedbackType,
} from '../src/models/feedback-ticket.model.js';
import type { ReservationStatus } from '../src/models/reservation.model.js';
import { initSystemSettingModel } from '../src/models/system-setting.model.js';
import {
  computeRestriction,
  DEFAULT_THRESHOLD,
  DEFAULT_RESTRICTION_DAYS,
} from '../src/services/violation.service.js';

// Synthetic, linked source records; never fill charts with unrelated invented totals.
async function main() {
  const database = createDatabase(loadDatabaseConfig());
  const now = new Date();
  const today = toBusinessDate(now);
  const firstDate = addBusinessDays(today, -13);
  try {
    const auth = createAuthenticationModels(database.sequelize);
    const rooms = createStudyRoomModels(database.sequelize, auth);
    const reservations = createReservationModels(database.sequelize, {
      ...rooms,
      User: auth.User,
      AuditLog: auth.AuditLog,
    });
    const statistics = createStatisticsModels(database.sequelize, {
      ...rooms,
      Reservation: reservations.Reservation,
    });
    const Violation = initViolationModel(database.sequelize);
    const Feedback = initFeedbackTicketModel(database.sequelize);
    const Setting = initSystemSettingModel(database.sequelize);
    const passwordHash = await hashPassword(randomBytes(24).toString('hex'), 12);
    const created = {
      users: 0,
      rooms: 0,
      seats: 0,
      reservations: 0,
      checkIns: 0,
      violations: 0,
      feedback: 0,
      snapshots: 0,
    };
    const admin = await auth.User.findOne({
      where: { role: { [Op.in]: ['admin', 'super_admin'] }, status: 'active' },
      order: [['id', 'ASC']],
    });
    if (!admin) throw new Error('需要现有管理员账号。');
    // Serialize concurrent invocations and keep every linked write atomic.
    await database.sequelize.transaction(async (transaction) => {
      await admin.reload({ transaction, lock: transaction.LOCK.UPDATE });
      const students = [];
      for (let index = 0; index < 72; index++) {
        const number = String(index + 1).padStart(3, '0');
        const [student, added] = await auth.User.findOrCreate({
          where: { username: `ops_demo_${number}` },
          transaction,
          defaults: {
            username: `ops_demo_${number}`,
            student_no: `OPSDEMO${number}`,
            display_name: `运营演示学生${number}`,
            password_hash: passwordHash,
            role: 'student',
            status: 'disabled',
            violation_count: 0,
            email: null,
            phone: null,
            avatar_url: null,
            restriction_started_at: null,
            restriction_until: null,
            last_login_at: null,
          },
        });
        if (
          student.student_no !== `OPSDEMO${number}` ||
          student.role !== 'student' ||
          student.status !== 'disabled'
        )
          throw new Error('演示账号与已有账号冲突。');
        created.users += Number(added);
        students.push(student);
      }
      const definitions = [
        { name: '【运营演示】图书馆静音区', location: '图书馆三层东侧' },
        { name: '【运营演示】教学楼研习室', location: '教学楼 A203' },
        { name: '【运营演示】创新中心自习室', location: '创新中心二层' },
      ];
      for (const [roomIndex, definition] of definitions.entries()) {
        const [room, added] = await rooms.StudyRoom.findOrCreate({
          where: { name: definition.name },
          transaction,
          defaults: {
            ...definition,
            description: '运营演示种子数据，仅供功能展示；历史状态为模拟，不代表真实运营。',
            grid_rows: 4,
            grid_columns: 6,
            status: 'open',
            bookable_from: firstDate,
            check_in_nonce: null,
            created_at: new Date(`${firstDate}T00:00:00+08:00`),
          },
        });
        if (!room.description?.startsWith('运营演示种子数据')) throw new Error('自习室名称冲突。');
        created.rooms += Number(added);
        const seats = [];
        for (let index = 0; index < 24; index++) {
          const seatNo = `D-${String(index + 1).padStart(2, '0')}`;
          const [seat, seatAdded] = await rooms.Seat.findOrCreate({
            where: { room_id: room.id, seat_no: seatNo },
            transaction,
            defaults: {
              room_id: room.id,
              seat_no: seatNo,
              batch_prefix: 'D',
              row_no: Math.floor(index / 6) + 1,
              column_no: (index % 6) + 1,
              status: index >= 22 ? 'disabled' : index >= 20 ? 'maintenance' : 'available',
              bookable_from: firstDate,
              remark: '运营演示：座位状态',
            },
          });
          created.seats += Number(seatAdded);
          seats.push(seat);
        }
        const slotDefinitions = [
          ['上午', '08:00', '12:00'],
          ['下午', '14:00', '18:00'],
          ['晚间', '19:00', '22:00'],
        ] as const;
        for (const [slotIndex, [label, start, end]] of slotDefinitions.entries()) {
          const [slot] = await rooms.RoomTimeSlot.findOrCreate({
            where: { room_id: room.id, label },
            transaction,
            defaults: {
              room_id: room.id,
              label,
              start_time: start,
              end_time: end,
              status: 'active',
              bookable_from: firstDate,
            },
          });
          for (let day = 0; day < 14; day++) {
            const date = addBusinessDays(firstDate, day);
            const window = buildSlotWindow(date, start, end);
            const count = 5 + ((day + roomIndex + slotIndex) % 4);
            for (let index = 0; index < count; index++) {
              const key = `ops_demo_${date}_${room.id}_${slot.id}_${index}`;
              if (
                await reservations.Reservation.findOne({
                  where: { idempotency_key: key },
                  transaction,
                })
              )
                continue;
              const seat = seats[index]!;
              const user = students[roomIndex * 24 + slotIndex * 8 + index]!;
              const bookedAt = new Date(
                Math.min(now.getTime() - 3600_000, window.startAt.getTime() - 2 * 3600_000),
              );
              const cancelled = (index + day + roomIndex) % 11 === 0;
              // Room-specific patterns support ranking and equal-length previous-period comparisons.
              const missed =
                !cancelled &&
                now > window.checkInDeadline &&
                (index + day) % (roomIndex === 0 && day >= 7 ? 3 : 7 - roomIndex) === 0;
              const signed = !cancelled && !missed && now >= window.startAt;
              const status: ReservationStatus = cancelled
                ? 'cancelled'
                : missed
                  ? 'no_show'
                  : signed
                    ? now >= window.endAt
                      ? 'completed'
                      : 'checked_in'
                    : 'pending';
              const cancelledAt = new Date(bookedAt.getTime() + 30 * 60_000);
              const changedAt = cancelled
                ? cancelledAt
                : missed
                  ? window.checkInDeadline
                  : status === 'completed'
                    ? window.endAt
                    : signed
                      ? window.startAt
                      : bookedAt;
              const reservation = await reservations.Reservation.create(
                {
                  user_id: String(user.id),
                  room_id: String(room.id),
                  seat_id: String(seat.id),
                  slot_id: String(slot.id),
                  room_name_snapshot: room.name,
                  room_location_snapshot: room.location,
                  seat_no_snapshot: seat.seat_no,
                  reserve_date: date,
                  start_at: window.startAt,
                  end_at: window.endAt,
                  check_in_open_at: window.checkInOpenAt,
                  check_in_deadline: window.checkInDeadline,
                  status,
                  idempotency_key: key,
                  cancel_reason: cancelled ? '运营演示：学生行程变化，提前取消' : null,
                  cancelled_by: cancelled ? String(user.id) : null,
                  cancelled_at: cancelled ? cancelledAt : null,
                  created_at: bookedAt,
                  updated_at: changedAt,
                },
                { transaction },
              );
              const log = async (
                from: ReservationStatus | null,
                to: ReservationStatus,
                at: Date,
                reason: string,
              ) =>
                reservations.ReservationStatusLog.create(
                  {
                    reservation_id: String(reservation.id),
                    from_status: from,
                    to_status: to,
                    actor_type: 'system',
                    actor_id: null,
                    reason: `运营演示：${reason}`,
                    occurred_at: at,
                  },
                  { transaction },
                );
              await log(null, 'pending', bookedAt, '模拟预约');
              if (signed) {
                await reservations.CheckIn.create(
                  {
                    reservation_id: String(reservation.id),
                    business_date: date,
                    checked_in_at: window.startAt,
                    method: 'qr',
                    nonce: null,
                    operator_id: null,
                    remark: '运营演示：模拟扫码签到',
                    created_at: window.startAt,
                  },
                  { transaction },
                );
                await log('pending', 'checked_in', window.startAt, '签到');
                created.checkIns++;
              }
              if (status !== 'pending' && status !== 'checked_in')
                await log(signed ? 'checked_in' : 'pending', status, changedAt, '状态结算');
              if (missed) {
                const revoked = (day + index + roomIndex) % 9 === 0;
                await Violation.create(
                  {
                    user_id: String(user.id),
                    reservation_id: String(reservation.id),
                    type: 'no_show',
                    status: revoked ? 'revoked' : 'active',
                    reason: '运营演示：未在签到窗口内签到',
                    occurred_at: changedAt,
                    resolved_by: revoked ? String(admin.id) : null,
                    resolved_at: revoked
                      ? new Date(Math.min(now.getTime(), changedAt.getTime() + 3600_000))
                      : null,
                    resolution_reason: revoked ? '运营演示：核实为设备故障，撤销违约' : null,
                    created_at: changedAt,
                    updated_at: revoked
                      ? new Date(Math.min(now.getTime(), changedAt.getTime() + 3600_000))
                      : changedAt,
                  },
                  { transaction },
                );
                created.violations++;
              }
              created.reservations++;
            }
            const source = await reservations.Reservation.findAll({
              where: { room_id: room.id, slot_id: slot.id, reserve_date: date },
              transaction,
            });
            const finalized = date < today ? now : null;
            const [run] = await statistics.DailyStatisticsRun.findOrCreate({
              where: { stat_date: date },
              transaction,
              defaults: { stat_date: date, capacity_snapshotted_at: now, finalized_at: finalized },
            });
            const signedCount = source.filter(
              (row) => row.status === 'completed' || row.status === 'checked_in',
            ).length;
            const [, metricAdded] = await statistics.DailySlotMetric.findOrCreate({
              where: { stat_date: date, room_id: room.id, slot_id: slot.id },
              transaction,
              defaults: {
                stat_date: date,
                room_id: String(room.id),
                room_name_snapshot: room.name,
                slot_id: String(slot.id),
                slot_label: label,
                slot_start_time: start,
                slot_end_time: end,
                bookable_seat_count: 20,
                available_seat_minutes: 20 * (slotIndex === 2 ? 180 : 240),
                reservation_count: source.filter((row) => row.status !== 'cancelled').length,
                checked_in_count: signedCount,
                no_show_count: source.filter((row) => row.status === 'no_show').length,
                outage_cancelled_count: 0,
                used_seat_minutes: signedCount * (slotIndex === 2 ? 180 : 240),
                finalized_at: finalized,
              },
            });
            // Never reclassify an existing unfinalized run just to make the chart look complete.
            if (date < today && !run.finalized_at)
              console.info(`${date} 现有统计运行尚未结算，保留状态。`);
            created.snapshots += Number(metricAdded);
          }
        }
        for (let day = 0; day < 14; day++) {
          const date = addBusinessDays(firstDate, day);
          const types: FeedbackType[] = ['equipment', 'environment', 'occupied_seat', 'other'];
          const states: FeedbackStatus[] = ['resolved', 'rejected', 'processing', 'pending'];
          const type = types[(day + roomIndex) % 4]!;
          const status = states[day % 4]!;
          const descriptions = {
            equipment: '靠窗台灯闪烁，插座供电不稳定，请安排检修。',
            environment: '下午空调偏冷，建议检查温度设置。',
            occupied_seat: '座位上长期放置书本但无人使用，请核实。',
            other: '建议入口增设静音提示牌。',
          };
          const description = `【运营演示 ${date}】${descriptions[type]}`;
          const at = new Date(`${date}T09:00:00+08:00`);
          if (at > now) continue;
          const handledAt = new Date(Math.min(at.getTime() + 3600_000, now.getTime()));
          const [, feedbackAdded] = await Feedback.findOrCreate({
            where: { room_id: room.id, description },
            transaction,
            defaults: {
              user_id: String(students[roomIndex * 24 + (day % 24)]!.id),
              room_id: String(room.id),
              seat_id: String(seats[0]!.id),
              room_name_snapshot: room.name,
              seat_no_snapshot: seats[0]!.seat_no,
              type,
              description,
              status,
              handled_by: status === 'pending' ? null : String(admin.id),
              processed_at: status === 'processing' || status === 'resolved' ? handledAt : null,
              closed_at: status === 'resolved' || status === 'rejected' ? handledAt : null,
              result:
                status === 'resolved'
                  ? '运营演示：已完成现场核实和处理。'
                  : status === 'rejected'
                    ? '运营演示：现场未发现对应问题，记录建议。'
                    : null,
              created_at: at,
              updated_at: handledAt,
            },
          });
          created.feedback += Number(feedbackAdded);
        }
      }
      for (const user of students) {
        const count = await Violation.count({
          where: { user_id: user.id, status: 'active' },
          transaction,
        });
        const latest = await Violation.findOne({
          where: { user_id: user.id, status: 'active' },
          order: [['occurred_at', 'DESC']],
          transaction,
        });
        const threshold = await Setting.findByPk('violation.threshold', { transaction });
        const days = await Setting.findByPk('violation.restrictionDays', { transaction });
        const restriction = computeRestriction({
          activeCount: count,
          threshold: Number(threshold?.value_json ?? DEFAULT_THRESHOLD),
          restrictionDays: Number(days?.value_json ?? DEFAULT_RESTRICTION_DAYS),
          occurredAt: latest?.occurred_at ?? now,
          startedAt: user.restriction_started_at,
          until: user.restriction_until,
        });
        await user.update(
          {
            violation_count: count,
            restriction_started_at: restriction.startedAt,
            restriction_until: restriction.until,
          },
          { transaction },
        );
      }
      if (Object.values(created).some(Boolean))
        await auth.AuditLog.create(
          {
            operator_id: String(admin.id),
            action: 'demo_data.seeded',
            resource_type: 'operations_demo',
            resource_id: String(admin.id),
            before_json: null,
            after_json: {
              dateFrom: firstDate,
              dateTo: today,
              source: 'synthetic_demo',
              ...created,
            },
            reason: '管理员运营演示数据补充；历史容量和业务行为均为模拟，保留原有记录。',
            request_id: null,
            created_at: now,
          },
          { transaction },
        );
    });
    console.info(
      JSON.stringify(
        { dateFrom: firstDate, dateTo: today, source: 'synthetic_demo', added: created },
        null,
        2,
      ),
    );
  } finally {
    await database.close();
  }
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : '运营演示数据初始化失败');
  process.exitCode = 1;
});
