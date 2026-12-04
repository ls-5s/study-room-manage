import type { LayoutElementInput } from './study-room-layout.js';
import { formatSeatNumber } from './study-room-time.js';

export interface LibraryDemoSeat {
  seatNo: string;
  seatPrefix: string;
  positionX: number;
  positionY: number;
  status: 'available' | 'maintenance' | 'disabled';
  remark: string | null;
}

export interface LibraryDemoLayout {
  elements: LayoutElementInput[];
  seats: LibraryDemoSeat[];
  gridRows: number;
  gridColumns: number;
}

interface TableSpec {
  id: string;
  prefix: string;
  x: number;
  y: number;
  orientation: 'horizontal' | 'vertical';
  seatsPerSide: number;
}

const tables: readonly TableSpec[] = [
  { id: 'adult-table-1', prefix: 'AD', x: 0.17, y: 0.22, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'adult-table-2', prefix: 'AD', x: 0.32, y: 0.22, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'adult-table-3', prefix: 'AD', x: 0.17, y: 0.33, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'adult-table-4', prefix: 'AD', x: 0.32, y: 0.33, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'quiet-table-1', prefix: 'QZ', x: 0.18, y: 0.69, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'quiet-table-2', prefix: 'QZ', x: 0.18, y: 0.82, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'quiet-table-3', prefix: 'QZ', x: 0.32, y: 0.69, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'quiet-table-4', prefix: 'QZ', x: 0.32, y: 0.82, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'quiet-table-5', prefix: 'QZ', x: 0.86, y: 0.7, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'quiet-table-6', prefix: 'QZ', x: 0.86, y: 0.83, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'group-table-1', prefix: 'GR', x: 0.85, y: 0.16, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'group-table-2', prefix: 'GR', x: 0.85, y: 0.25, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'group-table-3', prefix: 'GR', x: 0.85, y: 0.34, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'child-table-1', prefix: 'CH', x: 0.63, y: 0.69, orientation: 'horizontal', seatsPerSide: 2 },
  { id: 'child-table-2', prefix: 'CH', x: 0.63, y: 0.8, orientation: 'horizontal', seatsPerSide: 2 },
  { id: 'child-table-3', prefix: 'CH', x: 0.63, y: 0.91, orientation: 'horizontal', seatsPerSide: 2 },
  { id: 'periodical-table-1', prefix: 'PJ', x: 0.64, y: 0.16, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'periodical-table-2', prefix: 'PJ', x: 0.64, y: 0.25, orientation: 'horizontal', seatsPerSide: 3 },
  { id: 'periodical-table-3', prefix: 'PJ', x: 0.64, y: 0.34, orientation: 'horizontal', seatsPerSide: 3 },
];

function fixedElement(
  id: string,
  type: LayoutElementInput['type'],
  x: number,
  y: number,
  width: number,
  height: number,
  label: string | null,
): LayoutElementInput {
  return { id, type, x, y, width, height, rotation: 0, label };
}

function createTableGroup(spec: TableSpec, sequence: number) {
  const horizontal = spec.orientation === 'horizontal';
  const table: LayoutElementInput = {
    id: spec.id,
    type: 'table',
    x: spec.x,
    y: spec.y,
    width: horizontal ? 0.11 : 0.045,
    height: horizontal ? 0.035 : 0.13,
    rotation: 0,
    label: null,
  };
  const seatOffset = horizontal ? 0.042 : 0.04;
  const seats: LibraryDemoSeat[] = [];
  const sides = horizontal
    ? [
        { x: 0, y: -seatOffset },
        { x: 0, y: seatOffset },
      ]
    : [
        { x: -seatOffset, y: 0 },
        { x: seatOffset, y: 0 },
      ];
  for (const side of sides) {
    for (let index = 0; index < spec.seatsPerSide; index += 1) {
      const spread =
        spec.seatsPerSide === 1
          ? 0
          : ((index + 0.5) / spec.seatsPerSide - 0.5) *
            (horizontal ? table.width : table.height) *
            1;
      seats.push({
        seatPrefix: spec.prefix,
        seatNo: formatSeatNumber(spec.prefix, sequence + seats.length + 1),
        positionX: Math.round((spec.x + side.x + (horizontal ? spread : 0)) * 1_000_000) / 1_000_000,
        positionY: Math.round((spec.y + side.y + (horizontal ? 0 : spread)) * 1_000_000) / 1_000_000,
        status: 'available',
        remark: null,
      });
    }
  }
  return { table, seats };
}

