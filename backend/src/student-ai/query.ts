import { randomUUID } from 'node:crypto';
import type { AiScalar, AiTool } from '../ai/contracts.js';
import { HttpError } from '../middleware/errors.js';
import {
  addBusinessDays,
  isValidBusinessDate,
  toBusinessDate,
  validateBookableDate,
} from '../lib/study-room-time.js';
import {
  CHECK_IN_AFTER_MINUTES,
  CHECK_IN_BEFORE_MINUTES,
  NO_SHOW_GRACE_MINUTES,
  combineBusinessDateTime,
  toBusinessText,
} from '../lib/reservation-time.js';
import { OUTAGE_CANCELLATION_REASON } from '../lib/reservation-status.js';
import type { StudyRoomService } from '../services/study-room.service.js';
import type {
  ReservationActor,
  ReservationDetailView,
  ReservationService,
  ReservationSummaryView,
} from '../services/reservation.service.js';
import type { ViolationService, ViolationView } from '../services/violation.service.js';
import type {
  OperationalSettingsService,
  OperationalSettingsView,
} from '../services/operational-settings.service.js';
import type {
  StudentCandidate,
  StudentClearField,
  StudentChoice,
  StudentContext,
  StudentQuery,
  StudentQueryExecutor,
  StudentReservationCard,
  StudentResult,
  StudentRuleTopic,
} from './contracts.js';
import { rankSeats, roundRobin, stableCompare } from './ranking.js';

const intents = ['find_seats', 'reservations', 'eligibility', 'rules'] as const;
const ruleTopics = [
  'overview',
  'capabilities',
  'unsupported',
  'booking',
  'booking_confirmation',
  'booking_limits',
  'cancellation',
  'system_cancellation',
  'privacy',
  'time_range',
  'check_in',
  'violations',
  'seat_preferences',
] as const satisfies readonly StudentRuleTopic[];
const assistanceAnswers = {
  capabilities:
    '我能帮你找可用座位、查本人预约和签到状态、查预约资格与违约限制，以及解释预约和签到规则。比如：“明天下午图书馆有空位吗？”或“迟到十分钟还能签到吗？”预约、取消和签到需要你本人操作。',
  unsupported:
    '这个请求超出了我的服务范围。我只处理自习室找座、本人预约查询、预约资格与违约限制查询，以及预约和签到规则说明，不能提供学科作业解答、天气查询或一般闲聊。你可以问我：“明天下午图书馆有空位吗？”',
};
const booleans = [
  'nearWindow',
  'awayFromDoor',
  'strictPosition',
  'acceptRelative',
  'next',
] as const;
const strings = [
  'date',
  'keyword',
  'roomId',
  'slotId',
  'startTime',
  'endTime',
  'period',
  'reservationId',
  'unsupportedPreference',
] as const;
const clearableFields = [
  'date',
  'keyword',
  'roomId',
  'slotId',
  'startTime',
  'endTime',
  'period',
  'nearWindow',
  'awayFromDoor',
  'strictPosition',
  'acceptRelative',
  'reservationId',
  'unsupportedPreference',
] as const satisfies readonly StudentClearField[];
const fields = new Set<string>([
  'intent',
  ...booleans,
  ...strings,
  'clearFields',
  'ruleTopic',
  'minutesFromStart',
]);
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const idPattern = /^\d{1,20}$/;
const PAGE_SIZE = 100;
const RECENT_LIMIT = 60;

function invalid(message: string): never {
  throw new HttpError(422, 'VALIDATION_ERROR', message);
}

/** Owner identity is deliberately absent from both this parser and the tool schema. */
export function parseStudentQuery(input: unknown): StudentQuery {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('学生查询必须是对象');
  if (Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null)
    invalid('学生查询格式无效');
  const record = input as Record<string, unknown>;
  if (Reflect.ownKeys(record).some((key) => typeof key !== 'string' || !fields.has(key)))
    invalid('学生查询包含不支持的字段');
  if (!intents.includes(record.intent as StudentQuery['intent'])) invalid('不支持的学生查询意图');
  if (Object.hasOwn(record, 'ruleTopic')) {
    if (record.intent !== 'rules' || !ruleTopics.includes(record.ruleTopic as StudentRuleTopic))
      invalid('规则主题仅支持 rules 意图下的受控主题');
  }
  if (Object.hasOwn(record, 'minutesFromStart')) {
    if (
      record.intent !== 'rules' ||
      !['check_in', 'cancellation'].includes(String(record.ruleTopic)) ||
      typeof record.minutesFromStart !== 'number' ||
      !Number.isInteger(record.minutesFromStart) ||
      record.minutesFromStart < -1440 ||
      record.minutesFromStart > 1440
    )
      invalid('minutesFromStart 仅支持签到或取消规则，须为 -1440 至 1440 的整数分钟');
  }
  if (Object.hasOwn(record, 'clearFields')) {
    const cleared = record.clearFields;
    if (!Array.isArray(cleared) || !cleared.length || cleared.length > clearableFields.length)
      invalid('clearFields 必须为非空的受控条件列表');
    const unique = new Set<string>();
    for (const key of cleared) {
      if (typeof key !== 'string' || !clearableFields.includes(key as StudentClearField))
        invalid('clearFields 包含不支持的条件');
      if (unique.has(key)) invalid('clearFields 不可重复');
      if (Object.hasOwn(record, key)) invalid(`不能同时清除和设置 ${key}`);
      unique.add(key);
    }
  }
  for (const key of booleans) {
    if (Object.hasOwn(record, key) && typeof record[key] !== 'boolean')
      invalid(`${key} 必须为布尔值`);
  }
  for (const key of strings) {
    if (!Object.hasOwn(record, key)) continue;
    const value = record[key];
    if (
      typeof value !== 'string' ||
      !value.trim() ||
      value.length > (key === 'unsupportedPreference' ? 200 : 128)
    )
      invalid(`${key} 格式无效`);
    if (key === 'date' && !isValidBusinessDate(value)) invalid('日期必须为有效的 YYYY-MM-DD');
    if ((key === 'startTime' || key === 'endTime') && !timePattern.test(value))
      invalid('时间必须为 HH:mm');
    if ((key === 'roomId' || key === 'slotId' || key === 'reservationId') && !idPattern.test(value))
      invalid(`${key} 格式无效`);
  }
  if (
    record.period !== undefined &&
    !['morning', 'afternoon', 'evening'].includes(String(record.period))
  )
    invalid('时段仅支持上午、下午或晚上');
  if (
    typeof record.startTime === 'string' &&
    typeof record.endTime === 'string' &&
    record.startTime >= record.endTime
  )
    invalid('开始时间必须早于结束时间');
  const query = { ...record } as unknown as StudentQuery;
  if (query.clearFields) query.clearFields = [...query.clearFields];
  if (query.keyword) query.keyword = query.keyword.trim();
  if (query.unsupportedPreference) query.unsupportedPreference = query.unsupportedPreference.trim();
  return query;
}

