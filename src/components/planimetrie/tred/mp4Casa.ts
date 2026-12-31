import {
  BufferTarget,
  Output,
  Mp4OutputFormat,
  VideoSample,
  VideoSampleSource,
  canEncodeVideo,
} from "mediabunny";

export async function mp4Casa(width: number, height: number, fps: number, durata: number) {
  const bitrate = Math.floor(Math.min(width * height * fps * 0.17, 1_200_000_000 / durata));
  if (!(await canEncodeVideo("avc", { width, height, bitrate }))) return null;
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const source = new VideoSampleSource({ codec: "avc", bitrate });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  let n = 0;
  return {
    async aggiungi(canvas: HTMLCanvasElement, stacco: boolean) {
      const sample = new VideoSample(canvas, { timestamp: n / fps, duration: 1 / fps });
      try {
        await source.add(sample, { keyFrame: stacco || n % fps === 0 });
        n++;
      } finally {
        sample.close();
      }
    },
    async completa() {
      await output.finalize();
      if (!target.buffer) throw Error("MP4 incompleto");
      return new Blob([target.buffer], { type: "video/mp4" });
    },
    libera() {
      if (output.state === "started") void output.cancel().catch((): void => {});
    },
  };
}
