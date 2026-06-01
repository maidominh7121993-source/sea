/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, useMemo, Component } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Animal, type Background } from './db';
import { Howl } from 'howler';
import { 
  Plus, 
  X, 
  Sparkles, 
  Info,
  AlertCircle,
  Settings,
  Eye,
  EyeOff,
  QrCode,
  Minimize2,
  Maximize2,
  Zap,
  Palette,
  Volume2,
  Video,
  Camera
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';

// Internal Imports
import { 
  LocalAnimal, 
  BgFish, 
  OceanEvent, 
  Particle,
  ANIMATION_PRESETS 
} from './components/Ocean/Types';
import { 
  BACKGROUNDS, 
  PRESET_SOUNDS, 
  EXPLOSION_DURATION, 
  RESPAWN_DELAY, 
  BUBBLE_DURATION, 
  HATCH_DURATION, 
  BG_ROTATION_INTERVAL, 
  EVENT_INTERVAL, 
  EVENT_DURATION
} from './components/Ocean/Constants';
import { AdminPanel } from './components/Ocean/AdminPanel';
import { CreateCreatureModal } from './components/Ocean/CreateCreatureModal';
import { GameStartOverlay, JoinModal, GuideModal } from './components/Ocean/Overlays';
import { LicenseOverlay } from './components/Ocean/LicenseOverlay';
import { LicenseService } from './services/LicenseService';
import { CameraConfigPanel } from './components/Ocean/CameraConfigPanel';

// --- Default Boss Image (Kraken/Sea Monster visual) ---
const DEFAULT_BOSS_IMAGE = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2500/svg" viewBox="0 0 200 200" width="256" height="256"><defs><radialGradient id="grad" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="%23ff453a"/><stop offset="100%" stop-color="%238e0000"/></radialGradient></defs><path d="M100 20 C70 20 40 40 40 90 C40 120 55 140 70 150 C65 160 50 165 30 170 C60 170 80 160 90 150 C95 152 100 152 105 150 C115 160 135 170 165 170 C145 165 130 160 125 150 C140 140 155 120 155 90 C155 40 125 20 100 20 Z" fill="url(%23grad)"/><path d="M 60 70 Q 100 50 140 70" stroke="%23ffeb3b" stroke-width="4" fill="none"/><circle cx="70" cy="90" r="12" fill="%23ffeb3b"/><circle cx="130" cy="90" r="12" fill="%23ffeb3b"/><circle cx="70" cy="90" r="6" fill="black"/><circle cx="130" cy="90" r="6" fill="black"/><circle cx="72" cy="88" r="2" fill="white"/><circle cx="132" cy="88" r="2" fill="white"/><path d="M 75 125 Q 100 150 125 125" stroke="black" stroke-width="5" fill="none"/><path d="M 85 127 L 90 135 L 95 129 L 100 135 L 105 129 L 110 135 L 115 127" stroke="black" stroke-width="2" fill="%23ffffff"/></svg>`;

// --- Shared High-Precision Image Processing & Background Removal Helper ---
export const preprocessImageFile = async (
  file: File,
  onProgress?: (percent: number, statusText: string) => void
): Promise<File | Blob> => {
  let workingFile: File | Blob = file;
  const extension = file.name?.split('.').pop()?.toLowerCase();
  const isHeic = file.type === 'image/heic' || file.type === 'image/heif' || extension === 'heic' || extension === 'heif';

  if (isHeic) {
    onProgress?.(8, "Đang chuyển đổi định dạng ảnh iPhone (HEIC)...");
    try {
      const heic2anyModule = await import('heic2any');
      const processHeic = (heic2anyModule.default || heic2anyModule) as any;
      const converted = await processHeic({
        blob: file,
        toType: 'image/jpeg',
        quality: 0.9
      });
      const singleBlob = Array.isArray(converted) ? converted[0] : converted;
      workingFile = new File([singleBlob], file.name.replace(/\.[^/.]+$/, "") + ".jpg", { type: 'image/jpeg' });
    } catch (e) {
      console.error("Lỗi chuyển đổi HEIC:", e);
    }
  }

  // Optimize file size & prepare high quality photo base for AI extraction
  return new Promise<File | Blob>((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const MAX_DIM = 1200;
        onProgress?.(10, "Đang tối ưu hóa kích thước ảnh điện thoại...");
        let w = img.width;
        let h = img.height;
        if (w > MAX_DIM || h > MAX_DIM) {
          if (w > h) {
            h = Math.round(h * (MAX_DIM / w));
            w = MAX_DIM;
          } else {
            w = Math.round(w * (MAX_DIM / h));
            h = MAX_DIM;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(workingFile);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);

        canvas.toBlob((blob) => {
          if (blob) {
            resolve(new File([blob], file.name.replace(/\.[^/.]+$/, "") + ".png", { type: 'image/png' }));
          } else {
            resolve(workingFile);
          }
        }, 'image/png');
      };
      img.onerror = () => resolve(workingFile);
      img.src = e.target?.result as string;
    };
    reader.onerror = () => resolve(workingFile);
    reader.readAsDataURL(workingFile);
  });
};

export const processImage = async (
  file: File,
  onProgress?: (percent: number, statusText: string) => void
): Promise<string> => {
  try {
    onProgress?.(5, "Đang nạp và tiền xử lý ảnh...");
    const preprocessedBlob = await preprocessImageFile(file, onProgress);
    const workingFile = preprocessedBlob instanceof File 
      ? preprocessedBlob 
      : new File([preprocessedBlob], file.name, { type: 'image/png' });

    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          onProgress?.(15, "Đang khởi tạo thuật toán tách nền...");
          
          const MAX_DIM = 800;
          let width = img.width;
          let height = img.height;
          if (width > MAX_DIM || height > MAX_DIM) {
            if (width > height) {
              height = Math.round(height * (MAX_DIM / width));
              width = MAX_DIM;
            } else {
              width = Math.round(width * (MAX_DIM / height));
              height = MAX_DIM;
            }
          }

          const tempCanvas = document.createElement('canvas');
          tempCanvas.width = width;
          tempCanvas.height = height;
          const tempCtx = tempCanvas.getContext('2d', { willReadFrequently: true });
          if (!tempCtx) return reject("Không tạo được ngữ cảnh vẽ");
          tempCtx.drawImage(img, 0, 0, width, height);

          const imageData = tempCtx.getImageData(0, 0, width, height);
          const data = imageData.data;

          // --- 1. Fast path: Check existing transparency ---
          let transparentPixelCount = 0;
          for (let i = 3; i < data.length; i += 4) {
            if (data[i] < 50) transparentPixelCount++;
          }
          const hasExistingTransparency = transparentPixelCount > (width * height * 0.10);

          if (hasExistingTransparency) {
            onProgress?.(80, "Ảnh đã có nền trong suốt, đang tối ưu hóa căn giữa...");
            const croppedUrl = cropAndCenterCanvas(data, width, height, tempCanvas);
            resolve(croppedUrl);
            return;
          }

          onProgress?.(30, "Đang định lượng và phân tích màu nền...");

          // --- 2. Advanced Corner-Based Background Detection ---
          // Instead of averaging all border pixels, we sample around the four corners
          // and find the lightest corner as our paper background. This protects against table shadow/vignettes.
          const cornerColors: {r: number, g: number, b: number, luma: number}[] = [];
          const sampleSize = Math.max(5, Math.floor(Math.min(width, height) * 0.04));

          const sampleArea = (startX: number, startY: number) => {
            let sumR = 0, sumG = 0, sumB = 0, count = 0;
            for (let y = startY; y < startY + sampleSize && y < height; y++) {
              for (let x = startX; x < startX + sampleSize && x < width; x++) {
                const idx = (y * width + x) * 4;
                sumR += data[idx];
                sumG += data[idx+1];
                sumB += data[idx+2];
                count++;
              }
            }
            if (count > 0) {
              const r = sumR / count;
              const g = sumG / count;
              const b = sumB / count;
              const luma = 0.299 * r + 0.587 * g + 0.114 * b;
              cornerColors.push({ r, g, b, luma });
            }
          };

          // Top-Left, Top-Right, Bottom-Left, Bottom-Right
          sampleArea(0, 0);
          sampleArea(width - sampleSize, 0);
          sampleArea(0, height - sampleSize);
          sampleArea(width - sampleSize, height - sampleSize);

          // Find the corner with the highest luminance (usually the white paper)
          let bestBg = cornerColors[0];
          for (const c of cornerColors) {
            if (c.luma > bestBg.luma) {
              bestBg = c;
            }
          }

          const avgBg = { r: bestBg.r, g: bestBg.g, b: bestBg.b };
          const avgBgLuma = bestBg.luma;

          const isGreenScreen = avgBg.g > avgBg.r + 25 && avgBg.g > avgBg.b + 25;
          const isBlueScreen = avgBg.b > avgBg.r + 25 && avgBg.b > avgBg.g + 25;

          onProgress?.(50, "Đang phân tích phông nền thông minh...");

          // Base tolerances
          const tolerance = avgBgLuma > 200 ? 50 : (avgBgLuma > 140 ? 40 : 30);

          // helper function to detect background candidate pixel
          const isBgCandidate = (r: number, g: number, b: number) => {
            const luma = 0.299 * r + 0.587 * g + 0.114 * b;
            const diff = Math.max(r, g, b) - Math.min(r, g, b);

            // A. High Saturated/Vibrant Color shield: protect the drawings/creature!
            if (diff > 35 && !isGreenScreen && !isBlueScreen) {
              return false; // Very likely a vibrant paint/color, protect it!
            }

            // B. Chroma green/blue screens
            if (isGreenScreen) {
              return (g > r + 15 && g > b + 15) || (g > 90 && g > r * 1.15 && g > b * 1.15);
            }
            if (isBlueScreen) {
              return (b > r + 15 && b > g + 15) || (b > 90 && b > r * 1.15 && b > g * 1.15);
            }

            // C. standard paper backgrounds
            const dist = Math.sqrt((r - avgBg.r)**2 + (g - avgBg.g)**2 + (b - avgBg.b)**2);
            if (dist < tolerance) return true;

            // Handle light papers with shadow gradients
            if (avgBgLuma > 160) {
              if (luma > 195 && diff < 25) return true;
              if (luma > 175 && diff < 15) return true;
            } else if (avgBgLuma < 50) {
              if (luma < 45 && diff < 15) return true;
            }

            return false;
          };

          // 3. Precompute gradient boundary map to prevent floodfill leak through thin outlines
          const gradientMap = new Uint8Array(width * height);
          for (let y = 1; y < height - 1; y++) {
            for (let x = 1; x < width - 1; x++) {
              const idx = (y * width + x) * 4;
              const idxRight = idx + 4;
              const idxDown = idx + width * 4;

              const gX = Math.abs((data[idxRight] + data[idxRight+1] + data[idxRight+2]) - (data[idx] + data[idx+1] + data[idx+2])) / 3;
              const gY = Math.abs((data[idxDown] + data[idxDown+1] + data[idxDown+2]) - (data[idx] + data[idx+1] + data[idx+2])) / 3;
              
              if (gX > 22 || gY > 22) {
                gradientMap[y * width + x] = 1; // Mark as boundary edge
              }
            }
          }

          // 4. Flood-Fill BFS execution from borders
          const visited = new Uint8Array(width * height);
          const queue: number[] = [];

          // Seed border pixels that match background candidate as floodfill start points
          const seedWidth = Math.max(2, Math.floor(sampleSize * 0.5));
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              if (x < seedWidth || x >= width - seedWidth || y < seedWidth || y >= height - seedWidth) {
                const idx = y * width + x;
                const r = data[idx*4], g = data[idx*4+1], b = data[idx*4+2];
                if (isBgCandidate(r, g, b) && !visited[idx]) {
                  visited[idx] = 1;
                  queue.push(idx);
                }
              }
            }
          }

          let head = 0;
          while (head < queue.length) {
            const currIdx = queue[head++];
            const cx = currIdx % width;
            const cy = Math.floor(currIdx / width);

            // Make background pixel transparent
            data[currIdx * 4 + 3] = 0;

            const neighbors = [
              { x: cx + 1, y: cy },
              { x: cx - 1, y: cy },
              { x: cx, y: cy + 1 },
              { x: cx, y: cy - 1 }
            ];

            for (const n of neighbors) {
              if (n.x >= 0 && n.x < width && n.y >= 0 && n.y < height) {
                const nIdx = n.y * width + n.x;
                if (!visited[nIdx]) {
                  const nr = data[nIdx*4], ng = data[nIdx*4+1], nb = data[nIdx*4+2];
                  // If it's a background candidate and is not a sharp contrast boundary edge, flood!
                  if (isBgCandidate(nr, ng, nb) && gradientMap[nIdx] === 0) {
                    visited[nIdx] = 1;
                    queue.push(nIdx);
                  }
                }
              }
            }
          }

          onProgress?.(70, "Đang phục hồi và làm mịn cơ thể nhân vật...");

          // --- 5. Anti-Hollow Body Protection (Inner Hole Filler) ---
          // Reclaim any transparent pixel that cannot be reached from outer borders
          const reached = new Uint8Array(width * height);
          const reachQueue: number[] = [];

          for (let x = 0; x < width; x++) {
            const top = x;
            if (data[top*4+3] === 0) { reached[top] = 1; reachQueue.push(top); }
            const bot = (height - 1) * width + x;
            if (data[bot*4+3] === 0 && !reached[bot]) { reached[bot] = 1; reachQueue.push(bot); }
          }
          for (let y = 0; y < height; y++) {
            const left = y * width;
            if (data[left*4+3] === 0 && !reached[left]) { reached[left] = 1; reachQueue.push(left); }
            const right = y * width + (width - 1);
            if (data[right*4+3] === 0 && !reached[right]) { reached[right] = 1; reachQueue.push(right); }
          }

          let rHead = 0;
          while (rHead < reachQueue.length) {
            const curr = reachQueue[rHead++];
            const cx = curr % width;
            const cy = Math.floor(curr / width);

            const neighbors = [
              { x: cx + 1, y: cy },
              { x: cx - 1, y: cy },
              { x: cx, y: cy + 1 },
              { x: cx, y: cy - 1 }
            ];

            for (const n of neighbors) {
              if (n.x >= 0 && n.x < width && n.y >= 0 && n.y < height) {
                const nIdx = n.y * width + n.x;
                if (data[nIdx*4+3] === 0 && !reached[nIdx]) {
                  reached[nIdx] = 1;
                  reachQueue.push(nIdx);
                }
              }
            }
          }

          // Restore internal unreached transparent holes back to fully solid
          for (let i = 0; i < width * height; i++) {
            if (data[i*4+3] === 0 && !reached[i]) {
              data[i*4+3] = 255;
            }
          }

          // --- 6. Safety Leakage Check ---
          // If the flood-fill removed way too much (mostly empty transparent) because of border leak,
          // we fall back to a safer direct distance threshold from detected paper color instead of flood-filling.
          let transparentCount = 0;
          for (let i = 3; i < data.length; i += 4) {
            if (data[i] === 0) transparentCount++;
          }
          const isLeaked = transparentCount > (width * height * 0.90);

          if (isLeaked) {
            console.warn("Flood fill leaked! Falling back to safe color distance keying...");
            // Restore original pixels and just apply standard luma keying strictly
            tempCtx.drawImage(img, 0, 0, width, height);
            const freshImageData = tempCtx.getImageData(0, 0, width, height);
            const freshData = freshImageData.data;

            const safeTolerance = tolerance * 0.7; // Tighter tolerance to avoid removing creature body 
            for (let i = 0; i < freshData.length; i += 4) {
              const r = freshData[i];
              const g = freshData[i+1];
              const b = freshData[i+2];
              
              const dist = Math.sqrt((r - avgBg.r)**2 + (g - avgBg.g)**2 + (b - avgBg.b)**2);
              if (dist < safeTolerance) {
                freshData[i+3] = 0;
              }
            }
            // Copy back luma key values
            for (let i = 0; i < data.length; i++) {
              data[i] = freshData[i];
            }
          }

          // --- 7. Clean Stray Dust & Connected Components (Connected Components Filter) ---
          onProgress?.(85, "Đang làm sạch bụi bẩn và tối ưu hóa...");
          const label = new Int32Array(width * height);
          const compQueue = new Int32Array(width * height);
          let currentLabel = 1;
          const labelSizes: { [key: number]: number } = {};

          for (let i = 0; i < width * height; i++) {
            if (data[i * 4 + 3] > 15 && label[i] === 0) {
              let qHead = 0, qTail = 0;
              compQueue[qTail++] = i;
              label[i] = currentLabel;

              while (qHead < qTail) {
                const idx = compQueue[qHead++];
                const cx = idx % width;
                const cy = Math.floor(idx / width);

                const neighbors = [
                  { x: cx + 1, y: cy },
                  { x: cx - 1, y: cy },
                  { x: cx, y: cy + 1 },
                  { x: cx, y: cy - 1 }
                ];

                for (const n of neighbors) {
                  if (n.x >= 0 && n.x < width && n.y >= 0 && n.y < height) {
                    const nIdx = n.y * width + n.x;
                    if (data[nIdx*4+3] > 15 && label[nIdx] === 0) {
                      label[nIdx] = currentLabel;
                      compQueue[qTail++] = nIdx;
                    }
                  }
                }
              }

              labelSizes[currentLabel] = qTail;
              currentLabel++;
            }
          }

          let largestSize = 0;
          for (const size of Object.values(labelSizes)) {
            if (size > largestSize) largestSize = size;
          }

          const keepLabels = new Set<number>();
          for (const [lblStr, size] of Object.entries(labelSizes)) {
            const lbl = parseInt(lblStr);
            if (size === largestSize || size > Math.max(120, largestSize * 0.015)) {
              keepLabels.add(lbl);
            }
          }

          // Erase small dust specks completely
          for (let i = 0; i < width * height; i++) {
            if (label[i] !== 0 && !keepLabels.has(label[i])) {
              data[i * 4 + 3] = 0;
            }
          }

          // --- 8. Smooth Edges & Feathering ---
          onProgress?.(95, "Đang phủ viền mịn màng...");
          const originalData = new Uint8ClampedArray(data);
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              const idx = (y * width + x) * 4;
              const alpha = originalData[idx+3];

              if (alpha > 0 && alpha < 240) {
                let foundOpaque = false;
                let targetR = data[idx];
                let targetG = data[idx+1];
                let targetB = data[idx+2];
                let minDist = Infinity;

                const radius = 2;
                for (let dy = -radius; dy <= radius; dy++) {
                  for (let dx = -radius; dx <= radius; dx++) {
                    const ny = y + dy;
                    const nx = x + dx;
                    if (ny >= 0 && ny < height && nx >= 0 && nx < width) {
                      const nIdx = (ny * width + nx) * 4;
                      if (originalData[nIdx+3] >= 240) {
                        const dist = dx * dx + dy * dy;
                        if (dist < minDist) {
                          minDist = dist;
                          targetR = originalData[nIdx];
                          targetG = originalData[nIdx+1];
                          targetB = originalData[nIdx+2];
                          foundOpaque = true;
                        }
                      }
                    }
                  }
                }

                if (foundOpaque) {
                  data[idx] = targetR;
                  data[idx+1] = targetG;
                  data[idx+2] = targetB;
                }

                if (alpha < 40) {
                  data[idx+3] = 0;
                } else if (alpha < 200) {
                  data[idx+3] = Math.round(alpha * 0.85);
                }
              }
            }
          }

          // Write back processed pixels
          tempCtx.putImageData(imageData, 0, 0);

          // Get clean cropped with high-end canvas Centering
          const centeredUrl = cropAndCenterCanvas(data, width, height, tempCanvas);
          onProgress?.(100, "Tách nền thành công!");
          resolve(centeredUrl);
        };

        img.onerror = () => reject("Không phân tích được định dạng ảnh");
        img.src = e.target?.result as string;
      };
      reader.onerror = () => reject("FileReader error");
      reader.readAsDataURL(workingFile);
    });

  } catch (err) {
    console.error("Gặp sự cố tách nền, hoàn tác nạp ảnh nguyên bản:", err);
    onProgress?.(100, "Hoàn thành!");
    const nativeReader = new FileReader();
    return new Promise((resolve, reject) => {
      nativeReader.onload = (ev) => resolve(ev.target?.result as string);
      nativeReader.onerror = () => reject("Error loading fallback");
      nativeReader.readAsDataURL(file);
    });
  }
};

