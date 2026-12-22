# Supabase 云端双人同步建库与运维指南（SUPABASE_SETUP）

本指南基于当前 Supabase 官方控制台结构（Publishable / Secret API Keys、Anonymous Sign-ins、Private Realtime Channels）编写，帮助两位成员（中国上海 × 智利圣地亚哥）快速、安全地搭建属于你们两人的私人共享数据库。

> ⚠️ **最高安全红线**：
> - 前端环境变量、Git 仓库、构建产物中**只允许**出现 `VITE_SUPABASE_URL` 与公开的 **Publishable Key（`sb_publishable_...`）**（或旧版 `anon` key）。
> - **绝对禁止**将 `sb_secret_...` / 旧版 `service_role` key、数据库密码或两人的私人邀请链接提交至 Git 或写入前端代码。

---

## 一、创建 Supabase 项目与区域选择建议

1. 登录 [Supabase Dashboard](https://supabase.com/dashboard)，点击 **New Project**。
2. 填写项目名称（如 `shared-home`），设置并自行妥善保存高强度数据库密码（仅你自己留存，不要发到代码库）。
3. **部署区域（Region）推荐与取舍**：

| 可选区域 | 中国上海延迟 | 智利圣地亚哥延迟 | 推荐程度与说明 |
|---|---|---|---|
| **West US (North California) `us-west-1`** | ~140–170 ms | ~140–160 ms | ⭐ **首选推荐**：位于跨太平洋与美洲西岸海缆枢纽，中智双方体验最均衡，不存在某一方特别慢的问题 |
| West US (Oregon) `us-west-2` | ~145–175 ms | ~150–170 ms | 备选（与北加州体验相近） |
| Northeast Asia (Tokyo) `ap-northeast-1` | ~50–80 ms | ~260–310 ms | 中国极快，智利略慢 |
| South America (São Paulo) `sa-east-1` | ~300–350 ms | ~50–70 ms | 智利极快，中国略慢且容易绕路丢包 |

> 本游戏属于慢节奏异步共居与轻实时感知（无动作格斗判定），选择 **`us-west-1`（美西·北加州）** 对中国与智利两边都足够流畅稳定。

---

## 二、执行数据库建表、权限（RLS）与服务端事务脚本

进入项目左侧 **SQL Editor -> New query**，按严格顺序依次粘贴并点击 **Run** 执行：

1. **执行表结构、约束与严格 RLS**：
   - `supabase/migrations/0001_schema_and_rls.sql`
2. **执行服务端原子事务（RPC）与最小权限授权**：
   - `supabase/migrations/0002_rpc_functions.sql`
   - `supabase/migrations/0003_fix_pet_unlock_array.sql`
   - `supabase/migrations/0004_fix_recipe_meta_columns.sql`
   - `supabase/migrations/0005_revoke_internal_helpers.sql`
   - `supabase/migrations/0006_align_ingredient_ids.sql`（对齐 5 个食材 ID、统一宠物解锁规则并重申内部函数权限收回；安全幂等、零库存丢失）
3. **（强烈推荐）运行一键安全与并发自检**：
   - 完整复制本仓库文件：`supabase/tests/rls_and_concurrency_check.sql`
   - 点击 **Run**（该脚本全程包在 `BEGIN ... ROLLBACK` 中，**不会产生任何脏数据**）。
   - 在下方 Messages 面板看到 `ALL RLS, INVITE, IDEMPOTENCY, RELAY & REVOCATION TESTS PASSED!` 即表示数据库安全防线完全生效。

---

## 三、启用匿名登录（Anonymous Sign-ins）与防滥用

1. 在左侧菜单进入 **Authentication -> Sign In / Providers**（部分新版界面在 **Authentication -> Settings**）。
2. 找到 **Allow anonymous sign-ins** 开关，将其打开并点击 **Save**。
3. **防滥用保护（已内置 + 可选加固）**：
   - Supabase 默认对匿名登录启用基于 IP 的频率限制（默认 30 次/小时，可在 **Authentication -> Rate Limits** 中按需进一步收紧）。
   - 更关键的是：我们的数据库对全部 18 张表启用了严格 RLS，任何未通过专属高熵邀请口令绑定的匿名用户**看不到任何一行房间数据，也无法调用任何受保护 RPC**。
   - 如未来希望进一步防止机器人刷匿名账号，可在 **Authentication -> Bot and Abuse Protection** 接入免费的 Cloudflare Turnstile。

---

## 四、检查 Realtime 私有频道设置

1. 在左侧菜单进入 **Realtime -> Settings**（或 **Project Settings -> Realtime**）。
2. 建议关闭 **Allow public access**（强制仅允许通过 `realtime.messages` RLS 鉴权的已绑定成员接入 `room:<room_id>` 私有频道）。
3. `0001_schema_and_rls.sql` 已自动将 `public.rooms` 加入 `supabase_realtime` 发布集并配置好 `realtime.messages` 的 `SELECT`/`INSERT` 策略，无需手动操作。

---

## 五、获取公开 URL 与 Publishable Key 并配置本地 `.env.local`

1. 进入 **Project Settings -> Data API**，复制 **Project URL**（形如 `https://xxxxxx.supabase.co`）。
2. 进入 **Project Settings -> API Keys**：
   - 在 **Publishable and secret API keys** 标签页下复制 **Publishable key**（以 `sb_publishable_` 开头）。
   - （若仍看到 Legacy 标签页，也可兼容使用 `anon` key，但官方推荐使用新版 `sb_publishable_`；**绝对不要复制 `sb_secret_` 或 `service_role` key**。）
3. 在项目根目录 `C:\Users\蒋宇翔\Desktop\m\test` 复制 `.env.example` 为 `.env.local`（已加入 `.gitignore`）并填入：

```env
VITE_SUPABASE_URL=https://你的项目ID.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_你的公开Key
```

重启 `npm run dev` 后，应用将自动切换为 **Supabase 双人云端实时同步** 模式（在开发模式下若想临时切回隔离的本地 Mock 沙盒，访问 `http://127.0.0.1:5173/?mode=local` 即可）。

---

## 六、创建你们的专属小家并生成两条独立邀请链接

在 **SQL Editor** 中运行一次（仅需执行一次）：

```sql
SELECT * FROM public.admin_create_shared_home('我们的小家');
```

结果会返回唯一的一行：
- `room_id`：你们小家的唯一 ID（建议记在私人备忘录中，方便日后轮换口令或管理设备）。
- `cn_invite_token`：中国上海成员专属口令（以 `cn_` 开头）。
- `cl_invite_token`：智利圣地亚哥成员专属口令（以 `cl_` 开头）。

> 🔒 数据库只保存这两枚口令的 **SHA-256 摘要**，明文仅在此刻返回一次！请立即妥善私下保存，切勿截图上传公开渠道。

按以下格式拼出两人的专属入口链接（使用 `#invite=...` URL Fragment，口令不会发往静态托管服务器日志，绑定后浏览器地址栏会自动清除口令）：

- **中国成员专属链接**：`https://你的地址/#invite=<cn_invite_token>`
- **智利成员专属链接**：`https://你的地址/#invite=<cl_invite_token>`
- 本地双浏览器联调阶段同理：`http://127.0.0.1:5173/#invite=<cn_invite_token>` 与 `http://127.0.0.1:5173/#invite=<cl_invite_token>`。

---

## 七、日常运维：轮换邀请链接、撤销旧设备与数据备份

### 1. 如果某条邀请链接不慎泄露，重新生成（立即作废旧链接）

```sql
-- 将 'cn' 改为 'cl' 可轮换智利成员链接
SELECT public.admin_rotate_invite('填入你的room_id'::uuid, 'cn');
```

### 2. 查看已绑定设备并撤销某台丢失/不再使用的旧设备

```sql
-- 查看当前房间所有活跃设备
SELECT id, player_key, device_label, created_at, last_seen_at
FROM public.member_devices
WHERE room_id = '填入你的room_id'::uuid AND revoked_at IS NULL
ORDER BY last_seen_at DESC;

-- 撤销指定设备（立即失效，无法再读库或调用任何 RPC）
SELECT public.admin_revoke_device('填入要撤销的device_id'::uuid);
```

### 3. 备份你们的小家数据

随时可在 SQL Editor 运行以下语句导出当前完整 JSON 快照保存留念：

```sql
SELECT public._sh_build_snapshot('填入你的room_id'::uuid);
```

### 4. 常见连接故障排查

- **提示「Anonymous sign-ins are disabled」**：返回第三步打开 **Allow anonymous sign-ins**。
- **提示「邀请链接无效」**：检查是否漏复制了前缀 `cn_` / `cl_`，或确认是否已执行过 `admin_rotate_invite`。
- **双端都能进房间，但对方操作没有秒级刷新**：确认 **Realtime -> Settings** 正常开启且 `0001_schema_and_rls.sql` 第 7 节（`supabase_realtime` 与 `realtime.messages` 策略）已无报错执行。
- **Supabase Free 档 7 天无访问自动休眠**：如果两人碰巧连续一整周都没打开网页，Free 档项目可能自动暂停，在 Supabase Dashboard 点击 **Restore project** 1 分钟即可完整恢复，数据零丢失。
