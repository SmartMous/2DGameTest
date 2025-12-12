
import React, { useState, useEffect } from 'react';
import { SpriteConfig, ActionState, AnimationConfig } from '../types';
import { DEFAULT_SPRITE_CONFIG } from '../constants';
import { Upload, Settings, Image as ImageIcon, Layers, Plus, Trash2, Wand2, Library, Save, Play, Film, X, Download, FilePlus, Sparkles } from 'lucide-react';

interface AssetManagerProps {
  config: SpriteConfig;
  onUpdate: (newConfig: SpriteConfig) => void;
  // Library props
  savedSprites: SpriteConfig[];
  onSave: (config: SpriteConfig) => void;
  onDelete: (id: string) => void;
  onLoad: (config: SpriteConfig) => void;
}

type Mode = 'single' | 'multi' | 'library';

// Helper to keep track of files per state
type StateFiles = Partial<Record<ActionState, File[]>>;

// --- SMART PNG STEGANOGRAPHY HELPERS ---

// Protocol V2:
// 1. Footer Signature at pixel (W-1, H-1): 
//    R=83(S)
//    G=82(R) 
//    B=RowsUsed (Store row count here to ensure opacity safety)
//    A=255 (Full Opacity)
// 2. Data stored in pixels (R,G,B) starting from row (H - RowsUsed).
// 3. Data format: [Length (4 bytes)] + [JSON UTF8 Bytes].

async function encodeSpriteWithMeta(imageUrl: string, config: SpriteConfig): Promise<string> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "Anonymous";
        img.onload = () => {
            try {
                // 1. Prepare Payload
                const meta = {
                    name: config.name,
                    frameWidth: config.frameWidth,
                    frameHeight: config.frameHeight,
                    totalFrames: config.totalFrames,
                    animationSpeed: config.animationSpeed,
                    scale: config.scale,
                    animations: config.animations
                };
                const jsonStr = JSON.stringify(meta);
                const encoder = new TextEncoder();
                const dataBytes = encoder.encode(jsonStr);
                
                // Header (4 bytes length) + Payload
                const totalPayloadSize = 4 + dataBytes.length;
                
                // Calculate capacity
                const width = img.width;
                const bytesPerRow = width * 3; // 3 bytes per pixel (RGB), Alpha=255
                
                // We need enough rows. Plus we MUST NOT overwrite the signature pixel at the very end.
                const pixelsNeeded = Math.ceil(totalPayloadSize / 3);
                
                let rowsNeeded = Math.ceil(pixelsNeeded / width);
                // Check if last pixel is free for signature
                const lastPixelIndex = (rowsNeeded * width) - 1;
                // If our data extends into the very last pixel of the allocated block, add another row
                if (pixelsNeeded > lastPixelIndex) {
                    rowsNeeded++;
                }
                
                if (rowsNeeded > 255) {
                    console.warn("Metadata too large for 1-byte row count. Truncating.");
                    rowsNeeded = 255; 
                }

                // 2. Create Canvas
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = img.height + rowsNeeded;
                const ctx = canvas.getContext('2d');
                if (!ctx) throw new Error("Canvas context failed");

                // Draw original
                ctx.drawImage(img, 0, 0);

                // 3. Write Data
                const imgData = ctx.getImageData(0, img.height, width, rowsNeeded);
                const d = imgData.data;

                let byteIndex = 0;
                const writeByte = (b: number) => {
                    const pixelIdx = Math.floor(byteIndex / 3);
                    const component = byteIndex % 3; // 0=R, 1=G, 2=B
                    const dataIdx = pixelIdx * 4;
                    
                    // Safety check
                    if (dataIdx < d.length) {
                        d[dataIdx + component] = b;
                        d[dataIdx + 3] = 255; // Alpha full opaque
                    }
                    byteIndex++;
                };

                // Write Length (32-bit big endian)
                const len = dataBytes.length;
                writeByte((len >>> 24) & 0xFF);
                writeByte((len >>> 16) & 0xFF);
                writeByte((len >>> 8) & 0xFF);
                writeByte(len & 0xFF);

                // Write JSON bytes
                for (let i = 0; i < len; i++) {
                    writeByte(dataBytes[i]);
                }
                
                // Fill remainder with valid alpha
                for (let i = 0; i < width * rowsNeeded; i++) {
                    d[i*4 + 3] = 255; 
                }

                ctx.putImageData(imgData, 0, img.height);

                // 4. Write Signature at the very last pixel
                // (W-1, H-1) relative to the NEW canvas
                const sigX = width - 1;
                const sigY = canvas.height - 1;
                const sigPixel = ctx.createImageData(1, 1);
                sigPixel.data[0] = 83; // S
                sigPixel.data[1] = 82; // R
                sigPixel.data[2] = rowsNeeded; // Store row count in Blue
                sigPixel.data[3] = 255; // Alpha Opaque
                ctx.putImageData(sigPixel, sigX, sigY);

                resolve(canvas.toDataURL('image/png'));
            } catch (e) {
                reject(e);
            }
        };
        img.onerror = (e) => reject(e);
        img.src = imageUrl;
    });
}

