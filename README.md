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

文档基线：2026-12-02，已提交代码基线 `c13081a`，总体开发文档与模块索引 V1.12，操作手册 V1.2，各模块保留独立版本号。管理端 AI 运营助手、学生端 AI 自习助手、元素布局编辑与 500 席图书馆模板均已提交；学生 AI 已完成本地真实模型、数据库与浏览器预约闭环验证，详细范围见[验收记录](docs/验收记录.md)。

- **学生端**：查空座 / AI 自然语言找座 → 按日期时段选座 → 本人确认预约 → 扫码签到 → 查看记录 / 取消 / 违约与反馈
- **管理端**：自习室、开放时段、平面布局、批量排座与 500 席模板 → 预约查询与人工核验 → 违约撤销 → 工单处理 → 统计报表、AI 运营分析与系统设置
- **工程侧**：JWT 鉴权、统一响应、幂等提交、唯一索引防重、定时任务、审计留痕、可视化统计

## 功能一览

| 角色 | 能力 |
| --- | --- |
| 学生 | 注册登录、资料与密码、座位平面图选座、全屏缩放、预约提交/取消、二维码签到、我的预约、违约查询、反馈工单；AI 自习助手支持自然语言找座、条件修改、本人预约/资格与主题规则查询、会话搜索及返回原对话 |
| 管理员 | 自习室 CRUD、时段配置、布局编辑、批量排座、桌椅组合、500 席图书馆模板、座位维修/归档恢复、全量预约查询、人工核验、取消预约、违约撤销、工单处理、看板与报表、AI 运营分析 |
| 系统 | 角色与状态管理、审计日志、系统配置、健康检查与就绪探针、定时任务（自动完成 / 自动失约 / 限制解除） |

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | Vue 3.5 · TypeScript · Vite 8 · Pinia · Vue Router · Element Plus · ECharts · Axios |
| 后端 | Node.js 24 · Express 5 · Sequelize 6 · MySQL 8 · JWT · bcryptjs · express-validator · 定时任务与原生 fetch/SSE |
| 工程 | pnpm（前后端分别安装依赖，根脚本统一启动/构建）· ESLint · Prettier · 前后端双 typecheck / build · WPS 导出论文 PDF |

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
    MW --> AI[AI 运营助手<br/>任务 / 报告 / 证据]
    AI -->|受控只读查询| SVC
    AI -->|服务端模型调用| MODEL[配置的模型服务]
    AI --> DB
    MW --> STUDENT[学生 AI 助手<br/>找座 / 本人查询 / 规则]
    STUDENT -->|受限查询与资格预检查| SVC
    STUDENT -->|服务端意图解析| MODEL
    STUDENT -->|独立会话 / 消息 / 任务| DB
