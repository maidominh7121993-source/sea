import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'motion/react';
import { X, Loader2, Sparkles, Camera, FileImage, AlertCircle, Play, Eraser, Undo, RotateCcw, Paintbrush, Check, Download } from 'lucide-react';
import { GoogleGenAI } from "@google/genai";
import { PRESET_SOUNDS } from './Constants';
import { ANIMATION_PRESETS } from './Types';

export function CreateCreatureModal({ onClose, onCreate, processImage, processImageFallback, checkContent }: any) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [type, setType] = useState('Fish');
  const [color, setColor] = useState('#FFFFFF');
  const [image, setImage] = useState<string | null>(null);
  const [sound, setSound] = useState('Sparkle');
  const [animationType, setAnimationType] = useState('swim');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isModerating, setIsModerating] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [moderationError, setModerationError] = useState<string | null>(null);
  const [is3DMode, setIs3DMode] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const handleDownloadPNG = () => {
    if (!image) return;
    const link = document.createElement('a');
    link.href = image;
    link.download = `${name || 'sinh_vat_xoa_nen'}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, isCamera: boolean) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsProcessing(true);
    setScanProgress(0);
    setModerationError(null);
    const progressInterval = setInterval(() => setScanProgress(prev => Math.min(prev + 5, 90)), 100);
    try {
      // Step 1: Create a resized copy of the original raw upload in base64
      const rawBase64 = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = (ev) => resolve(ev.target?.result as string);
        reader.readAsDataURL(file);
      });

      const resizedOriginal: string = await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const tempCanvas = document.createElement('canvas');
          const MAX_DIM = 1024;
          let w = img.width, h = img.height;
          if (w > h) {
            if (w > MAX_DIM) { h *= MAX_DIM / w; w = MAX_DIM; }
          } else {
            if (h > MAX_DIM) { w *= MAX_DIM / h; h = MAX_DIM; }
          }
          tempCanvas.width = w;
          tempCanvas.height = h;
          const ctx = tempCanvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, w, h);
            resolve(tempCanvas.toDataURL('image/png'));
          } else {
            resolve(rawBase64);
          }
        };
        img.onerror = () => resolve(rawBase64);
        img.src = rawBase64;
      });

      let processed: string;
      if (file.type.startsWith('video/') || file.type === 'image/gif') {
        processed = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = (ev) => resolve(ev.target?.result as string);
          reader.readAsDataURL(file);
        });
      } else {
        processed = await processImage(file);
      }
      
      setScanProgress(95);
      setIsModerating(true);
      const result = (await checkContent(processed)) || { safe: true, isCreature: true };
      if (result.safe === false) {
        setModerationError(result.reason || "Hình ảnh bị từ chối do bộ lọc an toàn.");
        setIsModerating(false); setIsProcessing(false); clearInterval(progressInterval); return;
      }
      setImage(processed);
      if (result.suggestedName) setName(result.suggestedName);
      if (result.suggestedType) setType(result.suggestedType);
      if (result.suggestedAnimation) setAnimationType(result.suggestedAnimation);
      setScanProgress(100);
      setTimeout(() => { setStep(2); clearInterval(progressInterval); }, 500);
    } catch (err) {
      console.error(err); setModerationError("Failed to process image. Please try again."); clearInterval(progressInterval);
    } finally { setIsProcessing(false); setIsModerating(false); }
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-sm">
      <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }} className="bg-slate-800 border border-slate-700 w-full max-w-2xl rounded-3xl overflow-hidden shadow-2xl">
        <div className="p-6 border-b border-slate-700 flex justify-between items-center"><h2 className="text-xl font-bold text-white">Sinh vật mới</h2><button onClick={onClose} className="text-slate-400 hover:text-white"><X size={24} /></button></div>
        <div className="p-8">
          {step === 1 ? (
            <div className="text-center">
              <div className={`relative border-2 border-dashed rounded-3xl p-12 transition-all group overflow-hidden ${isProcessing ? 'border-indigo-500 bg-indigo-500/5 cursor-wait' : 'border-slate-600'}`}>
                {isProcessing ? (
                  <div className="flex flex-col items-center py-12 relative z-10">
                    <div className="relative w-24 h-24 mb-6"><Loader2 className="w-full h-full text-indigo-500 animate-spin opacity-20" /><motion.div initial={{ top: '0%' }} animate={{ top: '100%' }} transition={{ duration: 1.5, repeat: Infinity, ease: "linear" }} className="absolute left-0 right-0 h-1 bg-indigo-400 shadow-[0_0_15px_rgba(129,140,248,0.8)] z-20" /><Sparkles className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-indigo-400 animate-pulse" size={32} /></div>
                    <p className="text-white font-bold text-xl mb-2">{isModerating ? "Đang phân tích AI..." : "Đang quét sinh vật..."}</p>
                    <div className="w-48 h-2 bg-slate-700 rounded-full overflow-hidden mb-2"><motion.div className="h-full bg-indigo-500" initial={{ width: 0 }} animate={{ width: `${scanProgress}%` }} /></div>
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div className="flex justify-center gap-4">
                      <button onClick={() => cameraInputRef.current?.click()} className="flex-1 flex flex-col items-center gap-3 p-6 bg-indigo-600/10 border border-indigo-600/20 rounded-2xl hover:bg-indigo-600/20 transition-all">
                        <Camera className="text-indigo-400" size={32} />
                        <span className="text-white font-bold text-sm">Chụp ảnh</span>
                      </button>
                      <button onClick={() => fileInputRef.current?.click()} className="flex-1 flex flex-col items-center gap-3 p-6 bg-cyan-600/10 border border-cyan-600/20 rounded-2xl hover:bg-cyan-600/20 transition-all">
                        <FileImage className="text-cyan-400" size={32} />
                        <span className="text-white font-bold text-sm">Tải tệp</span>
                      </button>
                    </div>
                    <p className="text-slate-400 text-sm max-w-xs mx-auto">Hỗ trợ: Ảnh, GIF và Video chất lượng cao.</p>
                    {moderationError && <div className="mt-6 p-4 bg-red-500/10 border border-red-500/20 rounded-2xl text-red-400 text-sm flex items-center gap-3"><AlertCircle size={20} /><div><p className="font-bold">Quét thất bại</p><p className="text-xs opacity-80">{moderationError}</p></div></div>}
                  </div>
                )}
              </div>
              <input ref={cameraInputRef} type="file" accept="image/*,video/*,image/heic,image/heif,.heic,.heif" capture="environment" className="hidden" onChange={(e) => handleFileUpload(e, true)} />
              <input ref={fileInputRef} type="file" accept="*/*" className="hidden" onChange={(e) => handleFileUpload(e, false)} />
            </div>
          ) : (
            <div className="space-y-6 max-h-[70vh] overflow-y-auto pr-2 custom-scrollbar">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="space-y-6">
                  <div className="aspect-square bg-slate-700 rounded-3xl overflow-hidden flex items-center justify-center border border-slate-600 relative group">
                    {image && (image.startsWith('data:video/') || image.endsWith('.mp4') || image.endsWith('.webm') || image.endsWith('.mov') || image.match(/\.(mp4|webm|mov|avi)($|\?)/i) !== null) ? (
                      <video src={image} className="w-full h-full object-contain" autoPlay loop muted playsInline />
                    ) : (
                      <img 
                        src={image!} 
                        className="w-full h-full object-contain" 
                        alt="Preview" 
                        style={{ 
                          filter: (color.toUpperCase() !== '#FFFFFF' && color !== '#4F46E5' && !image?.startsWith('data:')) 
                            ? (() => {
                                const r = parseInt(color.slice(1, 3), 16) / 255;
                                const g = parseInt(color.slice(3, 5), 16) / 255;
                                const b = parseInt(color.slice(5, 7), 16) / 255;
                                const max = Math.max(r, g, b), min = Math.min(r, g, b);
                                let h = 0;
                                if (max !== min) {
                                  const d = max - min;
                                  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
                                  else if (max === g) h = (b - r) / d + 2;
                                  else h = (r - g) / d + 4;
                                  h /= 6;
                                }
                                return `hue-rotate(${Math.round(h * 360)}deg) saturate(1.2)`;
                              })()
                            : 'none' 
                        }} 
                      />
                    )}
                    <div className="absolute bottom-4 left-4 right-4 bg-slate-900/80 backdrop-blur-md p-3 rounded-2xl border border-white/10 opacity-0 group-hover:opacity-100 transition-all">
                      <p className="text-white text-[10px] font-bold uppercase mb-1">Xem trước chuyển động</p>
                      <div className="flex items-center gap-2 text-indigo-400 text-xs font-bold">
                        {React.createElement(ANIMATION_PRESETS[animationType]?.icon || Sparkles, { size: 14 })}
                        {ANIMATION_PRESETS[animationType]?.label}
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={handleDownloadPNG}
                    className="w-full py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs rounded-2xl flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-[0.98] transition-all shadow-lg shadow-emerald-500/10 border border-emerald-500/20"
                    title="Tải ngay tệp ảnh PNG trong suốt đã xóa phông về thiết bị"
                  >
                    <Download size={14} /> Tải ảnh PNG xoá nền sạch (.png)
                  </button>
                  
                  <div>
                    <label className="block text-slate-400 text-xs font-bold uppercase mb-3">Màu sắc tùy chỉnh</label>
                    <div className="flex flex-wrap gap-2">
                      {['#4F46E5', '#EF4444', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6', '#06B6D4', '#FFFFFF'].map(c => (
                        <button key={c} onClick={() => setColor(c)} className={`w-10 h-10 rounded-full border-2 transition-all ${color === c ? 'border-white scale-110 shadow-lg' : 'border-transparent opacity-60 hover:opacity-100'}`} style={{ backgroundColor: c }} />
                      ))}
                      <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="w-10 h-10 rounded-full bg-transparent border-none cursor-pointer" />
                    </div>
                  </div>
                </div>

                <div className="space-y-6">
                  <div>
                    <label className="block text-slate-400 text-xs font-bold uppercase mb-2">Tên sinh vật</label>
                    <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Đặt tên..." className="w-full bg-slate-700 border border-slate-600 rounded-2xl px-5 py-3 text-white focus:border-indigo-500 transition-all" />
                  </div>

                  <div>
                    <label className="block text-slate-400 text-xs font-bold uppercase mb-3">Bộ chuyển động (Rigging Presets)</label>
                    <div className="grid grid-cols-2 gap-2">
                      {Object.entries(ANIMATION_PRESETS).map(([key, config]) => (
                        <button key={key} onClick={() => setAnimationType(key)} className={`flex items-center gap-3 p-3 rounded-2xl border-2 transition-all text-left ${animationType === key ? 'bg-indigo-600 border-indigo-400 text-white shadow-lg shadow-indigo-500/30' : 'bg-slate-700 border-slate-600 text-slate-300 hover:border-slate-500'}`}>
                           <config.icon size={18} className={animationType === key ? 'text-white' : 'text-slate-500'} />
                          <span className="font-bold text-[11px] leading-tight">{config.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between p-4 bg-white/5 rounded-2xl border border-white/10">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-indigo-500/20 rounded-xl text-indigo-400"><Sparkles size={20} /></div>
                      <div>
                        <p className="text-white text-sm font-bold">Chế độ 3D</p>
                        <p className="text-slate-400 text-[10px]">Uốn lượn theo chiều sâu</p>
                      </div>
                    </div>
                    <button onClick={() => setIs3DMode(!is3DMode)} className={`w-12 h-6 rounded-full transition-all relative ${is3DMode ? 'bg-indigo-600' : 'bg-slate-600'}`}>
                      <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${is3DMode ? 'left-7' : 'left-1'}`} />
                    </button>
                  </div>

                  <div>
                    <label className="block text-slate-400 text-xs font-bold uppercase mb-3">Âm thanh tương tác</label>
                    <div className="grid grid-cols-2 gap-2">
                      {Object.keys(PRESET_SOUNDS).map(s => (
                        <button key={s} type="button" onClick={() => { setSound(s); new Audio(PRESET_SOUNDS[s]).play().catch(() => {}); }} className={`flex items-center justify-between px-4 py-3 rounded-2xl border-2 transition-all ${sound === s ? 'bg-cyan-600 border-cyan-400 text-white' : 'bg-slate-700 border-slate-600 text-slate-300'}`}>
                          <span className="font-bold text-xs">{s}</span>
                          <Play size={12} fill="currentColor" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex gap-4 pt-6 border-t border-slate-700">
                <button onClick={() => setStep(1)} className="flex-1 py-4 bg-slate-700 text-white font-bold rounded-2xl hover:bg-slate-600 transition-all font-sans">Quay lại tải ảnh</button>
                <button onClick={() => { onCreate(name || 'Unnamed', type, color, image!, sound, is3DMode, animationType); onClose(); }} className="flex-[2] py-4 bg-indigo-600 text-white font-bold rounded-2xl hover:bg-indigo-500 transition-all shadow-xl shadow-indigo-500/20 font-sans">Thả vào đại dương</button>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