async function decodeSpriteMeta(file: File): Promise<{ cleanImageUrl: string, meta: Partial<SpriteConfig> | null }> {
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = img.width;
                    canvas.height = img.height;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) { resolve({ cleanImageUrl: img.src, meta: null }); return; }
                    ctx.drawImage(img, 0, 0);

                    // 1. Check Signature at (W-1, H-1)
                    const sigData = ctx.getImageData(img.width - 1, img.height - 1, 1, 1).data;
                    
                    // Check S(83), R(82) and Alpha(255)
                    if (sigData[0] === 83 && sigData[1] === 82 && sigData[3] === 255) {
                        // Found Smart PNG
                        const rowsUsed = sigData[2]; // Row count is in Blue channel now
                        
                        if (rowsUsed > 0 && rowsUsed < img.height) {
                            // 2. Extract Data
                            const dataHeight = rowsUsed;
                            const startY = img.height - dataHeight;
                            
                            const metaDataImg = ctx.getImageData(0, startY, img.width, dataHeight);
                            const d = metaDataImg.data;
                            
                            // Reconstruct byte stream
                            const getByte = (idx: number) => {
                                const pixelIdx = Math.floor(idx / 3);
                                const component = idx % 3;
                                return d[pixelIdx * 4 + component];
                            };

                            const len = (getByte(0) << 24) | (getByte(1) << 16) | (getByte(2) << 8) | getByte(3);
                            
                            // Safety check
                            if (len > 0 && len < 200000) { 
                                const bytes = new Uint8Array(len);
                                for (let i = 0; i < len; i++) {
                                    bytes[i] = getByte(4 + i);
                                }
                                
                                const decoder = new TextDecoder();
                                const jsonStr = decoder.decode(bytes);
                                const meta = JSON.parse(jsonStr);

                                // 3. Crop Image (Remove data rows)
                                const cleanCanvas = document.createElement('canvas');
                                cleanCanvas.width = img.width;
                                cleanCanvas.height = startY;
                                const cleanCtx = cleanCanvas.getContext('2d');
                                cleanCtx?.drawImage(canvas, 0, 0, img.width, startY, 0, 0, img.width, startY);
                                
                                resolve({
                                    cleanImageUrl: cleanCanvas.toDataURL('image/png'),
                                    meta: meta
                                });
                                return;
                            }
                        }
                    }
                    // No signature or invalid
                    resolve({ cleanImageUrl: img.src, meta: null });

                } catch (e) {
                    console.error("Smart PNG Decode Error", e);
                    resolve({ cleanImageUrl: img.src, meta: null });
                }
            };
            img.src = e.target?.result as string;
        };
        reader.readAsDataURL(file);
    });
}


