import fs from "fs";
import path from "path";
import express from "express";
import cors from "cors";
import multer from "multer";
import { simpleParser } from "mailparser";
import { v4 as uuidv4 } from "uuid";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import pino from "pino";
import pinoHttp from "pino-http";
import { analyzeWithHeuristics } from "./detectors/analyzer.js";
import { AnalysisResultEnvelope, ParsedEmail } from "./types.js";

dotenv.config();

const logger = pino({ level: process.env.LOG_LEVEL || "info" });
const httpLogger = pinoHttp({ logger });

const app = express();
app.use(cors());
app.use(express.json({ limit: "5mb" }));
app.use(httpLogger);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadDir = path.resolve(__dirname, "../../uploads");

fs.mkdirSync(uploadDir, { recursive: true });

/**
 * Multer storage with basic filename normalization and MIME guard.
 */
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    let safeName = file.originalname;
    try {
      safeName = Buffer.from(file.originalname, "latin1").toString("utf8");
    } catch {
      // fallback
    }
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const ext = path.extname(safeName) || ".eml";
    cb(null, `email-${suffix}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      "message/rfc822",
      "application/octet-stream",
      "text/plain",
    ];
    const extOk = file.originalname.toLowerCase().endsWith(".eml");
    if (extOk || allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error("Only .eml files are allowed"));
  },
});

/**
 * In-memory history fallback (can swap to Redis easily).
 */
const HISTORY_LIMIT = 200;
const historyStore: AnalysisResultEnvelope[] = [];

function addToHistory(record: AnalysisResultEnvelope) {
  historyStore.unshift(record);
  if (historyStore.length > HISTORY_LIMIT) historyStore.pop();
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/api/upload", upload.array("files"), (req, res) => {
  const files = req.files as Express.Multer.File[] | undefined;
  if (!files || files.length === 0) {
    return res.status(400).json({ error: "No files uploaded" });
  }
  const uploadId = uuidv4();
  const fileIds = files.map((f) => f.filename);
  const originalNames = files.map((f) => f.originalname);

  res.json({
    uploadId,
    fileIds,
    originalNames,
    message: "Upload successful",
  });
});

app.post("/api/analyze", async (req, res) => {
  const { fileIds } = req.body as { fileIds?: string[] };
  if (!fileIds || !Array.isArray(fileIds) || fileIds.length === 0) {
    return res.status(400).json({ error: "Invalid fileIds" });
  }

  const results = await Promise.all(
    fileIds.map(async (fileId) => {
      const filePath = path.join(uploadDir, fileId);
      try {
        const raw = fs.readFileSync(filePath);
        const parsed = await simpleParser(raw);

        const parsedEmail: ParsedEmail = {
          subject: parsed.subject || "",
          from: parsed.from?.text || "",
          to: parsed.to?.text || "",
          cc: parsed.cc?.text,
          date: parsed.date?.toISOString(),
          text: parsed.text || undefined,
          html: parsed.html || undefined,
          rawHeaders: parsed.headers
            ? Object.fromEntries(
                Array.from(parsed.headers.entries()).map(([k, v]) => [
                  k.toLowerCase(),
                  String(v),
                ]),
              )
            : undefined,
          attachments:
            parsed.attachments?.map((att) => ({
              filename: att.filename || "unknown",
              contentType: att.contentType,
              size: att.size || 0,
              path: (att as any).path,
            })) || [],
        };

        const analysis = await analyzeWithHeuristics(parsedEmail);

        const envelope: AnalysisResultEnvelope = {
          id: uuidv4(),
          fileName: fileId,
          uploadDate: new Date().toISOString(),
          riskScore: analysis.riskScore,
          classification: analysis.classification,
          confidence: Math.min(
            95,
            50 +
              (analysis.features.ruleFindings.length +
                analysis.features.semanticFindings.length) *
                5,
          ),
          features: analysis.features,
          deepseekAnalysis: analysis.summary,
          suggestions: analysis.suggestions,
        };

        addToHistory(envelope);
        return envelope;
      } catch (err) {
        logger.error({ err, fileId }, "Analyze failed");
        return {
          id: uuidv4(),
          fileName: fileId,
          uploadDate: new Date().toISOString(),
          riskScore: 0,
          classification: "unknown",
          confidence: 0,
          features: {
            traditional: [],
            semantic: [],
            ruleFindings: [],
            semanticFindings: [],
          },
          deepseekAnalysis: "解析失败或文件无效。",
          suggestions: ["请手动检查该邮件。"],
        };
      }
    }),
  );

  res.json({ results });
});

app.get("/api/history", (_req, res) => {
  res.json({ history: historyStore });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  logger.info({ port, uploadDir }, "Backend server started");
});
