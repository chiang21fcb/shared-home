# 开发进度跟踪（PROGRESS）

- **当前阶段**：阶段 4（Supabase 云端建库与真实双人联调）— 工程代码、SQL 迁移与中文建库指南已全部就绪，等待用户创建 Supabase 项目并填入公开配置后执行双浏览器真实联调
- **阶段 1 人工验收状态**：✅ 已通过用户人工验收（2026-12-20，用户确认「没问题」）
- **最后更新时间**：2026-12-20

## 阶段 1：素材智能去底、抗锯齿与 WebP 压缩（✅ 已完成并提交 `80a4b0b`）

- [x] 完整阅读产品策划定稿与美术规范，核对 110 张原始 PNG 与 `assets_manifest.json`（85.00 MB，0 缺失，原始压缩包保持不变）
- [x] 建立可复现 Python 批处理脚本（`scripts/assets/*`），输出 110 张正式 WebP（**85.00 MB → 3.59 MB**，-95.8%，110/110 校验 0 错误 0 警告）
- [x] 完成高风险素材（纯白萨摩耶、半透玻璃餐罩、蒸汽炖锅/料理、毛球、米白纸纹小鱼饼干、12 张原生透明 UI）与 12 宠统一比例脚底锚点校准
- [x] 生成本地棋盘格验收页 `previews/assets-review.html`，经用户人工目检确认通过

## 阶段 2 & 阶段 3：1F 响应式互动场景、宠物动画与完整本地 Mock 玩法（✅ 已完成并验收）

- [x] 初始化 Vite + React 18 + TypeScript + Zustand + IndexedDB + SunCalc 完整工程架构与清晰分层目录
- [x] 基于 `bg_1f_day.png` / `bg_1f_night.png` 像素实测完成 `1344 × 756` 统一坐标系（双窗精确 SVG 蒙版含靠枕与落地灯遮挡、双时钟无重影实时指针、空闲锅复用背景、展示柜 16 槽位、未来 2F/后院木牌）
- [x] 实现桌面宽屏全景 + 鼠标滚轮缩放拖拽、手机竖屏默认聚焦餐桌与玄关 + 双指缩放/拖拽防误触 + 一键全景
- [x] 实现 12 只手绘宠物统一比例尺与脚底锚点、待机呼吸、Q 弹小跳走动、摸头果冻弹跳 + `bubble_heart`、睡觉 `bubble_zzz`、等门 `bubble_miss`、进食 `bubble_yum` 及 `prefers-reduced-motion` 支持
- [x] 落地完整本地 Mock 玩法（`LocalGameRepository` + `IndexedDB` + `BroadcastChannel` 双标签实时同步）：
  - 双时区动态夏令时 `GameClock`、每日 06:00 清晨篮（保底轮换、最多暂存 3 篮、可互相代收）
  - 共享复古冰箱（16 种可收集食材 + 无限常备食材 + 便利贴与 8 枚心情印章）
  - 开放式小厨房（全部 20 道正式料理、D19 四料支持、独立双人接力慢炖锅 4h 流程、永不烧糊、发起人禁自揭）
  - 餐桌双独立餐罩留饭位、宠物项圈纸条、地心小信箱与宠物视角真实错峰小记
  - 12 只宠物三梯队解锁、共同起名、两阶段默契、12 件独立展示柜回礼与 4 件共同里程碑信物
  - 24h / 48h / 72h+ 三阶段轻惩罚与「今日小家由我保卫成功 ✓」队友救场
  - 6 个中智专属彩蛋全数落地、完整 `zh-CN` / `es-CL` 双语、DEV-only 时差调试面板（生产构建 0 泄漏）
- [x] 自动化测试与真实浏览器实测全部通过（详见 [docs/TEST_REPORT.md](TEST_REPORT.md)）：
  - `tsc --noEmit` 0 错误、`vitest run` **16/16 PASS**、`vite build` 正常（总 gzip ~130 kB）
  - Chromium CDP 实测 9 档视口（`360×800`～`1920×1080`）0 控制台报错、0 坏图、0 中西文溢出，双标签同步与同席位防误判全部通过

## 阶段 4：Supabase 真实双人同步（代码与 SQL 全部就绪，待云端建项目联调）

- [x] 核实当前 Supabase 官方文档（Publishable Key `sb_publishable_...`、Anonymous Sign-ins、Private Realtime Channels `realtime.messages` RLS、中智均衡区域 `us-west-1`）
- [x] 编写完整 SQL 迁移与权限测试：
  - `supabase/migrations/0001_schema_and_rls.sql`（18 张表、非负库存约束、接力锅/双独立留饭部分唯一索引、全表严格 RLS、Realtime 私有频道策略）
  - `supabase/migrations/0002_rpc_functions.sql`（全套行锁 + 服务端时钟 + 幂等回执 `SECURITY DEFINER` RPC 与仅限管理员 SQL 控制台执行的房间创建/口令轮换/设备撤销函数）
  - `supabase/tests/rls_and_concurrency_check.sql`（全自动事务回滚安全/并发自检脚本）
- [x] 实现前端云端数据层 `src/services/supabase/{supabaseClient.ts, supabaseGameRepository.ts}`：匿名登录、`#invite=` 口令预览/绑定并清除地址栏、Realtime 私有频道与双席位 Presence、离线只读防覆盖保护
- [x] 编写详细中文建库与运维教程 `docs/SUPABASE_SETUP.md` 及 `.env.example`
- [ ] 等待用户在 Supabase 控制台建项目、跑 SQL、开启匿名登录并提供公开 URL/Publishable Key 与测试邀请链接，完成后立即执行 22 项双隔离浏览器真机级联调

## 下一步工作（阶段 4 联调 & 阶段 5）

- [ ] 阶段 4 真实双隔离浏览器上下文联调（浏览器 A 中国席位 × 浏览器 B 智利席位 + 第三未授权浏览器 + 撤销设备测试）
- [ ] **阶段 5：GitHub Pages 与 PWA 正式上线**
  - 从正式手绘 WebP 合成 PWA 图标、接入 `vite-plugin-pwa` / Workbox（严格排除 Auth/DB/邀请凭证缓存）与版本更新温和提示
  - 推送 GitHub 仓库 `shared-home`、配置 GitHub Actions 自动构建部署、实测正式线上 URL 并交付西班牙语好友入门小卡片

## 已知问题与待确认事项

- 本地 Mock 完整版可立即试玩：`http://127.0.0.1:5173/`（双标签体验：`?seat=cn` 与 `?seat=cl`）。
- 阶段 4 阻塞项：需用户在自己的 Supabase 账号中按 [docs/SUPABASE_SETUP.md](SUPABASE_SETUP.md) 创建项目（推荐 `us-west-1`）、运行两份迁移 SQL 并开启 Anonymous Sign-ins。
