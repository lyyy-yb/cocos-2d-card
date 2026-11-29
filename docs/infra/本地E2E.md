# 本地真实服务端 E2E（开发日常用）

> 目的：客户端对着**本地真实 game-server**（连本地 MySQL）做全流程验证——比刷公网快、比 Fake Gateway 真实。
> 模拟器验证技巧汇总见文末。

## 1. 启动本地服务端

```bash
cd E:/youxiworkspace/<你的工作树>/serve
mvn -q -pl game-server -am package -DskipTests
java -jar game-server/target/game-server.jar \
  --spring.profiles.active=db --server.port=8080 \
  "--game.config-dir=E:/youxiworkspace/game-1b/shared-config" \
  --spring.datasource.username=root --spring.datasource.password= \
  "--spring.datasource.url=jdbc:mysql://127.0.0.1:3306/sanguo_e2e?useUnicode=true&characterEncoding=UTF-8&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false"
```

- 本机 MySQL：`C:/tools/mysql/current/bin/mysql.exe`，**root 空密码**；
- **用独立库 `sanguo_e2e`**——不要用 `sanguo`（那是 agent 们的测试库，并行开发会把迁移推到不同版本，版本闸门 SqlVersionChecker 会拒绝启动，实测撞过）；
- Flyway 首启自动建表到当前版本（现在 V17，波 2 到 V19）。

## 2. 防沉迷（合规链路，会拦测试）

`const.json` 的 `compliance.daily_minutes_adult=60`——测试账号累计在线 60 分钟后登录被拒（"当日在线已达 N 分钟"）。
开发期绕过（**只改本地工作树副本，不入库**）：

```bash
python -c "…把 const.json 的 60 改 600…"
C:/tools/mysql/current/bin/mysql.exe -h127.0.0.1 -uroot sanguo_e2e -e "UPDATE player_playtime SET online_seconds=0;"
```

改完**重启本地服务端**（config 启动时读一次）。

## 3. 模拟器连接

| 方式 | 说明 |
|---|---|
| `10.0.2.2:8080` | AVD 标准宿主回环映射——**推荐**（实测通） |
| `adb reverse tcp:8080 tcp:8080` + `127.0.0.1` | 反而不通（实测） |

`app/assets/resources/config/client.json`（sync-config 生成后手改 serverUrl/wsUrl）：

```json
{ "serverUrl": "http://10.0.2.2:8080", "wsUrl": "ws://10.0.2.2:8080/ws", "hotupdateUrl": "http://10.0.2.2:8090/" }
```

然后 `node tools/build-android.cjs` → gradle assembleDebug → `adb install -r`。
**出包前必查**：`app/assets/resources/config/` 里有没有 7 张表（sync-config 生成物不入库——新 worktree 忘跑就报"Bundle resources doesn't contain config/…"）。

## 4. guest 账号与防沉迷相关坑

- 模拟器 guest 账号存在 `jsb.sqlite`（`run-as com.sg.sanguo databases/jsb.sqlite`，data 表 key/value）；
- **每次冷启 guest 登录可能新建账号**（device 去重未做，转 MiniMax）——换包重装后"战力/钱包变了"多半是换号了；
- 在线时长拦截报错示例：`玩家当日在线已达 670 分钟，上限 60 分钟`。

## 5. 模拟器操作技巧

### 坐标换算（FIXED_WIDTH 750×1334 → 1080×2400）

```
scale = 1080/750 = 1.44；上下黑边各 (2400−1334×1.44)/2 ≈ 240px
屏幕 x = 540 + 设计x × 1.44
屏幕 y = 240 + (667 − 设计y) × 1.44      ← y 是"设计中心到目标的差"，注意方向
```

例：设计点 (−250, −140) → 屏幕 (180, 941)。**点不动/点错位先按此重算**——多次"按钮没反应"全是坐标偏差。

### 常用

```bash
adb shell input tap X Y              # 点击
adb exec-out screencap -p > 1.png    # 截图（git-bash /tmp 与 Windows Python 路径不一致，存 Windows 路径）
adb logcat -d | grep Cocos           # JS console（[ERROR]/[WARN]/[DEBUG] JS: 前缀）
adb shell run-as com.sg.sanguo sqlite3 databases/jsb.sqlite "SELECT * FROM data;"   # localStorage
```

## 6. 出包前置检查清单

1. `node tools/sync-config.cjs`（config 表生成物，新 worktree 必跑）；
2. `client.json` 指向正确环境；
3. `npx vitest run` 绿；
4. 构建 exit 36（Cocos）/ 0（gradle）——exit 34 = 构建失败，先看日志再装。