export const studentQueryTool: AiTool = {
  type: 'function',
  function: {
    name: 'student_query',
    description:
      '只读查询当前登录学生的座位、本人预约、预约资格和规则。不可代替用户预约、取消或签到。首次找座必须明确日期；相对日期按服务器给定的上海今日解析：今天+0、明天+1、后天+2，本周/下周按周一开始；不明确则询问。date 仅传 YYYY-MM-DD，禁止猜测日期。没有时间则省略时间，让后端列出实际时段；上午/下午/晚上用 period。精确时间先匹配，覆盖时段必须由用户明确选择后回传 choice.query。slotId 仅使用后端返回的实际时段。严格靠窗或远离门需 strictPosition=true，用户接受相对排序后才能 acceptRelative=true；插座、安静等用 unsupportedPreference，不能擅自放宽。最新用户明确纠正优先于历史条件；明确取消条件必须用 clearFields，省略字段会继承旧值。地点不限用 ["keyword","roomId"]，时间不限用 ["startTime","endTime","period"]，不要求靠窗用 ["nearWindow"]，放弃安静等用 ["unsupportedPreference"]；未取消的日期、时间和偏好保留。clearFields 只执行本轮，不得重放旧清除指令，不可同时清除和设置同一字段。确认选项只能复用服务器给出的 query；同时修改条件时按最新要求提交修改及 clearFields。不得自行生成身份或数据库查询。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['intent'],
      properties: {
        intent: { type: 'string', enum: [...intents] },
        ruleTopic: {
          type: 'string',
          enum: [...ruleTopics],
          description:
            '仅 rules 使用。capabilities：能做什么/一般使用帮助；unsupported：学科作业、天气、闲聊等超出自习室服务范围的请求；booking：新手预约步骤及要求代订；booking_limits：日期范围/每日额度；cancellation：如何取消及要求代取消；check_in：签到方法/提前迟到假设及要求代签到；violations：一般违约规则；seat_preferences：位置及偏好能力；overview：完整规则。每轮重新判断，不继承旧主题；个人预约状态或取消原因用 reservations，个人违约/限制用 eligibility。',
        },
        minutesFromStart: {
          type: 'integer',
          minimum: -1440,
          maximum: 1440,
          description:
            '仅 rules 且 ruleTopic=check_in/cancellation。用户假设的相对预约开始时间，提前为负，迟到为正，刚开始为 0；迟到十分钟=10，提前一小时=-60。只转换用户明确给出的分钟/小时，不能猜测，不能传规则阈值或个人状态。',
        },
        clearFields: {
          type: 'array',
          minItems: 1,
          maxItems: clearableFields.length,
          uniqueItems: true,
          items: { type: 'string', enum: [...clearableFields] },
          description:
            '用户明确取消的旧条件，仅本轮执行。清除 keyword 连带取消 roomId/slotId；清除时间连带取消 slotId。保留其他条件，不得与同名新值一起传。',
        },
        date: {
          type: 'string',
          pattern: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.source,
          description: '上海业务日期；首次找座不可默认今天',
        },
        keyword: { type: 'string', maxLength: 128 },
        roomId: { type: 'string', pattern: idPattern.source },
        slotId: { type: 'string', pattern: idPattern.source },
        startTime: { type: 'string', pattern: timePattern.source },
        endTime: { type: 'string', pattern: timePattern.source },
        period: { type: 'string', enum: ['morning', 'afternoon', 'evening'] },
        nearWindow: { type: 'boolean' },
        awayFromDoor: { type: 'boolean' },
        strictPosition: { type: 'boolean' },
        acceptRelative: { type: 'boolean' },
        next: { type: 'boolean' },
        reservationId: { type: 'string', pattern: idPattern.source },
        unsupportedPreference: { type: 'string', maxLength: 200 },
      },
    },
  },
};

