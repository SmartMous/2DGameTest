
export type ActionState = 'idle' | 'walk' | 'attack' | 'defense' | 'hit';

export interface AnimationConfig {
  rowIndex: number; // The row in the sprite sheet (0-indexed)
  frameCount: number; // How many frames this specific animation has
  loop?: boolean; // Should it loop or play once?
}

export interface SpriteConfig {
  id: string;
  name: string;
  imageUrl: string; // Blob URL or remote URL
  frameWidth: number;
  frameHeight: number;
  totalFrames: number; // Kept for backward compatibility/default
  animationSpeed: number; // Frames per second
  scale: number;
  // New: Configuration for specific states
  animations: Record<ActionState, AnimationConfig>;
}

export interface PlayerState {
  x: number;
  y: number; // Altitude (0 is ground)
  z: number; // Depth (Screen Y baseline)
  vx: number;
  vy: number;
  vz: number; // Velocity Z
  width: number;
  height: number;
  isGrounded: boolean;
  facingRight: boolean;
  isMoving: boolean;
  // New state properties
  action: ActionState;
  actionTimer: number; // Used to track time for non-looping actions
  isLocked: boolean; // If true, input is disabled (e.g. during attack/hit)
}

export interface GameSettings {
  gravity: number;
  jumpForce: number;
  moveSpeed: number;
  zSpeed: number; // Speed for depth movement
  showHitboxes: boolean;
}
