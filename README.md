# 我们的小家 · Nuestro Hogar

一款为隔着半个地球（中国上海 `Asia/Shanghai` × 智利圣地亚哥 `America/Santiago`）的两位好友打造的温馨手绘风跨时差双人共享小家 + 电子宠物 PWA 网页游戏（首期 1F 完整版）。

> 「在我睡着时，对方来过这个家；等我醒来打开它，能真切感受到 TA 留下的痕迹与期待。」

---

## 核心特色（首期 1F 完整落地）

- **1F 温馨手绘互动空间**：以 `1344 × 756` 日夜手绘剖面为统一坐标体系，桌面端全景常驻，手机竖屏默认聚焦餐桌与玄关并支持拖拽、双指缩放与一键全景。
- **动态双时区与 6 个中智专属彩蛋**：
  1. **对跖点双窗**：大窗显示自己当地昼夜与季节，拱形小窗实时显示地球另一端的反季天色（精确 SVG 窗棂/靠枕/落地灯遮罩，自动追踪智利夏令时，不写死 11h/12h）。
  2. **霞光交汇**：基于 SunCalc 真实天文日出日落计算的沪-圣晨昏交接柔光氛围与微光尘埃。
  3. **地心小信箱**：收篮、留纸条时轻轻弹跳反馈，汇集宠物视角的真实错峰小记。
  4. **反季挂钩**：冬围巾与夏草帽并排挂在玄关，随南北半球季节自然对调。
  5. **共同里程碑信物**：迷你珐琅锅、迷你小扫帚、双面日月摆件、星星玻璃雪球，真实摆上展示柜。
  6. **难得同时推门**：两人同时进入房间时落地灯变暖一档、飘起微光，首次触发解锁玻璃雪球（同席位双设备不会误判）。
- **12 只手绘猫狗与三态轻动效**：统一按真实轮廓比例（大型犬 `1.00`、柴犬 `0.82`、腊肠/柯基 `0.65`、猫 `0.60`）与脚底锚点落地，支持待机呼吸、Q 弹小跳走动、摸头果冻弹跳 + 爱心气泡、睡觉 Zzz、等门想念、共同起名、两阶段默契与 12 件独立专属回礼。
- **共享冰箱、清晨篮与 20 道正式料理**：中智双时区每日 06:00 清晨篮（可代收、暂存上限 3 篮）、16 种可收集食材 + 无限常备食材、16 道单人/融合料理 + 4 道双人接力慢炖锅料理（含 D19 四料配方；永远不烧糊、不过期、发起人不能自己揭盖）。
- **留饭、便利贴、项圈纸条与 8 枚心情印章**：双方独立留饭餐罩位互不覆盖，不打字也能通过 8 枚手绘印章完整表达心意。
- **三阶段温柔轻惩罚与队友救场**：24h 毛球与缺水香草、48h+ 沙发爪印纸条与馋嘴宠物去隔壁晒太阳（摆出热菜立即回来，永不死亡/不丢图鉴/不扣默契）；另一方清理救场后在冰箱贴上「今日小家由我保卫成功 ✓」。
- **完整中西双语（`zh-CN` / `es-CL`）**：保留 Palta、Pan con Palta、Empanada de Queso、Completo、Pastel de Choclo 等自然智利本地表达，双方可各自使用不同语言查看同一个共享房间。

---

## 环境依赖

- Node.js `>= 20`（本仓库本地开发已内置独立 Node 22 于 `.tools/node/`，已加入 `.gitignore`）
- Python `>= 3.11`（仅在重新运行阶段 1 素材批处理脚本时需要，依赖见 `scripts/assets/requirements.txt`）

---

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 本地 Mock 模式启动（无需 Supabase 即可双端完整游玩）

```bash
npm run dev
```

访问：`http://127.0.0.1:5173/`

- **双标签模拟中智双人实时同步**：
  - 标签页 A 打开 `http://127.0.0.1:5173/?seat=cn`
  - 标签页 B 打开 `http://127.0.0.1:5173/?seat=cl`
  - 两端通过 `IndexedDB + BroadcastChannel` 实时同步房间状态与双人同时在线状态。
