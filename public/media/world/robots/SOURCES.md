# 机器人模型来源

机器人均由原作者设计，本站只用于展示。模型由 `scripts/robots/convert.py` 从公开的 MJCF/URDF 转换：合并每个连杆的外观网格、去掉看不见的零件、减面、压缩。关节位置、转轴和限位保持原样。

| 文件 | 机器人 | 来源（版本） | 许可 | 另外的改动 |
|---|---|---|---|---|
| `rp1.*` | RP1，RoboParty | https://github.com/Roboparty/rp1_description （93cf6cd） | **未确认**：仓库没有许可证文件，上层仓库 roboparty_description 为 GPL-3.0。上线前需向 RoboParty 确认 | 去掉胸口标志，手指固定为自然姿态 |
| `duck.*` | Open Duck Mini v2，Antoine Pirrone 等 | https://github.com/apirrone/Open_Duck_Mini （b23317a） | Apache-2.0 | 无 |
| `go2.*` | Go2，Unitree | https://github.com/google-deepmind/mujoco_menagerie/tree/main/unitree_go2 （0b8773a） | BSD-3-Clause | 机身字样涂成机身色 |
| `stretch.*` | Stretch 3，Hello Robot | https://github.com/google-deepmind/mujoco_menagerie/tree/main/hello_robot_stretch_3 （0b8773a） | Apache-2.0 | 去掉手臂字样和传感器坐标标记 |
| `so101.*` | SO-101，The Robot Studio | https://github.com/google-deepmind/mujoco_menagerie/tree/main/robotstudio_so101 （0b8773a） | Apache-2.0 | 重新上色；场景里放大约 1.6 倍 |

`*.lite.glb` 是同一模型的轻量版，由 `scripts/robots/lite.sh` 从对应的 `.glb` 再减面得到，来源和许可与上表相同。

许可证原文在 `licenses/`。
