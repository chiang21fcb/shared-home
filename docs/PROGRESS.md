# 开发进度跟踪（PROGRESS）

- **当前阶段**：阶段 4 准备就绪（阶段 1、2、3 已全部开发完成并通过测试与浏览器视觉验收）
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

## 下一步工作（阶段 4 & 阶段 5）

- [ ] **阶段 4：Supabase 真实双人同步**
  - 查验当前 Supabase 官方文档，编写完整 PostgreSQL Schema + RLS + `SECURITY DEFINER` RPC SQL、`SupabaseGameRepository`（匿名登录 + `#invite=...` 专属链接 + Realtime + Presence + 离线只读保护）及中文建库教程 `docs/SUPABASE_SETUP.md`
  - 引导用户创建 Supabase 项目并执行 SQL 后，使用两个隔离浏览器上下文 + 第三未授权浏览器完成 22 项真实联调验收
- [ ] **阶段 5：GitHub Pages 与 PWA 正式上线**
  - 从正式手绘 WebP 合成 PWA 图标、接入 `vite-plugin-pwa` / Workbox（严格排除 Auth/DB/邀请凭证缓存）与版本更新温和提示
  - 推送 GitHub 仓库 `shared-home`、配置 GitHub Actions 自动构建部署、实测正式线上 URL 并交付西班牙语好友入门小卡片

## 已知问题与待确认事项

- 阶段 2 & 3 已无阻塞问题，本地可立即试玩：`http://127.0.0.1:5173/`（双标签体验：`?seat=cn` 与 `?seat=cl`）。
- 阶段 4 正式云端联调需用户在 Supabase 控制台创建项目并提供公开的 Project URL 与 Publishable Key（将在 SQL 与接入代码全部就绪后提供一步到位的中文操作指引）。
