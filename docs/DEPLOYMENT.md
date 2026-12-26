# 部署与 PWA 运维指南（DEPLOYMENT）

本指南涵盖将「我们的小家 · Nuestro Hogar」通过 **GitHub Actions + GitHub Pages** 正式上线、配置子路径、验证 PWA 离线缓存安全，以及后续更新与回退的标准操作流程。

---

## 一、创建 GitHub 仓库并推送代码

1. 登录 GitHub，点击 **New repository**，仓库名建议填 **`shared-home`**（公开或私有均可；GitHub Free 账号公开仓库免费支持 GitHub Pages，且我们的所有私人数据与留言均受 Supabase RLS 严格保护，任何外部访问者即使打开网址也看不到任何房间内容）。
2. 在本地项目根目录 `C:\Users\蒋宇翔\Desktop\m\test` 关联远程仓库并推送：

```bash
git remote add origin https://github.com/<你的GitHub用户名>/shared-home.git
git push -u origin main
```

> ✅ `.gitignore` 已确保以下内容**绝对不会被推送至 GitHub**：`.env.local`、原始 85 MB 素材压缩包与未压缩原图（`work/`）、`node_modules/`、`.venv/`、`.tools/` 以及任何私人邀请口令。

---

## 二、配置 GitHub Pages 与公开环境变量

1. 进入仓库 **Settings -> Secrets and variables -> Actions -> Variables**（或 **Secrets**，workflow 均自动兼容读取），新增两项：
   - `VITE_SUPABASE_URL`：你的 Supabase Project URL（例如 `https://xxxxxx.supabase.co`）
   - `VITE_SUPABASE_PUBLISHABLE_KEY`：你的公开 Publishable Key（`sb_publishable_...`）
   - **安全铁律**：严禁将 `sb_secret_`、旧版 `service_role`、数据库密码或两人的专属邀请口令填入 GitHub！
2. 进入仓库 **Settings -> Pages**：
   - **Build and deployment -> Source** 选择 **GitHub Actions**。
3. 进入仓库 **Actions** 页面，点击 **Deploy Shared Home to GitHub Pages -> Run workflow**（后续每次推送 `main` 分支都会自动跑类型检查、单元测试、构建与发布）。
4. 部署完成后，正式访问地址为：
   - `https://<你的GitHub用户名>.github.io/shared-home/`
   - 若未来绑定自定义根域名，只需在 **Variables** 新增 `VITE_BASE_PATH=/` 并重新运行 workflow 即可无缝切换，无需改代码。

---

## 三、生成两人的正式专属进入链接

请从你本地妥善保存的 `小家邀请口令-私密.txt` 中取出【正式房间「我们的小家」】的两枚口令，按以下格式拼出两人的专属入口链接：

- **你的中国端专属链接**：
  `https://<你的GitHub用户名>.github.io/shared-home/#invite=<正式房间_cn_invite_token>`
- **智利好友的专属链接**：
  `https://<你的GitHub用户名>.github.io/shared-home/#invite=<正式房间_cl_invite_token>`

> 🔒 首次打开确认席位后，浏览器地址栏中的 `#invite=...` 会被自动清除，本机通过持久化匿名会话长期记住身份；添加到手机主屏后从独立应用图标打开也会自动恢复身份，无需再次点击邀请链接。

---

## 四、PWA 缓存与版本更新机制

- **首屏按需加载**：Service Worker 仅预缓存应用壳与首屏必需 1F 核心素材（日夜背景、天空、UI、初始宠物与桌面物件），未查看的 20 道料理、食材和未解锁宠物在首次查看时按需 `CacheFirst` 缓存。
- **隐私绝对不入缓存**：所有发往 `*.supabase.co` 的 Auth、数据库 REST/RPC 与 Realtime 请求均强制 `NetworkOnly`，永不落入 Service Worker 缓存。
- **温和更新提示**：当 GitHub Pages 发布新版本时，页面底部会轻轻弹出提示：「小家悄悄添了一点新东西，准备好后刷新看看吧。」点击「立即刷新」即可生效，不会在烹饪中途强行打断。
- **V2.2.1 一次性旧缓存接管**：线上 V1 / 未点更新提示的设备可能仍被旧 Service Worker 控制。`sw-offline-cleanup.js` 在尚未写入 `casa-manana-sw-eviction-v221` 标记时会 `skipWaiting`、清空旧 Cache Storage（保留当前 Workbox 预缓存）、接管页面并刷新。该脚本不会 `unregister`，因此离线 PWA 会在接管后立即恢复。登录会话、IndexedDB 与云端房间数据不会被这次清理改写。

---

## 五、回退与常见排障

- **版本回退**：本地执行 `git revert <commit>` 或回退提交并推送 `main`，GitHub Actions 会在 ~1 分钟内自动重新验证并部署回上一稳定版。
- **出现白屏或图片 404**：检查 `.github/workflows/deploy.yml` 构建日志中 `VITE_BASE_PATH` 是否与 GitHub Pages 子路径一致（如 `/shared-home/`）；确认仓库 **Settings -> Pages** 已设为 **GitHub Actions** 而非旧版 `Deploy from a branch`。
- **手机端安装后仍看到旧界面**：保持联网并重新打开同一地址。V2.2.1 接管脚本会激活新 Worker、清掉旧 Cache Storage 并刷新；之后若再发新版本，仍按底部「立即刷新」提示更新。

---

## 六、真机安装与验收最短清单（需在真实手机上确认）

由于自动化环境不含真实物理 iPhone / Android 设备，上线后建议按以下 4 步在真机快速过一遍：

1. **iPhone（Safari）**：打开专属邀请链接 → 点击「确认身份，推门回家」→ 点击底部「分享」图标 → 选择「添加到主屏幕」→ 关闭 Safari，直接点主屏小狗图标启动 → 确认无地址栏全屏进入且自动恢复身份。
2. **Android（Chrome）**：打开专属邀请链接 → 确认进入房间 → 点右上角菜单「添加到主屏幕 / 安装应用」→ 从主屏图标打开 → 确认独立应用窗口正常运行且触摸拖动流畅。
3. **离线只读验证**：手机开启飞行模式后点开主屏图标 → 确认可正常看到最近加载的小家与宠物动画；尝试发便利贴时弹出诚实的离线提示且不产生假写入。
4. **双人跨半球实测**：你和智利好友各自用自己的专属链接进入正式房间，各自收篮、做饭、留饭或贴小红花，确认对方实时或醒来后完整看到痕迹。
