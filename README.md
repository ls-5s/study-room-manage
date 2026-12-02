<div align="center">

<img src="docs/assets/readme-cover.svg" alt="远山与少年" width="100%">

<br>

<h1>校园自习室预约管理系统</h1>

<p><strong>把“抢座”变成一条可预约、可签到、可追溯的状态机</strong></p>

<p>
  <img src="https://img.shields.io/badge/Vue-3.5-42b883?logo=vuedotjs&logoColor=white" alt="Vue">
  <img src="https://img.shields.io/badge/TypeScript-6.0-3178c6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Vite-8.3-646cff?logo=vite&logoColor=white" alt="Vite">
  <img src="https://img.shields.io/badge/Express-5.3-000000?logo=express&logoColor=white" alt="Express">
  <img src="https://img.shields.io/badge/MySQL-8.0-4479a1?logo=mysql&logoColor=white" alt="MySQL">
  <img src="https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white" alt="Node">
</p>

<p><sub>莫愁前路无知己，天下谁人不识君。</sub><br>
<sub>—— 高适《别董大》</sub></p>

</div>

---

## 这是什么

一个面向高校图书馆 / 自习室的前后端分离预约系统，也是一份完整的本科毕业设计工程。

- **学生端**：查空座 → 按日期时段选座 → 提交预约 → 扫码签到 → 查看记录 / 取消 / 违约与反馈
- **管理端**：自习室、开放时段、座位批量维护 → 预约查询与人工核验 → 违约撤销 → 工单处理 → 统计报表与系统设置
- **工程侧**：JWT 鉴权、统一响应、幂等提交、唯一索引防重、定时任务、审计留痕、可视化统计

## 功能一览

| 角色 | 能力 |
| --- | --- |
| 学生 | 注册登录、资料与密码、座位平面图选座、预约提交/取消、二维码签到、我的预约、违约查询、反馈工单 |
| 管理员 | 自习室 CRUD、时段配置、座位批量生成与维修、全量预约查询、人工核验、取消预约、违约撤销、工单处理、实时看板与报表 |
| 系统 | 角色与状态管理、审计日志、系统配置、健康检查与就绪探针、定时任务（自动完成 / 自动失约 / 限制解除） |

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | Vue 3.5 · TypeScript · Vite 8 · Pinia · Vue Router · Element Plus · ECharts · Axios |
| 后端 | Node.js 24 · Express 5 · Sequelize 6 · MySQL 8 · JWT · bcryptjs · express-validator · node-cron · dayjs |
| 工程 | pnpm workspace · ESLint · Prettier · 前后端双 typecheck / build · WPS 导出论文 PDF |

## 系统架构

```mermaid
flowchart LR
    U[学生 / 管理员 / 游客] --> FE[Vue 3 前端<br/>43081]
    FE -->|HTTP JSON · /api/v1| BE[Express 5 后端<br/>43080]
    BE --> MW[鉴权 · 校验 · 统一响应]
    MW --> SVC[业务服务层<br/>预约 / 签到 / 违约 / 工单 / 统计]
    SVC --> DB[(MySQL 8<br/>study_room_manage)]
    SVC --> JOB[定时任务<br/>自动完成 · 自动失约 · 解除限制]
    JOB --> DB
```

## 关键设计

1. **预约是一台显式状态机**：`pending → checked_in → completed`，分支 `cancelled` / `no_show`，每次转移写入状态日志。
2. **用数据库保证“一座一时段一条有效预约”**：`active_slot_key` 生成列 + 唯一索引，把并发抢座收敛为存储层约束，而不是应用层先查后写。
3. **签到窗口由服务端计算并落库**：开始前 30 分钟至开始后 15 分钟，二维码带签名与随机数，校验归属房间与一次性使用。
4. **创建预约幂等**：请求携带幂等键，重复提交不会产生第二条记录。
5. **历史可读**：自习室名称、位置、座位编号在预约中保存快照，资源改名或调整不影响历史记录。
6. **审计与追溯**：管理端写操作记录操作人、前后值、请求标识，工单与违约支持撤销留痕。

## 界面预览

| 学生选座 | 我的预约 | 管理看板 |
| --- | --- | --- |
| ![选座](docs/assets/user-guide/09-seat-select.png) | ![我的预约](docs/assets/user-guide/12-my-reservations.png) | ![看板](docs/assets/user-guide/20-dashboard.png) |

| 座位批量维护 | 统计报表 | 工单处理 |
| --- | --- | --- |
| ![座位](docs/assets/user-guide/30-seat-batch.png) | ![统计](docs/assets/user-guide/37-reports.png) | ![工单](docs/assets/user-guide/35-admin-feedback.png) |

> 完整 67 张图文演示见 [`docs/assets/user-guide/`](docs/assets/user-guide/) 与[操作手册](docs/校园自习室预约管理系统操作手册.md)。

## 快速开始

环境：Node.js 24、pnpm 11.10、MySQL 8（可用 Docker）。

```powershell
# 1. 安装依赖
pnpm --dir backend install --frozen-lockfile
pnpm --dir frontend install --frozen-lockfile

# 2. 准备环境变量
if (-not (Test-Path backend/.env))  { Copy-Item backend/.env.example backend/.env }
if (-not (Test-Path frontend/.env)) { Copy-Item frontend/.env.example frontend/.env }

# 3. 初始化数据库（建库、建账号，保留已有数据卷）
pnpm --dir backend db:prepare

# 4. 同时启动前后端
pnpm dev
```

