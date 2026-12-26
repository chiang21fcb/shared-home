# 美术资产处理与维护规范（ASSETS）

> **V2.1 更新（2026-12-22）**：`public/assets/` 已切换为 V2.1.1 新包 **128 正式 WebP + 12 衍生分层**（3,730,410 字节）；`src/data/v2/` 只引用运行时 metadata，旧 V1 PNG/工具脚本/诊断图/验收页未进入前端。旧 V1 批处理脚本已加防降级保护；接入与校验以 [V2.1 本地开发记录](V2.1_LOCAL_DEV.md) 和 [V2.1 本地测试报告](V2.1_LOCAL_TEST_REPORT.md) 为准。下方章节保留为 V1 历史记录与素材处理知识库。

## 一、资产来源与只读原则

- **原始素材包**：`C:\Users\蒋宇翔\Downloads\共享小家_1F前端素材包.zip`（约 85.0 MB，含 `assets_manifest.json` 与 110 张已通过美术定妆验收的 PNG）。
- **只读约束**：原始压缩包与原始 PNG 永远保持不变；解压后的中间工作目录 `work/` 已写入 `.gitignore`，不会进入 Git 仓库或前端正式构建产物。
- **美术规范依据**：`../02_共享小家_生图规范与分批资产清单.md`（统一温馨手绘绘本风，严禁混入上级目录中早期遗留的像素素材）。

## 二、目录结构

```text
scripts/assets/
├── inspect_assets.py       # 原始素材体检（分辨率、Alpha、边框底色、潜在镂空洞）
├── process_assets.py       # 智能去背、颜色反解去白边、预乘缩放、锚点计算与 WebP 输出
├── validate_assets.py      # 110 张产物自动化质量校验（完整性、白毛防挖穿、玻璃半透、UI 留白边、比例尺）
├── generate_preview.py     # 生成 previews/assets-review.html 棋盘格验收台与 Markdown 报告
├── asset_overrides.json    # 分类默认参数与单图人工核验特调参数
└── requirements.txt        # 锁定 Python 依赖（Pillow / NumPy / OpenCV / SciPy）

public/assets/
├── assets_manifest.json    # 前端运行时读取的正式资产元数据清单
├── bg/                     # 2 张 1F 日夜主背景 (1344×756, 不透明 WebP)
├── sky/                    # 5 张四季昼夜窗景 (1152×864, 不透明 WebP)
├── pets/                   # 36 张宠物三态 (12 只 × idle/sleep/happy, 512×512, 透明 WebP)
├── objects/                # 12 张场景互动与轻惩罚物件 (512×512, 透明 WebP)
├── trinkets/               # 7 张展示柜信物 (256×256, 透明 WebP)
├── ingredients/            # 16 张可收集食材 (256×256, 透明 WebP)
├── dishes/                 # 20 道正式料理 (256×256, 透明 WebP)
└── ui/
    ├── stamps/             # 8 枚零打字心情贴纸 (256×256, 保留原始透明与白边)
    └── bubbles/            # 4 个宠物情绪气泡 (256×256, 保留原始透明与白边)
```

## 三、智能去背与防白边核心算法

严禁使用简单的全局纯白像素删除。本工程批处理流程按以下 6 步执行：

1. **边框底色与噪声估计**：采样画布四周 14px 边缘带计算真实底色中位数与标准差，自动识别纯白底与 `trinket_fish_cookie` 的浅米白纸纹底（中位 RGB `[249, 248, 243]`）。
2. **4 连通轮廓保护外缘泛洪**：仅清除与画布边界 4 连通的背景像素，利用手绘暖棕描边自然阻隔主体内部；高风险白毛素材额外启用 `closeGaps=1` 保守桥接 1px 微小描边断口。
3. **人工核验内部镂空孔洞**：通过 `asset_overrides.json` 中的 `interiorHoleSeeds` 精确清除锅耳、篮柄、托盘把手、围巾挂环、扫帚穿孔、松果蝴蝶结与铁锅把手等真实镂空，绝不误伤白色奶油、白米饭、嫩豆腐、月牙高光与宠物白毛；仅对枝叶密集的盆栽与香草束以及闭眼黑猫最外缘毛尖启用受约束的自动缝隙清理。
4. **轮廓阻断测地线凹槽清理 + 边缘颜色反解（Color Unmixing）**：
   - 在不跨越暖棕轮廓墙的前提下清除毛簇 V 形窄凹槽内的抗锯齿残白；
   - 对过渡带像素通过欧氏距离变换传播邻近确定前景色 $F_{\text{est}}$，按混合方程 $C = \alpha F + (1-\alpha)B$ 反解半透明 Alpha 与去白后的纯净前景色，使深色夜景（`#23304A`）及纯黑底（`#000000`）下均无白色杂边、黑圈或描边变细。
