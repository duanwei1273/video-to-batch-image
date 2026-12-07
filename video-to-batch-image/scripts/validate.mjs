import { readFile, stat } from 'node:fs/promises';
import { h3DurationForFrames } from './contract.mjs';
import {
  MAX_VIDEO_PRODUCTION_BYTES, VIDEO_PRODUCTION_SUFFIX, buildVideoProductionProject, decodeVideoProductionFile,
} from './contract.mjs';

try {
  const file = process.argv[2];
  if (!file?.toLowerCase().endsWith(VIDEO_PRODUCTION_SUFFIX)) throw new Error(`用法：node scripts/validate.mjs <文件${VIDEO_PRODUCTION_SUFFIX}>`);
  if ((await stat(file)).size > MAX_VIDEO_PRODUCTION_BYTES) throw new Error('制作文件不能超过 8 MiB。');
  const { summary, project } = buildVideoProductionProject(decodeVideoProductionFile(await readFile(file)));
  const groups = project.scenes.flatMap(({ order, replicaShot }) => {
    if (!replicaShot?.videoGroup || replicaShot.groupOrders[0] !== order) return [];
    const { targetMs, outputFrames, modelFrames } = replicaShot.videoGroup;
    return [{ shotOrders: replicaShot.groupOrders, targetMs, outputFrames, h3Seconds: h3DurationForFrames(modelFrames) }];
  });
  console.log(JSON.stringify({ ...summary, ...(groups.length ? { videoGroups: groups } : {}) }, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
