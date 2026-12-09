export type DogMood =
  | "sleeping"
  | "hungry"
  | "excited"
  | "aiming"
  | "catching"
  | "chewing"
  | "success"
  | "satisfied"
  | "disappointed";

export type QueueItem = {
  key: string;
  file: File;
  name: string;
};

export type Point = { x: number; y: number };
import type { ComponentType } from "react";


export type RetrieverPose = DogMood | "pet" | "fetch" | "bone" | "treat" | "collar" | "sleep" | "idle" | "walk" | "trot" | "run" | "carry";
export type RetrieverRigFrame = {
  asset: { src: string; clips: Partial<Record<RetrieverPose, string>> };
  pose: RetrieverPose;
  lookX: number;
  lookY: number;
  progress: number;
  paused: boolean;
  collar?: boolean;
  onUnavailable: () => void;
};
export type RetrieverRig = { asset: RetrieverRigFrame["asset"]; Renderer: ComponentType<RetrieverRigFrame> };