```

## 关键设计

1. **预约是一台显式状态机**：`pending → checked_in → completed`，分支 `cancelled` / `no_show`，每次转移写入状态日志。
2. **用数据库保证“一座一时段一条有效预约”**：`active_slot_key` 生成列 + 唯一索引，把并发抢座收敛为存储层约束，而不是应用层先查后写。
3. **签到窗口由服务端计算并落库**：默认开始前 30 分钟至开始后 15 分钟，二维码带签名与随机数，校验归属房间；码长期有效，每条预约只能签到一次。
4. **创建预约幂等**：请求携带幂等键，重复提交不会产生第二条记录。
5. **历史可读**：自习室名称、位置、座位编号在预约中保存快照，资源改名或调整不影响历史记录。
6. **审计与追溯**：管理端写操作记录操作人、前后值、请求标识，工单与违约支持撤销留痕。
7. **布局按版本保存**：墙、门窗、过道、桌子、书架和标签与座位坐标共同构成平面图，批量排座、桌组和 500 席模板先进入可撤销草稿，再统一保存；版本冲突返回 409，移除有历史数据的座位时归档。全屏缩放与标签避让改善密集座位图阅读。
8. **AI 结论可追溯**：管理端以受控工具查询业务数据，返回报告、证据和口径限制，支持历史会话、任务取消与 SSE 进度；模型不直接执行任意 SQL 或业务写操作。学生自助预约、本人列表、扫码签到和本人违约接口在服务端限定学生角色。
9. **学生 AI 推荐不锁座**：服务端校验模型解析的日期、地点、时段和偏好，再查询真实资源及本人资格；条件变化会使旧候选失效。查看候选后可返回原会话，预约仍需学生在确认页提交，并由原预约事务重新校验。

## 界面预览

| 学生选座 | 我的预约 | 管理看板 |
| --- | --- | --- |
| ![选座](docs/assets/user-guide/09-seat-select.png) | ![我的预约](docs/assets/user-guide/12-my-reservations.png) | ![看板](docs/assets/user-guide/20-dashboard.png) |

| 座位批量维护 | 统计报表 | 工单处理 |
| --- | --- | --- |
| ![座位](docs/assets/user-guide/30-seat-batch.png) | ![统计](docs/assets/user-guide/37-reports.png) | ![工单](docs/assets/user-guide/35-admin-feedback.png) |

| 500 席布局编辑 | 500 席学生平面图 | AI 找座候选 |
| --- | --- | --- |
| ![500席布局](docs/assets/user-guide/79-grand-library-editor.png) | ![500席选座](docs/assets/user-guide/80-grand-library-student.png) | ![AI候选](docs/assets/user-guide/84-student-ai-grand-library-candidates.png) |

> 共 85 张图文演示见[截图说明](docs/assets/user-guide/README.md)与[操作手册](docs/校园自习室预约管理系统操作手册.md)。2026-12-02 分轮更新了 200 席与 500 席布局及两端 AI 配图，本轮重拍图 74—75、新增图 79—85。500 席示例查询日期为 2026-12-03，截图采集日为 12 月 2 日；其余历史图片保留各自日期。管理 AI 拍摄时取得部分证据，但完整报告未生成，页面截图不能代替完整功能验收。

## 快速开始

环境：Node.js 24、pnpm 11.10、MySQL 8。以下命令在项目根目录的 PowerShell 中执行；数据库准备与迁移脚本使用 Docker，请先启动 MySQL 8 容器，默认名称 `mysql8`，并通过容器的 `MYSQL_ROOT_PASSWORD` 或 `MYSQL_ROOT_PASSWORD_FILE` 配置管理员凭据。容器名不同则修改 `backend/.env` 的 `MYSQL_CONTAINER`，同时核对 `DB_HOST`、`DB_PORT`。

```powershell
# 1. 安装依赖
pnpm --dir backend install --frozen-lockfile
pnpm --dir frontend install --frozen-lockfile

# 2. 准备环境变量
if (-not (Test-Path backend/.env))  { Copy-Item backend/.env.example backend/.env }
if (-not (Test-Path frontend/.env)) { Copy-Item frontend/.env.example frontend/.env }

# 3. 编辑 backend/.env
# JWT_SECRET：填写至少 32 字节的随机密钥（必填）
# ADMIN_PASSWORD：首次创建管理员时填写 8–32 位、同时含字母和数字的可见 ASCII 密码
# ADMIN_USERNAME / ADMIN_STUDENT_NO / ADMIN_DISPLAY_NAME 可按需设置
# 暂不使用 AI 时，将 AI_API_KEY 留空，移除示例占位值

# 4. 初始化数据库（建库、建账号，保留已有数据卷）
pnpm --dir backend db:prepare

# 5. 显式迁移业务表（已有数据库升级也需执行）
pnpm --dir backend db:migrate

# 6. 首次安装时创建超级管理员（已有账号不会覆盖密码）
pnpm --dir backend admin:seed

# 7. 同时启动前后端
pnpm dev
```

- 前端：<http://localhost:43081/home>
- 健康检查：`GET http://127.0.0.1:43080/api/v1/health`、`GET /api/v1/ready`