export function createLibraryStudyRoomLayout(): LibraryDemoLayout {
  const elements: LayoutElementInput[] = [
    fixedElement('zone-adult', 'zone', 0.29, 0.24, 0.3, 0.3, '成人阅览区'),
    fixedElement('zone-periodical', 'zone', 0.64, 0.24, 0.2, 0.3, '期刊区'),
    fixedElement('zone-group', 'zone', 0.85, 0.24, 0.22, 0.3, '研习间'),
    fixedElement('zone-quiet', 'zone', 0.245, 0.75, 0.28, 0.31, '静音自习区'),
    fixedElement('zone-child', 'zone', 0.64, 0.77, 0.15, 0.36, '儿童阅读区'),
    fixedElement('zone-window', 'zone', 0.85, 0.76, 0.21, 0.24, '靠窗自习区'),
    fixedElement('aisle-main', 'aisle', 0.5, 0.45, 0.84, 0.07, '中央主过道'),
    fixedElement('aisle-upper', 'aisle', 0.4975, 0.255, 0.055, 0.27, '纵向通道'),
    fixedElement('aisle-lower', 'aisle', 0.4975, 0.74, 0.055, 0.38, '纵向通道'),
    fixedElement('window-north-1', 'window', 0.22, 0.045, 0.16, 0.016, '窗'),
    fixedElement('window-north-2', 'window', 0.5, 0.045, 0.16, 0.016, '窗'),
    fixedElement('window-north-3', 'window', 0.78, 0.045, 0.16, 0.016, '窗'),
    fixedElement('door-entry-main', 'door', 0.08, 0.94, 0.055, 0.028, '主入口'),
    fixedElement('door-group-1', 'door', 0.8, 0.4, 0.045, 0.028, '研习间门'),
    fixedElement('door-group-2', 'door', 0.86, 0.4, 0.045, 0.028, '研习间门'),
    fixedElement('door-group-3', 'door', 0.92, 0.4, 0.045, 0.028, '研习间门'),
    fixedElement('service-main', 'service', 0.12, 0.1, 0.16, 0.06, '服务台'),
    fixedElement('service-side', 'service', 0.89, 0.94, 0.13, 0.05, '咨询台'),
    fixedElement('board-discussion', 'board', 0.84, 0.1, 0.14, 0.025, '讨论白板'),
    fixedElement('shelf-separator-1', 'shelf', 0.12, 0.52, 0.2, 0.025, '工具书'),
    fixedElement('shelf-separator-2', 'shelf', 0.76, 0.52, 0.16, 0.025, '期刊架'),
    fixedElement('shelf-child', 'shelf', 0.59, 0.52, 0.14, 0.022, '绘本架'),
    fixedElement('shelf-window', 'shelf', 0.88, 0.52, 0.12, 0.022, '阅览架'),
    fixedElement('label-restroom', 'label', 0.2, 0.98, 0.09, 0.028, '公共通道'),
  ];
  const seats: LibraryDemoSeat[] = [];
  const sequenceByPrefix = new Map<string, number>();
  for (const spec of tables) {
    const sequence = sequenceByPrefix.get(spec.prefix) ?? 0;
    const group = createTableGroup(spec, sequence);
    elements.push(group.table);
    seats.push(...group.seats);
    sequenceByPrefix.set(spec.prefix, sequence + group.seats.length);
  }
  for (const seat of seats) {
    if (seat.seatNo === 'QZ-07') {
      seat.status = 'maintenance';
      seat.remark = '椅面维修';
    } else if (seat.seatNo === 'GR-03') {
      seat.status = 'disabled';
      seat.remark = '靠近设备柜，暂停使用';
    }
  }
  return {
    elements,
    seats,
    gridRows: Math.ceil(seats.length / 50),
    gridColumns: Math.min(50, seats.length),
  };
}
