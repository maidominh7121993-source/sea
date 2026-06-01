import React from 'react';
import { 
  X, 
  Video, 
  Sliders, 
  Maximize2, 
  Check, 
  HelpCircle, 
  Eye, 
  EyeOff, 
  Zap,
  RefreshCw,
  Move
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface CameraConfigPanelProps {
  isActive: boolean;
  onToggleActive: () => void;
  devices: MediaDeviceInfo[];
  selectedDevice: string;
  onChangeDevice: (deviceId: string) => void;
  threshold: number;
  onChangeThreshold: (val: number) => void;
  gridThreshold: number;
  onChangeGridThreshold: (val: number) => void;
  mirror: boolean;
  onToggleMirror: () => void;
  displayMode: 'hidden' | 'feed' | 'motion';
  onChangeDisplayMode: (mode: 'hidden' | 'feed' | 'motion') => void;
  margins: { top: number; bottom: number; left: number; right: number };
  onChangeMargins: (margins: { top: number; bottom: number; left: number; right: number }) => void;
  onClose: () => void;
  cameraCanvasRef: React.RefObject<HTMLCanvasElement | null>;
}

export const CameraConfigPanel: React.FC<CameraConfigPanelProps> = ({
  isActive,
  onToggleActive,
  devices,
  selectedDevice,
  onChangeDevice,
  threshold,
  onChangeThreshold,
  gridThreshold,
  onChangeGridThreshold,
  mirror,
  onToggleMirror,
  displayMode,
  onChangeDisplayMode,
  margins,
  onChangeMargins,
  onClose,
  cameraCanvasRef
}) => {
  const handleMarginChange = (key: 'top' | 'bottom' | 'left' | 'right', val: number) => {
    onChangeMargins({
      ...margins,
      [key]: val
    });
  };

  return (
    <div id="camera-config-modal" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md pointer-events-auto">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="w-full max-w-4xl bg-slate-900 border border-slate-700/50 rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="p-6 border-b border-slate-800 flex items-center justify-between bg-slate-950/40">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-emerald-500/10 text-emerald-400 rounded-2xl border border-emerald-500/20 animate-pulse">
              <Video size={24} />
            </div>
            <div>
              <h2 className="text-xl font-black text-white uppercase tracking-wider">CÂN CHỈNH CẢM BIẾN CAMERA</h2>
              <p className="text-xs text-slate-400">Thiết lập camera và ranh giới tương tác vẫy tay thay cho chuột máy tính</p>
            </div>
          </div>
          <button 
            id="camera-config-close"
            onClick={onClose} 
            className="p-2 text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 transition-all rounded-full"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Live Preview Column */}
          <div className="md:col-span-5 flex flex-col gap-4">
            <div className="relative aspect-video w-full bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden flex flex-col items-center justify-center">
              {isActive ? (
                <>
                  <canvas 
                    ref={cameraCanvasRef} 
                    className="w-full h-full object-cover"
                    id="camera-tracking-canvas"
                  />
                  {displayMode === 'hidden' && (
                    <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center text-center p-4">
                      <EyeOff size={32} className="text-slate-500 mb-2" />
                      <p className="text-xs font-semibold text-slate-400">Luồng hiển thị camera đang ẩn</p>
                      <p className="text-[10px] text-slate-500 max-w-[80%] mt-1">Hệ thống vẫn đang xử lý di động ngầm mượt mà để chơi game</p>
                    </div>
                  )}
                  {/* Overlay margin indicators */}
                  <div className="absolute inset-0 pointer-events-none">
                    <div className="absolute inset-0 border border-dashed border-emerald-500/30 m-auto" 
                         style={{
                           top: `${margins.top}%`,
                           bottom: `${margins.bottom}%`,
                           left: `${margins.left}%`,
                           right: `${margins.right}%`
                         }}
                    />
                  </div>
                  <div className="absolute bottom-2 left-2 bg-slate-950/80 px-2 py-1 rounded text-[10px] font-mono text-emerald-400 border border-emerald-500/20 backdrop-blur-sm z-10">
                    Live: 160 × 120 px @30FPS
                  </div>
                </>
              ) : (
                <div className="text-center p-6 flex flex-col items-center justify-center">
                  <div className="w-16 h-16 rounded-full bg-slate-900 flex items-center justify-center mb-3 text-slate-500 border border-slate-800">
                    <Video size={28} />
                  </div>
                  <p className="text-sm font-bold text-slate-400">Cảm biến Camera chưa bật</p>
                  <p className="text-xs text-slate-500 max-w-[80%] mt-1">Hãy bật nút kích hoạt bên phải để kết nối camera USB của máy</p>
                </div>
              )}
            </div>

            {/* Guide Card */}
            <div className="p-4 bg-slate-950/40 border border-slate-800 rounded-2xl flex gap-3 text-xs text-slate-400">
              <HelpCircle size={18} className="text-blue-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-slate-300">Hướng dẫn cân chỉnh nhanh:</p>
                <p>1. Co kéo các thanh <strong className="text-slate-300">Lề Trái/Phải/Trên/Dưới</strong> sao cho khung viền màu đỏ chỉ tập trung vào khu vực hiển thị game trên màn chiếu.</p>
                <p>2. Đứng trước màn hình vẫy tay, nếu các chấm <strong className="text-emerald-400 font-bold">màu xanh neon</strong> xuất hiện theo tay bạn và tạo sóng nước là camera đã hoạt động tốt.</p>
                <p>3. Chỉ cần vẫy tay ở vùng nào trên màn chiếu là game sẽ tạo sóng nước và xua đuổi/kích nổ sinh vật ở vùng đó!</p>
              </div>
            </div>
          </div>

          {/* Controls Column */}
          <div className="md:col-span-7 flex flex-col gap-6">
            {/* Segment A - Activation and Device selection */}
            <div className="bg-slate-950/30 p-5 rounded-2xl border border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider">Kích hoạt cảm biến</h3>
                  <p className="text-xs text-slate-500">Bật tắt hoạt động của luồng camera</p>
                </div>
                <button 
                  id="camera-sensor-toggle"
                  onClick={onToggleActive}
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${isActive ? 'bg-emerald-500' : 'bg-slate-700'}`}
                >
                  <span className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${isActive ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>

              {isActive && (
                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <label className="text-xs font-bold text-slate-400 uppercase tracking-wider block">Chọn camera (VGA USB Camera)</label>
                  {devices.length === 0 ? (
                    <div className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 p-3 rounded-lg flex items-center gap-2">
                      <Zap size={14} className="animate-pulse" />
                      Danh sách thiết bị trống, vui lòng tải lại.
                    </div>
                  ) : (
                    <select
                      id="camera-device-select"
                      value={selectedDevice}
                      onChange={(e) => onChangeDevice(e.target.value)}
                      className="w-full text-sm bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-emerald-500 hover:bg-slate-800 transition-all"
                    >
                      {devices.map(device => (
                        <option key={device.deviceId} value={device.deviceId}>
                          {device.label || `Camera ${devices.indexOf(device) + 1}`}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>

            {/* Segment B - Tracking parameters */}
            <div className={`bg-slate-950/30 p-5 rounded-2xl border border-slate-800 space-y-4 transition-all duration-300 ${!isActive ? 'opacity-40 pointer-events-none' : ''}`}>
              <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-800">
                <Sliders size={16} className="text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider">Thông số nhạy cảm ứng</h3>
              </div>

              {/* Slider 1: threshold */}
              <div className="space-y-1">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-slate-400">Ngưỡng nhạy nhấp (Sensitivity)</span>
                  <span className="font-mono text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded font-black">{threshold}</span>
                </div>
                <input 
                  type="range"
                  min="15"
                  max="65"
                  value={65 - threshold + 15} // inverse scale, so higher threshold = less sensitive, we invert so higher value = more sensitive for user convenience
                  onChange={(e) => {
                    const sliderVal = Number(e.target.value);
                    // convert back: threshold = 65 - (sliderVal - 15)
                    onChangeThreshold(65 - (sliderVal - 15));
                  }}
                  className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-emerald-500 focus:outline-none"
                />
                <div className="flex justify-between text-[10px] text-slate-500">
                  <span>Chậm hơn / Ít bắt bóng</span>
                  <span>Nhạy cực cao / Bắt bóng nhanh</span>
                </div>
              </div>

              {/* Slider 2: gridThreshold */}
              <div className="space-y-1 pt-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-slate-400">Mật độ vẫy tay tối thiểu (Grid Trigger %)</span>
                  <span className="font-mono text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded font-black">{gridThreshold}%</span>
                </div>
                <input 
                  type="range"
                  min="1"
                  max="15"
                  value={gridThreshold}
                  onChange={(e) => onChangeGridThreshold(Number(e.target.value))}
                  className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-emerald-500 focus:outline-none"
                />
                <div className="flex justify-between text-[10px] text-slate-500">
                  <span>Vẫy nhẹ là nhận</span>
                  <span>Phải quạt mạnh tay</span>
                </div>
              </div>

              {/* Checkbox: mirror */}
              <div className="flex items-center justify-between pt-2">
                <div className="text-xs">
                  <span className="font-bold text-slate-400 block">Đảo ngược camera (Mirrored)</span>
                  <p className="text-[10px] text-slate-500">Khớp chiều tay vẫy thực tế với chuyển động trên màn chiếu</p>
                </div>
                <button
                  onClick={onToggleMirror}
                  className={`w-5 h-5 rounded border ${mirror ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-700 bg-slate-900'} flex items-center justify-center transition-all`}
                >
                  {mirror && <Check size={14} strokeWidth={3} />}
                </button>
              </div>
            </div>

            {/* Segment C - Visualizer display mode */}
            <div className={`bg-slate-950/30 p-5 rounded-2xl border border-slate-800 space-y-4 transition-all duration-300 ${!isActive ? 'opacity-40 pointer-events-none' : ''}`}>
              <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-800">
                <Eye size={16} className="text-blue-400" />
                <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider">Hiển thị màn hình nhỏ</h3>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(['hidden', 'feed', 'motion'] as const).map(mode => (
                  <button
                    key={mode}
                    onClick={() => onChangeDisplayMode(mode)}
                    className={`px-3 py-2 text-xs font-bold rounded-xl border transition-all ${
                      displayMode === mode 
                        ? 'bg-blue-600 border-blue-500 text-white shadow-lg' 
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    {mode === 'hidden' && 'Ẩn hoàn toàn'}
                    {mode === 'feed' && 'Xem Video'}
                    {mode === 'motion' && 'Bản đồ vector'}
                  </button>
                ))}
              </div>
            </div>

            {/* Segment D - Calibration margins */}
            <div className={`bg-slate-950/30 p-5 rounded-2xl border border-slate-800 space-y-4 transition-all duration-300 ${!isActive ? 'opacity-40 pointer-events-none' : ''}`}>
              <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-800">
                <Move size={16} className="text-amber-400" />
                <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider">Căn mép màn chiếu (Crop Margins)</h3>
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                {/* Left Margin */}
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-xs text-slate-400">
                    <span>Lề trái (Left)</span>
                    <span className="font-mono text-amber-400 font-bold">{margins.left}%</span>
                  </div>
                  <input 
                    type="range" min="0" max="40" value={margins.left}
                    onChange={(e) => handleMarginChange('left', Number(e.target.value))}
                    className="w-full h-1 bg-slate-800 rounded appearance-none cursor-pointer accent-amber-500"
                  />
                </div>

                {/* Right Margin */}
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-xs text-slate-400">
                    <span>Lề phải (Right)</span>
                    <span className="font-mono text-amber-400 font-bold">{margins.right}%</span>
                  </div>
                  <input 
                    type="range" min="0" max="40" value={margins.right}
                    onChange={(e) => handleMarginChange('right', Number(e.target.value))}
                    className="w-full h-1 bg-slate-800 rounded appearance-none cursor-pointer accent-amber-500"
                  />
                </div>

                {/* Top Margin */}
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-xs text-slate-400">
                    <span>Lề trên (Top)</span>
                    <span className="font-mono text-amber-400 font-bold">{margins.top}%</span>
                  </div>
                  <input 
                    type="range" min="0" max="40" value={margins.top}
                    onChange={(e) => handleMarginChange('top', Number(e.target.value))}
                    className="w-full h-1 bg-slate-800 rounded appearance-none cursor-pointer accent-amber-500"
                  />
                </div>

                {/* Bottom Margin */}
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-xs text-slate-400">
                    <span>Lề dưới (Bottom)</span>
                    <span className="font-mono text-amber-400 font-bold">{margins.bottom}%</span>
                  </div>
                  <input 
                    type="range" min="0" max="40" value={margins.bottom}
                    onChange={(e) => handleMarginChange('bottom', Number(e.target.value))}
                    className="w-full h-1 bg-slate-800 rounded appearance-none cursor-pointer accent-amber-500"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer info/controls */}
        <div className="p-4 border-t border-slate-800 bg-slate-950/40 flex justify-end gap-3">
          <button 
            id="camera-config-done"
            onClick={onClose} 
            className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-sm font-bold uppercase tracking-wider flex items-center gap-2 shadow-lg transition-all"
          >
            <Check size={18} /> Đã hoàn tất cân chỉnh
          </button>
        </div>
      </motion.div>
    </div>
  );
};