5. **重点素材专案处理**：
   - **纯白萨摩耶三态（`pet_g05_samoyed_*`）**：启用 `protectWhiteInterior` 与 `closeGaps=1`，白毛主体与眼睛鼻子高光 100% 完整。
   - **玻璃餐罩（`obj_meal_cloche`）**：原始白底 PNG 已不含真实透明度，采用局部区域遮罩重建上方玻璃罩的空气半透感（`alpha ≈ 0.24~0.72`）、弧形白色高光反光与温热蒸汽，同时挖通左右木托盘提手镂空并保持托盘/瓷盘/料理/卡片 100% 不透明。
   - **慢炖锅与热气菜品（`obj_pot_cooking`、`dish_d09`/`d17`/`d18`/`d19` 等）**：启用 `preserveSteam` 与低背景阈值（`6.5~7.0`），完整保留手绘热气卷纹与金色星点。
   - **毛球（`obj_dust_bunny`）**：启用 `wispy_fur` 柔焦边缘估算，保留外缘卷翘细毛丝。
   - **浅米白纸纹底（`trinket_fish_cookie`）**：启用 `textured_paper` 结合局部平滑抑制纸纹噪声，完整保留鱼身釉面高光。
   - **12 张原生透明 UI（`ui_stamps`、`ui_bubbles`）**：走 `preserve_alpha` 直通模式，严禁二次去白，完整保留贴纸白色边框与原始透明通道。
6. **预乘 Alpha Float32 Lanczos 重采样与 WebP 编码**：先将 RGB 乘以 Alpha 后分通道高质量降采样再反除，避免缩放阶段产生黑边或白边；`alphaQuality=100` 无损透明通道，彩色质量 `91~95`。

## 四、宠物统一比例与脚底锚点约定

`public/assets/assets_manifest.json` 为每只宠物的 `idle` / `sleep` / `happy` 自动计算：

- `visibleBoundingBox`：最终透明裁切后的有效轮廓像素框。
- `anchorX`、`anchorY`：底部实体爪印质心与地面接触基线（归一化 `0..1`），确保水平翻转和三态切换时脚底稳稳贴地，不瞬移、不悬空。
- `scaleGroup` 与 `targetRelativeHeight`（严格对应策划比例尺）：
  - `large_dog`（`g01` 大黄狗、`g05` 萨摩耶、`g06` 边牧）：`1.00`
  - `medium_dog`（`g03` 赤柴犬）：`0.82`
  - `small_dog`（`g02` 腊肠犬、`g04` 柯基）：`0.65`
  - `cat`（`c01`~`c06` 全部 6 只猫）：`0.60`
- `canvasHeightMultiplier`：基于每只宠物 `idle` 有效轮廓高度反算的统一画布倍率；`sleep` 沿用同物理倍率（仅在原图构图缩放明显偏离时做温和校准），保证蜷缩睡姿自然变矮而非被错误放大。

## 五、脚本运行方式

```bash
# 1. 体检原始素材
.venv/bin/python scripts/assets/inspect_assets.py

# 2. 执行去背、缩放与 WebP 输出（单图微调只需修改 scripts/assets/asset_overrides.json 后重跑）
.venv/bin/python scripts/assets/process_assets.py

# 3. 执行自动化质量校验
.venv/bin/python scripts/assets/validate_assets.py

# 4. 生成验收页与 Markdown 处理报告
.venv/bin/python scripts/assets/generate_preview.py
```

## 六、压缩结果摘要

- **素材总数**：110 张（0 错误，0 警告）
- **原始 PNG 总体积**：85.00 MB（`89,128,367` bytes）
- **处理后 WebP 总体积**：**3.59 MB**（`3,763,118` bytes，总压缩率 **-95.8%**，远低于 6～10 MB 预算的同时采用 91–95 高质量编码与无损透明通道）

| 分类 | 数量 | 目标尺寸 | 原始大小 | WebP 大小 | 节省比例 |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `bg` | 2 | 1344×756 | 2.96 MB | 0.32 MB | -89.3% |
| `sky` | 5 | 1152×864 | 8.30 MB | 0.78 MB | -90.7% |
| `pets` | 36 | 512×512 | 23.23 MB | 1.25 MB | -94.6% |
| `objects` | 12 | 512×512 | 8.47 MB | 0.52 MB | -93.9% |
| `trinkets` | 7 | 256×256 | 4.54 MB | 0.08 MB | -98.3% |
| `ingredients` | 16 | 256×256 | 9.97 MB | 0.20 MB | -98.0% |
| `dishes` | 20 | 256×256 | 16.02 MB | 0.31 MB | -98.1% |
| `ui_stamps` | 8 | 256×256 | 7.51 MB | 0.10 MB | -98.7% |
| `ui_bubbles` | 4 | 256×256 | 3.99 MB | 0.04 MB | -98.9% |

完整单图处理明细见 [`previews/reports/phase1-assets-report.md`](../previews/reports/phase1-assets-report.md)。

## 七、后续楼层新增素材指引

当后续迭代增加 `2F` / `backyard` / `treehouse` 等新素材时：

1. 将新原始 PNG 放入 `work/raw-assets/assets/<category>/` 并在原始清单补充条目（遵循相同英文命名规范）。
2. 先运行 `inspect_assets.py` 检查是否含底色偏移或内部镂空孔洞。
3. 如含把手、玻璃、纯白毛发或热气，在 `scripts/assets/asset_overrides.json` 中补充特调条目。
4. 依次运行 `process_assets.py` → `validate_assets.py` → `generate_preview.py`，并在 `previews/assets-review.html` 的深靛蓝/纯黑背景下人工目检通过后再提交。
