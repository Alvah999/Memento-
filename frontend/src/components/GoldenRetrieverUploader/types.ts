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
