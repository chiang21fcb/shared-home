# 测试与验证报告（TEST_REPORT）

> **V2.1 本地测试报告另见 [V2.1_LOCAL_TEST_REPORT.md](V2.1_LOCAL_TEST_REPORT.md)**。本文件保留 V1/V1.0.1 阶段的历史验证记录，不代表 V2.1 已上线或已云端联调。

- **最近更新时间**：2026-12-20
- **当前验证范围**：阶段 1（素材处理）、阶段 2（1F 场景与宠物动画）、阶段 3（完整本地 Mock + IndexedDB + BroadcastChannel 玩法）

---

## 一、自动化单元测试结果（Vitest）

运行命令：`npm run typecheck && npm test`

| 测试套件 | 测试数 | 状态 | 覆盖内容 |
|---|---:|---|---|
| `tests/unit/timeAndBaskets.test.ts` | 4 | ✅ PASS | 智利夏令时（11h）与冬令时（12h）动态时差、跨南北半球季节互换、06:00 清晨篮边界、多日离线 3 篮上限、同篮双人并发幂等防重复领取 |
| `tests/unit/cookingAndPets.test.ts` | 4 | ✅ PASS | 20 道菜谱配置与 D19 四种材料校验、食材扣减与零负库存、接力锅 4h 流程/发起人禁止自揭/防重复揭盖/永不烧糊、12 只宠物三梯队解锁与共同起名同步 |
| `tests/unit/careDiaryAndI18n.test.ts` | 4 | ✅ PASS | 24h/48h/72h+ 三阶段轻惩罚边界（零死亡/零扣默契）、热菜召回、队友救场冰箱贴与小扫帚里程碑、宠物视角错峰小记真实性（绝不虚构未发生行为）与去重 |
| `tests/unit/completenessAndGuards.test.ts` | 4 | ✅ PASS | 双方独立留饭餐罩位（互不覆盖）、留言 80 字安全截断与项圈纸条、每日摸头默契上限与轮流喂食加成、110 张 WebP 清单完整性与 `zh-CN` / `es-CL` 1:1 翻译键完整校验 |
| **合计** | **16** | **✅ 16/16 PASS** | TypeScript `tsc --noEmit`：**0 Errors** |

---

## 二、生产构建体积与安全隔离验证

运行命令：`npm run build` + `grep -rn "DEV 时差调试台" dist/`

| 构建产物 | 原始体积 | Gzip 体积 | 说明 |
|---|---:|---:|---|
| `dist/index.html` | 0.97 kB | 0.46 kB | 入口页面 |
| `dist/assets/index-*.css` | 12.44 kB | 3.65 kB | 绘本风全站样式与响应式布局 |
| `dist/assets/state-*.js` | 14.24 kB | 5.93 kB | Zustand + idb + SunCalc |
| `dist/assets/react-*.js` | 134.65 kB | 43.22 kB | React 18 运行时 |
| `dist/assets/index-*.js` | 276.69 kB | 77.22 kB | 1F 场景、核心引擎、双语词典与交互抽屉 |
| **JS + CSS 总计** | **438.02 kB** | **130.02 kB** | 轻量首屏加载 |
| **正式美术素材（110 WebP）** | **3.59 MB** | — | 原始 85.00 MB → 3.59 MB（节省 95.8%），按需加载未查看图鉴 |
| **DEV 面板生产隔离检查** | **0 matches** | ✅ PASS | `DevTimezonePanel` 经 `import.meta.env.DEV` 严格剔除 |

---

## 三、真实 Chromium 多视口与交互验证（CDP E2E）

执行脚本：`tests/e2e/verify_browser.mjs`（驱动 Chromium `156.0.8078.4` 真实连接 `http://127.0.0.1:5173/`）

### 3.1 控制台与资源健康度

- 未捕获异常（`Runtime.exceptionThrown`）：**0**
- 控制台报错（`console.error`）：**0**
- HTTP 4xx/5xx 资源响应：**0**（所有 WebP 图片均为 200 OK，`naturalWidth > 0`）
- 网络加载失败：**0**

### 3.2 九档视口响应式与西班牙语防溢出实测