export const AssetManager: React.FC<AssetManagerProps> = ({ 
  config, 
  onUpdate, 
  savedSprites, 
  onSave, 
  onDelete, 
  onLoad 
}) => {
  const [mode, setMode] = useState<Mode>('single');
  const [previewImage, setPreviewImage] = useState<HTMLImageElement | null>(null);
  
  // Multi-mode state
  const [stateFiles, setStateFiles] = useState<StateFiles>({});
  const [isStitching, setIsStitching] = useState(false);

  useEffect(() => {
    if (config.imageUrl) {
      const img = new Image();
      img.src = config.imageUrl;
      img.onload = () => setPreviewImage(img);
    } else {
        setPreviewImage(null);
    }
  }, [config.imageUrl]);

  // --- Single File Handler ---
  const handleSingleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      // Try to decode Smart PNG metadata first
      const { cleanImageUrl, meta } = await decodeSpriteMeta(file);

      const img = new Image();
      img.onload = () => {
        if (meta) {
            // Found metadata! Apply it all.
            // Safe merge animations to prevent crashes if metadata is partial
            const mergedAnimations = {
                ...DEFAULT_SPRITE_CONFIG.animations,
                ...(meta.animations || {})
            };

            onUpdate({
                ...config,
                id: crypto.randomUUID(),
                ...meta, 
                animations: mergedAnimations,
                imageUrl: cleanImageUrl
            } as SpriteConfig);
            alert(`成功识别智能配置!\n名称: ${meta.name}\n单帧: ${meta.frameWidth}x${meta.frameHeight}\n动作映射表已自动配置。`);
        } else {
            // Standard Image
            onUpdate({
              ...config,
              id: crypto.randomUUID(),
              name: file.name.split('.')[0],
              imageUrl: cleanImageUrl,
              frameWidth: Math.floor(img.width / 6),
              frameHeight: img.height,
              totalFrames: 6,
            });
        }
      };
      img.src = cleanImageUrl;
    }
    event.target.value = '';
  };

  // --- Library Import Handler ---
  const handleLibraryImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const { cleanImageUrl, meta } = await decodeSpriteMeta(file);

      const img = new Image();
      img.onload = () => {
        let newSprite: SpriteConfig;
        
        if (meta) {
            // Safe merge animations
            const mergedAnimations = {
                ...DEFAULT_SPRITE_CONFIG.animations,
                ...(meta.animations || {})
            };
            
            newSprite = {
                id: crypto.randomUUID(),
                imageUrl: cleanImageUrl,
                ...meta,
                animations: mergedAnimations
            } as SpriteConfig;
            
            // Auto-load to editor so user sees the dimensions immediately
            onLoad(newSprite);
            onSave(newSprite);
            alert(`已导入并应用智能配置: ${meta.frameWidth}x${meta.frameHeight}\n包含动作映射表。`);
        } else {
            newSprite = {
              id: crypto.randomUUID(),
              name: file.name.split('.')[0],
              imageUrl: cleanImageUrl,
              frameWidth: Math.floor(img.width / 6),
              frameHeight: img.height,
              totalFrames: 6,
              animationSpeed: 10,
              scale: 1,
              animations: JSON.parse(JSON.stringify(DEFAULT_SPRITE_CONFIG.animations))
            };
            onLoad(newSprite);
            onSave(newSprite);
        }
      };
      img.src = cleanImageUrl;
    }
    event.target.value = '';
  };

  // --- Multi File Handlers (State Based) ---
  const handleStateFileUpload = (state: ActionState, event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) {
      const newFiles = Array.from(event.target.files);
      // Sort numerically/alphabetically
      newFiles.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
      
      setStateFiles(prev => ({
          ...prev,
          [state]: [...(prev[state] || []), ...newFiles]
      }));
    }
    event.target.value = '';
  };

  const clearStateFiles = (state: ActionState) => {
      setStateFiles(prev => {
          const next = { ...prev };
          delete next[state];
          return next;
      });
  };

  const generateSpriteSheet = async () => {
    const statesToProcess = (Object.keys(stateFiles) as ActionState[]);
    if (statesToProcess.length === 0) return;
    
    setIsStitching(true);

    try {
      // 1. Load ALL images first to determine the Global Grid Size
      const loadedData: Record<ActionState, HTMLImageElement[]> = {} as any;
      
      let globalMaxW = 0;
      let globalMaxH = 0;
      let maxFramesInRow = 0;

      for (const state of statesToProcess) {
          const files = stateFiles[state] || [];
          if (files.length === 0) continue;

          const images = await Promise.all(
            files.map(file => {
                return new Promise<HTMLImageElement>((resolve, reject) => {
                    const img = new Image();
                    img.onload = () => resolve(img);
                    img.onerror = reject;
                    img.src = URL.createObjectURL(file);
                });
            })
          );
          
          if (images.length > 0) {
              loadedData[state] = images;
              maxFramesInRow = Math.max(maxFramesInRow, images.length);
              
              images.forEach(img => {
                  globalMaxW = Math.max(globalMaxW, img.width);
                  globalMaxH = Math.max(globalMaxH, img.height);
              });
          }
      }

      if (globalMaxW === 0 || globalMaxH === 0) throw new Error("No valid images loaded");

      // 2. Setup Canvas
      const orderedStates: ActionState[] = ['idle', 'walk', 'attack', 'defense', 'hit'];
      const activeStates = orderedStates.filter(s => loadedData[s] && loadedData[s].length > 0);
      
      const finalCanvasWidth = maxFramesInRow * globalMaxW;
      const finalCanvasHeight = activeStates.length * globalMaxH;

      const canvas = document.createElement('canvas');
      canvas.width = finalCanvasWidth;
      canvas.height = finalCanvasHeight;
      const ctx = canvas.getContext('2d');

      if (!ctx) return;

      const newAnimations = { ...config.animations };

      // 3. Draw with Smart Alignment
      activeStates.forEach((state, rowIndex) => {
          const images = loadedData[state];
          
          newAnimations[state] = {
              rowIndex: rowIndex,
              frameCount: images.length,
              loop: state !== 'attack' && state !== 'hit'
          };

          images.forEach((img, frameIndex) => {
              const xOffset = (globalMaxW - img.width) / 2;
              const yOffset = (globalMaxH - img.height); 

              const destX = (frameIndex * globalMaxW) + xOffset;
              const destY = (rowIndex * globalMaxH) + yOffset;

              ctx.drawImage(img, destX, destY);
          });
      });

      const dataUrl = canvas.toDataURL('image/png');

      onUpdate({
        ...config,
        id: crypto.randomUUID(),
        name: 'Synthesized Sprite',
        imageUrl: dataUrl,
        frameWidth: globalMaxW,
        frameHeight: globalMaxH,
        totalFrames: maxFramesInRow,
        animations: newAnimations
      });

      setMode('single');
      
    } catch (err) {
      console.error("Failed to stitch images", err);
      alert("图片合成失败，请确保图片格式正确");
    } finally {
      setIsStitching(false);
    }
  };

  const handleExport = async () => {
    if (!config.imageUrl) {
        alert("没有可导出的图片资源");
        return;
    }
    
    try {
        const smartUrl = await encodeSpriteWithMeta(config.imageUrl, config);
        
        const link = document.createElement('a');
        link.href = smartUrl;
        link.download = `${config.name || 'sprite-sheet'}_smart.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    } catch (e) {
        console.error("Export failed", e);
        alert("导出失败");
    }
  };

  const handleChange = (field: keyof SpriteConfig, value: any) => {
    onUpdate({ ...config, [field]: value });
  };

  const handleAnimationChange = (state: ActionState, field: keyof AnimationConfig, value: any) => {
      const newAnimations = { ...config.animations };
      newAnimations[state] = {
          ...newAnimations[state],
          [field]: value
      };
      onUpdate({ ...config, animations: newAnimations });
  };

  const handleSaveToLibrary = () => {
      onSave(config);
      setMode('library'); 
  };

  const actionLabels: Record<ActionState, string> = {
      idle: '待机 (Idle)',
      walk: '移动 (Walk)',
      attack: '攻击 (Attack)',
      defense: '防御 (Defense)',
      hit: '受击 (Hit)'
  };
  
  const orderedStates: ActionState[] = ['idle', 'walk', 'attack', 'defense', 'hit'];

  return (
    <div className="bg-slate-800 p-6 rounded-lg shadow-xl border border-slate-700 h-full flex flex-col overflow-y-auto">
      <div className="mb-6 flex-shrink-0">
        <h2 className="text-xl font-bold text-white flex items-center gap-2 mb-2">
          <Settings className="w-5 h-5 text-indigo-400" />
          资源管理器
        </h2>
        
        {/* Tabs */}
        <div className="flex bg-slate-900 rounded-lg p-1 mt-4">
            <button 
                onClick={() => setMode('single')}
                className={`flex-1 flex items-center justify-center gap-2 py-2 text-xs font-medium rounded-md transition-all ${mode === 'single' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
            >
                <ImageIcon className="w-3 h-3" /> 编辑/单图
            </button>
            <button 
                onClick={() => setMode('multi')}
                className={`flex-1 flex items-center justify-center gap-2 py-2 text-xs font-medium rounded-md transition-all ${mode === 'multi' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
            >
                <Layers className="w-3 h-3" /> 智能合成
            </button>
            <button 
                onClick={() => setMode('library')}
                className={`flex-1 flex items-center justify-center gap-2 py-2 text-xs font-medium rounded-md transition-all ${mode === 'library' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
            >
                <Library className="w-3 h-3" /> 库
            </button>
        </div>
      </div>

      {/* --- CONTENT SCROLLABLE AREA --- */}
      <div className="flex-1 overflow-y-auto min-h-0 pr-2">
      
      {/* --- SINGLE MODE --- */}
      {mode === 'single' && (
        <div className="mb-8 p-4 border-2 border-dashed border-slate-600 rounded-lg hover:border-indigo-400 transition-colors group text-center cursor-pointer relative">
            <input 
            type="file" 
            accept="image/png, image/jpeg" 
            onChange={handleSingleFileUpload}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
            <div className="flex flex-col items-center justify-center gap-2 pointer-events-none">
            <Upload className="w-8 h-8 text-slate-500 group-hover:text-indigo-400" />
            <span className="text-slate-300 font-medium">导入单图 / Smart PNG</span>
            <span className="text-xs text-slate-500">支持拖入包含配置信息的智能PNG</span>
            </div>
        </div>
      )}

      {/* --- MULTI MODE --- */}
      {mode === 'multi' && (
        <div className="mb-8 space-y-4">
            <p className="text-xs text-slate-400 mb-2">
                分状态上传序列帧，系统将以<b>最大尺寸</b>合并，保持原始比例不压缩，并自动<b>底部对齐</b>以保证脚部贴地。
            </p>
            
            <div className="space-y-3">
                {orderedStates.map((state) => {
                    const files = stateFiles[state] || [];
                    const hasFiles = files.length > 0;
                    
                    return (
                        <div key={state} className={`bg-slate-900 rounded-lg p-3 border transition-colors ${hasFiles ? 'border-indigo-500/50' : 'border-slate-800'}`}>
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-bold text-slate-300 flex items-center gap-2">
                                    <div className={`w-2 h-2 rounded-full ${hasFiles ? 'bg-indigo-500' : 'bg-slate-600'}`}></div>
                                    {actionLabels[state]}
                                </span>
                                {hasFiles && (
                                    <button 
                                        onClick={() => clearStateFiles(state)}
                                        className="text-[10px] text-red-400 hover:text-red-300 flex items-center gap-1"
                                    >
                                        <X className="w-3 h-3" /> 清除
                                    </button>
                                )}
                            </div>
                            
                            {hasFiles ? (
                                <div className="grid grid-cols-5 gap-1 mb-2">
                                    {files.slice(0, 5).map((f, i) => (
                                        <div key={i} className="aspect-square bg-slate-800 rounded overflow-hidden">
                                            <img src={URL.createObjectURL(f)} className="w-full h-full object-cover opacity-60" />
                                        </div>
                                    ))}
                                    {files.length > 5 && (
                                        <div className="aspect-square bg-slate-800 rounded flex items-center justify-center text-[10px] text-slate-500">
                                            +{files.length - 5}
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <div className="relative border border-dashed border-slate-700 bg-slate-800/50 rounded h-16 flex flex-col items-center justify-center cursor-pointer hover:border-indigo-500 hover:bg-slate-800 transition-all group">
                                     <input 
                                        type="file" 
                                        accept="image/png, image/jpeg" 
                                        multiple 
                                        onChange={(e) => handleStateFileUpload(state, e)}
                                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                    />
                                    <Plus className="w-4 h-4 text-slate-500 group-hover:text-indigo-400 mb-1" />
                                    <span className="text-[10px] text-slate-500 group-hover:text-slate-300">点击上传该动作的帧序列</span>
                                </div>
                            )}
                            
                            {hasFiles && (
                                <div className="text-[10px] text-slate-500 text-right">
                                    已选 {files.length} 帧
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            <button 
                onClick={generateSpriteSheet}
                disabled={isStitching || Object.keys(stateFiles).length === 0}
                className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-700 disabled:text-slate-500 text-white py-3 rounded-lg font-bold shadow-lg shadow-indigo-900/20 transition-all flex items-center justify-center gap-2 mt-4"
            >
                {isStitching ? <span>合成处理中...</span> : <><Wand2 className="w-4 h-4" /> 生成 Sprite Sheet 并应用</>}
            </button>
        </div>
      )}

      {/* --- LIBRARY MODE --- */}
      {mode === 'library' && (
        <div className="space-y-2 mb-6">
            <div className="flex justify-between items-center mb-4 pb-2 border-b border-slate-700">
                <span className="text-xs font-bold text-slate-400 uppercase">本地资源库</span>
                <div className="relative overflow-hidden cursor-pointer bg-slate-700 hover:bg-indigo-600 text-white text-xs px-3 py-1.5 rounded transition-colors flex items-center gap-2">
                    <FilePlus className="w-3 h-3" />
                    <span>导入 Smart PNG / 图片</span>
                    <input 
                        type="file" 
                        accept="image/png, image/jpeg" 
                        onChange={handleLibraryImport}
                        className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                </div>
            </div>

            {savedSprites.length === 0 ? (
                <div className="text-center py-8 text-slate-500 border border-slate-700 rounded-lg border-dashed">
                    <Library className="w-8 h-8 mx-auto mb-2 opacity-50" />
                    <p className="text-sm">暂无保存的资源</p>
                    <p className="text-xs mt-1">请在编辑模式下点击“保存”或点击上方“导入”</p>
                </div>
            ) : (
                savedSprites.map((sprite) => (
                    <div key={sprite.id} className={`flex items-center gap-3 p-2 rounded-lg border transition-all ${config.id === sprite.id ? 'bg-indigo-900/30 border-indigo-500/50' : 'bg-slate-900 border-slate-700 hover:border-slate-500'}`}>
                        <div className="w-12 h-12 bg-slate-800 rounded overflow-hidden flex-shrink-0 relative">
                             <img src={sprite.imageUrl} className="w-full h-full object-cover" style={{imageRendering: 'pixelated'}} />
                        </div>
                        <div className="flex-1 min-w-0">
                            <h4 className="text-sm font-bold text-white truncate">{sprite.name}</h4>
                            <p className="text-xs text-slate-400">{sprite.frameWidth}x{sprite.frameHeight}</p>
                        </div>
                        <div className="flex flex-col gap-1">
                             <button onClick={() => onLoad(sprite)} title="使用" className="p-1.5 hover:bg-indigo-600 bg-slate-800 rounded text-slate-300 hover:text-white transition-colors">
                                <Play className="w-3 h-3" />
                             </button>
                             <button onClick={() => onDelete(sprite.id)} title="删除" className="p-1.5 hover:bg-red-600 bg-slate-800 rounded text-slate-300 hover:text-white transition-colors">
                                <Trash2 className="w-3 h-3" />
                             </button>
                        </div>
                    </div>
                ))
            )}
        </div>
      )}

      {/* Configuration Form */}
      {mode !== 'multi' && (
      <div className="space-y-6">
        {/* Basic Config */}
        <div className="space-y-4 border-t border-slate-700 pt-6">
            <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">基础配置</h3>
                <div className="flex gap-2">
                    <button 
                        onClick={handleExport}
                        className="text-xs bg-emerald-700 hover:bg-emerald-600 text-white px-2 py-1 rounded flex items-center gap-1 transition-colors shadow-lg"
                        title="导出带有元数据的 Smart PNG"
                    >
                        <Sparkles className="w-3 h-3 text-yellow-300" /> 导出 Smart PNG
                    </button>
                    <button 
                        onClick={handleSaveToLibrary}
                        className="text-xs bg-slate-700 hover:bg-indigo-600 text-white px-2 py-1 rounded flex items-center gap-1 transition-colors"
                    >
                        <Save className="w-3 h-3" /> 保存到库
                    </button>
                </div>
            </div>

            <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1 uppercase">资源名称</label>
                <input 
                type="text" 
                value={config.name} 
                onChange={(e) => handleChange('name', e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 text-white p-2 rounded focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                placeholder="例如：英雄跑步"
                />
            </div>
            
            <div className="grid grid-cols-2 gap-4">
            <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1 uppercase">单帧宽度 (px)</label>
                <input 
                type="number" 
                value={config.frameWidth} 
                onChange={(e) => handleChange('frameWidth', parseInt(e.target.value) || 1)}
                className="w-full bg-slate-900 border border-slate-700 text-white p-2 rounded focus:ring-2 focus:ring-indigo-500 outline-none"
                />
            </div>
            <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1 uppercase">单帧高度 (px)</label>
                <input 
                type="number" 
                value={config.frameHeight} 
                onChange={(e) => handleChange('frameHeight', parseInt(e.target.value) || 1)}
                className="w-full bg-slate-900 border border-slate-700 text-white p-2 rounded focus:ring-2 focus:ring-indigo-500 outline-none"
                />
            </div>
            </div>

            <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1 uppercase">全局渲染缩放</label>
                <input 
                    type="number" 
                    min="0.1" 
                    step="0.1"
                    value={config.scale} 
                    onChange={(e) => handleChange('scale', parseFloat(e.target.value))}
                    className="w-full bg-slate-900 border border-slate-700 text-white p-2 rounded focus:ring-2 focus:ring-indigo-500 outline-none"
                />
            </div>
             <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1 uppercase">动画速度 (全局FPS): <span className="text-indigo-400">{config.animationSpeed}</span></label>
                <input 
                    type="range" 
                    min="1" 
                    max="60" 
                    value={config.animationSpeed} 
                    onChange={(e) => handleChange('animationSpeed', parseInt(e.target.value))}
                    className="w-full accent-indigo-500 h-2 bg-slate-900 rounded-lg appearance-none cursor-pointer"
                    />
            </div>
        </div>

        {/* Animation Config */}
        <div className="space-y-4 border-t border-slate-700 pt-6">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                <Film className="w-3 h-3" /> 动作映射表 (Sprite Sheet)
            </h3>
            
            <div className="space-y-3">
                {orderedStates.map(state => (
                    <div key={state} className="bg-slate-900/50 p-2 rounded border border-slate-700">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-bold text-indigo-300">{actionLabels[state]}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="text-[10px] text-slate-500 uppercase">行号 (Row)</label>
                                <input 
                                    type="number" 
                                    min="0"
                                    value={config.animations[state].rowIndex}
                                    onChange={(e) => handleAnimationChange(state, 'rowIndex', parseInt(e.target.value) || 0)}
                                    className="w-full bg-slate-800 border border-slate-700 text-white text-xs p-1 rounded"
                                />
                            </div>
                            <div>
                                <label className="text-[10px] text-slate-500 uppercase">帧数 (Count)</label>
                                <input 
                                    type="number" 
                                    min="1"
                                    value={config.animations[state].frameCount}
                                    onChange={(e) => handleAnimationChange(state, 'frameCount', parseInt(e.target.value) || 1)}
                                    className="w-full bg-slate-800 border border-slate-700 text-white text-xs p-1 rounded"
                                />
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </div>

        {/* Preview */}
        <div className="mt-4 border-t border-slate-700 pt-4 pb-4">
            <label className="block text-xs font-semibold text-slate-400 mb-2 uppercase">资源预览</label>
            <div className="w-full h-32 bg-[url('https://www.transparenttextures.com/patterns/checkerboard.png')] bg-slate-700 rounded-lg flex items-center justify-center overflow-hidden relative border border-slate-600">
                {previewImage ? (
                    <img 
                        src={config.imageUrl} 
                        alt="Sprite Preview" 
                        className="max-w-none" 
                        style={{ 
                            opacity: 0.9,
                            transform: `scale(${Math.min(1, 100/previewImage.height)})`,
                            imageRendering: 'pixelated'
                        }} 
                    />
                ) : (
                    <span className="text-slate-500 text-xs">未加载图片</span>
                )}
            </div>
        </div>
      </div>
      )}
      </div>
    </div>
  );
};
