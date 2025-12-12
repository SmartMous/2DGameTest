
import React, { useRef, useEffect, useState } from 'react';
import { SpriteConfig, GameSettings, PlayerState, ActionState } from '../types';

interface GameCanvasProps {
  spriteConfig: SpriteConfig;
  gameSettings: GameSettings;
}

export const GameCanvas: React.FC<GameCanvasProps> = ({ spriteConfig, gameSettings }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number>(0);
  const [feetOffset, setFeetOffset] = useState(0);
  
  // Game State
  // Note: In 2.5D, 'y' is altitude (0 = ground), 'z' is depth (Screen Y position)
  const playerRef = useRef<PlayerState>({
    x: 200,
    y: 0, // Altitude
    z: 450, // Depth
    vx: 0,
    vy: 0,
    vz: 0,
    width: 50,
    height: 50,
    isGrounded: true,
    facingRight: true,
    isMoving: false,
    action: 'idle',
    actionTimer: 0,
    isLocked: false,
  });
  
  // Input state
  const keys = useRef<{ [key: string]: boolean }>({});
  
  // Animation state
  const frameRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);
  const frameTimerRef = useRef<number>(0);
  const imageRef = useRef<HTMLImageElement | null>(null);

  // Load image when config changes
  useEffect(() => {
    if (spriteConfig.imageUrl) {
      const img = new Image();
      img.src = spriteConfig.imageUrl;
      img.onload = () => {
        imageRef.current = img;
      };
    } else {
      imageRef.current = null;
    }
  }, [spriteConfig.imageUrl]);

  // Pixel analysis to find feet position (lowest non-transparent pixel)
  useEffect(() => {
    if (!spriteConfig.imageUrl) {
        setFeetOffset(0);
        return;
    }

    const img = new Image();
    img.crossOrigin = "Anonymous";
    img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = spriteConfig.frameWidth;
        canvas.height = spriteConfig.frameHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // Use Idle row 0 or first available as reference
        const anim = spriteConfig.animations.idle || Object.values(spriteConfig.animations)[0];
        const rowIndex = anim ? anim.rowIndex : 0;

        // Draw the first frame
        ctx.drawImage(img, 0, rowIndex * spriteConfig.frameHeight, spriteConfig.frameWidth, spriteConfig.frameHeight, 0, 0, spriteConfig.frameWidth, spriteConfig.frameHeight);
        
        const imageData = ctx.getImageData(0, 0, spriteConfig.frameWidth, spriteConfig.frameHeight);
        const data = imageData.data;
        const w = spriteConfig.frameWidth;
        const h = spriteConfig.frameHeight;

        let lastPixelRow = h - 1;
        let found = false;

        // Scan from bottom up to find the first non-transparent pixel
        for (let y = h - 1; y >= 0; y--) {
            for (let x = 0; x < w; x++) {
                // Check Alpha channel (index 3)
                if (data[(y * w + x) * 4 + 3] > 20) {
                    lastPixelRow = y;
                    found = true;
                    break;
                }
            }
            if (found) break;
        }

        // Calculate how much empty space is at the bottom
        // If bottom pixel is at 63 (height 64), offset is 0.
        // If bottom pixel is at 53 (height 64), offset is 10.
        const offset = found ? (h - 1 - lastPixelRow) : 0;
        setFeetOffset(offset);
    };
    img.src = spriteConfig.imageUrl;
  }, [spriteConfig.imageUrl, spriteConfig.frameWidth, spriteConfig.frameHeight, spriteConfig.animations]); // Re-calculate if sprite changes


  // Input Listeners
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => { 
        keys.current[e.code] = true; 
        
        // Instant triggers (Attack/Hit)
        const player = playerRef.current;
        if (!player.isLocked) {
             if (e.code === 'KeyJ' || e.code === 'KeyZ') { // Attack keys
                 triggerAction('attack');
             }
             if (e.code === 'KeyH') { // Hit simulation key
                 triggerAction('hit');
             }
             // Jump is now only triggered by Space if grounded
             if ((e.code === 'Space' || e.code === 'KeyK') && player.isGrounded) {
                 // CRITICAL FIX: In our 2.5D Altitude system, UP is Positive Y.
                 // The settings slider gives a negative value (standard 2D canvas up).
                 // So we must use Math.abs to force a positive UPWARD velocity.
                 player.vy = Math.abs(gameSettings.jumpForce);
                 player.isGrounded = false;
                 // Don't lock state for jump, we just change physics
             }
        }
    };
    const handleKeyUp = (e: KeyboardEvent) => { keys.current[e.code] = false; };
    
    // Mouse click for attack
    const handleMouseDown = () => {
        if (!playerRef.current.isLocked) {
            triggerAction('attack');
        }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('mousedown', handleMouseDown);
    
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('mousedown', handleMouseDown);
    };
  }, [gameSettings.jumpForce]); 

  const triggerAction = (action: ActionState) => {
      playerRef.current.action = action;
      playerRef.current.isLocked = true; // Lock until animation finishes
      playerRef.current.actionTimer = 0;
      frameRef.current = 0; // Reset frame for new action
  };

  // Main Game Loop
  const animate = (time: number) => {
    if (!canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;

    // Time delta
    const deltaTime = time - lastTimeRef.current;
    lastTimeRef.current = time;

    // Canvas Dimensions
    const width = canvasRef.current.width;
    const height = canvasRef.current.height;
    
    // Define the "Floor" area (The playable Z-depth range)
    const horizonY = height * 0.45; // Top of the walkable floor
    const bottomY = height - 50; // Bottom of the walkable floor

    // --- STATE MACHINE LOGIC ---
    const player = playerRef.current;
    
    // Reset velocities for control (unless in air - simple physics)
    // For 2.5D tight control, we often stop velocity immediately if key released
    
    if (!player.isLocked) {
        // Defense
        if (keys.current['KeyX']) {
            player.action = 'defense';
            player.vx = 0;
            player.vz = 0;
        }
        else {
            // Horizontal Movement (X Axis)
            if (keys.current['ArrowRight'] || keys.current['KeyD']) {
                player.vx = gameSettings.moveSpeed;
                player.facingRight = true;
            } else if (keys.current['ArrowLeft'] || keys.current['KeyA']) {
                player.vx = -gameSettings.moveSpeed;
                player.facingRight = false;
            } else {
                player.vx = 0;
            }

            // Depth Movement (Z Axis) - Replaces Jump on Up/Down arrows
            if (keys.current['ArrowUp'] || keys.current['KeyW']) {
                player.vz = -gameSettings.zSpeed; // Move "into" the screen (Up visually)
            } else if (keys.current['ArrowDown'] || keys.current['KeyS']) {
                player.vz = gameSettings.zSpeed; // Move "out of" the screen (Down visually)
            } else {
                player.vz = 0;
            }
            
            // Set Action State
            if (player.vx !== 0 || player.vz !== 0) {
                player.action = 'walk';
            } else {
                player.action = 'idle';
            }
        }
    } else {
        // Locked (Attack/Hit) - usually stop movement
        player.vx = 0;
        player.vz = 0;
    }

    // --- PHYSICS 2.5D ---
    
    // Apply Gravity to Y (Altitude)
    // Note: Positive Y is UP in our math here, so gravity reduces Y
    // But in Canvas Y is down. Let's stick to standard math: 
    // y = 0 is ground. y > 0 is air.
    if (!player.isGrounded) {
         player.vy -= gameSettings.gravity * 0.5; // * 0.5 because our frames are fast
    }

    // Update Positions
    player.x += player.vx;
    player.z += player.vz;
    player.y += player.vy; // Add vertical velocity to altitude

    // Ground Collision (Y axis)
    if (player.y <= 0) {
      player.y = 0;
      player.vy = 0;
      player.isGrounded = true;
    }

    // Wall Collision (X Axis)
    const hitBoxWidth = spriteConfig.imageUrl ? (spriteConfig.frameWidth * spriteConfig.scale) : 50;
    if (player.x < 0) player.x = 0;
    if (player.x + hitBoxWidth > width) player.x = width - hitBoxWidth;

    // Street Depth Bounds (Z Axis)
    // Keep player within the "floor" area
    if (player.z < horizonY) player.z = horizonY;
    if (player.z > bottomY) player.z = bottomY;

    // --- ANIMATION CONTROLLER ---
    
    const currentAnimConfig = spriteConfig.animations[player.action] || spriteConfig.animations.idle;
    frameTimerRef.current += deltaTime;
    
    let speedModifier = 1;
    if (player.action === 'hit') speedModifier = 0.5;

    const msPerFrame = 1000 / (spriteConfig.animationSpeed * speedModifier);

    if (frameTimerRef.current > msPerFrame) {
        frameTimerRef.current = 0;
        const nextFrame = frameRef.current + 1;

        if (nextFrame < currentAnimConfig.frameCount) {
            frameRef.current = nextFrame;
        } else {
            if (currentAnimConfig.loop) {
                frameRef.current = 0;
            } else {
                player.isLocked = false; 
                frameRef.current = 0;
                player.action = 'idle'; 
            }
        }
    }

    // --- RENDER ---
    
    // 1. Background (Street Scene)
    ctx.fillStyle = '#0f172a'; // Deep background
    ctx.fillRect(0, 0, width, height);
    
    // Draw "Wall" area
    const wallGradient = ctx.createLinearGradient(0, 0, 0, horizonY);
    wallGradient.addColorStop(0, '#1e293b');
    wallGradient.addColorStop(1, '#334155');
    ctx.fillStyle = wallGradient;
    ctx.fillRect(0, 0, width, horizonY);

    // Draw "Floor" area
    const floorGradient = ctx.createLinearGradient(0, horizonY, 0, height);
    floorGradient.addColorStop(0, '#374151'); // Darker at back
    floorGradient.addColorStop(1, '#4b5563'); // Lighter at front
    ctx.fillStyle = floorGradient;
    ctx.fillRect(0, horizonY, width, height - horizonY);

    // Draw Grid Lines on Floor for Perspective
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    
    // Perspective lines (vanishing point center)
    const vanishingX = width / 2;
    const vanishingY = -200; // Off screen
    for (let i = 0; i <= width; i+=200) {
         ctx.moveTo(vanishingX, vanishingY);
         ctx.lineTo(i - (i-vanishingX)*2, height + 500); // Faked perspective rays
    }
    // Horizontal lines
    for (let i = horizonY; i < height; i += (i/10)) {
        ctx.moveTo(0, i);
        ctx.lineTo(width, i);
    }
    ctx.stroke();

    // 2. Render Shadow (Crucial for 2.5D)
    // Shadow should be at (player.x, player.z)
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; // More transparent
    
    // Dynamic Shadow Scaling
    // Shadow gets smaller as player jumps higher (Y increases)
    // 100 is reference height for min shadow
    const shadowScale = Math.max(0.2, 1 - (player.y / 100)); 
    
    // Base shadow size reduced significantly to fit "under feet"
    // Previously 0.6 and 12, now smaller and flatter
    const shadowBaseWidth = hitBoxWidth * 0.35; 
    const shadowBaseHeight = 6;

    const shadowW = shadowBaseWidth * shadowScale;
    const shadowH = shadowBaseHeight * shadowScale;
    
    // Shadow is rendered at absolute Ground Z.
    ctx.translate(player.x + hitBoxWidth/2, player.z); 
    ctx.beginPath();
    ctx.ellipse(0, 0, shadowW/2, shadowH/2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3. Render Player
    // Position = X, (Z - Y)
    // Z is baseline on screen, Y is altitude (up is negative in canvas, but our Y is positive altitude)
    
    // FIX: Apply feetOffset to align the visible bottom pixels with the ground Z.
    // If there is empty space at bottom of png (feetOffset > 0), we move the sprite DOWN (+Y in canvas coords)
    // so the feet touch Z.
    const spriteDrawY = player.z - player.y - (spriteConfig.imageUrl ? (spriteConfig.frameHeight * spriteConfig.scale) : 50) + (feetOffset * spriteConfig.scale);
    const spriteDrawX = player.x;

    const finalHitBoxHeight = spriteConfig.imageUrl ? (spriteConfig.frameHeight * spriteConfig.scale) : 50;

    if (imageRef.current && spriteConfig.imageUrl) {
        const sx = frameRef.current * spriteConfig.frameWidth;
        const sy = currentAnimConfig.rowIndex * spriteConfig.frameHeight;
        
        ctx.save();
        
        // Flip logic
        if (!player.facingRight) {
            ctx.translate(spriteDrawX + hitBoxWidth, spriteDrawY);
            ctx.scale(-1, 1);
            ctx.drawImage(imageRef.current, sx, sy, spriteConfig.frameWidth, spriteConfig.frameHeight, 0, 0, hitBoxWidth, finalHitBoxHeight);
        } else {
            ctx.drawImage(imageRef.current, sx, sy, spriteConfig.frameWidth, spriteConfig.frameHeight, spriteDrawX, spriteDrawY, hitBoxWidth, finalHitBoxHeight);
        }
        ctx.restore();

        // Debug visualizers
        if (gameSettings.showHitboxes) {
            // Main Body Box
            ctx.strokeStyle = 'lime';
            ctx.lineWidth = 2;
            ctx.strokeRect(spriteDrawX, spriteDrawY, hitBoxWidth, finalHitBoxHeight);
            
            // Ground Point
            ctx.fillStyle = 'red';
            ctx.fillRect(player.x + hitBoxWidth/2 - 2, player.z - 2, 4, 4);

            // Text
            ctx.fillStyle = 'white';
            ctx.font = '12px sans-serif';
            ctx.fillText(`Z: ${Math.round(player.z)} Y: ${Math.round(player.y)} Off: ${feetOffset}`, spriteDrawX, spriteDrawY - 10);
        }

    } else {
        // Fallback Box
        ctx.fillStyle = player.isLocked ? '#ef4444' : '#6366f1'; 
        if (player.action === 'defense') ctx.fillStyle = '#fbbf24';

        // Draw Box at altitude
        ctx.fillRect(spriteDrawX, spriteDrawY, hitBoxWidth, finalHitBoxHeight);
        
        // Face
        ctx.fillStyle = 'white';
        if (player.facingRight) {
             ctx.fillRect(spriteDrawX + hitBoxWidth - 15, spriteDrawY + 10, 10, 10);
        } else {
             ctx.fillRect(spriteDrawX + 5, spriteDrawY + 10, 10, 10);
        }
    }

    requestRef.current = requestAnimationFrame(animate);
  };

  useEffect(() => {
    requestRef.current = requestAnimationFrame(animate);
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [spriteConfig, gameSettings, feetOffset]);

  return (
    <div className="relative w-full h-full bg-black rounded-lg overflow-hidden shadow-2xl border-4 border-slate-700 group">
      <canvas 
        ref={canvasRef}
        width={1280}
        height={720}
        className="w-full h-full object-contain cursor-crosshair"
        style={{ imageRendering: 'pixelated' }}
      />
      <div className="absolute top-4 left-4 text-white/50 text-xs pointer-events-none select-none font-mono">
        <p>MODE: 2.5D (Beat 'Em Up)</p>
        <p>STATE: {playerRef.current.action.toUpperCase()}</p>
        <p>Z-DEPTH: {Math.round(playerRef.current.z)}</p>
      </div>
      <div className="absolute bottom-4 left-4 right-4 flex justify-between text-white/80 bg-black/60 p-3 rounded backdrop-blur-sm text-sm pointer-events-none">
        <div className="flex gap-4">
             <span>WASD/箭头 移动 (包含Z轴)</span>
             <span>SPACE 跳跃</span>
        </div>
        <div className="flex gap-4">
             <span className="text-yellow-400">J / 点击: 攻击</span>
             <span className="text-blue-400">X: 防御</span>
        </div>
      </div>
    </div>
  );
};
