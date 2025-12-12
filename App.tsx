
import React, { useState, useEffect } from 'react';
import { GameCanvas } from './components/GameCanvas';
import { AssetManager } from './components/AssetManager';
import { DEFAULT_SPRITE_CONFIG, INITIAL_SETTINGS } from './constants';
import { SpriteConfig, GameSettings } from './types';
import { Gamepad2, Settings2, Sliders } from 'lucide-react';

const STORAGE_KEY = 'sprite-runner-assets-v1';
const CURRENT_STATE_KEY = 'sprite-runner-current-state-v1';

const App: React.FC = () => {
  // Load CURRENT state from local storage first, fallback to default
  const [spriteConfig, setSpriteConfig] = useState<SpriteConfig>(() => {
    try {
        const savedState = localStorage.getItem(CURRENT_STATE_KEY);
        return savedState ? JSON.parse(savedState) : DEFAULT_SPRITE_CONFIG;
    } catch (e) {
        console.error("Failed to load active state", e);
        return DEFAULT_SPRITE_CONFIG;
    }
  });

  const [gameSettings, setGameSettings] = useState<GameSettings>(INITIAL_SETTINGS);
  
  // Asset Library State - Initialize from localStorage
  const [savedSprites, setSavedSprites] = useState<SpriteConfig[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      console.error("Failed to load assets from storage", e);
      return [];
    }
  });

  // Auto-save CURRENT state to localStorage whenever it changes
  useEffect(() => {
      try {
          localStorage.setItem(CURRENT_STATE_KEY, JSON.stringify(spriteConfig));
      } catch (e) {
          // This usually happens if the image is too large (quota exceeded)
          console.warn("Failed to auto-save current state to localStorage (Quota Exceeded?)", e);
      }
  }, [spriteConfig]);

  // Save to localStorage whenever the library changes
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedSprites));
    } catch (e) {
      console.error("Failed to save assets to storage. Storage might be full.", e);
    }
  }, [savedSprites]);

  const handleSaveSprite = (config: SpriteConfig) => {
    setSavedSprites(prev => {
      const index = prev.findIndex(s => s.id === config.id);
      if (index >= 0) {
        // Update existing
        const newArr = [...prev];
        newArr[index] = config;
        return newArr;
      } else {
        // Create new (ensure it has a unique ID if it was default)
        const newConfig = { ...config };
        if (newConfig.id === 'default-player' || prev.some(s => s.id === newConfig.id)) {
            newConfig.id = crypto.randomUUID();
        }
        return [...prev, newConfig];
      }
    });
  };

  const handleDeleteSprite = (id: string) => {
    if (confirm('确定要删除这个资源吗？')) {
      setSavedSprites(prev => prev.filter(s => s.id !== id));
    }
  };

  const handleLoadSprite = (config: SpriteConfig) => {
    setSpriteConfig(config);
  };

  return (
    <div className="h-screen bg-slate-900 text-white flex flex-col overflow-hidden">
      {/* Header */}
      <header className="h-14 bg-slate-950 border-b border-slate-800 flex items-center px-6 justify-between flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="bg-indigo-600 p-1.5 rounded-lg">
            <Gamepad2 className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="font-bold text-lg leading-tight">SpriteRunner 2.5D</h1>
            <p className="text-[10px] text-slate-400 tracking-wide uppercase">Engine v2.0 - Beat 'Em Up Mode</p>
          </div>
        </div>
        <div className="flex gap-4">
            <div className="text-xs text-slate-500 flex items-center gap-1">
                <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>
                Z-Axis Physics: Active
            </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 p-4 overflow-hidden flex flex-col lg:flex-row gap-4 h-full">
        
        {/* Left Column: Game Canvas */}
        <section className="flex-[3] flex flex-col h-full min-h-0">
          <div className="flex-1 min-h-0 relative">
             <GameCanvas spriteConfig={spriteConfig} gameSettings={gameSettings} />
          </div>
          
          {/* Quick Settings Bar */}
          <div className="mt-4 bg-slate-800 p-3 rounded-lg flex items-center gap-6 overflow-x-auto flex-shrink-0 border border-slate-700">
             <div className="flex items-center gap-2 text-slate-300 font-semibold text-sm whitespace-nowrap">
                <Sliders className="w-4 h-4 text-indigo-400" />
                参数
             </div>
             
             <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-500 uppercase">重力</span>
                <input 
                    type="range" min="0.1" max="2" step="0.1"
                    value={gameSettings.gravity}
                    onChange={(e) => setGameSettings(p => ({...p, gravity: parseFloat(e.target.value)}))}
                    className="accent-indigo-500 h-1 bg-slate-700 rounded w-20"
                />
             </div>

             <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-500 uppercase">跳跃</span>
                <input 
                    type="range" min="-25" max="-5" step="1"
                    value={gameSettings.jumpForce}
                    onChange={(e) => setGameSettings(p => ({...p, jumpForce: parseFloat(e.target.value)}))}
                    className="accent-indigo-500 h-1 bg-slate-700 rounded w-20"
                />
             </div>

             <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-500 uppercase">XY速度</span>
                <input 
                    type="range" min="1" max="20" step="1"
                    value={gameSettings.moveSpeed}
                    onChange={(e) => setGameSettings(p => ({...p, moveSpeed: parseFloat(e.target.value)}))}
                    className="accent-indigo-500 h-1 bg-slate-700 rounded w-20"
                />
             </div>
             
             <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-500 uppercase">Z轴速度</span>
                <input 
                    type="range" min="1" max="15" step="1"
                    value={gameSettings.zSpeed || 3}
                    onChange={(e) => setGameSettings(p => ({...p, zSpeed: parseFloat(e.target.value)}))}
                    className="accent-purple-500 h-1 bg-slate-700 rounded w-20"
                />
             </div>

             <div className="flex items-center gap-2 ml-auto">
                <input 
                    type="checkbox" 
                    id="hitbox"
                    checked={gameSettings.showHitboxes}
                    onChange={(e) => setGameSettings(p => ({...p, showHitboxes: e.target.checked}))}
                    className="accent-red-500"
                />
                <label htmlFor="hitbox" className="text-[10px] text-slate-400 uppercase cursor-pointer">Hitboxes</label>
             </div>
          </div>
        </section>

        {/* Right Column: Asset Manager */}
        <section className="flex-1 min-w-[320px] max-w-[380px] h-full">
          <AssetManager 
            config={spriteConfig} 
            onUpdate={setSpriteConfig} 
            savedSprites={savedSprites}
            onSave={handleSaveSprite}
            onDelete={handleDeleteSprite}
            onLoad={handleLoadSprite}
          />
        </section>

      </main>
    </div>
  );
};

export default App;