可用 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` 生成 `JWT_SECRET`，将输出填入本地 `backend/.env`。管理员默认用户名为 `admin`，没有默认密码；学生从注册页创建账号。`db:prepare` 在数据库密码为空时生成应用账号密码并写入本地环境文件，不生成 JWT 密钥，也不代替业务迁移。

管理员从 `/admin/ai-operations` 进入 AI 运营分析，后端接口位于 `/api/v1/admin/ai`。在 `backend/.env` 中设置 `AI_BASE_URL`、`AI_MODEL`、`AI_API_KEY`；项目默认地址为 `https://api.deepseek.com`、模型为 `deepseek-flash`，需填写真实密钥。`AI_REQUESTS_PER_MINUTE=5` 控制请求频率，`AI_MAX_ACTIVE_TASKS=3` 控制管理端活动任务上限；学生端固定每人最多一个活动任务。未配置密钥时状态接口返回未启用，提交提问被拒绝；配置完成不代表供应商可用。密钥只保存在后端，不能写入 `VITE_` 变量。详见[管理端 AI 模块](docs/modules/09-AI运营助手模块.md)。

**学生 AI 已提交并完成第一版本地联调。** 学生登录后从“AI 自习助手”进入 `/ai-assistant`，后端接口为 `/api/v1/student/ai`。迁移 `018` 已在本地执行，创建独立的学生 AI 会话、消息和任务表；其他环境需执行 `db:migrate`。自然语言提问复用上述模型配置；模型未配置时仍可查询规则或手动选座。

学生助手根据真实开放时段、座位预约状态及本人预约资格提供最多三个候选，可按已标注的布局优先推荐靠窗、远离门口的位置；支持取消部分条件、换一批、按主题解释规则、搜索已加载的会话标题，以及从座位图或确认页返回原对话。查询结果不锁座，预约仍需学生确认和服务端重新校验；插座、噪声、采光及现场占用情况不由助手推断。长房间名称省略空格或间隔号时可能匹配失败，可改用“500席”等短关键词。已使用真实模型、MySQL 和浏览器验证“补日期 → 选实际时段 → 获取推荐 → 座位高亮 → 确认预约”，详见[学生端 AI 模块](docs/modules/10-学生端AI助手模块.md)。

