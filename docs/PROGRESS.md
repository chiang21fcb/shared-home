# 开发进度跟踪（PROGRESS）

- **当前阶段**：V1.0 已正式上线 GitHub Pages（`https://chiang21fcb.github.io/shared-home/`），V1.0.1 热修复仍停在本地、未推送；V2.1/V2.2 均停在本地完成验证；**V2.2.1 · 慢慢成为一家人（方案 B 温馨慢养，`schemaVersion = 4`）已完成本地开发、120 天确定性模拟、46/46 真实浏览器 E2E 与访客热区修复复测，停在本地等待实际试玩确认**（未连接云端、未执行迁移、未提交、未部署）
- **阶段 1 人工验收状态**：✅ 已通过用户人工验收（2026-12-20，用户确认「没问题」）
- **最后更新时间**：2026-12-26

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
- [x] 已更名为 **晨暮小家 · Casa Mañana** 并推送至 `https://github.com/chiang21fcb/shared-home`（`b4ba966`），GitHub Actions 构建部署通过，线上地址 `https://chiang21fcb.github.io/shared-home/` 访问与 PWA 清单均正常返回 200

## V1.0.1 热修复（✅ 本地修复、单测与生产构建已验证；待云端执行 `0006` 并推送）

- [x] **修复前后端 5 处食材编号漂移（影响 D02/D13/D14/D17-D20 及香草/宠物回礼）**：新增零丢失幂等迁移 `supabase/migrations/0006_align_ingredient_ids.sql`（安全合并 `ing_cn_ribs -> ing_cn_pork` 及 `ing_rare_* -> ing_sp_*`，同步对齐 `_sh_recipe_meta`、`_sh_ensure_baskets`、`admin_create_shared_home`、`rpc_feed_pet`、`rpc_harvest_herbs`，统一 `c02/c04/g02/g03/g04` 宠物解锁条件，并重新收回全部内部函数 `EXECUTE` 权限）
- [x] **裸网址首屏自动切换西班牙语**：新增 `detectBrowserPreferredLocale()`（`src/stores/useGameStore.ts` + `src/components/ui/OnboardingGate.tsx`），智利好友直接打开裸网址（不带 `#invite=`）时按浏览器语言 `es*` 或美洲时区自动以 `es-CL` 展示口令输入页
- [x] **强化自动化回归防线**：扩展 `supabase/tests/rls_and_concurrency_check.sql`（校验 16 规范食材、D02/D13/D14/D17/D19 与采香草）及 Vitest 单元测试（强制校验前端 20 菜谱与 SQL `0006` 1:1 一致 + 5 场景语言自动探测）
- [ ] 待云端连接器执行 `0006_align_ingredient_ids.sql` + `rls_and_concurrency_check.sql`，并推送本提交至 `origin/main` 触发 GitHub Pages 自动重部署

## V2.1 本地开发（✅ 本地完成，等待试玩确认；未上线）

- [x] 只读接入 `../v2_assets_review2/delivery/`：128 正式 WebP + 12 衍生分层（3,730,410 字节），manifest 与交付包 0 字节偏差；旧 V1 素材脚本加防降级保护
- [x] 渲染校准：墨镜有效支点 0.3949、背景锅唯一锅身、餐罩四层、16 格大窗/6 格拱窗/新双钟/新场景坐标与宠物姿态锚点
- [x] 纯本地入口：`offline` 模式、空 envDir + `OFFLINE_APP_` 前缀、固定 `LocalGameRepository`、专用房间/IndexedDB/BroadcastChannel/席位/PWA 缓存命名空间；开发 5180、预览 4180，均 `/shared-home/`
- [x] 单事务 IDB 读写与动作幂等；V1→V2 快照迁移；云端 V1 快照只读兼容包装
- [x] V2.1 玩法：48h 晨暮足迹双轨、回章不产光点、共用 10 格同心章、点单、3 槽心愿、余料盒、第一弹 16 张卡册/卡包/留包/7 天转信箱、配饰试衣间、命名权、教程与今日小便签
- [x] DEV 面板扩展：两城时间/季节/霞光、4h 锅、24/48/72h、48h 边界、周界、7 天转信箱、满卡池、迟到第二席、教程断点、432 组宠物矩阵、20 道菜餐罩矩阵；调试不产生足迹/不产章
- [x] 第一轮本地验证：`tsc` 0 错误、Vitest **35/35**、Chromium E2E **107/107**、资产校验 PASS、离线构建 PASS；无外联/迁移/提交/部署
- [x] **第二轮试玩反馈修复**：餐罩分层/双餐罩/气泡、晨暮足迹密集点簇与弧线/双钟光带、卡片缩略图/拆包直戴、手机端 8 步导览/今日便签/待命名小提醒/玩家文案、4180-5180 重置说明与 `STORAGE_KEYS.camera`；新增 4 个真实鼠标/触摸 E2E 脚本
- [x] 第二轮复测：`tsc` 0 错误、Vitest **37/37**、Chromium E2E **198/198（9 个脚本）**、资产校验 PASS、`build:local` PASS；无外联/迁移/清档/提交/部署（详见 `docs/V2.1_ROUND2_FIX_REPORT.md`）
- [ ] 等待用户实际试玩确认后，再单独讨论云端接口与上线（接口差异见 `docs/V2.1_LOCAL_TEST_REPORT.md` §8）

