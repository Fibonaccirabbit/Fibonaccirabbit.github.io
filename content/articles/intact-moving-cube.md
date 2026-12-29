---
slug: intact-moving-cube
title: Why did INTACT keep reaching for the old spot?
summary: We moved a cube six centimeters left in one replay and six centimeters right in another. Even with a fresh camera frame every 50 ms, the median gap between the two gripper positions was just 0.73 mm after 350 ms. Which part of the scene was guiding the reach?
date: '2026-12-29'
category: robotics
tags:
  - JEPA
  - Robot manipulation
  - Spatial representations
draft: false
---

Pause a reach just after the arm starts moving, before the fingers touch the red cube. Save the simulator state and replay it three times. Move the cube six centimeters left in the first run, leave it alone in the second, and move it six centimeters right in the third. The arm has to deliver the cube to the same spot in the air each time.

Watch the purple fingers. The cubes have moved apart. The hands are still coming down in almost exactly the same place.

<video controls playsinline preload="metadata" style="aspect-ratio:1440/920" poster="/media/intact-moving-cube/reach-en.jpg" aria-label="Three replays of one simulated reach. Only the center run, where the cube stays put, reaches the goal.">
  <source src="/media/intact-moving-cube/reach-en.mp4" type="video/mp4">
  <a href="/media/intact-moving-cube/reach-en.mp4">Play the three synchronized replays</a>
</video>

*Simulated episode 7648, training seed 0. All three runs replan at every step starting at the end of step 3. The lower right shows the lateral gap between the grippers in the two outer replays. In this example the gap is 0.34 mm at 350 ms. The middle run freezes on success.*

Our first suspicion was that the robot needed more time to replan. So we paused the simulator during inference, gave the policy the latest frame, and executed only the first command of the new plan. After 50 ms of simulated time, we did it again.

**At the instant of the shift, the two cube positions were 120 mm apart. After 350 ms, the median lateral gap between grippers across 87 paired replays was just 0.73 mm.**

## What task did we give the robot?