function inherit(input: StudentQuery, context: StudentContext): StudentQuery {
  const { clearFields, ...update } = input;
  // Rule questions are independent: missing topic means the complete rule overview,
  // and a new topic or question must not reuse an old hypothetical arrival time.
  if (input.intent === 'rules') return parseStudentQuery(update);
  // An offered choice is a complete server snapshot. In particular, accepting a
  // relaxation must not resurrect the unsupported preference from the old query.
  if (
    !clearFields &&
    context.pendingChoices?.some((c) => {
      const keys = Object.keys(c.query) as (keyof StudentQuery)[];
      return (
        keys.length === Object.keys(input).length &&
        keys.every((key) => c.query[key] === input[key])
      );
    })
  )
    return update;
  const prior =
    context.query?.intent === input.intent ? { ...context.query } : { intent: input.intent };
  delete prior.next;
  delete prior.clearFields;
  const cleared = new Set(clearFields);
  if (cleared.has('date') || (update.date !== undefined && update.date !== prior.date)) {
    if (prior.slotId) {
      delete prior.startTime;
      delete prior.endTime;
    }
    delete prior.slotId;
    delete prior.reservationId;
  }
  if (
    cleared.has('keyword') ||
    (update.keyword !== undefined && update.keyword !== prior.keyword)
  ) {
    delete prior.roomId;
    delete prior.slotId;
    delete prior.reservationId;
  }
  if (cleared.has('roomId') || (update.roomId !== undefined && update.roomId !== prior.roomId)) {
    if (update.roomId !== undefined && update.roomId !== prior.roomId) delete prior.keyword;
    delete prior.slotId;
    delete prior.reservationId;
  }
  if (cleared.has('slotId')) delete prior.reservationId;
  if (
    update.startTime !== undefined ||
    update.endTime !== undefined ||
    update.period !== undefined ||
    cleared.has('startTime') ||
    cleared.has('endTime') ||
    cleared.has('period')
  ) {
    delete prior.slotId;
    delete prior.reservationId;
  }
  if (update.period !== undefined) {
    delete prior.startTime;
    delete prior.endTime;
  }
  if (
    update.startTime !== undefined ||
    update.endTime !== undefined ||
    cleared.has('startTime') ||
    cleared.has('endTime')
  )
    delete prior.period;
  for (const key of cleared) delete prior[key];
  const query = { ...prior, ...update };
  if (!query.nearWindow && !query.awayFromDoor) {
    delete query.strictPosition;
    delete query.acceptRelative;
  }
  return parseStudentQuery(query);
}

type PublicRoom = Awaited<ReturnType<StudyRoomService['getPublicRoom']>>;
const normalizedRoomText = (value: string) =>
  value.normalize('NFKC').replace(/\s+/gu, '').toLowerCase();
const matchesRoomKeyword = (name: string, location: string, keyword: string) =>
  normalizedRoomText(name).includes(normalizedRoomText(keyword)) ||
  normalizedRoomText(location).includes(normalizedRoomText(keyword));
type Slot = PublicRoom['timeSlots'][number];
type SlotOption = { room: PublicRoom; slot: Slot };

function slotOrder(a: SlotOption, b: SlotOption): number {
  return (
    stableCompare(a.slot.startTime, b.slot.startTime) ||
    stableCompare(a.slot.endTime, b.slot.endTime) ||
    stableCompare(a.room.name, b.room.name) ||
    stableCompare(a.room.id, b.room.id) ||
    stableCompare(a.slot.id, b.slot.id)
  );
}

function matchesPeriod(
  slot: Pick<Slot, 'startTime' | 'endTime'>,
  period: NonNullable<StudentQuery['period']>,
): boolean {
  const range = {
    morning: ['00:00', '12:00'],
    afternoon: ['12:00', '18:00'],
    evening: ['18:00', '24:00'],
  }[period];
  return slot.startTime >= range[0]! && slot.endTime <= range[1]!;
}

function expectedUnavailable(error: unknown): boolean {
  return error instanceof HttpError && [404, 409].includes(error.statusCode);
}

function choice(label: string, query: StudentQuery): StudentChoice {
  return { id: randomUUID(), label, query };
}

type ExplainedReservation = ReservationSummaryView &
  Partial<Pick<ReservationDetailView, 'cancelReason' | 'cancelledAt' | 'timeline'>>;

function outageCancellation(reservation: ExplainedReservation): boolean {
  return (
    reservation.status === 'cancelled' &&
    reservation.cancelReason === OUTAGE_CANCELLATION_REASON &&
    Boolean(
      reservation.timeline?.some(
        (t) =>
          t.toStatus === 'cancelled' &&
          t.actorType === 'system' &&
          t.reason === OUTAGE_CANCELLATION_REASON,
      ),
    )
  );
}

function violationExplanation(violation: ViolationView): string {
  const resolution =
    violation.status === 'revoked'
      ? `；撤销时间 ${violation.resolvedAt ? toBusinessText(new Date(violation.resolvedAt)) : '未记录'}，撤销原因：${violation.resolutionReason ?? '未记录'}；已撤销记录不计入有效违约次数`
      : '';
  const interval =
    violation.startAt && violation.endAt
      ? ` ${toBusinessText(new Date(violation.startAt)).slice(-5)}-${toBusinessText(new Date(violation.endAt)).slice(-5)}`
      : '';
  return `记录 ${violation.id}：未签到失约，${violation.status === 'active' ? '生效' : '已撤销'}；${violation.reserveDate} ${violation.roomName} ${violation.seatNo}${interval}；发生时间 ${toBusinessText(new Date(violation.occurredAt))}；原因：${violation.reason}${resolution}。`;
}