## V2.2 本地开发（✅ 本地完成并通过 147/147 真实浏览器验收，等待试玩确认；未上线）

- [x] **63 张 V2.2 美术资产接入与校验**：`public/assets/v22/` 严格 63 张 WebP（54 RGBA / 9 RGB，`2,285,486` B），与 `../v22_assets/delivery` 逐字节一致；`npm run validate:assets:v22` PASS
- [x] **取消宠物换装 → 「小家好物」与 8 个固定摆放位**：6 件旧配饰 1:1 替换为月亮灯/双人马克杯/雪景球/金毛玩偶/曲奇罐/复古掌机，4 件装饰（黑胶默认静音/灯串/软木板/挂毯）可摆可互动；12 只猫狗回归原生手绘
- [x] **圣诞季 `christmas_01`**：手动开启 14×24h 活动、个人视觉独立开关、20 星圣诞树（4→5 显式点亮/重播）、双向秘密礼盒（拆前 UI 零泄漏）、红/薄荷袜与固定每日宠物彩蛋、X01–X06 节日厨房与 X06 双人独立大餐、8 张永久回忆相册与 4 枚节日印章、飘雪与蓝花楹花瓣彩蛋
- [x] **Scheme B 小游戏《圣诞接礼物》**：固定 `1/120s` 物理步长、Mulberry32 确定性种子、扫掠袜口判定、3s+45s 实玩、暂停冻结时钟、同种子挑战；活动开启即永久解锁卡带
- [x] **隔离升级与非执行态后端草案**：独立库 `casa-manana-v22-offline-db` 与缓存 `casa-manana-v22-offline-webp-v1`（自动清理 V1/V2.1 旧缓存）；`schemaVersion 2 -> 3` 幂等副本升级；非执行态合同与草案位于 `docs/V2.2_BACKEND_CONTRACT.md` 与 `supabase/drafts/v22/`
- [x] **缺陷修复闭环**：修复 `vite.config.ts` SW `isOffline` 闭包泄漏、`TutorialCard.tsx` React #300、`migrateSnapshot.ts` 畸形副本校验、`home_mug_pair` 与双餐罩轻碰、秘密礼盒/相册放大弹窗 Portal 遮挡、`WeatherEffectOverlay` 贴底定位
- [x] **最终验证门禁**：`validate:assets:v22` PASS、`typecheck` 0 错误、Vitest **8/8 文件 62/62 PASS**、`build:local` PASS（88 precache / 3295.81 KiB，0 退役文件 / 0 DEV / 0 密钥泄漏）、Chromium CDP E2E **5 套脚本 147/147 PASS**（含两局完整 45s 实玩与同种子平局挑战）
- [ ] 待用户试玩确认；真机手机 PWA 与真实 Supabase 云端联调仍未执行（详单见 `docs/V2.2_LOCAL_TEST_REPORT.md`）

## V2.2.1 · 慢慢成为一家人 / 方案 B 温馨慢养（✅ 本地完成并通过 73/73 单测 + 46/46 E2E，未上线）