| 视口 | 设备类型 | 水平溢出 | 顶部双语栏溢出 | 底部导航溢出 | 状态 |
|---|---|---:|---:|---:|---|
| `360 × 800` (2x) | 小屏安卓竖屏 | `false` | `false` | `false` | ✅ PASS |
| `375 × 812` (2x) | iPhone mini/SE 竖屏 | `false` | `false` | `false` | ✅ PASS |
| `390 × 844` (3x) | iPhone 标准竖屏 | `false` | `false` | `false` | ✅ PASS |
| `430 × 932` (3x) | iPhone Pro Max 竖屏 | `false` | `false` | `false` | ✅ PASS |
| `844 × 390` (2x) | 手机横屏 | `false` | `false` | `false` | ✅ PASS |
| `768 × 1024` (2x) | 平板竖屏 | `false` | `false` | `false` | ✅ PASS |
| `1280 × 720` (1x) | 笔记本宽屏 | `false` | `false` | `false` | ✅ PASS |
| `1440 × 900` (1x) | 桌面标准屏 | `false` | `false` | `false` | ✅ PASS |
| `1920 × 1080` (1x) | 全高清宽屏 | `false` | `false` | `false` | ✅ PASS |

### 3.3 视觉与双标签同步实测

- ✅ 首次进入引导页选席位并「推门回家」进入 1F 房间
- ✅ 昼夜背景平滑过渡、大窗与拱形小窗精确遮罩（窗棂、窗台靠枕、落地灯无漏色）
- ✅ 霞光交汇双窗橘粉晚霞 + 室内微光粒子
- ✅ 双时钟遮盖原图固定指针，实时指示上海/圣地亚哥时间，无重影指针
- ✅ 空闲慢炖锅直接复用背景锅体无双锅；炖煮/保温状态精确贴合覆盖并带可揭盖提示
- ✅ 展示柜 4 件里程碑信物整齐摆放于上层隔板内部，无越界
- ✅ 宠物摸头立即切换 `happy` + `bubble_heart` + 果冻弹跳；睡觉姿态自然变矮 + `bubble_zzz`
- ✅ 手机竖屏默认视角自动聚焦餐桌与玄关，可流畅左右拖动与一键全景
- ✅ 西班牙语（`es-CL`）全界面与地心信箱宠物错峰小记无重复句、无文字截断
- ✅ **双标签本地同步（`?seat=cn` 与 `?seat=cl`）**：
  - `bothOnlineTriggeredInA`: `true`、`bothOnlineTriggeredInB`: `true`（落地灯暖光同步触发）
  - `clocheSyncedToTabB`: `true`（A 端留饭后 B 端餐桌实时出现玻璃餐罩）
  - `sameSeatFalsePositive`: `false`（同为 `cn` 的两个标签页不会误触发双人同时在线彩蛋）

---

## 四、阶段 4：Supabase 云端真实双人隔离浏览器联调（✅ 全部实测通过）

- **测试环境**：Supabase 正式项目 `shared-home`（美西 `us-west-1`）中的独立「联调测试房间」（绝未触碰正式房间），4 个完全隔离的 Chromium 浏览器上下文（独立 `--user-data-dir`、独立 Cookie/IndexedDB/匿名 `auth.uid()`）：
  - 浏览器 A：中国席位（`zh-CN`）
  - 浏览器 B：智利席位（`es-CL`）
  - 浏览器 C：未授权陌生匿名访问者
  - 浏览器 A2：同为中国席位的第二台设备
- **执行脚本**：`tests/e2e/verify_supabase_sync.mjs` + 数据库事务自回滚测试 `supabase/tests/rls_and_concurrency_check.sql`