布局编辑器提供 **500 席、130 个元素的图书馆模板**，包含综合阅览、静音自习、期刊阅读、采光长台和六间研习室。空房间可生成示例，指定演示房间可按限制更新；操作先进入草稿，点击“保存布局”才持久化。只读模板接口为 `GET /api/v1/admin/study-rooms/templates/grand-library`，详见[自习室与座位模块](docs/modules/02-自习室与座位模块.md#54-500-席图书馆模板)。

已提交迁移中，`013` 将会话创建时间改为毫秒精度，`014` 创建管理端 AI 四张表，`016` 增加座位坐标/归档及布局版本，`017` 改为布局元素 JSON 并移除早期底图字段，`018` 创建学生 AI 三张表。当前布局不提供底图上传或图片 URL 输入。迁移登记按代码列表执行，编号并非连续，勿自行补造 `015`。

11 月 25 日已修复学生反馈表单资源查询、预约/签到的实时时间禁用与时钟刷新、统计筛选和导出条件一致性。学生反馈资源使用专用 `/feedback-resources` 接口，管理端房间选择器完整读取分页选项。

本地演示需要仪表盘数据时，运行 `pnpm --dir backend db:seed:statistics`：补充最近六天缺失的演示统计快照，以及今天带“统计演示”标记的预约、签到和失约记录，再刷新当天统计。重复执行会跳过已有快照和演示预约；演示学生账号默认禁用。历史快照是用于展示图表的模拟数据。

## 项目结构

```text
.
├─ frontend/          Vue 3 页面、路由、Pinia 状态与请求封装
├─ backend/           Express 接口、Sequelize 模型与数据库准备工具
├─ docs/              开发文档、模块文档、操作手册、验收记录、演示截图
│  ├─ 论文终稿/       论文 DOCX、Markdown 与 PDF
│  ├─ modules/        M01–M10 模块文档
│  └─ assets/         README 封面与 85 张界面截图
├─ thesis/            论文源稿、插图、字体资源与核对记录
├─ scripts/           论文排版链：图渲染、DOCX 生成、PDF 导出、版式校验
└─ package.json       根脚本（dev / build）
```

## 文档

| 文档 | 内容 |
| --- | --- |
| [操作手册](docs/校园自习室预约管理系统操作手册.md) | 游客 / 学生 / 管理员 / 超级管理员全流程图文 |
| [开发文档](docs/校园自习室预约管理系统开发文档.md) | 架构、数据表、接口、页面与业务规则 |
| [模块文档](docs/modules/README.md) | M01–M08 业务与视觉 · [M09 AI 运营助手](docs/modules/09-AI运营助手模块.md) · [M10 学生端 AI 助手](docs/modules/10-学生端AI助手模块.md) |
| [文档总索引](docs/README.md) | 使用与开发、当前功能状态和历史毕业设计材料索引 |
| [开题报告](docs/开题材料/开题报告.md) · [核查记录](docs/开题材料/开题报告核查记录.md) | 一起论文网页填写稿、22条文献及证据核对 |
| [验收记录](docs/验收记录.md) | 历次接口、生命周期、修复及页面验收结果与覆盖边界 |

## 测试与验收

最近一轮记录为 2026-12-02 文档与配图同步时的工作区检查，详见[验收记录第 9 节](docs/验收记录.md#9-项目文档与配图再次同步2026-12-02)。本次 README 更新仅核对文档、命令与本地链接，未重跑业务测试。

| 项目 | 结果 |
| --- | --- |
| 后端全量单测 | 327/327 通过，包含 500 席分区归属、座位边界及家具/通道检测 |
| 前端规则与状态测试 | 57/57 通过 |
| 类型检查与 lint | 前后端均通过 |
| 构建 | 后端编译与前端 Vite 构建通过；图表公共块约 557.28 kB，仍有超过 500 kB 的告警 |
| 学生 AI 真实联调 | 第 7 节记录真实模型、MySQL 与浏览器预约闭环；第 9 节补充条件取消、主题指导、500 席候选及返回原会话 |
| 管理 AI 实测边界 | 配图时取得部分查询证据，完整报告未生成；本轮没有重新验收完整报告 |

该轮基于 `c13081a` 及当时工作区增量执行，包含尚未提交的管理 AI 查询预算和错误分类调整；不能视为仅针对已提交快照的结果。日志位于 `output/documentation-refresh-20261202/`（Git 忽略）。早先全量后端 282/283 的布局失败保留在第 7 节，第 9 节的 327 项回归未再复现；各轮数量不累加。

11 月的真实接口、签到与违约生命周期检查，以及 12 月各轮自动检查和联调，均保留在[验收记录](docs/验收记录.md)。最近一轮未重新覆盖布局保存/冲突、真实摄像头扫码、多实例、负载、长期任务或生产部署；端到端持续集成仍未覆盖。

## 论文

毕业论文与代码同仓维护，终稿见：

- [论文终稿.pdf](docs/论文终稿/论文终稿.pdf)（125 页）
- [论文终稿.docx](docs/论文终稿/论文终稿.docx)
- [论文自检报告](thesis/reports/自检报告.md) · [文献与版式核对](thesis/reports/文献核对.md)

排版链条：`scripts/render_diagrams.py` → `scripts/build_thesis_docx.py` → `scripts/export_pdf_ascii.ps1`，校验脚本 `thesis_check.py`。

## 开发约定

- 普通 JSON 请求统一从 `frontend/src/utils/request.ts` 发出，前缀 `/api/v1`，超时 15 秒；AI 任务事件通过携带 Bearer Token 的 fetch/SSE 读取，断线后结合任务查询恢复状态。
- 后端路由集中在 `backend/src/routes/index.ts`，按模块拆分；ESM 源码相对导入带 `.js`。
- 表结构变更走迁移脚本，不调用 Sequelize `sync()`；应用账号只授予项目库读写权限。
- `.env` 不入库，`VITE_` 变量会进入浏览器产物，只放公开配置。

## 说明

本项目为课程 / 毕业设计作品，代码与文档用于学习与答辩演示；如需引用或复用，请注明出处。
