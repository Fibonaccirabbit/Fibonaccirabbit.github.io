# 3D 首屏（机器人小镇）

代码在 `src/world/`（three.js 场景）和 `src/components/world/`（界面与卡片）。3D 部分懒加载，只有打开首页且浏览器支持时才下载。

## 加内容：只改 content/

- 新论文、项目照常写进 `content/` 和 `content/zh/`。没有指定位置的，自动出现在“更多论文”公告板。
- 想放进某栋建筑：在 `content/world.json` 对应 `places[].items` 里加 `"publication:<id>"` 或 `"project:<文件名>"`。
- 想加一栋建筑：在 `places` 末尾加一项（地块按顺序分配，插在中间会让后面的建筑挪位，也可用 `plot` 指定），`style` 可选 `observatory` `workshop` `garage` `office` `school` `pavilion` `board` `kiosk` `mailbox`。现有 9 处，另留 2 块空地；再多就要在 `src/world/buildings.ts` 的 `PLOTS` 里加地块。
- 不想出现在 3D 里的内容写进 `hide`，普通列表不受影响。
- 卡片文字全部来自 `content/`，`world.json` 只管分组、建筑名和首屏的方向一行。

## 素材

机器人、建筑、植物都由代码几何体生成，没有外部模型、贴图或声音。`public/media/world/*.webp` 是本场景的截图，用作加载占位和静态版。改了场景外观后重新生成：

    SITE_URL=http://127.0.0.1:5173 node scripts/make-world-poster.mjs

## 检查

    SITE_URL=http://127.0.0.1:4173 SHOTS=/某个目录 npm run test:world

需要本机装有 Chrome。网址后加 `?debug3d` 会暴露 `window.__world`，加 `?tier=0|1|2` 可固定画质。
