import type { LibraryDemoLayout, LibraryDemoSeat } from './library-study-room-layout.js';
import type { LayoutElementInput } from './study-room-layout.js';

export const GRAND_LIBRARY_NAME = '中央图书馆 · 500席综合阅览中心';
export const GRAND_LIBRARY_LOCATION = '中央图书馆 5F · 综合阅览层';
export const GRAND_LIBRARY_DESCRIPTION =
  '共500席：综合阅览192席、静音自习144席、期刊阅读64席、北侧采光长台40席、六间研习室60席。主通道连接东西入口，南侧通道通往研习室与楼梯。借还书、检索和打印位于入口附近；研习室可轻声讨论，其余区域保持安静。';

const rounded = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

export function createGrandLibraryLayout(): LibraryDemoLayout {
  const elements: LayoutElementInput[] = [];
  const seats: LibraryDemoSeat[] = [];
  const sequence = new Map<string, number>();
  function element(id: string, type: LayoutElementInput['type'], x: number, y: number,
    width: number, height: number, label: string, rotation = 0) {
    elements.push({ id, type, x: rounded(x), y: rounded(y), width: rounded(width), height: rounded(height), rotation, label });
  }
  function chair(prefix: string, x: number, y: number, remark: string) {
    const number = (sequence.get(prefix) ?? 0) + 1;
    sequence.set(prefix, number);
    seats.push({ seatNo: `${prefix}-${String(number).padStart(3, '0')}`, seatPrefix: prefix,
      positionX: rounded(x), positionY: rounded(y), status: 'available', remark });
  }
  function table(id: string, prefix: string, x: number, y: number, perSide: number,
    width: number, height: number, vertical: boolean, label: string, remark: string, singleSide = false) {
    element(id, 'table', x, y, width, height, label);
    const sides = singleSide ? [1] : [-1, 1];
    for (const side of sides) for (let index = 0; index < perSide; index++) {
      const spread = ((index + 0.5) / perSide - 0.5) * (vertical ? height : width);
      chair(prefix, x + (vertical ? side * 0.023 : spread), y + (vertical ? spread : side * (singleSide ? 0.024 : 0.018)), remark);
    }
  }

  // Circulation separates quiet desks from the entrance services and study rooms.
  element('main-spine', 'aisle', 0.5, 0.575, 0.92, 0.05, '东西主通道');
  element('north-spine', 'aisle', 0.5, 0.32, 0.035, 0.47, '北侧通道');
  element('south-spine', 'aisle', 0.375, 0.77, 0.035, 0.39, '南侧通道');
  element('study-front-passage', 'aisle', 0.6725, 0.625, 0.595, 0.026, '研习前厅');
  element('study-middle-passage', 'aisle', 0.6725, 0.775, 0.595, 0.03, '研习走廊');
  element('study-east-passage', 'aisle', 0.9575, 0.69, 0.025, 0.19, '东侧通道');

  element('zone-comprehensive', 'zone', 0.27, 0.33, 0.42, 0.44, '综合阅览 · 192席');
  element('zone-quiet', 'zone', 0.735, 0.33, 0.43, 0.44, '静音自习 · 144席');
  element('zone-periodical', 'zone', 0.2, 0.80, 0.30, 0.30, '期刊阅读 · 64席');
  element('zone-window', 'zone', 0.5, 0.075, 0.885, 0.05, '采光长台 · 40席');

  for (const [row, y] of [0.166, 0.2358, 0.3056, 0.3754, 0.4452, 0.515].entries()) {
    for (const [column, x] of [0.105, 0.215, 0.325, 0.435].entries()) {
      table(`reading-${row}-${column}`, 'ZH', x, y, 4, 0.078, 0.024, false, '阅览桌', '综合阅览区 · 八人阅览桌');
    }
  }
  for (const [row, y] of [0.22, 0.45].entries()) {
    for (const [column, x] of [0.552, 0.626, 0.700, 0.774, 0.848, 0.922].entries()) {
      table(`quiet-${row}-${column}`, 'JY', x, y, 6, 0.020, 0.18, true, '静阅长桌', '静音自习区 · 请勿交谈');
    }
  }
  for (const [row, y] of [0.705, 0.775, 0.845, 0.915].entries()) {
    for (const [column, x] of [0.13, 0.285].entries()) {
      table(`periodical-${row}-${column}`, 'QK', x, y, 4, 0.105, 0.024, false, '期刊桌',
        row === 0 ? '期刊阅读区 · 靠近入口与服务台' : '期刊阅读区 · 当期杂志请阅后归架');
    }
  }
  for (const [index, x] of [0.165, 0.38, 0.63, 0.845].entries()) {
    table(`window-counter-${index}`, 'KC', x, 0.061, 10, 0.19, 0.022, false, '采光长台', '北侧采光长台 · 单侧独立阅读席', true);
    element(`north-window-${index}`, 'window', x, 0.04, 0.17, 0.008, '北窗');
  }

  const columns = [0.49, 0.675, 0.86];
  const roomWidth = 0.17;
  for (const [row, bounds] of [{ top: 0.64, bottom: 0.755 }, { top: 0.80, bottom: 0.94 }].entries()) {
    const centerY = (bounds.top + bounds.bottom) / 2;
    for (const [column, x] of columns.entries()) {
      const number = row * 3 + column + 1;
      const id = `study-room-${number}`;
      element(id, 'zone', x, centerY, roomWidth, bounds.bottom - bounds.top, `研习${number}室 · 10席`);
      table(`${id}-table`, 'YX', x, centerY - 0.003, 5, 0.117, 0.024, false, '研习桌', `研习${number}室 · 可轻声讨论`);
      element(`${id}-door`, 'door', x, bounds.top, 0.03, 0.024, '房门');
      element(`${id}-board`, 'board', x, bounds.bottom - 0.011, 0.075, 0.018, '白板');
      for (const side of [-1, 1]) {
        element(`${id}-front-${side}`, 'wall', x + side * (roomWidth + 0.034) / 4, bounds.top,
          (roomWidth - 0.034) / 2, 0.004, '隔墙');
      }
    }
    // The backs and side partitions share straight wall runs; doors leave a real gap.
    element(`study-back-${row}`, 'wall', 0.675, bounds.bottom, 0.54, 0.004, '研习室后墙');
    for (const [index, x] of [0.405, 0.5825, 0.7675, 0.945].entries()) {
      element(`study-side-${row}-${index}`, 'wall', x, centerY, 0.004, bounds.bottom - bounds.top, '隔墙');
    }
  }

  // Book stacks occupy the gaps between desk bays, away from the entrance spine.
  for (const [column, x] of [0.16, 0.27, 0.38].entries()) {
    for (const [row, y] of [0.235, 0.405].entries()) {
      element(`reading-shelf-${column}-${row}`, 'shelf', x, y, 0.0125, 0.085, ['文学', '历史', '艺术'][column]!);
    }
  }
  for (const [index, x] of [0.59, 0.735, 0.88].entries()) {
    element(`quiet-shelf-${index}`, 'shelf', x, 0.3375, 0.09, 0.020, ['理工书架', '社科书架', '参考书架'][index]!);
  }
  element('periodical-shelf-west', 'shelf', 0.058, 0.79, 0.014, 0.26, '报刊架');
  element('periodical-shelf-center', 'shelf', 0.21, 0.79, 0.018, 0.24, '合订本');
  element('service-borrow', 'service', 0.12, 0.62, 0.13, 0.024, '借还服务');
  element('service-search', 'service', 0.2575, 0.62, 0.095, 0.024, '自助检索');
  element('service-print', 'service', 0.3275, 0.62, 0.035, 0.024, '打印');

  element('entry-west', 'door', 0.04, 0.575, 0.045, 0.027, '西侧主入口', 90);
  element('entry-east', 'door', 0.96, 0.575, 0.045, 0.027, '东侧出口', -90);
  element('entry-south', 'door', 0.375, 0.96, 0.035, 0.025, '南侧楼梯');
  element('window-east-one', 'window', 0.96, 0.20, 0.008, 0.17, '东窗');
  element('window-east-two', 'window', 0.96, 0.43, 0.008, 0.17, '东窗');
  element('window-south-one', 'window', 0.13, 0.96, 0.11, 0.008, '南窗');
  element('window-south-two', 'window', 0.285, 0.96, 0.11, 0.008, '南窗');
  element('guide-north', 'label', 0.89, 0.022, 0.10, 0.018, '北 N · 采光面');
  return { elements, seats, gridRows: 10, gridColumns: 50 };
}