- [x] **全局冷却 + 12 宠累积条件 + 单访客状态机**：仅 G01 首日入住（bond 15）；按入住数全局 UTC 冷却 `48/96/168/240h`（硬下界 73 天）；`trace → visiting → ready_to_welcome →` 显式欢迎入住；起名权锁定最初吸引席位；独居宠物防空屋
- [x] **亲密度经济与成长档案**：每宠全家共享上海 `06:00` 每日上限 `+8`、6 阶段文案、6 类唯一永久里程碑与信箱合并「收入档案」、诚实无历史标注
- [x] **独立离线命名空间与迁移**：`casa-manana-v221-offline-db` + `casa-manana-v221-offline-webp-v1`（自动清理 V1/V2.1/V2.2 旧缓存）；支持 `schemaVersion 1/2/3 → 4` 可选副本幂等升级
- [x] **访客热区修复**：`ScenePropsLayer` 收紧访客热区（右缘 `<= 611 < 615` CN 清晨篮），`PetSpriteLayer` 增加门口避让区（半径 `135`）避免已入住宠物遮挡
- [x] **厨房拱窗天色同步（方案 1）**：`WindowSkyLayer` 使厨房小拱窗与大窗、后门保持同一视角昼夜季节，校准 6 格 `ARCH_WINDOW_LAYOUT` 消除漏边，已实测通过
- [x] **最终验证**：`validate:assets:v22` PASS、`typecheck` 0 错误、Vitest **10/10 文件 73/73 PASS**（120 天模拟：双人常规 **Day 83** 集齐、高频 **Day 78**、单人 6/12）、`build:local` PASS（88 precache / 3346.19 KiB）、Chromium CDP E2E **46/46 PASS**（`4188` 35/35 + `5190` 11/11，详见 `docs/V2.2.1_PET_PACING.md`）

## V2.2.1 Cloud RC · 云端适配候选版（✅ 本地分支完成，待 Staging 真库联调与发布；未推送/未部署）

- [x] **本地基线冻结**：独立分支 `release/v2.2.1-cloud`（基线 `6e99ec3`，源自 `origin/main` `2c7239e`）
- [x] **云端契约、仓库与状态机**：新增 `src/types/cloud.ts`、`src/services/supabase/v221RpcContract.ts`（83 客户端 RPC + 1 `service_role_only`），完整接线 `SupabaseGameRepository`（动态 `rpc_get_backend_capabilities()` 门控、单调 `stateVersion`、最小化 Realtime `{version, ts}`、脱敏只读离线缓存、缺配置硬拦截禁静默回退本地）
- [x] **正式增量数据库迁移与管理脚本**：新增 `supabase/migrations/0007..0015`（`0001..0006` 零改动，48 新表、116 函数 `search_path` + `REVOKE ALL`、84/84 RPC 1:1 对齐）、`supabase/admin/` 独立单房重置工具、`supabase/tests/v221_cloud_db_checks.sql` 及 `scripts/cloud/verify-sql-static.mjs`（11/11 PASS，0 warnings）
- [x] **服务端接礼物回放校验**：抽取零依赖纯引擎 `catchGameCore.ts`（与 `supabase/functions/verify-catch-run/catchGameCore.ts` 字节完全一致），完成 `verify-catch-run` Edge Function 及 `supabase/config.toml.example`，并接通 `App.tsx` 与 `CatchGameModal` `requireServerRun`
- [x] **统一 PWA、CI 与构建审计**：生产与离线构建均剔除废弃配饰/参考资产（修复 `--outDir` 清理漏项）、新增 `scripts/cloud/audit-prod-build.mjs`、升级 `.github/workflows/deploy.yml`（新增 CI 检查与部署前环境变量/私钥防线）、完善 `CloudStatusBanner`、`PwaUpdateNotice`（`deferUpdate` 保护对局与同步）与防 `?seat=` 伪造 `OnboardingGate`
- [x] **本地验证门禁（方案 A）**：`validate:assets:v22` PASS、`typecheck` 0 错误、`verify-sql-static.mjs` **11/11 PASS**、`npm test` & `npm run test:local` **12/12 文件 91/91 PASS**、3 种构建（离线/缺配置/模拟生产）审计全 PASS、轻量 Chromium 冒烟 **4/4 PASS**（详见 `docs/V2.2.1_CLOUD_TEST_REPORT.md`）
- [x] **上线运维与交接文档**：新增 `V2.2.1_CLOUD_FEATURE_MATRIX.md`、`V2.2.1_CLOUD_ARCHITECTURE.md`、`V2.2.1_DATABASE_MIGRATION.md`、`V2.2.1_SECURITY_REVIEW.md`、`V2.2.1_BACKUP_AND_ROLLBACK.md`、`V2.2.1_PRODUCTION_DEPLOYMENT.md`、`V2.2.1_REAL_DEVICE_CHECKLIST.md`、`V2.2.1_CLOUD_EXECUTION_PROMPT.md` 及 `V2.2.1_CLOUD_TEST_REPORT.md`
- [ ] **尚未执行（严禁虚标）**：重型本地 HTTP Supabase 协议 Mock 7 场景双浏览器 E2E（方案 A 跳过）、隔离 Staging PostgreSQL 迁移与 RLS 实跑、Deno `deno check` 与 Edge Function 部署、真实 GitHub Pages 推送部署、iOS/Android 真机 PWA 验收
