
import { SpriteConfig, GameSettings } from './types';

// A simple placeholder robot sprite sheet (6 frames)
export const DEFAULT_SPRITE_URL = "https://picsum.photos/200/200"; 

export const DEFAULT_SPRITE_CONFIG: SpriteConfig = {
  id: 'default-player',
  name: '默认角色',
  imageUrl: '', // Empty by default to force "Box Mode" until upload
  frameWidth: 64,
  frameHeight: 64,
  totalFrames: 6,
  animationSpeed: 10,
  scale: 1,
  // Default mapping: assumes a simple sheet where everything might be on row 0
  // or distinct rows if the user uploads a proper sheet.
  animations: {
    idle:    { rowIndex: 0, frameCount: 4, loop: true },
    walk:    { rowIndex: 1, frameCount: 6, loop: true },
    attack:  { rowIndex: 2, frameCount: 4, loop: false },
    defense: { rowIndex: 3, frameCount: 2, loop: true },
    hit:     { rowIndex: 4, frameCount: 4, loop: false },
  }
};

export const INITIAL_SETTINGS: GameSettings = {
  gravity: 0.6,
  jumpForce: -12,
  moveSpeed: 5,
  zSpeed: 3, // Slightly slower than X movement for perspective feel
  showHitboxes: false,
};