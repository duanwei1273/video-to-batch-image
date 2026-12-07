# H3 首尾帧视频提示词

Use H3 FL2VA for every shot in a new 复刻 production file. Picture 1 is the top-left panel and Picture 2 is the bottom-right panel. Use the top-right and bottom-left panels as the successive motion beats. The two reference pictures belong to the same `[Shot 1]`, regardless of the shot's number in the production file.

## Format

Use these four paragraphs in this exact order, one line per paragraph and one empty line between them. Keep the exact alignment sentence, field names, and punctuation. The per-shot prompt uses the standalone H3 length for its last-frame timestamp. From the shot duration, take the first `17k + 5` frame count that is at least 124 and covers the shot at 24 fps, then divide by 24 and write two decimals. Use `planReplicaVideoTiming` and `h3DurationForFrames` in the bundled [`scripts/contract.mjs`](../scripts/contract.mjs). A 2.933-second shot uses `5.17`, and an eight-second shot uses `8.00`. For v4 the app recomposes the final prompt using the generation group and source-speed cut and speech times, then trims unused tail footage.

```text
How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the 8.00-second mark of the target video.

integrated_multimodal_description: [Shot 1] Cinematic live action begins with a medium-wide view of a cyclist holding a closed black umbrella beside a silver bicycle, as framed in Picture 1. The camera pulls out with small amplitude at slow speed as she moves one hand up the umbrella shaft and presses the runner until the canopy opens. Water sheets from the fabric as she steps beneath it and angles the handle over her shoulder. She settles into the final stance and framing in Picture 2, with the bicycle still in its original position.

overall_soundscape: Rain taps against the pavement. The umbrella runner clicks, the canopy snaps open, and water drips from the bicycle frame.

non_diegetic_music: N/A
```

## Writing the motion and sound

- Open with the style and initial composition visible in Picture 1. Describe observable changes to posture, gaze, hands, key props, lighting or camera framing in the order of the panels. Land on the final pose, prop state, and framing visible in Picture 2. Retain identities, clothing, fixed landmarks, and physical relationships. Use a subtle visual change for a largely still shot.
- Use one continuous shot with no internal cut or cut timestamp. Express camera moves naturally in English. Add amplitude and speed when they clarify the motion. A push or pull moves the camera, a zoom changes focal length, a pan pivots, and a truck moves sideways.
- Put diegetic sounds that need timing next to the action when useful. Use one to four English sentences in `overall_soundscape` for environmental and object sounds, such as wind, footsteps or mechanical noise. Use `N/A` in this field only if the user explicitly requests silence. Always use `non_diegetic_music: N/A` in 复刻.
- Keep original speech and narration in the structured dialogue records. The app inserts the exact spoken words, speaker IDs, on-screen or off-screen delivery, and timing when queuing video. Use looks and gestures to describe visual performance. Preserve signs or labels in English double quotes and leave out burned-in captions.
- Make a final check that each transition could be performed in one shot, and that its final visible state matches the bottom-right panel. Save the four paragraphs in the shot's `videoPrompt`, with the blank lines encoded as `\n\n` in JSON.