- 前端：<http://localhost:43081/home>
- 健康检查：`GET http://127.0.0.1:43080/api/v1/health`、`GET /api/v1/ready`

**学生 AI：第一版已实现并完成本地联调。** 学生登录后从“AI 自习助手”进入 `/ai-assistant`，后端接口为 `/api/v1/student/ai`。迁移 `018` 已在本地执行，创建独立的学生 AI 会话、消息和任务表；其他环境需执行 `db:migrate`。自然语言提问使用后端 `AI_BASE_URL`、`AI_MODEL`、`AI_API_KEY` 和 `AI_REQUESTS_PER_MINUTE` 配置；模型未配置时仍可查询规则或手动选座。

学生助手根据真实开放时段、座位预约状态及本人预约资格提供候选，可按已标注的布局优先推荐靠窗、远离门口的位置。查询结果不锁座，点击“核对并预约”后仍需学生确认和服务端重新校验；插座、噪声、采光及现场占用情况不由助手推断。已使用真实模型、MySQL 和浏览器验证“补日期 → 选实际时段 → 获取推荐 → 座位高亮 → 确认预约”，详见[学生端 AI 模块](docs/modules/10-学生端AI助手模块.md)。

本地演示需要仪表盘数据时，运行 `pnpm --dir backend db:seed:statistics`：补充最近六天缺失的演示统计快照，以及今天带“统计演示”标记的预约、签到和失约记录，再刷新当天统计。重复执行会跳过已有快照和演示预约；演示学生账号默认禁用。历史快照是用于展示图表的模拟数据。

## 项目结构

```text
.
├─ frontend/          Vue 3 页面、路由、Pinia 状态与请求封装
├─ backend/           Express 接口、Sequelize 模型与数据库准备工具
├─ docs/              开发文档、模块文档、操作手册、验收记录、演示截图
│  ├─ 论文终稿/       论文 DOCX、Markdown 与 PDF
│  ├─ modules/        M01–M08 模块文档
│  └─ assets/         README 封面与 67 张界面截图
├─ thesis/            论文源稿、插图、字体资源与核对记录
├─ scripts/           论文排版链：图渲染、DOCX 生成、PDF 导出、版式校验
└─ package.json       根脚本（dev / build）
```

## 文档

| 文档 | 内容 |
| --- | --- |
| [操作手册](docs/校园自习室预约管理系统操作手册.md) | 游客 / 学生 / 管理员 / 超级管理员全流程图文 |
| [开发文档](docs/校园自习室预约管理系统开发文档.md) | 架构、数据表、接口、页面与业务规则 |
| [模块文档](docs/modules/README.md) | M01 认证 · M02 自习室 · M03 预约签到 · M04 违约 · M05 工单 · M06 统计 · M07 运维 · M08 设计系统 |
| [开题报告](docs/开题材料/开题报告.md) · [核查记录](docs/开题材料/开题报告核查记录.md) | 一起论文网页填写稿、22条文献及证据核对 |
| [验收记录](docs/验收记录.md) | 历次接口、生命周期、修复及页面验收结果与覆盖边界 |

## 测试与验收

以下为 2026 年 11 月 11–19 日各轮已记录的结果，各轮范围不同，数量不累加，不代表当前代码已重新验收。详情见[验收记录](docs/验收记录.md)。

| 项目 | 结果 |
| --- | --- |
| 真实接口检查 | 11 月 11 日全功能检查 56 项通过；11 月 19 日修复专项 11 项通过 |
| 后端测试 | 11 月 19 日修复验证 54 项通过 |
| 前端规则测试 | 11 月 19 日修复验证 4 项通过 |
| 生命周期补充检查 | 16 项通过（窗口内扫码、人工核验、自动完成、自动失约、停机豁免、限制→撤销→恢复） |
| 构建 | 前后端 typecheck / lint / build 通过 |

未覆盖：摄像头硬件扫码、完整自习时长耐久测试、端到端持续集成。

## 论文

毕业论文与代码同仓维护，终稿见：

- [论文终稿.pdf](docs/论文终稿/论文终稿.pdf)（125 页）
- [论文终稿.docx](docs/论文终稿/论文终稿.docx)
- [论文自检报告](thesis/reports/自检报告.md) · [文献与版式核对](thesis/reports/文献核对.md)

排版链条：`scripts/render_diagrams.py` → `scripts/build_thesis_docx.py` → `scripts/export_pdf_ascii.ps1`，校验脚本 `thesis_check.py`。

## 开发约定

- 前端统一从 `frontend/src/utils/request.ts` 发请求，前缀 `/api/v1`，超时 15 秒。
- 后端路由集中在 `backend/src/routes/index.ts`，按模块拆分；ESM 源码相对导入带 `.js`。
- 表结构变更走迁移脚本，不调用 Sequelize `sync()`；应用账号只授予项目库读写权限。
- `.env` 不入库，`VITE_` 变量会进入浏览器产物，只放公开配置。

## 说明

本项目为课程 / 毕业设计作品，代码与文档用于学习与答辩演示；如需引用或复用，请注明出处。