function reservationExplanation(reservation: ExplainedReservation, now: Date): string {
  switch (reservation.status) {
    case 'checked_in':
      return '已经签到。';
    case 'completed':
      return '预约已完成。';
    case 'cancelled': {
      const cancelledAt = reservation.cancelledAt
        ? `取消时间 ${toBusinessText(new Date(reservation.cancelledAt))}。`
        : '';
      if (outageCancellation(reservation))
        return `预约由系统因签到服务中断取消，不计违约，不能签到。取消原因：${reservation.cancelReason}。${cancelledAt}`;
      return `预约已取消，不能签到。${reservation.cancelReason ? `记录的取消原因：${reservation.cancelReason}。` : '当前列表未提供取消原因，请查看预约详情。'}${cancelledAt}`;
    }
    case 'no_show':
      return '预约状态为失约（未签到）；关联违约是否生效或已撤销，以本人违约记录为准。';
    case 'pending': {
      const open = new Date(reservation.checkInWindow.openAt);
      const deadline = new Date(reservation.checkInWindow.deadline);
      if (now < open)
        return `尚未到签到时间；签到窗口为 ${toBusinessText(open)} 至 ${toBusinessText(deadline)}。`;
      if (now <= deadline)
        return `当前处于签到窗口，可前往预约页面签到，截止 ${toBusinessText(deadline)}。`;
      return `签到窗口已于 ${toBusinessText(deadline)} 结束，当前记录仍为待签到，等待状态任务处理；不代表仍可签到，也不直接认定已违约。`;
    }
  }
}

function rulesAnswer(query: StudentQuery, settings: OperationalSettingsView, now: Date): string {
  const r = settings.reservation;
  const v = settings.violation;
  const window = `签到窗口为开始前 ${CHECK_IN_BEFORE_MINUTES} 分钟至开始后 ${CHECK_IN_AFTER_MINUTES} 分钟（包含两端）。`;
  const cancellation = '只有尚未开始、仍为待签到的预约可以由本人取消；已签到的预约不支持取消。';
  const position = '靠窗、远离门只依据平面标注作本室相对排序，无法验证插座或安静程度。';
  const minutes = query.minutesFromStart;
  const relativeTime =
    minutes === undefined
      ? ''
      : minutes < 0
        ? `提前 ${-minutes} 分钟`
        : minutes > 0
          ? `迟到 ${minutes} 分钟`
          : '预约刚开始时';
  const topic = query.ruleTopic ?? 'overview';
  switch (topic) {
    case 'capabilities':
    case 'unsupported':
      return assistanceAnswers[topic];
    case 'booking':
      return `可以按这几步预约：\n1. 打开“自习室首页”，找到想去的自习室。\n2. 选择日期、实际开放时段和可用座位。\n3. 核对信息后，由你确认提交预约；成功后到“我的预约”查看记录。\n目前可选含今天在内的 ${r.advanceDays} 天，每日最多 ${r.dailyLimit} 次有效预约，时段必须尚未开始且不能与已有预约重叠。${window}\n我不能代你预约，也不能替室友占座；室友需要使用本人账号预约。`;
    case 'booking_limits': {
      const firstDate = toBusinessDate(now);
      const lastDate = addBusinessDays(firstDate, r.advanceDays - 1);
      const verdict = !query.date
        ? ''
        : query.date < firstDate
          ? `${query.date} 已经过去，不能预约。`
          : query.date > lastDate
            ? `${query.date} 尚未开放，当前不能预约，也不能提前占座。`
            : `${query.date} 在当前开放日期范围内；能否预约还要核查实际时段、余座和你的预约资格。`;
      return `${verdict}目前按上海时间开放含今天在内的 ${r.advanceDays} 天，即 ${firstDate} 至 ${lastDate}。每个预约日期最多 ${r.dailyLimit} 次有效预约，待签到和已签到的预约计入额度，已取消的预约不占额度；同一时间不能重复预约，只能选择尚未开始的完整开放时段。助手不能修改预约额度。这是通用额度，你本人还剩多少次需要按具体日期查询预约资格。`;
    }
    case 'privacy':
      return '我只按当前登录账号查询本人的预约、违约和限制记录，不能替你查看其他同学的记录，也不能读取账号密码或导出用户手机号。其他同学使用自己的账号也不能通过我查询你的个人记录。不要把账号交给别人使用；管理员在其权限范围内可以处理预约事务。';
    case 'system_cancellation':
      return `系统取消需要区分具体原因。如果签到状态任务发生中断，超过签到截止后的 ${NO_SHOW_GRACE_MINUTES} 分钟宽限，系统会取消预约而不计违约。其他取消原因不能据此推断；具体原因和是否关联违约应查询本人的预约详情和违约记录。`;
    case 'cancellation': {
      const verdict =
        minutes === undefined
          ? '取消要在预约开始前操作。'
          : minutes < 0
            ? `可以，${relativeTime}尚未开始，前提是预约仍为待签到。`
            : `不能，${relativeTime}已经到达或超过开始时间，学生不能自行取消，请联系管理员。`;
      return `${verdict}${cancellation}在开始前按规则取消的预约不计违约，但不会清除已有违约或限制。打开“我的预约”，找到对应预约后选择取消并确认。我不能代你取消预约。若想查某条预约为什么被取消，需要查询该预约的实际记录。`;
    }
    case 'check_in': {
      const verdict =
        minutes === undefined
          ? ''
          : minutes < -CHECK_IN_BEFORE_MINUTES
            ? `不能，${relativeTime}还没到签到时间，要等到开始前 ${CHECK_IN_BEFORE_MINUTES} 分钟。`
            : minutes > CHECK_IN_AFTER_MINUTES
              ? `不能，${relativeTime}已超过签到截止时间；是否记为违约需以后台处理和本人记录为准。`
              : `可以，${relativeTime}仍在允许的签到时间内。`;
      return `${verdict}${window}前提是你本人的预约仍为待签到，并使用对应自习室的有效签到码。打开“我的预约”，进入对应预约扫码签到，也可在该页面上传二维码图片或粘贴签到数据。我不能代你签到，也不接收签到凭证；某条预约当前能否签到，以它的实际状态和签到窗口为准。`;
    }
    case 'violations':
      return `未在签到窗口内签到的待签到预约，由后台状态任务处理为失约；不要仅凭迟到就认定某条记录已经违约。有效违约达到 ${v.threshold} 次将限制预约 ${v.restrictionDays} 天；已撤销的记录不计入有效次数，已有生效限制以账号记录为准。若状态任务中断、超过签到截止后的 ${NO_SHOW_GRACE_MINUTES} 分钟宽限，系统会取消该预约而不计违约。本人是否被限制、何时恢复，需要查询本人的违约及限制记录。我不能删除或撤销违约，也不能解除限制；如有异议，请到“反馈工单”说明预约编号和情况，由管理员核查。`;
    case 'seat_preferences':
      return query.unsupportedPreference
        ? `目前无法可靠核验“${query.unsupportedPreference}”，不能保证这些设施或环境条件。可以查看自习室公开说明，或向管理员确认后再预约。${position}`
        : position;
    case 'time_range':
      return '开始时间必须早于结束时间。请把上午、下午或晚上说清楚，比如“明天下午两点到四点”。目前只能预约同一天的完整开放时段，不能跨午夜拼接预约。';
    case 'booking_confirmation':
      return '我没有替你创建预约。你可以进入推荐座位的确认页，核对后自行提交；提交成功后在“我的预约”查看实际记录。';
    case 'overview':
      return `预约日期按上海时间计算，开放未来 ${r.advanceDays} 天（含今天），每日最多 ${r.dailyLimit} 次有效预约；只能预约尚未开始的完整开放时段，同一时间不能重复预约。自习室、时段和座位必须可用，账号须正常且不在限制期。${window}超时待签到记录由后台处理，状态任务超过 ${NO_SHOW_GRACE_MINUTES} 分钟的中断宽限时会取消而不计违约。有效违约达到 ${v.threshold} 次将限制预约 ${v.restrictionDays} 天；已有生效限制以账号记录为准。取消须在开始前操作；助手仅提供查询，请到预约页面完成预约、取消或签到。${position}`;
  }
}

