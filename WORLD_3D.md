# 3D 首屏（机器人实验室）

代码在 `src/world/`（three.js 场景）和 `src/components/world/`（界面与卡片）。3D 部分懒加载，只有打开首页且浏览器支持时才下载。

## 加内容：只改 content/

- 新论文、项目照常写进 `content/` 和 `content/zh/`。没有指定位置的，论文自动挂到墙上，项目自动进“项目”机柜。墙上有 6 个画框，论文更多时有配图的优先，卡片里始终是全部。
- 想放进某个工位：在 `content/world.json` 对应 `places[].items` 里加 `"publication:<id>"` 或 `"project:<文件名>"`。
- 想加一个工位：在 `places` 末尾加一项（地块按顺序分配，插在中间会让后面的工位挪位，也可用 `plot` 指定），`style` 可选 `wallscreen` `optics` `racks` `desk` `whiteboard` `cabinet` `posters` `gallery` `totem` `counter`。现有 7 处，另有空地；再多就要在 `src/world/stations.ts` 的 `PLOTS` 里加地块。
- 不想出现在 3D 里的内容写进 `hide`，普通列表不受影响。
- 卡片文字全部来自 `content/`，`world.json` 只管分组、工位名和首屏的方向一行。

- 论文配图要在墙上显示，加完图后运行一次 `node scripts/make-world-figures.mjs`，生成缩小版。没有运行也能用，只是会加载原图。

## 素材

五台机器人是开源模型，来源、版本、许可和改动见 `public/media/world/robots/SOURCES.md`。实验室里的其他东西由代码生成，没有外部贴图或声音。读数用的点阵字体 Doto 按 OFL 1.1 使用，许可证在 `src/assets/fonts/`。

- 缺少任何一台机器人的模型文件时，首页会自动退回静态版。
- 重新转换模型：`python scripts/robots/convert.py <robot.xml> <输出路径> --faces N`，需要 `mujoco`、`trimesh`、`pymeshlab`。
- 所有机器人按真实尺寸同比例显示，只有 SO-101 放大约 1.6 倍，方便拖方块。

`public/media/world/*.webp` 是场景截图，用作加载占位和静态版。改了外观后，先构建并启动预览，再重新生成（开发服务器会带出草稿文章）：

    SITE_URL=http://127.0.0.1:4173 node scripts/make-world-poster.mjs

## 机器人在做什么

机器人的活动和论文无关，写在 `src/world/engine.ts` 的 `autonomous`：射门、跳舞、上下平台、看机械臂叠塔，轮流来。球的物理在 `ball.ts`。

机器狗的腿同样用公式直接算（`robots/go2.ts` 的 `Leg`）。所有机器人的速度和落脚点都连续变化；互相让路由 `engine.ts` 的 `stepAside` 给出一个速度，再交给步态去走，不要直接改 `pos`，否则脚会打滑或突跳。改了动作后跑 `test:world` 里的 “robots move smoothly”。

机械臂的关节角由几何公式直接算出（`robots/so101.ts`），同一个目标只有一组角度，不会来回跳；角度始终在真机限位内，够不着时夹爪平滑倾斜。路线由 `arm.ts` 的 `hop` 规划，会抬高越过方块和塔。改了方块大小或底座高度后，跑一次 `test:world` 里的 “the arm moves smoothly” 确认没有跳动和穿模。

## 机器人视角

做法来自 Agent OS 的数字孪生：近黑底，环境画成点，机器人是灰色实体，橙色 `SIGNAL` 只表示还没发生的事。动作开始前，机器人的副本先把同一段动作跑一遍（`vision.ts` 的 `Rollout` 和 `ArmGhost`），留下残影和落脚点，真身再跟上。点阵写在 `kit.ts` 的着色器里，不占下载体积。

## 配色

网站默认浅色，首屏颜色取自 `src/styles/globals.css` 的变量。深色主题下实验室自动切到夜间灯光（`engine.ts` 的 `updateNight`）；开机器人视角时顶栏一起变深。

## 检查

    SITE_URL=http://127.0.0.1:4173 SHOTS=/某个目录 npm run test:world

需要本机装有 Chrome。网址后加 `?debug3d` 会暴露 `window.__world`，加 `?tier=0|1|2` 可固定画质。

## 性能

- **两级模型**：先加载 `robots/<名字>.lite.glb`，某台机器人在屏幕上高过约 210 像素时才下载精细版 `<名字>.glb`。重新转换模型后要再跑一次 `scripts/robots/lite.sh`。
- **机器人视角**：波纹铺满后换成不算光照的材质（`kit.ts` 的 `flatTwin`），影子暂停；头部小窗每 3 帧刷新一次。
- **夜间射灯**：白天完全移出场景。灯只要在场景里，亮不亮开销都一样。
- **清晰度**：`engine.ts` 的 `TIERS` 按总像素封顶。目标是 60 帧：晚到的帧超过约 7% 时，先分两步降清晰度，再降一档画质；流畅 12 秒后逐步恢复，恢复后又变卡就不再升。