const cropAndCenterCanvas = (data: Uint8ClampedArray, width: number, height: number, sourceCanvas: HTMLCanvasElement): string => {
  let minX = width, minY = height, maxX = 0, maxY = 0, found = false;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return sourceCanvas.toDataURL('image/png');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (found) {
    const contentWidth = maxX - minX;
    const contentHeight = maxY - minY;
    // Leave a comfortable margin (drawing fits in 450px)
    const size = Math.max(contentWidth, contentHeight);
    const scale = 450 / size;
    const drawWidth = contentWidth * scale;
    const drawHeight = contentHeight * scale;
    const dx = (512 - drawWidth) / 2;
    const dy = (512 - drawHeight) / 2;

    ctx.drawImage(sourceCanvas, minX, minY, contentWidth, contentHeight, dx, dy, drawWidth, drawHeight);
  } else {
    // If empty/fully transparent, fall back to default centered scale
    ctx.drawImage(sourceCanvas, 0, 0, 512, 512);
  }

  return canvas.toDataURL('image/png');
};

export const processImageFallback = async (
  file: File,
  tolerance: number = 145,
  feather: number = 1,
  onProgress?: (percent: number, statusText: string) => void
): Promise<string> => {
  return processImage(file, onProgress);
};

// --- Mobile Upload Component ---
function MobileUpload() {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [animation, setAnimation] = useState("swim");
  const [color, setColor] = useState("#FFFFFF");
  const [sound, setSound] = useState("Sparkle");
  const [status, setStatus] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const [error, setError] = useState("");

  const roomId = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('room') || 'default';
  }, []);

  const handleUpload = async () => {
    if (!file) return;
    setStatus('uploading');
    setError("");

    try {
      let processedFile: File;
      if (file.type.startsWith('video/') || file.type === 'image/gif') {
        // Natively keep original video/gif file and preserve type
        processedFile = file;
      } else {
        // Run high precision automatic background removal client-side on mobile!
        const processedDataUrl = await processImage(file);
        
        // Convert processed base64 data URL back to a File blob
        const resImg = await fetch(processedDataUrl);
        const blob = await resImg.blob();
        processedFile = new File([blob], `char-${Date.now()}.png`, { type: 'image/png' });
      }

      const formData = new FormData();
      formData.append('image', processedFile);
      formData.append('name', name || "Sinh vật mới");
      formData.append('type', animation);
      formData.append('color', color);
      formData.append('sound', sound);
      formData.append('roomId', roomId);

      const response = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });
      const result = await response.json();
      if (result.success) {
        setStatus('success');
        setFile(null);
        setName("");
      } else {
        throw new Error(result.error || "Upload failed");
      }
    } catch (err: any) {
      console.error("Mobile upload processing failed:", err);
      setStatus('error');
      setError(err?.message || "Lỗi xử lý xóa phông ảnh");
    }
  };

  return (
    <div className="min-h-screen bg-[#00B4D8] text-white p-4 flex flex-col items-center justify-start relative overflow-x-hidden">
      {/* Cartoonish Background Image */}
      <div className="absolute inset-0 z-0">
        <img 
          src="https://images.unsplash.com/photo-1551244072-5d12893278ab?auto=format&fit=crop&q=80&w=1000" 
          alt="Cartoonish Ocean" 
          className="w-full h-full object-cover opacity-40"
          referrerPolicy="no-referrer"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#00B4D8]/60 to-[#0077B6]" />
      </div>

      <motion.div 
        initial={{ opacity: 0, scale: 0.9 }} 
        animate={{ opacity: 1, scale: 1 }} 
        className="w-full max-w-md bg-white/20 backdrop-blur-2xl rounded-[50px] border-8 border-white/40 shadow-[0_30px_60px_rgba(0,0,0,0.2)] overflow-hidden relative z-10 mt-6"
      >
        {/* Cartoonish Cover Image */}
        <div className="h-48 w-full relative overflow-hidden">
          <img 
            src="https://images.unsplash.com/photo-1510337550647-e84f83e34178?auto=format&fit=crop&q=80&w=800" 
            alt="Cartoonish Cover" 
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent flex items-end p-8">
            <div>
              <h1 className="text-3xl font-black text-white uppercase tracking-tight leading-none drop-shadow-lg">TÔ MÀU VUI NHỘN</h1>
              <p className="text-yellow-300 text-sm font-black uppercase tracking-widest mt-2 drop-shadow-md">Thế giới sáng tạo của bé</p>
            </div>
          </div>
        </div>

        <div className="p-8">
          {status === 'success' ? (
            <motion.div initial={{ scale: 0.5 }} animate={{ scale: 1 }} className="text-center space-y-8 py-6">
              <div className="w-32 h-32 bg-yellow-400 text-white rounded-full flex items-center justify-center mx-auto mb-4 shadow-2xl border-8 border-white animate-bounce">
                <Sparkles size={64} />
              </div>
              <div className="space-y-3">
                <h2 className="text-4xl font-black text-white uppercase tracking-tight">XONG RỒI!</h2>
                <p className="text-white text-xl font-bold">Nhân vật của bé đang bơi lội vui vẻ rồi đó!</p>
              </div>
              <button 
                onClick={() => setStatus('idle')} 
                className="w-full py-6 bg-pink-500 text-white rounded-[30px] font-black text-2xl shadow-[0_10px_0_rgba(190,24,93,1)] hover:translate-y-1 hover:shadow-[0_5px_0_rgba(190,24,93,1)] active:translate-y-2 active:shadow-none transition-all uppercase border-4 border-white"
              >
                TIẾP TỤC VẼ
              </button>
            </motion.div>
          ) : (
            <div className="space-y-8">
              <div className="space-y-3">
                <label className="text-sm font-black text-white uppercase tracking-widest ml-2">Tên của bé là gì?</label>
                <input 
                  type="text" 
                  value={name} 
                  onChange={(e) => setName(e.target.value)} 
                  placeholder="Ví dụ: Bé Na Xinh Đẹp" 
                  className="w-full bg-white/20 border-4 border-white/30 rounded-[25px] px-6 py-5 text-white placeholder:text-white/40 focus:outline-none focus:border-yellow-400 focus:bg-white/30 transition-all font-black text-xl" 
                />
              </div>

              <div className="space-y-3">
                <label className="text-sm font-black text-white uppercase tracking-widest ml-2">Bé muốn nhân vật làm gì?</label>
                <div className="grid grid-cols-3 gap-3 max-h-48 overflow-y-auto pr-2 custom-scrollbar">
                  {Object.keys(ANIMATION_PRESETS).map((p) => (
                    <button
                      key={p}
                      onClick={() => setAnimation(p)}
                      className={`py-4 px-2 rounded-[20px] text-xs font-black uppercase transition-all border-4 ${
                        animation === p 
                        ? 'bg-yellow-400 border-white text-blue-900 shadow-lg scale-105' 
                        : 'bg-white/10 border-white/10 text-white/50 hover:bg-white/20'
                      }`}
                    >
                      {ANIMATION_PRESETS[p].label.split(' ')[0]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <label className="text-sm font-black text-white uppercase tracking-widest ml-2 flex items-center gap-2">
                  <Palette size={16} /> Chọn màu sắc
                </label>
                <div className="flex flex-wrap gap-3 p-4 bg-white/10 rounded-[25px] border-4 border-white/20">
                  {['#ffffff', '#ff4d4d', '#4dff4d', '#4d4dff', '#ffff4d', '#ff4dff', '#4dffff', '#ffa500'].map((c) => (
                    <button
                      key={c}
                      onClick={() => setColor(c)}
                      className={`w-10 h-10 rounded-full border-4 transition-all ${
                        color === c ? 'border-yellow-400 scale-125 shadow-lg' : 'border-white/40 hover:scale-110'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <label className="text-sm font-black text-white uppercase tracking-widest ml-2 flex items-center gap-2">
                  <Volume2 size={16} /> Chọn âm thanh
                </label>
                <div className="grid grid-cols-3 gap-2 p-4 bg-white/10 rounded-[25px] border-4 border-white/20">
                  {Object.keys(PRESET_SOUNDS).map((s) => (
                    <button
                      key={s}
                      onClick={() => {
                        setSound(s);
                        new Audio(PRESET_SOUNDS[s]).play().catch(() => {});
                      }}
                      className={`py-3 rounded-xl text-[10px] font-black uppercase transition-all border-2 ${
                        sound === s 
                        ? 'bg-yellow-400 border-white text-blue-900 shadow-md' 
                        : 'bg-white/5 border-white/10 text-white/50 hover:bg-white/10'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <label className="text-sm font-black text-white uppercase tracking-widest ml-2">Chụp ảnh hoặc Tải video/GIF vẽ sẵn</label>
                <div className="relative group">
                  <input 
                    type="file" 
                    accept="image/*,video/*,image/gif,image/heic,image/heif,.heic,.heif" 
                    onChange={(e) => setFile(e.target.files?.[0] || null)} 
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" 
                  />
                  <div className={`w-full h-52 border-4 border-dashed rounded-[40px] flex flex-col items-center justify-center transition-all ${
                    file 
                    ? 'border-green-400 bg-green-400/20' 
                    : 'border-white/30 group-hover:border-white/60 bg-white/10'
                  }`}>
                    {file ? (
                      <div className="text-center px-6">
                        <div className="w-16 h-16 bg-green-400 rounded-full flex items-center justify-center mx-auto mb-4 border-4 border-white shadow-lg">
                          <Plus className="text-white rotate-45" size={32} />
                        </div>
                        <p className="text-white font-black text-lg truncate max-w-[250px]">{file.name}</p>
                        <p className="text-sm text-white/60 mt-2 font-bold uppercase tracking-widest">Bấm để tải tệp khác</p>
                      </div>
                    ) : (
                      <>
                        <div className="w-20 h-20 bg-white/20 rounded-full flex items-center justify-center mb-4 group-hover:scale-110 transition-transform border-4 border-white/30">
                          <Plus className="text-white" size={48} />
                        </div>
                        <p className="text-white font-black text-sm uppercase tracking-widest text-center px-6">BẤM ĐỂ CHỤP HOẶC TẢI VIDEO/ẢNH</p>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {status === 'error' && (
                <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-white text-sm font-black text-center bg-red-500 py-3 rounded-2xl border-4 border-white shadow-lg">
                  {error}
                </motion.p>
              )}

              <button 
                onClick={handleUpload} 
                disabled={!file || status === 'uploading'} 
                className={`w-full py-6 rounded-[30px] font-black text-3xl shadow-[0_10px_0_rgba(2,132,199,1)] transition-all uppercase tracking-tight border-4 border-white ${
                  !file || status === 'uploading' 
                  ? 'bg-slate-400 text-white/50 cursor-not-allowed shadow-none translate-y-2' 
                  : 'bg-blue-500 text-white hover:translate-y-1 hover:shadow-[0_5px_0_rgba(2,132,199,1)] active:translate-y-2 active:shadow-none'
                }`}
              >
                {status === 'uploading' ? 'ĐANG GỬI...' : 'THẢ VÀO BIỂN!'}
              </button>
            </div>
          )}
        </div>
      </motion.div>

      {/* Footer Info */}
      <p className="mt-8 text-white font-black text-xs uppercase tracking-[0.3em] relative z-10 drop-shadow-md">
        MAGIC OCEAN &bull; 2026
      </p>
    </div>
  );
}

// --- Main App Component ---

function MagicOceanApp() {
  const [localAnimals, setLocalAnimals] = useState<Record<string, LocalAnimal>>({});
  const [currentBgIndex, setCurrentBgIndex] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [isTheaterMode, setIsTheaterMode] = useState(false);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [isLicenseValid, setIsLicenseValid] = useState(false);
  const [gameStarted, setGameStarted] = useState(false);
  const [toast, setToast] = useState<{ message: string, type: 'error' | 'info' | 'success' } | null>(null);
  const [roomId] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('room') || 'default';
  });
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [ws, setWs] = useState<WebSocket | null>(null);

  // --- Camera Motion Tracking States & Refs ---
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedVideoDevice, setSelectedVideoDevice] = useState<string>('');
  const [cameraThreshold, setCameraThreshold] = useState<number>(30); // Difference threshold (0-255)
  const [cameraGridThreshold, setCameraGridThreshold] = useState<number>(3); // Percent triggers (1-100)
  const [cameraMirror, setCameraMirror] = useState<boolean>(true);
  const [cameraDisplayMode, setCameraDisplayMode] = useState<'hidden' | 'feed' | 'motion'>('feed');
  const [cameraMargins, setCameraMargins] = useState<{ top: number, bottom: number, left: number, right: number }>({
    top: 5, bottom: 5, left: 5, right: 5
  });
  const [showCameraConfig, setShowCameraConfig] = useState(false);
  const [motionGridCols] = useState(24);
  const [motionGridRows] = useState(18);
  const [motionGrid, setMotionGrid] = useState<boolean[][]>([]); // Grid states

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevFrameRef = useRef<Uint8ClampedArray | null>(null);
  const lastCameraCheckTimeRef = useRef<number>(0);
  const cellLastTriggeredRef = useRef<Record<string, number>>({});

  // --- Boss States ---
  const [boss, setBoss] = useState<{
    active: boolean;
    image: string;
    x: number;
    y: number;
    vx: number;
    vy: number;
    health: number;
    maxHealth: number;
    timeRemaining: number;
    isDefeated: boolean;
    bobOffset: number;
    wiggleOffset: number;
  }>(() => {
    const saved = localStorage.getItem('boss_image');
    return {
      active: false,
      image: saved || DEFAULT_BOSS_IMAGE,
      x: window.innerWidth / 2,
      y: window.innerHeight / 3,
      vx: 1.5,
      vy: 0.8,
      health: 100,
      maxHealth: 100,
      timeRemaining: 60,
      isDefeated: false,
      bobOffset: Math.random() * 100,
      wiggleOffset: Math.random() * 100
    };
  });

  const [pcBackgrounds, setPcBackgrounds] = useState<Background[]>([]);
  const isCalibLoadedRef = useRef(false);

  // --- Capture / Save Screenshot Physically (Requirement 6) ---
  const captureScreenshot = async () => {
    if (!canvasRef.current) {
       showToast("Không tìm thấy màn hình đại dương để chụp!", "error");
       return;
    }
    try {
      showToast("Đang ghi lại khoảnh khắc đại dương...", "info");
      const dataUrl = canvasRef.current.toDataURL('image/png');
      const filename = `ocean-snapshot-${Date.now()}.png`;

      const res = await fetch('/api/screenshots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: dataUrl, filename })
      });
      const result = await res.json();
      if (result.success) {
        showToast(`Ảnh chụp màn hình thành công! Đã lưu tại save/screenshots/${filename}`, "success");
        new Audio(PRESET_SOUNDS['Chime'] || '').play().catch(() => {});
      } else {
        throw new Error(result.error);
      }
    } catch {
      showToast("Lỗi lưu ảnh chụp màn hình cục bộ.", "error");
    }
  };

  // --- Dynamic Loader for PC Files: Backgrounds, Sounds & Videos (Requirement 3) ---
  useEffect(() => {
    const loadPcAssets = async () => {
      try {
        const bgRes = await fetch('/api/assets/backgrounds');
        if (bgRes.ok) {
          const bgList = await bgRes.json() as string[];
          const vidRes = await fetch('/api/assets/videos');
          const vidList = vidRes.ok ? (await vidRes.json() as string[]) : [];
          
          const bgAssets: Background[] = [
            ...bgList.map((url, i) => ({ id: 1000 + i, type: 'image' as const, url })),
            ...vidList.map((url, i) => ({ id: 2000 + i, type: 'video' as const, url }))
          ];
          if (bgAssets.length > 0) {
            setPcBackgrounds(bgAssets);
          }
        }
      } catch (err) {
        console.warn("Failed to load local PC backgrounds & videos:", err);
      }

      try {
        const sfxRes = await fetch('/api/assets/sounds');
        if (sfxRes.ok) {
          const list = await sfxRes.json() as string[];
          if (list && list.length > 0) {
            list.forEach(url => {
              const filename = url.split('/').pop() || "";
              const rawName = filename.replace(/\.[^/.]+$/, "");
              const cleanName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
              PRESET_SOUNDS[cleanName] = url;
            });
          }
        }
      } catch (err) {
        console.warn("Failed to load local PC sounds:", err);
      }
    };
    loadPcAssets();
  }, []);

  // --- Load Camera Calibration from camera/calibration.json (Requirement 7) ---
  useEffect(() => {
    const loadCalibrationAndSettings = async () => {
      try {
        const res = await fetch('/api/camera/calibration');
        if (res.ok) {
          const data = await res.json();
          if (data) {
            if (typeof data.top === 'number') setCameraMargins({ top: data.top, bottom: data.bottom, left: data.left, right: data.right });
            if (typeof data.threshold === 'number') setCameraThreshold(data.threshold);
            if (typeof data.gridThreshold === 'number') setCameraGridThreshold(data.gridThreshold);
            if (typeof data.mirror === 'boolean') setCameraMirror(data.mirror);
            if (data.displayMode) setCameraDisplayMode(data.displayMode);
          }
        }
      } catch (err) {
        console.warn("Failed to load camera/calibration.json:", err);
      } finally {
        isCalibLoadedRef.current = true;
      }
    };
    loadCalibrationAndSettings();
  }, []);

  // --- Auto-Save Calibration to camera/calibration.json whenever margins or settings change ---
  useEffect(() => {
    const saveCalibration = async () => {
      try {
        await fetch('/api/camera/calibration', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            top: cameraMargins.top,
            bottom: cameraMargins.bottom,
            left: cameraMargins.left,
            right: cameraMargins.right,
            threshold: cameraThreshold,
            gridThreshold: cameraGridThreshold,
            mirror: cameraMirror,
            displayMode: cameraDisplayMode
          })
        });
      } catch (err) {
        console.error("Failed to save camera calibration:", err);
      }
    };

    if (isCalibLoadedRef.current) {
      saveCalibration();
    }
  }, [cameraMargins, cameraThreshold, cameraGridThreshold, cameraMirror, cameraDisplayMode]);


  const [bossImageObj, setBossImageObj] = useState<HTMLImageElement | null>(null);
  const [bossAlertActive, setBossAlertActive] = useState(false);
  const [nextBossTimer, setNextBossTimer] = useState(600); // 10 minutes (600s)

  const bossRef = useRef({
    x: window.innerWidth / 2,
    y: window.innerHeight / 3,
    vx: 1.5,
    vy: 0.8,
    bobOffset: Math.random() * 100,
    wiggleOffset: Math.random() * 100
  });

  const shakeRef = useRef(0);
  const damageTextsRef = useRef<{ x: number; y: number; text: string; life: number; vy: number }[]>([]);
  const ripplesRef = useRef<{ x: number; y: number; radius: number; maxRadius: number; opacity: number }[]>([]);

  // --- Toast Helper ---
  const showToast = useCallback((message: string, type: 'error' | 'info' | 'success' = 'info') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 5000);
  }, []);

  // --- Boss Operations ---
  const spawnBoss = useCallback(() => {
    setNextBossTimer(600);
    setBoss(prev => {
      if (prev.active) return prev;
      
      showToast("⚠️ BÁO ĐỘNG: QUÁI VẬT KHỔNG LỒ XUẤT HIỆN! ⚠️", "error");
      setBossAlertActive(true);
      setTimeout(() => setBossAlertActive(false), 5000);

      new Audio(PRESET_SOUNDS['Sparkle']).play().catch(() => {});

      const customBossImage = localStorage.getItem('boss_image') || DEFAULT_BOSS_IMAGE;
      const randX = Math.random() * (window.innerWidth - 300) + 150;
      const randY = Math.random() * (window.innerHeight - 300) + 150;

      bossRef.current = {
        x: randX,
        y: randY,
        vx: (Math.random() - 0.5) * 4 || 2,
        vy: (Math.random() - 0.5) * 2 || 1,
        bobOffset: Math.random() * 100,
        wiggleOffset: Math.random() * 100
      };

      return {
        ...prev,
        active: true,
        image: customBossImage,
        x: randX,
        y: randY,
        vx: bossRef.current.vx,
        vy: bossRef.current.vy,
        health: 100,
        maxHealth: 100,
        timeRemaining: 60,
        isDefeated: false,
        bobOffset: bossRef.current.bobOffset,
        wiggleOffset: bossRef.current.wiggleOffset
      };
    });
  }, [showToast]);

  const triggerWipeAndRespawn = useCallback(async () => {
    const list = Object.values(localAnimals) as LocalAnimal[];
    await db.animals.where('roomId').equals(roomId).delete();
    
    new Audio(PRESET_SOUNDS['Pop']).play().catch(() => {});
    showToast("Boss dã phẫn nộ quét phông sạch sinh linh! Đại dương đang tái tạo...", "error");

    for (let j = 0; j < 3; j++) {
      setTimeout(() => {
        for (let i = 0; i < 40; i++) {
          const angle = Math.random() * Math.PI * 2;
          const speed = 2 + Math.random() * 8;
          particlesRef.current.push({
            x: Math.random() * window.innerWidth,
            y: Math.random() * window.innerHeight,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            size: 3 + Math.random() * 8,
            color: '#ef4444',
            life: 0.8,
            opacity: 1.0
          });
        }
      }, j * 200);
    }

    setTimeout(async () => {
      for (const a of list) {
        await db.animals.add({
          name: a.name,
          type: a.type,
          color: a.color,
          image: a.image,
          sound: a.sound,
          x: 100 + Math.random() * (window.innerWidth - 200),
          y: 100 + Math.random() * (window.innerHeight - 200),
          vx: (Math.random() - 0.5) * 4,
          vy: (Math.random() - 0.5) * 4,
          isExploding: false,
          explosionStartTime: null,
          uid: a.uid || 'local-user',
          createdAt: Date.now(),
          respawnCount: 0,
          roomId,
          distortion: a.distortion,
          animationType: a.animationType || 'swim',
          flipX: a.flipX || false
        });
      }
      showToast("Kỳ tích xuất hiện! Các sinh vật đã hồi sinh an lành!", "success");
      new Audio(PRESET_SOUNDS['Magic']).play().catch(() => {});
    }, 1500);
  }, [localAnimals, roomId, showToast]);

  const handleBossUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    showToast("Đang xử lý ảnh Boss: Xóa nền AI cực kỳ mịn màng...", "info");
    try {
      const processed = await processImage(file, (percent, text) => {
        console.log(`[Boss AI Loading] ${percent}%: ${text}`);
      });
      localStorage.setItem('boss_image', processed);
      setBoss(prev => ({
        ...prev,
        image: processed
      }));
      showToast("Tải ảnh Boss xóa nền thành công rộng rãi!", "success");
    } catch (err) {
      console.error(err);
      showToast("Lỗi xử lý tách nền ảnh Boss.", "error");
    }
  };

  const handleResetBoss = () => {
    localStorage.removeItem('boss_image');
    setBoss(prev => ({
      ...prev,
      image: DEFAULT_BOSS_IMAGE
    }));
    showToast("Đã khôi phục ảnh Boss mặc định!", "success");
  };

  const handleSpawnBossImmediate = () => {
    spawnBoss();
    setShowAdminPanel(false);
  };

  // Load boss image object
  useEffect(() => {
    const img = new Image();
    img.src = boss.image;
    img.onload = () => {
      setBossImageObj(img);
    };
    img.onerror = () => {
      console.warn("Failed to load boss image, falling back to default");
      const fallback = new Image();
      fallback.src = DEFAULT_BOSS_IMAGE;
      fallback.onload = () => {
        setBossImageObj(fallback);
      };
      fallback.src = DEFAULT_BOSS_IMAGE;
    };
  }, [boss.image]);

  // 1-second interval timers for boss mechanics
  useEffect(() => {
    const timer = setInterval(() => {
      // 1. Tick active boss
      setBoss(prev => {
        if (!prev.active) return prev;
        
        const nextTime = Math.max(0, prev.timeRemaining - 1);
        if (nextTime === 0 && !prev.isDefeated) {
          triggerWipeAndRespawn();
          return { ...prev, active: false };
        }
        return { ...prev, timeRemaining: nextTime };
      });

      // 2. Tick spawn countdown
      setNextBossTimer(prev => {
        if (prev <= 1) {
          spawnBoss();
          return 600;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [triggerWipeAndRespawn, spawnBoss]);

  // --- WebSocket Connection ---
  useEffect(() => {
    let socket: WebSocket | null = null;
    let reconnectTimeout: any = null;

    // Detect if running on a local LAN or localhost offline environment
    const isLocalOrLAN = 
      window.location.hostname === 'localhost' || 
      window.location.hostname === '127.0.0.1' || 
      window.location.hostname === '[::1]' ||
      /^192\.168\./.test(window.location.hostname) || 
      /^10\./.test(window.location.hostname) || 
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(window.location.hostname);

    const connect = () => {
      // Directives: "gỡ toàn bộ websocket online", "không dùng wss", "chỉ dùng local state hoặc local websocket nội bộ LAN"
      // If we are on an online non-local/non-LAN cloud page, do not connect to external/online WS at all.
      if (!isLocalOrLAN) {
        console.log("[WS] Online cloud domain detected. Running in purely offline local state mode, WebSocket client disabled.");
        return;
      }

      // Avoid "wss" entirely. Use only traditional "ws" protocol for pure LAN / local offline setup.
      const protocol = 'ws:';
      const wsUrl = `${protocol}//${window.location.host}`;
      console.log(`[WS] Connecting offline LAN websocket: ${wsUrl}`);

      try {
        socket = new WebSocket(wsUrl);
        
        socket.onopen = () => {
          console.log(`[WS] Connected successfully to local LAN/localhost server: ${wsUrl}`);
        };

        socket.onmessage = async (event) => {
          try {
            const message = JSON.parse(event.data);
            console.log(`[WS] Received message:`, message);
            
            if (message.type === 'NEW_CHARACTER') {
              const char = message.data;
              console.log(`[WS] New character for room: ${char.roomId} (Current room: ${roomId})`);
              if (char.roomId !== roomId) {
                console.log(`[WS] Room mismatch, ignoring.`);
                return;
              }
              
              // Save to DB so it persists and syncs to local state
              try {
                console.log(`[WS] Saving character to DB:`, char.name);
                await db.animals.add({
                  name: char.name,
                  type: char.type,
                  color: char.color,
                  image: char.image,
                  sound: char.sound || 'Sparkle',
                  x: Math.random() * window.innerWidth,
                  y: Math.random() * window.innerHeight,
                  vx: (Math.random() - 0.5) * 2,
                  vy: (Math.random() - 0.5) * 2,
                  isExploding: false,
                  explosionStartTime: null,
                  uid: 'remote-user',
                  createdAt: Date.now(),
                  respawnCount: 0,
                  roomId: char.roomId,
                  distortion: 1,
                  animationType: char.type,
                  flipX: false
                });
                showToast(`Nhân vật "${char.name}" vừa gia nhập đại dương!`, "success");
              } catch (dbErr) {
                console.error("Failed to save character to DB:", dbErr);
                showToast("Lỗi khi lưu nhân vật mới", "error");
              }
            }
          } catch (e) {
            console.error("Failed to parse WebSocket message:", e);
          }
        };

        socket.onclose = () => {
          console.log(`[WS] Disconnected. Reconnecting in 5s...`);
          reconnectTimeout = setTimeout(connect, 5000);
        };

        socket.onerror = (err) => {
          console.error("WebSocket connection error on LAN/localhost. Check if server is running:", err);
          socket?.close();
        };

        setWs(socket);
      } catch (error) {
        console.error("[WS] WebSocket construction failed. Running in standalone local state:", error);
      }
    };

    connect();

    return () => {
      if (socket) socket.close();
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
    };
  }, [showToast, roomId]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageCache = useRef<Record<string, HTMLImageElement>>({});
  const offscreenCanvases = useRef<Record<string, HTMLCanvasElement>>({});
  const lastFrameTime = useRef<number>(0);
  const lastClickTimeRef = useRef<number>(0);
  const requestRef = useRef<number>(null);
  const particlesRef = useRef<Particle[]>([]);

  // Dexie Live Queries
  const animalsFromDb = useLiveQuery(() => db.animals.where('roomId').equals(roomId).toArray(), [roomId]);
  const customBackgrounds = useLiveQuery(() => db.backgrounds.toArray()) || [];
  const treasures = useLiveQuery(() => db.treasures.where('roomId').equals(roomId).toArray(), [roomId]) || [];
  const sounds = useLiveQuery(() => db.sounds.toArray()) || [];

  // --- Hydrate DB from PC Progress file save/players/progress_{roomId}.json on start (Requirement 5) ---
  useEffect(() => {
    const bootstrapFromPCFile = async () => {
      try {
        const res = await fetch(`/api/save/players/${roomId}`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.animals) {
            const count = await db.animals.where('roomId').equals(roomId).count();
            if (count === 0) {
              console.log("Hydrating IndexedDB state from save/players physical file for room:", roomId);
              for (const anim of data.animals) {
                const { id, ...cleanAnim } = anim;
                await db.animals.add(cleanAnim);
              }
              if (data.treasures) {
                for (const tr of data.treasures) {
                  const { id, ...cleanTr } = tr;
                  await db.treasures.add(cleanTr);
                }
              }
              if (data.backgrounds) {
                for (const bg of data.backgrounds) {
                  const { id, ...cleanBg } = bg;
                  const exists = await db.backgrounds.where('url').equals(cleanBg.url).first();
                  if (!exists) {
                    await db.backgrounds.add(cleanBg);
                  }
                }
              }
            }
          }
        }
      } catch (err) {
        console.warn("Failed to bootstrap from player progress file:", err);
      }
    };
    bootstrapFromPCFile();
  }, [roomId]);

  // --- Auto-Save Game Progress state to save/players/progress_{roomId}.json (Requirement 5) ---
  useEffect(() => {
    if (!animalsFromDb || !treasures) return;
    
    // Check if we are ready
    const saveProgress = async () => {
      try {
        await fetch(`/api/save/players/${roomId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            animals: animalsFromDb,
            treasures: treasures,
            backgrounds: customBackgrounds,
            timestamp: Date.now()
          })
        });
      } catch (err) {
        console.error("Failed to save player progress to PC file:", err);
      }
    };

    const timer = setTimeout(saveProgress, 3500);
    return () => clearTimeout(timer);
  }, [animalsFromDb, treasures, customBackgrounds, roomId]);

  const bgmRef = useRef<Howl | null>(null);
  const lastBgmUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const activeBgm = sounds.find(s => s.type === 'bgm');
    if (activeBgm) {
      if (lastBgmUrlRef.current !== activeBgm.url) {
        if (bgmRef.current) {
          bgmRef.current.stop();
          bgmRef.current.unload();
        }
        bgmRef.current = new Howl({
          src: [activeBgm.url],
          loop: true,
          volume: 0.3,
          html5: true
        });
        lastBgmUrlRef.current = activeBgm.url;
      }

      if (gameStarted) {
        if (bgmRef.current && !bgmRef.current.playing()) {
          bgmRef.current.play();
        }
      } else {
        if (bgmRef.current) {
          bgmRef.current.stop();
        }
      }
    } else {
      if (bgmRef.current) {
        bgmRef.current.stop();
        bgmRef.current.unload();
        bgmRef.current = null;
      }
      lastBgmUrlRef.current = null;
    }
    return () => {
      if (bgmRef.current) {
        bgmRef.current.stop();
      }
    };
  }, [sounds, gameStarted]);

  const allBackgrounds = useMemo(() => {
    const base = pcBackgrounds.length > 0 ? pcBackgrounds : BACKGROUNDS;
    return [...base, ...customBackgrounds];
  }, [pcBackgrounds, customBackgrounds]);

  // Sync DB animals to local state with extra properties
  useEffect(() => {
    if (!animalsFromDb) return;

    setLocalAnimals(prev => {
      const next: Record<string, LocalAnimal> = { ...prev };
      const dbIds = new Set(animalsFromDb.map(a => a.id?.toString()));

      // Remove old ones
      Object.keys(next).forEach(id => {
        if (!dbIds.has(id)) delete next[id];
      });

      // Add/Update
      animalsFromDb.forEach(data => {
        const id = data.id!.toString();
        const existing = prev[id];
        
        let x = data.x;
        let y = data.y;
        let vx = data.vx;
        let vy = data.vy;

        if (existing) {
          // Only overwrite local positions/velocities when a life cycle transition happens
          const dbExplosionChanged = data.isExploding !== existing.isExploding;
          const dbRespawnStartTimeChanged = data.respawnStartTime !== existing.respawnStartTime;
          const dbRespawnCountChanged = data.respawnCount !== existing.respawnCount;

          if (dbExplosionChanged || dbRespawnStartTimeChanged || dbRespawnCountChanged) {
            x = data.x;
            y = data.y;
            vx = data.vx;
            vy = data.vy;
          } else {
            x = existing.x;
            y = existing.y;
            vx = existing.vx;
            vy = existing.vy;
          }
        }

        next[id] = {
          ...data,
          id: id as any,
          x,
          y,
          vx,
          vy,
          bobOffset: existing?.bobOffset || Math.random() * Math.PI * 2,
          wiggleOffset: existing?.wiggleOffset || Math.random() * Math.PI * 2,
          lastUpdate: Date.now(),
          hatchProgress: existing?.hatchProgress ?? 0,
          bubbles: existing?.bubbles || [],
          currentScaleX: existing?.currentScaleX || (vx > 0 ? 1 : -1),
          distortion: existing?.distortion || 0,
          animationPhase: existing?.animationPhase || Math.random() * Math.PI * 2,
          scaredTime: existing?.scaredTime,
          retractedTime: existing?.retractedTime,
          glowTime: existing?.glowTime,
          interactionCount: existing?.interactionCount || 0,
        };
      });
      return next;
    });
  }, [animalsFromDb]);

  // --- Fullscreen Listener ---
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // --- Background Rotation ---
  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentBgIndex(prev => (prev + 1) % allBackgrounds.length);
    }, BG_ROTATION_INTERVAL);
    return () => clearInterval(interval);
  }, [allBackgrounds.length]);

  // --- Canvas Rendering ---
  const animate = useCallback((time: number) => {
    if (!canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d', { alpha: true });
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    let deltaTime = time - lastFrameTime.current;
    if (lastFrameTime.current === 0 || deltaTime > 100) {
      deltaTime = 16.66;
    }
    lastFrameTime.current = time;

    const canvas = canvasRef.current;
    const width = canvas.width;
    const height = canvas.height;

    ctx.clearRect(0, 0, width, height);

    // Apply camera shaking translation
    ctx.save();
    if (shakeRef.current > 0.1) {
      const dx = (Math.random() - 0.5) * shakeRef.current;
      const dy = (Math.random() - 0.5) * shakeRef.current;
      ctx.translate(dx, dy);
      shakeRef.current *= 0.88; // Decays over time
    }

    // Particles
    ctx.save();
    for (let i = particlesRef.current.length - 1; i >= 0; i--) {
      const p = particlesRef.current[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.05;
      p.life -= (deltaTime / 1000);
      p.opacity = Math.max(0, p.life);
      if (p.life <= 0) {
        particlesRef.current.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      let fillColor = p.color;
      if (p.color.startsWith('#')) {
        const r = parseInt(p.color.slice(1, 3), 16);
        const g = parseInt(p.color.slice(3, 5), 16);
        const b = parseInt(p.color.slice(5, 7), 16);
        fillColor = `rgba(${r}, ${g}, ${b}, ${p.opacity})`;
      }
      
      if (p.size < 5) {
        ctx.shadowBlur = 15 * p.life;
        ctx.shadowColor = 'white';
      } else {
        ctx.shadowBlur = 5 * p.life;
        ctx.shadowColor = p.color;
      }
      
      ctx.fillStyle = fillColor;
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Treasures
    treasures.forEach(t => {
      ctx.save();
      ctx.translate(t.x, t.y + Math.sin(time * 0.002) * 10);
      ctx.fillStyle = t.type === 'gold' ? '#fbbf24' : t.type === 'silver' ? '#94a3b8' : '#818cf8';
      ctx.fillRect(-30, -30, 60, 60);
      ctx.restore();
    });

    // --- Draw Ocean Boss ---
    if (boss.active && bossImageObj) {
      const b = bossRef.current;
      b.x += b.vx * (deltaTime / 16);
      b.y += b.vy * (deltaTime / 16);
      b.bobOffset += 0.03;
      b.wiggleOffset += 0.04;

      const bMargin = 150;
      if (b.x < bMargin) { b.x = bMargin; b.vx *= -1; }
      else if (b.x > width - bMargin) { b.x = width - bMargin; b.vx *= -1; }
      if (b.y < bMargin) { b.y = bMargin; b.vy *= -1; }
      else if (b.y > height - bMargin) { b.y = height - bMargin; b.vy *= -1; }

      const bBob = Math.sin(b.bobOffset) * 25;
      const bWiggle = Math.sin(b.wiggleOffset) * 0.15;
      const bScaleX = b.vx > 0 ? 1 : -1;

      // Draw shadow
      ctx.save();
      ctx.translate(b.x, b.y + bBob + 180);
      ctx.scale(2.2 * bScaleX, 0.4);
      ctx.globalAlpha = 0.15;
      ctx.fillStyle = 'black';
      ctx.beginPath();
      ctx.arc(0, 0, 80, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Draw body
      ctx.save();
      ctx.translate(b.x, b.y + bBob);
      ctx.scale(2.2 * bScaleX, 2.2);
      ctx.rotate(bWiggle);
      
      if (boss.isDefeated) {
        ctx.shadowBlur = 40;
        ctx.shadowColor = 'gold';
        ctx.globalAlpha = 0.5;
      } else {
        ctx.shadowBlur = 25;
        ctx.shadowColor = '#ef4444';
      }

      ctx.drawImage(bossImageObj, -64, -64, 128, 128);
      ctx.restore();

      // Label and mini-health bar above head
      ctx.save();
      ctx.font = 'bold 15px Inter, sans-serif';
      ctx.fillStyle = '#f87171';
      ctx.textAlign = 'center';
      ctx.shadowBlur = 4;
      ctx.shadowColor = 'black';
      ctx.fillText("QUÁI VẬT ĐẠI DƯƠNG (BOSS)", b.x, b.y + bBob - 140);
      
      const barW = 120;
      const barH = 8;
      const barX = b.x - barW / 2;
      const barY = b.y + bBob - 130;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(barX, barY, barW, barH);
      const healthPct = boss.health / boss.maxHealth;
      ctx.fillStyle = healthPct > 0.5 ? '#10b981' : healthPct > 0.2 ? '#f59e0b' : '#ef4444';
      ctx.fillRect(barX, barY, barW * healthPct, barH);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.strokeRect(barX, barY, barW, barH);
      ctx.restore();
    }

    // Animals
    (Object.values(localAnimals) as LocalAnimal[]).forEach(animal => {
      const isVideo = animal.image.startsWith('data:video/') || 
                      animal.image.endsWith('.mp4') || 
                      animal.image.endsWith('.webm') || 
                      animal.image.endsWith('.mov') || 
                      animal.image.match(/\.(mp4|webm|mov|avi)($|\?)/i) !== null;

      if (isVideo) {
        if (!animal.videoElement) {
          const v = document.createElement('video');
          v.src = animal.image;
          v.loop = true;
          v.muted = true;
          v.playsInline = true;
          v.setAttribute('playsinline', 'true');
          v.setAttribute('webkit-playsinline', 'true');
          v.crossOrigin = "anonymous";
          v.onerror = () => {
            console.warn("Failed to load video, falling back to default image:", animal.id);
            if (!imageCache.current[animal.id]) {
              const fallback = new Image();
              fallback.src = DEFAULT_BOSS_IMAGE;
              fallback.onload = () => {
                imageCache.current[animal.id] = fallback;
              };
            }
          };
          v.play().catch((e) => console.log("Video auto play prevented:", e));
          animal.videoElement = v;
        }
      } else {
        if (!imageCache.current[animal.id]) {
          const img = new Image();
          img.src = animal.image;
          img.onload = () => {
            imageCache.current[animal.id] = img;
          };
          img.onerror = () => {
            console.error("Failed to load animal image, falling back to default:", animal.id);
            img.src = DEFAULT_BOSS_IMAGE;
          };
          return;
        }
      }

      const img = isVideo ? null : imageCache.current[animal.id];
      const now = Date.now();

      const isWaitingToRespawn = animal.isExploding && animal.respawnStartTime && (now - animal.respawnStartTime >= EXPLOSION_DURATION);

      if (animal.isExploding && animal.respawnStartTime) {
        const elapsed = now - animal.respawnStartTime;
        if (elapsed > RESPAWN_DELAY) {
          animal.isExploding = false;
          animal.vx = (Math.random() - 0.5) * 4;
          animal.vy = (Math.random() - 0.5) * 4;
          // Ensure it has a non-zero facing
          if (Math.abs(animal.vx) < 0.5) {
            animal.vx = (Math.random() < 0.5 ? 1 : -1) * 1.5;
          }
          animal.distortion = 0;
          animal.hatchProgress = 1; 
          animal.interactionCount = 0; // Reset interaction count on respawn!

          db.animals.update(Number(animal.id), {
            isExploding: false,
            explosionStartTime: null,
            respawnStartTime: null,
            vx: animal.vx,
            vy: animal.vy,
            distortion: 0,
            createdAt: Date.now()
          });
          
          for (let i = 0; i < 30; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 2 + Math.random() * 4;
            particlesRef.current.push({
              x: animal.x, y: animal.y, 
              vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
              size: 2 + Math.random() * 3, color: '#ffffff', life: 0.5, opacity: 0.8
            });
          }
          new Audio(PRESET_SOUNDS['Pop']).play().catch(() => {});
        }
      }

      if (!animal.isExploding) {
        const isScared = animal.scaredTime && (now - animal.scaredTime < 2500);
        const isRetracted = animal.retractedTime && (now - animal.retractedTime < 3000);
        const isGlowing = animal.glowTime && (now - animal.glowTime < 1500);

        if (isRetracted) {
          animal.vx *= 0.8;
          animal.vy *= 0.8;
          if (Math.abs(animal.vx) < 0.1) animal.vx = 0;
          if (Math.abs(animal.vy) < 0.1) animal.vy = 0;
        } else if (isScared) {
          // Fleeing is high speed, preserving the scare direction
          const scareDirX = Math.sign(animal.vx) || (Math.random() < 0.5 ? 1 : -1);
          const scareDirY = Math.sign(animal.vy) || (Math.random() < 0.5 ? 1 : -1);
          animal.vx = scareDirX * Math.max(3.0, Math.abs(animal.vx) - 0.1);
          animal.vy = scareDirY * Math.max(1.0, Math.abs(animal.vy) - 0.1);
          animal.vy += (Math.random() - 0.5) * 0.1;
        } else {
          // Scientific physical movement:
          // Keep current horizontal swimming facing (left/right) so fish do not flip/swim backwards mid-screen!
          const currentFacing = Math.sign(animal.vx) || (Math.random() < 0.5 ? 1 : -1);

          // Force vx to have a minimum forward velocity to keep swimming in its current direction
          if (Math.sign(animal.vx) !== currentFacing || Math.abs(animal.vx) < 1.0) {
            animal.vx = currentFacing * 1.5;
          }

          // Separation behavior: primarily adjusts vy, and only adjusts vx if it does not cause a direction reversal
          const separationRadius = 150;
          const separationStrength = 0.08;
          const otherAnimals = Object.values(localAnimals) as LocalAnimal[];
          
          otherAnimals.forEach(other => {
            if (other.id === animal.id || other.isExploding) return;
            const dx = animal.x - other.x;
            const dy = animal.y - other.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < separationRadius * separationRadius) {
              const dist = Math.sqrt(distSq) || 1;
              const force = (separationRadius - dist) / separationRadius;
              
              const pullX = (dx / dist) * force * separationStrength;
              // Guard horizontal pull to prevent switching facing mid-screen
              if (Math.sign(animal.vx + pullX) === currentFacing) {
                animal.vx += pullX;
              }
              animal.vy += (dy / dist) * force * separationStrength;
            }
          });

          // Wandering: vertical bobbing wandering, minor forward acceleration change
          animal.vy += (Math.random() - 0.5) * 0.06;
          
          const accelX = (Math.random() - 0.5) * 0.04;
          if (Math.sign(animal.vx + accelX) === currentFacing) {
            animal.vx += accelX;
          }

          // Bound normal swimming speed smoothly
          const absVx = Math.abs(animal.vx);
          if (absVx < 1.0) {
            animal.vx = currentFacing * 1.0;
          } else if (absVx > 2.5) {
            animal.vx = currentFacing * 2.5;
          }

          if (Math.abs(animal.vy) > 1.2) {
            animal.vy = Math.sign(animal.vy) * 1.2;
          }
        }

        const speed = Math.sqrt(animal.vx * animal.vx + animal.vy * animal.vy);
        const maxSpeed = isScared ? 8 : 3;
        if (speed > maxSpeed && maxSpeed > 0) {
          animal.vx = (animal.vx / speed) * maxSpeed;
          animal.vy = (animal.vy / speed) * maxSpeed;
        }

        animal.x += animal.vx * (deltaTime / 16);
        animal.y += animal.vy * (deltaTime / 16);
        
        const animationSpeedMultiplier = isRetracted ? 0.2 : isScared ? 2.5 : 1.0;
        animal.bobOffset += (0.05 + Math.abs(animal.vy) * 0.02) * animationSpeedMultiplier;
        animal.wiggleOffset += (0.12 + Math.abs(animal.vx) * 0.04) * animationSpeedMultiplier;
        animal.animationPhase += (0.05 + Math.abs(animal.vx + animal.vy) * 0.01) * animationSpeedMultiplier;
        animal.distortion = Math.min(1, animal.distortion + deltaTime / (5 * 60 * 1000));

        const targetScaleX = animal.vx > 0 ? 1 : -1;
        if (!isRetracted) {
          animal.currentScaleX += (targetScaleX - animal.currentScaleX) * 0.1;
        }

        // Bounding collision checks: only turn around horizontally when hitting the screen edge fully!
        const margin = 100;
        if (animal.x < margin) { 
          animal.x = margin; 
          animal.vx = Math.abs(animal.vx); // Swam up to left, turn completely to the right
        } else if (animal.x > width - margin) { 
          animal.x = width - margin; 
          animal.vx = -Math.abs(animal.vx); // Swam up to right, turn completely to the left
        }
        
        if (animal.y < margin) { 
          animal.y = margin; 
          animal.vy = Math.abs(animal.vy); 
        } else if (animal.y > height - margin) { 
          animal.y = height - margin; 
          animal.vy = -Math.abs(animal.vy); 
        }

        if (isGlowing) {
          if (Math.random() < 0.3) {
            const angle = Math.random() * Math.PI * 2;
            const dist = Math.random() * 50;
            particlesRef.current.push({
              x: animal.x + Math.cos(angle) * dist,
              y: animal.y + Math.sin(angle) * dist,
              vx: (Math.random() - 0.5) * 1.5,
              vy: -0.5 - Math.random() * 1.5,
              size: 2 + Math.random() * 4,
              color: animal.color || '#00f2fe',
              life: 0.6 + Math.random() * 0.4,
              opacity: 0.9
            });
          }
        }

        const bubbleChance = isScared ? 0.3 : 0.05;
        if (Math.random() < bubbleChance) {
          animal.bubbles.push({
            x: animal.x - (animal.vx * 15),
            y: animal.y + (Math.random() - 0.5) * 20,
            size: (isScared ? 3.5 : 2) + Math.random() * 4,
            opacity: 0.7,
            speed: (isScared ? 1.5 : 0.5) + Math.random() * 1
          });
        }
        animal.bubbles.forEach((b, i) => {
          b.y -= b.speed;
          b.opacity -= 0.01;
          if (b.opacity <= 0) animal.bubbles.splice(i, 1);
        });
      }

      if (animal.hatchProgress < 1) {
        animal.hatchProgress += deltaTime / HATCH_DURATION;
        if (animal.hatchProgress > 1) animal.hatchProgress = 1;
      }

      ctx.save();
      animal.bubbles.forEach(b => {
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${b.opacity})`;
        ctx.fill();
      });
      ctx.restore();

      ctx.save();
      const bob = Math.sin(animal.bobOffset) * 15;
      const wiggle = Math.sin(animal.wiggleOffset) * 0.1;
      const gallopRot = Math.sin(animal.bobOffset * 2) * 0.05;
      const gallopX = Math.cos(animal.bobOffset * 2) * 5;
      const scale = animal.hatchProgress;
      
      const isCurrentlyExploding = animal.isExploding && animal.explosionStartTime && (now - animal.explosionStartTime < EXPLOSION_DURATION);

      if (isWaitingToRespawn) {
        const elapsed = now - animal.respawnStartTime!;
        const isBubblePhase = elapsed >= RESPAWN_DELAY - BUBBLE_DURATION;
        
        if (isBubblePhase) {
          const bubbleElapsed = elapsed - (RESPAWN_DELAY - BUBBLE_DURATION);
          const bubbleProgress = Math.min(bubbleElapsed / BUBBLE_DURATION, 1);
          
          ctx.save();
          ctx.translate(animal.x + gallopX, animal.y + bob);
          
          ctx.save();
          ctx.scale(bubbleProgress * animal.currentScaleX, bubbleProgress);
          ctx.globalAlpha = 0.4 + 0.6 * bubbleProgress;
          if (isVideo) {
            const video = animal.videoElement;
            if (video && video.readyState >= 2) {
              const oCanvas = offscreenCanvases.current[animal.id];
              if (oCanvas) {
                ctx.drawImage(oCanvas, -128, -128, 256, 256);
              } else {
                ctx.drawImage(video, -128, -128, 256, 256);
              }
            }
          } else {
            if (img) ctx.drawImage(img, -128, -128, 256, 256);
          }
          ctx.restore();
          
          ctx.beginPath();
          ctx.arc(0, 0, 140 * bubbleProgress, 0, Math.PI * 2);
          const bubbleGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, 140 * bubbleProgress);
          bubbleGrad.addColorStop(0, 'rgba(255, 255, 255, 0.1)');
          bubbleGrad.addColorStop(0.8, 'rgba(255, 255, 255, 0.2)');
          bubbleGrad.addColorStop(1, 'rgba(255, 255, 255, 0.5)');
          ctx.fillStyle = bubbleGrad;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
          ctx.lineWidth = 2;
          ctx.fill();
          ctx.stroke();
          
          ctx.beginPath();
          ctx.ellipse(-40, -40, 30, 15, -Math.PI/4, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
          ctx.fill();
          
          if (Math.random() < 0.1) {
            particlesRef.current.push({
              x: animal.x + (Math.random() - 0.5) * 160,
              y: animal.y + (Math.random() - 0.5) * 160,
              vx: 0, vy: -0.5, size: 2 + Math.random() * 3, color: '#ffffff', life: 1.0, opacity: 0.5
            });
          }
          
          ctx.restore();
        }
        return;
      }

      const renderX = isCurrentlyExploding && animal.oldX !== undefined ? animal.oldX : animal.x;
      const renderY = isCurrentlyExploding && animal.oldY !== undefined ? animal.oldY : animal.y;

      ctx.save();
      ctx.translate(renderX + gallopX, renderY + bob + 80);
      const shadowSquash = 1 + Math.sin(animal.bobOffset * 2) * 0.1;
      ctx.scale(scale * animal.currentScaleX * (1/shadowSquash), scale * 0.3 * shadowSquash);
      ctx.globalAlpha = 0.1 * scale;
      ctx.fillStyle = 'black';
      ctx.beginPath();
      ctx.arc(0, 0, 60, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      
      ctx.translate(renderX + gallopX, renderY + bob);
      
      ctx.save();
      const isScared = animal.scaredTime && (now - animal.scaredTime < 2500);
      const isRetracted = animal.retractedTime && (now - animal.retractedTime < 3000);
      const isGlowing = animal.glowTime && (now - animal.glowTime < 1500);

      if (isCurrentlyExploding) {
        const elapsed = now - animal.explosionStartTime!;
        const progress = Math.min(elapsed / EXPLOSION_DURATION, 1);
        const explosionScale = 1 + progress * 0.8;
        ctx.scale(explosionScale * animal.currentScaleX, explosionScale);
        ctx.globalAlpha = 1 - progress;
        ctx.shadowBlur = 20 * (1 - progress);
        ctx.shadowColor = 'white';
      } else {
        let curScaleX = scale * animal.currentScaleX;
        let curScaleY = scale;

        if (isRetracted) {
          curScaleX *= 0.65;
          curScaleY *= 0.65;
        } else if (isGlowing) {
          const glowPulse = 1 + Math.sin(time * 0.02) * 0.12;
          curScaleX *= glowPulse;
          curScaleY *= glowPulse;
        } else if (isScared) {
          curScaleX *= 1.15;
          curScaleY *= 0.85;
        }

        ctx.scale(curScaleX, curScaleY);
        ctx.globalAlpha = scale;

        if (isGlowing) {
          ctx.shadowBlur = 40;
          ctx.shadowColor = animal.color || '#00e5ff';
        } else if (scale < 1) {
          ctx.shadowBlur = 15 * (1 - scale);
          ctx.shadowColor = animal.color || 'white';
        }
      }
      
      ctx.rotate(wiggle + gallopRot);
      const animType = animal.animationType || 'swim';
      let bendX = 0, bendY = 0, rotation = 0, scaleY = 1, scaleX = 1;

      switch(animType) {
        case 'swim':
          bendX = Math.sin(time * 0.005 + animal.bobOffset) * 0.2;
          rotation = Math.atan2(animal.vy, Math.abs(animal.vx) + 0.1) * 0.4;
          break;
        case 'wiggle':
          bendX = Math.sin(time * 0.008) * 0.3;
          scaleY = 1 + Math.sin(time * 0.01) * 0.1;
          break;
        case 'walk':
          const walkCycle = Math.sin(time * 0.01);
          bendY = Math.abs(walkCycle) * 0.1;
          rotation = walkCycle * 0.05;
          break;
        case 'jump':
          const jumpCycle = Math.sin(time * 0.005);
          if (jumpCycle > 0) bendY = -jumpCycle * 0.2;
          scaleY = 1 - Math.abs(bendY);
          break;
        case 'float':
          bendX = Math.cos(time * 0.002) * 0.1;
          bendY = Math.sin(time * 0.002) * 0.1;
          rotation = Math.sin(time * 0.001) * 0.1;
          break;
        case 'spin':
          rotation = time * 0.005;
          break;
        case 'crawl':
          bendX = Math.sin(time * 0.01) * 0.1;
          bendY = Math.abs(Math.sin(time * 0.01)) * 0.05;
          break;
        case 'fly':
          scaleY = 1 + Math.sin(time * 0.02) * 0.3;
          bendY = Math.sin(time * 0.01) * 0.1;
          break;
        case 'bounce':
          scaleY = 1 + Math.abs(Math.sin(time * 0.01)) * 0.4;
          scaleX = 1 / scaleY;
          break;
        case 'shake':
          bendX = (Math.random() - 0.5) * 0.1;
          bendY = (Math.random() - 0.5) * 0.1;
          break;
        case 'wave':
          rotation = Math.sin(time * 0.01) * 0.3;
          break;
        case 'pulse':
          const p = 1 + Math.sin(time * 0.01) * 0.2;
          scaleX = p; scaleY = p;
          break;
      }

      ctx.rotate(rotation);
      ctx.transform(1, bendY, bendX * (animal.currentScaleX > 0 ? -1 : 1), 1, 0, 0);
      ctx.scale(scaleX, scaleY);

      const isUploadedCharacter = animal.image.startsWith('data:') || animal.image.includes('/data/characters/');
      if (animal.color && animal.color.toUpperCase() !== '#FFFFFF' && animal.color !== '#4F46E5' && !isUploadedCharacter) {
        // Calculate hue rotation relative to a red base (0 deg)
        // Note: This is an approximation. 
        // For drawings, hue-rotate shifts all colors.
        const r = parseInt(animal.color.slice(1, 3), 16) / 255;
        const g = parseInt(animal.color.slice(3, 5), 16) / 255;
        const b = parseInt(animal.color.slice(5, 7), 16) / 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        let h = 0;
        if (max !== min) {
          const d = max - min;
          if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
          else if (max === g) h = (b - r) / d + 2;
          else h = (r - g) / d + 4;
          h /= 6;
        }
        const hue = Math.round(h * 360);
        ctx.filter = `hue-rotate(${hue}deg) saturate(1.2)`;
      }

      if (isVideo) {
        if (!animal.videoElement) {
          const v = document.createElement('video');
          v.src = animal.image;
          v.loop = true;
          v.muted = true;
          v.playsInline = true;
          v.setAttribute('playsinline', 'true');
          v.setAttribute('webkit-playsinline', 'true');
          // Add crossOrigin to prevent canvas taint if it is served from server
          v.crossOrigin = "anonymous";
          v.play().catch((e) => console.log("Video auto play prevented:", e));
          animal.videoElement = v;
        }
        
        const video = animal.videoElement;
        if (video && video.readyState >= 2) {
          const id = animal.id;
          if (!offscreenCanvases.current[id]) {
            offscreenCanvases.current[id] = document.createElement('canvas');
          }
          const oCanvas = offscreenCanvases.current[id];
          oCanvas.width = 128;
          oCanvas.height = 128;
          const oCtx = oCanvas.getContext('2d', { willReadFrequently: true });
          if (oCtx) {
            oCtx.drawImage(video, 0, 0, 128, 128);
            const imgData = oCtx.getImageData(0, 0, 128, 128);
            const data = imgData.data;

            // Sample the 4 corners of the frame
            const cornerIdxs = [
              0, // Top-left
              (128 - 1) * 4, // Top-right
              (128 * (128 - 1)) * 4, // Bottom-left
              (128 * 128 - 1) * 4 // Bottom-right
            ];
            
            let avgR = 0, avgG = 0, avgB = 0;
            for (const idx of cornerIdxs) {
              avgR += data[idx];
              avgG += data[idx + 1];
              avgB += data[idx + 2];
            }
            avgR = Math.round(avgR / 4);
            avgG = Math.round(avgG / 4);
            avgB = Math.round(avgB / 4);

            // Detect typical backdrops (green screen, blue screen, white, black)
            const isGreenBackdrop = avgG > avgR + 15 && avgG > avgB + 15;
            const isBlueBackdrop = avgB > avgR + 15 && avgB > avgG + 15;
            const isWhiteBackdrop = avgR > 210 && avgG > 210 && avgB > 210;
            const isBlackBackdrop = avgR < 45 && avgG < 45 && avgB < 45;

            let toleranceVal = 55;
            if (isGreenBackdrop || isBlueBackdrop) toleranceVal = 75;
            else if (isWhiteBackdrop) toleranceVal = 50;
            else if (isBlackBackdrop) toleranceVal = 40;

            for (let i = 0; i < data.length; i += 4) {
              const r = data[i];
              const g = data[i + 1];
              const b = data[i + 2];

              // Color distance
              const dist = Math.sqrt((r - avgR) ** 2 + (g - avgG) ** 2 + (b - avgB) ** 2);
              let shouldClean = dist < toleranceVal;

              if (!shouldClean) {
                if (isGreenBackdrop && g > r + 15 && g > b + 15) {
                  shouldClean = true;
                } else if (isBlueBackdrop && b > r + 15 && b > g + 15) {
                  shouldClean = true;
                } else if (isWhiteBackdrop && r > 215 && g > 215 && b > 215) {
                  shouldClean = true;
                } else if (isBlackBackdrop && r < 40 && g < 40 && b < 40) {
                  shouldClean = true;
                }
              }

              if (shouldClean) {
                data[i + 3] = 0;
              } else if (dist < toleranceVal + 15) {
                // Smooth edges feathered transitions
                const edgeRatio = (dist - toleranceVal) / 15;
                data[i + 3] = Math.min(data[i + 3], Math.round(edgeRatio * 255));
              }
            }
            
            oCtx.putImageData(imgData, 0, 0);
            ctx.drawImage(oCanvas, -64, -64, 128, 128);
          } else {
            ctx.drawImage(video, -64, -64, 128, 128);
          }
        }
      } else {
        if (img) {
          ctx.drawImage(img, -64, -64, 128, 128);
        } else {
          const fallbackImg = imageCache.current[animal.id];
          if (fallbackImg) {
            ctx.drawImage(fallbackImg, -64, -64, 128, 128);
          }
        }
      }
      ctx.restore();

      if (animal.name) {
        ctx.font = 'bold 14px Inter, sans-serif';
        ctx.fillStyle = 'white';
        ctx.textAlign = 'center';
        ctx.shadowBlur = 4;
        ctx.shadowColor = 'black';
        ctx.fillText(animal.name, 0, -80);
        ctx.shadowBlur = 0;
      }

      if (isRetracted) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(0, 0, 75, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.6)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.restore();
      }

      if (animal.hatchProgress < 1) {
        ctx.beginPath();
        ctx.arc(0, 0, 80, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.5 * (1 - animal.hatchProgress)})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    });

    // Draw Rising Combat Floating Text indicators
    ctx.save();
    for (let i = damageTextsRef.current.length - 1; i >= 0; i--) {
      const dt = damageTextsRef.current[i];
      dt.y += dt.vy;
      dt.life -= deltaTime / 1000;
      if (dt.life <= 0) {
        damageTextsRef.current.splice(i, 1);
        continue;
      }
      ctx.font = 'bold 22px Inter, sans-serif';
      ctx.fillStyle = `rgba(239, 68, 68, ${dt.life})`;
      ctx.textAlign = 'center';
      
      // Shadow stroke for clear visibility on dark background
      ctx.strokeStyle = `rgba(0, 0, 0, ${dt.life * 0.8})`;
      ctx.lineWidth = 4;
      ctx.strokeText(dt.text, dt.x, dt.y);
      ctx.fillText(dt.text, dt.x, dt.y);
    }
    ctx.restore();

    // Draw and Update water ripples
    ctx.save();
    for (let i = ripplesRef.current.length - 1; i >= 0; i--) {
      const r = ripplesRef.current[i];
      r.radius += 2.0 * (deltaTime / 16.66);
      r.opacity -= 0.015 * (deltaTime / 16.66);
      if (r.opacity <= 0 || r.radius >= r.maxRadius) {
        ripplesRef.current.splice(i, 1);
        continue;
      }
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(172, 224, 239, ${r.opacity})`;
      ctx.lineWidth = 3 * r.opacity;
      ctx.stroke();

      if (r.radius > 20) {
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.radius - 20, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(0, 180, 216, ${r.opacity * 0.4})`;
        ctx.lineWidth = 1.5 * r.opacity;
        ctx.stroke();
      }
    }
    ctx.restore();

    // Restore for outer camera shake save
    ctx.restore();

    requestRef.current = requestAnimationFrame(animate);
  }, [localAnimals, treasures]);

  useEffect(() => {
    requestRef.current = requestAnimationFrame(animate);
    return () => { if (requestRef.current) cancelAnimationFrame(requestRef.current); };
  }, [animate]);

  useEffect(() => {
    const handleResize = () => {
      if (canvasRef.current) {
        canvasRef.current.width = window.innerWidth;
        canvasRef.current.height = window.innerHeight;
      }
    };
    window.addEventListener('resize', handleResize);
    handleResize();
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // --- Camera Device Enumeration ---
  useEffect(() => {
    const listDevices = async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devices.filter(d => d.kind === 'videoinput');
        setVideoDevices(videoInputs);
        if (videoInputs.length > 0 && !selectedVideoDevice) {
          setSelectedVideoDevice(videoInputs[0].deviceId);
        }
      } catch (err) {
        console.error("Error listing camera devices:", err);
      }
    };

    if (isCameraActive) {
      listDevices();
    }
  }, [isCameraActive]);

  // --- Start & Stop Camera Stream ---
  useEffect(() => {
    let activeStream: MediaStream | null = null;

    const startCamera = async () => {
      if (!isCameraActive || !videoRef.current) return;
      
      try {
        const constraints: MediaStreamConstraints = {
          video: selectedVideoDevice 
            ? { deviceId: { exact: selectedVideoDevice }, width: { ideal: 320 }, height: { ideal: 240 } }
            : { width: { ideal: 320 }, height: { ideal: 240 } }
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        activeStream = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(e => console.error("Error playing video:", e));
        }
        showToast("Đã kết nối camera cảm biến thành công!", "success");
        
        // Re-enumerate to get friendly names if permission was just granted
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devices.filter(d => d.kind === 'videoinput');
        setVideoDevices(videoInputs);
      } catch (err) {
        console.error("Error opening camera:", err);
        showToast("Không thể khởi động camera. Vui lòng cấp quyền truy cập camera.", "error");
        setIsCameraActive(false);
      }
    };

    startCamera();

    return () => {
      if (activeStream) {
        activeStream.getTracks().forEach(track => track.stop());
      }
    };
  }, [isCameraActive, selectedVideoDevice]);

  // --- High-Performance Camera Motion Processing Engine ---
  useEffect(() => {
    if (!isCameraActive) return;

    let animFrameId: number;
    const processWidth = 160;
    const processHeight = 120;
    const cameraCanvas = document.createElement('canvas');
    cameraCanvas.width = processWidth;
    cameraCanvas.height = processHeight;
    const cameraCtx = cameraCanvas.getContext('2d', { willReadFrequently: true });

    const processFrame = () => {
      if (!isCameraActive) return;
      animFrameId = requestAnimationFrame(processFrame);

      const video = videoRef.current;
      if (!video || !cameraCtx || video.readyState !== video.HAVE_ENOUGH_DATA) return;

      const now = Date.now();
      // Tick at ~30 FPS to be highly responsive yet light on CPU
      if (now - lastCameraCheckTimeRef.current < 33) return;
      lastCameraCheckTimeRef.current = now;

      // Draw video frame to small offscreen canvas
      cameraCtx.drawImage(video, 0, 0, processWidth, processHeight);
      const imgData = cameraCtx.getImageData(0, 0, processWidth, processHeight);
      const data = imgData.data;

      if (!prevFrameRef.current || prevFrameRef.current.length !== data.length) {
        prevFrameRef.current = new Uint8ClampedArray(data);
        return;
      }

      const prevData = prevFrameRef.current;
      
      // Margins calculations
      const leftBoundary = Math.floor(processWidth * (cameraMargins.left / 100));
      const rightBoundary = Math.floor(processWidth * (1 - cameraMargins.right / 100));
      const topBoundary = Math.floor(processHeight * (cameraMargins.top / 100));
      const bottomBoundary = Math.floor(processHeight * (1 - cameraMargins.bottom / 100));

      const activeW = rightBoundary - leftBoundary;
      const activeH = bottomBoundary - topBoundary;

      if (activeW <= 10 || activeH <= 10) return;

      // Set up simple motion detection grid counts
      const gridCounts = Array.from({ length: motionGridRows }, () => new Array(motionGridCols).fill(0));
      const cellPixWidth = activeW / motionGridCols;
      const cellPixHeight = activeH / motionGridRows;

      // Create an array to visualize active motion areas in UI or offscreen canvas if requested
      let motionCtx: CanvasRenderingContext2D | null = null;
      if (cameraDisplayMode === 'motion' && cameraCanvasRef.current) {
        const dCanvas = cameraCanvasRef.current;
        dCanvas.width = processWidth;
        dCanvas.height = processHeight;
        motionCtx = dCanvas.getContext('2d');
        if (motionCtx) {
          // Fill background with black
          motionCtx.fillStyle = 'rgba(15, 23, 42, 0.9)';
          motionCtx.fillRect(0, 0, processWidth, processHeight);
        }
      } else if (cameraDisplayMode === 'feed' && cameraCanvasRef.current && video) {
        const dCanvas = cameraCanvasRef.current;
        dCanvas.width = processWidth;
        dCanvas.height = processHeight;
        const dCtx = dCanvas.getContext('2d');
        if (dCtx) {
          dCtx.save();
          if (cameraMirror) {
            dCtx.translate(processWidth, 0);
            dCtx.scale(-1, 1);
          }
          dCtx.drawImage(video, 0, 0, processWidth, processHeight);
          dCtx.restore();
          
          // Draw bounding box margin lines
          dCtx.strokeStyle = 'rgba(239, 68, 68, 0.8)'; // Red active margins
          dCtx.lineWidth = 1;
          dCtx.strokeRect(leftBoundary, topBoundary, activeW, activeH);
        }
      }

      // Single pass pixel comparison
      const thresholdSq = cameraThreshold * cameraThreshold;
      for (let y = topBoundary; y < bottomBoundary; y++) {
        for (let x = leftBoundary; x < rightBoundary; x++) {
          const idx = (y * processWidth + x) * 4;
          const r0 = prevData[idx], g0 = prevData[idx+1], b0 = prevData[idx+2];
          const r1 = data[idx], g1 = data[idx+1], b1 = data[idx+2];

          // Euclidean color distance
          const distSq = (r1 - r0)**2 + (g1 - g0)**2 + (b1 - b0)**2;
          
          if (distSq > thresholdSq) {
            // This is a motion pixel!
            const rx = (x - leftBoundary) / activeW;
            const ry = (y - topBoundary) / activeH;
            
            const cx = Math.floor(rx * motionGridCols);
            const cy = Math.floor(ry * motionGridRows);

            if (cx >= 0 && cx < motionGridCols && cy >= 0 && cy < motionGridRows) {
              gridCounts[cy][cx]++;
            }

            // Draw motion voxel if in 'motion' viewing mode
            if (motionCtx) {
              motionCtx.fillStyle = '#10b981'; // vibrant neon green
              const visualX = cameraMirror ? (processWidth - x - 1) : x;
              motionCtx.fillRect(visualX, y, 1, 1);
            }
          }
        }
      }

      // Draw margins on motion mode too
      if (motionCtx) {
        motionCtx.strokeStyle = '#3b82f6'; // Neon blue Calibration box
        motionCtx.lineWidth = 1;
        const drawL = cameraMirror ? (processWidth - rightBoundary) : leftBoundary;
        motionCtx.strokeRect(drawL, topBoundary, activeW, activeH);
      }

      // Update previous data
      prevData.set(data);

      const pixelsPerCell = cellPixWidth * cellPixHeight;
      const curMotionGrid = Array.from({ length: motionGridRows }, () => new Array(motionGridCols).fill(false));

      for (let cy = 0; cy < motionGridRows; cy++) {
        for (let cx = 0; cx < motionGridCols; cx++) {
          const motionPct = (gridCounts[cy][cx] / pixelsPerCell) * 100;
          if (motionPct > cameraGridThreshold) {
            curMotionGrid[cy][cx] = true;
            
            const cellKey = `${cx}_${cy}`;
            const lastTrig = cellLastTriggeredRef.current[cellKey] || 0;
            // Cooldown of 400ms per cell prevents firing click floods
            if (now - lastTrig > 400) {
              cellLastTriggeredRef.current[cellKey] = now;

              const rx = (cx + 0.5) / motionGridCols;
              const ry = (cy + 0.5) / motionGridRows;

              const finalRx = cameraMirror ? (1 - rx) : rx;

              const screenX = finalRx * window.innerWidth;
              const screenY = ry * window.innerHeight;

              // Fire interaction
              interactAtCoordinate(screenX, screenY);
            }
          }
        }
      }

      setMotionGrid(curMotionGrid);
    };

    animFrameId = requestAnimationFrame(processFrame);

    return () => {
      cancelAnimationFrame(animFrameId);
    };
  }, [isCameraActive, selectedVideoDevice, cameraThreshold, cameraGridThreshold, cameraMirror, cameraDisplayMode, cameraMargins]);

  const handleBackgroundUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    for (const file of Array.from(files) as any[]) {
      if (file.size > 100 * 1024 * 1024) { showToast("Tệp quá lớn. Vui lòng chọn tệp dưới 100MB.", "error"); continue; }
      const reader = new FileReader();
      reader.onload = async (event) => {
        const url = event.target?.result as string;
        const type = file.type.startsWith('video/') ? 'video' : 'image';
        try {
          const id = await db.backgrounds.add({ type, url });
          showToast(`Đã thêm ${type === 'video' ? 'video' : 'hình'} nền mới!`, 'success');
          const allBgs = [...BACKGROUNDS, ...customBackgrounds, { type, url, id }];
          setCurrentBgIndex(allBgs.length - 1);
        } catch (err) {
          console.error("Upload background failed:", err);
          showToast("Không thể tải lên hình nền.", "error");
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const interactAtCoordinate = async (x: number, y: number) => {
    if (showCreateModal) return;

    // --- Interact with active Boss first ---
    if (boss.active && !boss.isDefeated) {
      const bx = bossRef.current.x;
      const bBob = Math.sin(bossRef.current.bobOffset) * 25;
      const by = bossRef.current.y + bBob;
      
      const dx = x - bx;
      const dy = y - by;
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      if (dist < 150) {
        const nextHealth = Math.max(0, boss.health - 5);
        new Audio(PRESET_SOUNDS['Sparkle']).play().catch(() => {});
        new Audio(PRESET_SOUNDS['Pop']).play().catch(() => {});

        // Trigger dynamic screen shake
        shakeRef.current = 12;

        // Push rising damage indicator bubble
        damageTextsRef.current.push({
          x,
          y: y - 20,
          text: "-5 HP",
          life: 1.0,
          vy: -1.8
        });

        // Flashy spark particles at hit origin
        for (let i = 0; i < 20; i++) {
          const angle = Math.random() * Math.PI * 2;
          const speed = 2 + Math.random() * 6;
          particlesRef.current.push({
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 1,
            size: 2 + Math.random() * 4,
            color: '#f43f5e',
            life: 0.5,
            opacity: 1.0
          });
        }

        if (nextHealth === 0) {
          setBoss(prev => ({ ...prev, health: 0, isDefeated: true }));
          showToast("🎉 CHIẾN THẮNG! Bạn đã đánh bại Quái Vật Đại Dương!", "success");
          new Audio(PRESET_SOUNDS['Magic']).play().catch(() => {});
          new Audio(PRESET_SOUNDS['Sparkle']).play().catch(() => {});

          for (let i = 0; i < 85; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 3 + Math.random() * 12;
            particlesRef.current.push({
              x: bx,
              y: by,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              size: 4 + Math.random() * 8,
              color: '#eab308',
              life: 1.2,
              opacity: 1.0
            });
          }

          setTimeout(() => {
            setBoss(prev => ({ ...prev, active: false, isDefeated: false }));
          }, 1500);
        } else {
          setBoss(prev => ({ ...prev, health: nextHealth }));
        }
        return;
      }
    }

    const hitTreasure = treasures.find(t => Math.sqrt((x - t.x) ** 2 + (y - t.y) ** 2) < 50);
    if (hitTreasure) {
      await db.treasures.delete(hitTreasure.id!);
      showToast(`Đã thu thập kho báu ${hitTreasure.type}!`, "success");
      return;
    }

    // Spawn a water ripple on any interaction
    ripplesRef.current.push({
      x,
      y,
      radius: 5,
      maxRadius: 80 + Math.random() * 30,
      opacity: 0.8
    });

    const hitAnimal = (Object.values(localAnimals) as LocalAnimal[])
      .reverse()
      .find(a => {
        const isCurrentlyExploding = a.isExploding && (Date.now() - (a.explosionStartTime || 0) < EXPLOSION_DURATION);
        if (isCurrentlyExploding) return false;
        const bob = Math.sin(a.bobOffset) * 10;
        const dx = x - a.x;
        const dy = y - (a.y + bob);
        return Math.sqrt(dx * dx + dy * dy) < 70;
      });

    if (hitAnimal) {
      const typeLower = hitAnimal.type.toLowerCase();
      const animTypeLower = (hitAnimal.animationType || '').toLowerCase();
      
      const isFish = typeLower.includes('fish') || typeLower.includes('cá') || animTypeLower === 'swim' || animTypeLower === 'swim-fast';
      const isTurtle = typeLower.includes('turtle') || typeLower.includes('rùa') || animTypeLower === 'crawl' || animTypeLower === 'walk' || animTypeLower === 'crawl';
      const isJellyfish = typeLower.includes('jelly') || typeLower.includes('sứa') || animTypeLower === 'wiggle' || animTypeLower === 'pulse';

      const animIdStr = hitAnimal.id!.toString();
      const nowMs = Date.now();

      // "né 1 lần thôi. qua lần 2 nó phải chết như phiên bản trước đây"
      const interCount = hitAnimal.interactionCount || 0;

      if (
        interCount >= 1 || 
        (!isFish && !isTurtle && !isJellyfish)
      ) {
        triggerExplosion(animIdStr);
        return;
      }

      if (isFish) {
        // "chạm cá → chạy mất"
        const dx = hitAnimal.x - x;
        const dy = (hitAnimal.y + Math.sin(hitAnimal.bobOffset) * 10) - y;
        const length = Math.sqrt(dx * dx + dy * dy) || 1;
        const runVx = (dx / length) * 11;
        const runVy = (dy / length) * 11;

        setLocalAnimals(prev => {
          if (!prev[animIdStr]) return prev;
          return {
            ...prev,
            [animIdStr]: {
              ...prev[animIdStr],
              scaredTime: nowMs,
              interactionCount: 1, // First tap dodge registered
              vx: runVx,
              vy: runVy,
              currentScaleX: runVx > 0 ? 1 : -1
            }
          };
        });

        for (let i = 0; i < 15; i++) {
          const angle = Math.random() * Math.PI * 2;
          const speed = 1 + Math.random() * 4;
          particlesRef.current.push({
            x: hitAnimal.x,
            y: hitAnimal.y,
            vx: -runVx * 0.4 + Math.cos(angle) * speed,
            vy: -runVy * 0.4 + Math.sin(angle) * speed,
            size: 2 + Math.random() * 3,
            color: '#e0f2fe',
            life: 0.5,
            opacity: 0.8
          });
        }

        new Audio(PRESET_SOUNDS['Sparkle']).play().catch(() => {});
        showToast(`🐟 ${hitAnimal.name} hoảng sợ phóng vút đi!`, 'info');

      } else if (isTurtle) {
        // "chạm rùa → rụt đầu"
        setLocalAnimals(prev => {
          if (!prev[animIdStr]) return prev;
          return {
            ...prev,
            [animIdStr]: {
              ...prev[animIdStr],
              retractedTime: nowMs,
              interactionCount: 1, // First tap dodge registered
              vx: 0,
              vy: 0
            }
          };
        });

        for (let i = 0; i < 15; i++) {
          const angle = Math.random() * Math.PI * 2;
          const speed = 0.5 + Math.random() * 2;
          particlesRef.current.push({
            x: hitAnimal.x,
            y: hitAnimal.y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            size: 2 + Math.random() * 3,
            color: '#38bdf8',
            life: 0.6,
            opacity: 0.8
          });
        }

        new Audio(PRESET_SOUNDS['Pop']).play().catch(() => {});
        showToast(`🐢 ${hitAnimal.name} rụt đầu ẩn nấp phòng vệ!`, 'info');

      } else if (isJellyfish) {
        // "chạm sứa → phát sáng"
        setLocalAnimals(prev => {
          if (!prev[animIdStr]) return prev;
          return {
            ...prev,
            [animIdStr]: {
              ...prev[animIdStr],
              glowTime: nowMs,
              interactionCount: 1 // First tap dodge registered
            }
          };
        });

        for (let i = 0; i < 20; i++) {
          const angle = Math.random() * Math.PI * 2;
          const speed = 1.5 + Math.random() * 4;
          particlesRef.current.push({
            x: hitAnimal.x,
            y: hitAnimal.y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            size: 2.5 + Math.random() * 3,
            color: hitAnimal.color || '#a5f3fc',
            life: 0.8,
            opacity: 1.0
          });
        }

        new Audio(PRESET_SOUNDS['Sparkle']).play().catch(() => {});
        showToast(`🪼 Sứa ${hitAnimal.name} bừng sáng rực rỡ!`, 'info');
      }
    }
  };

  const handleClick = async (e: React.MouseEvent | React.TouchEvent) => {
    if (showCreateModal) return;
    const now = Date.now();
    if (now - lastClickTimeRef.current < 200) return;
    lastClickTimeRef.current = now;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const clientX = 'touches' in e ? (e as React.TouchEvent).touches[0].clientX : (e as React.MouseEvent).clientX;
    const clientY = 'touches' in e ? (e as React.TouchEvent).touches[0].clientY : (e as React.MouseEvent).clientY;
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    await interactAtCoordinate(x, y);
  };

  const triggerExplosion = async (id: string) => {
    const animal = localAnimals[id];
    if (!animal) return;
    const soundUrl = PRESET_SOUNDS[animal.sound] || animal.sound;
    if (soundUrl) { const audio = new Audio(soundUrl); audio.volume = 0.5; audio.play().catch(() => {}); }
    new Audio(PRESET_SOUNDS['Pop']).play().catch(() => {});
    const width = window.innerWidth;
    const height = window.innerHeight;
    const currentRespawnCount = animal.respawnCount || 0;
    if (currentRespawnCount < 4) {
      const newX = Math.max(100, Math.min(width - 100, animal.x + (Math.random() - 0.5) * 300));
      const newY = Math.max(100, Math.min(height - 100, animal.y + (Math.random() - 0.5) * 300));
      await db.animals.update(Number(id), {
        isExploding: true, explosionStartTime: Date.now(), respawnStartTime: Date.now(),
        oldX: animal.x, oldY: animal.y, x: newX, y: newY, vx: 0, vy: 0, respawnCount: currentRespawnCount + 1
      });
    } else {
      await db.animals.update(Number(id), { isExploding: true, explosionStartTime: Date.now(), respawnStartTime: null, oldX: animal.x, oldY: animal.y });
      setTimeout(async () => { await db.animals.delete(Number(id)); }, EXPLOSION_DURATION + 100);
    }
    particlesRef.current.push({ x: animal.x, y: animal.y, vx: 0, vy: 0, size: 120, color: '#ffffff', life: 0.3, opacity: 0.9 });
    for (let i = 0; i < 60; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1 + Math.random() * 8;
      const isSparkle = Math.random() < 0.3;
      particlesRef.current.push({
        x: animal.x, y: animal.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        size: isSparkle ? 2 + Math.random() * 4 : 4 + Math.random() * 8, 
        color: isSparkle ? '#ffffff' : (animal.color || '#ffffff'), life: 0.5 + Math.random() * 0.5, opacity: 1.0
      });
    }
  };

  const createNewAnimal = async (name: string, type: string, color: string, image: string, sound: string, is3DMode: boolean = true, animationType: string = 'swim') => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    await db.animals.add({
      name, type, color, image, sound,
      x: 100 + Math.random() * (width - 200),
      y: 100 + Math.random() * (height - 200),
      vx: (Math.random() - 0.5) * 4,
      vy: (Math.random() - 0.5) * 4,
      isExploding: false,
      explosionStartTime: null,
      uid: 'local-user',
      createdAt: Date.now(),
      respawnCount: 0,
      roomId,
      distortion: is3DMode ? 1 : 0,
      animationType,
      flipX: false
    });
  };

  const checkContentWithGemini = async (base64Image: string) => {
    try {
      const response = await fetch("/api/moderate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ image: base64Image })
      });
      if (!response.ok) {
        throw new Error(`Server responded with ${response.status}`);
      }
      return await response.json();
    } catch (err) {
      console.error("Moderation request failed, falling back to auto-approval:", err);
      return { safe: true, isCreature: true, suggestedName: "New Friend", suggestedType: "Other", suggestedAnimation: "swim", reason: "" };
    }
  };

  const clearOcean = async () => {
    if (!window.confirm("Bạn có chắc chắn muốn xóa toàn bộ sinh vật và vật phẩm trong đại dương không?")) return;
    await db.animals.where('roomId').equals(roomId).delete();
    await db.treasures.where('roomId').equals(roomId).delete();
    showToast("Đã dọn dẹp sạch sẽ đại dương!", "success");
  };

  // The old duplicate processImage inside MagicOceanApp was removed to avoid collision with the global shared high-precision processImage helper function

  // Periodic License Check
  useEffect(() => {
    const check = async () => {
      const result = await LicenseService.checkLicenseStatus();
      if (result.status !== 'valid') {
        setIsLicenseValid(false);
      } else {
        setIsLicenseValid(true);
      }
    };
    check();
    const interval = setInterval(check, 60000); // Check every minute
    return () => clearInterval(interval);
  }, []);

  if (window.location.pathname === '/upload') {
    return <MobileUpload />;
  }

  return (
    <div className="relative w-full h-screen overflow-hidden bg-slate-900">
      {!isLicenseValid && <LicenseOverlay onValidated={() => setIsLicenseValid(true)} onOpenAdmin={() => setShowAdminPanel(true)} />}
      <AnimatePresence mode="wait">
        <motion.div key={currentBgIndex} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 2 }} className="absolute inset-0 z-0">
          {(() => {
            const currentBg = allBackgrounds[currentBgIndex] || allBackgrounds[0];
            if (!currentBg) return <div className="w-full h-full bg-slate-900 flex items-center justify-center text-white/20 font-bold uppercase tracking-widest">No Background Uploaded</div>;
            return currentBg.type === 'video' ? (
              <video src={currentBg.url} autoPlay loop muted playsInline className="w-full h-full object-cover" />
            ) : (
              <img src={currentBg.url} className="w-full h-full object-cover" alt="Ocean Background" referrerPolicy="no-referrer" />
            );
          })()}
        </motion.div>
      </AnimatePresence>
      <canvas ref={canvasRef} className="absolute inset-0 z-10 cursor-pointer" onClick={handleClick} onTouchStart={handleClick} />
      {isTheaterMode && (
        <div className="absolute top-6 right-6 z-30 pointer-events-auto">
          <button 
            onClick={() => {
              setIsTheaterMode(false);
              if (document.fullscreenElement) document.exitFullscreen();
            }} 
            className="p-3 bg-white/10 backdrop-blur-md border border-white/20 rounded-xl text-white hover:bg-white/20 transition-all flex items-center gap-2"
          >
            <Eye size={20} /><span className="text-xs font-bold uppercase tracking-widest">Thoát Rạp Chiếu</span>
          </button>
        </div>
      )}
      {!isTheaterMode && (
        <div className="absolute inset-0 z-20 pointer-events-none p-6 flex flex-col justify-end items-end">
          <div className="flex flex-col gap-3 pointer-events-auto items-end">
            <AnimatePresence>
              {showMenu && (
                <motion.div 
                  initial={{ opacity: 0, scale: 0.9, y: 20 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9, y: 20 }}
                  className="flex flex-col gap-2 mb-2"
                >
                  <button onClick={() => setShowCreateModal(true)} className="p-4 bg-indigo-600 text-white rounded-2xl shadow-xl hover:bg-indigo-500 transition-all flex items-center gap-3">
                    <Plus size={20} /><span className="text-sm font-bold uppercase tracking-widest">Tải nhân vật</span>
                  </button>
                  <button 
                    id="camera-settings-trigger"
                    onClick={() => {
                      setIsCameraActive(prev => {
                        const next = !prev;
                        if (next) setShowCameraConfig(true);
                        return next;
                      });
                      setShowMenu(false);
                    }} 
                    className={`p-4 rounded-2xl shadow-xl transition-all flex items-center gap-3 ${isCameraActive ? 'bg-emerald-600 border border-emerald-500 text-white hover:bg-emerald-500' : 'bg-white/10 backdrop-blur-md border border-white/20 text-white hover:bg-white/20'}`}
                  >
                    <Video size={20} /><span className="text-sm font-bold uppercase tracking-widest">{isCameraActive ? 'Cảm biến: BẬT' : 'Cảm biến Camera'}</span>
                  </button>
                  <button onClick={() => setShowAdminPanel(true)} className="p-4 bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl text-white hover:bg-white/20 transition-all flex items-center gap-3">
                    <Settings size={20} /><span className="text-sm font-bold uppercase tracking-widest">Cài đặt</span>
                  </button>
                  <button 
                    onClick={() => {
                      setIsTheaterMode(true);
                      setShowMenu(false);
                      if (!document.fullscreenElement) document.documentElement.requestFullscreen();
                    }} 
                    className="p-4 bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl text-white hover:bg-white/20 transition-all flex items-center gap-3"
                  >
                    <Maximize2 size={20} /><span className="text-sm font-bold uppercase tracking-widest">Rạp Chiếu Phim</span>
                  </button>
                  <button 
                    onClick={() => {
                      captureScreenshot();
                      setShowMenu(false);
                    }} 
                    className="p-4 bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl text-white hover:bg-white/20 transition-all flex items-center gap-3"
                  >
                    <Camera size={20} /><span className="text-sm font-bold uppercase tracking-widest">Chụp Màn Hình</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
            
            <button 
              onClick={() => setShowMenu(!showMenu)} 
              className={`p-5 rounded-full shadow-2xl transition-all ${showMenu ? 'bg-white text-slate-900 rotate-90' : 'bg-slate-900/80 text-white backdrop-blur-md border border-white/10'}`}
            >
              <Settings size={28} />
            </button>
          </div>
        </div>
      )}
      <AnimatePresence>
        {showAdminPanel && (
          <AdminPanel 
            animals={Object.values(localAnimals)} 
            onDelete={(id: any) => db.animals.delete(parseInt(id))} 
            onClear={clearOcean} 
            onClose={() => setShowAdminPanel(false)} 
            onBackgroundUpload={handleBackgroundUpload} 
            customBackgrounds={customBackgrounds} 
            isAdminAuthenticated={isAdminAuthenticated} 
            onAuthenticate={(pass: any) => { if (pass === '7121992') { setIsAdminAuthenticated(true); showToast("Đã xác thực Quản trị viên", "success"); } else { showToast("Mật khẩu không đúng", "error"); } }} 
            roomId={roomId}
            bossImage={boss.image}
            onBossUpload={handleBossUpload}
            onResetBoss={handleResetBoss}
            onSpawnBoss={handleSpawnBossImmediate}
            nextBossTimer={nextBossTimer}
            isBossActive={boss.active}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>{!gameStarted && <GameStartOverlay onStart={() => setGameStarted(true)} />}</AnimatePresence>
      <AnimatePresence>{showCreateModal && <CreateCreatureModal onClose={() => setShowCreateModal(false)} onCreate={createNewAnimal} processImage={processImage} processImageFallback={processImageFallback} checkContent={checkContentWithGemini} />}</AnimatePresence>
      <AnimatePresence>{showJoinModal && <JoinModal onClose={() => setShowJoinModal(false)} />}</AnimatePresence>
      <AnimatePresence>{showGuideModal && <GuideModal onClose={() => setShowGuideModal(false)} />}</AnimatePresence>
      
      {/* Flashing Red Alert when Boss is arriving */}
      <AnimatePresence>
        {bossAlertActive && (
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] pointer-events-none flex items-center justify-center bg-red-950/40 backdrop-blur-sm border-8 border-red-600 animate-pulse"
          >
            <div className="bg-slate-900/95 border border-red-500 rounded-3xl p-8 max-w-sm text-center shadow-[0_0_50px_rgba(239,68,68,0.5)]">
              <span className="text-6xl mb-4 block">👹</span>
              <h2 className="text-red-500 font-extrabold text-2xl uppercase tracking-widest mb-2 animate-bounce">
                BÁO ĐỘNG HẢI QUÁI
              </h2>
              <p className="text-white text-xs leading-relaxed">
                Một quái vật đại dương khổng lồ đang tiến vào! Hãy chuẩn bị chạm liên tục chiến đấu bảo vệ hệ sinh thái!
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Banner indicating boss health & countdown timer */}
      <AnimatePresence>
        {boss.active && (
          <motion.div
            initial={{ y: -100, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -100, opacity: 0 }}
            className="fixed top-6 left-1/2 -translate-x-1/2 z-[50] w-[90%] max-w-lg bg-slate-900/95 backdrop-blur-md rounded-2xl border border-red-500/40 p-4 shadow-[0_10px_30px_rgba(0,0,0,0.5)] pointer-events-auto"
          >
            <div className="flex justify-between items-center mb-1.5">
              <span className="text-red-400 font-black text-xs uppercase tracking-widest flex items-center gap-1.5 animate-pulse">
                <span className="w-2 h-2 rounded-full bg-red-500 inline-block animate-ping"></span>
                QUÁI VẬT ĐẠI DƯƠNG (BOSS)
              </span>
              <div className="flex items-center gap-2">
                <span className={`${boss.timeRemaining <= 15 ? 'text-red-500 font-extrabold animate-pulse' : 'text-slate-300'} font-mono text-[10px] bg-black/40 px-2 py-0.5 rounded-md`}>
                  Thời gian: {boss.timeRemaining}s
                </span>
                <span className="text-emerald-400 font-mono text-[10px] bg-black/40 px-2 py-0.5 rounded-md font-bold">
                  HP: {boss.health}%
                </span>
              </div>
            </div>
            
            <div className="w-full h-3 bg-slate-850 rounded-xl overflow-hidden border border-white/15 relative">
              <motion.div 
                className="h-full bg-gradient-to-r from-red-600 via-orange-500 to-red-500 rounded-xl"
                animate={{ width: `${boss.health}%` }}
                transition={{ duration: 0.1 }}
              />
              <div className="absolute inset-0 flex items-center justify-center text-[8px] font-black text-white uppercase tracking-widest pointer-events-none mix-blend-difference">
                {boss.isDefeated ? "ĐÃ BỊ TIÊU DIỆT!" : `CHẠM LIÊN TỤC VÀO BOSS ĐỂ PHẢN CÔNG`}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div initial={{ opacity: 0, y: 50, x: '-50%' }} animate={{ opacity: 1, y: 0, x: '-50%' }} exit={{ opacity: 0, y: 50, x: '-50%' }} className={`fixed bottom-8 left-1/2 z-[100] px-6 py-3 rounded-full shadow-2xl flex items-center gap-3 backdrop-blur-md ${toast.type === 'error' ? 'bg-red-500/90 text-white' : toast.type === 'success' ? 'bg-emerald-500/90 text-white' : 'bg-indigo-600/90 text-white'}`}>
            {toast.type === 'error' ? <AlertCircle className="w-5 h-5" /> : <Info className="w-5 h-5" />}<span className="font-medium">{toast.message}</span><button onClick={() => setToast(null)} className="ml-2 hover:opacity-70"><X className="w-4 h-4" /></button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Hidden local video element for tracking */}
      <video ref={videoRef} id="sensor-webcam" className="hidden" playsInline muted style={{ display: 'none' }} />

      {/* Tiny Persistent Camera Tracking Indicator/Preview */}
      {isCameraActive && !showCameraConfig && cameraDisplayMode !== 'hidden' && (
        <div id="camera-floating-indicator" className="fixed bottom-6 left-6 z-[60] pointer-events-auto bg-slate-950/90 border border-slate-800 p-2 rounded-2xl shadow-2xl backdrop-blur-sm flex flex-col gap-1.5 w-40 animate-fade-in">
          <div className="flex items-center justify-between text-[10px] text-slate-400 font-bold px-1 uppercase tracking-wider">
            <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-ping" /> Cảm biến</span>
            <button onClick={() => setShowCameraConfig(true)} className="hover:text-white transition-colors underline">Cấu hình</button>
          </div>
          <div className="relative aspect-video w-full rounded-lg overflow-hidden bg-black border border-slate-800">
            <canvas 
              ref={cameraCanvasRef} 
              className="w-full h-full object-cover" 
            />
          </div>
        </div>
      )}

      {/* Camera Calibration/Config Modal */}
      <AnimatePresence>
        {showCameraConfig && (
          <CameraConfigPanel
            isActive={isCameraActive}
            onToggleActive={() => setIsCameraActive(prev => !prev)}
            devices={videoDevices}
            selectedDevice={selectedVideoDevice}
            onChangeDevice={(val) => setSelectedVideoDevice(val)}
            threshold={cameraThreshold}
            onChangeThreshold={(val) => setCameraThreshold(val)}
            gridThreshold={cameraGridThreshold}
            onChangeGridThreshold={(val) => setCameraGridThreshold(val)}
            mirror={cameraMirror}
            onToggleMirror={() => setCameraMirror(prev => !prev)}
            displayMode={cameraDisplayMode}
            onChangeDisplayMode={(val) => setCameraDisplayMode(val)}
            margins={cameraMargins}
            onChangeMargins={(val) => setCameraMargins(val)}
            onClose={() => setShowCameraConfig(false)}
            cameraCanvasRef={cameraCanvasRef}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export default function App() {
  return (
    <MagicOceanApp />
  );
}