- **开发专用时差调试面板**：仅在 `npm run dev` 下显示于右下角 `🛠 DEV 时差调试台`，可快进时间、测试智利夏/冬令时、强制霞光、解锁图鉴、触发 24h/48h/72h 轻惩罚与导入导出本地存档；**正式生产构建（`npm run build`）已完全剥离调试入口**。

### 3. 云端 Supabase 模式启动（阶段 4）

复制 `.env.example` 为 `.env.local` 并填入你的公开 Supabase 项目信息（严禁填入 `service_role` 密钥）：

```bash
cp .env.example .env.local
```

详细建库、SQL 执行、匿名登录与专属邀请链接生成指南见 [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md)。

---

## 常用命令

```bash
# TypeScript 类型检查
npm run typecheck

# Vitest 单元测试（时区/夏令时、清晨篮、20道菜谱、接力锅、12只宠物、轻惩罚救场、错峰小记、双语与资产完整性）
npm test

# 正式生产构建
npm run build

# 预览生产构建产物
npm run preview
```

---

## 主要目录结构

```text
├── public/
│   ├── assets/                 # 110 张正式压缩 WebP 素材与 assets_manifest.json（总计 3.59 MB）
│   └── icons/                  # PWA 主屏图标（阶段 5）
├── src/
│   ├── app/                    # 顶层应用入口 App.tsx
│   ├── scenes/floor1/          # 1F 响应式缩放/拖拽舞台 Floor1Scene.tsx
│   ├── components/
│   │   ├── room/               # 双窗天色蒙版、双时钟、光影霞光、房间动态物件
│   │   ├── pets/               # 宠物骨骼/锚点动画层、详情/改名/项圈纸条抽屉
│   │   ├── kitchen/            # 清晨篮、共享冰箱、20道料理厨房与接力锅、餐罩留饭
│   │   ├── diary/              # 地心信箱与宠物视角错峰小记
│   │   ├── collection/         # 宠物图鉴、料理手账、信物展示柜
│   │   └── ui/                 # 首次推门引导、手账抽屉容器、设置、爪印纸条
│   ├── game/                   # 纯函数业务规则引擎（baskets / cooking / pets / notes / care / diary / world）
│   ├── data/                   # 集中化静态配置（宠物/食材/20道菜谱/印章/信物/1344x756场景坐标）
│   ├── services/               # 统一时间服务 GameClock、Repository 接口、Local / Supabase 数据层
│   ├── stores/                 # Zustand 状态管理 useGameStore.ts
│   ├── i18n/                   # zh-CN & es-CL 完整双语词典
│   ├── styles/                 # 手绘绘本风样式表 storybook.css
│   └── devtools/               # DEV-only 时差与玩法调试面板（生产构建完全剔除）
├── scripts/assets/             # 阶段 1 可复现智能去背、抗锯齿与 WebP 压缩脚本
├── supabase/                   # 阶段 4 数据库 SQL migrations、RLS 与权限测试
├── tests/
│   ├── unit/                   # Vitest 单元测试
│   └── e2e/                    # Chromium CDP 多视口交互与双标签同步验证脚本
├── previews/                   # 阶段 1 棋盘格素材验收页与处理报告
└── docs/                       # 项目进度、策划落地文档、资产规范、测试报告、云端与部署指南
```

---

## 维护文档索引

- [AGENTS.md](AGENTS.md)：核心工程约束与安全边界
- [docs/PROGRESS.md](docs/PROGRESS.md)：分阶段施工进度与验收记录
- [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md)：已落地的核心数值与业务规则
- [docs/ASSETS.md](docs/ASSETS.md)：110 张素材处理参数、压缩数据与增补指南
- [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md)：Supabase 建库、SQL、RLS、匿名登录与邀请链接运维指南
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)：GitHub Pages 自动部署、PWA 缓存更新与真机检查指南
- [docs/TEST_REPORT.md](docs/TEST_REPORT.md)：自动化测试、多视口、4 浏览器真实云端联调与 PWA 验证报告
- [docs/FRIEND_ONBOARDING_CARD.md](docs/FRIEND_ONBOARDING_CARD.md)：发给智利好友的西班牙语入门小卡片（含中文对照）
