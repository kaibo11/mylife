# mylife · 我的空间（Web 前端 + 增强代理）

「我的空间」个人家庭小工具的 Web 前端与增强代理层：**我的账本**（收支 + 资产与负债）、**我的笔记**，以及「我的物品」入口。

本仓库包含部署在软路由 `/opt/mylife/web/` 下的三个文件（mylife 主程序是 Go 二进制，未包含在此仓库）。

## 文件说明

| 文件 | 说明 |
| --- | --- |
| `proxy.py` | Python 反向代理（监听 8081）：自实现 `/api/balance`（资产/负债 CRUD）、`/api/note-folders`（笔记文件夹）、`/api/note-media`（笔记图片上传/读取）；`/items` 及物品接口转发给「我的物品」应用（8080）；其余转发给 mylife 后端（18082） |
| `app.js` | 单页前端（路由 `/`、`/ledger`、`/notes`、`/items`） |
| `style.css` | 样式 |

## 功能

### 我的账本（`/ledger`）
- 收支记录：按月份 / 类型 / 关键词查看，支出分类占比
- **资产与负债**（本仓库新增）：
  - 记录当前资产、负债：名称、金额、**来源**、备注
  - 汇总：总资产 / 总负债 / 净资产（= 总资产 − 总负债）
  - **按来源多选剔除**：来源标签（chips）点一下即剔除/恢复，可同时剔除多个来源
  - **单条剔除**：每条的复选框，取消勾选即不计入总计（`excluded` 持久化）
  - 合计随筛选 / 剔除实时重算

### 我的笔记（`/notes`）
- 文件夹整理、图片粘贴上传、自动保存

### 我的物品
- `/items` 由「我的物品」独立应用提供（见 `wupin-ui` 仓库）

## 接口（proxy.py 自实现部分）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/balance` | `{assets:[], liabilities:[]}` |
| POST | `/api/balance/{assets\|liabilities}` | 新增，body: `{name, amount, source, note, excluded}` |
| PUT | `/api/balance/{assets\|liabilities}/{id}` | 修改 |
| DELETE | `/api/balance/{assets\|liabilities}/{id}` | 删除 |
| GET/POST/PUT/DELETE | `/api/note-folders*` | 笔记文件夹 |
| POST | `/api/note-media` | 笔记图片上传 |
| GET | `/note-media/{name}` | 笔记图片读取 |

## 数据

- `../data/balance.json`：`{"assets":[...],"liabilities":[...]}`
  - 条目：`{id, name, amount, source, note, excluded, createdAt, updatedAt}`

## 运行

```bash
python3 proxy.py
```

环境约定：
- 监听 `0.0.0.0:8081`
- mylife 后端：`127.0.0.1:18082`（提供 `/api/data`、`/api/txns`、`/api/notes` 等）
- 「我的物品」应用：`127.0.0.1:8080`
- 数据目录：`../data/`（`balance.json`、`note-folders.json`、`note-media/`）
