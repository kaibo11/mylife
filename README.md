# mylife · 我的空间（统一后端 + Web 前端）

「我的空间」家庭小工具：**我的账本**（收支 + 资产与负债）、**我的笔记**、**我的物品**（独立页面，同进程提供）。

后端是一个 Python 进程（`server.py`，监听 8081），把原先分散的三个服务合并了：

- mylife 主服务（Go 二进制，原 18082）：账本 txns、笔记 notes、`/api/data`、`/api/health`
- wupin 我的物品（Python，原 8080）：items.db（SQLite）、树 / 物品 / 照片 / CSV 导出
- proxy.py 增强层：资产与负债 `/api/balance`、笔记文件夹 `/api/note-folders`、笔记图片 `/api/note-media`

## 文件说明

| 文件 | 说明 |
| --- | --- |
| `server.py` | 统一后端（Python 标准库，单文件，监听 8081） |
| `app.js` | 我的空间 SPA 前端（路由 `/`、`/ledger`、`/notes`、`/items`） |
| `style.css` | 样式 |
| `index.html` | 我的空间页面骨架（SPA fallback） |

## 功能

### 我的账本（`/ledger`）
- 收支记录：按月份 / 类型 / 关键词查看，支出分类占比
- **资产与负债**：名称、金额、**来源**、备注；汇总 总资产 / 总负债 / 净资产
  - 按来源多选剔除（chips，点一下即剔除/恢复）
  - 单条剔除（复选框，`excluded` 持久化）
  - 合计随筛选 / 剔除实时重算

### 我的笔记（`/notes`）
- 文件夹整理、图片粘贴上传、自动保存

### 我的物品（`/items`）
- 住所 → 区域 → 储物箱 → 物品；页面由 `/root/wupin/index.html` 提供（见 `wupin-ui` 仓库）
- 物品接口经 Cloudflare 隧道访问时需要 Basic Auth（`/root/wupin/auth.conf`），局域网直连免登录

## 接口

### 我的空间（账本 / 笔记）
| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/data` | `{items, txns, notes}` |
| POST | `/api/txns` | 新增收支（amount 必须 > 0） |
| PUT/DELETE | `/api/txns/{id}` | 修改 / 删除 |
| POST | `/api/notes` | 新增笔记（默认标题「无标题笔记」） |
| PUT/DELETE | `/api/notes/{id}` | 修改 / 删除（删除时同步清理文件夹归属） |
| GET | `/api/health` | `{"app":"mylife","ok":true}` |

### 资产与负债
| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/balance` | `{assets:[], liabilities:[]}` |
| POST | `/api/balance/{assets\|liabilities}` | 新增，body `{name, amount, source, note, excluded}` |
| PUT/DELETE | `/api/balance/{assets\|liabilities}/{id}` | 修改 / 删除 |

### 笔记文件夹 / 图片
| 方法 | 路径 |
| --- | --- |
| GET/POST | `/api/note-folders` |
| PUT/DELETE | `/api/note-folders/{id}` |
| PUT | `/api/note-folders/note/{noteId}` |
| POST | `/api/note-media`（上传，返回 `/note-media/xxx`） |
| GET | `/note-media/{name}` |

### 我的物品（原 wupin 接口）
| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/tree`、`/api/stats`、`/api/export.csv` | 树 / 统计 / CSV |
| GET | `/api/items?q=&box_id=&area_id=&residence_id=` | 物品列表 |
| POST | `/api/items`、`/api/items/{id}/delta` | 新增 / 数量增减 |
| PUT/DELETE | `/api/items/{id}` | 修改 / 删除（连带清理照片） |
| POST | `/api/nodes` | 新增节点 `{type: residence\|area\|box, name, parent_id}` |
| PUT/DELETE | `/api/nodes/{residence\|area\|box}/{id}` | 改名 / 删除（级联） |
| GET | `/api/photo/{name}` | 物品照片 |

## 目录约定（部署机）

| 路径 | 内容 |
| --- | --- |
| `/opt/mylife/web/` | 本仓库文件 |
| `/opt/mylife/data/db.json` | 账本 txns + 笔记 notes + items |
| `/opt/mylife/data/balance.json` | 资产与负债 |
| `/opt/mylife/data/note-folders.json` | 笔记文件夹 |
| `/opt/mylife/data/note-media/` | 笔记图片 |
| `/root/wupin/items.db` | 我的物品 SQLite（软链到数据盘） |
| `/root/wupin/uploads/` | 物品照片 |
| `/root/wupin/auth.conf` | 我的物品接口 Basic Auth（经 Cloudflare 隧道时要求） |
| `/root/wupin/index.html` | 我的物品页面（由 wupin-ui 仓库 build 得到） |

## 运行

```bash
python3 server.py        # 监听 0.0.0.0:8081
```

环境变量（可选）：`MYLIFE_BIND`、`MYLIFE_PORT`、`WUPIN_DIR`（默认 `/root/wupin`）。
依赖：Python 3 标准库（无第三方包）。
