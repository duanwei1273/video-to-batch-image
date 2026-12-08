# video-to-batch-image

供具备图像理解和本地工具执行能力的 AI 使用。它把本地视频整理为 AI Perfect「复刻」可导入的 v4 `.aiperfect-batch.json`，含四宫格提示词、分镜顺序、人物与场景设定、对白时间和 H3 首尾帧提示词。

## 怎么给其他 AI 用

- **支持 Agent Skills 的工具**：将 `video-to-batch-image` 整个目录放到工具的技能目录。例如，在 Codex 项目中放到 `.agents/skills/video-to-batch-image`，然后用 `$video-to-batch-image` 调用。
- **其他 AI**：把整个目录交给它，在本地工作区打开，并发送「读取 `video-to-batch-image/SKILL.md`，按里面的流程处理我提供的视频，交付可导入 AI Perfect 复刻的制作文件。」
- **从 GitHub 获取**：打开仓库后选择 **Code → Download ZIP**，也可以直接分享[下载链接](https://github.com/duanwei1273/video-to-batch-image/archive/refs/heads/main.zip)。

## 制作前先选音轨模式

技能先确认这次使用**保留原声**还是**重新配音**。原声模式导入复刻后绑定对应原片。配音模式同时确认目标语种，导入后可合成或导入新配音。模式确认后才开始处理视频。

## 运行条件

- 将本地视频交给 AI。可以另提供匹配的 UTF-8 SRT。
- 抽帧使用 **Python 3.11+**、**FFmpeg** 和 **ffprobe**。制作文件校验使用 **Node.js 20+**，无需 `npm install`。
- 可选本地转录使用已经安装的 **whisper.cpp** 和多语言模型。设置 `AI_PERFECT_WHISPER_MODEL` 为模型文件路径。如果 `whisper-cli` 不在 PATH，再设置 `AI_PERFECT_WHISPER_CLI` 为可执行文件路径。可以用原片音频和字幕人工复核，证据不足时标记对白待确认。
- 包内提供说明、脚本、独立校验器和示例。视觉理解与文案编写由接收方 AI 完成。最终的生图、视频生成和导出在支持 v4 的 AI Perfect「复刻」中操作。

在解压目录自检示例：

```sh
node video-to-batch-image/scripts/validate.mjs video-to-batch-image/assets/example.aiperfect-batch.json
```

正常会报告 1 个分镜、8 秒、v4 和四宫格。实际处理时，可从自己的工作目录用绝对路径调用技能脚本，抽帧会写到当前工作目录下新建的 `analyses/video-to-batch-image` 任务目录。

## 使用许可

个人学习及其他非商业使用免费。商业使用须事先取得付费书面授权，见 [LICENSE.md](LICENSE.md)。
