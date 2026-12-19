# AGENTS.md — 跨时差双人共享小家（我们的小家 / Nuestro Hogar）

## 项目目标

为居住在中国（上海，`Asia/Shanghai`，北半球）与智利（圣地亚哥，`America/Santiago`，南半球）的两位真实好友打造一款长期游玩的温馨手绘绘本风双人共享小家 + 电子宠物 PWA 网页游戏。

**最高优先级体验北极星**：
> 「在我睡着时，对方来过这个家；等我醒来打开它，能真切感受到 TA 留下的痕迹与期待。」

## 关键目录与原始资料

- **项目根目录**：`/mnt/c/Users/蒋宇翔/Desktop/m/test`（Windows：`C:\Users\蒋宇翔\Desktop\m\test`）
  - 所有正式工程文件（`package.json`、`src/`、`public/`、`scripts/`、`supabase/`、`docs/` 等）直接放在本目录，不再嵌套子根目录。
- **产品策划定稿**：`../01_共享小家_首期1F完整产品策划定稿.md`
- **美术规范与资产清单**：`../02_共享小家_生图规范与分批资产清单.md`
- **原始已验收素材压缩包（只读，严禁修改）**：`/mnt/c/Users/蒋宇翔/Downloads/共享小家_1F前端素材包.zip`

## 技术栈

- **前端**：Vite + React + TypeScript + Zustand + HTML/CSS/SVG + CSS Keyframes / WAAPI + IndexedDB
- **时间与天文**：`Intl.DateTimeFormat`（IANA 时区，自动处理智利夏令时，禁止写死时差）+ SunCalc
- **云端同步**：Supabase PostgreSQL + Anonymous Sign-ins + Realtime + RLS
- **PWA**：`vite-plugin-pwa` + Workbox
- **素材批处理**：Python + Pillow + NumPy + OpenCV（脚本位于 `scripts/assets/`）
- **测试与部署**：Vitest + Playwright + GitHub Actions + GitHub Pages

## 阶段推进与不可违反的约束

1. **阶段 1（当前）**：素材智能去背、透明边缘保护、WebP 压缩与棋盘格验收页。
   - **强制人工验收门禁**：阶段 1 完成后必须停止并等待用户明确确认「抠图通过，开始阶段 2」，在此之前不得提前开发游戏业务代码或正式场景。
2. **阶段 2**：1F 响应式互动空间、双时区昼夜、双时钟、双窗、霞光、反季挂钩、地心信箱与宠物动画。
3. **阶段 3**：完整本地 Mock + IndexedDB 游戏玩法、双标签页联调、全部 20 道料理、12 只宠物、错峰小记、轻惩罚救场、6 个中智彩蛋、中西双语与开发时差调试面板。
4. **阶段 4**：Supabase 建表 SQL、RLS、服务端事务、两条专属邀请链接与真实双浏览器联调。
5. **阶段 5**：GitHub Pages 部署、PWA 图标与离线缓存策略、线上验收及发给智利好友的西班牙语入门卡片。

## 重要工程与安全边界

- **严禁沿用旧版像素素材**（上级目录中的 `Pet Cats Pack`、`Pet Dogs Pack` 等历史文件不可使用）。
- **严禁全局纯白替换去背**，必须使用边缘连通区域分析 + 轮廓保护 + 局部精修，保护萨摩耶白毛、玻璃餐罩、料理热气、高光与原生透明 UI 贴纸白边。
- **不可破坏已验收的正式素材**（`public/assets/` 通过验收后仅在明确修正时更新并重新验证）。
- **严格隔离调试面板**：开发专用时差调试面板仅在 `import.meta.env.DEV` 可用，正式构建不得包含。
- **密钥与隐私边界**：任何 `service_role`、数据库密码、真实私人邀请链接禁止进入前端、公开 Git 仓库、构建产物或 PWA 缓存。
- **业务与视图解耦**：统一使用 `GameRepository`（Local / Supabase 共用同一接口）与 `GameClock / TimeProvider`，关键云端时间由服务端裁定。

## 本地素材处理工具链运行方式

项目使用本地隔离 Python 环境（`.venv`，已加入 `.gitignore`）：

```bash
# 1. 检查原始 110 张素材
.venv/bin/python scripts/assets/inspect_assets.py

# 2. 执行智能去背、缩放、锚点计算与 WebP 转换
.venv/bin/python scripts/assets/process_assets.py

# 3. 校验输出素材与清单完整性
.venv/bin/python scripts/assets/validate_assets.py

# 4. 生成本地棋盘格素材验收页与报告
.venv/bin/python scripts/assets/generate_preview.py
```

## 维护文档索引

- 进度跟踪：[docs/PROGRESS.md](docs/PROGRESS.md)
- 素材处理与参数说明：[docs/ASSETS.md](docs/ASSETS.md)
- 后续阶段将补充：`docs/GAME_DESIGN.md`、`docs/SUPABASE_SETUP.md`、`docs/DEPLOYMENT.md`、`docs/TEST_REPORT.md`、`README.md`