export class StudentBusinessQueries implements StudentQueryExecutor {
  private readonly now: () => Date;

  constructor(
    private readonly services: {
      rooms: StudyRoomService;
      reservations: ReservationService;
      violations: ViolationService;
      settings: OperationalSettingsService;
      now?: () => Date;
    },
  ) {
    this.now = services.now ?? (() => new Date());
  }

  async execute(
    owner: string,
    input: unknown,
    context: StudentContext,
    signal: AbortSignal,
  ): Promise<StudentResult> {
    signal.throwIfAborted();
    if (typeof owner !== 'string' || !owner.trim())
      throw new HttpError(401, 'UNAUTHORIZED', '请先登录');
    const query = inherit(parseStudentQuery(input), context);
    const now = this.now();
    const actor: ReservationActor = { id: owner, role: 'student' };
    const recent = [...(context.recentCandidateIds ?? [])];
    const make = (
      answer: string,
      extra: {
        facts?: Record<string, AiScalar>;
        candidates?: StudentCandidate[];
        reservations?: StudentReservationCard[];
        options?: StudentChoice[];
        links?: StudentResult['links'];
      } = {},
    ): StudentResult => {
      signal.throwIfAborted();
      const candidates = extra.candidates ?? [];
      const recentCandidateIds = [...new Set([...recent, ...candidates.map((c) => c.id)])].slice(
        -RECENT_LIMIT,
      );
      return {
        answer,
        generatedAt: now.toISOString(),
        context: { query, recentCandidateIds, pendingChoices: extra.options ?? [] },
        facts: { ...extra.facts, summary: answer },
        candidates,
        reservations: extra.reservations ?? [],
        links: extra.links ?? [],
        ...(extra.options ? { clarification: { question: answer, options: extra.options } } : {}),
      };
    };
    // Scope/help responses contain no business findings and need no settings or records.
    if (
      query.intent === 'rules' &&
      (query.ruleTopic === 'capabilities' || query.ruleTopic === 'unsupported')
    )
      return make(assistanceAnswers[query.ruleTopic]);
    const settings = await this.services.settings.getAll();
    signal.throwIfAborted();

    if (query.intent === 'rules') {
      const r = settings.reservation,
        v = settings.violation;
      return make(rulesAnswer(query, settings, now), {
        links: query.ruleTopic === 'violations' ? [{ label: '反馈工单', path: '/feedback' }] : [],
        facts: {
          advanceDays: r.advanceDays,
          dailyLimit: r.dailyLimit,
          violationThreshold: v.threshold,
          restrictionDays: v.restrictionDays,
          checkInBeforeMinutes: CHECK_IN_BEFORE_MINUTES,
          checkInAfterMinutes: CHECK_IN_AFTER_MINUTES,
        },
      });
    }

    if (query.intent === 'reservations') {
      let reservations: ExplainedReservation[];
      if (query.reservationId) {
        reservations = [await this.services.reservations.getDetail(actor, query.reservationId)];
      } else {
        reservations = await this.allPages(
          (page) =>
            this.services.reservations.listMine(actor, {
              page,
              pageSize: PAGE_SIZE,
              ...(query.date ? { dateFrom: query.date, dateTo: query.date } : {}),
            }),
          signal,
        );
        reservations = reservations.filter(
          (r) =>
            (!query.roomId || r.roomId === query.roomId) &&
            (!query.keyword || matchesRoomKeyword(r.roomName, r.roomLocation, query.keyword)) &&
            (!query.startTime ||
              toBusinessText(new Date(r.startAt)).slice(-5) === query.startTime) &&
            (!query.endTime || toBusinessText(new Date(r.endAt)).slice(-5) === query.endTime) &&
            (!query.period ||
              matchesPeriod(
                {
                  startTime: toBusinessText(new Date(r.startAt)).slice(-5),
                  endTime: toBusinessText(new Date(r.endAt)).slice(-5),
                },
                query.period,
              )),
        );
        if (reservations.length === 1)
          reservations = [await this.services.reservations.getDetail(actor, reservations[0]!.id)];
      }
      const cards: StudentReservationCard[] = reservations.map((r) => ({
        ...r,
        explanation: reservationExplanation(r, now),
      }));
      if (!cards.length) return make('没有找到符合条件的本人预约。', { facts: { total: 0 } });
      if (cards.length > 1)
        return make(`找到 ${cards.length} 条本人预约，请选择需要查看的预约。`, {
          reservations: cards,
          facts: { total: cards.length },
          options: cards.map((r) =>
            choice(
              `${r.reserveDate} ${toBusinessText(new Date(r.startAt)).slice(-5)}-${toBusinessText(new Date(r.endAt)).slice(-5)} ${r.roomName} ${r.roomLocation} ${r.seatNo}（${r.id}）`,
              { ...query, reservationId: r.id },
            ),
          ),
        });
      const r = cards[0]!,
        detail = reservations[0]!;
      return make(
        `${r.reserveDate} ${r.roomName}（${r.roomLocation}）${r.seatNo}，${toBusinessText(new Date(r.startAt)).slice(-5)}-${toBusinessText(new Date(r.endAt)).slice(-5)}。${r.explanation}`,
        {
          reservations: cards,
          facts: {
            total: 1,
            reservationId: r.id,
            status: r.status,
            cancelReason: detail.cancelReason ?? null,
            cancelledAt: detail.cancelledAt ?? null,
            cancellationKind:
              r.status === 'cancelled'
                ? outageCancellation(detail)
                  ? 'system_outage'
                  : 'cancelled'
                : null,
          },
        },
      );
    }

    if (query.intent === 'eligibility') {
      const page = await this.services.violations.listMine(owner, { page: 1, pageSize: PAGE_SIZE });
      const records = await this.allPages(
        (index) =>
          index === 1
            ? Promise.resolve(page)
            : this.services.violations.listMine(owner, { page: index, pageSize: PAGE_SIZE }),
        signal,
      );
      const summary = page.summary;
      const restriction = summary.restrictionUntil
        ? `当前处于预约限制期，截止 ${toBusinessText(new Date(summary.restrictionUntil))}。`
        : '当前没有生效中的违约预约限制。';
      const historyText = records.length
        ? `本人违约明细共 ${records.length} 条（包含生效及已撤销记录）：${records.map(violationExplanation).join('')}`
        : '没有查询到本人违约明细记录。';
      const violationText = `本人有效违约 ${summary.activeCount} 次，当前阈值 ${summary.threshold} 次，限制期规则 ${summary.restrictionDays} 天。${restriction}${historyText}`;
      const facts: Record<string, AiScalar> = {
        violationCount: summary.activeCount,
        restrictionUntil: summary.restrictionUntil,
        violationRecordCount: records.length,
        violationRecords: JSON.stringify(records),
        violationThreshold: summary.threshold,
        restrictionDays: summary.restrictionDays,
      };
      if (!query.date)
        return make(
          `${violationText}如需检查具体预约资格，请提供日期和实际开放时段；未核查每日额度、账号状态和时间重叠。`,
          { facts },
        );
      let interval =
        query.startTime && query.endTime
          ? {
              startAt: combineBusinessDateTime(query.date, query.startTime),
              endAt: combineBusinessDateTime(query.date, query.endTime),
            }
          : undefined;
      if (query.slotId && query.roomId) {
        try {
          validateBookableDate(query.date, now, settings.reservation.advanceDays);
        } catch (error) {
          return make(
            `${violationText}${error instanceof Error ? error.message : '预约日期无效'}`,
            { facts },
          );
        }
        let room: PublicRoom;
        try {
          room = await this.services.rooms.getPublicRoom(query.roomId, query.date);
        } catch (error) {
          if (!expectedUnavailable(error)) throw error;
          return make(`${violationText}所选自习室当前不可预约。`, { facts });
        }
        const slot = room.timeSlots.find(
          (s) => s.id === query.slotId && s.status === 'active' && s.bookableFrom <= query.date!,
        );
        if (
          !slot ||
          room.status !== 'open' ||
          room.bookableFrom > query.date ||
          (query.startTime && query.startTime !== slot.startTime) ||
          (query.endTime && query.endTime !== slot.endTime)
        ) {
          return make(`${violationText}所选时段不可用或与时间条件不一致，请重新选择实际时段。`, {
            facts,
          });
        }
        interval = {
          startAt: combineBusinessDateTime(query.date, slot.startTime),
          endAt: combineBusinessDateTime(query.date, slot.endTime),
        };
      }
      const eligibility = await this.services.reservations.checkEligibility(
        actor,
        query.date,
        interval,
      );
      return make(
        `${violationText}${query.date}：${eligibility.allowed ? `当前账号及每日额度检查通过，已使用 ${eligibility.activeCount}/${eligibility.dailyLimit} 次。${interval ? '所查时间范围未发现已有预约重叠；仍需核查实际时段及座位可用性。' : '尚未提供完整时间范围，未检查时间重叠或座位可用性。'}` : `${eligibility.reasons.join('；')}。`}`,
        {
          facts: {
            ...facts,
            allowed: eligibility.allowed,
            activeCount: eligibility.activeCount,
            dailyLimit: eligibility.dailyLimit,
          },
        },
      );
    }

    if (!query.date) {
      return make('请先明确预约日期（上海时间，YYYY-MM-DD），再查找座位。', {
        options: [0, 1]
          .filter((i) => i < settings.reservation.advanceDays)
          .map((i) => {
            const date = addBusinessDays(toBusinessDate(now), i);
            return choice(`${i ? '明天' : '今天'} ${date}`, { ...query, date });
          }),
      });
    }
    const date = query.date;
    try {
      validateBookableDate(date, now, settings.reservation.advanceDays);
    } catch (error) {
      return make(error instanceof Error ? error.message : '预约日期无效', { options: [] });
    }
    if (query.unsupportedPreference) {
      const relaxed = { ...query };
      delete relaxed.unsupportedPreference;
      return make(
        `目前无法可靠核验“${query.unsupportedPreference}”这个条件。你愿意放弃这个条件，继续按其余要求找座吗？`,
        { options: [choice('放弃无法验证的条件，继续查询', relaxed)] },
      );
    }
    if (query.strictPosition && !query.acceptRelative && (query.nearWindow || query.awayFromDoor)) {
      return make(
        '平面图只能提供本室相对位置排序，不能保证绝对靠窗或最远离门。是否接受相对排序？',
        { options: [choice('接受相对位置排序', { ...query, acceptRelative: true })] },
      );
    }
    const eligibility = await this.services.reservations.checkEligibility(actor, date);
    signal.throwIfAborted();
    if (!eligibility.allowed)
      return make(`当前无法预约：${eligibility.reasons.join('；')}。`, {
        facts: {
          allowed: false,
          dailyLimit: eligibility.dailyLimit,
          activeCount: eligibility.activeCount,
        },
      });

    let rooms: PublicRoom[];
    if (query.roomId) {
      try {
        rooms = [await this.services.rooms.getPublicRoom(query.roomId, date)];
      } catch (error) {
        if (!expectedUnavailable(error)) throw error;
        rooms = [];
      }
    } else {
      let summaries = await this.allPages(
        (page) =>
          this.services.rooms.listPublicRooms({
            date,
            page,
            pageSize: PAGE_SIZE,
            ...(query.keyword ? { keyword: query.keyword } : {}),
          }),
        signal,
      );
      // SQL keyword matching cannot match a user omitting spaces or typing full-width
      // room numbers. Fall back to the date's public list, then normalize locally.
      if (!summaries.length && query.keyword) {
        summaries = await this.allPages(
          (page) => this.services.rooms.listPublicRooms({ date, page, pageSize: PAGE_SIZE }),
          signal,
        );
      }
      rooms = [];
      for (const summary of summaries) {
        signal.throwIfAborted();
        try {
          rooms.push(await this.services.rooms.getPublicRoom(summary.id, date));
        } catch (error) {
          if (!expectedUnavailable(error)) throw error;
        }
      }
    }
    rooms = rooms
      .filter(
        (r) =>
          r.status === 'open' &&
          r.bookableFrom <= date &&
          (!query.keyword || matchesRoomKeyword(r.name, r.location, query.keyword)),
      )
      .sort((a, b) => stableCompare(a.name, b.name) || stableCompare(a.id, b.id));
    if (!rooms.length)
      return make('没有找到所选日期可预约的自习室，请调整自习室名称或位置。', {
        facts: { roomCount: 0 },
      });
    if (!query.roomId && query.keyword) {
      const exact = rooms.filter(
        (r) => normalizedRoomText(r.name) === normalizedRoomText(query.keyword!),
      );
      if (exact.length > 1)
        return make('存在多个同名自习室，请按位置选择。', {
          options: exact.map((r) =>
            choice(`${r.name} · ${r.location}（${r.id}）`, { ...query, roomId: r.id }),
          ),
        });
    }
    let options: SlotOption[] = rooms
      .flatMap((room) =>
        room.timeSlots
          .filter(
            (slot) =>
              slot.status === 'active' &&
              slot.bookableFrom <= date &&
              slot.startTime < slot.endTime &&
              combineBusinessDateTime(date, slot.startTime) > now,
          )
          .map((slot) => ({ room, slot })),
      )
      .sort(slotOrder);
    const chooseSlots = (question: string, available: SlotOption[]) =>
      make(question, {
        options: available.map(({ room, slot }) => {
          const selected = {
            ...query,
            roomId: room.id,
            slotId: slot.id,
            startTime: slot.startTime,
            endTime: slot.endTime,
          };
          delete selected.period;
          return choice(
            `${room.name} · ${room.location} ${slot.label}（${slot.startTime}-${slot.endTime}）`,
            selected,
          );
        }),
      });
    if (query.slotId) {
      options = options.filter(
        (o) =>
          o.slot.id === query.slotId &&
          (!query.startTime || query.startTime === o.slot.startTime) &&
          (!query.endTime || query.endTime === o.slot.endTime),
      );
      if (!options.length)
        return make('所选开放时段已开始、不可用或与当前条件不一致，请重新选择实际时段。', {
          options: [],
        });
    } else if (query.startTime && query.endTime) {
      const exact = options.filter(
        (o) => o.slot.startTime === query.startTime && o.slot.endTime === query.endTime,
      );
      if (exact.length) options = exact;
      else {
        const covering = options.filter(
          (o) => o.slot.startTime <= query.startTime! && o.slot.endTime >= query.endTime!,
        );
        if (covering.length)
          return chooseSlots(
            `没有完全一致的开放时段。以下时段覆盖所需时间，需预约完整时段，请明确确认。签到按完整预约的开始时间计算，最晚为开始后 ${CHECK_IN_AFTER_MINUTES} 分钟，晚到不会顺延。`,
            covering,
          );
        return chooseSlots('没有匹配所需时间的开放时段，请选择其他实际时段。', options);
      }
    } else if (query.period) {
      options = options.filter((o) => matchesPeriod(o.slot, query.period!));
      return chooseSlots(
        options.length
          ? '请选择该时间段内的实际开放时段。'
          : '该时间段内没有尚未开始的实际开放时段，请调整日期或时间。',
        options,
      );
    } else {
      options = options.filter(
        (o) =>
          (!query.startTime || o.slot.startTime === query.startTime) &&
          (!query.endTime || o.slot.endTime === query.endTime),
      );
      return chooseSlots(
        options.length
          ? '请选择一个实际开放时段。'
          : '没有尚未开始的可预约开放时段，请调整日期或自习室。',
        options,
      );
    }
    if (!options.length) return make('没有符合条件且尚未开始的可预约开放时段。', { options: [] });

    const grouped = new Map<string, StudentCandidate[]>();
    const limitations = new Set<string>();
    const blocked = new Set<string>();
    const intervalChecks = new Map<
      string,
      Awaited<ReturnType<ReservationService['checkEligibility']>>
    >();
    const excluded = new Set(query.next ? recent : []);
    for (const { room, slot } of options) {
      signal.throwIfAborted();
      const interval = {
        startAt: combineBusinessDateTime(date, slot.startTime),
        endAt: combineBusinessDateTime(date, slot.endTime),
      };
      const intervalKey = `${slot.startTime}-${slot.endTime}`;
      let allowed = intervalChecks.get(intervalKey);
      if (!allowed) {
        allowed = await this.services.reservations.checkEligibility(actor, date, interval);
        intervalChecks.set(intervalKey, allowed);
      }
      if (!allowed.allowed) {
        allowed.reasons.forEach((r) => blocked.add(r));
        continue;
      }
      let inventory: Awaited<ReturnType<StudyRoomService['getPublicSeats']>>;
      try {
        inventory = await this.services.rooms.getPublicSeats(room.id, date, slot.id);
      } catch (error) {
        if (!expectedUnavailable(error)) throw error;
        continue;
      }
      signal.throwIfAborted();
      if (
        inventory.roomId !== room.id ||
        inventory.date !== date ||
        inventory.slot.id !== slot.id ||
        new Date(inventory.slot.startAt).getTime() !== interval.startAt.getTime() ||
        new Date(inventory.slot.endAt).getTime() !== interval.endAt.getTime()
      )
        continue;
      const ranked = rankSeats(inventory.seats, room.layoutElements, query);
      ranked.limitations.forEach((l) => limitations.add(`${room.name}：${l}`));
      const candidates = grouped.get(room.id) ?? [];
      for (const seat of ranked.seats) {
        const id = `${room.id}:${slot.id}:${seat.id}:${date}`;
        if (excluded.has(id)) continue;
        candidates.push({
          id,
          roomId: room.id,
          roomName: room.name,
          roomLocation: room.location,
          seatId: seat.id,
          seatNo: seat.seatNo,
          slotId: slot.id,
          date,
          startAt: inventory.slot.startAt,
          endAt: inventory.slot.endAt,
          reasons: [
            '当前查询时座位可用，已通过本人预约限制、当日额度及时间重叠检查',
            ...seat.reasons,
          ],
          limitations: [...ranked.limitations, '可用性可能变化，提交预约时需再次校验'],
        });
      }
      grouped.set(room.id, candidates);
    }
    const candidates = roundRobin([...grouped.values()], 3);
    const notes = [...limitations].join('；');
    if (!candidates.length)
      return make(
        `${query.next ? '没有更多未推荐过的候选座位。' : '没有找到可预约的候选座位。'}${[...blocked].join('；')}${notes ? ` ${notes}。` : ''}`,
        { facts: { candidateCount: 0 } },
      );
    const descriptions = candidates
      .map(
        (c) =>
          `${c.roomName}（${c.roomLocation}）${c.seatNo}，${c.date} ${toBusinessText(new Date(c.startAt)).slice(-5)}-${toBusinessText(new Date(c.endAt)).slice(-5)}（签到截止 ${toBusinessText(new Date(new Date(c.startAt).getTime() + CHECK_IN_AFTER_MINUTES * 60_000)).slice(-5)}）`,
      )
      .join('；');
    return make(
      `找到 ${candidates.length} 个候选座位：${descriptions}。${notes ? `${notes}。` : ''}签到按完整预约开始时间计算，晚到不会顺延。当前仅查询，尚未预约；提交时会重新校验可用性。`,
      {
        candidates,
        facts: {
          candidateCount: candidates.length,
          date,
          dailyLimit: eligibility.dailyLimit,
          activeCount: eligibility.activeCount,
        },
      },
    );
  }

  private async allPages<T>(
    read: (page: number) => Promise<{ items: T[]; total: number; pageSize: number }>,
    signal: AbortSignal,
  ): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1; ; page++) {
      signal.throwIfAborted();
      const result = await read(page);
      signal.throwIfAborted();
      items.push(...result.items);
      if (!result.items.length || page * result.pageSize >= result.total) return items;
    }
  }
}
