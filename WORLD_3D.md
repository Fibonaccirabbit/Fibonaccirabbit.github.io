# 3D 首屏（机器人实验室）

代码在 `src/world/`（three.js 场景）和 `src/components/world/`（界面与卡片）。3D 部分懒加载，只有打开首页且浏览器支持时才下载。

## 加内容：只改 content/

- 新论文、项目照常写进 `content/` 和 `content/zh/`。没有指定位置的，自动出现在“更多论文”海报墙。
- 想放进某个工位：在 `content/world.json` 对应 `places[].items` 里加 `"publication:<id>"` 或 `"project:<文件名>"`。
- 想加一个工位：在 `places` 末尾加一项（地块按顺序分配，插在中间会让后面的工位挪位，也可用 `plot` 指定），`style` 可选 `wallscreen` `optics` `racks` `desk` `whiteboard` `cabinet` `posters` `totem` `counter`。现有 9 处，另留 2 块空地；再多就要在 `src/world/stations.ts` 的 `PLOTS` 里加地块。
- 不想出现在 3D 里的内容写进 `hide`，普通列表不受影响。
- 卡片文字全部来自 `content/`，`world.json` 只管分组、工位名和首屏的方向一行。

- 论文配图要在墙上显示，加完图后运行一次 `node scripts/make-world-figures.mjs`，生成缩小版。没有运行也能用，只是会加载原图。

## 素材

五台机器人是开源模型，来源、版本、许可和改动见 `public/media/world/robots/SOURCES.md`。实验室里的其他东西由代码生成，没有外部贴图或声音。

- **RP1 的许可还没确认**，`rp1.glb` 和 `rp1.json` 被 `.gitignore` 排除，只在本机。没有这两个文件时首页会退回静态版。确认许可后再提交。
- 重新转换模型：`python scripts/robots/convert.py <robot.xml> <输出路径> --faces N`，需要 `mujoco`、`trimesh`、`pymeshlab`。
- 所有机器人按真实尺寸同比例显示，只有 SO-101 放大约 1.6 倍，方便拖方块。

`public/media/world/*.webp` 是场景截图，用作加载占位和静态版。改了外观后，先构建并启动预览，再重新生成（开发服务器会带出草稿文章）：

    SITE_URL=http://127.0.0.1:4173 node scripts/make-world-poster.mjs

## 配色

网站默认浅色，首屏颜色取自 `src/styles/globals.css` 的变量。深色主题下实验室自动切到夜间灯光（`engine.ts` 的 `updateNight`）；开机器人视角时顶栏一起变深。

## 检查

    SITE_URL=http://127.0.0.1:4173 SHOTS=/某个目录 npm run test:world

需要本机装有 Chrome。网址后加 `?debug3d` 会暴露 `window.__world`，加 `?tier=0|1|2` 可固定画质。