We used the [public INTACT release](https://github.com/zju3dv/INTACT-JEPA/tree/69f8a2e96c00417a1df1b321e736d2e2634ebe30) with the Cube E1 checkpoints in Direct mode. All the results here come from tabletop simulation in [OGBench](https://github.com/seohongpark/ogbench). We displaced the cube once. The simulator handled subsequent motion and contact. We have not verified the control interface used in the separate [INTACT-Zero hardware demonstrations](https://roboparty.github.io/INTACT-Zero/).

INTACT gets the current camera image, a goal image, and the previous five commands. Here is the actual goal image shared by all three replays. It comes from the recorded demonstration, 25 steps after the start of the task window.

<figure style="margin:0 0 22px;text-align:center"><img src="/media/intact-moving-cube/destination.png" width="224" height="224" loading="lazy" alt="Goal image for episode 7648. The purple gripper holds the red cube at the intended delivery position."><figcaption><em>The live camera tells the policy where the cube is. This picture specifies where it should end up.</em></figcaption></figure>

[INTACT’s action network](https://github.com/zju3dv/INTACT-JEPA/blob/69f8a2e96c00417a1df1b321e736d2e2634ebe30/docs/METHOD.md) uses the difference between the two image embeddings. It proposes the first block of actions, then the world model predicts the next state to help produce later blocks. The order matters. When we execute just the first command, that command has already been chosen before the current rollout begins. Replanning more often puts the policy’s immediate response to a new image to the test.

## Would looking more often help?

We screened 300 task windows. At 29 starts the arm had begun moving, had yet to touch the cube, and left room for the displacement under all three checkpoints. We replayed each start with each checkpoint, testing both directions at every nonzero distance. Delivery counted if the cube center came within 4 cm of the original 3D goal at least once within 50 total steps.

| When the policy gets a new image | No shift | 3 cm | 6 cm |
|---|---:|---:|---:|
| Every 25 steps, original schedule | 87/87 | 35/174 | 0/174 |
| Every 5 steps | 87/87 | 35/174 | 0/174 |
| Immediately after the shift and every step thereafter | 87/87 | 37/174 | 0/174 |

Could the hand have been too low to recover? We handed the same states to the OGBench controller with access to simulator coordinates. It completed all 174 six-centimeter trials in the time left. This establishes physical feasibility. The controller had access to precise positions that the visual policy lacked.

![Median lateral separation across 87 paired replays. At 350 ms the state controller reaches 122.30 mm and INTACT replanning every step reaches 0.73 mm.](/media/intact-moving-cube/gap-en.png)

Collisions could also move the fingers. In 56 pairs, neither arm had touched the cube by the end of step 10. The median gap in this subset was **0.75 mm**. The two reaches were already nearly identical before contact.

## Is the hand aiming for the cube or for the hand in the picture?

In a successful demonstration, a hand picking up a cube on the left also appears on the left. The two cues travel together. We separated them.

We paused execution and replaced the final delivery photo with an intermediate reference showing a possible pose five steps ahead. Replaying a leftward and a rightward reach at each of two cube positions produced four real simulator images. Pairing each with two current views gave eight inputs. We asked one question of each input. **Do the first five lateral commands add up to a move left or right?**

Try moving the cube in the current view to the right. Reset the scene, then move only the hand in the reference image.

<iframe src="/media/intact-moving-cube/compare.html?lang=en" title="Change the current cube, goal cube and goal hand independently to inspect eight measured action outputs" sandbox="allow-scripts" loading="lazy" style="display:block;width:100%;height:clamp(365px,calc(50vw + 207px),470px);border:0;border-radius:6px;margin:0 0 10px"></iframe>

*[Open the interactive comparison](/media/intact-moving-cube/compare.html?lang=en). These are eight recorded model outputs for the episode in the video. Watch when the direction changes, even as the number varies.*

We kept comparisons where the other positions matched exactly. That left 80 groups from 28 starts. Within each group, there were four ways to hold two factors fixed and change the third.

| Only change this cue | Direction flips |
|---|---:|
| Cube in the current image | 0/320 |
| Cube in the reference image | 0/320 |
| Gripper pose in the reference image | 320/320 |

It is tempting to conclude that the model just copied the hand. But if we show it a picture in which the hand is on the right, moving right is a reasonable response. Some of our references deliberately put the hand and cube on opposite sides. The 320 comparisons per cue reuse the same scenes and measure sensitivity of the commands. They are not independent grasp attempts.

The more revealing test came when we put the original delivery photo back. In 80 of the 87 pairs, the first block of commands pointed the same way for both displacements. In the other seven, both pointed away from the displaced cube. **Show the policy where to put the hand next and it follows. Show it only the final delivery pose and it struggles to work out where to pick up the cube first.**

## Is the cube’s position still in the visual features?

We froze the model. On 144 separate groups of simulated scenes, we trained linear readouts to estimate the signed horizontal distance from gripper to cube. We then tested them on the 174 images taken just after the six-centimeter shifts. All three readouts also received the gripper coordinates.

| Image input | Side correct | Mean abs. error |
|---|---:|---:|
| Global embedding | 101/174 | 122.66 mm |
| Local features | 174/174 | 8.24 mm |
| Local RGB | 174/174 | 7.27 mm |

The last two readouts also used camera calibration and the table plane to sample a 7 × 7 grid around the gripper. We used each estimate once to adjust the next five lateral commands, then resumed the original plan. With local features, the robot delivered the cube 150 times. With local RGB, it did so 158 times.

So the local visual features retain useful position cues. Did the model learn the hand–object relationship on its own? We supplied the coordinates, calibration, and supervision, and the same sampling procedure worked well on raw pixels. The test leaves that question open.

## Does the result hold across 100 new starts?

We took the first 100 eligible episodes in a predetermined order from a separate [single-cube Play dataset](https://rail.eecs.berkeley.edu/datasets/ogbench/). Each start produced five runs. The cube either stayed put or moved 6 cm left, right, forward, or back. In this test the policy saw the actual scene at the end of step 3, executed five commands, and replanned at steps 8 and 33 if needed. These starts were new to this evaluation. We cannot verify overlap with the original model’s training data.

Across three checkpoints, Direct completed **295/300** unshifted trials and **2/1,200** shifted trials. Those 1,200 runs share 100 starting episodes.

Pairing runs within each episode makes the contrast particularly clear. We looked back at the 98 episodes in which all three checkpoints succeeded with the cube in place. Those yielded 294/294 successes without a shift and 0/1,176 with a shift. The analysis below keeps all 100 episodes.

We then gave every scene the same five options. For five steps after the shift, continue the original plan or bias those commands in one of four directions. The same Direct policy took over afterward. We ran all five options in simulation for each shifted trial.

- **873 trials** had at least one successful option.
- **870 succeeded** if we selected the option matching the known displacement. This diagnostic used simulator truth.
- **146 succeeded** when we let the world model imagine five plans and picked the one whose predicted final embedding was closest to the goal.

That last comparison is an extra test we built. Native Direct issues actions without this five-way search. For the selection step alone, we supplied the image from the opposite shift, then executed the chosen option in the actual scene. The result was **148 successes**. The correct image gave no measurable advantage here. The scorer also managed only 137/300 on unshifted trials, so its difficulties extend to static scenes.

<details style="margin:0 0 24px"><summary style="cursor:pointer;font-weight:600">How much would a real final frame change the ranking?</summary>
<p style="margin:12px 0">On the same 1,200 shifted trials, we executed all 25 commands of each candidate without replanning. At least one plan succeeded in 563 trials. Picking by predicted final embeddings led to 119 successes. Applying the same distance formula to the actual final images after execution selected a successful plan 376 times.</p>
<p>The swap rescued 274 trials and lost 17, a net gain of 257. The actual last frame is available only in hindsight. This diagnostic commits to a full sequence and has a different time budget from the five-step handoff above.</p>
</details>

## What did the experiment establish?

We began by asking whether the arm could react faster. The question I would ask now is more specific. **When the goal picture stays the same but the scene demands a different first move, what makes the policy change its mind?**

The authors [report training on successful expert trajectories](https://arxiv.org/pdf/2607.26056v2#page=8) with no explicit recovery demonstrations. When hands and objects usually move together, arm pose can be a useful shortcut. Our results leave open whether the policy memorized trajectories or where it lost useful spatial information. What we can say is that these checkpoints received the updated image and changed their reach far too little to follow the displaced cube.

[Download the measurements and recount script](/media/intact-moving-cube/measurements.zip) · [Inspect Direct’s action-generation order](https://github.com/zju3dv/INTACT-JEPA/blob/69f8a2e96c00417a1df1b321e736d2e2634ebe30/jepa.py#L255-L276)

*Five CSVs, a field guide, and a Python standard-library script reproduce the counts and errors above. Model weights are excluded.*
