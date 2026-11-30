# 鹰眼实时评论墙

校园招聘代码考核实现。项目完整覆盖实时评论墙的登录、协作、持久化与权限要求，并补充账号注册、评论回复、删除和取消点赞等交互能力。

## 界面预览

### 登录与注册

![登录与注册界面](docs/screenshots/login.png)

### 实时评论墙

![实时评论墙界面](docs/screenshots/comment-wall.png)

## 已实现

- 快捷选择已有账号，或使用姓名密码登录
- 使用姓名和密码注册新账号；新账号自动加入快捷账号列表
- 点击当前账号可查看姓名、本人评论数量，或永久注销账号
- 左侧展示用户及实时在线状态
- 点击画布任意位置新增评论卡片
- 编辑、拖动和删除自己的卡片
- 点赞或取消点赞任意卡片，并查看点赞人列表
- 回复主评论或回复列表中的任意内容；有回复时可按实际数量展开或收起讨论
- 服务端校验卡片归属和点赞权限
- 新增、编辑、拖动、点赞与在线状态实时同步
- 拖动过程节流同步，松开卡片后持久化最终位置
- SQLite 持久化评论、位置与点赞数据
- 按 Figma 原型实现点阵画布、彩色便签、侧栏和底部工具栏

## 技术栈

- React + TypeScript + Vite
- Express + Socket.IO
- Node.js 内置 SQLite

## 环境要求

- Node.js 22.5 或更高版本（推荐 Node.js 24）
- npm 10 或更高版本；也可以使用 pnpm 11+

## 本地运行

```powershell
pnpm install
pnpm run dev
```

如果没有安装 pnpm，可以直接使用 npm：

```powershell
npm install
npm run dev
```

浏览器访问 `http://localhost:5173`。

可以打开两个不同浏览器或一个普通窗口加一个无痕窗口，选择不同身份，演示实时同步。

## 生产构建

```powershell
pnpm install
pnpm run build
pnpm start
```

使用 npm 的等价命令：

```powershell
npm install
npm run build
npm start
```

浏览器访问 `http://localhost:3001`。数据库会自动创建在 `data/comment-wall.db`。

## 可选部署方式：Docker

Docker 不是运行本项目的必要条件。已经安装并启动 Docker Desktop 的环境，可以使用以下方式一键部署：

```powershell
docker compose up --build -d
```

浏览器访问 `http://localhost:3001`。评论、账号和互动数据保存在 Docker 命名卷 `comment-wall-data` 中，重启容器不会丢失。

停止服务：

```powershell
docker compose down
```

如需同时删除持久化数据，可执行 `docker compose down -v`。

## 操作说明

1. 在进入页选择已有账号，或使用姓名密码登录、注册新账号。预置账号初始密码为 `123456`。
2. 点击“新增评论”后，先拖动新卡片选择位置，再填写并发布评论；也可以直接点击画布空白位置创建。
3. 直接点击卡片内的心形点赞或取消，点击“回复”填写回复。
4. “拖动卡片”模式下，只能拖动自己的卡片改变位置。
5. “选择”模式下可以点赞、回复，并通过本人卡片右上角按钮编辑或删除。

## 权限说明

权限由服务端校验，不能通过修改前端状态绕过：用户只能编辑、移动和删除自己的卡片；点赞状态可再次点击取消。

账号、密码哈希、评论和互动数据均持久化保存；登录会话在服务重启后需要重新建立。密码使用随机盐和 scrypt 哈希保存，不存储明文。
