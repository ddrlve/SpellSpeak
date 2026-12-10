/** Messages between the main thread and the ASR worker. */

export type ToWorker =
  | { type: "load"; base: string }
  | { type: "start"; hotwords?: string[] }
  | { type: "audio"; samples: Float32Array; at: number }
  | { type: "finish" };

export type FromWorker =
  | { type: "progress"; loaded: number; total: number }
  | { type: "ready"; threads: number; loadMs: number }
  | { type: "partial"; text: string; trailingBlankFrames: number; at: number; computeMs: number; backlogMs: number }
  | { type: "final"; text: string; audioSeconds: number; computeMs: number }
  | { type: "error"; message: string };
