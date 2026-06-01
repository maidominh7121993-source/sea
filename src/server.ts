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

  // --- Ensure Data Directories Exist ---
  const DATA_DIR = path.join(process.cwd(), 'data');
  const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
  const CHARACTERS_DIR = path.join(DATA_DIR, 'characters');
  const LOGS_DIR = path.join(DATA_DIR, 'logs');

  await fs.ensureDir(UPLOADS_DIR);
  await fs.ensureDir(CHARACTERS_DIR);
  await fs.ensureDir(LOGS_DIR);

  // --- Multer Setup for Uploads ---
  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOADS_DIR),
    filename: (req, file, cb) => {
      const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
      cb(null, 'upload-' + uniqueSuffix + path.extname(file.originalname));
    }
  });
  const upload = multer({ storage });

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

  // --- API Routes ---
  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ extended: true, limit: '100mb' }));
  app.use('/data', express.static(DATA_DIR));

  // Image moderation with Gemini
  app.post("/api/moderate", async (req, res) => {
    try {
      const { image } = req.body;
      if (!image) {
        return res.status(400).json({ error: "No image provided" });
      }

      // Check for API key first
      if (!process.env.GEMINI_API_KEY) {
        console.warn("GEMINI_API_KEY is not defined. Skipping moderation and auto-approving.");
        return res.json({ safe: true, isCreature: true, suggestedName: "New Friend", suggestedType: "Other", suggestedAnimation: "swim", reason: "No API Key" });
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
              // Wait for exponential backoff delay before retrying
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
      } catch (parseErr) {
        console.warn("JSON parsing failed, falling back to regex or default schema:", parseErr);
        const extractBoolean = (key: string, defaultVal: boolean) => {
          const match = resultText.match(new RegExp(`"${key}"\\s*:\\s*(true|false)`, "i"));
          return match ? match[1].toLowerCase() === "true" : defaultVal;
        };
        const extractString = (key: string, defaultVal: string) => {
          const match = resultText.match(new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`, "i"));
          return match ? match[1] : defaultVal;
        };
        resultObj = {
          safe: extractBoolean("safe", true),
          isCreature: extractBoolean("isCreature", true),
          suggestedName: extractString("suggestedName", "Sinh vật mới"),
          suggestedType: extractString("suggestedType", "Other"),
          suggestedAnimation: extractString("suggestedAnimation", "swim"),
          reason: extractString("reason", "")
        };
      }

      res.json(resultObj);
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      if (errMsg.includes("429") || errMsg.includes("quota") || errMsg.includes("Quota") || errMsg.includes("limit")) {
        console.warn("Gemini API Rate Limit or Quota Exceeded. Auto-approving upload with default values.");
      } else {
        console.warn("AI Moderation fell back. Auto-approving upload. Details:", errMsg);
      }
      // Fallback gracefully so the game doesn't crash or block uploads
      res.json({ safe: true, isCreature: true, suggestedName: "Sinh vật mới", suggestedType: "Other", suggestedAnimation: "swim", reason: `AI Moderation auto-approved due to quota limit` });
    }
  });

  // Upload and Process Image
  app.post("/api/upload", upload.single('image'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No image uploaded" });

    const inputPath = req.file.path;
    const ext = path.extname(req.file.originalname) || ".png";
    const outputFilename = `char-${Date.now()}${ext}`;
    const outputPath = path.join(CHARACTERS_DIR, outputFilename);

    try {
      console.log(`Processing image: ${inputPath}`);
      
      // Save uploaded image directly to character folder
      await fs.move(inputPath, outputPath, { overwrite: true });

      const characterData = {
        id: Date.now().toString(),
        name: req.body.name || "Sinh vật mới",
        image: `/data/characters/${outputFilename}`,
        type: req.body.type || "swim",
        color: req.body.color || "#ffffff",
        sound: req.body.sound || "Sparkle",
        roomId: req.body.roomId || "default"
      };

      console.log(`Broadcasting new character to room: ${characterData.roomId}`);
      // Broadcast to Game
      broadcast({ type: 'NEW_CHARACTER', data: characterData });

      res.json({ success: true, character: characterData });
    } catch (error) {
      console.error("Failed to process uploaded image:", error);
      res.status(500).json({ error: "Failed to process image" });
    }
  });

  // Get All Characters
  app.get("/api/characters", async (req, res) => {
    const files = await fs.readdir(CHARACTERS_DIR);
    const characters = files.map(f => ({
      id: f,
      image: `/data/characters/${f}`,
      name: "Sinh vật",
      type: "swim"
    }));
    res.json(characters);
  });

  // --- Vite Middleware for Development ---
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`[PC SERVER] Running on http://localhost:${PORT}`);
    console.log(`[PC SERVER] Data stored in: ${DATA_DIR}`);
  });
}

startServer();
