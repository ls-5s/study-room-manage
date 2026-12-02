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

## 项目简介

面向高校图书馆与自习室的预约管理系统，采用前后端分离架构，配套开发文档、操作手册与毕业论文。

- **学生端**：平面图选座、预约与取消、扫码签到、违约查询、反馈工单、AI 自然语言找座。
- **管理端**：房间与时段管理、布局编辑与 500 席模板、预约核验、违约处理、统计报表、AI 运营分析。
- **系统能力**：角色权限、预约防重与幂等、定时状态流转、操作审计、明暗主题。

技术栈：Vue 3 · TypeScript · Vite · Element Plus · Pinia · ECharts / Node.js · Express · Sequelize · MySQL。

## 界面预览

| 学生选座 | AI 自习助手 | 管理看板 |
| --- | --- | --- |
| ![学生选座](docs/assets/user-guide/80-grand-library-student.png) | ![AI自习助手](docs/assets/user-guide/84-student-ai-grand-library-candidates.png) | ![管理看板](docs/assets/user-guide/20-dashboard.png) |

更多界面见[操作手册](docs/校园自习室预约管理系统操作手册.md)与[截图说明](docs/assets/user-guide/README.md)。

## 快速开始

需要 Node.js 24、pnpm 11.10 和 MySQL 8。以下命令在项目根目录的 PowerShell 中执行。

数据库准备与迁移脚本依赖 Docker：先启动 MySQL 容器（默认名 `mysql8`），通过容器的 `MYSQL_ROOT_PASSWORD` 或 `MYSQL_ROOT_PASSWORD_FILE` 配置管理员凭据；容器名、连接地址与端口须和后端环境变量一致。

```powershell
# 安装依赖
pnpm --dir backend install --frozen-lockfile
pnpm --dir frontend install --frozen-lockfile

# 首次使用时复制环境配置
if (-not (Test-Path backend/.env))  { Copy-Item backend/.env.example backend/.env }
if (-not (Test-Path frontend/.env)) { Copy-Item frontend/.env.example frontend/.env }
```

继续前，编辑 `backend/.env`：

| 配置 | 说明 |
| --- | --- |
| `JWT_SECRET` | 必填，至少 32 字节的随机密钥 |
| `ADMIN_PASSWORD` | 首次创建管理员时填写，8–32 位可见 ASCII 字符，须含字母和数字 |
| `MYSQL_CONTAINER`、`DB_HOST`、`DB_PORT` | 按实际数据库环境填写 |
| `AI_API_KEY` | 使用 AI 时填写真实密钥；暂不使用则清空示例占位值 |

```powershell
# 生成随机密钥，将输出填入 JWT_SECRET
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"

# 准备数据库、执行迁移
pnpm --dir backend db:prepare
pnpm --dir backend db:migrate

# 首次安装时创建超级管理员
pnpm --dir backend admin:seed

# 启动前后端
pnpm dev
```

访问 <http://localhost:43081/home>。管理员默认用户名为 `admin`，密码使用上方配置；学生通过注册页创建账号。

AI 可在后端配置 `AI_BASE_URL`、`AI_MODEL` 和 `AI_API_KEY`，学生与管理端共用模型配置。学生推荐需本人确认后才能预约；管理端完整报告仍有待验收项，详见[验收记录](docs/验收记录.md)。

## 项目结构

```text
frontend/   Vue 页面、组件与状态管理
backend/    Express 接口、业务服务与数据库迁移
docs/       开发文档、操作手册、截图与论文终稿
thesis/     论文源稿与核对记录
scripts/    开发启动与论文生成工具
```

## 相关文档

- [操作手册](docs/校园自习室预约管理系统操作手册.md)：学生与管理端使用流程。
- [开发文档](docs/校园自习室预约管理系统开发文档.md) · [模块文档](docs/modules/README.md)：架构、接口、业务规则与实现细节。
- [验收记录](docs/验收记录.md)：测试结果、真实联调范围与已知限制。
- [论文终稿 PDF](docs/论文终稿/论文终稿.pdf) · [Word](docs/论文终稿/论文终稿.docx)。
- [文档总索引](docs/README.md)：完整资料与开题材料入口。

本项目用于学习与毕业设计答辩，引用或复用请注明出处。