| 编号 | 验收项 | 实测结果 | 验证方式与关键实证 |
|---:|---|---|---|
| 1–2 | A/B 各自通过专属 `#invite=` 链接进入并绑定不同席位，绑定后清除地址栏口令 | ✅ PASS | A 锁定上海席位、B 锁定圣地亚哥席位，绑定后 `window.location.hash === ''` |
| 3–4 | 清晨篮领取与帮对方收篮，双端实时同步库存与事件 | ✅ PASS | 浏览器 A 收篮后，浏览器 B 通过 Supabase Realtime 秒级同步并解锁奶牛猫（`Gato Vaquita`） |
| 5–7 | 做菜扣库存 → 餐罩留饭 → 对方掀罩收饭并回盖小红花 | ✅ PASS | A 制作 `D01`（自动解锁大橘猫、暹罗猫）并盖罩留饭 → B 桌面实时出现 `¡Te dejaron comida!` → B 收下并回盖小红花 → A 餐罩消失且冰箱实时贴上小红花 |
| 8–11 | 接力锅启动、发起人禁自揭、满足 4h 后对方可揭盖且仅结算一次 | ✅ PASS | 通过 `supabase/tests/rls_and_concurrency_check.sql` 在真实 Supabase 库实测通过（发起人自揭返回 `cannot_self_collect`，对方成功揭盖 1 次，二次揭盖返回 `false`）；因联调房间首日库存不含接力大菜材料且不向客户端开放改时间后门，未在前端强改服务端时间 |
| 12–13 | 修改宠物共同名字与发送项圈纸条实时同步 | ✅ PASS | A 将大黄狗改名为「阿黄团子」并挂项圈纸条 → B 实时同步新名字与 `Papelito del collar`（带 `Nombrado recientemente por Shanghái`） |
| 14–15 | 真双人同时在线触发暖灯与雪球，同席位双设备不误判 | ✅ PASS | A+B 同在线触发私有频道 Presence，双方落地灯变暖并解锁玻璃雪球；关闭 B 后启动 A2（同为 `cn`），A 与 A2 均保持 `bothOnline = false` |
| 16–17 | 模拟离线防假写入 + 联网恢复 + 刷新持久化 | ✅ PASS | A 离线发便利贴触发诚实离线拦截提示（不写入假存档），恢复联网后正常同步；A/B 刷新页面自动免口令回到房间并保留「阿黄团子」与全部进度 |
| 18–19 | 双端并发抢收同一篮子 + 重复 `action_id` 幂等防重 | ✅ PASS | A/B 同毫秒并发调用 `rpc_claim_basket`：`claimedA = true, claimedB = false`（Postgres `FOR UPDATE` 行锁仅结算一次）；重复 `action_id` 发便利贴第 2 次返回 `ok = false` |
| 20–21 | 未授权第三浏览器拦截 + 撤销设备立即失效 | ✅ PASS | 浏览器 C 停在私密门禁页，匿名直查 `rooms`/`room_invites` 均返回 `0` 行，调 `get_room_snapshot` 返回 `400 DEVICE_NOT_BOUND_OR_REVOKED`；A2 撤销设备后旧 JWT 调 RPC 立即被 `400` 拒绝 |
| 22 | 中西双语客户端各显本地系统文案 | ✅ PASS | A 端全中文、B 端全智利西语，共享同一房间与事件 |
| — | 4 浏览器控制台与网络健康度 | ✅ PASS | A/B/C/A2 未捕获异常 `0`、控制台错误 `0`、正常请求 4xx/5xx `0` |

---

## 五、阶段 5：子路径 PWA 生产构建与 Service Worker 实测（✅ 本地子路径生产模拟通过）

- **构建命令**：`VITE_BASE_PATH=/shared-home/ npm run build`
- **实测脚本**：`tests/e2e/verify_pwa_subpath.mjs`（严格挂载于 `http://127.0.0.1:4175/shared-home/` 子路径并在独立 Chromium 中测试）

| 验证项 | 实测结果 | 详细数据 |
|---|---|---|
| 生产包体积与精简预缓存 | ✅ PASS | `dist/index.html` 1.34 kB、`manifest.webmanifest` 0.60 kB、Workbox 仅预缓存 48 个核心首屏条目（`2869.41 KiB`），其余料理/食材/图鉴 WebP 运行时按需 `CacheFirst` |
| Supabase 敏感接口零缓存策略 | ✅ PASS | 已查验 `dist/sw.js` 显式配置 `^https://.*\.supabase\.co/.*` 为 `NetworkOnly`，永不缓存 Auth/DB/Realtime 响应 |
| DEV 调试面板生产剔除 | ✅ PASS | `grep -rn "DEV 时差调试台" dist/` 返回 0 匹配；真实页面 `hasDevPanel: false` |
| 子路径资源与 WebP 加载 | ✅ PASS | `badHttp: []`、`exceptions: []`、`imgTotal: 14, imgBroken: []`（0 个 404） |
| PWA Manifest 与图标 | ✅ PASS | `start_url: "/shared-home/"`、`scope: "/shared-home/"`、`display: "standalone"`、3 组主屏/Maskable 图标 + `apple-touch-icon.png` |
| Service Worker 注册激活 | ✅ PASS | `swCount: 1`、`swScope: "http://127.0.0.1:4175/shared-home/"`、`swState: "activated"` |
| 子路径邀请兑换 + 刷新恢复 | ✅ PASS | 绑定后 `hashCleared: true`，刷新 `/shared-home/` 自动免口令恢复真实云端房间（`hasRoom: true`，不白屏） |

---

## 六、仍待人工/真机确认事项

- [ ] 推送至你的 GitHub 仓库 `shared-home` 并触发 GitHub Actions 后，访问真实线上 URL `https://<你的GitHub用户名>.github.io/shared-home/` 做最终线上冒烟确认（当前本地未配置 GitHub 远程登录凭证，无法代为创建云端仓库）。
- [ ] 真实物理 iPhone Safari / Android Chrome「添加到主屏幕」及独立窗口离线启动真机测试（详见 [docs/DEPLOYMENT.md](DEPLOYMENT.md) 第六节 4 步最短清单）。
