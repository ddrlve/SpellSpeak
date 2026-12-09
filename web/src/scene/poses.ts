/**
 * Where the face, tail and wand are in each cat sprite, in UV units
 * (u from the left, v from the bottom), measured on the PNG files.
 */
export interface Pose {
  /** Texture name in public/assets. */
  texture: string;
  /** Eye ellipses: centre u, centre v, radius u, radius v. Used for blinking. */
  eyes: [[number, number, number, number], [number, number, number, number]];
  /** The tail is left of tail[0] and below tail[1]. */
  tail: [number, number];
  /** Star at the end of the wand. */
  wand: [number, number];
  /** Horizontal shift in sprite heights, so the face stays put when poses swap. */
  offsetX: number;
}

export const CAT_READY: Pose = {
  texture: "cat_ready",
  eyes: [
    [0.544, 0.52, 0.058, 0.074],
    [0.708, 0.556, 0.034, 0.076],
  ],
  tail: [0.34, 0.42],
  wand: [0.856, 0.41],
  offsetX: 0,
};

export const CAT_ATTACK: Pose = {
  texture: "cat_attack",
  eyes: [
    [0.564, 0.49, 0.043, 0.07],
    [0.669, 0.519, 0.019, 0.07],
  ],
  tail: [0.27, 0.45],
  wand: [0.918, 0.45],
  offsetX: -0.029,
};

/**
 * Face of a friend sprite: only the eyes (for blinking) and the fur colour
 * around them, which the eyelid is painted with. Measured on the PNG files,
 * same units as Pose.
 */
export interface FriendFace {
  eyes: Pose["eyes"];
  lid: string;
}

export const FRIEND_FACES: Record<"bunny" | "fox", FriendFace> = {
  bunny: {
    eyes: [
      [0.602, 0.478, 0.078, 0.072],
      [0.866, 0.487, 0.052, 0.063],
    ],
    lid: "#fbd0c0",
  },
  fox: {
    eyes: [
      [0.492, 0.512, 0.068, 0.068],
      [0.261, 0.513, 0.045, 0.063],
    ],
    lid: "#fbcc9f",
  },
};
