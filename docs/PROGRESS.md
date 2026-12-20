# 开发进度跟踪（PROGRESS）

- **当前阶段**：阶段 5 本地构建、PWA 与部署流水线已全部交付验收；仅待关联推送你的 GitHub 仓库 `shared-home` 完成最终线上 URL 访问验证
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

## 阶段 4：Supabase 真实双人同步（✅ 已完成并通过 4 隔离浏览器真实云端联调）

- [x] 核实当前 Supabase 官方文档（Publishable Key `sb_publishable_...`、Anonymous Sign-ins、Private Realtime Channels `realtime.messages` RLS、中智均衡区域 `us-west-1`）
- [x] 编写并同步全部 SQL 迁移与权限测试至本地仓库：
  - `supabase/migrations/0001_schema_and_rls.sql`（18 张表、非负库存约束、接力锅/双独立留饭部分唯一索引、全表严格 RLS、Realtime 私有频道策略）
  - `supabase/migrations/0002_rpc_functions.sql` + `0003_fix_pet_unlock_array.sql` + `0004_fix_recipe_meta_columns.sql` + `0005_revoke_internal_helpers.sql`
  - `supabase/tests/rls_and_concurrency_check.sql`（云端实跑通过）
- [x] 实现前端云端数据层 `src/services/supabase/{supabaseClient.ts, supabaseGameRepository.ts}`：匿名登录、`#invite=` 口令预览/绑定并清除地址栏、Realtime 私有频道与双席位 Presence、`beforeunload` 及时退场、离线只读防覆盖保护
- [x] 完成真实 Supabase `us-west-1` 4 隔离浏览器上下文联调（A 中国、B 智利、C 陌生未授权、A2 同席位第二设备，详单见 [docs/TEST_REPORT.md](TEST_REPORT.md)）
- [x] 编写详细中文建库与运维教程 `docs/SUPABASE_SETUP.md` 及 `.env.example`

## 阶段 5：GitHub Pages 与 PWA 正式上线（✅ 工程与子路径 PWA 实测完成，待推送 GitHub 仓库触发部署）

- [x] 从正式手绘 WebP 合成 5 张 PWA 主屏与桌面图标：`public/icons/{icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png, favicon-32.png}`（脚本 `scripts/assets/generate_pwa_icons.py`）
- [x] 接入 `vite-plugin-pwa` + Workbox：子路径自适应（`VITE_BASE_PATH`）、首屏 48 项精简预缓存 + 图鉴按需缓存、Supabase 接口强制 `NetworkOnly` 零缓存、新增温和版本更新提示组件 `src/components/ui/PwaUpdateNotice.tsx`
- [x] 在本地 `/shared-home/` 子路径挂载正式生产包并通过 Chromium 实测：Service Worker 激活（`swState: "activated"`）、`manifest.webmanifest` 正确、0 个 404、邀请绑定并清除 `#invite=`、刷新自动恢复房间、0 DEV 面板泄漏
- [x] 编写 GitHub Actions 自动测试部署流水线 `.github/workflows/deploy.yml`、运维部署文档 `docs/DEPLOYMENT.md` 及给智利好友的西班牙语入门小卡片 `docs/FRIEND_ONBOARDING_CARD.md`
- [ ] 关联你的 GitHub 仓库 `shared-home` 并推送触发 GitHub Pages 部署（需你登录 GitHub 建库并配置两项公开变量），完成后即可校验真实线上 URL 与真机主屏安装体验
