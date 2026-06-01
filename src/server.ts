import express from "express";
import path from "path";
import fs from "fs-extra";
import multer from "multer";
import { WebSocketServer, WebSocket } from "ws";
import http from "http";
import { GoogleGenAI, Type } from "@google/genai";

let aiClient: GoogleGenAI | null = null;
function getAi(): GoogleGenAI {
  if (!aiClient) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      throw new Error("GEMINI_API_KEY environment variable is required");
    }
    aiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return aiClient;
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server });
  const PORT = 3000;

  // --- Ensure Required Offline Directories Exist (Requirement 2) ---
  const REQUIRED_FOLDERS = [
    path.join(process.cwd(), 'assets', 'backgrounds'),
    path.join(process.cwd(), 'assets', 'characters'),
    path.join(process.cwd(), 'assets', 'effects'),
    path.join(process.cwd(), 'assets', 'sounds'),
    path.join(process.cwd(), 'assets', 'videos'),
    path.join(process.cwd(), 'save', 'players'),
    path.join(process.cwd(), 'save', 'screenshots'),
    path.join(process.cwd(), 'save', 'logs'),
    path.join(process.cwd(), 'uploads', 'backgrounds'),
    path.join(process.cwd(), 'uploads', 'animals'),
    path.join(process.cwd(), 'uploads', 'temp'),
    path.join(process.cwd(), 'camera'),
    path.join(process.cwd(), 'data')
  ];

  for (const folder of REQUIRED_FOLDERS) {
    try {
      await fs.ensureDir(folder);
    } catch (err) {
      console.error(`Failed to ensure dir ${folder}:`, err);
    }
  }

  // --- Multer Storage for Multi-Destination Offline Uploads (Requirement 4) ---
  const uploadsStorage = multer.diskStorage({
    destination: (req, file, cb) => {
      // Determine destination folder based on request type
      const uploadType = req.body.uploadType || 'animals'; // 'animals' or 'backgrounds' or 'temp'
      let destDir = path.join(process.cwd(), 'uploads', 'animals');
      
      if (uploadType === 'backgrounds') {
        destDir = path.join(process.cwd(), 'uploads', 'backgrounds');
      } else if (uploadType === 'temp') {
        destDir = path.join(process.cwd(), 'uploads', 'temp');
      }
      
      fs.ensureDirSync(destDir);
      cb(null, destDir);
    },
    filename: (req, file, cb) => {
      const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
      cb(null, 'upload-' + uniqueSuffix + path.extname(file.originalname));
    }
  });
  const upload = multer({ storage: uploadsStorage });

  // --- WebSocket Logic ---
  const clients = new Set<WebSocket>();
  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.on('close', () => clients.delete(ws));
  });

  const broadcast = (data: any) => {
    const message = JSON.stringify(data);
    clients.forEach(client => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    });
  };

  // Helper to append dynamic parameters to local database JSON files (Requirement 4)
  const saveToDataJson = async (fileKey: 'animals' | 'backgrounds', record: any) => {
    try {
      const filePath = path.join(process.cwd(), 'data', `${fileKey}.json`);
      let dataList: any[] = [];
      if (await fs.pathExists(filePath)) {
        try {
          dataList = await fs.readJson(filePath);
        } catch {
          dataList = [];
        }
      }
      dataList.push(record);
      await fs.writeJson(filePath, dataList, { spaces: 2 });
    } catch (err) {
      console.error(`Failed to save record to data/${fileKey}.json:`, err);
    }
  };

  // --- Static Asset and Output Mapping ---
  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ extended: true, limit: '100mb' }));
  
  app.use('/assets', express.static(path.join(process.cwd(), 'assets')));
  app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));
  app.use('/save', express.static(path.join(process.cwd(), 'save')));
  app.use('/camera', express.static(path.join(process.cwd(), 'camera')));
  app.use('/data', express.static(path.join(process.cwd(), 'data')));

  // --- PC-Level Dynamic Asset Listings (Requirement 3) ---
  app.get("/api/assets/backgrounds", async (req, res) => {
    try {
      const dir = path.join(process.cwd(), 'assets', 'backgrounds');
      const files = await fs.readdir(dir);
      const list = files.filter(f => !f.startsWith('.') && f !== '.gitkeep').map(f => `/assets/backgrounds/${f}`);
      res.json(list);
    } catch {
      res.json([]);
    }
  });

  app.get("/api/assets/characters", async (req, res) => {
    try {
      const dir = path.join(process.cwd(), 'assets', 'characters');
      const files = await fs.readdir(dir);
      const list = files.filter(f => !f.startsWith('.') && f !== '.gitkeep').map(f => `/assets/characters/${f}`);
      res.json(list);
    } catch {
      res.json([]);
    }
  });

  app.get("/api/assets/effects", async (req, res) => {
    try {
      const dir = path.join(process.cwd(), 'assets', 'effects');
      const files = await fs.readdir(dir);
      const list = files.filter(f => !f.startsWith('.') && f !== '.gitkeep').map(f => `/assets/effects/${f}`);
      res.json(list);
    } catch {
      res.json([]);
    }
  });

  app.get("/api/assets/sounds", async (req, res) => {
    try {
      const dir = path.join(process.cwd(), 'assets', 'sounds');
      const files = await fs.readdir(dir);
      const list = files.filter(f => !f.startsWith('.') && f !== '.gitkeep').map(f => `/assets/sounds/${f}`);
      res.json(list);
    } catch {
      res.json([]);
    }
  });

  app.get("/api/assets/videos", async (req, res) => {
    try {
      const dir = path.join(process.cwd(), 'assets', 'videos');
      const files = await fs.readdir(dir);
      const list = files.filter(f => !f.startsWith('.') && f !== '.gitkeep').map(f => `/assets/videos/${f}`);
      res.json(list);
    } catch {
      res.json([]);
    }
  });

  // --- Image Upload API: Copies to uploads/ and records in standard JSON (Requirement 4) ---
  app.post("/api/upload", upload.single('image'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No image uploaded" });

    const inputPath = req.file.path;
    const isBackground = req.body.uploadType === 'backgrounds';
    const relativeWebPath = isBackground 
      ? `/uploads/backgrounds/${req.file.filename}` 
      : `/uploads/animals/${req.file.filename}`;

    try {
      if (isBackground) {
        const bgRecord = {
          id: Date.now(),
          type: 'image',
          url: relativeWebPath,
          timestamp: Date.now()
        };
        await saveToDataJson('backgrounds', bgRecord);
        res.json({ success: true, background: bgRecord });
      } else {
        const characterData = {
          id: Date.now().toString(),
          name: req.body.name || "Sinh vật mới",
          image: relativeWebPath,
          type: req.body.type || "swim",
          color: req.body.color || "#ffffff",
          sound: req.body.sound || "Sparkle",
          roomId: req.body.roomId || "default",
          timestamp: Date.now()
        };

        // Save to dynamic animals list JSON locally on server
        await saveToDataJson('animals', characterData);

        console.log(`Broadcasting new character to room: ${characterData.roomId}`);
        // Broadcast via Websocket for realtime gameplay react rendering
        broadcast({ type: 'NEW_CHARACTER', data: characterData });

        res.json({ success: true, character: characterData });
      }
    } catch (error) {
      console.error("Failed to process uploaded image:", error);
      res.status(500).json({ error: "Failed to process image" });
    }
  });

  // --- Camera Calibration Endpoint: camera/calibration.json (Requirement 7) ---
  app.get("/api/camera/calibration", async (req, res) => {
    try {
      const calibPath = path.join(process.cwd(), 'camera', 'calibration.json');
      if (await fs.pathExists(calibPath)) {
        const data = await fs.readJson(calibPath);
        return res.json(data);
      }
      const defaultCalib = {
        top: 5, bottom: 5, left: 5, right: 5,
        threshold: 30, gridThreshold: 3,
        mirror: true, displayMode: "feed"
      };
      await fs.ensureDir(path.join(process.cwd(), 'camera'));
      await fs.writeJson(calibPath, defaultCalib, { spaces: 2 });
      res.json(defaultCalib);
    } catch (err) {
      res.json({
        top: 5, bottom: 5, left: 5, right: 5,
        threshold: 30, gridThreshold: 3,
        mirror: true, displayMode: "feed"
      });
    }
  });

  app.post("/api/camera/calibration", async (req, res) => {
    try {
      const calibPath = path.join(process.cwd(), 'camera', 'calibration.json');
      await fs.writeJson(calibPath, req.body, { spaces: 2 });
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to save camera calibration" });
    }
  });

  // --- Player Progress state endpoints: save/players/progress_{roomId}.json (Requirement 5) ---
  app.get("/api/save/players/:roomId", async (req, res) => {
    try {
      const rId = req.params.roomId || "default";
      const progressPath = path.join(process.cwd(), 'save', 'players', `progress_${rId}.json`);
      if (await fs.pathExists(progressPath)) {
        const data = await fs.readJson(progressPath);
        return res.json(data);
      }
      res.json({ success: false, message: "No progress found" });
    } catch (err) {
      res.status(500).json({ error: "Failed to load player progress" });
    }
  });

  app.post("/api/save/players/:roomId", async (req, res) => {
    try {
      const rId = req.params.roomId || "default";
      const progressPath = path.join(process.cwd(), 'save', 'players', `progress_${rId}.json`);
      await fs.writeJson(progressPath, req.body, { spaces: 2 });
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to save player progress" });
    }
  });

  // --- Screenshot Endpoint: save/screenshots (Requirement 6) ---
  app.post("/api/screenshots", async (req, res) => {
    try {
      const { image, filename } = req.body;
      if (!image) {
        return res.status(400).json({ error: "No image base64 provided" });
      }
      const base64Data = image.split(',')[1] || image;
      const cleanFilename = filename || `screenshot-${Date.now()}.png`;
      const screenshotPath = path.join(process.cwd(), 'save', 'screenshots', cleanFilename);
      
      await fs.ensureDir(path.join(process.cwd(), 'save', 'screenshots'));
      await fs.writeFile(screenshotPath, Buffer.from(base64Data, 'base64'));
      console.log(`Saved screenshot physically to: ${screenshotPath}`);
      res.json({ success: true, path: `/save/screenshots/${cleanFilename}` });
    } catch (err) {
      console.error("Failed to save screenshot:", err);
      res.status(500).json({ error: "Failed to save screenshot" });
    }
  });

  // --- General Settings Endpoints ---
  app.get("/api/save/settings", async (req, res) => {
    try {
      const settingsPath = path.join(process.cwd(), 'save', 'settings.json');
      if (await fs.pathExists(settingsPath)) {
        const data = await fs.readJson(settingsPath);
        return res.json(data);
      }
      res.json({ volume: 0.8, sfx_volume: 0.9, language: "vi" });
    } catch {
      res.json({ volume: 0.8, sfx_volume: 0.9, language: "vi" });
    }
  });

  app.post("/api/save/settings", async (req, res) => {
    try {
      const settingsPath = path.join(process.cwd(), 'save', 'settings.json');
      await fs.writeJson(settingsPath, req.body, { spaces: 2 });
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Failed to save settings" });
    }
  });

  // --- Image moderation with Gemini (Offline resilience callback helper) ---
  app.post("/api/moderate", async (req, res) => {
    try {
      const { image } = req.body;
      if (!image) {
        return res.status(400).json({ error: "No image provided" });
      }

      // Check for API key first or connection
      if (!process.env.GEMINI_API_KEY) {
        return res.json({ safe: true, isCreature: true, suggestedName: "Sinh vật mới", suggestedType: "Other", suggestedAnimation: "swim", reason: "Offline Mode autoapproval" });
      }

      const ai = getAi();
      const base64Data = image.split(',')[1] || image;

      // Extract the actual MIME type dynamically from the base64 data URL
      let mimeType = "image/png";
      const mimeTypeMatch = image.match(/^data:([^;]+);base64,/);
      if (mimeTypeMatch) {
        const rawMime = mimeTypeMatch[1].toLowerCase();
        if (rawMime.startsWith("image/") || rawMime.startsWith("video/")) {
          mimeType = rawMime;
        }
      }

      // Helper function to call Gemini with robust retry logic (up to 3 times with exponential backoff)
      const generateWithRetry = async (retries = 3, delayMs = 1000) => {
        let lastError: any = null;
        for (let attempt = 1; attempt <= retries; attempt++) {
          try {
            const response = await ai.models.generateContent({
              model: "gemini-3.5-flash",
              contents: [
                { text: `Analyze this image, sketch, object, animation, or video stream of a painted statue or drawing.
                
                You must be EXTREMELY LENIENT. Under all normal circumstances, return safe: true.
                
                Rules:
                1. safe (boolean): Is it safe for children? Only return false if the image contains highly explicit, offensive, adult, violent, or harmful content. Any standard sketch, toy, benign object, person, food, drawing, boat, or fish is 100% safe (safe: true).
                2. isCreature (boolean): Always return true for any drawing, cartoon, character, shape, fish, animal, doodle, toy, vehicle, or benign drawing. It does not have to be an actual marine animal.
                3. suggestedName (string): What is it or what does it look like? (e.g., "Cá thần kỳ", "Khủng long hồng", "Tàu ngầm", "Ngôi sao"). Return a vibrant animal/character name in Vietnamese.
                4. suggestedType (string): What category does it fit best? (Fish, Shark, Turtle, Jellyfish, Dragon, Other).
                5. suggestedAnimation (string): Which animation preset fits best? (swim, wiggle, walk, jump, float, spin).
                6. reason (string): If unsafe: true, reason is "". If unsafe: false, state why (in Vietnamese).
                
                Return ONLY JSON.` },
                { inlineData: { mimeType, data: base64Data } }
              ],
              config: { 
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    safe: { type: Type.BOOLEAN },
                    isCreature: { type: Type.BOOLEAN },
                    suggestedName: { type: Type.STRING },
                    suggestedType: { type: Type.STRING },
                    suggestedAnimation: { type: Type.STRING },
                    reason: { type: Type.STRING }
                  },
                  required: ["safe", "isCreature", "suggestedName", "suggestedType", "suggestedAnimation", "reason"]
                }
              }
            });
            return response;
          } catch (err: any) {
            lastError = err;
            const errMsg = err?.message || String(err);
            console.warn(`Gemini API moderation attempt ${attempt} failed: ${errMsg}`);
            if (attempt < retries) {
              const currentDelay = delayMs * Math.pow(2, attempt - 1);
              await new Promise(resolve => setTimeout(resolve, currentDelay));
            }
          }
        }
        throw lastError;
      };

      const response = await generateWithRetry(3, 1000);
      const resultText = response.text?.trim() || "{}";
      
      let resultObj: any = null;
      try {
        let cleanText = resultText;
        if (cleanText.startsWith("```")) {
          cleanText = cleanText.replace(/^```json\s*/i, "").replace(/```$/, "").trim();
        }
        resultObj = JSON.parse(cleanText);
      } catch {
        resultObj = {
          safe: true,
          isCreature: true,
          suggestedName: "Sinh vật mới",
          suggestedType: "Other",
          suggestedAnimation: "swim",
          reason: ""
        };
      }

      res.json(resultObj);
    } catch {
      res.json({ safe: true, isCreature: true, suggestedName: "Sinh vật mới", suggestedType: "Other", suggestedAnimation: "swim", reason: "Automatic offline moderation fallback" });
    }
  });

  app.get("/api/characters", async (req, res) => {
    try {
      const charDir = path.join(process.cwd(), 'assets', 'characters');
      const files = await fs.readdir(charDir);
      const characters = files.filter(f => !f.startsWith('.') && f !== '.gitkeep').map(f => ({
        id: f,
        image: `/assets/characters/${f}`,
        name: "Sinh vật",
        type: "swim"
      }));
      res.json(characters);
    } catch {
      res.json([]);
    }
  });

  // --- Vite Dev server / production static server ---
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = fs.existsSync(path.join(process.cwd(), 'dist'))
      ? path.join(process.cwd(), 'dist')
      : path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`[PC SERVER] Running on http://localhost:${PORT}`);
    console.log(`[PC SERVER] Required directories: confirmed and synchronized`);
  });
}

startServer();
